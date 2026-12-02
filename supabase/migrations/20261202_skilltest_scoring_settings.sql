-- Persistent runtime/admin scoring criteria & thresholds for SkillTest_AI.
-- Safe to run multiple times.

create table if not exists public.st_settings (
  key varchar(120) primary key,
  value jsonb not null default '{}'::jsonb,
  updated_by uuid references public.st_profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.st_settings enable row level security;

drop policy if exists "st_settings_admin_all" on public.st_settings;
create policy "st_settings_admin_all" on public.st_settings
  for all using (public.st_current_role() = 'admin');

drop policy if exists "st_settings_staff_read" on public.st_settings;
create policy "st_settings_staff_read" on public.st_settings
  for select using (public.st_current_role() in ('admin', 'reviewer'));

insert into public.st_settings (key, value)
values (
  'scoring_config',
  '{"prompt_quality": 40, "prompt_improvement": 10, "test_cases": 30, "debug": 20, "pass_threshold": 70, "min_test_pass_ratio": 0.6}'::jsonb
)
on conflict (key) do nothing;
