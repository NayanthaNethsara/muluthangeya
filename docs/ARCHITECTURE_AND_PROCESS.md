# Muluthangeya — System Architecture, Decisions & Engineering Process

- **Live Deployment:** `https://muluthangeya.nayantha.me`
- **Compute Origin:** AWS EC2 (`t3.small`, `ap-southeast-2`, behind Cloudflare proxy)

---

## 1. Product Overview & End-to-End Flow

Muluthangeya turns any public YouTube cooking video into a clean, public, WhatsApp-shareable Sinhala kitchen guide with spoken Sinhala audio per section and an interactive Sinhala voice/text kitchen assistant.

1. **Sender Studio (`/`):** An authenticated sender logs in (`POST /auth/login`), pastes a YouTube cooking URL, reviews metadata via [VideoVerificationCard.tsx](../frontend/src/features/sender/components/VideoVerificationCard.tsx), optionally adds a household note (e.g., spice tolerance or guest count), and submits `POST /jobs`.
2. **Async Conversion Pipeline:** [RecipePipeline](../backend/app/services/recipe_pipeline.py) runs asynchronously across three tracked states (`EXTRACTING_VIDEO`, `LOCALIZING_RECIPE`, `GENERATING_AUDIO`, plus startup recovery marking interrupted in-progress jobs as `FAILED`), producing versioned Sinhala ingredients, steps, English references, and MP3 tracks.
3. **Chef Kitchen Guide (`/r/[id]?token=...`):** Anyone receiving the shared WhatsApp link opens [ChefGuideView.tsx](../frontend/src/features/chef/components/ChefGuideView.tsx) without needing an account. Cooks can switch between Sinhala reading mode, large-font mode (`අ+`), English reference toggle (`EN`), synchronized YouTube timestamps, sequential Sinhala step/ingredient MP3 playback, one-tap quick adjustments, and live Sinhala text or voice Q&A (`POST /ask`).

---

## 2. Production Topology & Infrastructure

The application runs as a **single Docker container** ([Dockerfile](../Dockerfile)) managed by [entrypoint.sh](../deploy/entrypoint.sh) on AWS EC2 (`t3.small`, `ap-southeast-2`), fronted by Cloudflare DNS/CDN proxy.

```mermaid
flowchart TD
  Client["Browser / WhatsApp Link"] --> CF["Cloudflare Edge Proxy (HTTPS TLS)"]
  CF -->|"TCP 80/443 (Cloudflare IPv4 SG Lock)"| Caddy["Caddy Reverse Proxy (:80 / :443, 12MB body limit)"]
  Caddy -->|"/api/*, /audio/*, /health"| FastAPI["FastAPI + Uvicorn (127.0.0.1:8000)"]
  Caddy -->|"/*"| NextJS["Next.js 16 Standalone (127.0.0.1:3000)"]
  FastAPI --> SQLite["SQLite WAL (/app/data/muluthangeya.db + checkpoints.db)"]
  FastAPI --> AudioFS["Local MP3 Store (/app/data/audio, optional S3)"]
  FastAPI --> Gemini["Google Gemini API (3.5-flash-lite, 3.8-flash, 3.8-flash-tts)"]
  FastAPI --> EdgeTTS["Edge TTS Fallback (si-LK-ThiliniNeural)"]
```

### Why Single-Container EC2?
- Keeps cold starts nonexistent for SQLite + LangGraph SQLite checkpointer, avoids cross-region CORS/proxy latency, and holds fixed infrastructure to a single `t3.small` instance plus EBS storage (`~20 USD/month` excluding variable AI API usage).
- Caddy stores automatic Let's Encrypt certificates on the persistent EBS mount (`/app/data/caddy` mapped from `/opt/muluthangeya/data/caddy`) via `XDG_DATA_HOME` and `XDG_CONFIG_HOME` in [entrypoint.sh](../deploy/entrypoint.sh#L6-L7).

---

## 3. AI Architecture & Pipelines

### 3.1 Model Selection Strategy
Configured in [config.py](../backend/app/core/config.py#L97-L105) and live EC2 `/opt/muluthangeya/.env`:

| Task | Model / Provider | Rationale |
| --- | --- | --- |
| Raw Video Ingestion | `gemini-3.5-flash-lite` | Lowest multimodal token cost (`0.30 USD / 1M` input tokens) for sampling long YouTube video frames and audio tracks into clean English JSON with timestamps. |
| Sinhala Localization & Q&A Agent | `gemini-3.8-flash` | Stronger Sri Lankan culinary Sinhala fluency, dual-register control, structured JSON adherence, and reliable function-calling. |
| Speech Synthesis (Primary) | `gemini-3.8-flash-tts` (`Aoede`) | Expressive speech with `speech_metadata` style control (`calm, warm, clear`), `seed=42`, `temperature=0.0`, and automatic config fallback if a parameter is rejected. |
| Speech Synthesis (Fallback) | `edge-tts` (`si-LK-ThiliniNeural`) | Zero-cost Sri Lankan Sinhala neural fallback applied across the **entire recipe batch** on transient 429/503 or daily quota errors so voices never switch mid-recipe. |

### 3.2 Three-Stage Conversion Pipeline ([recipe_pipeline.py](../backend/app/services/recipe_pipeline.py))
1. **Stage 1 — `EXTRACTING_VIDEO`:** Calls `gemini-3.5-flash-lite` with `types.FileData(file_uri=youtube_url)` and Pydantic schema `ExtractedRecipe`. Drops sponsorships/banter, merges duplicate ingredients, marks visually inferred amounts (`is_estimated=true`), preserves prep/doneness techniques (e.g., starchy pasta water, foil tenting, meat resting), and consolidates into `5` to `8` physical stages with integer `timestamp_seconds`. Also fetches channel metadata via YouTube oEmbed.
2. **Stage 2 — `LOCALIZING_RECIPE`:** Passes the extracted JSON plus [sl_rules.json](../backend/app/kb/sl_rules.json) and any `homeowner_note` to `gemini-3.8-flash` with schema `LocalizedRecipePayload`. Converts US/imperial units to rounded Sri Lankan metric quantities, appends local home doneness cues alongside thermometer targets, and writes separate `written_si` (concise visual card text) and `spoken_script_si` (conversational *Kathika Bhashawa*).
3. **Stage 3 — `GENERATING_AUDIO`:** Sanitizes text via `sanitize_sinhala_text` + `prepare_tts_script`, synthesizes the ingredients track plus every step track via [tts_service.py](../backend/app/services/tts_service.py), persists the default `v1` snapshot to `recipe_versions` via [recipe_version_repository.py](../backend/app/repositories/recipe_version_repository.py), and marks the job `COMPLETED`.

### 3.3 Six-Node LangGraph Assistant ([graph.py](../backend/app/agent/graph.py))

```mermaid
flowchart TD
  Start["START"] --> Load["load_context (SQLite recipe + sl_rules.json + MIME norm)"]
  Load --> Guard["guardrail_check (classify_guardrail)"]
  Guard -->|"blocked (unsafe_food / out_of_scope)"| Refuse["refuse_reply"]
  Guard -->|"allow"| Reason["reason_and_act (Gemini 3.8 Flash + up to 2 tool rounds)"]
  Refuse --> Speak["speak_reply (MP3 synth + scrub binary bytes from state)"]
  Reason --> Verify["verify_reply (clean spoken Sinhala + foreign-script repair + trim history)"]
  Verify --> Speak
  Speak --> EndNode["END"]
```

- **State Persistence & Hygiene:** Uses `AsyncSqliteSaver` (`checkpoints.db`) keyed by `thread_id = recipe_id`, capping `chat_history` at `MAX_HISTORY_MESSAGES = 12`. Before persisting final checkpoint state, `speak_reply` clears temporary `question_audio_bytes`, `recipe`, and `culinary_rules` payloads so SQLite does not bloat.
- **Audio Input Normalization:** `normalize_audio_mime_type` strips codec suffixes (e.g., Chrome's `audio/webm;codecs=opus` -> `audio/webm`) so Gemini API multimodal audio calls never fail with `400`.
- **Five Assistant Tools ([tools.py](../backend/app/agent/tools.py)):**
  1. `lookup_kitchen_kb(query, category)`: Searches `sl_rules.json` (`56` ingredient substitutions, `13` unit conversions, `7` equipment alternatives, `6` food-safety rules) on demand rather than stuffing the full JSON into every chat prompt.
  2. `scale_servings(target_servings)`: Clamps `1`–`50` servings, applies `0.75` spice/salt dampening above `1.0x`, formats readable Sinhala metric units, updates `recipe_versions`, and emits a UI update event.
  3. `modify_recipe(change_label_si, modification_instruction)`: Runs a targeted structured JSON edit (`build_recipe_modification_prompt`) that keeps unaffected steps identical character-for-character so only changed steps regenerate TTS MP3s; records changes in `recipe_versions` with rollback badges.
  4. `reset_recipe_to_default()`: Restores `v1` in `recipe_versions`, cleans up stale checkpoint thread state on full reset, and updates the UI immediately.
  5. `show_video_moment(timestamp_seconds, label_si)`: Returns an interactive video-jump card that seeks the embedded YouTube player to that exact cooking moment.

---

## 4. Sinhala Quality & Food-Safety Verification

1. **Manual Native Sinhala Review:** Live generated Sinhala steps and audio playback were manually inspected in the running app, and prompts/rules were tuned around five diverse Western and Middle Eastern dishes (Garlic Bread, Spaghetti Aglio e Olio, Roast Chicken, Hummus, and Shakshuka) to fix concrete issues observed during development—formal *Likhita* phrasing, spice naming (e.g., cumin mapped to `සූදුරු`), unrounded metric conversions, missing no-thermometer home doneness checks, and leaked foreign characters.
2. **Dual-Register Prompting ([prompts.py](../backend/app/kb/prompts.py)):** Written cards use short Arabic numerals + Sinhala units (`ග්‍රෑම් 250`), while spoken TTS scripts prohibit Latin letters, Arabic digits, slashes, and markdown symbols, spelling quantities out in natural *Kathika Bhashawa*.
3. **Unicode Script-Purity Gate ([recipe_pipeline.py](../backend/app/services/recipe_pipeline.py#L78-L106)):** `contains_foreign_script` inspects every Sinhala output field for leaked characters outside Sinhala (`U+0D80`–`U+0DFF`) and basic Latin letters, catching leaked Hebrew, Devanagari, Bengali, Arabic, Tamil, or Cyrillic glyphs and firing an automated repair pass (`build_sinhala_repair_prompt` / `verify_reply`) before audio generation.
4. **Homoglyph & TTS Sanitization:** `sanitize_sinhala_text` automatically normalizes Bengali `ল` (`U+09B2`) homoglyphs into Sinhala `ල` (`U+0DBD`), while `prepare_tts_script` expands `/` into ` හෝ ` and strips formatting artifacts.
5. **Deterministic + Prompt Guardrails ([graph.py](../backend/app/agent/graph.py#L41-L83)):** Pre-model regex gates (`classify_guardrail`) and system prompt constraints reject non-edible chemical suggestions, spoiled/undercooked poultry/pork prompts, and non-kitchen topics (coding, crypto, politics, medical dosing) before calling the LLM, returning a polite Sinhala audio refusal.
6. **Automated Regression Suite:** `21` pytest tests in [test_backend.py](../backend/tests/test_backend.py) use deterministic mocked Gemini/TTS clients alongside real SQLite and `ffmpeg` encoding to verify script sanitization, Hebrew leak repair, TTS batch consistency, KB lookups, guardrails, MIME normalization, and security controls.

---

## 5. Security, Privacy & Spend Controls

Configured across [auth_service.py](../backend/app/services/auth_service.py), [rate_limit.py](../backend/app/middleware/rate_limit.py), [request_context.py](../backend/app/middleware/request_context.py), and AWS EC2/Cloudflare:

- **Authentication & Token Hygiene:** Studio creation/listing/deletion (`POST /jobs`, `GET /recipes`, `DELETE /recipes/{id}`) requires an HMAC-SHA256 Bearer token issued by `POST /auth/login` using constant-time `secrets.compare_digest` / `hmac.compare_digest` checks and a `24h` TTL (`AUTH_TOKEN_TTL_SECONDS=86400`). Demo credentials are never exposed in [LoginForm.tsx](../frontend/src/features/auth/components/LoginForm.tsx).
- **Capability-URL Chef Sharing (Option A):** `REQUIRE_AUTH_FOR_PUBLIC_ROUTES=false` allows shared WhatsApp URLs (`/r/[id]?token=...`) to load `GET /recipes/{id}` and interact with `/ask` and `/reset` without forcing household cooks to sign in, while enforcing a 192-bit URL-safe `share_token` (`generate_share_token`) on every request (`403` when missing/invalid).
- **Multi-Layer Rate Limiting (In-Memory Sliding Window):**
  - `POST /auth/login`: `5` attempts per `15` minutes per client IP.
  - `POST /jobs`: `10` per hour per IP and `20` globally per `24` hours.
  - `POST /ask`: `20` per hour per IP and `100` globally per `24` hours.
  - `POST /recipes/{id}/reset`: `15` per hour per IP; `GET /recipes/*`: `60` per minute per IP.
- **Cloudflare-Only Firewall Lock (EC2 Security Group):** Inbound TCP `80` and `443` are restricted strictly to Cloudflare's 15 published IPv4 CIDRs (`0.0.0.0/0` revoked, SSH port `22` closed; administration is via AWS SSM only). Because direct EC2 IP connections time out at the AWS firewall, external clients cannot bypass Cloudflare or spoof `CF-Connecting-IP` headers.
- **Hardening Headers & Caps:** Caddy strips `Server` headers and enforces a `12MB` request body cap ([Caddyfile](../deploy/Caddyfile)); FastAPI attaches `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), geolocation=(), microphone=(self)`; Swagger/OpenAPI endpoints return `404` (`ENABLE_API_DOCS=false`).
- **Known Current Limitations:** Sender Bearer tokens are currently stored in browser `localStorage` ([auth-storage.ts](../frontend/src/lib/auth-storage.ts)) without a server-side revocation list; sliding-window rate-limit buckets are held in process memory and reset on container restart; and static `/audio/*` MP3s rely on unguessable UUID paths without Bearer headers so standard HTML `<audio>` playback works without custom request headers.

---

## 6. CI/CD & Deployment Process ([deploy.yml](../.github/workflows/deploy.yml))

1. Every push to `main` (and PR) runs backend `pytest` (`uv sync --frozen && uv run pytest -v`), frontend `npm run lint`, and `npm run build` in GitHub Actions.
2. Deployment to ECR + EC2 runs **only** when either:
   - The commit message on `main` contains `[deploy]` (and repository var `AWS_DEPLOY_ENABLED == 'true'`), or
   - A maintainer triggers `Deploy to AWS EC2` manually via `workflow_dispatch`.
3. Deployment builds a `linux/amd64` Docker image, pushes `:<sha>` and `:latest` to Amazon ECR (`ap-southeast-2`), and executes an AWS SSM `AWS-RunShellScript` rollout on the target EC2 instance (`vars.EC2_INSTANCE_ID`) using `/opt/muluthangeya/.env` and `/opt/muluthangeya/data:/app/data`, waiting for `http://127.0.0.1:8000/health` before pruning stale images.

---

## 7. Estimated Cost Breakdown (Per Recipe & Monthly)

The figures below are **estimates calculated from published Gemini Developer API list rates** for an illustrative `8`-minute (`480s`) cooking video generating ~`120s` of Sinhala TTS narration. Actual token usage varies by video length and step count and is not yet persisted per job (`usage_metadata` logging is tracked under future improvements):

| Cost Component | Model / Service | Assumed Usage | Published List Rate | Est. Cost |
| --- | --- | --- | --- | --- |
| Video Extraction | `gemini-3.5-flash-lite` | ~144k in / ~1.2k out tokens | 0.30 USD / 1M in, 2.50 USD / 1M out | ~0.046 USD |
| Sinhala Localization | `gemini-3.8-flash` | ~3.5k in / ~2.5k out tokens | 0.75 USD / 1M in, 3.75 USD / 1M out (2026 intro) | ~0.012 USD |
| Voice Narration | `gemini-3.8-flash-tts` | ~0.6k text in / ~3k audio out (~120s @ 25 tok/s) | 0.50 USD / 1M in, 9.00 USD / 1M audio out | ~0.028 USD |
| **Estimated Total (Gemini TTS)** | — | — | — | **~0.086 USD** |
| **Estimated Total (Edge TTS)** | `si-LK-ThiliniNeural` | Text extraction + localization only | 0.00 USD TTS | **~0.058 USD** |
| Interactive Follow-up (`/ask`) | `gemini-3.8-flash` + TTS | Short text/audio Q&A turn (~8s reply audio) | Standard rates | ~0.004–0.006 USD/turn |

- Post-2026 scheduled standard `gemini-3.8-flash` pricing (`1.50 USD / 1M` input, `7.50 USD / 1M` output) adds roughly `+0.012 USD` per localized recipe (~`0.098 USD` total with Gemini TTS).
- Fixed hosting on EC2 `t3.small` + EBS volume + Cloudflare Free is around `~20 USD/month` (~`0.02 USD/recipe` amortized at `1,000` recipes/month).

---

## 8. Deliberate Omissions & Future Improvements

### Deliberately Left Out
- Synchronized Sinhala video dubbing and FFmpeg video downloading/re-encoding (separate step MP3 tracks alongside timestamped YouTube playback avoid heavy video processing and copyright issues for the initial release).
- Multi-tenant signup, OAuth, and per-user billing tables.
- Managed PostgreSQL, Redis rate-limit store, per-job Gemini token usage metering, and mandatory S3 + CloudFront setup (`StorageService` retains an `S3_BUCKET_NAME` toggle when multi-instance scaling is needed).
- Always-on full-duplex WebRTC audio streaming (push-to-talk WebM/Opus + stoppable MP3 playback are far more reliable in noisy kitchens).
- YouTube playlist bulk-import and offline PWA asset pre-caching.

### Future Improvements Roadmap
1. **Synchronized Sinhala Video Dubbing:** Align Sinhala voiceover playback directly to muted or auto-ducked YouTube video timestamps with automatic inter-step pacing so cooks can follow continuously hands-free.
2. **Stronger Security & Abuse Protection:** Move sender authentication from `localStorage` to HttpOnly cookies with server-side token revocation, migrate rate-limit counters from memory to Redis so caps persist across container restarts, serve audio through short-lived signed URLs, and enable Cloudflare Turnstile / WAF rules on public chef endpoints.
3. **Richer Sri Lankan Culinary KB & Smarter Alternatives:** Expand [sl_rules.json](../backend/app/kb/sl_rules.json) with regional pantry/supermarket availability and allergen/dietary profiles (dairy-free, vegan, low-sodium), and upgrade `lookup_kitchen_kb` from token matching to hybrid semantic retrieval for better ingredient and equipment swaps.
4. **Deduplication, Cost Metering, Scale & Tamil (`ta-LK`):** Cache completed recipes by `youtube_video_id` to skip repeat pipeline runs, log Gemini `usage_metadata` per job for exact cost tracking, migrate relational persistence to PostgreSQL + S3/CloudFront CDN, add offline PWA MP3 caching for spotty kitchen Wi-Fi, and extend the pipeline to Sri Lankan Tamil (`ta-LK`).
