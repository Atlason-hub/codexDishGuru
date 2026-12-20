create table if not exists public.admin_member_notification_state (
  admin_id uuid primary key references auth.users(id) on delete cascade,
  companies jsonb not null default '[]'::jsonb,
  groups jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.admin_member_notification_state enable row level security;
revoke all on public.admin_member_notification_state from public, anon, authenticated;

-- Preserve recent signups as unread on first launch; older memberships are the baseline.
insert into public.admin_member_notification_state (admin_id, companies, groups)
select a.id,
  coalesce((select jsonb_agg(distinct u.company_id::text || ':' || u.user_id::text)
    from public."AppUsers" u
    where u.user_id is not null and u.group_id is null
      and u.created_at < now() - interval '24 hours'), '[]'::jsonb),
  coalesce((select jsonb_agg(distinct u.group_id::text || ':' || u.user_id::text)
    from public."AppUsers" u
    where u.user_id is not null and u.group_id is not null
      and u.created_at < now() - interval '24 hours'), '[]'::jsonb)
from public.admin_users a
where a.status = 'active'
on conflict (admin_id) do nothing;
