# Vocl — Voice-First Socratic Technical Interview Simulator for India

**Vocl** is a hands-free, eyes-free, Socratic AI technical interview simulator built for Indian engineering students and developers — supporting natural **Indian English & Hinglish** code-switching, **instant barge-in**, **Android Pocket Mode**, and a **4-dimension Autopsy Scorecard**.

> Built for **Scaler × Wispr Flow "Build for Bharat" (Round 2: Inclusive Education)**. Zero hardcoded secrets or API keys anywhere in the repository.

---

### Evaluator Quick-Start

| Resource | Access | Notes |
| :--- | :--- | :--- |
| **Live Web App** | https://vocl-demo.pages.dev | Cloudflare Pages (OLED-black Apple HIG UI) |
| **Android Pocket Mode APK** | [Latest GitHub Release](https://github.com/Yog-1to1-code/Vocl-for-Bharat/releases/latest) | Pure Java + XML Views (`minSdk 26`, Foreground Service + WakeLock) |
| **Unlimited Evaluator Login** | `judges@vocl.live` / `Judges123` | DB-level `is_unlimited = true` override (standard accounts capped at 10 min/day) |
| **Zero-Secret Local Run** | `docker compose up` → http://localhost:3000 | Boots in ~13s with **no `.env` file** into Local Preview Mode |

---

## The Problem & Why Voice-First Matters for Bharat

Millions of Indian engineering students practice Data Structures & Algorithms by typing in silence on LeetCode — then freeze when asked to think out loud, defend time/space complexity, or handle edge cases in live technical interviews.

Typing-first prep misses the hardest part of real interviews: **articulating trade-offs under conversational pressure**. Vocl replaces silent typing with real-time, Socratic voice drills:

- **Natural English & Hinglish:** Candidates can explain approaches in Indian English or mix in Hinglish naturally without rigid command syntax.
- **Instant Barge-In:** Interrupt the AI interviewer mid-sentence just like a real engineering interview.
- **Hands-Free Android Pocket Mode:** Lock your screen during a metro, bus, or auto commute while `PocketModeForegroundService` keeps `16 kHz` mic capture and `24 kHz` voice playback alive over Bluetooth or wired headsets.
- **Socratic Nudging, Never Spoilers:** Instead of handing out answers, Vocl probes brute-force baselines, bottlenecks, and missed edge cases.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Clients["Clients (Zero Worker Audio Proxy)"]
        Web["Web App\n(web/ · Vite + React + TS)\nAudioWorklet 16kHz + WebAudio 24kHz"]
        Android["Android App\n(android/ · Pure Java + XML)\nPocketModeForegroundService + WakeLock"]
    end

    subgraph Edge["Cloudflare Worker Control Plane (worker/)"]
        API["/api/problems · /api/quota\n/api/session/start · /api/tool · /api/session/end"]
        Token["Mint Scoped Gemini Ephemeral Token"]
        Brain["Non-Blocking Deep Brain\nevaluate_approach + Autopsy Grading\n(gemini-3.5-flash-lite)"]
    end

    subgraph Gemini["Google Gemini API (v1beta)"]
        Live["Gemini Live WebSocket\n(gemini-3.8-live · Direct Audio)"]
    end

    subgraph Supabase["Supabase (Auth · Postgres · Storage)"]
        Auth["Supabase Auth (Email + Google OAuth)"]
        DB["Postgres\n(sessions, tool_events, user_quotas, daily_usage)"]
        Storage["Private Storage Bucket\n(recordings/*.webm|ogg)"]
    end

    Web & Android -- "1. Auth JWT + Start / Tool / End JSON" --> API
    API --> Token
    API --> Brain
    API -. "ctx.waitUntil async writes" .-> DB
    Web & Android <-- "2. Direct 16kHz↑ / 24kHz↓ PCM + Barge-in" --> Live
    Web & Android -- "3. Direct PUT Opus Recording (16-24 kbps)" --> Storage
    Web & Android --> Auth
```

### Why Cloudflare Workers + Direct Ephemeral Tokens (Scalability & Unit Economics)

- **Zero Audio Proxy Bottleneck:** On `POST /api/session/start`, the Worker mints a single-use, short-lived **Gemini Ephemeral Token** and steps completely out of the media path. Real-time `16 kHz` PCM audio streams directly between the client and Gemini Live, eliminating server bandwidth costs and enabling horizontal concurrency.
- **Global Edge / Low Latency in India:** Sub-millisecond isolate cold starts on Cloudflare's edge network keep `/api/session/start` and `/api/tool` responsive across India without paying for idle VMs.
- **Zero Dead-Air Tool Calling:** Gemini Live is configured with `behavior: "NON_BLOCKING"` tool declarations and `scheduling: "WHEN_IDLE"` tool responses so `evaluate_approach` runs asynchronously on `gemini-3.5-flash-lite` without pausing or freezing the interviewer mid-sentence.
- **Non-Blocking Persistence & Cost-Controlled Unit Economics:** Session metadata and tool events are flushed to Supabase via `ctx.waitUntil` off the critical path, while per-account daily voice quotas (`600s` / 10 min/day free cap in `user_quotas` & `daily_usage`) prevent runaway API spend while allowing DB-level `is_unlimited` overrides for evaluators.

---

## Verified Production Benchmarks

All benchmarks below were executed directly against our live Cloudflare Worker (`https://vocl-for-bharat.aiprojecttester.workers.dev`) and live Gemini + Supabase backends.

### 1. Parallel Live Voice Concurrency (`scripts/live_concurrency_test.mjs`)

Simulates `N` concurrent users running full end-to-end voice interviews in parallel using real `16 kHz` PCM audio (`tests/palindrome_ramble.wav`, `34.93s`, `1,117,658` bytes), including WebSocket handshake, live non-blocking `/api/tool` calls, Supabase Storage audio upload, and gzipped 4-dimension grading:

| Wave | Success Rate | Wall Time | WS Drops | 429s | p50 TTFA (First AI Audio) | p50 Live Tool (`/api/tool`) | p50 Audio PUT | p50 4-Axis Grading (`/api/session/end`) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **Wave 1 (`N = 3`)** | **3 / 3 (100%)** | `61.4s` | `0` | `0` | `678 ms` | `1436 ms` | `866 ms` | `1896 ms` |
| **Wave 2 (`N = 5`)** | **5 / 5 (100%)** | `61.4s` | `0` | `0` | `592 ms` | `1545 ms` | `804 ms` | `1885 ms` |
| **Total (`8 / 8`)** | **100% PASS** | — | **`0`** | **`0`** | **`592 ms` (Wave 2)** | **`1436–1545 ms`** | **`804–866 ms`** | **`1.88 s` (`1885 ms`)** |

### 2. HTTP Control-Plane Stress Test (`scripts/stress_test.mjs`)

**`80 / 80` (100% HTTP `200`, `0` errors)** across four concurrent stages:

| Stage | Endpoint | Concurrency | Status (`200 / 429 / 4xx / 5xx / TO`) | Min | p50 | p95 | Max | Wall |
|---|---|---:|---|---:|---:|---:|---:|---:|
| 1 | `GET /api/problems` | `50` | `50 / 0 / 0 / 0 / 0` | `457 ms` | `679 ms` | `1174 ms` | `1796 ms` | `1878 ms` |
| 2 | `POST /api/session/start` | `15` | `15 / 0 / 0 / 0 / 0` | `844 ms` | `913 ms` | `1428 ms` | `1428 ms` | `1429 ms` |
| 3 | `POST /api/tool` | `10` | `10 / 0 / 0 / 0 / 0` | `1229 ms` | `1393 ms` | `1721 ms` | `1721 ms` | `1722 ms` |
| 4 | `POST /api/session/end` (gzip) | `5` | `5 / 0 / 0 / 0 / 0` | `1445 ms` | `1597 ms` | `1944 ms` | `1944 ms` | `1944 ms` |

### Reproduce Benchmarks

```bash
# 1. HTTP Control-Plane Stress Test (80 concurrent requests)
JUDGE_CODE=<your_judge_code> node scripts/stress_test.mjs

# 2. Parallel Live Voice Concurrency Test (Wave 1: N=3, Wave 2: N=5)
JUDGE_CODE=<your_judge_code> node scripts/live_concurrency_test.mjs
```

---

## Curated 50-Drill Problem Bank & 4-Dimension Autopsy Scorecard

`shared/problems.json` powers both the Web and Android clients (and is served with edge caching from `GET /api/problems` with `X-Catalog-Version: v2-lc-50`):

| Track | Count | Highlights |
|---|---:|---|
| **DSA** | `32` | Curated LeetCode problems with exact problem numbers (e.g., `#5` Longest Palindromic Substring, `#146` LRU Cache), constraints, and optimal Big-O targets |
| **India-Scale System Design** | `6` | Real-world architectures including **UPI Real-Time Payment Ledger**, **IRCTC Tatkal Queue**, and **Swiggy/Zomato Live Rider Tracking** |
| **DevOps** | `6` | Production incident drills (e.g., Postgres 99% CPU, Kubernetes crash loops, memory leaks) |
| **CS Fundamentals** | `6` | OS, Networking, DBMS, and Concurrency deep-dives |

### 4-Dimension Autopsy Scorecard & Grades Analytics

Every completed drill is graded by `gemini-3.5-flash-lite` into a structured JSON scorecard (`AutopsyScorecard`) evaluating:

1. **Problem & Approach (`correctnessScore`):** Algorithmic soundness and core data structure / architectural fit.
2. **Complexity Rigor (`complexityScore`):** Accuracy of stated time & space Big-O (`isOptimal`, `userComplexity` vs. `optimalComplexity`).
3. **Edge-Case Coverage (`edgeCasesScore`):** Identifying boundary conditions, empty inputs, concurrency hazards, and `missedEdgeCases`.
4. **Communication (`communicationScore`):** Clarity, structured thinking-out-loud, and `communicationFeedback`.

The **Grades** dashboard visualizes progress with an interactive SVG **Score Progression** area chart (with average reference line and hover scrubbing) alongside a **"Where You Stand"** 4-axis breakdown.

---

## Quick Start (`docker compose up` — Zero Secrets Required)

No `.env` file is required to inspect the UI locally:

```bash
git clone https://github.com/Yog-1to1-code/Vocl-for-Bharat.git
cd Vocl-for-Bharat && docker compose up
```

- Opens on **http://localhost:3000** (builds in ~13s via multi-stage `web/Dockerfile` + Nginx).
- When `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are unset, the app boots cleanly in **Local Preview Mode** with all 50 drills browsable from `shared/problems.json`, and displays `"API key not set"` gracefully if **Start Audio Session** is clicked without keys.
- To enable full Supabase Auth + live Gemini voice sessions locally, copy `.env.example` to `.env` and fill in your credentials.

### Environment Variables (`.env.example`)

| Variable | Scope | Purpose | Placeholder |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | `worker/` | Gemini Live token minting, tool evaluation & grading | `your_gemini_api_key` |
| `SUPABASE_URL` | `worker/` | Supabase project URL for Auth, DB & Storage | `https://your-project.supabase.co` |
| `SUPABASE_ANON_KEY` | `worker/` | Supabase anon/public key | `your_supabase_anon_key` |
| `SUPABASE_SERVICE_ROLE_KEY` | `worker/` | Worker server-side DB & signed upload URLs | `your_service_role_key` |
| `VITE_API_BASE` / `VITE_API_BASE_URL` | `web/` | Cloudflare Worker base URL | `http://localhost:8787` |
| `VITE_SUPABASE_URL` | `web/` | Supabase project URL for client Auth | `https://your-project.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | `web/` | Supabase anon key for client Auth | `your_supabase_anon_key` |

---

## Monorepo Structure

```text
Vocl-for-Bharat/
├── web/                  # Vite + React + TypeScript SPA (Cloudflare Pages + Dockerfile/Nginx)
├── worker/               # Cloudflare Worker control plane (ephemeral tokens, /api/tool, grading)
├── android/              # Native Pure Java + XML Views Android app (Pocket Mode Foreground Service)
├── shared/               # Single source of truth 50-drill catalog (problems.json)
├── supabase/
│   ├── schema.sql        # Base Postgres schema, RLS policies, rate_limits RPC & recordings bucket
│   └── migrations/       # Per-account user_quotas, daily_usage & 600s/day cap migrations
├── scripts/              # Catalog curation & live concurrency/stress test harnesses
├── docker-compose.yml    # Zero-secret local web preview on http://localhost:3000
└── .env.example          # Consolidated placeholder environment template
```
