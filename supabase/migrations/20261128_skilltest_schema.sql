-- skilltest schema + RLS policies + private storage bucket
-- Uses st_* prefix so it never collides with existing TMS tables in public schema.

create table if not exists public.st_profiles (
  id uuid primary key,
  email varchar(255) not null unique,
  role varchar(32) not null default 'candidate',
  first_name varchar(120) not null default '',
  last_name varchar(120) not null default '',
  phone varchar(40),
  skills jsonb not null default '[]'::jsonb,
  onboarded boolean not null default false,
  active boolean not null default true,
  email_verified boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.st_challenges (
  id uuid primary key,
  slug varchar(120) not null unique,
  title varchar(255) not null,
  difficulty varchar(32) not null default 'medium',
  statement text not null,
  constraints jsonb not null default '[]'::jsonb,
  languages jsonb not null default '["python"]'::jsonb,
  starter_code jsonb not null default '{}'::jsonb,
  sample_io jsonb not null default '[]'::jsonb,
  public_tests jsonb not null default '[]'::jsonb,
  hidden_tests jsonb not null default '[]'::jsonb,
  reference_solution jsonb not null default '{}'::jsonb,
  bug_mutations jsonb not null default '[]'::jsonb,
  time_limit_minutes integer not null default 30,
  token_budget integer not null default 12000,
  rubric jsonb not null default '{}'::jsonb,
  created_by uuid references public.st_profiles(id),
  created_at timestamptz not null default now()
);

create table if not exists public.st_assignments (
  id uuid primary key,
  challenge_id uuid not null references public.st_challenges(id) on delete cascade,
  candidate_id uuid not null references public.st_profiles(id) on delete cascade,
  assigned_by uuid references public.st_profiles(id),
  due_at timestamptz,
  status varchar(32) not null default 'assigned',
  created_at timestamptz not null default now()
);

create table if not exists public.st_sessions (
  id uuid primary key,
  assignment_id uuid references public.st_assignments(id) on delete set null,
  challenge_id uuid not null references public.st_challenges(id) on delete cascade,
  candidate_id uuid not null references public.st_profiles(id) on delete cascade,
  language varchar(32) not null default 'python',
  status varchar(32) not null default 'pending',
  phase varchar(32) not null default 'pre_check',
  started_at timestamptz,
  ends_at timestamptz,
  submitted_at timestamptz,
  tokens_used integer not null default 0,
  token_budget integer not null default 12000,
  bug_injected_at timestamptz,
  bug_mutation_applied jsonb,
  pre_bug_code text,
  final_code text,
  recording_paths jsonb not null default '[]'::jsonb,
  state_snapshot jsonb not null default '{}'::jsonb,
  is_synthetic boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.st_prompt_turns (
  id uuid primary key,
  session_id uuid not null references public.st_sessions(id) on delete cascade,
  turn_index integer not null,
  user_prompt text not null,
  ai_response text not null,
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  total_tokens integer not null default 0,
  context_before_tokens integer not null default 0,
  context_after_tokens integer not null default 0,
  estimated_cost_usd double precision not null default 0,
  warning_flag boolean not null default false,
  warning_reason text,
  test_pass_rate_after double precision,
  is_summarized boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.st_code_revisions (
  id uuid primary key,
  session_id uuid not null references public.st_sessions(id) on delete cascade,
  revision_index integer not null,
  language varchar(32) not null default 'python',
  code text not null,
  diff_from_prev text,
  trigger varchar(32) not null default 'manual',
  created_at timestamptz not null default now()
);

create table if not exists public.st_test_runs (
  id uuid primary key,
  session_id uuid not null references public.st_sessions(id) on delete cascade,
  scope varchar(32) not null default 'public',
  passed_count integer not null default 0,
  total_count integer not null default 0,
  results jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.st_integrity_logs (
  id uuid primary key,
  session_id uuid not null references public.st_sessions(id) on delete cascade,
  event_type varchar(64) not null,
  severity varchar(16) not null default 'info',
  payload jsonb not null default '{}'::jsonb,
  evidence_path text,
  created_at timestamptz not null default now()
);

create table if not exists public.st_scorecards (
  id uuid primary key,
  session_id uuid not null unique references public.st_sessions(id) on delete cascade,
  prompt_quality_score double precision not null default 0,
  prompt_quality_reason text not null default '',
  prompt_quality_breakdown jsonb not null default '[]'::jsonb,
  prompt_improvement_score double precision not null default 0,
  prompt_improvement_reason text not null default '',
  test_cases_score double precision not null default 0,
  test_cases_reason text not null default '',
  debug_score double precision not null default 0,
  debug_reason text not null default '',
  total_score double precision not null default 0,
  passed boolean not null default false,
  token_efficiency_rating varchar(32) not null default 'Average',
  token_efficiency_notes text not null default '',
  what_went_well jsonb not null default '[]'::jsonb,
  areas_of_improvement jsonb not null default '[]'::jsonb,
  ai_tips jsonb not null default '[]'::jsonb,
  overrides jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.st_idempotency_keys (
  key varchar(255) primary key,
  endpoint varchar(255) not null,
  user_id uuid,
  response_status integer not null default 200,
  response_body jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Helper for RLS role lookup
create or replace function public.st_current_role()
returns text
language sql
stable
security definer
as $$
  select role from public.st_profiles where id = auth.uid();
$$;

alter table public.st_profiles enable row level security;
alter table public.st_challenges enable row level security;
alter table public.st_assignments enable row level security;
alter table public.st_sessions enable row level security;
alter table public.st_prompt_turns enable row level security;
alter table public.st_code_revisions enable row level security;
alter table public.st_test_runs enable row level security;
alter table public.st_integrity_logs enable row level security;
alter table public.st_scorecards enable row level security;
alter table public.st_idempotency_keys enable row level security;

-- Profiles policies
drop policy if exists "st_profiles_self_or_staff" on public.st_profiles;
create policy "st_profiles_self_or_staff" on public.st_profiles
  for select using (id = auth.uid() or public.st_current_role() in ('admin', 'reviewer'));

drop policy if exists "st_profiles_self_update" on public.st_profiles;
create policy "st_profiles_self_update" on public.st_profiles
  for update using (id = auth.uid() or public.st_current_role() = 'admin');

-- Challenges policies
drop policy if exists "st_challenges_read" on public.st_challenges;
create policy "st_challenges_read" on public.st_challenges
  for select using (auth.uid() is not null);

drop policy if exists "st_challenges_admin_write" on public.st_challenges;
create policy "st_challenges_admin_write" on public.st_challenges
  for all using (public.st_current_role() = 'admin');

-- Assignments policies
drop policy if exists "st_assignments_read" on public.st_assignments;
create policy "st_assignments_read" on public.st_assignments
  for select using (candidate_id = auth.uid() or public.st_current_role() in ('admin', 'reviewer'));

drop policy if exists "st_assignments_admin_write" on public.st_assignments;
create policy "st_assignments_admin_write" on public.st_assignments
  for all using (public.st_current_role() = 'admin');

-- Sessions policies
drop policy if exists "st_sessions_read" on public.st_sessions;
create policy "st_sessions_read" on public.st_sessions
  for select using (candidate_id = auth.uid() or public.st_current_role() in ('admin', 'reviewer'));

drop policy if exists "st_sessions_candidate_write" on public.st_sessions;
create policy "st_sessions_candidate_write" on public.st_sessions
  for all using (candidate_id = auth.uid() or public.st_current_role() = 'admin');

-- Prompt turns, revisions, test runs, scorecards: candidate owns theirs, staff reads all
drop policy if exists "st_prompt_turns_read" on public.st_prompt_turns;
create policy "st_prompt_turns_read" on public.st_prompt_turns
  for select using (
    exists (select 1 from public.st_sessions s where s.id = session_id and (s.candidate_id = auth.uid() or public.st_current_role() in ('admin', 'reviewer')))
  );

drop policy if exists "st_code_revisions_read" on public.st_code_revisions;
create policy "st_code_revisions_read" on public.st_code_revisions
  for select using (
    exists (select 1 from public.st_sessions s where s.id = session_id and (s.candidate_id = auth.uid() or public.st_current_role() in ('admin', 'reviewer')))
  );

drop policy if exists "st_test_runs_read" on public.st_test_runs;
create policy "st_test_runs_read" on public.st_test_runs
  for select using (
    exists (select 1 from public.st_sessions s where s.id = session_id and (s.candidate_id = auth.uid() or public.st_current_role() in ('admin', 'reviewer')))
  );

-- Integrity logs: reviewers and admins only (proctoring summary is reviewer-only)
drop policy if exists "st_integrity_logs_staff_only" on public.st_integrity_logs;
create policy "st_integrity_logs_staff_only" on public.st_integrity_logs
  for select using (public.st_current_role() in ('admin', 'reviewer'));

drop policy if exists "st_scorecards_read" on public.st_scorecards;
create policy "st_scorecards_read" on public.st_scorecards
  for select using (
    exists (select 1 from public.st_sessions s where s.id = session_id and (s.candidate_id = auth.uid() or public.st_current_role() in ('admin', 'reviewer')))
  );

-- Private Supabase Storage bucket for session recordings & snapshots
insert into storage.buckets (id, name, public)
values ('skilltest-recordings', 'skilltest-recordings', false)
on conflict (id) do nothing;
