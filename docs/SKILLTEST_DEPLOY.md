# skilltest deployment checklist

Do these once, in order, before the first release.

1. Database. In the Supabase SQL editor run the skilltest migrations, ending with
   `supabase/migrations/20261201_skilltest_extensions.sql`. It adds scheduling, reminders, candidate IDs,
   resume fields and reviewer assignment. Until it runs, the app still works but scheduling, reminders and
   reviewer scoping are limited. The admin Settings tab shows a health check for this.
2. Environment. Copy `.env.example` and fill in at least:
   - Supabase keys and `NEXT_PUBLIC_APP_URL` / `APP_URL`
   - `SKILLTEST_TOKEN_SECRET` (long random value)
   - a mail provider (`RESEND_API_KEY` or `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`) and `SMTP_FROM` or `EMAIL_FROM`
   - an AI key (`CANDIDATE_AI_API_KEY`, or `GEMINI_API_KEY` / `OPENAI_API_KEY`)
   - `CRON_SECRET`
   - five distinct, reachable demo inboxes: `ADMIN_EMAIL`, `DEMO_REVIEWER_EMAIL`, and `DEMO_CANDIDATE_1_EMAIL` through `DEMO_CANDIDATE_3_EMAIL`
3. Sandbox. Use `SANDBOX_MODE=docker` where Docker is available. On hosts without Docker, set
   `JUDGE0_URL` or `PISTON_URL`; the fallbacks listed in `SANDBOX_FALLBACKS` are tried automatically.
4. Reminders. `vercel.json` runs the reminder route once a day (the Vercel Hobby limit); Vercel sends
   `Authorization: Bearer $CRON_SECRET` automatically when `CRON_SECRET` is set. For the 15 minute reminder
   the workflow `.github/workflows/coding-test-reminders.yml` calls the route every 5 minutes. Add the
   repository secrets `APP_URL` and `CRON_SECRET` (same value as the app).
5. Seed (optional demo data). Set the five demo email variables in `.env.local`, then run
   `npm run seed:skilltest`. It creates four coding challenges, one admin, one reviewer, three candidates,
   and synthetic completed sessions for the reviewer dashboard. The addresses must be real inboxes because
   production login codes are delivered by email. If your mail provider supports plus-address aliases, five
   aliases can point to one inbox. Add the same addresses and mail-provider settings to Vercel before seeding
   the production Supabase project.
6. Storage. The `skilltest-recordings` bucket is created by the schema migration. It stores session
   recordings and malpractice screenshots.

Roles are Candidate, Reviewer and Admin. Sign in is by email code only. Reviewers are registered by an admin.
