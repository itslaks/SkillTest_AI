# skilltest — AI-Assisted Coding Assessment Platform

## Overview
`skilltest` assesses developers on how effectively they use an AI assistant to write, refine, and debug code. Built alongside the existing workspace routes without overlap:
- **Frontend routes**: `/login`, `/verify`, `/register`, `/onboarding`, `/candidate`, `/candidate/reports/[sessionId]`, `/reviewer`, `/reviewer/sessions/[sessionId]`, `/admin`, `/admin/challenges`, `/admin/reviewers`, `/admin/settings`, `/test/[sessionId]`, `/employee/coding-tests`, `/manager/coding-tests`, `/manager/coding-tests/new`
- **Next.js API routes (`app/api/skilltest/`)**: `auth/{register,confirm-email,send-otp,verify-otp,me,onboarding}`, `candidate/{dashboard,skills}`, `sessions/{start,[sessionId],begin,chat,estimate-tokens,run-tests,autosave,proctor-event,recording-chunk,report,submit}`, `reviewer/{sessions,sessions/[sessionId],sessions/[sessionId]/override,export}`, `admin/{assignments,candidates,challenges,reviewers,settings}`
- **Proctoring**: `PreTestChecks.tsx` and `ProctorMonitor.tsx` share the same `lib/proctoring-vision.ts` (BlazeFace + FaceMesh + COCO-SSD + DOM listeners + reference face-match) and `lib/proctoring.ts` risk/auto-submit engine used by quizzes, plus MediaRecorder chunk uploads.
- **Email & Compliance**: `lib/skilltest/email.ts` delegates to `lib/email.ts` (SMTP + Resend) with `getSiteUrl()` links and `/unsubscribe` + `/privacy` footers. Legal pages live at `/privacy`, `/terms`, `/refund`, `/cookies`, `/data-deletion`, `/unsubscribe`.
- **Optional Python Backend & Sandbox**: FastAPI (`backend/`) and isolated Docker runner (`sandbox/`) with Node VM / Python / Wandbox fallback in `lib/skilltest/sandbox.ts`.

## Supabase Setup
1. Create a free-tier Supabase project and copy `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `DATABASE_URL` into `.env`.
2. Run the SQL migration `supabase/migrations/20261128_skilltest_schema.sql` in the Supabase SQL Editor (creates `st_*` tables, Row Level Security policies, and the private `skilltest-recordings` storage bucket).
3. Configure custom SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) using Brevo, Resend SMTP, or Gmail App Password to avoid Supabase's default hourly email limit. For local demos, set `DEV_OTP_BYPASS=true` to print 6-digit OTP codes to the backend console.
4. Seed initial data (admin from `ADMIN_EMAIL`, 4 coding challenges, rubric, and 5 synthetic candidates):
   ```bash
   cd backend && python seed_runner.py
   ```

## Running with Docker Compose
```bash
docker compose up --build
```
Starts `frontend` (`http://localhost:3000`), `backend` (`http://localhost:8000`), and builds `skilltest-sandbox:latest`.

## Hotkey Note (`Windows+L`)
The AI assistant shortcut defaults to `AI_HOTKEY=Ctrl+Shift+L` (`Cmd+Shift+L` on macOS). Do **not** configure `Windows+L` because Windows reserves `Win+L` at the OS level to lock the screen and browsers cannot intercept it.

## 7-Minute Demo Script
1. **Admin OTP Login**: Open `/login`, enter `ADMIN_EMAIL`, click **Send code**, enter the 6-digit OTP on `/verify` (check backend console if `DEV_OTP_BYPASS=true`).
2. **Create Reviewer & Assign Test**: In `/admin/reviewers`, create a reviewer. In `/admin`, assign **Top-K Frequent Elements** (`Python`, `30 min`, `12,000 tokens`) to a registered candidate.
3. **Candidate Onboarding & Pre-Test Checks**: Register at `/register`, verify, login via OTP, select skills at `/onboarding`, click **Start Test** on `/candidate`. Complete consent, mic check (3s), background check, and fullscreen.
4. **Prompting & Token Warnings**: Send a vague prompt (`"Solve Top-K"`), then re-paste the problem statement to trigger the high-consumption warning and efficiency hints. Send 5+ turns to trigger `"Context reduced from A to B tokens"`.
5. **Public Pass -> Bug Injection -> Debug**: Refine until all 5 public tests pass. The server injects `mut-topk-1` and displays the red hairline bar: `"A bug has been introduced. Find and fix it."` Debug and resubmit.
6. **Instant Report & Email**: View the 40/10/30/20 explainable scorecard and personalized AI tips on `/candidate/reports/[sessionId]` (also sent via SMTP).
7. **Reviewer Dashboard & Excel Export**: Open `/reviewer` to inspect the 5 seeded synthetic candidates + live session, view the scatter plot, adjust `PROCTOR_SENSITIVITY` in `.env` to demonstrate proctor logging, and click **Export Excel** to download `.xlsx`.
