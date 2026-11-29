-- Vocl Hackathon Edition: Per-Account 15-Minute Daily Quota + Unlimited Override
-- Applies per-user 900s/day free cap (resetting daily at midnight IST) with DB unlimited override.

create table if not exists public.user_quotas (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  is_unlimited boolean not null default false,
  daily_limit_seconds integer not null default 900 check (daily_limit_seconds > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_quotas_email_lower
  on public.user_quotas (lower(email));

create table if not exists public.daily_usage (
  subject_key text not null,
  user_id uuid references auth.users (id) on delete cascade,
  usage_date date not null default (timezone('Asia/Kolkata', now())::date),
  used_seconds integer not null default 0 check (used_seconds >= 0),
  updated_at timestamptz not null default now(),
  primary key (subject_key, usage_date)
);

create index if not exists idx_daily_usage_user_date
  on public.daily_usage (user_id, usage_date desc)
  where user_id is not null;

alter table public.sessions
  add column if not exists user_id uuid;

create index if not exists idx_sessions_user_created
  on public.sessions (user_id, created_at desc)
  where user_id is not null;

-- Row Level Security: default-deny for anon/authenticated; Worker uses service_role
alter table public.user_quotas enable row level security;
alter table public.daily_usage enable row level security;

revoke all on public.user_quotas from anon, authenticated;
revoke all on public.daily_usage from anon, authenticated;

-- Atomic daily usage increment RPC (IST daily bucket)
create or replace function public.increment_daily_usage(
  p_subject_key text,
  p_user_id uuid default null,
  p_delta_seconds integer default 0
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (timezone('Asia/Kolkata', now())::date);
  v_delta integer := greatest(0, coalesce(p_delta_seconds, 0));
  v_total integer;
begin
  insert into public.daily_usage (subject_key, user_id, usage_date, used_seconds, updated_at)
  values (p_subject_key, p_user_id, v_today, v_delta, now())
  on conflict (subject_key, usage_date) do update
    set
      used_seconds = public.daily_usage.used_seconds + v_delta,
      user_id = coalesce(public.daily_usage.user_id, excluded.user_id),
      updated_at = now()
  returning public.daily_usage.used_seconds
  into v_total;

  return v_total;
end;
$$;

revoke all on function public.increment_daily_usage(text, uuid, integer) from public, anon, authenticated;
grant execute on function public.increment_daily_usage(text, uuid, integer) to service_role;

-- Seed unlimited accounts (judges + owner) from auth.users
insert into public.user_quotas (user_id, email, is_unlimited, daily_limit_seconds)
select id, email, true, 900
from auth.users
where lower(email) in ('judges@vocl.live', 'yog.dev.me@gmail.com')
on conflict (user_id) do update
set
  is_unlimited = true,
  email = excluded.email,
  updated_at = now();
