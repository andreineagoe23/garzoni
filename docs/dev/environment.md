# Where environment variables live

Use the **same variable names** on the host (Railway, Vercel) and in local files. Do not commit real secrets.

## 1. Railway — Django API service

Set these on the **backend** service (the names below are what Django reads).

**Core**

| Variable                                           |
| -------------------------------------------------- |
| `SECRET_KEY`                                       |
| `DATABASE_URL` (or `DATABASE_PUBLIC_URL`)          |
| `DJANGO_ENV`                                       |
| `DEBUG`                                            |
| `ALLOWED_HOSTS_CSV`                                |
| `FRONTEND_URL`                                     |
| `BACKEND_URL` (optional; default is localhost API) |

**CORS / CSRF**

| Variable                   |
| -------------------------- |
| `CORS_ALLOWED_ORIGINS_CSV` |
| `CSRF_TRUSTED_ORIGINS_CSV` |

**Media (Cloudinary)**

| Variable                                                                                         |
| ------------------------------------------------------------------------------------------------ |
| `CLOUDINARY_URL` **or** `CLOUDINARY_CLOUD_NAME` + `CLOUDINARY_API_KEY` + `CLOUDINARY_API_SECRET` |
| `DJANGO_MEDIA_STORAGE_BACKEND` (if you override storage)                                         |

**Course / badge / reward images (paths, Cloudinary, local Docker)**

1. **Local filesystem (Docker default):** Files must exist under `backend/media/` with the same relative paths the DB expects (e.g. `path_images/basicfinance.png`). The API normalizes bogus legacy `*/backend/media/` prefixes in URLs, but if the DB still points at random upload names (e.g. `ew8l….png`), images 404. Run **`python manage.py fix_local_media_image_paths`** inside the backend container (use `--dry-run` first) to remap Path/Course/Badge/Reward rows to seed filenames that exist on disk.
2. **Serve from Cloudinary in production:** Set `DJANGO_MEDIA_STORAGE_BACKEND` to your Cloudinary storage backend (see Django `django-cloudinary-storage`), set `CLOUDINARY_URL`, then upload and align DB:
   - The bulk upload script (`upload:cloudinary`) was removed in the 2026-11 cleanup; every asset it uploaded is already on Cloudinary. Assets live under **`garzoni/…`** only (flat, stable public IDs — not `garzoni/backend/media/…`). Duplicates (same logical file in `frontend/src/assets` and `backend/media`) upload once; **`backend/media` wins** when both exist.
   - Then in `backend/`: `python manage.py migrate_cloudinary_images` (uses `backend/cloudinary-upload-results.json`; entries include `public_id` for DB rows).
3. **Marketing-only assets** (login backgrounds, topic fallbacks): configured in `packages/core/src/images.ts` via `VITE_CLOUDINARY_CLOUD_NAME` / `EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME` and the `garzoni/…` public IDs from the upload script.

**Google (web redirect + ID tokens)**

| Variable                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GOOGLE_OAUTH_CLIENT_ID`                                                                                                                                                                                                                                                                |
| `GOOGLE_OAUTH_CLIENT_SECRET`                                                                                                                                                                                                                                                            |
| `GOOGLE_OAUTH_IOS_CLIENT_ID` (native iOS Sign-In `aud`)                                                                                                                                                                                                                                 |
| `GOOGLE_OAUTH_ANDROID_CLIENT_ID` (native Android, if used)                                                                                                                                                                                                                              |
| `GOOGLE_OAUTH_CLIENT_IDS_CSV` (optional extra client IDs, comma-separated)                                                                                                                                                                                                              |
| `GOOGLE_OAUTH_REDIRECT_BASE` (optional; public origin for OAuth callback only, e.g. `https://www.garzoni.app` — must match **Authorized redirect URIs** in Google Cloud)                                                                                                                |
| `GOOGLE_OAUTH_REDIRECT_FROM_REQUEST` (**DEBUG only** — `1` / `true` uses request `Host` for `redirect_uri` so LAN hits like `http://192.168.x.x:8000` match Google; ignored when `DEBUG` is off so prod init vs callback always agree on `FRONTEND_URL` / `GOOGLE_OAUTH_REDIRECT_BASE`) |

**Sign in with Apple (native)**

| Variable                                                                  |
| ------------------------------------------------------------------------- |
| `APPLE_SIGNIN_BUNDLE_ID` (e.g. same as iOS bundle id)                     |
| `APPLE_SIGNIN_AUDIENCES_CSV` (optional; comma-separated JWT `aud` values) |

**Stripe**

| Variable                                                 |
| -------------------------------------------------------- |
| `STRIPE_SECRET_KEY`                                      |
| `STRIPE_PUBLISHABLE_KEY`                                 |
| `STRIPE_WEBHOOK_SECRET`                                  |
| `STRIPE_PRICE_PLUS_MONTHLY`                              |
| `STRIPE_PRICE_PRO_MONTHLY`                               |
| `STRIPE_PRICE_PLUS_ANNUAL` or `STRIPE_PRICE_PLUS_YEARLY` |
| `STRIPE_PRICE_PRO_ANNUAL` or `STRIPE_PRICE_PRO_YEARLY`   |
| `STRIPE_DEFAULT_PROMOTION_CODE` (optional)               |

**reCAPTCHA**

| Variable                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RECAPTCHA_SITE_KEY`                                                                                                                              |
| `RECAPTCHA_ENTERPRISE_PROJECT_ID` (Google Cloud **project ID**, e.g. `my-project-123` — not a key string; wrong id → API 403 `PERMISSION_DENIED`) |
| `RECAPTCHA_ENTERPRISE_API_KEY`                                                                                                                    |
| `RECAPTCHA_REQUIRED_SCORE` (optional)                                                                                                             |
| `RECAPTCHA_DISABLED` (`1` / `true` — **local only**; skips token check on login/register)                                                         |

**Email**

| Variable              |
| --------------------- |
| `EMAIL_HOST`          |
| `EMAIL_PORT`          |
| `EMAIL_USE_TLS`       |
| `EMAIL_HOST_USER`     |
| `EMAIL_HOST_PASSWORD` |
| `DEFAULT_FROM_EMAIL`  |
| `CONTACT_EMAIL`       |

**Other (optional)**

| Variable                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `REDIS_URL` / `CELERY_BROKER_URL` — may stay as `${{Redis.REDIS_URL}}` (often a public `*.proxy.rlwy.net` URL). **Also set** `REDISHOST`, `REDISPORT`, `REDISUSER`, `REDISPASSWORD` on **garzoni + worker + beat** via references `${{Redis.REDISHOST}}`, `${{Redis.REDISPORT}}`, `${{Redis.REDISUSER}}`, `${{Redis.REDISPASSWORD}}` so Django builds the **private** broker (`redis.railway.internal:6379`) for Celery (public proxy alone often times out in-cluster). |
| Do **not** set `CELERY_RESULT_BACKEND` to a `redis://` URL; the app forces **Postgres** (`django-db` + `django-celery-results`) so web workers avoid Redis pub/sub on task publish.                                                                                                                                                                                                                                                                                      |
| `CELERY_BROKER_CONNECTION_TIMEOUT`, `CELERY_REDIS_SOCKET_CONNECT_TIMEOUT`, `CELERY_REDIS_SOCKET_TIMEOUT` (optional; default **5s** so bad Redis fails fast)                                                                                                                                                                                                                                                                                                              |
| `SERVICE_ROLE` (set to `worker` / `beat` on Celery services, or rely on Railway's `RAILWAY_SERVICE_NAME="worker"` / `"beat"`; entrypoint auto-replaces the default gunicorn CMD with the right Celery command and skips web-only setup)                                                                                                                                                                                                                                  |
| `OPENAI_API_KEY` — required for AI tutor, embeddings (RAG), Whisper, TTS, GPT-4o vision (receipt scan)                                                                                                                                                                                                                                                                                                                                                                   |
| `OPENAI_MODEL_TUTOR` (optional, default `gpt-6.1-terra`) — chat tutor and CFO coach. GPT-6 models get `reasoning_effort: none` because that is what function calling on Chat Completions allows.                                                                                                                                                                                                                                                                         |
| `OPENAI_ALLOWED_MODELS_CSV` (optional, default includes `gpt-4o-mini,gpt-4o`)                                                                                                                                                                                                                                                                                                                                                                                            |
| `OPENAI_DAILY_TOKEN_BUDGET_FREE` (default `50000`), `OPENAI_DAILY_TOKEN_BUDGET_PREMIUM` (default `500000`) — per-user daily caps                                                                                                                                                                                                                                                                                                                                         |
| `OPENAI_MAX_PROMPT_CHARS` / `OPENAI_MAX_MESSAGES` / `OPENAI_MAX_MESSAGE_CHARS` / `OPENAI_MAX_TOKENS` (optional defaults)                                                                                                                                                                                                                                                                                                                                                 |
| OpenAI HTTP timeouts for tutor calls are **constants** in `education/services/ai_tutor.py` (not env vars).                                                                                                                                                                                                                                                                                                                                                               |
| **pgvector** — run `CREATE EXTENSION IF NOT EXISTS vector;` on the production Postgres before deploying AI features                                                                                                                                                                                                                                                                                                                                                      |
| `CIO_REGION` (`us` or `eu`), `CIO_SITE_ID`, `CIO_TRACK_API_KEY`, `CIO_CDP_API_KEY`, `CIO_APP_API_KEY` — Customer.io for transactional email + push + AI nudges                                                                                                                                                                                                                                                                                                           |
| `CIO_CDP_ENABLED`, `CIO_TRACK_ENABLED`, `CIO_TRANSACTIONAL_ENABLED`, `CIO_JOURNEY_EVENTS_ENABLED` (booleans; default sensible)                                                                                                                                                                                                                                                                                                                                           |
| `CIO_TRANSACTIONAL_TRIGGERS_JSON` — map `CioTemplate` slug → CIO transactional ID (`{"ai-nudge": "tx_id_123", "coach-brief": "tx_id_456", ...}`)                                                                                                                                                                                                                                                                                                                         |
| `RESEND_API_KEY` (when using Resend for email transport)                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `SENTRY_DSN`                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `ALPHA_VANTAGE_API_KEY`                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `HF_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY` (only if something in your deploy consumes them)                                                                                                                                                                                                                                                                                                                                                                      |

Railway may inject `RAILWAY_GIT_COMMIT_SHA`, `RAILWAY_RUN_UID`, etc. automatically.

---

## 2. Vercel (or any Vite frontend host)

The Vite config exposes **`VITE_*`** and **`REACT_APP_*`** to the browser bundle (`envPrefix` in `frontend/vite.config.ts`). You do **not** have to rename existing Vercel vars.

| Variable                                                            | Purpose                                                                         |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `VITE_BACKEND_URL` or `REACT_APP_BACKEND_URL`                       | API base; normalized to `…/api` in `@garzoni/core`                              |
| `VITE_CLOUDINARY_CLOUD_NAME` or `REACT_APP_CLOUDINARY_CLOUD_NAME`   | Cloudinary cloud name for `Images.*` (login/register backgrounds)               |
| `VITE_GOOGLE_OAUTH_CLIENT_ID` or `REACT_APP_GOOGLE_OAUTH_CLIENT_ID` | Web Google One Tap / button (same value as `GOOGLE_OAUTH_CLIENT_ID` on Railway) |
| `VITE_RECAPTCHA_SITE_KEY` or `REACT_APP_RECAPTCHA_SITE_KEY`         | Must match backend `RECAPTCHA_SITE_KEY`                                         |
| `VITE_SENTRY_DSN` or `REACT_APP_SENTRY_DSN`                         | Frontend Sentry DSN                                                             |
| `VITE_CIO_SITE_ID`                                                  | Customer.io site id for web tracking hook                                       |
| `VITE_CIO_REGION`                                                   | Optional (`eu` or `us`) for Customer.io web region routing                      |

CKEditor: `REACT_APP_CKEDITOR_LICENSE_KEY_*` continue to work with the prefix above.

---

## 3. Local development

| File                                                 | Used by                                                                                                                                                                                                                                               |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `backend/.env`                                       | `python manage.py runserver`, Docker backend (same names as Railway)                                                                                                                                                                                  |
| `frontend/.env` or `frontend/.env.development.local` | Vite (`VITE_*` only). **Do not** set `VITE_RECAPTCHA_SITE_KEY` / `REACT_APP_RECAPTCHA_SITE_KEY` to an empty string in `.env.development.local` — it overrides `frontend/.env` and causes `recaptcha_missing` while the backend still expects a token. |
| `mobile/.env`                                        | Expo / Metro (`EXPO_PUBLIC_*` + optional `CLOUDINARY_*` for scripts)                                                                                                                                                                                  |
| Repo root `.env`                                     | **Docker Compose only** (`POSTGRES_*` for the db container) — not read by Django                                                                                                                                                                      |

**Mobile (`mobile/.env`)**

| Variable                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_BACKEND_URL`                                                                                                                               |
| `EXPO_PUBLIC_WEB_APP_URL` (optional; web app origin for Tools / Legal WebViews, e.g. `https://app.example.com`)                                         |
| `EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME`                                                                                                                     |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`                                                                                                                      |
| `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`                                                                                                                      |
| `EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME` (optional; if omitted, derived from `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` as `com.googleusercontent.apps.{id-prefix}`) |
| `EXPO_PUBLIC_REVENUECAT_API_KEY_IOS`                                                                                                                    |
| `EXPO_PUBLIC_REVENUECAT_API_KEY_ANDROID`                                                                                                                |
| `EXPO_PUBLIC_SENTRY_DSN` (optional; mobile error reporting)                                                                                             |
| `EXPO_PUBLIC_CIO_SITE_ID`, `EXPO_PUBLIC_CIO_CDP_API_KEY`, `EXPO_PUBLIC_CIO_REGION` (Customer.io React Native SDK)                                       |

**Formatting:** no space after `=` in `.env` (e.g. `EXPO_PUBLIC_BACKEND_URL=https://…`, not `= https://…`). Use **`https://`** for production Railway/Vercel, not `http://`.

**API URL:** You may set `EXPO_PUBLIC_BACKEND_URL` to either `https://your-api.up.railway.app` or `https://your-api.up.railway.app/api` — the client normalizes to a single `/api` base.

`app.config.js` copies `EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME` into `extra.cloudinaryCloudName` and `EXPO_PUBLIC_WEB_APP_URL` into `extra.webAppUrl` for native. The Google Sign-In plugin’s iOS URL scheme is set from `EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME` or derived from the iOS client id; **after changing these, run a fresh native build** (`npx expo prebuild --clean` or EAS build), not only `expo start`.

**EAS builds:** define the same `EXPO_PUBLIC_*` values as EAS secrets.

---

## 4. Quick “what am I missing?”

| Symptom                                                                        | Add / fix                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web login backgrounds empty                                                    | `VITE_CLOUDINARY_CLOUD_NAME` on **Vercel** + images uploaded to Cloudinary under `garzoni/…`                                                                                                                                                                                                                                                                                                            |
| `Not Found: /media/.../path_images` or doubled legacy `*/backend/media` in URL | Backend serializers normalize paths; ensure files exist under `backend/media/path_images/` (Docker seed) or migrate to Cloudinary + `migrate_cloudinary_images`                                                                                                                                                                                                                                         |
| Mobile Google “not configured” / invalid token                                 | `GOOGLE_OAUTH_IOS_CLIENT_ID` (and/or Android / CSV) on **Railway**                                                                                                                                                                                                                                                                                                                                      |
| Mobile Google “missing URL scheme com.googleusercontent.apps.…”                | Set `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` (or explicit `EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME`), then **rebuild the iOS app** (scheme is baked into `Info.plist` at prebuild).                                                                                                                                                                                                                                 |
| Vercel `REACT_APP_BACKEND_URL`                                                 | Use **`https://`** for production API origin (match Railway’s public URL).                                                                                                                                                                                                                                                                                                                              |
| Mobile Apple fails after token                                                 | `APPLE_SIGNIN_BUNDLE_ID` or `APPLE_SIGNIN_AUDIENCES_CSV` on **Railway**                                                                                                                                                                                                                                                                                                                                 |
| Frontend Sentry never reports                                                  | `VITE_SENTRY_DSN` on **Vercel**                                                                                                                                                                                                                                                                                                                                                                         |
| CORS errors from production web                                                | `CORS_ALLOWED_ORIGINS_CSV` on **Railway** includes your exact site origin                                                                                                                                                                                                                                                                                                                               |
| Google **redirect_uri_mismatch** (web)                                         | In Google Cloud → Credentials → Web client, add **Authorized redirect URI** exactly `{FRONTEND_URL}/api/auth/google/callback` (same scheme/host as users’ browser, e.g. `https://www.garzoni.app/api/auth/google/callback`). Ensure Railway `FRONTEND_URL` matches that origin, or set `GOOGLE_OAUTH_REDIRECT_BASE` to that origin. Backend logs `Google OAuth redirect_uri=…` on each sign-in attempt. |
| **recaptcha_missing** (local dev)                                              | Remove empty recaptcha keys from `frontend/.env.development.local`, or set `RECAPTCHA_DISABLED=1` in `backend/.env` (never in production).                                                                                                                                                                                                                                                              |

---

## 5. Subsystems added since this doc was first written

Added 2026-08-18. Names only — never write a value into the repo (`detect-secrets` scans pre-commit
and in CI). Defaults cited from `backend/settings/settings.py`.

### Budgeting / open banking (Railway)

| Var                                                                    | Default    | Notes                                                                                                                   |
| ---------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------- |
| `BUDGETING_PROVIDER`                                                   | `disabled` | `disabled` \| `plaid`. **Leave it disabled** — the Plaid provider is a stub (`budgeting/services/providers.py:111-147`) |
| `BUDGETING_REGION`                                                     | —          | region hint for the provider                                                                                            |
| `PLAID_CLIENT_ID`, `PLAID_SECRET`, `PLAID_ENV`, `PLAID_WEBHOOK_SECRET` | —          | webhook signature verification **rejects everything** when the secret is unset                                          |
| `BUDGETING_FREE_STATEMENT_BYTES` / `_IMPORTS` / `_ROWS`                | —          | free-tier statement-import allowance (the paywall)                                                                      |
| `BUDGETING_MAX_STATEMENT_BYTES` / `_ROWS`                              | —          | hard upload ceiling for every plan                                                                                      |

### RevenueCat (Railway) — the primary payment channel

`REVENUECAT_API_KEY` (REST reconciliation is skipped without it) · `REVENUECAT_WEBHOOK_SECRET` ·
`STRIPE_REFERRAL_COUPON_ID`. Plan mapping is validated at boot when the API key is present.

### Customer.io webhooks

`CIO_WEBHOOK_SIGNING_SECRET` · `CIO_PUBLIC_PING_SECRET`.

> The Customer.io **event** paths are off by default: `CIO_TRACK_ENABLED=False`,
> `CIO_JOURNEY_EVENTS_ENABLED=False`, `CIO_REMINDERS_VIA_JOURNEYS=False`. Only CDP identify
> (`CIO_CDP_ENABLED=True`) and transactional (auto-on with `CIO_APP_API_KEY`) default on.
> Setting the keys is not enough to make events flow.

### Throttles (all env-overridable, DRF scopes)

`THROTTLE_RATE_ANON` · `THROTTLE_RATE_USER` · `LOGIN_THROTTLE_RATE` · `REGISTER_THROTTLE_RATE` ·
`REFRESH_THROTTLE_RATE` · `PASSWORD_RESET_THROTTLE_RATE` · `CONTACT_THROTTLE_RATE` ·
`HEARTS_GRANT_THROTTLE_RATE` · `HEARTS_REFILL_THROTTLE_RATE` · `PUSH_TOKEN_THROTTLE_RATE` ·
`FUNNEL_EVENT_THROTTLE_RATE` · `STATEMENT_UPLOAD_THROTTLE_RATE` · `FINANCE_EXTERNAL_THROTTLE_RATE` ·
`AI_TUTOR_THROTTLE_RATE_FREE` / `_PREMIUM`.

### Product flags — these change what users see

| Flag                                                                                | Default             | Effect                                                           |
| ----------------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------- |
| `GAMIFICATION_RETENTION_V2`                                                         | **False**           | weekly recap API, streak-rescue job and profile extras all no-op |
| `LEAGUES_ENABLED`                                                                   | True                | whole leagues service no-ops when off                            |
| `MISSIONS_LAZY_ASSIGNMENT`                                                          | True                | eager assignment kept as a kill-switch                           |
| `UX_PAYWALL_PLACEMENT`                                                              | `post_first_lesson` | or `onboarding` (straight after the quiz)                        |
| `BADGE_EVAL_SYNC`                                                                   | False               | badge evaluation sync vs debounced task                          |
| `GAMIFICATION_DAILY_GOAL_TARGET_XP`, `LEAGUE_COHORT_SIZE`, `NOTIFICATION_DAILY_CAP` | —                   | tuning knobs                                                     |

### Other live vars not previously listed

`LOG_LEVEL` · `JWT_REFRESH_TOKEN_DAYS` · `REFRESH_COOKIE_DOMAIN` / `_SAMESITE` · `AXES_*` ·
`MINIMUM_SIGNUP_AGE` · `CURRENT_TERMS_VERSION` · `CKEDITOR_5_LICENSE_KEY` ·
`CONTENT_TRANSLATION_MODEL` / `_PROVIDER` · `MARKET_*_CACHE_TTL` ·
`OPENAI_CACHE_TTL_SECONDS` / `OPENAI_IDEMPOTENCY_TTL_SECONDS` / `OPENAI_REWRITE_MODEL` /
`OPENAI_REWRITE_DELAY` / `OPENAI_ALLOWED_MODELS_CSV` · `HTTP_POOL_*` · `ALLOW_LOCAL_MEDIA_STORAGE`.

### Boot-time hard failures (production)

The backend raises `ImproperlyConfigured` and refuses to start when: `SECRET_KEY` is missing,
`RECAPTCHA_DISABLED` is set, the Stripe price/plan mapping is incomplete, the RevenueCat plan
mapping is bad, media storage is local without `ALLOW_LOCAL_MEDIA_STORAGE`, or Celery is eager
with a live broker. This is deliberate — a misconfigured boot is better than a silent one.

### Declared but unused — do not set these

`ALPHA_VANTAGE_API_KEY` · `FREE_CURRENCY_API_KEY` · `EXCHANGE_RATE_API_KEY` · `RECRAFT_API_KEY` ·
Google CSE keys · `HF_API_KEY` · `OPENROUTER_API_KEY` · `GROQ_API_KEY` ·
`CLOUDINARY_API_KEY` / `_API_SECRET` (use `CLOUDINARY_URL`) ·
`EXPO_PUBLIC_REVENUECAT_API_KEY_IOS` / `_ANDROID` (the live names are
`EXPO_PUBLIC_REVENUECAT_IOS_KEY` / `_ANDROID_KEY`).

---

## 6. No `.env.example` files

Templates were removed to avoid drift. This file is the checklist; copy variable **names** into Railway / Vercel / local `.env` yourself.

A machine-readable grouping of the same set, with what each var gates and its absence behaviour,
lives in [`../../.claude/context/integrations-and-env.md`](../../.claude/context/integrations-and-env.md).
