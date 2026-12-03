-- 0005_team_workspace.sql — StayScape Team: team workspaces, subscriptions,
-- LINE group integration, AI team assistant memory, gamification.
--
-- Additive only: no existing table is altered or dropped, so personal
-- workspaces (work_logs, artworks, …) keep working exactly as before.
--
-- Security model
--   * Every team-scoped row carries team_id (multi-tenant).
--   * All writes go through server API routes using the service role, which
--     check membership/role/plan before touching data.
--   * RLS is enabled everywhere. Members get SELECT on their own team's
--     collaborative tables (needed for Supabase Realtime); private tables
--     (billing, AI memory, usage, audit, dedupe) have no client policies.

create extension if not exists pgcrypto;

-- ── Plans (editable from the admin page — no code change needed) ───────────
create table if not exists public.subscription_plans (
  id                 text primary key,               -- e.g. personal_free
  name               text not null,
  scope              text not null check (scope in ('personal','team')),
  price_thb          numeric(10,2) not null default 0,
  billing_interval   text not null default 'month' check (billing_interval in ('free','month','year')),
  trial_days         int  not null default 0,
  max_members        int,                            -- null = unlimited
  max_teams          int,                            -- teams a user may own on this plan
  ai_monthly_limit   int,                            -- AI calls per month (null = unlimited)
  line_monthly_limit int,                            -- bot push messages per month
  storage_mb         int,
  features           jsonb not null default '{}'::jsonb,
  description        text,
  stripe_price_id    text,
  active             boolean not null default true,
  sort_order         int not null default 0,
  updated_at         timestamptz not null default now()
);

insert into public.subscription_plans
  (id, name, scope, price_thb, billing_interval, trial_days, max_members, max_teams, ai_monthly_limit, line_monthly_limit, storage_mb, features, description, sort_order)
values
  ('personal_free', 'Personal Free', 'personal', 0,    'free',  0,  1,  1,  30,   0,    500,
   '{"team_ai":false,"line_group":false,"reports":false,"analytics":false}', 'บันทึกงานส่วนตัว + สร้างทีมเล็กได้ 1 ทีม', 10),
  ('personal_pro',  'Personal Pro',  'personal', 129,  'month', 7,  1,  3,  500,  0,    5000,
   '{"team_ai":false,"line_group":false,"reports":true,"analytics":true}',  'AI ส่วนตัวเต็มรูปแบบ รายงาน และวิเคราะห์', 20),
  ('team_monthly',  'Team Monthly',  'team',     490,  'month', 14, 15, null, 2000, 3000, 20000,
   '{"team_ai":true,"line_group":true,"reports":true,"analytics":true}',   'ทีมสูงสุด 15 คน AI ผู้ช่วยทีม + LINE Group', 30),
  ('team_yearly',   'Team Yearly',   'team',     4900, 'year',  14, 30, null, 4000, 6000, 50000,
   '{"team_ai":true,"line_group":true,"reports":true,"analytics":true}',   'ทีมสูงสุด 30 คน จ่ายรายปีคุ้มกว่า', 40)
on conflict (id) do nothing;

-- Teams without a paid plan get this implicit "free team" allowance.
-- (Stored as a plan row so the admin can tune it too.)
insert into public.subscription_plans
  (id, name, scope, price_thb, billing_interval, trial_days, max_members, max_teams, ai_monthly_limit, line_monthly_limit, storage_mb, features, description, active, sort_order)
values
  ('team_free', 'Team Free', 'team', 0, 'free', 0, 3, null, 20, 100, 500,
   '{"team_ai":true,"line_group":true,"reports":false,"analytics":false}', 'ทดลองใช้ทีมเล็ก 3 คน', true, 25)
on conflict (id) do nothing;

-- ── Teams ───────────────────────────────────────────────────────────────────
create table if not exists public.teams (
  id                   uuid primary key default gen_random_uuid(),
  name                 text not null check (char_length(name) between 1 and 80),
  avatar_url           text,
  description          text,
  owner_id             uuid not null,                -- auth.users.id
  join_code            text not null unique,         -- short code for invites
  line_link_code       text unique,                  -- one-time code typed in LINE group
  line_link_expires_at timestamptz,
  line_link_member_id  uuid,                         -- admin who generated the link code
  personality          jsonb not null default '{"mode":"friendly","tease":1,"frequency":"normal","quiet_start":"22:00","quiet_end":"07:00","respond":"addressed","custom":""}'::jsonb,
  notify_prefs         jsonb not null default '{"new_task":true,"task_done":true,"reminder":true,"overdue":true,"morning":true,"evening":true,"weekly":true,"celebrate":true}'::jsonb,
  xp                   int  not null default 0,
  level                int  not null default 1,
  streak_days          int  not null default 0,
  last_active_date     date,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  archived_at          timestamptz
);
create index if not exists teams_owner_idx on public.teams(owner_id);

create table if not exists public.team_members (
  id            uuid primary key default gen_random_uuid(),
  team_id       uuid not null references public.teams(id) on delete cascade,
  user_id       uuid,                                -- web account (nullable until linked)
  line_user_id  text,                                -- LINE identity (nullable)
  display_name  text not null default 'สมาชิก',
  nickname      text,
  position      text,
  avatar_url    text,
  role          text not null default 'member' check (role in ('owner','admin','member','viewer')),
  status        text not null default 'active' check (status in ('active','pending','removed')),
  work_status   text not null default 'available' check (work_status in ('available','busy','away','off')),
  xp            int  not null default 0,
  joined_at     timestamptz not null default now(),
  last_seen_at  timestamptz,
  constraint team_members_identity check (user_id is not null or line_user_id is not null)
);
create unique index if not exists team_members_team_user_uq on public.team_members(team_id, user_id) where user_id is not null;
create unique index if not exists team_members_team_line_uq on public.team_members(team_id, line_user_id) where line_user_id is not null;
create index if not exists team_members_user_idx on public.team_members(user_id);
create index if not exists team_members_line_idx on public.team_members(line_user_id);

create table if not exists public.team_invitations (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams(id) on delete cascade,
  token       text not null unique,
  role        text not null default 'member' check (role in ('admin','member','viewer')),
  created_by  uuid,
  expires_at  timestamptz not null,
  max_uses    int,
  uses        int not null default 0,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists team_invitations_team_idx on public.team_invitations(team_id);

-- ── Subscriptions & payments ───────────────────────────────────────────────
create table if not exists public.team_subscriptions (
  team_id                  uuid primary key references public.teams(id) on delete cascade,
  plan_id                  text not null references public.subscription_plans(id),
  status                   text not null default 'active' check (status in ('trialing','active','past_due','canceled','expired')),
  current_period_start     timestamptz,
  current_period_end       timestamptz,
  trial_end                timestamptz,
  cancel_at_period_end     boolean not null default false,
  provider                 text,                     -- 'stripe' | 'manual' | null
  provider_customer_id     text,
  provider_subscription_id text,
  reminder_sent_for        timestamptz,              -- expiry reminder idempotency
  updated_at               timestamptz not null default now()
);

create table if not exists public.personal_subscriptions (
  user_id                  uuid primary key,
  plan_id                  text not null references public.subscription_plans(id),
  status                   text not null default 'active' check (status in ('trialing','active','past_due','canceled','expired')),
  current_period_start     timestamptz,
  current_period_end       timestamptz,
  trial_end                timestamptz,
  cancel_at_period_end     boolean not null default false,
  provider                 text,
  provider_customer_id     text,
  provider_subscription_id text,
  reminder_sent_for        timestamptz,
  trial_used               boolean not null default false,
  updated_at               timestamptz not null default now()
);

create table if not exists public.billing_payments (
  id            uuid primary key default gen_random_uuid(),
  team_id       uuid references public.teams(id) on delete set null,
  user_id       uuid,
  plan_id       text references public.subscription_plans(id),
  amount_thb    numeric(10,2) not null default 0,
  currency      text not null default 'thb',
  status        text not null check (status in ('pending','paid','failed','refunded')),
  provider      text not null default 'stripe',
  provider_ref  text unique,                         -- idempotency (invoice / session id)
  period_start  timestamptz,
  period_end    timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists billing_payments_team_idx on public.billing_payments(team_id);
create index if not exists billing_payments_user_idx on public.billing_payments(user_id);

-- Track which teams have used their trial (trial is once per team).
alter table public.teams add column if not exists trial_used boolean not null default false;
alter table public.teams add column if not exists line_link_member_id uuid;

-- ── LINE group ↔ team ───────────────────────────────────────────────────────
create table if not exists public.line_group_connections (
  id            uuid primary key default gen_random_uuid(),
  team_id       uuid not null references public.teams(id) on delete cascade,
  group_id      text not null unique,                -- LINE groupId / roomId
  group_type    text not null default 'group' check (group_type in ('group','room')),
  group_name    text,
  connected_by  uuid,                                -- team_members.id
  active        boolean not null default true,
  connected_at  timestamptz not null default now(),
  last_event_at timestamptz,
  last_morning_at date,
  last_evening_at date,
  last_weekly_at  date
);
create index if not exists line_group_connections_team_idx on public.line_group_connections(team_id);

-- Webhook idempotency (LINE re-delivers on timeouts).
create table if not exists public.line_event_dedupe (
  event_id   text primary key,
  created_at timestamptz not null default now()
);

-- ── Projects & tasks ────────────────────────────────────────────────────────
create table if not exists public.team_projects (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams(id) on delete cascade,
  name        text not null,
  color       text not null default '#315CE0',
  description text,
  created_by  uuid references public.team_members(id) on delete set null,
  archived    boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists team_projects_team_idx on public.team_projects(team_id);

create table if not exists public.team_tasks (
  id            uuid primary key default gen_random_uuid(),
  team_id       uuid not null references public.teams(id) on delete cascade,
  project_id    uuid references public.team_projects(id) on delete set null,
  title         text not null check (char_length(title) between 1 and 300),
  description   text,
  status        text not null default 'todo' check (status in ('todo','in_progress','in_review','need_revision','completed')),
  priority      text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  progress      int  not null default 0 check (progress between 0 and 100),
  start_date    date,
  due_date      date,
  due_time      time,
  checklist     jsonb not null default '[]'::jsonb,  -- [{id,text,done}]
  attachments   jsonb not null default '[]'::jsonb,  -- [{name,url,type}]
  tags          text[] not null default '{}',
  position      double precision not null default 0,
  source        text not null default 'web' check (source in ('web','line','ai','personal')),
  origin_worklog_id bigint,                         -- copied/moved from personal work_logs.id
  created_by    uuid references public.team_members(id) on delete set null,
  updated_by    uuid references public.team_members(id) on delete set null,
  completed_by  uuid references public.team_members(id) on delete set null,
  completed_at  timestamptz,
  reminded_at   date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists team_tasks_team_status_idx on public.team_tasks(team_id, status);
create index if not exists team_tasks_team_due_idx on public.team_tasks(team_id, due_date);
create index if not exists team_tasks_title_trgm_idx on public.team_tasks(team_id, created_at desc);

create table if not exists public.team_task_assignees (
  task_id    uuid not null references public.team_tasks(id) on delete cascade,
  member_id  uuid not null references public.team_members(id) on delete cascade,
  team_id    uuid not null references public.teams(id) on delete cascade,
  kind       text not null default 'assignee' check (kind in ('assignee','collaborator')),
  created_at timestamptz not null default now(),
  primary key (task_id, member_id)
);
create index if not exists team_task_assignees_member_idx on public.team_task_assignees(member_id);
create index if not exists team_task_assignees_team_idx on public.team_task_assignees(team_id);

create table if not exists public.team_task_comments (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams(id) on delete cascade,
  task_id    uuid not null references public.team_tasks(id) on delete cascade,
  member_id  uuid references public.team_members(id) on delete set null,
  body       text not null check (char_length(body) between 1 and 4000),
  created_at timestamptz not null default now(),
  edited_at  timestamptz
);
create index if not exists team_task_comments_task_idx on public.team_task_comments(task_id, created_at);

-- Activity feed + per-task history (who created / started / edited / closed).
create table if not exists public.team_activities (
  id              bigint generated always as identity primary key,
  team_id         uuid not null references public.teams(id) on delete cascade,
  task_id         uuid references public.team_tasks(id) on delete cascade,
  actor_member_id uuid references public.team_members(id) on delete set null,
  action          text not null,
  detail          jsonb not null default '{}'::jsonb,
  channel         text not null default 'web' check (channel in ('web','line','ai','system')),
  created_at      timestamptz not null default now()
);
create index if not exists team_activities_team_idx on public.team_activities(team_id, created_at desc);
create index if not exists team_activities_task_idx on public.team_activities(task_id, created_at);

-- Shared notes / ideas / links / files / images.
create table if not exists public.team_notes (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams(id) on delete cascade,
  kind       text not null default 'note' check (kind in ('note','idea','link','file','image')),
  title      text,
  body       text,
  url        text,
  tags       text[] not null default '{}',
  pinned     boolean not null default false,
  created_by uuid references public.team_members(id) on delete set null,
  source     text not null default 'web' check (source in ('web','line','ai')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists team_notes_team_idx on public.team_notes(team_id, created_at desc);

-- ── AI ──────────────────────────────────────────────────────────────────────
-- Per-team facts about a member ("ชอบให้เรียกว่าพี่บอส", "ถนัดตัดต่อ").
-- Never shared across teams or with the personal workspace.
create table if not exists public.ai_member_memory (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams(id) on delete cascade,
  member_id   uuid not null references public.team_members(id) on delete cascade,
  category    text not null default 'other' check (category in ('nickname','preference','skill','work_style','other')),
  fact        text not null check (char_length(fact) between 1 and 300),
  source      text not null default 'ai' check (source in ('ai','user')),
  created_by  uuid references public.team_members(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists ai_member_memory_member_idx on public.ai_member_memory(team_id, member_id);

-- Short rolling context only (last few turns, expires) — PDPA: we do not keep
-- whole conversations.
create table if not exists public.ai_chat_context (
  context_key text primary key,                      -- 'line:<groupId>' | 'web:<memberId>'
  team_id     uuid not null references public.teams(id) on delete cascade,
  turns       jsonb not null default '[]'::jsonb,    -- [{role,text,at}] max ~8
  expires_at  timestamptz not null,
  updated_at  timestamptz not null default now()
);
create index if not exists ai_chat_context_team_idx on public.ai_chat_context(team_id);

-- ── Notifications, gamification, usage, audit ──────────────────────────────
create table if not exists public.team_notifications (
  id         uuid primary key default gen_random_uuid(),
  team_id    uuid not null references public.teams(id) on delete cascade,
  member_id  uuid references public.team_members(id) on delete cascade, -- null = whole team / group
  kind       text not null,
  title      text not null,
  body       text,
  link       text,
  dedupe_key text unique,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists team_notifications_member_idx on public.team_notifications(team_id, member_id, created_at desc);

create table if not exists public.team_achievements (
  id          uuid primary key default gen_random_uuid(),
  team_id     uuid not null references public.teams(id) on delete cascade,
  code        text not null,
  title       text not null,
  detail      text,
  unlocked_at timestamptz not null default now(),
  unique (team_id, code)
);

create table if not exists public.usage_counters (
  scope_key  text not null,                          -- 'team:<id>' | 'user:<id>' | 'rate:<key>'
  period     text not null,                          -- '2026-12' | minute bucket
  metric     text not null,                          -- 'ai' | 'line_push' | 'msg'
  count      int  not null default 0,
  updated_at timestamptz not null default now(),
  primary key (scope_key, period, metric)
);

create table if not exists public.team_audit_logs (
  id              bigint generated always as identity primary key,
  team_id         uuid references public.teams(id) on delete cascade,
  actor_user_id   uuid,
  actor_member_id uuid,
  action          text not null,
  target          text,
  detail          jsonb not null default '{}'::jsonb,
  created_at      timestamptz not null default now()
);
create index if not exists team_audit_logs_team_idx on public.team_audit_logs(team_id, created_at desc);

-- Mascot images per emotional state (Flex + web). available=false → the
-- server falls back to the closest existing pose.
create table if not exists public.mascot_assets (
  state      text primary key,
  label      text not null,
  image_url  text,
  available  boolean not null default false,
  fallback   text
);
insert into public.mascot_assets (state, label, image_url, available, fallback) values
  ('welcome',   'ทักทาย',      '/stayscape/flex/mascot-wave.png',      true,  null),
  ('working',   'กำลังทำงาน',  '/stayscape/flex/mascot-phone.png',     true,  null),
  ('thinking',  'ครุ่นคิด',     '/stayscape/flex/mascot-plan.png',      true,  null),
  ('reminder',  'เตือนความจำ', '/stayscape/flex/mascot-plan.png',      true,  null),
  ('celebrate', 'ฉลอง',        '/stayscape/flex/mascot-celebrate.png', true,  null),
  ('panic',     'ตกใจ/ด่วน',    null, false, 'reminder'),
  ('sleepy',    'ง่วง/เงียบ',   null, false, 'welcome'),
  ('party',     'ปาร์ตี้',       null, false, 'celebrate'),
  ('birthday',  'วันเกิด',      null, false, 'celebrate')
on conflict (state) do nothing;

-- ── Functions ───────────────────────────────────────────────────────────────
-- Membership check used by RLS (security definer avoids policy recursion).
create or replace function public.is_team_member(p_team uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.team_members m
    where m.team_id = p_team and m.user_id = auth.uid() and m.status = 'active'
  );
$$;

-- Atomic usage increment with an optional cap. Returns the new count, or -1
-- when the increment would exceed p_limit (nothing is written in that case).
create or replace function public.bump_usage(p_scope text, p_period text, p_metric text, p_amount int, p_limit int)
returns int
language plpgsql security definer set search_path = public
as $$
declare v int;
begin
  insert into public.usage_counters(scope_key, period, metric, count)
  values (p_scope, p_period, p_metric, 0)
  on conflict (scope_key, period, metric) do nothing;

  update public.usage_counters
     set count = count + p_amount, updated_at = now()
   where scope_key = p_scope and period = p_period and metric = p_metric
     and (p_limit is null or count + p_amount <= p_limit)
  returning count into v;

  return coalesce(v, -1);
end;
$$;

-- Atomic team XP / level / streak update. Level n needs 100·n·(n-1)/2 XP.
create or replace function public.team_add_xp(p_team uuid, p_member uuid, p_amount int, p_today date)
returns table (xp int, level int, leveled_up boolean, streak_days int)
language plpgsql security definer set search_path = public
as $$
declare old_level int; new_xp int; new_level int; new_streak int; last date;
begin
  select t.level, t.last_active_date, t.streak_days into old_level, last, new_streak
    from public.teams t where t.id = p_team for update;
  if not found then return; end if;

  if last is null or last < p_today - 1 then new_streak := 1;
  elsif last = p_today - 1 then new_streak := new_streak + 1;
  end if;  -- same day: unchanged

  update public.teams t
     set xp = t.xp + greatest(p_amount, 0),
         last_active_date = greatest(coalesce(t.last_active_date, p_today), p_today),
         streak_days = new_streak,
         updated_at = now()
   where t.id = p_team
  returning t.xp into new_xp;

  new_level := floor((1 + sqrt(1 + 8 * new_xp / 100.0)) / 2)::int;
  update public.teams t set level = new_level where t.id = p_team;

  if p_member is not null then
    update public.team_members m set xp = m.xp + greatest(p_amount, 0) where m.id = p_member and m.team_id = p_team;
  end if;

  return query select new_xp, new_level, new_level > old_level, new_streak;
end;
$$;

revoke all on function public.bump_usage(text, text, text, int, int) from public, anon, authenticated;
revoke all on function public.team_add_xp(uuid, uuid, int, date) from public, anon, authenticated;

-- ── RLS ─────────────────────────────────────────────────────────────────────
alter table public.subscription_plans     enable row level security;
alter table public.teams                  enable row level security;
alter table public.team_members           enable row level security;
alter table public.team_invitations       enable row level security;
alter table public.team_subscriptions     enable row level security;
alter table public.personal_subscriptions enable row level security;
alter table public.billing_payments       enable row level security;
alter table public.line_group_connections enable row level security;
alter table public.line_event_dedupe      enable row level security;
alter table public.team_projects          enable row level security;
alter table public.team_tasks             enable row level security;
alter table public.team_task_assignees    enable row level security;
alter table public.team_task_comments     enable row level security;
alter table public.team_activities        enable row level security;
alter table public.team_notes             enable row level security;
alter table public.ai_member_memory       enable row level security;
alter table public.ai_chat_context        enable row level security;
alter table public.team_notifications     enable row level security;
alter table public.team_achievements      enable row level security;
alter table public.usage_counters         enable row level security;
alter table public.team_audit_logs        enable row level security;
alter table public.mascot_assets          enable row level security;

drop policy if exists plans_read on public.subscription_plans;
create policy plans_read on public.subscription_plans for select using (active);

drop policy if exists mascot_read on public.mascot_assets;
create policy mascot_read on public.mascot_assets for select using (true);

drop policy if exists teams_member_read on public.teams;
create policy teams_member_read on public.teams for select to authenticated using (public.is_team_member(id));

do $$
declare t text;
begin
  foreach t in array array['team_members','team_projects','team_tasks','team_task_assignees',
                           'team_task_comments','team_activities','team_notes','team_achievements']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_member_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_team_member(team_id))',
                   t || '_member_read', t);
  end loop;
end $$;

drop policy if exists team_notifications_own_read on public.team_notifications;
create policy team_notifications_own_read on public.team_notifications for select to authenticated
  using (public.is_team_member(team_id) and (member_id is null or member_id in
         (select m.id from public.team_members m where m.user_id = auth.uid())));

drop policy if exists personal_sub_own_read on public.personal_subscriptions;
create policy personal_sub_own_read on public.personal_subscriptions for select to authenticated using (user_id = auth.uid());

drop policy if exists team_sub_member_read on public.team_subscriptions;
create policy team_sub_member_read on public.team_subscriptions for select to authenticated using (public.is_team_member(team_id));

-- ── Realtime ────────────────────────────────────────────────────────────────
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['team_tasks','team_task_assignees','team_task_comments','team_activities','team_members','team_notes']
    loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
