-- Undo 202612110080_storefront_messages.sql. Deletes every admin–seller message and the returns answers.
-- Removed reviews stay removed (their text was wiped); they are marked hidden so the old status check holds.
begin;
drop trigger if exists shop_reviews_keep_removed on public.shop_reviews;
drop function if exists public.shop_reviews_keep_removed();
drop function if exists public.admin_remove_review(bigint, text);
update public.shop_reviews set status = 'hidden' where status = 'removed';
alter table public.shop_reviews drop constraint shop_reviews_status_check;
alter table public.shop_reviews add constraint shop_reviews_status_check check (status in ('visible', 'hidden'));
drop function if exists public.mark_shop_messages_read(text);
drop function if exists public.send_shop_message(text, text);
drop table if exists public.finds_messages;
delete from public.finds_notifications where kind in ('message', 'review_removed');
update public.products set style = '90s Vintage' where style = 'Retro';
drop function if exists public.seller_set_returns(text, boolean);
create or replace function public.seller_save_shop(p_shop text, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare sh public.shops%rowtype; d jsonb = coalesce(p->'delivery_times', '[]'::jsonb); x jsonb;
begin
  select * into sh from public.shops where id = p_shop for update;
  if not found or not (sh.owner_id = auth.uid() or public.is_finds_admin()) then raise exception 'Shop not found'; end if;
  if length(trim(coalesce(p->>'name', ''))) not between 1 and 120 then raise exception 'Shop name is required (up to 120 characters)'; end if;
  if length(coalesce(p->>'description', '')) > 1000 then raise exception 'Description is too long (1000 characters max)'; end if;
  if coalesce(p->>'instagram', '') !~ '^@?[A-Za-z0-9._]{0,30}$' then raise exception 'Instagram handle can only use letters, numbers, dots and underscores'; end if;
  if length(coalesce(p->>'payment_note', '')) > 300 then raise exception 'Payment note is too long (300 characters max)'; end if;
  if coalesce(p->>'other_cities_days', '') !~ '^[0-9]+(\s*-\s*[0-9]+)?$' then raise exception 'Other cities: enter days as a number or a range such as 3-5'; end if;
  if jsonb_typeof(d) <> 'array' or jsonb_array_length(d) > 30 then raise exception 'Invalid delivery times'; end if;
  for x in select * from jsonb_array_elements(d) loop
    if length(trim(coalesce(x->>'city', ''))) not between 2 and 50 or coalesce(x->>'days', '') !~ '^[0-9]+(\s*-\s*[0-9]+)?$' then
      raise exception 'Each delivery row needs a city and days such as 1-2';
    end if;
  end loop;
  update public.shops set
    name = trim(p->>'name'), description = coalesce(p->>'description', ''),
    instagram = regexp_replace(coalesce(p->>'instagram', ''), '^@', ''),
    payment_note = trim(coalesce(p->>'payment_note', '')),
    delivery_times = d, other_cities_days = trim(p->>'other_cities_days'),
    delivery_is_sample = case when d = sh.delivery_times and trim(p->>'other_cities_days') = sh.other_cities_days then sh.delivery_is_sample else false end
  where id = sh.id;
  perform public.finds_log('shop', sh.id, sh.id, 'Shop details saved');
end $$;
drop policy shop_follows_add on public.shop_follows;
drop view public.buyer_shops;
create view public.buyer_shops with (security_barrier = true) as
  select id, name, sort_order, description, logo, cover, instagram, delivery_times, other_cities_days, payment_note
  from public.shops where status = 'live';
grant select on public.buyer_shops to anon, authenticated;
create policy shop_follows_add on public.shop_follows for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (select 1 from public.buyer_shops b where b.id = shop_id));
alter table public.shops drop column accepts_returns;
commit;
