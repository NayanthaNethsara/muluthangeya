# Muluthangeya

**Convert any YouTube cooking video into a clean, WhatsApp-shareable Sri Lankan Sinhala kitchen guide with natural spoken Sinhala audio and a voice-enabled AI cooking assistant.**

- **Live App:** https://muluthangeya.nayantha.me
- **Full Architecture & Process Docs:** [ARCHITECTURE_AND_PROCESS.md](docs/ARCHITECTURE_AND_PROCESS.md)

---

## Key Capabilities

- **Multimodal YouTube Ingestion:** Extracts ingredients, visually estimated quantities, heat/doneness cues, and exact step timestamps directly from YouTube videos using `gemini-3.5-flash-lite`.
- **Sri Lankan Sinhala Localization:** Translates and adapts measurements and pantry items with `gemini-3.8-flash` using [sl_rules.json](backend/app/kb/sl_rules.json) (`56` ingredient substitutions, `13` unit conversions, `7` equipment alternatives, `6` food-safety rules), outputting separate scannable instructions (`written_si`) and conversational *Kathika Bhashawa* narration (`spoken_script_si`).
- **Consistent Sinhala Audio Playback:** Generates MP3 narration for ingredients and each cooking step using `gemini-3.8-flash-tts` (`Aoede`) with recipe-level fallback to Edge TTS (`si-LK-ThiliniNeural`) and Unicode script-purity verification.
- **Interactive Kitchen AI Assistant:** A 6-node LangGraph agent ([graph.py](backend/app/agent/graph.py)) supporting Sinhala text and browser voice questions (`/ask`), live portion scaling, safe recipe modifications with rollback badges (`recipe_versions`), video moment jumping, and deterministic food-safety/off-topic guardrails.
- **Locked Studio + Frictionless Chef Links:** Recipe creation/management requires HMAC-SHA256 authentication, while shared WhatsApp chef links (`/r/[id]?token=...`) open directly via 192-bit `share_token` capability URLs protected by sliding-window rate limits and Cloudflare-only AWS ingress.

---

## Repository Layout

- [backend/](backend/) — FastAPI service, 3-stage recipe pipeline, LangGraph assistant, SQLite + checkpointer repositories, security/rate-limit middleware, and `21` pytest tests.
- [frontend/](frontend/) — Next.js 16 (React 19 + Tailwind CSS v4) Sender Studio, Login experience, and WhatsApp-ready Chef Kitchen Guide.
- [deploy/](deploy/) — Single-container [Caddyfile](deploy/Caddyfile) and [entrypoint.sh](deploy/entrypoint.sh) orchestrating Caddy, Uvicorn, and Next.js standalone inside [Dockerfile](Dockerfile).
- [docs/](docs/) — One-page PDF note, engineering plan, and full system/process documentation.
- [.github/workflows/deploy.yml](.github/workflows/deploy.yml) — CI verification and `[deploy]`-gated ECR + AWS EC2 SSM deployment workflow.

---

## Local Development & Verification

### Prerequisites
- Python `3.12+` with `uv`
- Node.js `22+` with `npm`
- `ffmpeg` (required for audio encoding/normalization)
- A Google Gemini API key (`GOOGLE_API_KEY`)

### Commands
Run from the repository root using [Makefile](Makefile):

```sh
# 1. Create local env files (backend/.env, frontend/.env.local) and data folder
make setup

# 2. Run backend tests, frontend ESLint, and Next.js production build
make check

# 3. Start backend container + frontend dev server
make up-d
make dev-frontend
```

Individual verification targets:
- Backend tests (`21` cases): `cd backend && uv run pytest -v`
- Frontend lint & build: `cd frontend && npm run lint && npm run build`

---

## Production Deployment (`[deploy]` Gated)

Production runs as a single container on AWS EC2 (`ap-southeast-2`) behind Cloudflare.

- **Normal pushes to `main`:** Run backend tests and frontend lint/build only (no production rollout).
- **Automatic EC2 rollout:** Include `[deploy]` in the commit message when pushing to `main`:
  ```sh
  git commit -m "Describe change [deploy]"
  git push origin main
  ```
- **Manual rollout:** Trigger `Deploy to AWS EC2` from GitHub Actions (`workflow_dispatch`).
