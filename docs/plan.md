# Muluthangeya — Project Specification & AGENTS.md

## 1. Product Concept

Muluthangeya bridges the language gap between English YouTube cooking videos and Sinhala-speaking home chefs in Sri Lanka. It is a two-persona, voice-first web application with zero login friction and WhatsApp-native sharing.

### Problem
Many skilled home cooks in Sri Lanka cannot follow English YouTube cooking videos. Word-for-word translation fails in a real kitchen because Western videos use imperial units (cups, ounces, Fahrenheit), unfamiliar ingredients, non-recipe chatter, and skipped quantities. Additionally, cooks at a stove listen rather than read.

### Two-Persona Flow

#### Persona 1: The Sender (Employer / Household Member)
1. Opens the web app and pastes an English YouTube cooking video URL.
2. Sees a clear processing progress state (Extracting video -> Localizing to Sinhala -> Generating audio).
3. Receives a generated preview and a single **Share on WhatsApp** button (`https://wa.me/?text=...`) containing the Sinhala dish title and a unique mobile link (`/r/[recipeId]`).

#### Persona 2: The Chef (Mobile-First, Kitchen-Friendly)
1. Taps the WhatsApp link; the recipe opens directly in the phone browser with no login or English UI clutter.
2. **Original Video Reference:** A clean button/card at the top (`මුල් වීඩියෝව බලන්න`) links to the original YouTube video for visual technique checks. No video dubbing or audio-video merging is performed.
3. **Listen-First Ingredients (`අවශ්‍ය ද්‍රව්‍ය`):**
   - One-tap audio playback reading the localized ingredient list in natural spoken Sinhala (*Kathika Bhashawa*).
   - All measurements converted to metric (`g`, `ml`, `°C`, tablespoons).
   - Unfamiliar ingredients mapped to Sri Lankan equivalents (e.g., Shallots -> රතු ළූණු, All-purpose flour -> පාන් පිටි).
   - Visually estimated quantities clearly flagged when the video omits exact amounts.
4. **Step-by-Step Audio Cooking Mode (`පිසින ආකාරය`):**
   - Clean, fluff-free steps separated from video banter and sponsorships.
   - Each step has its own Play/Replay audio button and an optional timestamp link to that exact moment in the YouTube video.
5. **Part 3 — Kitchen Q&A Assistant (Sticky Bottom Bar):**
   - A large push-to-talk microphone button (modeled after WhatsApp voice notes) with a text input fallback.
   - The chef can ask follow-up questions in spoken Sinhala (e.g., missing ingredients, scaling to 6 people, doneness checks).
   - Replies auto-play in concise spoken Sinhala (2 to 4 sentences) with short text displayed underneath.
   - When relevant, the assistant can trigger UI actions: updating displayed ingredient quantities when scaling servings, or surfacing a one-tap button to jump to a specific YouTube timestamp for visual questions.

### Explicit Scope Boundaries (Out of Scope)
- No video dubbing or audio-video merging.
- No automated WhatsApp Business API integration (a standard `wa.me` share link is sufficient).
- No user accounts, authentication, or dashboards.
- No vector databases or heavy RAG pipelines.
- No separate message brokers (Celery, Redis, SQS) or Lambda functions.

---

## 2. System Architecture

The system consists of a **Next.js frontend** hosted on Vercel (Free Tier) and a **single Python FastAPI Docker container** hosted on AWS (App Runner or EC2 using AWS credits), backed by AWS S3 for audio files and SQLite/PostgreSQL for persistence.

### High-Level Flow

```text
[Sender / Chef Browser]
          |
          v
+---------------------------------------+
|     Next.js App Router (Vercel)       |
|  - /            (Sender URL + Share)  |
|  - /r/[id]      (Chef Audio + Q&A UI) |
+-------------------+-------------------+
                    | HTTPS REST API
                    v
+-----------------------------------------------------------------------+
|            Single Python Container (FastAPI + Docker / AWS)           |
|                                                                       |
|  API Routes:                                                          |
|  - POST /jobs          -> Creates job, starts FastAPI BackgroundTask  |
|  - GET  /jobs/{id}     -> Returns job status and recipe_id when done  |
|  - GET  /recipes/{id}  -> Returns localized recipe JSON + audio URLs  |
|  - POST /ask           -> Part 3 LangGraph Q&A (audio/text -> audio)  |
|                                                                       |
|  Internal Modules:                                                    |
|  - worker.py           -> Parts 1 & 2 deterministic async pipeline    |
|  - graph/agent.py      -> Part 3 LangGraph 3-node Q&A flow            |
|  - kb/                 -> Compact Sri Lankan culinary ruleset (JSON)  |
+-------------------+-----------------------------------+---------------+
                    |                                   |
                    v                                   v
          [SQLite / PostgreSQL]                   [AWS S3 Bucket]
          Jobs, Recipes, Checkpoints              Step & Q&A Audio (.mp3)

```

### Parts 1 & 2: Async Background Worker (`worker.py`)

Triggered via FastAPI `BackgroundTasks` on `POST /jobs`. Updates job state in the database (`PENDING` -> `EXTRACTING_VIDEO` -> `LOCALIZING_RECIPE` -> `GENERATING_AUDIO` -> `COMPLETED` / `FAILED`).

1. **Video Extraction (Gemini 2.5 Flash):** Passes the YouTube URL natively to Gemini to extract structured English ingredients, visually estimated amounts, cooking method, clean steps, and step timestamps. Strips all non-recipe chatter.
2. **Sri Lankan Culinary Localization (Gemini 2.5 Flash):** Converts the extracted JSON into Sinhala using the compact culinary ruleset in `kb/`. Outputs both `written_si` (clean display text) and `spoken_script_si` (natural *Kathika Bhashawa* tuned for speech).
3. **Parallel Audio Synthesis (Gemini 2.5 Flash TTS):** Generates Sinhala audio for the ingredients summary and each step concurrently via `asyncio.gather()`, then uploads the audio files to AWS S3.
4. **Persistence:** Saves the complete recipe record (including S3 audio URLs) and marks the job `COMPLETED`.

### Part 3: LangGraph Q&A Flow (`graph/agent.py`)

Uses a lean, predictable 3-node LangGraph `StateGraph` with persistent checkpointing (`SqliteSaver` or `PostgresSaver`) keyed by `thread_id = recipe_id`.

```text
[Chef Voice/Text + recipe_id + current_step]
                     |
                     v
          +---------------------+
          |  1. load_context    |  Loads full recipe JSON, current_step,
          +----------+----------+  and Sri Lankan culinary ruleset.
                     |
                     v
          +---------------------+
          |  2. reason_and_act  |  Gemini 2.5 Flash listens to Sinhala
          +----------+----------+  audio/text directly; optionally fires
                     |             action tools (scale_servings,
                     v             show_video_moment).
          +---------------------+
          |  3. speak_reply     |  Enforces 2-4 sentence spoken Sinhala
          +---------------------+  and generates reply audio via TTS.

```

#### Why Context Stuffing Over Heavy RAG

A single recipe plus the Sri Lankan culinary ruleset fits comfortably in ~1,500 tokens. Passing the full recipe, current step, recent chat history, and local substitution/scaling rules directly in context eliminates unnecessary retrieval latency and prevents hallucination.

#### Action Tools (Only Tools That Mutate UI or Perform Exact Math)

1. **`scale_servings(target_servings: int)`:** Deterministically recalculates metric ingredient quantities (linear for proteins/liquids, 0.75x for salt/spices) and returns updated ingredient data so the chef's UI updates immediately while audio explains cooking-time adjustments.
2. **`show_video_moment(timestamp_seconds: int, label_si: str)`:** Returns a structured UI action payload displaying a one-tap button that opens the original YouTube video at the exact requested moment.

---

## 3. Repository Structure

```text
muluthangeya/
├── AGENTS.md
├── frontend/                       # Next.js App Router (Vercel)
│   └── src/
│       ├── app/
│       │   ├── page.tsx            # Sender page: URL input, status poll, WhatsApp share
│       │   └── r/[id]/page.tsx     # Chef page: audio player, recipe, sticky Q&A bar
│       ├── components/
│       │   ├── AudioPlayer.tsx
│       │   ├── StepCard.tsx
│       │   └── VoiceAskBar.tsx
│       └── lib/
│           └── api.ts              # Typed REST client for FastAPI backend
│
└── backend/                        # Single Docker container (AWS App Runner / EC2)
    ├── Dockerfile
    ├── requirements.txt
    ├── main.py                     # FastAPI routes and CORS config
    ├── worker.py                   # Parts 1 & 2 async recipe and TTS pipeline
    ├── db.py                       # Database models and persistence helpers
    ├── storage.py                  # AWS S3 audio upload helpers
    ├── graph/
    │   ├── state.py                # LangGraph ChefState definition
    │   ├── tools.py                # scale_servings and show_video_moment
    │   └── agent.py                # 3-node StateGraph + checkpointer
    └── kb/
        ├── sl_rules.json           # Local substitutes, scaling physics, spoken glossary
        └── prompts.py              # System prompts for extraction, localization, and Q&A

```

---

## 4. Strict Code Style and Quality Rules

All contributors and coding agents must strictly follow these rules:

* Maintain a proper, clean folder structure.
* Write self-explanatory code with clear, descriptive names and small, focused functions.
* Do not write comments. Only include comments when strictly necessary to explain non-obvious business intent or hardware constraints.
* Do not add unused abstractions, speculative helpers, or premature future-proofing code. Build only what is explicitly requested.
* Use semantic color tokens (for example, `bg-success`, `text-destructive`, `border-muted`), never raw color hexes or generic color utilities.
* Keep one color language per visual signal. Do not reuse the same palette for two different meanings within the same view.
* Do not use emojis in responses, commit messages, comments, UI text, or code.
