-- Tighten default daily free quota to 10 minutes (600 seconds)
-- and restrict unlimited access strictly to judges@vocl.live and yog@vocl.live.

alter table public.user_quotas
  alter column daily_limit_seconds set default 600;

update public.user_quotas
set
  is_unlimited = false,
  daily_limit_seconds = 600,
  updated_at = now()
where lower(coalesce(email, '')) not in ('judges@vocl.live', 'yog@vocl.live');
