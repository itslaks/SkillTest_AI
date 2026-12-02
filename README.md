# SkillTest_AI

AI-assisted coding & MCQ assessment platform. Candidates solve coding challenges by prompting an AI assistant inside a proctored Monaco IDE workspace, unlock a realistic debugging regression once all public and hidden test cases pass, and receive an explainable, interactive scorecard.

Roles: **Candidate**, **Reviewer**, **Admin**.

---

## Core Features

1. **Coding Assessment & Sandbox Execution**
   - Supports Python and JavaScript execution across `docker`, `local`, `judge0`, `piston`, and `wandbox` runners.
   - Multi-question assignments: admins and reviewers can assign single or multiple coding challenges (plus scheduled open/due windows and proctoring toggles) to candidates in one batch.
   - **Strict Debugging Gate**: Bug injection only triggers **after 100% of both public and hidden test cases pass**.
   - **Varied Algorithmic Bug Injection**: Rotates across loop boundaries (`range(len(...))`, index starts), sentinel initializers (`-Infinity`/`float('-inf')`), control flow (`continue`/`break`, boolean predicates), sorting comparators, and boundary comparisons, preferring subtle edge-case failures over trivial wrappers.

2. **Configurable Scoring Criteria (Admin Settings)**
   - Admins can edit the 100-point scoring weights in real time via **Admin -> Settings** (`PUT /api/skilltest/admin/settings` and FastAPI `PUT /admin/settings`):
     - **Prompt Quality (%)** (default `40%`)
     - **Prompt Improvement (%)** (default `10%`)
     - **Code Quality / Test Cases (%)** (default `30%`)
     - **Debugging / Bug Fix (%)** (default `20%`)
   - Passing requires meeting both the configurable **Minimum Pass Score** (minimum `70%`) and the **Test-Case Pass Gate** on both pre-bug and final submitted code.

3. **Bulk Candidate Onboarding (Excel, CSV, TXT, PDF)**
   - Admins can upload candidate rosters in `.xlsx`, `.xls`, `.csv`, `.txt`, or `.pdf` format from **Admin -> Candidates -> Bulk Upload Candidates**.
   - Supports live preview & validation before account creation, duplicate handling (`Skip` or `Update existing accounts`), and downloadable Excel/CSV templates.

4. **Quizzes & Interactive Reports**
   - Full MCQ quiz creation (AI-generated, CSV/Excel/PDF upload, or manual) and candidate quiz player (`/quizzes/[quizId]`).
   - Interactive candidate scorecard & analytics (`/candidate/reports/[sessionId]`) with Recharts pillar vs. threshold charts and prompt-token progression.
   - Webcam vision proctoring (`face-detection`, `face-landmarks-detection`, `coco-ssd` `mobilenet_v2` object detection for mobile phones/books) and reviewer media evidence viewer.

---

## Bulk Candidate / Employee Upload Template

Accepted file formats: **Excel (`.xlsx`, `.xls`)**, **CSV (`.csv`)**, **Text (`.txt` — comma, tab, or pipe separated)**, and **PDF (`.pdf` tabular text)**.

Required column headers (case-insensitive):

| s.no | name | mail id | password | phone number |
| --- | --- | --- | --- | --- |
| 1 | Aarav Sharma | aarav.sharma@example.com | Pass@1234 | +919876543210 |
| 2 | Priya Nair | priya.nair@example.com | Pass@5678 | +919812345678 |

**CSV template example (`skilltest-bulk-candidates-template.csv`):**

```csv
s.no,name,mail id,password,phone number
1,Aarav Sharma,aarav.sharma@example.com,Pass@1234,+919876543210
2,Priya Nair,priya.nair@example.com,Pass@5678,+919812345678
```

**Notes:**
- `password` must be at least 6 characters.
- `mail id` must be a valid email address; duplicates in the same file are flagged in the preview.
- Download pre-formatted `.xlsx` or `.csv` templates directly from the **Bulk Upload Candidates** dialog in **Admin -> Candidates** (or `GET /api/skilltest/admin/candidates/bulk/template?format=xlsx|csv`).

---

## Stack

- **Frontend / Next.js API**: Next.js 16 (App Router), React 19, Tailwind CSS 4, TypeScript, Monaco Editor, Phosphor Icons, Recharts, SheetJS (`xlsx`), `pdf-parse`, Supabase (Postgres, Auth, Storage).
- **Python Backend (`backend/`)**: FastAPI, SQLAlchemy, Alembic, Pydantic Settings, `openpyxl`, `pypdf`, `bcrypt`.

---

## Layout

| Path | Purpose |
| --- | --- |
| `app/login`, `register`, `verify`, `onboarding` | Sign in, candidate registration, skillset |
| `app/candidate` | Dashboard, assigned coding tests & quizzes, interactive reports, resume upload |
| `app/test/[sessionId]` | Pre-test checks and the coding + AI debugging workspace |
| `app/quizzes/[quizId]` | Candidate MCQ quiz player & results |
| `app/reviewer` | Assigned candidates, scorecards, AI assessment, Excel/CSV exports |
| `app/admin` | Candidates (single & bulk import), challenges, quizzes, reviewers, editable scoring settings |
| `app/api/skilltest` | Next.js API routes |
| `backend/` | FastAPI backend service |
| `lib/skilltest` | Scoring engine, settings store, bulk parser, sandbox, varied bug injection, proctoring |
| `supabase/migrations` | Database schema SQL migrations, run in filename order |

---

## Local Setup

```bash
npm install
cp .env.example .env.local   # fill in the values
npm run dev
```

Run every file in `supabase/migrations` in order in the Supabase SQL editor (including `20261202_skilltest_scoring_settings.sql` for persistent scoring criteria). Optional demo data: `npm run seed:skilltest`.

For the Python FastAPI backend (`backend/`):

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --reload
```

---

## Verification

```bash
npm run typecheck
node --experimental-strip-types --test tests/skilltest-fixes.test.ts tests/scoring-and-integrity.test.ts tests/quiz-performance-analysis.test.ts
npm run build
```
