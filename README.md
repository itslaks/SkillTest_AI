# skilltest

AI-assisted coding assessment platform. Candidates solve a problem by prompting an AI assistant inside a monitored workspace. The platform scores how well they prompt, test and debug, then gives reviewers an explainable scorecard.

Roles: **Candidate**, **Reviewer**, **Admin**. Sign in is by email code only.

## Session flow

1. The admin assigns a test (skillset, date and time, token budget). The candidate gets an email, and a reminder 15 minutes before the start.
2. Pre-test checks: fullscreen, camera, microphone, face reference. Recording starts.
3. The candidate prompts the AI. Every turn is charged to the live token meter.
4. Generated code runs against public tests in the sandbox. The candidate refines it.
5. On the first full public pass a bug is injected: "A bug has been introduced. Find and fix it."
6. The candidate debugs and resubmits. Hidden tests run on submit.
7. Scorecard (40 prompt quality, 10 prompt improvement, 30 test cases, 20 debug) is shown instantly and emailed with a candidate ID.

## Stack

Next.js 16 (App Router), React 19, Tailwind 4, TypeScript, Monaco editor, Phosphor icons, Supabase (Postgres, Storage), nodemailer or Resend, recharts, xlsx.

## Layout

| Path | Purpose |
| --- | --- |
| `app/login`, `register`, `verify`, `onboarding` | Email-code sign in, candidate registration, skillset |
| `app/candidate` | Dashboard, assigned tests, reports, resume upload |
| `app/test/[sessionId]` | Pre-test checks and the coding workspace |
| `app/reviewer` | Assigned candidates, scorecards, AI assessment, exports |
| `app/admin` | Candidates and tests, reviewers, questions, settings, documents |
| `app/api/skilltest` | All application APIs |
| `app/api/cron/coding-test-reminders` | 15 minute reminder sweep |
| `app/api/health`, `app/api/ready` | Health and readiness |
| `lib/skilltest` | Tokens, scoring, sandbox, LLM and token engine, proctor report, notifications |
| `components/skilltest` | Workspace, token meter, proctor monitor, shells |
| `supabase/migrations` | Database schema, run in name order |
| `sandbox/Dockerfile` | Isolated runner image for `SANDBOX_MODE=docker` |
| `scripts/seed-supabase.mjs` | Optional demo data |

## Local setup

```bash
npm install
cp .env.example .env.local   # fill in the values
npm run dev
```

Run every file in `supabase/migrations` in the Supabase SQL editor first. Optional demo data: `npm run seed:skilltest`.

## Deploy on Vercel

See [docs/SKILLTEST_DEPLOY.md](docs/SKILLTEST_DEPLOY.md). In short:

1. Import the repository in Vercel (framework: Next.js, no build overrides).
2. Add the variables from `.env.example`. Required: `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `NEXT_PUBLIC_APP_URL`, `SKILLTEST_TOKEN_SECRET`, a mail provider, an AI key, `CRON_SECRET`, and `JUDGE0_URL` or `PISTON_URL` (Vercel has no Docker).
3. `vercel.json` registers a daily reminder sweep. For the 15 minute cadence, add the GitHub secrets `APP_URL` and `CRON_SECRET`; `.github/workflows/coding-test-reminders.yml` then calls the endpoint every 5 minutes.

## Configuration

Every tunable (token thresholds, summarise-after-turns, proctoring limits, idle prompt, hotkey, time limit) is an environment variable. The admin Settings tab shows the live values and a configuration health check.
