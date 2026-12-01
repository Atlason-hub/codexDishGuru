-- Consolidate signed-in bootstrap data, paginate the home feed, and tighten
-- authenticated reads before the pilot.

drop policy if exists "companies_authenticated_read" on public.companies;
create policy "companies_authenticated_member_read" on public.companies
  for select to authenticated
  using (
    exists (
      select 1
      from public."AppUsers" viewer
      where viewer.user_id = auth.uid()
        and (viewer.group_id = companies.id or viewer.company_id = companies.id)
    )
    or (
      companies.group_type = 'domain'
      and lower(companies.domain) = lower(split_part(coalesce(auth.jwt() ->> 'email', ''), '@', 2))
    )
  );

drop policy if exists "Users can view their own dish drafts" on public.dish_association_drafts;
drop policy if exists "Users can insert their own dish drafts" on public.dish_association_drafts;
drop policy if exists "Users can update their own dish drafts" on public.dish_association_drafts;
drop policy if exists "Users can delete their own dish drafts" on public.dish_association_drafts;
create policy "dish_drafts_select_own" on public.dish_association_drafts
  for select to authenticated using (user_id = auth.uid());
create policy "dish_drafts_insert_own" on public.dish_association_drafts
  for insert to authenticated with check (user_id = auth.uid());
create policy "dish_drafts_update_own" on public.dish_association_drafts
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "dish_drafts_delete_own" on public.dish_association_drafts
  for delete to authenticated using (user_id = auth.uid());

do $$
begin
  if to_regclass('public.dish_favorites') is not null then
    alter table public.dish_favorites enable row level security;
    revoke all on public.dish_favorites from anon;
    grant select, insert, update, delete on public.dish_favorites to authenticated;
    drop policy if exists "dish_favorites_select_own" on public.dish_favorites;
    drop policy if exists "dish_favorites_insert_own" on public.dish_favorites;
    drop policy if exists "dish_favorites_update_own" on public.dish_favorites;
    drop policy if exists "dish_favorites_delete_own" on public.dish_favorites;
    create policy "dish_favorites_select_own" on public.dish_favorites
      for select to authenticated using (user_id = auth.uid());
    create policy "dish_favorites_insert_own" on public.dish_favorites
      for insert to authenticated with check (user_id = auth.uid());
    create policy "dish_favorites_update_own" on public.dish_favorites
      for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
    create policy "dish_favorites_delete_own" on public.dish_favorites
      for delete to authenticated using (user_id = auth.uid());
  end if;
end;
$$;

create or replace function public.get_my_user_context()
returns table (
  user_id uuid,
  email text,
  company_id uuid,
  group_id uuid,
  effective_company_id uuid,
  order_vendor_override text,
  company_domain text,
  logo_url text,
  order_vendor text,
  city_id integer,
  street_id integer
)
language sql
stable
security definer
set search_path = public
as $$
  with identity as (
    select
      auth.uid() as user_id,
      lower(trim(coalesce(auth.jwt() ->> 'email', ''))) as email
  ),
  profile as (
    select au.*
    from public."AppUsers" au
    join identity i on au.user_id = i.user_id
    order by au.updated_at desc
    limit 1
  ),
  resolved as (
    select
      i.user_id,
      coalesce(nullif(lower(trim(p.email)), ''), i.email) as email,
      p.company_id,
      p.group_id,
      p.order_vendor_override,
      coalesce(p.group_id, p.company_id, domain_company.id) as effective_company_id
    from identity i
    left join profile p on true
    left join lateral (
      select c.id
      from public.companies c
      where c.group_type = 'domain'
        and lower(c.domain) = lower(split_part(coalesce(nullif(p.email, ''), i.email), '@', 2))
      limit 1
    ) domain_company on p.group_id is null and p.company_id is null
    where i.user_id is not null
  )
  select
    r.user_id,
    r.email,
    r.company_id,
    r.group_id,
    r.effective_company_id,
    r.order_vendor_override,
    c.domain,
    c.logo_url,
    c.order_vendor,
    c.city_id,
    c.street_id
  from resolved r
  left join public.companies c on c.id = r.effective_company_id;
$$;
revoke all on function public.get_my_user_context() from public, anon;
grant execute on function public.get_my_user_context() to authenticated;

create or replace function public.get_my_visible_dishes_page(
  p_limit integer default 24,
  p_offset integer default 0
)
returns setof public.dish_associations
language sql
stable
security definer
set search_path = public
as $$
  with my_memberships as (
    select distinct membership_id
    from public."AppUsers" viewer
    cross join lateral (
      values (viewer.company_id), (viewer.group_id)
    ) memberships(membership_id)
    where viewer.user_id = auth.uid()
      and membership_id is not null
  ),
  member_users as (
    select distinct member.user_id
    from public."AppUsers" member
    join my_memberships mine
      on member.company_id = mine.membership_id
      or member.group_id = mine.membership_id
    where member.user_id is not null
  )
  select association.*
  from public.dish_associations association
  where association.visibility_scope = 'global'
     or association.user_id in (select user_id from member_users)
  order by association.created_at desc, association.id desc
  limit least(greatest(coalesce(p_limit, 24), 1), 50)
  offset greatest(coalesce(p_offset, 0), 0);
$$;
revoke all on function public.get_my_visible_dishes_page(integer, integer) from public, anon;
grant execute on function public.get_my_visible_dishes_page(integer, integer) to authenticated;
