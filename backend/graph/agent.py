import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from uuid import uuid4

from google.genai import types
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.graph import END, START, StateGraph

from db import get_recipe, is_postgres_target
from graph.state import ChefState
from graph.tools import CHEF_ASSISTANT_TOOLS, scale_servings, show_video_moment
from kb.prompts import build_qa_system_prompt, load_culinary_rules
from worker import get_genai_client, get_text_model_name, synthesize_sinhala_speech

MAX_HISTORY_MESSAGES = 12
SENTENCE_SPLIT_PATTERN = re.compile(r"(?<=[.!?।])\s+")
MARKDOWN_PREFIX_PATTERN = re.compile(r"^\s*([-*+•]|\d+\.)\s+", re.MULTILINE)


def _clean_spoken_sinhala(text: str) -> str:
    cleaned = MARKDOWN_PREFIX_PATTERN.sub("", text or "")
    cleaned = cleaned.replace("**", "").replace("*", "").replace("#", "").replace("`", "")
    cleaned = " ".join(cleaned.split()).strip()
    if not cleaned:
        return "සමාවෙන්න, මට ඒක හරියටම තේරුණේ නැහැ. කරුණාකර ආයෙත් අහන්න."
    sentences = [segment.strip() for segment in SENTENCE_SPLIT_PATTERN.split(cleaned) if segment.strip()]
    if len(sentences) > 4:
        return " ".join(sentences[:4])
    return cleaned


def _build_conversation_contents(
    chat_history: list[dict[str, str]],
    question_text: str | None,
    question_audio_bytes: bytes | None,
    question_audio_mime_type: str | None,
) -> tuple[list[types.Content], str]:
    contents: list[types.Content] = []
    for entry in chat_history[-MAX_HISTORY_MESSAGES:]:
        role = entry.get("role", "user")
        text = entry.get("text", "")
        if text:
            contents.append(
                types.Content(
                    role="model" if role == "model" else "user",
                    parts=[types.Part.from_text(text=text)],
                )
            )

    current_parts: list[types.Part] = []
    history_user_label = (question_text or "").strip()

    if question_audio_bytes:
        mime_type = question_audio_mime_type or "audio/webm"
        current_parts.append(
            types.Part.from_bytes(data=question_audio_bytes, mime_type=mime_type)
        )
        prompt_note = (
            "Listen to this spoken Sinhala kitchen question from the cook and respond naturally."
            if not history_user_label
            else f"Cook also provided text: {history_user_label}"
        )
        current_parts.append(types.Part.from_text(text=prompt_note))
        if not history_user_label:
            history_user_label = "[Voice question]"
    elif history_user_label:
        current_parts.append(types.Part.from_text(text=history_user_label))

    contents.append(types.Content(role="user", parts=current_parts))
    return contents, history_user_label


@asynccontextmanager
async def open_checkpointer(checkpoint_target: str):
    if is_postgres_target(checkpoint_target):
        async with AsyncPostgresSaver.from_conn_string(checkpoint_target) as checkpointer:
            await checkpointer.setup()
            yield checkpointer
        return

    Path(checkpoint_target).parent.mkdir(parents=True, exist_ok=True)
    async with AsyncSqliteSaver.from_conn_string(checkpoint_target) as checkpointer:
        await checkpointer.setup()
        yield checkpointer


def build_chef_graph(
    checkpointer: Any,
    db_path: str | None = None,
    client: Any | None = None,
):
    async def load_context(state: ChefState) -> dict:
        recipe_model = get_recipe(state["recipe_id"], db_path=db_path)
        if recipe_model is None:
            raise ValueError(f"Recipe not found: {state['recipe_id']}")
        recipe_dict = recipe_model.model_dump()
        culinary_rules = load_culinary_rules()
        current_servings = state.get("current_servings") or recipe_dict["base_servings"]
        return {
            "recipe": recipe_dict,
            "culinary_rules": culinary_rules,
            "current_servings": current_servings,
            "ui_actions": [],
        }

    async def reason_and_act(state: ChefState) -> dict:
        active_client = client or get_genai_client()
        recipe = state["recipe"]
        culinary_rules = state["culinary_rules"]
        current_step = int(state.get("current_step") or 0)
        current_servings = int(state.get("current_servings") or recipe["base_servings"])
        chat_history = list(state.get("chat_history") or [])

        system_instruction = build_qa_system_prompt(
            recipe=recipe,
            culinary_rules=culinary_rules,
            current_step=current_step,
            current_servings=current_servings,
        )
        contents, user_history_text = _build_conversation_contents(
            chat_history=chat_history,
            question_text=state.get("question_text"),
            question_audio_bytes=state.get("question_audio_bytes"),
            question_audio_mime_type=state.get("question_audio_mime_type"),
        )
        generation_config = types.GenerateContentConfig(
            system_instruction=system_instruction,
            tools=[CHEF_ASSISTANT_TOOLS],
        )

        response = await active_client.aio.models.generate_content(
            model=get_text_model_name(),
            contents=contents,
            config=generation_config,
        )

        ui_actions: list[dict] = []
        updated_servings = current_servings
        function_calls = getattr(response, "function_calls", None) or []

        if function_calls:
            function_response_parts: list[types.Part] = []
            for call in function_calls:
                args = dict(getattr(call, "args", None) or {})
                if call.name == "scale_servings":
                    target_servings = int(args.get("target_servings", current_servings))
                    action_payload = scale_servings(
                        ingredients=recipe["ingredients"],
                        base_servings=recipe["base_servings"],
                        target_servings=target_servings,
                    )
                    updated_servings = action_payload["target_servings"]
                    ui_actions.append(action_payload)
                    tool_result = {
                        "target_servings": action_payload["target_servings"],
                        "scaled_ingredients": [
                            {
                                "name_si": item["name_si"],
                                "display_quantity_si": item["display_quantity_si"],
                            }
                            for item in action_payload["ingredients"]
                        ],
                    }
                elif call.name == "show_video_moment":
                    timestamp_seconds = int(args.get("timestamp_seconds", 0))
                    label_si = str(args.get("label_si") or "වීඩියෝවේ මෙම කොටස බලන්න")
                    action_payload = show_video_moment(
                        youtube_video_id=recipe["youtube_video_id"],
                        timestamp_seconds=timestamp_seconds,
                        label_si=label_si,
                    )
                    ui_actions.append(action_payload)
                    tool_result = action_payload
                else:
                    tool_result = {"error": f"Unknown tool: {call.name}"}

                function_response_parts.append(
                    types.Part.from_function_response(
                        name=call.name,
                        response=tool_result,
                    )
                )

            model_content = response.candidates[0].content
            followup_contents = [
                *contents,
                model_content,
                types.Content(role="user", parts=function_response_parts),
            ]
            followup_response = await active_client.aio.models.generate_content(
                model=get_text_model_name(),
                contents=followup_contents,
                config=generation_config,
            )
            raw_reply = followup_response.text or ""
        else:
            raw_reply = response.text or ""

        cleaned_reply = _clean_spoken_sinhala(raw_reply)
        updated_history = [
            *chat_history,
            {"role": "user", "text": user_history_text},
            {"role": "model", "text": cleaned_reply},
        ][-MAX_HISTORY_MESSAGES:]

        return {
            "current_servings": updated_servings,
            "pending_reply_text_si": cleaned_reply,
            "ui_actions": ui_actions,
            "chat_history": updated_history,
        }

    async def speak_reply(state: ChefState) -> dict:
        active_client = client or get_genai_client()
        final_reply = _clean_spoken_sinhala(state.get("pending_reply_text_si", ""))
        audio_key = f"qa/{state['recipe_id']}/{uuid4().hex[:12]}.mp3"
        reply_audio_url = await synthesize_sinhala_speech(
            final_reply,
            audio_key,
            client=active_client,
        )
        return {
            "final_reply_text_si": final_reply,
            "reply_audio_url": reply_audio_url,
            "question_audio_bytes": None,
            "question_audio_mime_type": None,
            "recipe": {},
            "culinary_rules": {},
        }

    builder = StateGraph(ChefState)
    builder.add_node("load_context", load_context)
    builder.add_node("reason_and_act", reason_and_act)
    builder.add_node("speak_reply", speak_reply)
    builder.add_edge(START, "load_context")
    builder.add_edge("load_context", "reason_and_act")
    builder.add_edge("reason_and_act", "speak_reply")
    builder.add_edge("speak_reply", END)
    return builder.compile(checkpointer=checkpointer)
