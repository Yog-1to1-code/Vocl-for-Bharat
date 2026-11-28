-- Vocl Hackathon Edition (Build for Bharat)
-- Supabase PostgreSQL Schema + Storage Bucket Setup
--
-- Apply this migration in the Supabase SQL Editor (or via `supabase db push`).
-- All tables enable Row Level Security (RLS) with default-deny for anon/authenticated;
-- the Cloudflare Worker accesses Postgres exclusively with the service_role key.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. sessions: Interview drill sessions, transcripts, scorecards & telemetry
-- ---------------------------------------------------------------------------
create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  problem_id text not null,
  platform text not null check (platform in ('web', 'android')),
  client_ip_hash text not null,
  judge_tag text,
  status text not null default 'active' check (status in ('active', 'completed', 'abandoned')),
  duration_sec integer check (duration_sec is null or duration_sec >= 0),
  transcript jsonb not null default '[]'::jsonb,
  scorecard jsonb,
  audio_storage_path text,
  telemetry jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  ended_at timestamptz
);

create index if not exists idx_sessions_created_at
  on public.sessions (created_at desc);

create index if not exists idx_sessions_problem_id
  on public.sessions (problem_id);

create index if not exists idx_sessions_ip_created
  on public.sessions (client_ip_hash, created_at desc);

create index if not exists idx_sessions_active
  on public.sessions (created_at desc)
  where status = 'active';

-- ---------------------------------------------------------------------------
-- 2. tool_events: Mid-session Deep Brain evaluate_approach calls & verdicts
-- ---------------------------------------------------------------------------
create table if not exists public.tool_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  tool_name text not null,
  payload jsonb not null default '{}'::jsonb,
  verdict jsonb not null default '{}'::jsonb,
  latency_ms integer not null default 0 check (latency_ms >= 0),
  created_at timestamptz not null default now()
);

create index if not exists idx_tool_events_session_id
  on public.tool_events (session_id, created_at asc);

-- ---------------------------------------------------------------------------
-- 3. rate_limits: Sliding/fixed-window per-IP session quota
-- ---------------------------------------------------------------------------
create table if not exists public.rate_limits (
  ip_hash text primary key,
  window_start timestamptz not null default now(),
  session_count integer not null default 1 check (session_count >= 0)
);

-- ---------------------------------------------------------------------------
-- 4. Row Level Security (Default-deny for public/anon; Worker uses service_role)
-- ---------------------------------------------------------------------------
alter table public.sessions enable row level security;
alter table public.tool_events enable row level security;
alter table public.rate_limits enable row level security;

-- Explicitly revoke direct anon/authenticated table privileges as defense-in-depth
revoke all on public.sessions from anon, authenticated;
revoke all on public.tool_events from anon, authenticated;
revoke all on public.rate_limits from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. Atomic Rate-Limit Check Helper (called by Worker via PostgREST RPC)
--    Returns { allowed: boolean, current_count: int, reset_at: timestamptz }
-- ---------------------------------------------------------------------------
create or replace function public.check_and_increment_rate_limit(
  p_ip_hash text,
  p_max_sessions integer default 5,
  p_window_seconds integer default 3600
)
returns table (
  allowed boolean,
  current_count integer,
  reset_at timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_window_start timestamptz;
  v_count integer;
begin
  insert into public.rate_limits (ip_hash, window_start, session_count)
  values (p_ip_hash, v_now, 1)
  on conflict (ip_hash) do update
    set
      window_start = case
        when public.rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now
          then v_now
        else public.rate_limits.window_start
      end,
      session_count = case
        when public.rate_limits.window_start + make_interval(secs => p_window_seconds) <= v_now
          then 1
        else public.rate_limits.session_count + 1
      end
  returning public.rate_limits.window_start, public.rate_limits.session_count
  into v_window_start, v_count;

  return query
  select
    (v_count <= p_max_sessions) as allowed,
    v_count as current_count,
    (v_window_start + make_interval(secs => p_window_seconds)) as reset_at;
end;
$$;

revoke all on function public.check_and_increment_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_and_increment_rate_limit(text, integer, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 6. Private Supabase Storage Bucket: `recordings`
--    Clients upload Opus (.webm / .ogg) recordings directly using short-lived
--    signed upload URLs generated by the Cloudflare Worker (zero Worker proxy).
--
--    Run this SQL in Supabase SQL Editor, or create a PRIVATE bucket named
--    `recordings` in Dashboard -> Storage -> New Bucket (Public: OFF).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'recordings',
  'recordings',
  false,
  26214400, -- 25 MB max per session recording
  array['audio/webm', 'audio/ogg', 'audio/opus', 'application/octet-stream']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
