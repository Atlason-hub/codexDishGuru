create or replace function public.is_valid_group_code(p_code text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    length(trim(coalesce(p_code, ''))) between 3 and 64
    and exists (
      select 1
      from public.companies c
      where c.group_type = 'code'
        and c.join_code is not null
        and upper(c.join_code) = upper(trim(p_code))
    );
$$;

revoke all on function public.is_valid_group_code(text) from public;
grant execute on function public.is_valid_group_code(text) to anon, authenticated;
