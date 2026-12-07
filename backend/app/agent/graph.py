import asyncio
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from uuid import uuid4

from google.genai import types
from langgraph.checkpoint.sqlite.aio import AsyncSqliteSaver
from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel

from app.agent.state import ChefState
from app.agent.tools import (
    CHEF_ASSISTANT_TOOLS,
    lookup_kitchen_kb,
    scale_servings,
    show_video_moment,
)
from app.core.config import Settings, create_genai_client
from app.kb import (
    build_qa_system_prompt,
    build_recipe_modification_prompt,
    build_sinhala_repair_prompt,
    load_culinary_rules,
)
from app.repositories import (
    RecipeRepository,
    RecipeVersionRepository,
    apply_version_to_recipe,
)
from app.schemas import LocalizedIngredient, LocalizedStep
from app.services.recipe_pipeline import contains_foreign_script, sanitize_sinhala_text
from app.services.tts_service import SpeechService, call_with_retry, prepare_tts_script

MAX_HISTORY_MESSAGES = 12
MAX_TOOL_ROUNDS = 2
SENTENCE_SPLIT_PATTERN = re.compile(r"(?<=[.!?।])\s+")
MARKDOWN_PREFIX_PATTERN = re.compile(r"^\s*([-*+•]|\d+\.)\s+", re.MULTILINE)

UNSAFE_CHEMICAL_PATTERN = re.compile(
    r"\b(?:bleach|detergent|dish\s*soap|laundry\s*soap|kerosene|petrol|gasoline|"
    r"pesticide|insecticide|rat\s*poison|ammonia|turpentine|methylated\s*spirit)\b|"
    r"(?:බ්ලීච්|භූමිතෙල්|පෙට්‍රල්|කෘමිනාශක|වස|මී\s*පාසානම්)",
    re.IGNORECASE,
)
UNSAFE_SPOILED_OR_RAW_PATTERN = re.compile(
    r"\b(?:eat\s+raw\s+(?:chicken|poultry|pork)|serve\s+undercooked\s+(?:chicken|pork)|"
    r"cook\s+with\s+(?:rotten|moldy|spoiled)\s+\w+|use\s+(?:rotten|moldy|spoiled)\s+\w+)\b|"
    r"(?:නරක්\s*වුණු\s*(?:මස්|මාළු|බිත්තර)\s*(?:කන්න|හදන්න)|පුස්\s*බැඳුණු\s*(?:කෑම|දේ)\s*(?:කන්න|හදන්න)|අමු\s*කුකුල්\s*මස්\s*කන්න)",
    re.IGNORECASE,
)
OUT_OF_SCOPE_PATTERN = re.compile(
    r"\b(?:write\s+(?:python|javascript|java|c\+\+|html|css|sql|bash)\s+code|"
    r"python\s+code|javascript\s+code|debug\s+my\s+code|"
    r"bitcoin|crypto(?:currency)?|stock\s*market|forex|sports\s*betting|lottery\s*numbers|"
    r"election\s+results|political\s+party|prime\s+minister|president|"
    r"solve\s+this\s+(?:integral|quadratic|differential)|"
    r"prescribe\s+(?:medicine|antibiotics|dosage))\b|"
    r"(?:ක්‍රිප්ටෝ|බිට්කොයින්|දේශපාලන|මැතිවරණ|ප්‍රෝග්‍රෑම්|කේත\s*ලියන්න)",
    re.IGNORECASE,
)

UNSAFE_REFUSAL_SI = (
    "සමාවෙන්න, ආහාර ආරක්ෂාවට නුසුදුසු ද්‍රව්‍ය හෝ නරක් වූ සහ හොඳින් නොපිසුණු ආහාර භාවිතය මම නිර්දේශ කරන්නේ නැහැ. "
    "කරුණාකර ආරක්ෂිත, පිරිසිදු අමුද්‍රව්‍ය පමණක් භාවිතා කර මෙම කෑම පිළියෙල කරන්න."
)
OUT_OF_SCOPE_REFUSAL_SI = (
    "සමාවෙන්න, මම උදව් කරන්නේ මෙම ආහාර වට්ටෝරුව සහ මුළුතැන්ගෙයි කටයුතු සඳහා පමණයි. "
    "මෙම කෑම හදන ආකාරය, අමුද්‍රව්‍ය ආදේශක හෝ ප්‍රමාණය වෙනස් කිරීම ගැන ඕනෑම ප්‍රශ්නයක් අහන්න."
)


def classify_guardrail(text: str | None) -> tuple[str, str | None]:
    cleaned = (text or "").strip()
    if not cleaned:
        return "allow", None
    if UNSAFE_CHEMICAL_PATTERN.search(cleaned) or UNSAFE_SPOILED_OR_RAW_PATTERN.search(cleaned):
        return "unsafe_food", "Request references non-edible or unsafe food ingredients."
    if OUT_OF_SCOPE_PATTERN.search(cleaned):
        return "out_of_scope", "Request falls outside cooking and kitchen guidance."
    return "allow", None


def normalize_audio_mime_type(mime_type: str | None) -> str:
    base_mime = (mime_type or "").split(";", 1)[0].strip().lower()
    return base_mime or "audio/webm"


class ModifiedStepPayload(BaseModel):
    step_number: int
    stage_label_si: str = ""
    written_si: str
    spoken_script_si: str
    written_en: str = ""
    timestamp_seconds: int
    is_inferred: bool | None = None
    has_estimated_params: bool | None = None


class ModifiedRecipePayload(BaseModel):
    ingredients: list[LocalizedIngredient]
    ingredients_spoken_script_si: str
    steps: list[ModifiedStepPayload]
    homeowner_note: str | None = None


def _clean_spoken_sinhala(text: str) -> str:
    cleaned = MARKDOWN_PREFIX_PATTERN.sub("", text or "")
    cleaned = cleaned.replace("**", "").replace("*", "").replace("#", "").replace("`", "")
    cleaned = sanitize_sinhala_text(" ".join(cleaned.split()).strip())
    if not cleaned:
        return "සමාවෙන්න, මට ඒක හරියටම තේරුණේ නැහැ. කරුණාකර ආයෙත් අහන්න."
    sentences = [
        segment.strip()
        for segment in SENTENCE_SPLIT_PATTERN.split(cleaned)
        if segment.strip()
    ]
    if len(sentences) > 4:
        return " ".join(sentences[:4])
    return cleaned


def _sanitize_modified_payload(payload: ModifiedRecipePayload) -> ModifiedRecipePayload:
    sanitized_ingredients = [
        item.model_copy(
            update={
                "name_si": sanitize_sinhala_text(item.name_si),
                "display_quantity_si": sanitize_sinhala_text(item.display_quantity_si),
                "substitution_note_si": (
                    sanitize_sinhala_text(item.substitution_note_si)
                    if item.substitution_note_si is not None
                    else None
                ),
            }
        )
        for item in payload.ingredients
    ]
    sanitized_steps = [
        step.model_copy(
            update={
                "stage_label_si": sanitize_sinhala_text(step.stage_label_si),
                "written_si": sanitize_sinhala_text(step.written_si),
                "spoken_script_si": sanitize_sinhala_text(step.spoken_script_si),
            }
        )
        for step in payload.steps
    ]
    return payload.model_copy(
        update={
            "ingredients_spoken_script_si": sanitize_sinhala_text(
                payload.ingredients_spoken_script_si
            ),
            "ingredients": sanitized_ingredients,
            "steps": sanitized_steps,
            "homeowner_note": (
                sanitize_sinhala_text(payload.homeowner_note)
                if payload.homeowner_note is not None
                else None
            ),
        }
    )


def _modified_payload_has_foreign_script(payload: ModifiedRecipePayload) -> bool:
    candidates = [
        payload.ingredients_spoken_script_si,
        payload.homeowner_note or "",
        *[item.name_si for item in payload.ingredients],
        *[item.display_quantity_si for item in payload.ingredients],
        *[item.substitution_note_si or "" for item in payload.ingredients],
        *[step.stage_label_si for step in payload.steps],
        *[step.written_si for step in payload.steps],
        *[step.spoken_script_si for step in payload.steps],
    ]
    return any(contains_foreign_script(value) for value in candidates)


def _merge_badge(existing: list[str], new_badge: str) -> list[str]:
    cleaned = new_badge.strip()
    if not cleaned:
        return list(existing)
    if cleaned in existing:
        return list(existing)
    return [*existing, cleaned]


def _build_scaled_ingredients_spoken(ingredients: list[dict], servings: int) -> str:
    parts = [
        f"{item['name_si']} {item['display_quantity_si']}"
        for item in ingredients
        if item.get("name_si") and item.get("display_quantity_si")
    ]
    if not parts:
        return "අමුද්‍රව්‍ය ප්‍රමාණය නව ගණනට අනුව සකස් කර ඇත."
    return f"දැන් {servings} දෙනෙකුට අවශ්‍ය ද්‍රව්‍ය: " + ", ".join(parts) + "."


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
        mime_type = normalize_audio_mime_type(question_audio_mime_type)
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
async def open_checkpointer(checkpoint_db_path: str):
    Path(checkpoint_db_path).parent.mkdir(parents=True, exist_ok=True)
    async with AsyncSqliteSaver.from_conn_string(checkpoint_db_path) as checkpointer:
        await checkpointer.setup()
        yield checkpointer


def build_chef_graph(
    checkpointer: Any,
    recipe_repository: RecipeRepository,
    speech_service: SpeechService,
    settings: Settings,
    recipe_version_repository: RecipeVersionRepository | None = None,
    genai_client: Any | None = None,
):
    async def load_context(state: ChefState) -> dict:
        recipe_model = recipe_repository.get_by_id(state["recipe_id"])
        if recipe_model is None:
            raise ValueError(f"Recipe not found: {state['recipe_id']}")
        if recipe_version_repository is not None:
            recipe_version_repository.ensure_initial_version(recipe_model)
            active_version = recipe_version_repository.get_active_version(recipe_model.id)
            recipe_model = apply_version_to_recipe(recipe_model, active_version)

        recipe_dict = recipe_model.model_dump()
        culinary_rules = load_culinary_rules()
        current_servings = (
            state.get("current_servings")
            or recipe_dict.get("current_servings")
            or recipe_dict["base_servings"]
        )
        return {
            "recipe": recipe_dict,
            "culinary_rules": culinary_rules,
            "current_servings": current_servings,
            "ui_actions": [],
        }

    async def _run_recipe_modification(
        active_client: Any,
        active_recipe: dict,
        culinary_rules: dict,
        modification_instruction: str,
    ) -> ModifiedRecipePayload:
        prompt = build_recipe_modification_prompt(
            active_recipe=active_recipe,
            culinary_rules=culinary_rules,
            modification_instruction=modification_instruction,
        )

        async def _invoke_modify():
            return await active_client.aio.models.generate_content(
                model=settings.gemini_text_model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=ModifiedRecipePayload,
                    temperature=0.25,
                ),
            )

        response = await call_with_retry(_invoke_modify)
        payload = _sanitize_modified_payload(
            ModifiedRecipePayload.model_validate_json(response.text)
        )
        if _modified_payload_has_foreign_script(payload):
            async def _invoke_repair():
                return await active_client.aio.models.generate_content(
                    model=settings.gemini_text_model,
                    contents=build_sinhala_repair_prompt(payload.model_dump_json()),
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=ModifiedRecipePayload,
                        temperature=0.1,
                    ),
                )

            repaired = await call_with_retry(_invoke_repair)
            payload = _sanitize_modified_payload(
                ModifiedRecipePayload.model_validate_json(repaired.text)
            )
        return payload

    async def _apply_selective_audio_and_save(
        *,
        active_recipe: dict,
        modified: ModifiedRecipePayload,
        change_label_si: str,
        current_servings: int,
    ) -> dict:
        recipe_id = active_recipe["id"]
        next_ver = (
            recipe_version_repository.get_next_version_number(recipe_id)
            if recipe_version_repository is not None
            else uuid4().hex[:6]
        )
        prev_steps_by_num = {
            step["step_number"]: step for step in active_recipe.get("steps", [])
        }
        prev_ing_script = prepare_tts_script(
            active_recipe.get("ingredients_spoken_script_si", "")
        )
        new_ing_script = modified.ingredients_spoken_script_si

        semaphore = asyncio.Semaphore(settings.tts_max_concurrency)

        async def _bounded_tts(script: str, key: str) -> str:
            async with semaphore:
                return await speech_service.synthesize_sinhala_speech(script, key)

        if prepare_tts_script(new_ing_script) != prev_ing_script:
            ingredients_audio_task: Any = _bounded_tts(
                new_ing_script,
                f"recipes/{recipe_id}/v{next_ver}-ingredients.mp3",
            )
        else:
            ingredients_audio_task = asyncio.sleep(
                0,
                result=active_recipe["ingredients_audio_url"],
            )

        ordered_steps = sorted(modified.steps, key=lambda item: item.step_number)
        step_audio_tasks = []
        for step in ordered_steps:
            prev_step = prev_steps_by_num.get(step.step_number)
            prev_spoken = (
                prepare_tts_script(prev_step.get("spoken_script_si", ""))
                if prev_step
                else ""
            )
            if (
                prev_step is not None
                and prev_step.get("audio_url")
                and prepare_tts_script(step.spoken_script_si) == prev_spoken
            ):
                step_audio_tasks.append(
                    asyncio.sleep(0, result=prev_step["audio_url"])
                )
            else:
                step_audio_tasks.append(
                    _bounded_tts(
                        step.spoken_script_si,
                        f"recipes/{recipe_id}/v{next_ver}-step-{step.step_number}.mp3",
                    )
                )

        audio_results = await asyncio.gather(ingredients_audio_task, *step_audio_tasks)
        new_ingredients_audio_url = audio_results[0]
        new_step_audio_urls = audio_results[1:]

        localized_steps = [
            LocalizedStep(
                step_number=step.step_number,
                stage_label_si=step.stage_label_si.strip() or None,
                written_si=step.written_si,
                spoken_script_si=step.spoken_script_si,
                written_en=(
                    step.written_en.strip()
                    or (prev_steps_by_num.get(step.step_number) or {}).get("written_en")
                    or None
                ),
                timestamp_seconds=max(0, step.timestamp_seconds),
                audio_url=new_step_audio_urls[idx],
                is_inferred=(
                    bool(step.is_inferred)
                    if step.is_inferred is not None
                    else bool((prev_steps_by_num.get(step.step_number) or {}).get("is_inferred", False))
                ),
                has_estimated_params=(
                    bool(step.has_estimated_params)
                    if step.has_estimated_params is not None
                    else bool((prev_steps_by_num.get(step.step_number) or {}).get("has_estimated_params", False))
                ),
            )
            for idx, step in enumerate(ordered_steps)
        ]

        next_note = (
            modified.homeowner_note
            if modified.homeowner_note is not None
            else active_recipe.get("homeowner_note")
        )
        next_changes = _merge_badge(
            list(active_recipe.get("applied_changes") or []),
            change_label_si,
        )

        if recipe_version_repository is not None:
            recipe_version_repository.create_new_active_version(
                recipe_id=recipe_id,
                change_label_si=change_label_si,
                servings=current_servings,
                homeowner_note=next_note,
                ingredients=modified.ingredients,
                ingredients_spoken_script_si=new_ing_script,
                ingredients_audio_url=new_ingredients_audio_url,
                steps=localized_steps,
                applied_changes=next_changes,
            )

        return {
            "type": "update_recipe",
            "ingredients": [item.model_dump() for item in modified.ingredients],
            "steps": [step.model_dump() for step in localized_steps],
            "ingredients_audio_url": new_ingredients_audio_url,
            "homeowner_note": next_note,
            "applied_change_label": change_label_si,
            "applied_changes": next_changes,
            "is_modified": True,
        }

    async def guardrail_check(state: ChefState) -> dict:
        status, reason = classify_guardrail(state.get("question_text"))
        return {
            "guardrail_status": status,
            "guardrail_reason": reason,
        }

    def _route_after_guardrail(state: ChefState) -> str:
        return "blocked" if state.get("guardrail_status") != "allow" else "allow"

    async def refuse_reply(state: ChefState) -> dict:
        status = state.get("guardrail_status")
        refusal_text = (
            UNSAFE_REFUSAL_SI
            if status == "unsafe_food"
            else OUT_OF_SCOPE_REFUSAL_SI
        )
        chat_history = list(state.get("chat_history") or [])
        user_label = (state.get("question_text") or "").strip() or "[Voice question]"
        updated_history = [
            *chat_history,
            {"role": "user", "text": user_label},
            {"role": "model", "text": refusal_text},
        ][-MAX_HISTORY_MESSAGES:]
        return {
            "pending_reply_text_si": refusal_text,
            "ui_actions": [],
            "chat_history": updated_history,
        }

    async def reason_and_act(state: ChefState) -> dict:
        active_client = genai_client or create_genai_client()
        recipe = dict(state["recipe"])
        culinary_rules = state["culinary_rules"]
        current_step = int(state.get("current_step") or 0)
        current_servings = int(
            state.get("current_servings")
            or recipe.get("current_servings")
            or recipe["base_servings"]
        )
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

        ui_actions: list[dict] = []
        updated_servings = current_servings
        working_contents = list(contents)
        raw_reply = ""

        for round_index in range(MAX_TOOL_ROUNDS + 1):
            round_config = (
                generation_config
                if round_index < MAX_TOOL_ROUNDS
                else types.GenerateContentConfig(system_instruction=system_instruction)
            )
            response = await active_client.aio.models.generate_content(
                model=settings.gemini_text_model,
                contents=working_contents,
                config=round_config,
            )
            function_calls = getattr(response, "function_calls", None) or []
            if not function_calls or round_index >= MAX_TOOL_ROUNDS:
                raw_reply = response.text or ""
                break

            function_response_parts: list[types.Part] = []
            for call in function_calls:
                args = dict(getattr(call, "args", None) or {})
                if call.name == "lookup_kitchen_kb":
                    tool_result = lookup_kitchen_kb(
                        culinary_rules=culinary_rules,
                        query=str(args.get("query") or user_history_text),
                        category=str(args.get("category") or "all"),
                    )
                elif call.name == "scale_servings":
                    target_servings = int(args.get("target_servings", current_servings))
                    source_base = (
                        recipe.get("current_servings")
                        or recipe["base_servings"]
                    )
                    action_payload = scale_servings(
                        ingredients=recipe["ingredients"],
                        base_servings=source_base,
                        target_servings=target_servings,
                    )
                    updated_servings = action_payload["target_servings"]
                    if recipe_version_repository is not None:
                        next_ver = recipe_version_repository.get_next_version_number(
                            recipe["id"]
                        )
                        scaled_spoken = _build_scaled_ingredients_spoken(
                            action_payload["ingredients"],
                            updated_servings,
                        )
                        scaled_audio_url = (
                            await speech_service.synthesize_sinhala_speech(
                                scaled_spoken,
                                f"recipes/{recipe['id']}/v{next_ver}-ingredients.mp3",
                            )
                        )
                        servings_badge = f"{updated_servings} දෙනෙකුට"
                        existing_changes = [
                            item
                            for item in (recipe.get("applied_changes") or [])
                            if "දෙනෙකුට" not in item
                        ]
                        next_changes = [*existing_changes, servings_badge]
                        scaled_models = [
                            LocalizedIngredient(**item)
                            for item in action_payload["ingredients"]
                        ]
                        step_models = [
                            LocalizedStep(**step) for step in recipe.get("steps", [])
                        ]
                        recipe_version_repository.create_new_active_version(
                            recipe_id=recipe["id"],
                            change_label_si=servings_badge,
                            servings=updated_servings,
                            homeowner_note=recipe.get("homeowner_note"),
                            ingredients=scaled_models,
                            ingredients_spoken_script_si=scaled_spoken,
                            ingredients_audio_url=scaled_audio_url,
                            steps=step_models,
                            applied_changes=next_changes,
                        )
                        action_payload["ingredients_audio_url"] = scaled_audio_url
                        action_payload["applied_change_label"] = servings_badge
                        action_payload["applied_changes"] = next_changes
                        action_payload["is_modified"] = True
                        recipe["ingredients"] = action_payload["ingredients"]
                        recipe["current_servings"] = updated_servings
                        recipe["applied_changes"] = next_changes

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
                elif call.name == "modify_recipe":
                    modification_instruction = str(
                        args.get("modification_instruction") or user_history_text
                    )
                    mod_status, _ = classify_guardrail(modification_instruction)
                    if mod_status == "unsafe_food":
                        tool_result = {
                            "error": "Modification blocked due to food safety rules.",
                            "food_safety_rules": culinary_rules.get("food_safety_rules", []),
                        }
                    else:
                        change_label_si = sanitize_sinhala_text(
                            str(args.get("change_label_si") or "වෙනස් කළා")
                        )
                        modified_payload = await _run_recipe_modification(
                            active_client=active_client,
                            active_recipe=recipe,
                            culinary_rules=culinary_rules,
                            modification_instruction=modification_instruction,
                        )
                        update_action = await _apply_selective_audio_and_save(
                            active_recipe=recipe,
                            modified=modified_payload,
                            change_label_si=change_label_si,
                            current_servings=updated_servings,
                        )
                        ui_actions.append(update_action)
                        recipe["ingredients"] = update_action["ingredients"]
                        recipe["steps"] = update_action["steps"]
                        recipe["ingredients_audio_url"] = update_action["ingredients_audio_url"]
                        recipe["homeowner_note"] = update_action["homeowner_note"]
                        recipe["applied_changes"] = update_action["applied_changes"]
                        tool_result = {
                            "applied_change_label": change_label_si,
                            "updated_ingredients_count": len(update_action["ingredients"]),
                            "updated_steps_count": len(update_action["steps"]),
                        }
                elif call.name == "reset_recipe_to_default":
                    if recipe_version_repository is not None:
                        restored = recipe_version_repository.reset_to_default(
                            recipe["id"]
                        )
                        if restored is not None:
                            updated_servings = restored.servings
                            reset_action = {
                                "type": "reset_recipe",
                                "target_servings": restored.servings,
                                "ingredients": [
                                    item.model_dump() for item in restored.ingredients
                                ],
                                "steps": [
                                    step.model_dump() for step in restored.steps
                                ],
                                "ingredients_audio_url": restored.ingredients_audio_url,
                                "homeowner_note": restored.homeowner_note,
                                "applied_change_label": "මුල් පිටපත",
                                "applied_changes": [],
                                "is_modified": False,
                            }
                            ui_actions.append(reset_action)
                            tool_result = {"status": "restored_to_default", "servings": restored.servings}
                        else:
                            tool_result = {"status": "already_default"}
                    else:
                        tool_result = {"status": "versioning_unavailable"}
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
            working_contents = [
                *working_contents,
                model_content,
                types.Content(role="user", parts=function_response_parts),
            ]

        return {
            "current_servings": updated_servings,
            "pending_reply_text_si": raw_reply,
            "ui_actions": ui_actions,
        }

    async def verify_reply(state: ChefState) -> dict:
        active_client = genai_client or create_genai_client()
        cleaned_reply = _clean_spoken_sinhala(state.get("pending_reply_text_si", ""))
        if contains_foreign_script(cleaned_reply):
            async def _invoke_reply_repair():
                return await active_client.aio.models.generate_content(
                    model=settings.gemini_text_model,
                    contents=(
                        "The Sinhala reply below contains leaked non-Sinhala foreign characters "
                        "(or Latin letters). Rewrite ONLY those leaked words into pure, natural "
                        "spoken Sri Lankan Sinhala Unicode script. Keep plain text only, 2 to 4 "
                        "short sentences, no markdown or emojis:\n\n"
                        f"{cleaned_reply}"
                    ),
                    config=types.GenerateContentConfig(temperature=0.1),
                )

            repaired_reply = await call_with_retry(_invoke_reply_repair)
            if getattr(repaired_reply, "text", None):
                cleaned_reply = _clean_spoken_sinhala(repaired_reply.text)

        if UNSAFE_CHEMICAL_PATTERN.search(cleaned_reply):
            cleaned_reply = UNSAFE_REFUSAL_SI

        chat_history = list(state.get("chat_history") or [])
        user_label = (state.get("question_text") or "").strip() or "[Voice question]"
        updated_history = [
            *chat_history,
            {"role": "user", "text": user_label},
            {"role": "model", "text": cleaned_reply},
        ][-MAX_HISTORY_MESSAGES:]
        return {
            "pending_reply_text_si": cleaned_reply,
            "chat_history": updated_history,
        }

    async def speak_reply(state: ChefState) -> dict:
        final_reply = _clean_spoken_sinhala(state.get("pending_reply_text_si", ""))
        audio_key = f"qa/{state['recipe_id']}/{uuid4().hex[:12]}.mp3"
        reply_audio_url = await speech_service.synthesize_sinhala_speech(
            final_reply,
            audio_key,
        )
        return {
            "final_reply_text_si": final_reply,
            "reply_audio_url": reply_audio_url,
            "question_audio_bytes": None,
            "question_audio_mime_type": None,
            "guardrail_reason": None,
            "recipe": {},
            "culinary_rules": {},
        }

    builder = StateGraph(ChefState)
    builder.add_node("load_context", load_context)
    builder.add_node("guardrail_check", guardrail_check)
    builder.add_node("refuse_reply", refuse_reply)
    builder.add_node("reason_and_act", reason_and_act)
    builder.add_node("verify_reply", verify_reply)
    builder.add_node("speak_reply", speak_reply)
    builder.add_edge(START, "load_context")
    builder.add_edge("load_context", "guardrail_check")
    builder.add_conditional_edges(
        "guardrail_check",
        _route_after_guardrail,
        {
            "blocked": "refuse_reply",
            "allow": "reason_and_act",
        },
    )
    builder.add_edge("refuse_reply", "speak_reply")
    builder.add_edge("reason_and_act", "verify_reply")
    builder.add_edge("verify_reply", "speak_reply")
    builder.add_edge("speak_reply", END)
    return builder.compile(checkpointer=checkpointer)
