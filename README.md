# Vocl — Voice-First AI Technical Interview Simulator (Build for Bharat Hackathon)

**Vocl** is a hands-free, eyes-free, Socratic AI technical interview simulator built for Indian engineering students and developers practicing during daily commutes in **Indian English and Hinglish**.

> Isolated public-ready monorepo for the Scaler Wispr Flow "Build for Bharat" Hackathon (Round 2). Zero hardcoded secrets or API keys anywhere in the codebase.

---

## Quick Start (`docker compose up`)

Run the web UI locally on **http://localhost:3000** with zero `.env` setup required (boots into Local Preview Mode using the bundled 50-drill catalog; copy `.env.example` to `.env` to enable Supabase Auth and live Gemini voice sessions):

```bash
docker compose up --build
```

- **Live Web Demo:** https://vocl-demo.pages.dev
- **Evaluator Login:** `judges@vocl.live` / `Judges123` (unlimited daily quota)
- **Android Pocket Mode APK:** https://github.com/Yog-1to1-code/Vocl-for-Bharat/releases/latest

---

## Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients (Zero Worker Audio Proxy)"]
        Web["Web App\n(Cloudflare Pages · Vite + React)\nAudioWorklet 16kHz + WebAudio 24kHz"]
        Android["Android App\n(Pure Java + XML Views)\nPocketModeForegroundService + WakeLock"]
    end

    subgraph ControlPlane["Cloudflare Worker (Control Plane)"]
        Worker["worker/\n/health · /api/problems\n/api/session/start · /api/tool · /api/session/end"]
    end

    subgraph Google["Google Gemini API (v1beta)"]
        Live["Gemini Live WebSocket\n(Ephemeral Token · Direct Audio)"]
        Eval["Gemini 3.5 Flash Lite\n(Deep Brain Tool + Autopsy Grading)"]
    end

    subgraph Data["Supabase"]
        DB["Postgres\n(sessions, tool_events, rate_limits)"]
        Storage["Private Storage Bucket\n(recordings/*.webm|ogg)"]
    end

    Web & Android -- "1. Start / Tool / End JSON" --> Worker
    Worker -- "Mint single-use ephemeral token" --> Live
    Worker -- "evaluate_approach & Autopsy JSON" --> Eval
    Worker -- "Session & telemetry + Signed Upload URL" --> DB
    Web & Android <-- "2. Direct 16kHz↑ / 24kHz↓ PCM + Barge-in" --> Live
    Web & Android -- "3. Direct PUT Opus Recording (24 kbps)" --> Storage
```

### Monorepo Layout

| Directory | Role |
| :--- | :--- |
| `shared/problems.json` | 32 curated technical interview drills across **DSA (14)**, **System Design (6)**, **DevOps (6)**, and **CS Fundamentals (6)** with constraints, edge cases, and progressive Socratic hints. |
| `supabase/schema.sql` | PostgreSQL schema (`sessions`, `tool_events`, `rate_limits`), RLS lockdown, atomic rate-limit RPC, and private `recordings` Storage bucket setup. |
| `worker/` | Cloudflare Worker (TypeScript) control plane: rate limiting, Gemini Live `v1beta` ephemeral token minting, Supabase signed upload URLs, non-blocking `evaluate_approach` Deep Brain, and Autopsy Scorecard grading. |
| `web/` | Cloudflare Pages app (Vite + React + TS) with Tesla/Apple Fitness+ OLED-black UI, `AudioWorklet` 16 kHz PCM capture, 24 kHz jitter-buffered playback with instant barge-in, and direct client-to-Supabase Opus recording upload. |
| `android/` | Native **Pure Java + XML Views** app (`minSdk 26`, `targetSdk 34`, `compileSdk 34`, Gradle 8.7 / AGP 8.4.0, Java 17 — zero Kotlin/Compose) featuring **True Pocket Mode** (`PocketModeForegroundService` + `PARTIAL_WAKE_LOCK` + Bluetooth/headset `MODE_IN_COMMUNICATION` + hardware AEC/NS) so users can lock their phone screen mid-interview. |

---

## 1. Supabase Setup

1. Create a new Supabase project.
2. Open the **SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql).
   - Creates `sessions`, `tool_events`, and `rate_limits` with Row Level Security enabled (default-deny for `anon`/`authenticated`; accessed only by the Worker via `service_role`).
   - Creates the atomic `check_and_increment_rate_limit` RPC.
   - Creates the **private** `recordings` Storage bucket (25 MB limit, `audio/webm` & `audio/ogg`).
3. Copy your **Project URL** and **Service Role Key** from **Project Settings → API** (never expose the service role key in Web or Android).

---

## 2. Cloudflare Worker (Backend Control Plane)

```bash
cd worker
npm install
npm run typecheck
```

### Local Development

```bash
cp .dev.vars.example .dev.vars
# Fill in GEMINI_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JUDGE_BYPASS_CODE
npm run dev
```

Verify health:

```bash
curl http://localhost:8787/health
```

### Production Deployment

```bash
cd worker
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put JUDGE_BYPASS_CODE   # e.g. SCALER2026
npm run deploy
```

> **Swapping Live Models:** Update `GEMINI_LIVE_MODEL` in `worker/wrangler.toml` (defaults to `gemini-3.8-live`; swap to `gemini-2.5-flash-native-audio-dialog` if desired) and redeploy.

> **Judge Bypass:** Judges on shared Wi-Fi can append `?judge=SCALER2026` to the Web App URL (or set `JUDGE_CODE` in Android `local.properties`) to bypass the 5 sessions/hour per-IP limit.

---

## 3. Web App (Cloudflare Pages)

```bash
cd web
cp .env.example .env.local
# Set VITE_API_BASE_URL to your deployed Worker URL
# Set VITE_APK_RELEASE_URL to your GitHub Releases APK URL
npm install
npm run dev
```

### Production Build & Cloudflare Pages Deploy

```bash
cd web
npm run build
npx wrangler pages deploy dist --project-name vocl-hackathon-web
```

Or connect this GitHub repo in **Cloudflare Pages**:
- **Root directory:** `web`
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Environment variables:** `VITE_API_BASE_URL`, `VITE_APK_RELEASE_URL`

---

## 4. Android App (Pocket Mode Release APK)

### Configure Backend URL

```bash
cd android
cp local.properties.example local.properties
```

Edit `android/local.properties`:

```properties
API_BASE_URL=https://vocl-hackathon-worker.<your-subdomain>.workers.dev
JUDGE_CODE=
```

### Release Signing Guide (`assembleRelease`)

1. Generate a release keystore (keep it out of git — `*.jks` and `keystore.properties` are gitignored):

```bash
keytool -genkeypair -v \
  -keystore android/vocl-release.jks \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -alias vocl-hackathon
```

2. Create `android/keystore.properties`:

```properties
storeFile=vocl-release.jks
storePassword=YOUR_STORE_PASSWORD
keyAlias=vocl-hackathon
keyPassword=YOUR_KEY_PASSWORD
```

3. Build the signed release APK (requires **JDK 17** for Gradle 8.7 / AGP 8.4.0):

```bash
cd android
# On macOS with Homebrew OpenJDK 17:
JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ./gradlew assembleRelease
# Debug build:
JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ./gradlew assembleDebug
```

4. Locate the signed APK at:

```text
android/app/build/outputs/apk/release/app-release.apk
```

5. Upload `app-release.apk` to **GitHub Releases** and set `VITE_APK_RELEASE_URL` in Cloudflare Pages so mobile web visitors can install Pocket Mode in one tap.

---

## Security & Privacy Notes

- **Zero secrets in repo:** All keys live in Cloudflare Worker Secrets and gitignored `.dev.vars` / `local.properties` / `keystore.properties`.
- **Single-use ephemeral tokens:** Gemini Live tokens are minted server-side (`uses: 1`, `newSessionExpireTime: +2m`, `expireTime: +20m`) with `Cache-Control: no-store`.
- **Zero Worker audio proxy:** Clients stream PCM directly to Gemini Live and `PUT` Opus recordings directly to Supabase Storage via signed upload URLs.
