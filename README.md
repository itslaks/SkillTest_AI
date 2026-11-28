<a id="top"></a>

# SkillTest_AI — AI-Assisted Coding Assessment & Enterprise Training Platform

> **Assess how developers prompt, debug, and reason with AI—combined with enterprise training operations, ML proctoring, and compliance reporting in one Next.js 16 application.**

[![Next.js](https://img.shields.io/badge/Next.js-16.2.6-000000?style=for-the-badge&logo=nextdotjs&logoColor=white)](https://nextjs.org/)
[![React](https://img.shields.io/badge/React-19.2.6-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4.3-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Deployed on Vercel](https://img.shields.io/badge/Vercel-Ready-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://vercel.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg?style=for-the-badge)](./LICENSE)

---

## Table of Contents

- [Explain It in 30 Seconds](#explain-it-in-30-seconds)
- [Overview](#overview)
- [Key Features](#key-features)
- [Architecture Diagram](#architecture-diagram)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [How It Works](#how-it-works)
  - [Live Coding & Bug-Injection Sequence](#live-coding--bug-injection-sequence)
  - [Module & Dependency Map](#module--dependency-map)
  - [Database Schema (`st_*` Core)](#database-schema-st_-core)
  - [Session Lifecycle State Machine](#session-lifecycle-state-machine)
  - [Deployment & Runtime Topology](#deployment--runtime-topology)
- [Getting Started](#getting-started)
- [Usage & API Reference](#usage--api-reference)
- [FAQ, Troubleshooting & Advanced Config](#faq-troubleshooting--advanced-config)
- [Roadmap](#roadmap)
- [Contributing, License & Contact](#contributing-license--contact)

---

## Explain It in 30 Seconds

**SkillTest_AI** solves a modern hiring and upskilling problem: *traditional coding tests only grade final code, not whether a developer can effectively direct an AI assistant and debug real regressions.*

In SkillTest_AI, candidates code inside a proctored **Monaco IDE** with an **embedded AI assistant** and a **difficulty-scaled token budget** (`4,000` Easy / `12,000` Medium / `16,000` Hard). Once their code passes all public tests, the server **injects a deterministic bug** that they must diagnose and fix. The platform then produces an **explainable 100-point scorecard** (`Prompt Quality 40 + Prompt Improvement 10 + Test Cases 30 + Debug 20`), tracks **token efficiency**, and runs alongside a full **Training Management System (TMS)** for quizzes, batches, attendance, certificates, and compliance exports.

```mermaid
flowchart LR
    classDef frontend fill:#4FC3F7,stroke:#0277BD,color:#000,font-weight:bold
    classDef backend fill:#81C784,stroke:#2E7D32,color:#000,font-weight:bold
    classDef database fill:#FFB74D,stroke:#E65100,color:#000,font-weight:bold
    classDef external fill:#BA68C8,stroke:#6A1B9A,color:#fff,font-weight:bold

    subgraph Client["🌐 Frontend (Next.js 16 / React 19)"]
        UI["🖥️ Monaco IDE + AI Chat"]:::frontend
        Proc["📷 TF.js COCO-SSD Proctor"]:::frontend
    end

    subgraph Server["⚙️ Backend (App Router APIs & Actions)"]
        API["🔌 Session & Admin APIs"]:::backend
        Engine["🧠 Optimizer, Sandbox & Scorer"]:::backend
    end

    subgraph Data["🗄️ Data & External Services"]
        DB["🗄️ Supabase Postgres & Auth"]:::database
        LLM["☁️ Groq / Gemini / OpenAI"]:::external
        Mail["📧 Nodemailer SMTP / Resend"]:::external
    end

    UI -->|"REST / Server Actions"| API
    Proc -->|"Integrity Events & WebM"| API
    API --> Engine
    Engine -->|"SQL / RLS / JWT"| DB
    Engine -->|"Chat & Rubric Judge"| LLM
    Engine -->|"OTP, Assign & Reports"| Mail
```

*Caption: High-level overview showing how the browser IDE and ML proctor communicate with Next.js server routes, which coordinate Supabase, multi-provider LLMs, and SMTP email.*

[Back to top](#top)

---

## Overview

### The Problem
- Standard coding assessments ban AI or ignore how candidates prompt, leading to blind copy-pasting or unrealistic testing conditions.
- Enterprise training teams struggle to connect assessments, proctoring evidence, attendance, and compliance reports in a single auditable system.

### The Solution
- **AI-Native Coding Assessment**: Evaluates prompt clarity, iterative refinement, edge-case coverage, token discipline, and post-injection bug diagnosis.
- **Zero-Trust Proctoring**: Client-side TensorFlow.js (`coco-ssd`, `face-detection`, `face-landmarks-detection`) runs on downscaled frames (`256×192`) to prevent editor lag while strictly enforcing multi-person, device, gaze, and tab-switch rules.
- **Unified Training Ops**: Includes MCQ quizzes, batch management, attendance imports, certificates, badges, leaderboards, and Excel/PDF compliance exports.

### Audience
| Role | Portal Routes | Core Responsibilities |
|---|---|---|
| **Admin** | `/admin`, `/manager/admin` | Bootstrap system, manage reviewers/users, create challenges, configure platform settings, view all audits |
| **Reviewer** *(Staff / Trainer)* | `/reviewer`, `/manager/coding-tests` | Create & assign coding tests/quizzes, inspect prompt timelines & proctoring logs, override scores, export Excel/PDF |
| **Candidate** *(Employee)* | `/candidate`, `/employee/coding-tests`, `/test/[sessionId]` | Authenticate via Email OTP, complete pre-test checks, solve coding tests with AI, review explainable scorecards |

[Back to top](#top)

---

## Key Features

### AI Coding Assessment Engine
- 💻 **14-Language Monaco IDE**: Supports `Python`, `C`, `C++`, `Java`, `JavaScript`, `TypeScript`, `Scala`, `Go`, `Rust`, `C#`, `Kotlin`, `Swift`, `Ruby`, and `PHP` with starter templates.
- 🤖 **Multi-Provider LLM Routing**: Automatically routes `gsk_...` keys to **Groq** (with `/openai/v1/models` 404 auto-discovery), `AIza...` keys to **Gemini**, and `sk-...` keys to **OpenAI** with cross-provider fallback.
- 🪙 **Difficulty-Scaled Token Budgets**: Enforces **4,000** (Easy), **12,000** (Medium), and **16,000** (Hard) token limits with a live token meter, sparkline, and context summarization (`CONTEXT_SUMMARIZE_AFTER_TURNS=4`).
- 🐞 **Deterministic Bug Injection**: On the candidate's first 100% public test pass, the server mutates the code (e.g., `<=` to `<`) and enters the debug phase.
- 📊 **Explainable 100-Point Rubric**: Every score outputs `Score X/Y. Reason: ...` across **Prompt Quality (40)**, **Prompt Improvement (10)**, **Test Cases (30)**, and **Debug Test Cases (20)**, plus informational Token Efficiency.
- 🧪 **Hybrid Code Sandbox**: Fast in-process Node `vm` for JavaScript, local `python3`/`python` subprocess, Wandbox remote compiler fallback, and optional isolated Docker runner (`sandbox/`).
- ✨ **AI & Multi-Format Challenge Studio**: Create challenges manually, via natural-language AI generation, or by uploading **CSV, TXT, PDF, XLSX, or JSON** files.

### Proctoring, Training Ops & Notifications
- 🛡️ **ML Proctoring (`ProctorMonitor.tsx`)**: Camera/mic/background/fullscreen pre-checks, 2-frame strict multi-person detection alert banner, electronic device detection, gaze tracking, and chunked WebM recording uploads.
- 📧 **Automated Email & In-App Alerts**: Sends Email OTPs, assignment notices, and rich HTML scorecard reports via Nodemailer SMTP or Resend, plus `training_notifications`.
- 🎓 **Enterprise TMS Suite**: Adaptive MCQ quizzes, batch lifecycle ops, attendance tracking, 250+ gamified badges, PDF certificates, AI Command Chatbot, and Excel/PDF exports.
- ⚖️ **Privacy & Legal Pages**: Built-in `/privacy`, `/terms`, `/refund`, `/cookies`, `/data-deletion`, and `/unsubscribe` routes with cookie consent banner.

[Back to top](#top)

---

## Architecture Diagram

```mermaid
flowchart LR
    classDef frontend fill:#4FC3F7,stroke:#0277BD,color:#000,font-weight:bold
    classDef backend fill:#81C784,stroke:#2E7D32,color:#000,font-weight:bold
    classDef database fill:#FFB74D,stroke:#E65100,color:#000,font-weight:bold
    classDef external fill:#BA68C8,stroke:#6A1B9A,color:#fff,font-weight:bold

    subgraph Browser["🌐 Browser Client"]
        AuthPages["🔐 OTP Auth & Onboarding"]:::frontend
        StudioPages["🛠️ Admin & Reviewer Studio"]:::frontend
        Workspace["💻 TestWorkspace & Prompt Rail"]:::frontend
        Proctor["📷 ProctorMonitor (TF.js)"]:::frontend
    end

    subgraph NextServer["⚙️ Next.js 16 Server"]
        Actions["⚡ Server Actions (coding-tests.ts)"]:::backend
        SessionRoutes["🔌 /api/skilltest/sessions/*"]:::backend
        AdminRoutes["🔌 /api/skilltest/admin & reviewer/*"]:::backend
        CoreLib["🧠 llm.ts · sandbox.ts · scoring.ts"]:::backend
    end

    subgraph Storage["🗄️ Supabase & External"]
        Supabase["🗄️ Supabase Postgres + Auth + Storage"]:::database
        LLM["☁️ Groq / Gemini / OpenAI"]:::external
        Wandbox["🧪 Node VM / Python / Wandbox"]:::external
        SMTP["📧 Nodemailer SMTP / Resend"]:::external
    end

    AuthPages -->|"OTP & JWT"| Supabase
    StudioPages -->|"Form / File Upload"| Actions
    Workspace -->|"Chat, Run, Autosave, Submit"| SessionRoutes
    Proctor -->|"Events & WebM Chunks"| SessionRoutes
    StudioPages -->|"Review & Export"| AdminRoutes

    Actions --> CoreLib
    SessionRoutes --> CoreLib
    AdminRoutes --> Supabase

    CoreLib -->|"Read/Write st_*"| Supabase
    CoreLib -->|"Prompts & Judge"| LLM
    CoreLib -->|"Execute Tests"| Wandbox
    CoreLib -->|"HTML Reports & Alerts"| SMTP
```

*Caption: Full system architecture separating browser components, Next.js server routes/actions, core SkillTest engine libraries, and external persistence/AI/execution services.*

[Back to top](#top)

---

## Tech Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Framework** | Next.js `16.2.6` (App Router, Turbopack) | Full-stack React SSR, Server Actions, and REST API routes |
| **Language** | TypeScript `5.x` & React `19.2.6` | End-to-end type safety and interactive UI |
| **Styling & UI** | Tailwind CSS `4.3`, Radix UI, Lucide, Phosphor Icons | Accessible components, dark IDE theme, and responsive dashboards |
| **Code Editor** | `@monaco-editor/react` `4.7.0` | Live multi-language editor and revision diff viewer |
| **Database & Auth** | Supabase (`@supabase/ssr`, `@supabase/supabase-js`) | PostgreSQL with RLS, Email OTP Auth, and private recording storage |
| **AI / LLM** | Groq (`llama-3.3-70b-versatile` / `qwen/qwen3.8-27b`), Gemini, OpenAI | Coding assistant, challenge generation, and LLM-as-judge scoring |
| **ML Proctoring** | `@tensorflow/tfjs` + `@tensorflow-models/coco-ssd` & `face-detection` | Client-side person, device, and gaze detection |
| **Sandbox** | Node `vm`, local Python, Wandbox API, optional Docker (`sandbox/`) | Isolated multi-language test execution |
| **Files & Exports** | `xlsx`, `pdf-parse`, `mammoth`, `jspdf`, `jspdf-autotable` | Import CSV/XLSX/PDF/DOCX challenges; export Excel & PDF reports |
| **Email** | `nodemailer` `8.0.10` & `resend` `6.12.2` | Custom SMTP / Resend delivery for OTPs, assignments, and reports |
| **Testing** | Node native test runner (`tests/*.test.ts`), Playwright `1.59.1` | Unit tests and browser smoke tests |

[Back to top](#top)

---

## Project Structure

```text
SkillTest_AI/
├── app/                              # Next.js App Router pages & REST endpoints
│   ├── api/
│   │   ├── skilltest/                # SkillTest REST API (auth, sessions, reviewer, admin)
│   │   ├── export/                   # Excel & PDF report exporters
│   │   ├── cron/                     # Scheduled governance & email retry jobs
│   │   └── privacy/                  # Data deletion & unsubscribe endpoints
│   ├── admin/                        # Admin portal (challenges, reviewers, settings)
│   ├── reviewer/                     # Reviewer portal & session inspector
│   ├── candidate/                    # Candidate dashboard & scorecard reports
│   ├── test/[sessionId]/             # Live proctored coding workspace
│   ├── manager/                      # TMS Staff portal (coding-tests, quizzes, ops)
│   ├── employee/                     # Learner portal (coding-tests, quizzes, badges)
│   ├── login/, verify/, register/    # Email OTP auth & onboarding pages
│   └── privacy/, terms/, cookies/    # Legal & compliance pages
├── components/
│   ├── skilltest/                    # TestWorkspace, ProctorMonitor, PreTestChecks, TokenMeter
│   ├── manager/                      # AssignCodingTestDialog, sidebar, header, analytics
│   ├── employee/                     # EmployeeShellNav, quiz & badge views
│   ├── legal/                        # Cookie consent banner & legal page shell
│   └── ui/                           # 50+ Radix/shadcn primitives
├── lib/
│   ├── skilltest/                    # Core engine: llm.ts, sandbox.ts, scoring.ts, email.ts, auth.ts
│   ├── actions/                      # Server Actions (coding-tests.ts, quizzes, operations)
│   ├── backend/                      # Layered controllers -> services -> repositories
│   ├── proctoring.ts & vision.ts     # Risk weights & TensorFlow detection helpers
│   └── supabase/                     # Browser, server, and service-role DB clients
├── database/migrations/              # 001+ sequential TMS SQL migrations
├── supabase/migrations/              # 20261128_skilltest_schema.sql (st_* tables & RLS)
├── backend/                          # Optional Python FastAPI backend & seed_runner.py
├── sandbox/                          # Optional isolated Docker runner image
├── docs/                             # Architecture, proctoring, BRD, and setup guides
├── tests/                            # Unit tests (node --test)
├── docker-compose.yml                # Multi-container local stack (frontend, backend, sandbox)
└── vercel.json                       # Vercel Cron configuration
```

[Back to top](#top)

---

## How It Works

### Live Coding & Bug-Injection Sequence

```mermaid
sequenceDiagram
    actor C as 👤 Candidate
    participant IDE as 🖥️ TestWorkspace
    participant API as 🔌 Session API
    participant LLM as ☁️ Groq/Gemini/OpenAI
    participant SBX as 🧪 Sandbox
    participant DB as 🗄️ Supabase

    C->>IDE: Enter prompt (Ctrl+Shift+L)
    IDE->>API: POST /sessions/{id}/chat
    API->>LLM: Optimized context + code diff
    LLM-->>API: Solution + token counts
    API->>DB: Save st_prompt_turns & deduct tokens
    API-->>IDE: AI response + updated TokenMeter

    C->>IDE: Click Run Tests
    IDE->>API: POST /sessions/{id}/run-tests
    API->>SBX: Execute public tests
    SBX-->>API: 100% pass (coding phase)
    API->>DB: Inject bug mutation (phase = bug_injected)
    API->>SBX: Re-run mutated code
    API-->>IDE: Mutated code + failing tests alert

    C->>IDE: Debug & Submit (or Timer Expiry)
    IDE->>API: POST /sessions/{id}/submit
    API->>SBX: Run pre-bug & post-bug hidden tests
    API->>LLM: Judge prompt quality & tips (4s cap)
    API->>DB: Save st_scorecards & complete session
    API-->>IDE: Redirect to /candidate/reports/{id}
```

*Caption: End-to-end request lifecycle from AI prompting through deterministic bug injection to hidden-test scoring.*

### Module & Dependency Map

```mermaid
flowchart LR
    classDef frontend fill:#4FC3F7,stroke:#0277BD,color:#000,font-weight:bold
    classDef backend fill:#81C784,stroke:#2E7D32,color:#000,font-weight:bold
    classDef database fill:#FFB74D,stroke:#E65100,color:#000,font-weight:bold

    Pages["🖥️ app/**/page.tsx"]:::frontend
    Comps["🧩 components/skilltest/*"]:::frontend
    Actions["⚡ lib/actions/coding-tests.ts"]:::backend
    Routes["🔌 app/api/skilltest/**"]:::backend
    Engine["🧠 lib/skilltest/{llm,sandbox,scoring}"]:::backend
    DB["🗄️ lib/skilltest/db.ts (Supabase)"]:::database

    Pages --> Comps
    Pages --> Actions
    Comps --> Routes
    Actions --> Engine
    Actions --> DB
    Routes --> Engine
    Routes --> DB
    Engine --> DB
```

*Caption: Dependency flow from Next.js pages and UI components into server actions, API routes, core engine modules, and Supabase.*

### Database Schema (`st_*` Core)

```mermaid
erDiagram
    st_profiles ||--o{ st_assignments : receives
    st_challenges ||--o{ st_assignments : assigned_in
    st_challenges ||--o{ st_sessions : instantiates
    st_profiles ||--o{ st_sessions : takes
    st_sessions ||--o{ st_prompt_turns : logs
    st_sessions ||--o{ st_code_revisions : tracks
    st_sessions ||--o{ st_test_runs : records
    st_sessions ||--o{ st_integrity_logs : monitors
    st_sessions ||--|| st_scorecards : produces

    st_profiles {
        uuid id PK
        text role "admin | reviewer | candidate"
        text email
        jsonb skills
        boolean onboarded
    }
    st_challenges {
        uuid id PK
        text slug UK
        text difficulty "easy | medium | hard"
        int token_budget
        jsonb bug_mutations
    }
    st_sessions {
        uuid id PK
        text status "pending | active | completed"
        text phase "coding | bug_injected | scored"
        int tokens_used
        text pre_bug_code
        text final_code
    }
    st_scorecards {
        uuid id PK
        float total_score
        boolean passed
        text token_efficiency_rating
    }
```

*Caption: Core SkillTest PostgreSQL schema defined in `supabase/migrations/20261128_skilltest_schema.sql` with Row-Level Security.*

### Session Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> pending: Assignment Created
    pending --> active_coding: Pre-test Checks Passed (/begin)
    active_coding --> active_coding: AI Prompts & Test Runs
    active_coding --> bug_injected: First 100% Public Pass
    bug_injected --> bug_injected: Debug Prompts & Re-tests
    active_coding --> scored: Manual / Auto-Submit (/submit)
    bug_injected --> scored: Debug Fixed & Submitted (/submit)
    scored --> [*]: Scorecard + Email Sent
```

*Caption: Assessment session states from initial assignment through pre-bug coding, injected regression debugging, and final scoring.*

### Deployment & Runtime Topology

```mermaid
flowchart LR
    classDef frontend fill:#4FC3F7,stroke:#0277BD,color:#000,font-weight:bold
    classDef backend fill:#81C784,stroke:#2E7D32,color:#000,font-weight:bold
    classDef external fill:#BA68C8,stroke:#6A1B9A,color:#fff,font-weight:bold

    Git["📦 GitHub (origin/main)"]:::external
    Vercel["☁️ Vercel Build & Hosting"]:::backend
    Cron["⏰ Vercel Cron (04:30 UTC)"]:::backend
    Docker["🐳 Docker Compose (Local/Alt)"]:::frontend

    Git -->|"Auto Deploy"| Vercel
    Vercel -->|"Triggers /api/cron/training-governance"| Cron
    Git -.->|"docker compose up --build"| Docker
```

*Caption: Production deployment via GitHub + Vercel (with daily governance cron from `vercel.json`) and optional local Docker Compose stack.*

[Back to top](#top)

---

## Getting Started

### Prerequisites
- **Node.js 22+** and **npm**
- A **Supabase** project (free tier works)
- At least one LLM API key (**Groq**, **Gemini**, or **OpenAI**)
- Custom **SMTP** credentials (Gmail App Password, Brevo, or Resend) for Email OTP & reports

### 1. Clone & Install

```bash
git clone https://github.com/itslaks/SkillTest_AI.git
cd SkillTest_AI
npm install --legacy-peer-deps
```

### 2. Configure Database
Run the SkillTest schema migration in the **Supabase SQL Editor**:
- `supabase/migrations/20261128_skilltest_schema.sql` (creates `st_*` tables, RLS policies, and the `skilltest-recordings` bucket).
- *(If setting up the full TMS portal from scratch, also apply migrations in `database/migrations/`.)*

### 3. Environment Variables
Copy `.env.example` to `.env.local` and configure the required keys:

| Variable | Purpose | Example / Default |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL | `https://xyz.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase public anon key | `eyJ...` |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side admin key (never expose to client) | `eyJ...` |
| `NEXT_PUBLIC_APP_URL` | Canonical app URL for report & auth links | `http://localhost:3000` |
| `ADMIN_EMAIL` | Pre-seeded admin email address | `admin@company.com` |
| `LLM_PROVIDER` | Primary provider (`groq`, `gemini`, `openai`) | `groq` |
| `CANDIDATE_AI_API_KEY` | API key for candidate coding assistant | `gsk_...` / `AIza...` / `sk-...` |
| `CANDIDATE_AI_MODEL` | Model for candidate chat | `llama-3.1-8b-instant` |
| `ADMIN_REVIEWER_AI_API_KEY` | API key for challenge gen & scoring judge | `gsk_...` / `AIza...` / `sk-...` |
| `ADMIN_REVIEWER_AI_MODEL` | Model for challenge generation | `qwen/qwen3.8-27b` |
| `JUDGE_MODEL` | Model for 100-point rubric tips | `qwen/qwen3.8-27b` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Custom SMTP delivery | `smtp.gmail.com`, `587` |
| `DEV_OTP_BYPASS` | Log 6-digit OTP codes to console in local dev | `false` |
| `NEXT_PUBLIC_AI_HOTKEY` | Shortcut to focus AI chat *(avoid `Win+L`)* | `Ctrl+Shift+L` |
| `PASS_THRESHOLD` | Minimum score out of 100 to pass | `60` |

> [!TIP]
> You can use **Groq** (`gsk_...`), **Gemini** (`AIza...`), or **OpenAI** (`sk-...`) keys in `CANDIDATE_AI_API_KEY` / `ADMIN_REVIEWER_AI_API_KEY`—the router in `lib/skilltest/llm.ts` auto-detects the provider from the key prefix and even auto-discovers available Groq models on `404`.

### 4. Run, Test & Deploy

```bash
# Development server
npm run dev

# Unit tests + lint + typecheck
npm test

# Production build & start
npm run build
npm run start
```

Optional Docker Compose stack (Frontend + FastAPI backend + isolated Docker sandbox):
```bash
docker compose up --build
```

[Back to top](#top)

---

## Usage & API Reference

### Key SkillTest Endpoints (`app/api/skilltest/`)

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/skilltest/auth/send-otp` | Send 6-digit Email OTP (blocks unregistered/unverified users) |
| `POST` | `/api/skilltest/auth/verify-otp` | Verify OTP and establish role session |
| `POST` | `/api/skilltest/sessions/start` | Initialize or resume an assigned coding session |
| `POST` | `/api/skilltest/sessions/[sessionId]/begin` | Mark pre-test checks complete and start timer |
| `POST` | `/api/skilltest/sessions/[sessionId]/chat` | Send prompt to AI assistant, optimize context, deduct tokens |
| `POST` | `/api/skilltest/sessions/[sessionId]/run-tests` | Execute public tests; inject bug mutation on first 100% pass |
| `POST` | `/api/skilltest/sessions/[sessionId]/proctor-event` | Log ML proctoring or DOM integrity events with snapshot |
| `POST` | `/api/skilltest/sessions/[sessionId]/submit` | Run hidden tests, compute 100-pt scorecard, email rich HTML report |
| `GET` | `/api/skilltest/reviewer/export` | Export candidate sessions & scorecards to `.xlsx` |
| `GET` | `/api/health` & `/api/ready` | Health and readiness probes |

### Quick 7-Minute Demo Walkthrough
1. **Admin Login**: Visit `/login`, enter `ADMIN_EMAIL`, and verify the 6-digit OTP at `/verify`.
2. **Create & Assign**: Open `/manager/coding-tests/new` to generate a challenge with **AI** or upload a **CSV/TXT/PDF/XLSX/JSON** file, then assign it to candidates via the searchable dropdown.
3. **Candidate Workspace**: Log in as a candidate, pass camera/mic/background/fullscreen checks, and solve the problem in `/test/[sessionId]`.
4. **Bug Injection & Report**: Pass all public tests to trigger the injected bug, debug it, submit, and inspect the explainable scorecard at `/candidate/reports/[sessionId]` (also delivered via email).

[Back to top](#top)

---

## FAQ, Troubleshooting & Advanced Config

<details>
<summary><strong>FAQ: Why do Easy, Medium, and Hard tests have different token budgets?</strong></summary>

Token budgets scale with problem complexity (**Easy: 4,000**, **Medium: 12,000**, **Hard: 16,000**) so candidates are rewarded for writing concise, structured prompts rather than dumping entire problem statements repeatedly.

</details>

<details>
<summary><strong>Troubleshooting: Groq returns <code>404 model_not_found</code></strong></summary>

Some Groq accounts restrict specific models (like `llama-3.3-70b-versatile`). Set `CANDIDATE_AI_MODEL=llama-3.1-8b-instant` and `ADMIN_REVIEWER_AI_MODEL=qwen/qwen3.8-27b`, or rely on the built-in `resolveAvailableGroqModel()` fallback in `lib/skilltest/llm.ts` which automatically queries `https://api.groq.com/openai/v1/models` and selects an enabled model.

</details>

<details>
<summary><strong>Troubleshooting: Why not use <code>Windows+L</code> for the AI hotkey?</strong></summary>

Windows reserves `Win+L` at the OS level to lock the workstation, so browsers cannot intercept it. Use `Ctrl+Shift+L` (default) or `Cmd+Shift+L` on macOS.

</details>

<details>
<summary><strong>Advanced Config: Proctoring, Token Thresholds & Scoring Tuning</strong></summary>

All thresholds are configurable via `.env.local` / Vercel Environment Variables:
- `NEXT_PUBLIC_PROCTOR_SENSITIVITY` (`low` | `medium` | `high`)
- `NEXT_PUBLIC_PROCTOR_CONFIRM_FRAMES` (default `5` in API, `3` in client fallback; multi-person enforces `2` frames)
- `NEXT_PUBLIC_GAZE_AWAY_SECONDS` (default `5`)
- `NEXT_PUBLIC_TOKEN_AMBER_PERCENT` (`70`) & `NEXT_PUBLIC_TOKEN_RED_PERCENT` (`90`)
- `SIMILARITY_THRESHOLD` (`0.85` Jaccard threshold for duplicate prompt penalties)
- `DEBUG_TOKEN_PENALTY_PERCENT` (`30`)

</details>

[Back to top](#top)

---

## Roadmap

- [x] Email OTP authentication, onboarding, and strict Admin / Reviewer / Candidate RBAC
- [x] 14-language Monaco IDE with difficulty-scaled token meter and prompt history sidebar
- [x] Deterministic bug injection and 100-point explainable rubric scoring
- [x] Client-side TF.js COCO-SSD proctoring with downscaled frames and multi-person enforcement
- [x] AI & multi-format (`CSV`, `TXT`, `PDF`, `XLSX`, `JSON`) challenge creation
- [x] Multi-provider LLM router (Groq, Gemini, OpenAI) with automatic fallback
- [x] GitHub Actions CI workflow (`.github/workflows/ci.yml`) for automated lint, typecheck, and unit tests
- [ ] Add downloadable PDF scorecard attachment alongside the rich HTML scorecard email

[Back to top](#top)

---

## Contributing, License & Contact

### Contributing
1. Fork the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Run `npm test` (lint, TypeScript check, and unit tests) before opening a pull request.
3. Keep all tunable thresholds in environment variables (`.env.example`) rather than hardcoding values.

### License & Contact
- **License**: [MIT License](./LICENSE)
- **Maintainer**: [@itslaks](https://github.com/itslaks)
- **Project Email**: [skilltestai01@gmail.com](mailto:skilltestai01@gmail.com)
- **Issues**: [GitHub Issues](https://github.com/itslaks/SkillTest_AI/issues)

[Back to top](#top)
