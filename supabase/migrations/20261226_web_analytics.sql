-- Vocl-for-Bharat: lightweight web analytics (paste into Supabase SQL Editor).
-- All reads/writes go through the Cloudflare Worker (Service Role Key);
-- RLS is enabled with NO public policies (default-deny for anon/authenticated).

create table if not exists public.web_analytics_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid null,
  user_email text null,
  device_id text not null,
  tab_session_id text not null,
  event_name text not null,
  page_path text null,
  metadata jsonb not null default '{}'::jsonb,
  device_info jsonb not null default '{}'::jsonb,
  geo_info jsonb not null default '{}'::jsonb
);

create index if not exists idx_web_analytics_created_at
  on public.web_analytics_events (created_at desc);

create index if not exists idx_web_analytics_user_email_created
  on public.web_analytics_events (user_email, created_at desc);

create index if not exists idx_web_analytics_device_created
  on public.web_analytics_events (device_id, created_at desc);

create index if not exists idx_web_analytics_event_created
  on public.web_analytics_events (event_name, created_at desc);

alter table public.web_analytics_events enable row level security;

revoke all on public.web_analytics_events from anon, authenticated;
