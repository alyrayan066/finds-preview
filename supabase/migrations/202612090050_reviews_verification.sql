-- Shop reviews, the "Verified by Finds" mark and shop stats.
--
-- * shop_reviews: one review per completed order, written only by the signed-in buyer on that order
--   (guest orders can't review: a phone number and order number are not proof of who someone is).
--   Editable for 30 days. A shop's own seller can never review it. Sellers reply once.
--   Admins hide or restore a review with a reason, which is logged.
-- * shop_verifications: set only by admins, with a public note saying what Finds checked.
-- * buyer_reviews and buyer_shop_stats: what the public site reads. Stats come only from records:
--   completed orders, rating and review count, and the typical dispatch time once a shop has 5 shipped orders.
-- Rollback: supabase/rollback/202612090050_reviews_verification_down.sql

begin;

create table public.shop_reviews (
  id bigint generated always as identity primary key,
  order_id bigint not null unique references public.orders(id) on delete cascade,
  shop_id text not null references public.shops(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default 'Finds buyer' check (length(display_name) <= 40),
  rating smallint not null check (rating between 1 and 5),
  body text not null default '' check (length(body) <= 1000),
  status text not null default 'visible' check (status in ('visible', 'hidden')),
  hidden_reason text check (length(hidden_reason) <= 300),
  reply text check (length(reply) <= 600),
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index shop_reviews_shop on public.shop_reviews(shop_id, created_at desc);
create index shop_reviews_buyer on public.shop_reviews(buyer_id);
alter table public.shop_reviews enable row level security;
create policy shop_reviews_read on public.shop_reviews for select to authenticated using (
  buyer_id = (select auth.uid()) or public.owns_finds_shop(shop_id) or public.is_finds_admin());
revoke all on public.shop_reviews from anon, authenticated;
grant select on public.shop_reviews to authenticated;

create table public.shop_verifications (
  shop_id text primary key references public.shops(id) on delete cascade,
  note text not null check (length(trim(note)) between 10 and 200),
  verified_at timestamptz not null default now(),
  verified_by uuid references auth.users(id) on delete set null
);
alter table public.shop_verifications enable row level security;
create policy shop_verifications_read on public.shop_verifications for select to authenticated using (
  public.owns_finds_shop(shop_id) or public.is_finds_admin());
revoke all on public.shop_verifications from anon, authenticated;
grant select on public.shop_verifications to authenticated;

-- What the public site shows. Visible reviews only, first names only, no ids of people.
create view public.buyer_reviews with (security_barrier = true) as
  select r.id, r.shop_id, r.display_name, r.rating, r.body, r.reply, r.replied_at, r.created_at,
    r.updated_at > r.created_at + interval '1 minute' as edited, o.product_name
  from public.shop_reviews r
  join public.shops s on s.id = r.shop_id and s.status = 'live'
  join public.orders o on o.id = r.order_id
  where r.status = 'visible';
create view public.buyer_shop_stats with (security_barrier = true) as
  select s.id as shop_id,
    (select count(*)::int from public.orders o where o.shop_id = s.id and o.status = 'completed') as completed_orders,
    (select count(*)::int from public.shop_reviews r where r.shop_id = s.id and r.status = 'visible') as review_count,
    (select round(avg(r.rating), 1) from public.shop_reviews r where r.shop_id = s.id and r.status = 'visible') as rating,
    (select case when count(*) >= 5 then round(percentile_cont(0.5) within group (order by extract(epoch from o.shipped_at - o.created_at) / 3600)::numeric, 0)::int end
       from public.orders o where o.shop_id = s.id and o.shipped_at is not null and o.shipped_at >= o.created_at) as dispatch_hours,
    v.verified_at, v.note as verified_note
  from public.shops s left join public.shop_verifications v on v.shop_id = s.id
  where s.status = 'live';
grant select on public.buyer_reviews, public.buyer_shop_stats to anon, authenticated;

-- Orders a signed-in buyer can review, with their review if they wrote one.
create function public.my_reviewable_orders() returns table (
  order_number text, shop_id text, shop_name text, product_name text, completed_at timestamptz,
  review_id bigint, rating smallint, body text, status text, editable boolean, reply text)
language sql stable security definer set search_path = '' as $$
  select o.order_number, o.shop_id, s.name, o.product_name, o.completed_at,
    r.id, r.rating, r.body, r.status, r.id is null or (r.status = 'visible' and r.created_at > now() - interval '30 days'), r.reply
  from public.orders o join public.shops s on s.id = o.shop_id
  left join public.shop_reviews r on r.order_id = o.id
  where auth.uid() is not null and o.buyer_id = auth.uid() and o.status = 'completed' and s.owner_id is distinct from auth.uid()
  order by o.completed_at desc nulls last
$$;
revoke all on function public.my_reviewable_orders() from public, anon, authenticated;
grant execute on function public.my_reviewable_orders() to authenticated;

-- Write or edit your review of a completed order.
create function public.submit_review(p_order text, p_rating integer, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype; r public.shop_reviews%rowtype; me uuid := auth.uid(); who text; clean text := left(trim(coalesce(p_body, '')), 1000);
begin
  if me is null then raise exception 'FINDS:Sign in to review an order.'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'FINDS:Choose a rating from 1 to 5 stars.'; end if;
  if not public.order_limit('review', me::text, 20) then raise exception 'FINDS:Too many changes. Try again in a few minutes.'; end if;
  select * into o from public.orders where order_number = upper(trim(p_order)) and buyer_id = me for update;
  if not found then raise exception 'FINDS:You can only review orders placed from your account.'; end if;
  if o.status <> 'completed' then raise exception 'FINDS:You can review an order once it is completed.'; end if;
  if exists (select 1 from public.shops where id = o.shop_id and owner_id = me) then raise exception 'FINDS:You can’t review your own shop.'; end if;
  select * into r from public.shop_reviews where order_id = o.id for update;
  if found then
    if r.status <> 'visible' then raise exception 'FINDS:This review was hidden by Finds and can’t be edited.'; end if;
    if r.created_at < now() - interval '30 days' then raise exception 'FINDS:Reviews can be edited for 30 days after you write them.'; end if;
    update public.shop_reviews set rating = p_rating, body = clean, updated_at = now() where id = r.id;
    return jsonb_build_object('id', r.id, 'edited', true);
  end if;
  select coalesce(nullif(split_part(trim(full_name), ' ', 1), ''), 'Finds buyer') into who from public.profiles where id = me;
  insert into public.shop_reviews(order_id, shop_id, buyer_id, display_name, rating, body)
    values (o.id, o.shop_id, me, left(coalesce(who, 'Finds buyer'), 40), p_rating, clean) returning * into r;
  perform public.finds_notify(s.owner_id, 'review_new', format('New %s-star review', p_rating),
    format('A buyer reviewed order %s (%s).', o.order_number, o.product_name), '#/dashboard/reviews')
    from public.shops s where s.id = o.shop_id and s.owner_id is not null;
  return jsonb_build_object('id', r.id, 'edited', false);
end $$;
revoke all on function public.submit_review(text, integer, text) from public, anon, authenticated;
grant execute on function public.submit_review(text, integer, text) to authenticated;

-- The shop's seller replies once.
create function public.reply_to_review(p_review bigint, p_reply text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.shop_reviews%rowtype; clean text := left(trim(coalesce(p_reply, '')), 600);
begin
  select * into r from public.shop_reviews where id = p_review for update;
  if not found or not public.owns_finds_shop(r.shop_id) then raise exception 'FINDS:Only this shop’s seller can reply.'; end if;
  if r.reply is not null then raise exception 'FINDS:You’ve already replied to this review.'; end if;
  if length(clean) < 2 then raise exception 'FINDS:Write a reply first.'; end if;
  update public.shop_reviews set reply = clean, replied_at = now() where id = r.id;
  perform public.finds_notify(r.buyer_id, 'review_reply', 'The seller replied to your review', left(clean, 200), '#/shop/' || r.shop_id);
end $$;
revoke all on function public.reply_to_review(bigint, text) from public, anon, authenticated;
grant execute on function public.reply_to_review(bigint, text) to authenticated;

-- Admins hide or restore a review, with a reason that is logged and sent to the buyer.
create function public.moderate_review(p_review bigint, p_hide boolean, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.shop_reviews%rowtype; why text := left(trim(coalesce(p_reason, '')), 300);
begin
  if not public.is_finds_admin() then raise exception 'FINDS:Only Finds admins can moderate reviews.'; end if;
  if length(why) < 5 then raise exception 'FINDS:Give a short reason.'; end if;
  select * into r from public.shop_reviews where id = p_review for update;
  if not found then raise exception 'FINDS:Review not found.'; end if;
  update public.shop_reviews set status = case when p_hide then 'hidden' else 'visible' end,
    hidden_reason = case when p_hide then why end where id = r.id;
  insert into public.finds_activity(actor_id, kind, shop_id, entity_id, message)
    values (auth.uid(), 'shop', r.shop_id, 'review:' || r.id, left(format('%s review %s: %s', case when p_hide then 'Hid' else 'Restored' end, r.id, why), 500));
  if p_hide then
    perform public.finds_notify(r.buyer_id, 'review_hidden', 'Your review was hidden', 'Reason: ' || why, '#/account/reviews');
  end if;
end $$;
revoke all on function public.moderate_review(bigint, boolean, text) from public, anon, authenticated;
grant execute on function public.moderate_review(bigint, boolean, text) to authenticated;

-- Admins mark a shop verified with a public note saying what was checked, or remove the mark.
create function public.set_shop_verified(p_shop text, p_verified boolean, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare clean text := left(trim(coalesce(p_note, '')), 200);
begin
  if not public.is_finds_admin() then raise exception 'FINDS:Only Finds admins can verify shops.'; end if;
  if not exists (select 1 from public.shops where id = p_shop) then raise exception 'FINDS:Shop not found.'; end if;
  if p_verified then
    if length(clean) < 10 then raise exception 'FINDS:Say what Finds checked (at least 10 characters). Buyers see this note.'; end if;
    insert into public.shop_verifications(shop_id, note, verified_by) values (p_shop, clean, auth.uid())
      on conflict (shop_id) do update set note = excluded.note, verified_at = now(), verified_by = excluded.verified_by;
  else
    delete from public.shop_verifications where shop_id = p_shop;
  end if;
  insert into public.finds_activity(actor_id, kind, shop_id, entity_id, message)
    values (auth.uid(), 'shop', p_shop, 'verified', left(case when p_verified then 'Verified: ' || clean else 'Verification removed' end, 500));
end $$;
revoke all on function public.set_shop_verified(text, boolean, text) from public, anon, authenticated;
grant execute on function public.set_shop_verified(text, boolean, text) to authenticated;

commit;
