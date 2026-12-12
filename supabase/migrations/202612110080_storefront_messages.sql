-- Storefront returns policy, the new style list, admin–seller messages and permanent review removal.
--
-- * shops.accepts_returns: the seller's answer to "Do you accept returns?" (null until they answer).
--   Shown on the public storefront next to delivery times. Saved through seller_save_shop or seller_set_returns.
-- * Styles: "90s Vintage" is now "Retro". No other style in use changes.
-- * finds_messages: one conversation per shop between its seller and the Finds admins.
--   Read only through RLS (the shop's owner, or an admin); written only through send_shop_message.
-- * admin_remove_review: removes a review for good (text and reply wiped, never shown again, can't be re-posted).
--   Hiding (moderate_review) stays the reversible option.
-- Nothing is dropped and no existing row is deleted.
-- Rollback: supabase/rollback/202612110080_storefront_messages_down.sql

begin;

-- ---------------------------------------------------------------------------
-- Returns policy
-- ---------------------------------------------------------------------------
alter table public.shops add column accepts_returns boolean;

create or replace view public.buyer_shops with (security_barrier = true) as
  select id, name, sort_order, description, logo, cover, instagram, delivery_times, other_cities_days, payment_note, accepts_returns
  from public.shops where status = 'live';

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
  if p ? 'accepts_returns' and jsonb_typeof(p->'accepts_returns') not in ('boolean', 'null') then raise exception 'Invalid returns setting'; end if;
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
    delivery_is_sample = case when d = sh.delivery_times and trim(p->>'other_cities_days') = sh.other_cities_days then sh.delivery_is_sample else false end,
    accepts_returns = case when p ? 'accepts_returns' then (p->>'accepts_returns')::boolean else sh.accepts_returns end
  where id = sh.id;
  perform public.finds_log('shop', sh.id, sh.id, 'Shop details saved');
end $$;
revoke all on function public.seller_save_shop(text,jsonb) from public, anon, authenticated;
grant execute on function public.seller_save_shop(text,jsonb) to authenticated;

-- The one-question answer sellers give when they first open their dashboard.
create function public.seller_set_returns(p_shop text, p_accepts boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_accepts is null then raise exception 'FINDS:Choose whether you accept returns.'; end if;
  update public.shops set accepts_returns = p_accepts
    where id = p_shop and (owner_id = auth.uid() or public.is_finds_admin());
  if not found then raise exception 'Shop not found'; end if;
  perform public.finds_log('shop', p_shop, p_shop, case when p_accepts then 'Returns: accepted' else 'Returns: not accepted' end);
end $$;
revoke all on function public.seller_set_returns(text, boolean) from public, anon, authenticated;
grant execute on function public.seller_set_returns(text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Styles: Streetwear, Y2K, Retro, Modest, Old Money, Coquette, Grunge, Minimal, Sporty.
-- Only "90s Vintage" is renamed; the others in use keep their names.
-- ---------------------------------------------------------------------------
update public.products set style = 'Retro' where style = '90s Vintage';
update public.products set pending_changes = jsonb_set(pending_changes, '{style}', '"Retro"')
  where pending_changes->>'style' = '90s Vintage';

-- ---------------------------------------------------------------------------
-- Messages between a shop's seller and the Finds admins
-- ---------------------------------------------------------------------------
create table public.finds_messages (
  id bigint generated always as identity primary key,
  shop_id text not null references public.shops(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null,
  sender_name text not null default '' check (length(sender_name) <= 120),
  from_admin boolean not null,
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index finds_messages_shop on public.finds_messages(shop_id, id desc);
create index finds_messages_unread on public.finds_messages(shop_id) where read_at is null;
alter table public.finds_messages enable row level security;
create policy finds_messages_read on public.finds_messages for select to authenticated using (
  public.owns_finds_shop(shop_id) or public.is_finds_admin());
revoke all on public.finds_messages from anon, authenticated;
grant select on public.finds_messages to authenticated;

-- Sends a message in a shop's conversation. Admins write as Finds, the shop's owner as the seller.
create function public.send_shop_message(p_shop text, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); admin boolean := public.is_finds_admin(); sh public.shops%rowtype;
  clean text := trim(coalesce(p_body, '')); who text; new_id bigint;
begin
  if me is null then raise exception 'FINDS:Sign in to send a message.'; end if;
  select * into sh from public.shops where id = p_shop;
  if not found or not (admin or sh.owner_id = me) then raise exception 'FINDS:Shop not found.'; end if;
  if length(clean) = 0 then raise exception 'FINDS:Write a message first.'; end if;
  if length(clean) > 2000 then raise exception 'FINDS:Messages can be up to 2,000 characters.'; end if;
  if not public.order_limit('message', me::text, 40) then raise exception 'FINDS:Too many messages. Try again in a few minutes.'; end if;
  select coalesce(nullif(trim(p.full_name), ''), split_part(u.email, '@', 1)) into who
    from public.profiles p join auth.users u on u.id = p.id where p.id = me;
  who := left(case when admin and sh.owner_id is distinct from me then 'Finds · ' || coalesce(who, 'Admin') else sh.name end, 120);
  insert into public.finds_messages(shop_id, sender_id, sender_name, from_admin, body)
    values (sh.id, me, who, admin and sh.owner_id is distinct from me, clean) returning id into new_id;
  if admin and sh.owner_id is distinct from me then
    perform public.finds_notify(sh.owner_id, 'message', 'New message from Finds', left(clean, 140), '#/dashboard/messages');
  else
    perform public.finds_notify_admins('message', 'Message from ' || sh.name, left(clean, 140), '#/dashboard/messages/' || sh.id);
  end if;
  return new_id;
end $$;
revoke all on function public.send_shop_message(text, text) from public, anon, authenticated;
grant execute on function public.send_shop_message(text, text) to authenticated;

-- Marks the other side's messages in a conversation as read.
create function public.mark_shop_messages_read(p_shop text) returns integer
language plpgsql security definer set search_path = '' as $$
declare admin boolean := public.is_finds_admin(); n int;
begin
  if not (admin or public.owns_finds_shop(p_shop)) then raise exception 'FINDS:Shop not found.'; end if;
  update public.finds_messages set read_at = now()
    where shop_id = p_shop and read_at is null and from_admin = not admin;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.mark_shop_messages_read(text) from public, anon, authenticated;
grant execute on function public.mark_shop_messages_read(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Reviews: permanent removal for spam and abuse
-- ---------------------------------------------------------------------------
alter table public.shop_reviews drop constraint shop_reviews_status_check;
alter table public.shop_reviews add constraint shop_reviews_status_check check (status in ('visible', 'hidden', 'removed'));

create function public.admin_remove_review(p_review bigint, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.shop_reviews%rowtype; why text := left(trim(coalesce(p_reason, '')), 300);
begin
  if not public.is_finds_admin() then raise exception 'FINDS:Only Finds admins can remove reviews.'; end if;
  if length(why) < 5 then raise exception 'FINDS:Give a short reason.'; end if;
  select * into r from public.shop_reviews where id = p_review for update;
  if not found then raise exception 'FINDS:Review not found.'; end if;
  if r.status = 'removed' then raise exception 'FINDS:This review was already removed.'; end if;
  update public.shop_reviews set status = 'removed', body = '', reply = null, replied_at = null, hidden_reason = why
    where id = r.id;
  insert into public.finds_activity(actor_id, kind, shop_id, entity_id, message)
    values (auth.uid(), 'shop', r.shop_id, 'review:' || r.id, left(format('Removed review %s: %s', r.id, why), 500));
  perform public.finds_notify(r.buyer_id, 'review_removed', 'Your review was removed', 'Reason: ' || why, '#/account/reviews');
end $$;
revoke all on function public.admin_remove_review(bigint, text) from public, anon, authenticated;
grant execute on function public.admin_remove_review(bigint, text) to authenticated;

-- A removed review is final: no restore, reply or edit by any route.
create function public.shop_reviews_keep_removed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'removed' then raise exception 'FINDS:This review was removed by Finds and can’t be changed.'; end if;
  return new;
end $$;
revoke all on function public.shop_reviews_keep_removed() from public, anon, authenticated;
create trigger shop_reviews_keep_removed before update on public.shop_reviews
  for each row execute function public.shop_reviews_keep_removed();

commit;
