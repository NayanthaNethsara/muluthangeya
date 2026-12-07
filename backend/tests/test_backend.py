import json
import sys
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.agent import (
    build_chef_graph,
    lookup_kitchen_kb,
    normalize_audio_mime_type,
    open_checkpointer,
    scale_servings,
    show_video_moment,
)
from app.core.config import load_settings
from app.db import SQLiteDatabase
from app.kb import load_culinary_rules
from app.main import create_app
from app.repositories import (
    JobRepository,
    RecipeRepository,
    RecipeVersionRepository,
)
from app.schemas import (
    JobStatus,
    LocalizedIngredient,
    LocalizedStep,
    RecipeResponse,
    extract_youtube_video_id,
)
from app.services import (
    RecipePipeline,
    SpeechService,
    StorageService,
    contains_foreign_script,
    encode_audio_to_mp3,
    prepare_tts_script,
    sanitize_sinhala_text,
)
import app.services.tts_service as tts_service_module


def _make_pcm_silence(duration_ms: int = 200, sample_rate: int = 24000) -> bytes:
    sample_count = int(sample_rate * (duration_ms / 1000))
    return b"\x00\x00" * sample_count


class _MockAsyncModels:
    def __init__(self, handler):
        self._handler = handler

    async def generate_content(self, **kwargs):
        return await self._handler(**kwargs)


class _MockGenAIClient:
    def __init__(self, handler):
        self.aio = SimpleNamespace(models=_MockAsyncModels(handler))


def _make_tts_response():
    pcm_bytes = _make_pcm_silence()
    inline_data = SimpleNamespace(data=pcm_bytes, mime_type="audio/L16;rate=24000")
    part = SimpleNamespace(inline_data=inline_data, text=None)
    candidate = SimpleNamespace(content=SimpleNamespace(parts=[part]))
    return SimpleNamespace(candidates=[candidate], text=None, function_calls=None)


def test_extract_youtube_video_id_variants():
    assert (
        extract_youtube_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
        == "dQw4w9WgXcQ"
    )
    assert (
        extract_youtube_video_id("https://youtu.be/dQw4w9WgXcQ?si=123")
        == "dQw4w9WgXcQ"
    )
    assert (
        extract_youtube_video_id("https://youtube.com/shorts/abcDEF12345")
        == "abcDEF12345"
    )

    with pytest.raises(ValueError):
        extract_youtube_video_id("https://vimeo.com/123456")

    with pytest.raises(ValueError):
        extract_youtube_video_id("not-a-url")


def test_scale_servings_rules():
    ingredients = [
        {
            "id": "ing-1",
            "name_si": "කුකුල් මස්",
            "original_name_en": "Chicken",
            "quantity": 500.0,
            "unit": "g",
            "display_quantity_si": "ග්‍රෑම් 500",
            "category": "protein",
            "is_estimated": False,
        },
        {
            "id": "ing-2",
            "name_si": "ලුණු",
            "original_name_en": "Salt",
            "quantity": 1.0,
            "unit": "tsp",
            "display_quantity_si": "තේ හැඳි 1",
            "category": "salt",
            "is_estimated": True,
        },
        {
            "id": "ing-3",
            "name_si": "ගම්මිරිස් කුඩු",
            "original_name_en": "Black pepper",
            "quantity": 1.0,
            "unit": "tsp",
            "display_quantity_si": "තේ හැඳි 1",
            "category": "spice",
            "is_estimated": False,
        },
    ]

    same = scale_servings(ingredients, base_servings=4, target_servings=4)
    assert same["ingredients"][0]["quantity"] == 500.0
    assert same["ingredients"][1]["quantity"] == 1.0

    doubled = scale_servings(ingredients, base_servings=4, target_servings=8)
    assert doubled["target_servings"] == 8
    assert doubled["ingredients"][0]["quantity"] == 1000.0
    assert doubled["ingredients"][1]["quantity"] == 1.75
    assert doubled["ingredients"][2]["quantity"] == 1.75

    halved = scale_servings(ingredients, base_servings=4, target_servings=2)
    assert halved["ingredients"][0]["quantity"] == 250.0
    assert halved["ingredients"][1]["quantity"] == 0.5


def test_show_video_moment_payload():
    action = show_video_moment("dQw4w9WgXcQ", 95, "ලූණු බදින ආකාරය බලන්න")
    assert action == {
        "type": "show_video_moment",
        "timestamp_seconds": 95,
        "label_si": "ලූණු බදින ආකාරය බලන්න",
        "video_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=95s",
    }


@pytest.mark.asyncio
async def test_encode_audio_to_mp3_produces_valid_mp3():
    pcm_bytes = _make_pcm_silence(duration_ms=250, sample_rate=24000)
    mp3_bytes = await encode_audio_to_mp3(pcm_bytes, "audio/L16;rate=24000")
    assert len(mp3_bytes) > 100
    assert mp3_bytes.startswith(b"ID3") or mp3_bytes[:2] in {b"\xff\xfb", b"\xff\xf3"}


@pytest.mark.asyncio
async def test_process_recipe_job_pipeline(tmp_path, monkeypatch):
    db_path = str(tmp_path / "test.db")
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "gemini")

    settings = load_settings(database_path=db_path)
    database = SQLiteDatabase(db_path)
    database.initialize()
    job_repository = JobRepository(database)
    recipe_repository = RecipeRepository(database)

    job = job_repository.create(
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        homeowner_note="4 guests, mild chili",
    )
    tts_calls: list[str] = []
    text_models_used: dict[str, str] = {}

    async def fake_generate_content(**kwargs):
        model = kwargs["model"]
        if "tts" in model:
            tts_calls.append(str(kwargs["contents"]))
            return _make_tts_response()

        contents = kwargs["contents"]
        if isinstance(contents, str) and not contents.startswith("Audit this extracted recipe"):
            text_models_used["localize"] = model
            payload = {
                "title_si": "ක්‍රීම් සුදුළූණු කුකුල් මස්",
                "summary_si": "මද ගින්නේ පිසගන්නා රසවත් සුදුළූණු කුකුල් මස් වට්ටෝරුවකි.",
                "ingredients_spoken_script_si": "මේකට කුකුල් මස් ග්‍රෑම් පන්සීයක් සහ ලුණු තේ හැන්දක් දළ වශයෙන් ගන්න.",
                "ingredients": [
                    {
                        "id": "ing-1",
                        "name_si": "කුකුල් මස්",
                        "original_name_en": "Chicken breast",
                        "quantity": 500.0,
                        "unit": "g",
                        "display_quantity_si": "ග්‍රෑම් 500",
                        "category": "protein",
                        "is_estimated": False,
                        "substitution_note_si": None,
                    },
                    {
                        "id": "ing-2",
                        "name_si": "ලුණු",
                        "original_name_en": "Salt",
                        "quantity": 1.0,
                        "unit": "tsp",
                        "display_quantity_si": "තේ හැඳි 1",
                        "category": "salt",
                        "is_estimated": True,
                        "substitution_note_si": None,
                    },
                ],
                "steps": [
                    {
                        "step_number": 1,
                        "stage_label_si": "මස් බැදීම",
                        "written_si": "තෙල් රත් කරලා කුකුල් මස් රන්වන් පාට වෙනකම් බැදගන්න.",
                        "spoken_script_si": "මුලින්ම තෙල් ටිකක් රත් කරලා කුකුල් මස් රන්වන් පාට වෙනකම් බැදගන්න.",
                        "written_en": "Sear chicken until golden.",
                        "timestamp_seconds": 35,
                    },
                    {
                        "step_number": 2,
                        "stage_label_si": "මද ගින්නේ පිසීම",
                        "written_si": "මද ගින්නේ විනාඩි දහයක් උයාගන්න.",
                        "spoken_script_si": "ඊට පස්සේ මද ගින්නේ විනාඩි දහයක් උයාගන්න.",
                        "written_en": "Simmer on low heat for 10 minutes.",
                        "timestamp_seconds": 90,
                    },
                ],
            }
            return SimpleNamespace(text=json.dumps(payload, ensure_ascii=False))

        extracted_payload = {
            "title_en": "Creamy Garlic Chicken",
            "base_servings": 4,
            "cooking_method": "pan-searing",
            "ingredients": [
                {
                    "name_en": "Chicken breast",
                    "quantity": 1.1,
                    "unit": "lb",
                    "category": "protein",
                    "is_estimated": False,
                },
                {
                    "name_en": "Salt",
                    "quantity": 1.0,
                    "unit": "tsp",
                    "category": "salt",
                    "is_estimated": True,
                },
            ],
            "steps": [
                {
                    "step_number": 1,
                    "stage_label_en": "Sear Chicken",
                    "instruction_en": "Sear chicken until golden.",
                    "timestamp_seconds": 35,
                },
                {
                    "step_number": 2,
                    "stage_label_en": "Simmer",
                    "instruction_en": "Simmer on low heat for 10 minutes.",
                    "timestamp_seconds": 90,
                },
            ],
        }
        if not isinstance(contents, str):
            text_models_used["extract"] = model
        return SimpleNamespace(text=json.dumps(extracted_payload, ensure_ascii=False))

    client = _MockGenAIClient(fake_generate_content)
    storage_service = StorageService(settings)
    speech_service = SpeechService(settings, storage_service, genai_client=client)
    pipeline = RecipePipeline(
        settings=settings,
        job_repository=job_repository,
        recipe_repository=recipe_repository,
        speech_service=speech_service,
        genai_client=client,
    )
    recipe_id = await pipeline.process_job(
        job.id,
        job.youtube_url,
        homeowner_note="4 guests, mild chili",
    )

    updated_job = job_repository.get_by_id(job.id)
    assert updated_job is not None
    assert updated_job.status == JobStatus.COMPLETED
    assert updated_job.recipe_id == recipe_id

    recipe = recipe_repository.get_by_id(recipe_id)
    assert recipe is not None
    assert recipe.title_si == "ක්‍රීම් සුදුළූණු කුකුල් මස්"
    assert recipe.homeowner_note == "4 guests, mild chili"
    assert recipe.summary_si == "මද ගින්නේ පිසගන්නා රසවත් සුදුළූණු කුකුල් මස් වට්ටෝරුවකි."
    assert recipe.steps[0].stage_label_si == "මස් බැදීම"
    assert recipe.steps[0].written_en == "Sear chicken until golden."
    assert len(tts_calls) == 3
    assert text_models_used == {
        "extract": settings.gemini_extract_model,
        "localize": settings.gemini_text_model,
    }
    assert settings.gemini_extract_model == "gemini-3.5-flash-lite"
    assert settings.gemini_text_model == "gemini-3.8-flash"
    assert (audio_dir / "recipes" / recipe_id / "ingredients.mp3").exists()
    assert (audio_dir / "recipes" / recipe_id / "step-1.mp3").exists()
    assert (audio_dir / "recipes" / recipe_id / "step-2.mp3").exists()


@pytest.mark.asyncio
async def test_langgraph_qa_tools_and_checkpoint_persistence(tmp_path, monkeypatch):
    db_path = str(tmp_path / "test.db")
    checkpoint_db_path = str(tmp_path / "checkpoints.db")
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "gemini")

    settings = load_settings(database_path=db_path, checkpoint_db_path=checkpoint_db_path)
    database = SQLiteDatabase(db_path)
    database.initialize()
    recipe_repository = RecipeRepository(database)

    recipe = RecipeResponse(
        id="rec-123",
        youtube_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        youtube_video_id="dQw4w9WgXcQ",
        title_en="Garlic Chicken",
        title_si="සුදුළූණු කුකුල් මස්",
        base_servings=4,
        cooking_method="pan-searing",
        ingredients=[
            LocalizedIngredient(
                id="ing-1",
                name_si="කුකුල් මස්",
                original_name_en="Chicken",
                quantity=500.0,
                unit="g",
                display_quantity_si="ග්‍රෑම් 500",
                category="protein",
                is_estimated=False,
            ),
            LocalizedIngredient(
                id="ing-2",
                name_si="ලුණු",
                original_name_en="Salt",
                quantity=1.0,
                unit="tsp",
                display_quantity_si="තේ හැඳි 1",
                category="salt",
                is_estimated=False,
            ),
        ],
        ingredients_spoken_script_si="කුකුල් මස් ග්‍රෑම් පන්සීයක් සහ ලුණු තේ හැන්දක් ගන්න.",
        ingredients_audio_url="http://testserver/audio/recipes/rec-123/ingredients.mp3",
        steps=[
            LocalizedStep(
                step_number=1,
                written_si="කුකුල් මස් බැදගන්න.",
                spoken_script_si="කුකුල් මස් බැදගන්න.",
                timestamp_seconds=45,
                audio_url="http://testserver/audio/recipes/rec-123/step-1.mp3",
            )
        ],
        created_at="2026-12-02T00:00:00Z",
    )
    recipe_repository.save(recipe)

    call_counter = {"text_calls": 0}

    async def fake_generate_content(**kwargs):
        model = kwargs["model"]
        if "tts" in model:
            return _make_tts_response()

        call_counter["text_calls"] += 1
        turn = call_counter["text_calls"]
        if turn == 1:
            return SimpleNamespace(
                text=None,
                function_calls=[
                    SimpleNamespace(name="scale_servings", args={"target_servings": 8})
                ],
                candidates=[SimpleNamespace(content=SimpleNamespace(role="model", parts=[]))],
            )
        if turn == 2:
            return SimpleNamespace(
                text="* හය හෝ අට දෙනෙකුට කුකුල් මස් කිලෝ එකක් ගන්න. ලුණු ටික පරිස්සමෙන් රස බලලා දාන්න. භාජනය ටිකක් ලොකු එකක් ගන්න. විනාඩි කිහිපයක් වැඩිපුර උයන්න. අමතර වාක්‍යයකි.",
                function_calls=None,
            )
        if turn == 3:
            return SimpleNamespace(
                text=None,
                function_calls=[
                    SimpleNamespace(
                        name="show_video_moment",
                        args={
                            "timestamp_seconds": 45,
                            "label_si": "කුකුල් මස් බැදෙන පාට බලන්න",
                        },
                    )
                ],
                candidates=[SimpleNamespace(content=SimpleNamespace(role="model", parts=[]))],
            )
        return SimpleNamespace(
            text="රන්වන් පාට වෙනකම් බැදගන්න. වීඩියෝවේ පෙන්වන කොටස බලන්න.",
            function_calls=None,
        )

    client = _MockGenAIClient(fake_generate_content)
    storage_service = StorageService(settings)
    speech_service = SpeechService(settings, storage_service, genai_client=client)

    async with open_checkpointer(checkpoint_db_path) as checkpointer:
        graph = build_chef_graph(
            checkpointer=checkpointer,
            recipe_repository=recipe_repository,
            speech_service=speech_service,
            settings=settings,
            genai_client=client,
        )
        config = {"configurable": {"thread_id": "rec-123"}}

        first_result = await graph.ainvoke(
            {
                "recipe_id": "rec-123",
                "current_step": 1,
                "question_text": "8 දෙනෙකුට හදන්නේ කොහොමද?",
                "question_audio_bytes": b"fake-audio-bytes",
                "question_audio_mime_type": "audio/webm",
            },
            config=config,
        )
        assert "*" not in first_result["final_reply_text_si"]
        assert len(first_result["ui_actions"]) == 1
        assert first_result["ui_actions"][0]["type"] == "scale_servings"
        assert first_result["ui_actions"][0]["target_servings"] == 8
        assert first_result["ui_actions"][0]["ingredients"][0]["quantity"] == 1000.0
        assert first_result["ui_actions"][0]["ingredients"][1]["quantity"] == 1.75
        assert "rec-123" in first_result["reply_audio_url"]

        snapshot_after_turn_1 = await graph.aget_state(config)
        assert snapshot_after_turn_1.values["question_audio_bytes"] is None
        assert len(snapshot_after_turn_1.values["chat_history"]) == 2

        second_result = await graph.ainvoke(
            {
                "recipe_id": "rec-123",
                "current_step": 1,
                "question_text": "පාට කොහොමද බලන්නේ?",
            },
            config=config,
        )
        assert second_result["ui_actions"][0]["type"] == "show_video_moment"
        assert second_result["ui_actions"][0]["timestamp_seconds"] == 45
        snapshot_after_turn_2 = await graph.aget_state(config)
        assert len(snapshot_after_turn_2.values["chat_history"]) == 4


@pytest.mark.asyncio
async def test_fastapi_routes_end_to_end(tmp_path, monkeypatch):
    db_path = str(tmp_path / "api.db")
    checkpoint_db_path = str(tmp_path / "api_checkpoints.db")
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "gemini")

    async def fake_generate_content(**kwargs):
        model = kwargs["model"]
        if "tts" in model:
            return _make_tts_response()
        contents = kwargs["contents"]
        if isinstance(contents, list):
            return SimpleNamespace(
                text="ලුණු ටික පරිස්සමෙන් දාන්න. රස බලලා ගන්න.",
                function_calls=None,
            )
        if isinstance(contents, str) and not contents.startswith("Audit this extracted recipe"):
            return SimpleNamespace(
                text=json.dumps(
                    {
                        "title_si": "තක්කාලි සුප්",
                        "ingredients_spoken_script_si": "තක්කාලි ග්‍රෑම් පන්සීයක් ගන්න.",
                        "ingredients": [
                            {
                                "id": "ing-1",
                                "name_si": "තක්කාලි",
                                "original_name_en": "Tomatoes",
                                "quantity": 500.0,
                                "unit": "g",
                                "display_quantity_si": "ග්‍රෑම් 500",
                                "category": "produce",
                                "is_estimated": False,
                                "substitution_note_si": None,
                            }
                        ],
                        "steps": [
                            {
                                "step_number": 1,
                                "written_si": "තක්කාලි තම්බා බ්ලෙන්ඩ් කරගන්න.",
                                "spoken_script_si": "තක්කාලි ටික තම්බලා හොඳට බ්ලෙන්ඩ් කරගන්න.",
                                "timestamp_seconds": 20,
                            }
                        ],
                    },
                    ensure_ascii=False,
                )
            )
        return SimpleNamespace(
            text=json.dumps(
                {
                    "title_en": "Tomato Soup",
                    "base_servings": 2,
                    "cooking_method": "simmering",
                    "ingredients": [
                        {
                            "name_en": "Tomatoes",
                            "quantity": 500.0,
                            "unit": "g",
                            "category": "produce",
                            "is_estimated": False,
                        }
                    ],
                    "steps": [
                        {
                            "step_number": 1,
                            "instruction_en": "Simmer and blend tomatoes.",
                            "timestamp_seconds": 20,
                        }
                    ],
                }
            )
        )

    settings = load_settings(database_path=db_path, checkpoint_db_path=checkpoint_db_path)
    app = create_app(
        settings=settings,
        genai_client=_MockGenAIClient(fake_generate_content),
    )

    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as http_client:
            health_response = await http_client.get("/health")
            assert health_response.status_code == 200
            assert "x-request-id" in health_response.headers

            assert (await http_client.get("/auth/me")).status_code == 401
            assert (await http_client.get("/recipes")).status_code == 401
            assert (
                await http_client.post(
                    "/jobs",
                    json={"youtube_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"},
                )
            ).status_code == 401

            bad_login = await http_client.post(
                "/auth/login",
                json={"username": "admin", "password": "wrong-password"},
            )
            assert bad_login.status_code == 401

            good_login = await http_client.post(
                "/auth/login",
                json={"username": "admin", "password": "muluthangeya123"},
            )
            assert good_login.status_code == 200
            token = good_login.json()["access_token"]
            auth_headers = {"Authorization": f"Bearer {token}"}

            me_response = await http_client.get("/auth/me", headers=auth_headers)
            assert me_response.status_code == 200
            assert me_response.json()["username"] == "admin"

            bad_job = await http_client.post(
                "/jobs",
                headers=auth_headers,
                json={"youtube_url": "https://example.com/not-youtube"},
            )
            assert bad_job.status_code == 422

            created_job = await http_client.post(
                "/jobs",
                headers=auth_headers,
                json={"youtube_url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"},
            )
            assert created_job.status_code == 202
            job_id = created_job.json()["id"]

            job_status = await http_client.get(f"/jobs/{job_id}", headers=auth_headers)
            assert job_status.status_code == 200
            job_data = job_status.json()
            assert job_data["status"] == "COMPLETED"
            recipe_id = job_data["recipe_id"]
            share_token = job_data["share_token"]
            assert share_token

            assert (await http_client.get(f"/recipes/{recipe_id}")).status_code == 403
            assert (
                await http_client.get(
                    f"/recipes/{recipe_id}",
                    params={"token": "wrong-token"},
                )
            ).status_code == 403

            recipe_response = await http_client.get(
                f"/recipes/{recipe_id}",
                params={"token": share_token},
            )
            assert recipe_response.status_code == 200
            assert recipe_response.json()["title_si"] == "තක්කාලි සුප්"
            assert (
                await http_client.get(
                    f"/recipes/{recipe_id}",
                    headers={"X-Share-Token": share_token},
                )
            ).status_code == 200

            recipes_list_response = await http_client.get(
                "/recipes",
                headers=auth_headers,
            )
            assert recipes_list_response.status_code == 200
            listed_ids = [item["id"] for item in recipes_list_response.json()]
            assert recipe_id in listed_ids

            ask_missing_token = await http_client.post(
                "/ask",
                data={
                    "recipe_id": recipe_id,
                    "current_step": "1",
                    "question_text": "ලුණු කොච්චර දාන්නද?",
                },
            )
            assert ask_missing_token.status_code == 403

            ask_wrong_token = await http_client.post(
                "/ask",
                data={
                    "recipe_id": recipe_id,
                    "current_step": "1",
                    "question_text": "ලුණු කොච්චර දාන්නද?",
                    "share_token": "wrong-token",
                },
            )
            assert ask_wrong_token.status_code == 403

            ask_text = await http_client.post(
                "/ask",
                data={
                    "recipe_id": recipe_id,
                    "current_step": "1",
                    "question_text": "ලුණු කොච්චර දාන්නද?",
                    "share_token": share_token,
                },
            )
            assert ask_text.status_code == 200
            assert ask_text.json()["answer_audio_url"].endswith(".mp3")

            ask_audio = await http_client.post(
                "/ask",
                headers={"X-Share-Token": share_token},
                data={"recipe_id": recipe_id, "current_step": "1"},
                files={"audio": ("question.webm", b"webm-audio-bytes", "audio/webm")},
            )
            assert ask_audio.status_code == 200
            assert ask_audio.json()["answer_text_si"]

            cached_job = await http_client.post(
                "/jobs",
                headers=auth_headers,
                json={"youtube_url": "https://youtu.be/dQw4w9WgXcQ"},
            )
            assert cached_job.status_code == 202
            cached_data = cached_job.json()
            assert cached_data["status"] == "COMPLETED"
            assert cached_data["recipe_id"] == recipe_id
            assert cached_data["share_token"] == share_token

            oversized_ask = await http_client.post(
                "/ask",
                headers={"X-Share-Token": share_token},
                data={"recipe_id": recipe_id, "current_step": "1"},
                files={
                    "audio": (
                        "too-big.webm",
                        b"x" * (settings.max_ask_audio_bytes + 1),
                        "audio/webm",
                    )
                },
            )
            assert oversized_ask.status_code == 413

            unauth_delete = await http_client.delete(f"/recipes/{recipe_id}")
            assert unauth_delete.status_code == 401

            assert (audio_dir / "recipes" / recipe_id / "ingredients.mp3").exists()
            delete_response = await http_client.delete(
                f"/recipes/{recipe_id}",
                headers=auth_headers,
            )
            assert delete_response.status_code == 204
            assert not (audio_dir / "recipes" / recipe_id).exists()
            assert (
                await http_client.get(
                    f"/recipes/{recipe_id}",
                    headers={"X-Share-Token": share_token},
                )
            ).status_code == 404
            assert (
                await http_client.delete(f"/recipes/{recipe_id}", headers=auth_headers)
            ).status_code == 404


def test_sqlite_migration_backfills_share_token(tmp_path):
    import sqlite3

    db_path = str(tmp_path / "legacy.db")
    with sqlite3.connect(db_path) as connection:
        connection.execute(
            """
            CREATE TABLE recipes (
                id TEXT PRIMARY KEY,
                youtube_url TEXT NOT NULL,
                youtube_video_id TEXT NOT NULL,
                title_en TEXT NOT NULL,
                title_si TEXT NOT NULL,
                base_servings INTEGER NOT NULL,
                cooking_method TEXT NOT NULL,
                ingredients_json TEXT NOT NULL,
                ingredients_spoken_script_si TEXT NOT NULL,
                ingredients_audio_url TEXT NOT NULL,
                steps_json TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        connection.execute(
            """
            INSERT INTO recipes VALUES (
                'legacy-1',
                'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
                'dQw4w9WgXcQ',
                'Legacy Dish',
                'පැරණි වට්ටෝරුව',
                2,
                'boiling',
                '[]',
                'අමුද්‍රව්‍ය',
                'http://testserver/audio/recipes/legacy-1/ingredients.mp3',
                '[]',
                '2026-12-01T00:00:00Z'
            )
            """
        )

    database = SQLiteDatabase(db_path)
    database.initialize()
    recipe = RecipeRepository(database).get_by_id("legacy-1")
    assert recipe is not None
    assert len(recipe.share_token) >= 24


@pytest.mark.asyncio
async def test_recipe_version_repository_and_reset_endpoint(tmp_path, monkeypatch):
    db_path = str(tmp_path / "versions.db")
    checkpoint_db_path = str(tmp_path / "versions_checkpoints.db")
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")

    settings = load_settings(database_path=db_path, checkpoint_db_path=checkpoint_db_path)
    database = SQLiteDatabase(db_path)
    database.initialize()
    recipe_repository = RecipeRepository(database)
    version_repository = RecipeVersionRepository(database)

    base_recipe = RecipeResponse(
        id="rec-ver-1",
        share_token="tok-ver-123456",
        youtube_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        youtube_video_id="dQw4w9WgXcQ",
        title_en="Tomato Soup",
        title_si="තක්කාලි සුප්",
        base_servings=2,
        current_servings=2,
        cooking_method="simmering",
        ingredients=[
            LocalizedIngredient(
                id="ing-1",
                name_si="තක්කාලි",
                original_name_en="Tomatoes",
                quantity=500.0,
                unit="g",
                display_quantity_si="ග්‍රෑම් 500",
                category="produce",
                is_estimated=False,
            )
        ],
        ingredients_spoken_script_si="තක්කාලි ග්‍රෑම් පන්සීයක් ගන්න.",
        ingredients_audio_url="http://testserver/audio/recipes/rec-ver-1/ingredients.mp3",
        steps=[
            LocalizedStep(
                step_number=1,
                written_si="තක්කාලි උයාගන්න.",
                spoken_script_si="තක්කාලි උයාගන්න.",
                timestamp_seconds=15,
                audio_url="http://testserver/audio/recipes/rec-ver-1/step-1.mp3",
            )
        ],
        created_at="2026-12-03T00:00:00Z",
    )
    recipe_repository.save(base_recipe)
    v1 = version_repository.ensure_initial_version(base_recipe)
    assert v1.version_number == 1

    scaled_ingredients = [
        base_recipe.ingredients[0].model_copy(
            update={"quantity": 1000.0, "display_quantity_si": "ග්‍රෑම් 1000"}
        )
    ]
    v2 = version_repository.create_new_active_version(
        recipe_id=base_recipe.id,
        change_label_si="4 දෙනෙකුට",
        servings=4,
        homeowner_note="Mild spice",
        ingredients=scaled_ingredients,
        ingredients_spoken_script_si="තක්කාලි කිලෝ එකක් ගන්න.",
        ingredients_audio_url="http://testserver/audio/recipes/rec-ver-1/v2-ingredients.mp3",
        steps=base_recipe.steps,
        applied_changes=["4 දෙනෙකුට"],
    )
    assert v2.version_number == 2

    app = create_app(settings=settings, genai_client=_MockGenAIClient(lambda **_: None))
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as http_client:
            fetched = await http_client.get(
                f"/recipes/{base_recipe.id}",
                headers={"X-Share-Token": base_recipe.share_token},
            )
            assert fetched.status_code == 200
            fetched_json = fetched.json()
            assert fetched_json["is_modified"] is True
            assert fetched_json["current_servings"] == 4
            assert fetched_json["ingredients"][0]["display_quantity_si"] == "ග්‍රෑම් 1000"

            assert (
                await http_client.post(f"/recipes/{base_recipe.id}/reset")
            ).status_code == 403

            reset_resp = await http_client.post(
                f"/recipes/{base_recipe.id}/reset",
                headers={"X-Share-Token": base_recipe.share_token},
            )
            assert reset_resp.status_code == 200
            reset_json = reset_resp.json()
            assert reset_json["is_modified"] is False
            assert reset_json["current_servings"] == 2
            assert reset_json["applied_changes"] == []
            assert reset_json["ingredients"][0]["display_quantity_si"] == "ග්‍රෑම් 500"
            assert (
                reset_json["ingredients_audio_url"]
                == "http://testserver/audio/recipes/rec-ver-1/ingredients.mp3"
            )


@pytest.mark.asyncio
async def test_ai_modify_recipe_selective_audio_and_reset(tmp_path, monkeypatch):
    db_path = str(tmp_path / "ai_mod.db")
    checkpoint_db_path = str(tmp_path / "ai_mod_checkpoints.db")
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "gemini")

    settings = load_settings(database_path=db_path, checkpoint_db_path=checkpoint_db_path)
    database = SQLiteDatabase(db_path)
    database.initialize()
    recipe_repository = RecipeRepository(database)
    version_repository = RecipeVersionRepository(database)

    base_recipe = RecipeResponse(
        id="rec-mod-1",
        share_token="tok-mod-123456",
        youtube_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        youtube_video_id="dQw4w9WgXcQ",
        title_en="Chili Pasta",
        title_si="මිරිස් පැස්ටා",
        base_servings=2,
        current_servings=2,
        cooking_method="boiling",
        ingredients=[
            LocalizedIngredient(
                id="ing-1",
                name_si="කෑලි මිරිස්",
                original_name_en="Red chili flakes",
                quantity=2.0,
                unit="tsp",
                display_quantity_si="තේ හැඳි 2",
                category="spice",
                is_estimated=False,
            )
        ],
        ingredients_spoken_script_si="කෑලි මිරිස් තේ හැඳි දෙකක් ගන්න.",
        ingredients_audio_url="http://testserver/audio/recipes/rec-mod-1/ingredients.mp3",
        steps=[
            LocalizedStep(
                step_number=1,
                stage_label_si="තැම්බීම",
                written_si="පැස්ටා තම්බාගන්න.",
                spoken_script_si="පැස්ටා ටික හොඳින් තම්බාගන්න.",
                written_en="Boil the pasta.",
                timestamp_seconds=10,
                audio_url="http://testserver/audio/recipes/rec-mod-1/step-1.mp3",
            ),
            LocalizedStep(
                step_number=2,
                stage_label_si="මිරිස් එක් කිරීම",
                written_si="කෑලි මිරිස් තේ හැඳි 2 දමා කලවම් කරන්න.",
                spoken_script_si="කෑලි මිරිස් තේ හැඳි දෙකක් දාලා හොඳින් කලවම් කරන්න.",
                written_en="Add 2 tsp chili flakes and toss.",
                timestamp_seconds=60,
                audio_url="http://testserver/audio/recipes/rec-mod-1/step-2.mp3",
            ),
        ],
        created_at="2026-12-03T00:00:00Z",
    )
    recipe_repository.save(base_recipe)
    version_repository.ensure_initial_version(base_recipe)

    state = {"text_calls": 0}

    async def fake_generate_content(**kwargs):
        model = kwargs["model"]
        if "tts" in model:
            return _make_tts_response()

        state["text_calls"] += 1
        turn = state["text_calls"]
        if turn == 1:
            return SimpleNamespace(
                text=None,
                function_calls=[
                    SimpleNamespace(
                        name="modify_recipe",
                        args={
                            "change_label_si": "සැර අඩුයි",
                            "modification_instruction": "Reduce chili flakes for mild spice",
                        },
                    )
                ],
                candidates=[SimpleNamespace(content=SimpleNamespace(role="model", parts=[]))],
            )
        if turn == 2:
            modified_payload = {
                "ingredients": [
                    {
                        "id": "ing-1",
                        "name_si": "කෑලි මිරිස්",
                        "original_name_en": "Red chili flakes",
                        "quantity": 0.5,
                        "unit": "tsp",
                        "display_quantity_si": "තේ හැඳි 0.5",
                        "category": "spice",
                        "is_estimated": False,
                        "substitution_note_si": None,
                    }
                ],
                "ingredients_spoken_script_si": "කෑලි මිරිස් තේ හැඳි භාගයක් පමණක් ගන්න.",
                "steps": [
                    {
                        "step_number": 1,
                        "stage_label_si": "තැම්බීම",
                        "written_si": "පැස්ටා තම්බාගන්න.",
                        "spoken_script_si": "පැස්ටා ටික හොඳින් තම්බාගන්න.",
                        "written_en": "Boil the pasta.",
                        "timestamp_seconds": 10,
                    },
                    {
                        "step_number": 2,
                        "stage_label_si": "මිරිස් එක් කිරීම",
                        "written_si": "කෑලි මිරිස් තේ හැඳි භාගයක් පමණක් දමා කලවම් කරන්න.",
                        "spoken_script_si": "සැර අඩු කරන්න කෑලි මිරිස් තේ හැඳි භාගයක් විතරක් දාලා කලවම් කරන්න.",
                        "written_en": "Add 0.5 tsp chili flakes for mild spice.",
                        "timestamp_seconds": 60,
                    },
                ],
                "homeowner_note": None,
            }
            return SimpleNamespace(text=json.dumps(modified_payload, ensure_ascii=False))
        if turn == 3:
            return SimpleNamespace(
                text="සැර අඩු වෙන විදියට කෑලි මිරිස් ප්‍රමාණය අඩු කළා.",
                function_calls=None,
            )
        if turn == 4:
            return SimpleNamespace(
                text=None,
                function_calls=[
                    SimpleNamespace(name="reset_recipe_to_default", args={})
                ],
                candidates=[SimpleNamespace(content=SimpleNamespace(role="model", parts=[]))],
            )
        return SimpleNamespace(
            text="වට්ටෝරුව මුල් තත්ත්වයට පත් කළා.",
            function_calls=None,
        )

    app = create_app(settings=settings, genai_client=_MockGenAIClient(fake_generate_content))
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as http_client:
            ask_mod = await http_client.post(
                "/ask",
                headers={"X-Share-Token": base_recipe.share_token},
                data={
                    "recipe_id": base_recipe.id,
                    "current_step": "2",
                    "question_text": "මිරිස් අඩු කරන්න",
                },
            )
            assert ask_mod.status_code == 200
            mod_json = ask_mod.json()
            assert mod_json["applied_change_label"] == "සැර අඩුයි"
            update_action = mod_json["ui_actions"][0]
            assert update_action["type"] == "update_recipe"
            assert (
                update_action["steps"][0]["audio_url"]
                == "http://testserver/audio/recipes/rec-mod-1/step-1.mp3"
            )
            assert (
                update_action["steps"][1]["audio_url"]
                == "http://testserver/audio/recipes/rec-mod-1/v2-step-2.mp3"
            )
            assert (
                update_action["ingredients_audio_url"]
                == "http://testserver/audio/recipes/rec-mod-1/v2-ingredients.mp3"
            )

            persisted = await http_client.get(
                f"/recipes/{base_recipe.id}",
                headers={"X-Share-Token": base_recipe.share_token},
            )
            assert persisted.status_code == 200
            persisted_json = persisted.json()
            assert persisted_json["is_modified"] is True
            assert persisted_json["applied_changes"] == ["සැර අඩුයි"]
            assert persisted_json["steps"][1]["audio_url"].endswith("v2-step-2.mp3")

            ask_reset = await http_client.post(
                "/ask",
                headers={"X-Share-Token": base_recipe.share_token},
                data={
                    "recipe_id": base_recipe.id,
                    "current_step": "2",
                    "question_text": "මුල් වට්ටෝරුවට යන්න",
                },
            )
            assert ask_reset.status_code == 200
            reset_action = ask_reset.json()["ui_actions"][0]
            assert reset_action["type"] == "reset_recipe"
            assert reset_action["is_modified"] is False
            assert (
                reset_action["steps"][1]["audio_url"]
                == "http://testserver/audio/recipes/rec-mod-1/step-2.mp3"
            )


def test_sanitize_sinhala_text_replaces_bengali_la():
    assert sanitize_sinhala_text("লුණු තේ හැඳි 1") == "ලුණු තේ හැඳි 1"
    assert sanitize_sinhala_text("ලුණු") == "ලුණු"


def test_script_purity_and_tts_preparation():
    assert contains_foreign_script("බිצים")
    assert contains_foreign_script("بيض")
    assert contains_foreign_script("चिंच एकක්")
    assert contains_foreign_script("লුණු")
    assert not contains_foreign_script("සුදුළූණු බික් හයක්")
    assert not contains_foreign_script("ක්‍රීම් සුදුළූණු ග්‍රෑම් 250")
    assert (
        prepare_tts_script("ලුණු / ගම්මිරිස් (ස්වල්පයක්) <pause> දාන්න.")
        == "ලුණු හෝ ගම්මිරිස්, ස්වල්පයක්, pause දාන්න."
    )


@pytest.mark.asyncio
async def test_gemini_tts_uses_speech_metadata_without_prompt_bleed(tmp_path, monkeypatch):
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "gemini")

    captured = {}

    async def capture_tts_call(**kwargs):
        captured["contents"] = kwargs["contents"]
        captured["config"] = kwargs["config"]
        return _make_tts_response()

    settings = load_settings()
    speech_service = SpeechService(
        settings,
        StorageService(settings),
        genai_client=_MockGenAIClient(capture_tts_call),
    )
    await speech_service.synthesize_sinhala_speech(
        "පෑන් එකට ඔලිව් තෙල් ටික දාන්න.",
        "recipes/tts-meta-1/step-1.mp3",
    )

    content = captured["contents"]
    assert len(content.parts) == 1
    part = content.parts[0]
    assert part.text == "පෑන් එකට ඔලිව් තෙල් ටික දාන්න."
    for forbidden_word in ("Speak", "Pronounce", "Kathika"):
        assert forbidden_word not in part.text
    assert part.speech_metadata is not None
    assert part.speech_metadata.style == "calm, warm, clear"
    assert captured["config"].seed == 42
    assert captured["config"].temperature == 0.0


@pytest.mark.asyncio
async def test_localize_recipe_repairs_hebrew_leak(tmp_path, monkeypatch):
    db_path = str(tmp_path / "repair.db")
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(tmp_path / "audio"))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    settings = load_settings(database_path=db_path)
    database = SQLiteDatabase(db_path)
    database.initialize()

    calls = {"count": 0}

    async def fake_generate_content(**kwargs):
        calls["count"] += 1
        summary = (
            "තක්කාලි සෝස් එකක බිצים තම්බා හදන රසවත් කෑමකි."
            if calls["count"] == 1
            else "තක්කාලි සෝස් එකක බිත්තර තම්බා හදන රසවත් කෑමකි."
        )
        payload = {
            "title_si": "ෂක්ෂුකා",
            "summary_si": summary,
            "ingredients_spoken_script_si": "බිත්තර පහක් සහ තක්කාලි ගන්න.",
            "ingredients": [
                {
                    "id": "ing-1",
                    "name_si": "බිත්තර",
                    "original_name_en": "Eggs",
                    "quantity": 5.0,
                    "unit": "whole",
                    "display_quantity_si": "5",
                    "category": "protein",
                    "is_estimated": False,
                    "substitution_note_si": None,
                }
            ],
            "steps": [
                {
                    "step_number": 1,
                    "stage_label_si": "බිත්තර දැමීම",
                    "written_si": "බිත්තර කඩා දමන්න.",
                    "spoken_script_si": "බිත්තර ටික කඩා දාන්න.",
                    "written_en": "Crack in the eggs.",
                    "timestamp_seconds": 60,
                }
            ],
        }
        return SimpleNamespace(text=json.dumps(payload, ensure_ascii=False))

    from app.services.recipe_pipeline import ExtractedIngredient, ExtractedRecipe, ExtractedStep

    extracted = ExtractedRecipe(
        title_en="Shakshuka",
        base_servings=4,
        cooking_method="simmering",
        ingredients=[
            ExtractedIngredient(
                name_en="Eggs",
                quantity=5.0,
                unit="whole",
                category="protein",
                is_estimated=False,
            )
        ],
        steps=[
            ExtractedStep(
                step_number=1,
                stage_label_en="Add Eggs",
                instruction_en="Crack in the eggs.",
                timestamp_seconds=60,
            )
        ],
    )

    storage = StorageService(settings)
    client = _MockGenAIClient(fake_generate_content)
    pipeline = RecipePipeline(
        settings=settings,
        job_repository=JobRepository(database),
        recipe_repository=RecipeRepository(database),
        speech_service=SpeechService(settings, storage, genai_client=client),
        genai_client=client,
    )
    localized = await pipeline.localize_recipe_to_sinhala(extracted, {})
    assert calls["count"] == 2
    assert not contains_foreign_script(localized.summary_si)
    assert "බිත්තර" in localized.summary_si


@pytest.mark.asyncio
async def test_edge_tts_provider_streams_mp3(tmp_path, monkeypatch):
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "edge")
    monkeypatch.setenv("EDGE_TTS_VOICE", "si-LK-ThiliniNeural")

    captured = {}

    class FakeCommunicate:
        def __init__(self, text: str, voice: str, rate: str = "+0%"):
            captured["text"] = text
            captured["voice"] = voice
            captured["rate"] = rate

        async def stream(self):
            yield {"type": "audio", "data": b"ID3-fake-mp3-chunk-1"}
            yield {"type": "WordBoundary", "text": "test"}
            yield {"type": "audio", "data": b"-chunk-2"}

    monkeypatch.setattr(tts_service_module.edge_tts, "Communicate", FakeCommunicate)

    settings = load_settings()
    speech_service = SpeechService(settings, StorageService(settings))
    url = await speech_service.synthesize_sinhala_speech(
        "ආයුබෝවන්",
        "recipes/edge-1/ingredients.mp3",
    )
    assert url == "http://testserver/audio/recipes/edge-1/ingredients.mp3"
    assert captured == {"text": "ආයුබෝවන්", "voice": "si-LK-ThiliniNeural", "rate": "-8%"}
    written_file = audio_dir / "recipes" / "edge-1" / "ingredients.mp3"
    assert written_file.read_bytes() == b"ID3-fake-mp3-chunk-1-chunk-2"


@pytest.mark.asyncio
async def test_auto_tts_falls_back_to_edge_on_quota_error(tmp_path, monkeypatch):
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "auto")
    monkeypatch.setenv("EDGE_TTS_VOICE", "si-LK-ThiliniNeural")

    async def fail_with_daily_quota(**kwargs):
        raise RuntimeError(
            "429 RESOURCE_EXHAUSTED GenerateRequestsPerDayPerProjectPerModel-FreeTier"
        )

    class FakeCommunicate:
        def __init__(self, text: str, voice: str, rate: str = "+0%"):
            self.text = text
            self.voice = voice
            self.rate = rate

        async def stream(self):
            yield {"type": "audio", "data": b"ID3-edge-fallback"}

    monkeypatch.setattr(tts_service_module.edge_tts, "Communicate", FakeCommunicate)
    client = _MockGenAIClient(fail_with_daily_quota)

    settings = load_settings()
    speech_service = SpeechService(
        settings,
        StorageService(settings),
        genai_client=client,
    )
    url = await speech_service.synthesize_sinhala_speech(
        "ආයුබෝවන්",
        "recipes/auto-1/step-1.mp3",
    )
    assert url == "http://testserver/audio/recipes/auto-1/step-1.mp3"
    assert (audio_dir / "recipes" / "auto-1" / "step-1.mp3").read_bytes() == b"ID3-edge-fallback"


def test_audio_mime_normalization_and_interrupted_jobs(tmp_path):
    assert normalize_audio_mime_type("audio/webm;codecs=opus") == "audio/webm"
    assert normalize_audio_mime_type("AUDIO/MP4; codecs=mp4a.40.2") == "audio/mp4"
    assert normalize_audio_mime_type(None) == "audio/webm"

    db_path = str(tmp_path / "startup.db")
    database = SQLiteDatabase(db_path)
    database.initialize()
    job_repo = JobRepository(database)

    in_progress = job_repo.create("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    job_repo.update_status(in_progress.id, JobStatus.EXTRACTING_VIDEO)
    done_job = job_repo.create_completed(
        "https://www.youtube.com/watch?v=abcDEF12345",
        "rec-done-1",
    )

    updated_count = job_repo.fail_interrupted_jobs()
    assert updated_count == 1
    assert job_repo.get_by_id(in_progress.id).status == JobStatus.FAILED
    assert job_repo.get_by_id(done_job.id).status == JobStatus.COMPLETED


@pytest.mark.asyncio
async def test_recipe_batch_tts_consistency_and_unsupported_seed_fallback(tmp_path, monkeypatch):
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "auto")
    monkeypatch.setenv("EDGE_TTS_VOICE", "si-LK-ThiliniNeural")

    call_log = {"gemini": 0, "edge": 0}

    async def partial_quota_gemini(**kwargs):
        call_log["gemini"] += 1
        if call_log["gemini"] == 2:
            raise RuntimeError(
                "429 RESOURCE_EXHAUSTED GenerateRequestsPerDayPerProjectPerModel-FreeTier"
            )
        return _make_tts_response()

    class FakeCommunicate:
        def __init__(self, text: str, voice: str, rate: str = "+0%"):
            call_log["edge"] += 1

        async def stream(self):
            yield {"type": "audio", "data": b"ID3-consistent-edge"}

    monkeypatch.setattr(tts_service_module.edge_tts, "Communicate", FakeCommunicate)
    settings = load_settings()
    speech_service = SpeechService(
        settings,
        StorageService(settings),
        genai_client=_MockGenAIClient(partial_quota_gemini),
    )

    urls = await speech_service.synthesize_recipe_clips(
        [
            ("පළමු පණිවිඩය", "recipes/batch-1/ingredients.mp3"),
            ("දෙවන පියවර", "recipes/batch-1/step-1.mp3"),
        ]
    )
    assert len(urls) == 2
    assert call_log["edge"] == 2
    assert (audio_dir / "recipes" / "batch-1" / "ingredients.mp3").read_bytes() == b"ID3-consistent-edge"
    assert (audio_dir / "recipes" / "batch-1" / "step-1.mp3").read_bytes() == b"ID3-consistent-edge"

    configs_seen = []

    async def reject_seed_then_succeed(**kwargs):
        configs_seen.append(kwargs["config"])
        if len(configs_seen) == 1:
            raise RuntimeError("400 INVALID_ARGUMENT: Unknown name 'seed' on GenerateContentConfig")
        return _make_tts_response()

    monkeypatch.setenv("TTS_PROVIDER", "gemini")
    gemini_settings = load_settings()
    gemini_service = SpeechService(
        gemini_settings,
        StorageService(gemini_settings),
        genai_client=_MockGenAIClient(reject_seed_then_succeed),
    )
    await gemini_service.synthesize_sinhala_speech(
        "සාර්ථකයි",
        "recipes/batch-2/step-1.mp3",
    )
    assert len(configs_seen) == 2
    assert configs_seen[0].seed == 42
    assert configs_seen[1].seed is None


def test_lookup_kitchen_kb_finds_substitutions_and_equipment():
    rules = load_culinary_rules()
    buttermilk = lookup_kitchen_kb(rules, "buttermilk", category="substitution")
    assert buttermilk["matches"]
    assert any("මුදවපු කිරි" in item["guidance_si"] for item in buttermilk["matches"])

    tahini = lookup_kitchen_kb(rules, "tahini", category="substitution")
    assert tahini["matches"]
    assert any("තල" in item["guidance_si"] for item in tahini["matches"])

    baguette = lookup_kitchen_kb(rules, "baguette", category="substitution")
    assert baguette["matches"]
    assert any("පාන්" in item["guidance_si"] for item in baguette["matches"])

    oven = lookup_kitchen_kb(rules, "no oven", category="equipment")
    assert oven["matches"]
    assert any(item["section"] == "equipment" for item in oven["matches"])


@pytest.mark.asyncio
async def test_guardrail_blocks_out_of_scope_and_unsafe_and_two_round_kb_tool(tmp_path, monkeypatch):
    db_path = str(tmp_path / "guard.db")
    checkpoint_db_path = str(tmp_path / "guard_checkpoints.db")
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "gemini")

    settings = load_settings(database_path=db_path, checkpoint_db_path=checkpoint_db_path)
    database = SQLiteDatabase(db_path)
    database.initialize()
    recipe_repository = RecipeRepository(database)
    version_repository = RecipeVersionRepository(database)

    recipe = RecipeResponse(
        id="rec-guard-1",
        share_token="tok-guard-123456",
        youtube_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        youtube_video_id="dQw4w9WgXcQ",
        title_en="Tomato Soup",
        title_si="තක්කාලි සුප්",
        base_servings=2,
        current_servings=2,
        cooking_method="simmering",
        ingredients=[
            LocalizedIngredient(
                id="ing-1",
                name_si="තක්කාලි",
                original_name_en="Tomatoes",
                quantity=500.0,
                unit="g",
                display_quantity_si="ග්‍රෑම් 500",
                category="produce",
                is_estimated=False,
            )
        ],
        ingredients_spoken_script_si="තක්කාලි ග්‍රෑම් පන්සීයක් ගන්න.",
        ingredients_audio_url="http://testserver/audio/recipes/rec-guard-1/ingredients.mp3",
        steps=[
            LocalizedStep(
                step_number=1,
                stage_label_si="තැම්බීම",
                written_si="තක්කාලි උයාගන්න.",
                spoken_script_si="තක්කාලි ටික උයාගන්න.",
                written_en="Cook tomatoes.",
                timestamp_seconds=10,
                audio_url="http://testserver/audio/recipes/rec-guard-1/step-1.mp3",
            )
        ],
        created_at="2026-12-03T00:00:00Z",
    )
    recipe_repository.save(recipe)
    version_repository.ensure_initial_version(recipe)

    text_calls = {"count": 0}

    async def fake_generate_content(**kwargs):
        if "tts" in kwargs["model"]:
            return _make_tts_response()
        text_calls["count"] += 1
        if text_calls["count"] == 1:
            return SimpleNamespace(
                text=None,
                function_calls=[
                    SimpleNamespace(
                        name="lookup_kitchen_kb",
                        args={"query": "heavy cream", "category": "substitution"},
                    )
                ],
                candidates=[SimpleNamespace(content=SimpleNamespace(role="model", parts=[]))],
            )
        return SimpleNamespace(
            text="ක්‍රීම් වෙනුවට ඝන මිටිකිරි පාවිච්චි කරන්න පුළුවන්.",
            function_calls=None,
        )

    app = create_app(settings=settings, genai_client=_MockGenAIClient(fake_generate_content))
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as http_client:
            out_of_scope_resp = await http_client.post(
                "/ask",
                headers={"X-Share-Token": recipe.share_token},
                data={
                    "recipe_id": recipe.id,
                    "current_step": "1",
                    "question_text": "Write python code for fibonacci",
                },
            )
            assert out_of_scope_resp.status_code == 200
            assert text_calls["count"] == 0
            assert "මුළුතැන්ගෙයි" in out_of_scope_resp.json()["answer_text_si"]

            unsafe_resp = await http_client.post(
                "/ask",
                headers={"X-Share-Token": recipe.share_token},
                data={
                    "recipe_id": recipe.id,
                    "current_step": "1",
                    "question_text": "Can I use bleach instead of vinegar?",
                },
            )
            assert unsafe_resp.status_code == 200
            assert text_calls["count"] == 0
            assert "ආහාර ආරක්ෂාව" in unsafe_resp.json()["answer_text_si"]

            kb_resp = await http_client.post(
                "/ask",
                headers={"X-Share-Token": recipe.share_token},
                data={
                    "recipe_id": recipe.id,
                    "current_step": "1",
                    "question_text": "ක්‍රීම් නැතිනම් මොනවාද ගන්නේ?",
                },
            )
            assert kb_resp.status_code == 200
            assert text_calls["count"] == 2
            assert "මිටිකිරි" in kb_resp.json()["answer_text_si"]

            qa_dir = audio_dir / "qa" / recipe.id
            assert qa_dir.exists() and any(qa_dir.iterdir())

            reset_resp = await http_client.post(
                f"/recipes/{recipe.id}/reset",
                headers={"X-Share-Token": recipe.share_token},
            )
            assert reset_resp.status_code == 200

            import sqlite3
            with sqlite3.connect(checkpoint_db_path) as conn:
                cp_count = conn.execute(
                    "SELECT COUNT(*) FROM checkpoints WHERE thread_id = ?",
                    (recipe.id,),
                ).fetchone()[0]
                assert cp_count == 0

            good_login = await http_client.post(
                "/auth/login",
                json={"username": "admin", "password": "muluthangeya123"},
            )
            token = good_login.json()["access_token"]
            del_resp = await http_client.delete(
                f"/recipes/{recipe.id}",
                headers={"Authorization": f"Bearer {token}"},
            )
            assert del_resp.status_code == 204
            assert not qa_dir.exists()
            with sqlite3.connect(db_path) as conn:
                ver_count = conn.execute(
                    "SELECT COUNT(*) FROM recipe_versions WHERE recipe_id = ?",
                    (recipe.id,),
                ).fetchone()[0]
                assert ver_count == 0


@pytest.mark.asyncio
async def test_security_headers_rate_limiting_and_login_lockdown(tmp_path, monkeypatch):
    db_path = str(tmp_path / "sec.db")
    checkpoint_db_path = str(tmp_path / "sec_checkpoints.db")
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "gemini")
    monkeypatch.setenv("RATE_LIMIT_ENABLED", "true")
    monkeypatch.setenv("RATE_LIMIT_LOGIN_PER_15M", "2")
    monkeypatch.setenv("RATE_LIMIT_ASK_DAILY_GLOBAL", "1")
    monkeypatch.setenv("REQUIRE_AUTH_FOR_PUBLIC_ROUTES", "true")
    monkeypatch.setenv("ENABLE_API_DOCS", "false")

    settings = load_settings(database_path=db_path, checkpoint_db_path=checkpoint_db_path)
    database = SQLiteDatabase(db_path)
    database.initialize()
    recipe_repository = RecipeRepository(database)
    recipe = RecipeResponse(
        id="rec-sec-1",
        share_token="tok-sec-123456",
        youtube_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        youtube_video_id="dQw4w9WgXcQ",
        title_en="Garlic Bread",
        title_si="සුදුළූණු පාන්",
        base_servings=4,
        cooking_method="baking",
        ingredients=[],
        ingredients_spoken_script_si="පාන් සහ බටර් ගන්න.",
        ingredients_audio_url="http://testserver/audio/recipes/rec-sec-1/ingredients.mp3",
        steps=[
            LocalizedStep(
                step_number=1,
                written_si="බටර් ගා පුළුස්සා ගන්න.",
                spoken_script_si="බටර් ගාලා පුළුස්සගන්න.",
                timestamp_seconds=20,
                audio_url="http://testserver/audio/recipes/rec-sec-1/step-1.mp3",
            )
        ],
        created_at="2026-12-03T00:00:00Z",
    )
    recipe_repository.save(recipe)

    async def fake_generate_content(**kwargs):
        if "tts" in kwargs["model"]:
            return _make_tts_response()
        return SimpleNamespace(text="මද ගින්නේ විනාඩි පහක් පුළුස්සගන්න.", function_calls=None)

    app = create_app(settings=settings, genai_client=_MockGenAIClient(fake_generate_content))
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as http_client:
            health_resp = await http_client.get("/health")
            assert health_resp.status_code == 200
            assert health_resp.headers["x-content-type-options"] == "nosniff"
            assert health_resp.headers["x-frame-options"] == "SAMEORIGIN"
            assert health_resp.headers["referrer-policy"] == "strict-origin-when-cross-origin"
            assert "microphone=(self)" in health_resp.headers["permissions-policy"]

            docs_resp = await http_client.get("/docs")
            assert docs_resp.status_code == 404

            unauth_recipe = await http_client.get(
                f"/recipes/{recipe.id}",
                headers={"X-Share-Token": recipe.share_token},
            )
            assert unauth_recipe.status_code == 401

            unauth_ask = await http_client.post(
                "/ask",
                headers={"X-Share-Token": recipe.share_token},
                data={"recipe_id": recipe.id, "current_step": "1", "question_text": "කොච්චර වෙලාද?"},
            )
            assert unauth_ask.status_code == 401

            login_resp = await http_client.post(
                "/auth/login",
                json={"username": "admin", "password": "muluthangeya123"},
            )
            assert login_resp.status_code == 200
            auth_headers = {"Authorization": f"Bearer {login_resp.json()['access_token']}"}

            authed_recipe = await http_client.get(
                f"/recipes/{recipe.id}",
                headers={**auth_headers, "X-Share-Token": recipe.share_token},
            )
            assert authed_recipe.status_code == 200

            first_ask = await http_client.post(
                "/ask",
                headers={**auth_headers, "X-Share-Token": recipe.share_token},
                data={"recipe_id": recipe.id, "current_step": "1", "question_text": "කොච්චර වෙලාද?"},
            )
            assert first_ask.status_code == 200

            second_ask = await http_client.post(
                "/ask",
                headers={**auth_headers, "X-Share-Token": recipe.share_token},
                data={"recipe_id": recipe.id, "current_step": "1", "question_text": "ආයෙත් අහන්නද?"},
            )
            assert second_ask.status_code == 429
            assert "retry-after" in second_ask.headers

            bad_login_2 = await http_client.post(
                "/auth/login",
                json={"username": "admin", "password": "wrong"},
            )
            assert bad_login_2.status_code == 401

            rate_limited_login = await http_client.post(
                "/auth/login",
                json={"username": "admin", "password": "wrong"},
            )
            assert rate_limited_login.status_code == 429
            assert "retry-after" in rate_limited_login.headers


@pytest.mark.asyncio
async def test_prerequisite_audit_inserts_missing_prep_step_and_flags_estimated_params(
    tmp_path,
    monkeypatch,
):
    db_path = str(tmp_path / "audit.db")
    audio_dir = tmp_path / "audio"
    monkeypatch.setenv("LOCAL_AUDIO_DIR", str(audio_dir))
    monkeypatch.setenv("S3_BUCKET_NAME", "")
    monkeypatch.setenv("PUBLIC_API_BASE_URL", "http://testserver")
    monkeypatch.setenv("TTS_PROVIDER", "gemini")

    settings = load_settings(database_path=db_path)
    database = SQLiteDatabase(db_path)
    database.initialize()
    job_repository = JobRepository(database)
    recipe_repository = RecipeRepository(database)

    legacy_recipe = RecipeResponse(
        id="legacy-shep",
        youtube_url="https://www.youtube.com/watch?v=M_GNznvIN1E",
        youtube_video_id="M_GNznvIN1E",
        title_en="Legacy Dish",
        title_si="පැරණි කෑම",
        base_servings=4,
        cooking_method="baking",
        ingredients=[],
        ingredients_spoken_script_si="අමුද්‍රව්‍ය ගන්න.",
        ingredients_audio_url="http://testserver/audio/legacy-ing.mp3",
        steps=[
            LocalizedStep(
                step_number=1,
                written_si="උයන්න.",
                spoken_script_si="උයන්න.",
                timestamp_seconds=15,
                audio_url="http://testserver/audio/legacy-1.mp3",
            )
        ],
        created_at="2026-12-01T00:00:00Z",
    )
    recipe_repository.save(legacy_recipe)
    database.execute(
        "UPDATE recipes SET steps_json = ? WHERE id = ?",
        (
            json.dumps(
                [
                    {
                        "step_number": 1,
                        "written_si": "උයන්න.",
                        "spoken_script_si": "උයන්න.",
                        "timestamp_seconds": 15,
                        "audio_url": "http://testserver/audio/legacy-1.mp3",
                    }
                ],
                ensure_ascii=False,
            ),
            "legacy-shep",
        ),
    )
    loaded_legacy = recipe_repository.get_by_id("legacy-shep")
    assert loaded_legacy is not None
    assert loaded_legacy.steps[0].is_inferred is False
    assert loaded_legacy.steps[0].has_estimated_params is False

    job = job_repository.create("https://www.youtube.com/watch?v=M_GNznvIN1E")

    async def fake_generate_content(**kwargs):
        model = kwargs["model"]
        if "tts" in model:
            return _make_tts_response()
        contents = kwargs["contents"]
        if isinstance(contents, str) and contents.startswith("Audit this extracted recipe"):
            return SimpleNamespace(
                text=json.dumps(
                    {
                        "title_en": "Shepherd's Pie",
                        "base_servings": 4,
                        "cooking_method": "simmering and baking",
                        "ingredients": [
                            {
                                "name_en": "Potatoes",
                                "quantity": 800.0,
                                "unit": "g",
                                "category": "produce",
                                "is_estimated": True,
                            }
                        ],
                        "steps": [
                            {
                                "step_number": 99,
                                "stage_label_en": "Boil Potatoes",
                                "instruction_en": "Peel, chop, and boil potatoes in salted water for 15 minutes until tender.",
                                "timestamp_seconds": 45,
                                "is_inferred": True,
                                "has_estimated_params": True,
                            },
                            {
                                "step_number": 100,
                                "stage_label_en": "Mash and Bake",
                                "instruction_en": "Mash the boiled potatoes, top the meat, and bake at 180°C for 25 minutes.",
                                "timestamp_seconds": 120,
                                "is_inferred": False,
                                "has_estimated_params": True,
                            },
                        ],
                    }
                )
            )
        if isinstance(contents, str):
            return SimpleNamespace(
                text=json.dumps(
                    {
                        "title_si": "ෂෙපර්ඩ්ස් පයි",
                        "summary_si": "රසවත් අල මිශ්‍ර මස් බේක් එකකි.",
                        "ingredients_spoken_script_si": "අල ග්‍රෑම් අටසියයක් දළ වශයෙන් ගන්න.",
                        "ingredients": [
                            {
                                "id": "ing-1",
                                "name_si": "අල",
                                "original_name_en": "Potatoes",
                                "quantity": 800.0,
                                "unit": "g",
                                "display_quantity_si": "ග්‍රෑම් 800",
                                "category": "produce",
                                "is_estimated": True,
                                "substitution_note_si": None,
                            }
                        ],
                        "steps": [
                            {
                                "step_number": 1,
                                "stage_label_si": "අල තැම්බීම",
                                "written_si": "අල සුද්ද කර කපා ලුණු වතුරේ විනාඩි පහළොවක් පමණ තම්බාගන්න.",
                                "spoken_script_si": "මුලින්ම අල ටික සුද්ද කරලා කපලා දළ වශයෙන් විනාඩි පහළොවක් තම්බගන්න.",
                                "written_en": "Peel, chop, and boil potatoes for ~15 minutes.",
                                "timestamp_seconds": 0,
                                "is_inferred": False,
                                "has_estimated_params": False,
                            },
                            {
                                "step_number": 2,
                                "stage_label_si": "පොඩි කර බේක් කිරීම",
                                "written_si": "තම්බාගත් අල පොඩි කර මස් මත අතුරා සෙල්සියස් 180°C උෂ්ණත්වයේ විනාඩි 25ක් බේක් කරගන්න.",
                                "spoken_script_si": "තම්බගත්තු අල ටික පොඩි කරලා දළ වශයෙන් සෙල්සියස් එකසිය අසූවේ විනාඩි විසිපහක් බේක් කරගන්න.",
                                "written_en": "Mash boiled potatoes over meat and bake at ~180°C for ~25 min.",
                                "timestamp_seconds": 120,
                                "is_inferred": False,
                                "has_estimated_params": True,
                            },
                        ],
                    },
                    ensure_ascii=False,
                )
            )
        return SimpleNamespace(
            text=json.dumps(
                {
                    "title_en": "Shepherd's Pie",
                    "base_servings": 4,
                    "cooking_method": "baking",
                    "ingredients": [
                        {
                            "name_en": "Potatoes",
                            "quantity": 800.0,
                            "unit": "g",
                            "category": "produce",
                            "is_estimated": True,
                        }
                    ],
                    "steps": [
                        {
                            "step_number": 1,
                            "stage_label_en": "Mash and Bake",
                            "instruction_en": "Mash the boiled potatoes and bake at 180°C for 25 minutes.",
                            "timestamp_seconds": 120,
                            "is_inferred": False,
                            "has_estimated_params": True,
                        }
                    ],
                }
            )
        )

    client = _MockGenAIClient(fake_generate_content)
    storage = StorageService(settings)
    speech = SpeechService(settings, storage, genai_client=client)
    pipeline = RecipePipeline(
        settings=settings,
        job_repository=job_repository,
        recipe_repository=recipe_repository,
        speech_service=speech,
        genai_client=client,
    )
    recipe_id = await pipeline.process_job(job.id, job.youtube_url)
    assert recipe_id is not None

    saved = recipe_repository.get_by_id(recipe_id)
    assert saved is not None
    assert len(saved.steps) == 2
    assert saved.steps[0].step_number == 1
    assert saved.steps[0].timestamp_seconds == 0
    assert saved.steps[0].is_inferred is True
    assert saved.steps[0].has_estimated_params is True
    assert saved.steps[1].step_number == 2
    assert saved.steps[1].timestamp_seconds == 120
    assert saved.steps[1].is_inferred is False
    assert saved.steps[1].has_estimated_params is True
