-- skilltest extensions: candidate CID + resume, richer assignments, reviewer assignments.
-- Safe to run more than once. Run after 20261128_skilltest_schema.sql and 20261128_skilltest_otp_store.sql.

-- Candidate ID (CID) and resume metadata
alter table public.st_profiles add column if not exists cid varchar(24);
alter table public.st_profiles add column if not exists resume_path text;
alter table public.st_profiles add column if not exists resume_filename text;
alter table public.st_profiles add column if not exists resume_uploaded_at timestamptz;

update public.st_profiles
  set cid = 'CID-' || upper(substr(md5(id::text), 1, 8))
  where role = 'candidate' and cid is null;

create unique index if not exists st_profiles_cid_key on public.st_profiles (cid) where cid is not null;

-- Assignment scheduling, token budget, proctoring toggle, reminders and kill-switch
alter table public.st_assignments add column if not exists scheduled_at timestamptz;
alter table public.st_assignments add column if not exists token_budget integer;
alter table public.st_assignments add column if not exists proctoring_enabled boolean not null default true;
alter table public.st_assignments add column if not exists assignment_email_sent_at timestamptz;
alter table public.st_assignments add column if not exists reminder_sent_at timestamptz;
alter table public.st_assignments add column if not exists disabled boolean not null default false;
alter table public.st_assignments add column if not exists disabled_reason text;

create index if not exists st_assignments_candidate_idx on public.st_assignments (candidate_id);
create index if not exists st_assignments_scheduled_idx on public.st_assignments (scheduled_at);

-- Reviewer <-> candidate session assignments (a reviewer sees only what is assigned)
create table if not exists public.st_reviewer_assignments (
  id uuid primary key,
  reviewer_id uuid not null references public.st_profiles(id) on delete cascade,
  candidate_id uuid not null references public.st_profiles(id) on delete cascade,
  session_id uuid references public.st_sessions(id) on delete cascade,
  assigned_by uuid references public.st_profiles(id),
  created_at timestamptz not null default now(),
  unique (reviewer_id, session_id)
);

create index if not exists st_reviewer_assignments_reviewer_idx on public.st_reviewer_assignments (reviewer_id);
create index if not exists st_reviewer_assignments_candidate_idx on public.st_reviewer_assignments (candidate_id);

alter table public.st_reviewer_assignments enable row level security;

drop policy if exists "st_reviewer_assignments_read" on public.st_reviewer_assignments;
create policy "st_reviewer_assignments_read" on public.st_reviewer_assignments
  for select using (reviewer_id = auth.uid() or public.st_current_role() = 'admin');

drop policy if exists "st_reviewer_assignments_admin_write" on public.st_reviewer_assignments;
create policy "st_reviewer_assignments_admin_write" on public.st_reviewer_assignments
  for all using (public.st_current_role() = 'admin');

-- Private bucket for candidate resumes
insert into storage.buckets (id, name, public)
values ('skilltest-resumes', 'skilltest-resumes', false)
on conflict (id) do nothing;
