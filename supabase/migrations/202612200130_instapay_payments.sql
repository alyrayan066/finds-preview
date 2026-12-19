-- Paying the seller: cash on delivery or InstaPay, chosen by the buyer at checkout.
--
-- Finds still never touches buyer money. What changes:
-- * shops.accepts_cod and shops.instapay_address (name@instapay). A shop offers cash on delivery,
--   InstaPay, or both, and must offer at least one. The address stays private: the public
--   buyer_shops view only says whether InstaPay is offered. The buyer of an order sees the address
--   on their order page, to copy it.
-- * orders.payment_method ('cod' or 'instapay'). Existing orders are cash on delivery.
-- * InstaPay orders have 24 hours from the moment they're placed until the seller taps
--   "Payment confirmed" (orders.payment_due_at). Otherwise the order cancels itself
--   (cancel_reason 'payment_timeout') and the piece goes back on sale.
-- * The buyer taps "I've paid" (optional transfer reference). The seller checks their own banking or
--   InstaPay app, then taps "Payment confirmed" (the order moves to Preparing) or "Not received yet"
--   (the buyer is asked to check their transfer and can tap "I've paid" again).
-- * An InstaPay order can't be marked in transit before its payment is confirmed. Once it is, the
--   buyer asks the seller to cancel instead of cancelling straight away, because money has changed hands.
-- Rollback: supabase/rollback/202612200130_instapay_payments_down.sql

begin;

-- ---------- Columns ----------
alter table public.shops
  add column accepts_cod boolean not null default true,
  add column instapay_address text not null default ''
    check (instapay_address = '' or instapay_address ~ '^[a-z0-9._-]{1,50}@instapay$');

alter table public.orders
  add column payment_method text not null default 'cod' check (payment_method in ('cod','instapay')),
  add column payment_due_at timestamptz,
  add column buyer_paid_at timestamptz,
  add column buyer_paid_ref text not null default '' check (length(buyer_paid_ref) <= 100),
  add column payment_confirmed_at timestamptz,
  add column payment_missing_at timestamptz;

alter table public.orders drop constraint orders_cancel_reason_check;
alter table public.orders add constraint orders_cancel_reason_check check (cancel_reason in
  ('buyer_cancelled','buyer_unreachable','buyer_refused_delivery','item_unavailable','seller_timeout','payment_timeout','admin','legacy','other'));

create index orders_instapay_due on public.orders(payment_due_at)
  where status = 'confirmed' and payment_method = 'instapay' and payment_confirmed_at is null;

-- Public: which ways to pay a shop offers, never the InstaPay address itself.
create or replace view public.buyer_shops with (security_barrier = true) as
  select id, name, sort_order, description, logo, cover, instagram, delivery_times, other_cities_days, payment_note, accepts_returns,
    accepts_cod, instapay_address <> '' as accepts_instapay
  from public.shops where status = 'live';

-- ---------- Shop settings ----------
create or replace function public.seller_save_shop(p_shop text, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare sh public.shops%rowtype; d jsonb = coalesce(p->'delivery_times', '[]'::jsonb); x jsonb; cod boolean; ipa text;
begin
  select * into sh from public.shops where id = p_shop for update;
  if not found or not (coalesce(sh.owner_id = auth.uid(), false) or public.is_finds_admin()) then raise exception 'Shop not found'; end if;
  if length(trim(coalesce(p->>'name', ''))) not between 1 and 120 then raise exception 'Shop name is required (up to 120 characters)'; end if;
  if length(coalesce(p->>'description', '')) > 1000 then raise exception 'Description is too long (1000 characters max)'; end if;
  if coalesce(p->>'instagram', '') !~ '^@?[A-Za-z0-9._]{0,30}$' then raise exception 'Instagram handle can only use letters, numbers, dots and underscores'; end if;
  if length(coalesce(p->>'payment_note', '')) > 300 then raise exception 'Payment note is too long (300 characters max)'; end if;
  if coalesce(p->>'other_cities_days', '') !~ '^[0-9]+(\s*-\s*[0-9]+)?$' then raise exception 'Other cities: enter days as a number or a range such as 3-5'; end if;
  if jsonb_typeof(d) <> 'array' or jsonb_array_length(d) > 30 then raise exception 'Invalid delivery times'; end if;
  if p ? 'accepts_returns' and jsonb_typeof(p->'accepts_returns') not in ('boolean', 'null') then raise exception 'Invalid returns setting'; end if;
  if p ? 'accepts_cod' and jsonb_typeof(p->'accepts_cod') <> 'boolean' then raise exception 'Invalid cash on delivery setting'; end if;
  for x in select * from jsonb_array_elements(d) loop
    if length(trim(coalesce(x->>'city', ''))) not between 2 and 50 or coalesce(x->>'days', '') !~ '^[0-9]+(\s*-\s*[0-9]+)?$' then
      raise exception 'Each delivery row needs a city and days such as 1-2';
    end if;
  end loop;
  -- Ways to pay. A save that doesn't send a field keeps its current value.
  cod = case when p ? 'accepts_cod' then (p->>'accepts_cod')::boolean else sh.accepts_cod end;
  ipa = case when p ? 'instapay_address' then lower(regexp_replace(coalesce(p->>'instapay_address', ''), '\s', '', 'g')) else sh.instapay_address end;
  if ipa <> '' and ipa !~ '@' then ipa = ipa || '@instapay'; end if;
  if ipa <> '' and ipa !~ '^[a-z0-9._-]{1,50}@instapay$' then raise exception 'Enter your InstaPay address like yourname@instapay'; end if;
  if not cod and ipa = '' then raise exception 'Offer at least one way to pay: cash on delivery or InstaPay'; end if;
  update public.shops set
    name = trim(p->>'name'), description = coalesce(p->>'description', ''),
    instagram = regexp_replace(coalesce(p->>'instagram', ''), '^@', ''),
    payment_note = trim(coalesce(p->>'payment_note', '')),
    delivery_times = d, other_cities_days = trim(p->>'other_cities_days'),
    delivery_is_sample = case when d = sh.delivery_times and trim(p->>'other_cities_days') = sh.other_cities_days then sh.delivery_is_sample else false end,
    accepts_returns = case when p ? 'accepts_returns' then (p->>'accepts_returns')::boolean else sh.accepts_returns end,
    accepts_cod = cod, instapay_address = ipa
  where id = sh.id;
  perform public.finds_log('shop', sh.id, sh.id, 'Shop details saved');
end $$;
revoke all on function public.seller_save_shop(text,jsonb) from public, anon, authenticated;
grant execute on function public.seller_save_shop(text,jsonb) to authenticated;

-- ---------- Placing an order ----------
drop function public.place_finds_order(text,text,text,text,text,text,uuid,text,text);
create function public.place_finds_order(
  pid text, buyer text, buyer_phone text, buyer_city text, buyer_address text, pin text, buyer_user uuid default null,
  buyer_email text default null, request_key text default null, pay text default 'cod'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.products%rowtype; s public.shops%rowtype; days text; o public.orders%rowtype; ph text; lim int; em text;
  method text = lower(trim(coalesce(pay, 'cod')));
begin
  -- A repeated submission (double tap, network retry) carries the same key and gets
  -- the order it already created instead of a second order or an error.
  if request_key is not null then
    if request_key !~ '^[A-Za-z0-9-]{16,64}$' then raise exception 'FINDS:Check your details and try again.'; end if;
    perform pg_advisory_xact_lock(hashtextextended('finds-request:' || request_key, 0));
    select * into o from public.orders where orders.request_key = place_finds_order.request_key;
    if found then
      if o.product_id is distinct from pid then raise exception 'FINDS:Check your details and try again.'; end if;
      select * into s from public.shops where id = o.shop_id;
      return jsonb_build_object('orderNumber', o.order_number, 'deliveryDays', o.delivery_days, 'productName', o.product_name,
        'shopName', s.name, 'price', o.price, 'city', o.city, 'paymentNote', s.payment_note, 'email', o.buyer_email,
        'paymentMethod', o.payment_method, 'paymentDueAt', o.payment_due_at,
        'instapayAddress', case when o.payment_method = 'instapay' then s.instapay_address end, 'repeated', true);
    end if;
  end if;
  if method not in ('cod','instapay') then raise exception 'FINDS:Choose how you’ll pay.'; end if;
  ph = public.finds_normalize_phone(buyer_phone);
  if ph is null then raise exception 'FINDS:Enter an Egyptian mobile number, e.g. 010 1234 5678'; end if;
  em = lower(trim(coalesce(nullif(trim(coalesce(buyer_email, '')), ''), (select u.email from auth.users u where u.id = buyer_user), '')));
  if length(em) > 254 or em !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'FINDS:Enter a valid email address so we can send your order confirmation.';
  end if;
  if length(trim(coalesce(buyer, ''))) not between 2 and 120 or length(trim(coalesce(buyer_city, ''))) not between 2 and 50
    or length(trim(coalesce(buyer_address, ''))) not between 10 and 1000
    or (pin is not null and pin !~ '^https://www\.google\.com/maps\?q=-?[0-9]+(\.[0-9]+)?,-?[0-9]+(\.[0-9]+)?$') then
    raise exception 'FINDS:Check your details and try again.';
  end if;
  select max_active_orders_per_phone into lim from public.finds_order_settings where singleton;
  perform pg_advisory_xact_lock(hashtextextended('finds-phone:' || ph, 0));
  if (select count(*) from public.orders where phone = ph and status in ('confirmed','preparing','shipped','delivered','disputed')) >= coalesce(lim, 2) then
    raise exception 'FINDS:This phone number already has % open orders. Wait for one to finish before ordering more.', coalesce(lim, 2);
  end if;
  update public.products pr set status = 'ordered'
    where pr.id = pid and pr.status = 'available' and pr.listing_status = 'published'
      and exists (select 1 from public.shops sh where sh.id = pr.shop_id and sh.status = 'live')
    returning * into p;
  if not found then raise exception 'FINDS:This piece is no longer available.'; end if;
  select * into s from public.shops where id = p.shop_id;
  -- The raise undoes the reservation above: it's one transaction.
  if method = 'cod' and not s.accepts_cod then raise exception 'FINDS:This shop doesn’t take cash on delivery. Choose InstaPay.'; end if;
  if method = 'instapay' and s.instapay_address = '' then raise exception 'FINDS:This shop doesn’t take InstaPay. Choose cash on delivery.'; end if;
  select x->>'days' into days from jsonb_array_elements(s.delivery_times) x where lower(x->>'city') = lower(trim(buyer_city)) limit 1;
  days = coalesce(nullif(days, ''), nullif(s.other_cities_days, ''), 'Not specified');
  insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, map_link, delivery_days, status,
      buyer_id, buyer_email, request_key, payment_method, payment_due_at)
  values (p.id, p.shop_id, p.name, p.price, trim(buyer), ph, trim(buyer_city), trim(buyer_address), pin, days, 'confirmed',
      buyer_user, em, request_key, method, case when method = 'instapay' then now() + interval '24 hours' end)
  returning * into o;
  return jsonb_build_object('orderNumber', o.order_number, 'deliveryDays', o.delivery_days, 'productName', o.product_name,
    'shopName', s.name, 'price', o.price, 'city', o.city, 'paymentNote', s.payment_note, 'email', em,
    'paymentMethod', o.payment_method, 'paymentDueAt', o.payment_due_at,
    'instapayAddress', case when o.payment_method = 'instapay' then s.instapay_address end);
end $$;
revoke all on function public.place_finds_order(text,text,text,text,text,text,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.place_finds_order(text,text,text,text,text,text,uuid,text,text,text) to service_role;

-- ---------- What the buyer sees and can do ----------
create or replace function public.finds_order_for_buyer(o public.orders) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'orderNumber', o.order_number, 'status', o.status, 'productId', o.product_id,
    'productName', o.product_name, 'price', o.price, 'image', p.image, 'shopId', o.shop_id, 'shopName', s.name,
    'shopInstagram', s.instagram, 'paymentNote', s.payment_note, 'city', o.city, 'deliveryDays', o.delivery_days,
    'createdAt', o.created_at, 'preparingAt', o.preparing_at, 'shippedAt', o.shipped_at, 'deliveredAt', o.delivered_at,
    'protectionEndsAt', o.protection_ends_at, 'completedAt', o.completed_at, 'completedVia', o.completed_via,
    'endedAt', o.ended_at, 'cancelReason', o.cancel_reason, 'statusNote', o.status_note,
    'courier', o.courier, 'trackingNote', o.tracking_note,
    'payment', jsonb_build_object('method', o.payment_method, 'dueAt', o.payment_due_at,
      'buyerPaidAt', o.buyer_paid_at, 'reference', o.buyer_paid_ref,
      'confirmedAt', o.payment_confirmed_at, 'missingAt', o.payment_missing_at,
      -- The address only while the buyer still has to pay.
      'instapayAddress', case when o.payment_method = 'instapay' and o.status = 'confirmed' and o.payment_confirmed_at is null
        then s.instapay_address end),
    'cancelRequest', case when o.cancel_request_status is null then null else jsonb_build_object(
      'status', o.cancel_request_status, 'requestedAt', o.cancel_requested_at, 'answer', o.cancel_request_answer) end,
    'dispute', case when o.disputed_at is null then null else jsonb_build_object(
      'reason', o.dispute_reason, 'at', o.disputed_at, 'resolution', o.resolution_note) end,
    'actions', to_jsonb(array_remove(array[
      case when o.payment_method = 'instapay' and o.status = 'confirmed' and o.payment_confirmed_at is null
        and (o.buyer_paid_at is null or o.payment_missing_at is not null) then 'mark_paid' end,
      case when o.status in ('confirmed','preparing') and o.payment_confirmed_at is null then 'cancel' end,
      case when o.status = 'preparing' and o.payment_confirmed_at is not null and o.cancel_request_status is null then 'request_cancel' end,
      case when o.status in ('shipped','delivered') then 'confirm' end,
      case when o.status in ('shipped','delivered') then 'report' end,
      case when o.status = 'disputed' then 'withdraw_report' end], null)))
  from public.shops s left join public.products p on p.id = o.product_id where s.id = o.shop_id
$$;

create or replace function public.finds_buyer_action(p_order bigint, p_action text, p_reason text, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype; msg text = left(trim(coalesce(p_message, '')), 1000); seller uuid; seller_email text;
  st public.finds_order_settings%rowtype;
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'FINDS:Order not found.'; end if;
  if p_action = 'mark_paid' then
    if o.payment_method <> 'instapay' then raise exception 'FINDS:This order is paid on delivery.'; end if;
    if o.status <> 'confirmed' or o.payment_confirmed_at is not null then raise exception 'FINDS:There’s no payment to send for this order now.'; end if;
    if o.buyer_paid_at is not null and o.payment_missing_at is null then raise exception 'FINDS:You already told the seller you paid. They’ll confirm once they see it.'; end if;
    update public.orders set buyer_paid_at = now(), buyer_paid_ref = left(msg, 100), payment_missing_at = null, updated_at = now()
      where id = o.id returning * into o;
    insert into public.finds_order_events(order_id, actor, message)
      values (o.id, 'Buyer', 'Says they paid by InstaPay' || case when o.buyer_paid_ref <> '' then ' (reference ' || o.buyer_paid_ref || ')' else '' end);
    select sh.owner_id, u.email into seller, seller_email from public.shops sh left join auth.users u on u.id = sh.owner_id where sh.id = o.shop_id;
    perform public.finds_notify(seller, 'payment_sent', 'Buyer says they paid for ' || o.order_number,
      'EGP ' || o.price || ' by InstaPay' || case when o.buyer_paid_ref <> '' then ', reference ' || o.buyer_paid_ref else '' end
      || '. Check your own InstaPay or banking app, then tap Payment confirmed.', '#/dashboard/orders/' || o.order_number);
    select * into st from public.finds_order_settings where singleton;
    if st.email_sellers and seller_email is not null then
      insert into public.finds_emails(order_id, recipient, kind, to_email) values (o.id, 'seller', 'buyer_paid', seller_email);
    end if;
  elsif p_action = 'cancel' then
    if o.status not in ('confirmed','preparing') then raise exception 'FINDS:This order is already on its way and can no longer be cancelled. You can report a problem once it arrives.'; end if;
    if o.payment_confirmed_at is not null then raise exception 'FINDS:The seller has confirmed your payment, so ask them to cancel instead.'; end if;
    o = public.finds_set_order_status(o.id, 'cancelled', 'Buyer', msg, true, 'buyer_cancelled');
  elsif p_action = 'request_cancel' then
    if o.status <> 'preparing' then raise exception 'FINDS:Cancellation can only be requested after the seller has confirmed and before shipping.'; end if;
    if o.cancel_request_status is not null then raise exception 'FINDS:A cancellation request was already made for this order.'; end if;
    update public.orders set cancel_request_status = 'open', cancel_request_reason = left(msg, 500),
      cancel_requested_at = now(), updated_at = now() where id = o.id returning * into o;
    insert into public.finds_order_events(order_id, actor, message)
      values (o.id, 'Buyer', 'Cancellation requested' || case when msg <> '' then ': ' || left(msg, 300) else '' end);
  elsif p_action = 'confirm' then
    if o.status not in ('shipped','delivered') then raise exception 'FINDS:This order can''t be confirmed right now.'; end if;
    o = public.finds_set_order_status(o.id, 'completed', 'Buyer', 'Buyer confirmed receipt', null, null, 'buyer');
  elsif p_action = 'report' then
    if o.status not in ('shipped','delivered') then raise exception 'FINDS:A problem can only be reported once the order has shipped.'; end if;
    if coalesce(p_reason, '') not in ('not_received','not_as_described','damaged','wrong_item','other') then raise exception 'FINDS:Choose what went wrong.'; end if;
    update public.orders set dispute_reason = p_reason, dispute_message = msg where id = o.id;
    o = public.finds_set_order_status(o.id, 'disputed', 'Buyer', replace(p_reason, '_', ' ') || case when msg <> '' then ' — ' || left(msg, 250) else '' end);
  elsif p_action = 'withdraw_report' then
    -- The buyer and seller sorted it out: the buyer keeps the piece and the order completes.
    if o.status <> 'disputed' then raise exception 'FINDS:There is no open problem report on this order.'; end if;
    update public.orders set needs_review = false, resolution_note = 'Buyer withdrew the problem report' where id = o.id;
    o = public.finds_set_order_status(o.id, 'completed', 'Buyer', 'Problem resolved; buyer withdrew the report', null, null, 'buyer');
  else
    raise exception 'FINDS:Unknown action.';
  end if;
  return public.finds_order_for_buyer(o);
end $$;

-- ---------- Seller actions ----------
create or replace function public.seller_order_action(p_order bigint, p_action text, p_note text default null, p_reason text default null,
  p_relist boolean default null, p_courier text default null, p_tracking text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype; unpaid boolean; st public.finds_order_settings%rowtype;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not public.owns_finds_shop(o.shop_id) then raise exception 'Order not found'; end if;
  unpaid = o.payment_method = 'instapay' and o.payment_confirmed_at is null;
  if p_action = 'confirm_payment' then
    if o.payment_method <> 'instapay' then raise exception 'This order is paid on delivery'; end if;
    if not unpaid then raise exception 'The payment is already confirmed'; end if;
    if o.status <> 'confirmed' then raise exception 'This order can''t take a payment now'; end if;
    update public.orders set payment_confirmed_at = now(), payment_missing_at = null where id = o.id;
    perform public.finds_set_order_status(o.id, 'preparing', 'Seller', 'InstaPay payment received');
  elsif p_action = 'payment_missing' then
    if o.payment_method <> 'instapay' or not unpaid or o.status <> 'confirmed' then raise exception 'There’s no payment to check on this order'; end if;
    if o.buyer_paid_at is null then raise exception 'The buyer hasn’t said they paid yet'; end if;
    if o.payment_missing_at is not null then raise exception 'The buyer was already asked to check their transfer'; end if;
    update public.orders set payment_missing_at = now(), updated_at = now() where id = o.id returning * into o;
    insert into public.finds_order_events(order_id, actor, message) values (o.id, 'Seller', 'InstaPay payment not received yet');
    perform public.finds_notify(o.buyer_id, 'payment_missing', 'The seller hasn’t received your payment for ' || o.order_number,
      'Check the transfer in your InstaPay app. If it went through, tap I’ve paid again and add the reference number.', '#/track/' || o.order_number);
    select * into st from public.finds_order_settings where singleton;
    if st.email_buyers and o.buyer_email is not null then
      insert into public.finds_emails(order_id, recipient, kind, to_email) values (o.id, 'buyer', 'payment_missing', o.buyer_email);
    end if;
  elsif p_action = 'prepare' then
    if o.status <> 'confirmed' then raise exception 'Only a new order can be confirmed'; end if;
    if unpaid then raise exception 'Confirm the InstaPay payment first'; end if;
    perform public.finds_set_order_status(o.id, 'preparing', 'Seller', p_note);
  elsif p_action = 'ship' then
    if o.status not in ('confirmed','preparing') then raise exception 'This order can''t be marked shipped now'; end if;
    if unpaid then raise exception 'Confirm the InstaPay payment first'; end if;
    if o.cancel_request_status = 'open' then raise exception 'Answer the buyer''s cancellation request first'; end if;
    update public.orders set courier = left(trim(coalesce(p_courier, '')), 120), tracking_note = left(trim(coalesce(p_tracking, '')), 300) where id = o.id;
    perform public.finds_set_order_status(o.id, 'shipped', 'Seller', p_note);
  elsif p_action = 'deliver' then
    if o.status <> 'shipped' then raise exception 'Only a shipped order can be marked delivered'; end if;
    perform public.finds_set_order_status(o.id, 'delivered', 'Seller', p_note);
  elsif p_action = 'cancel' then
    if o.status not in ('confirmed','preparing','shipped') then raise exception 'This order can''t be cancelled by the seller now'; end if;
    if coalesce(p_reason, '') not in ('buyer_unreachable','buyer_refused_delivery','item_unavailable','other') then raise exception 'Choose a cancellation reason'; end if;
    if p_reason = 'other' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Add a short note explaining the cancellation'; end if;
    perform public.finds_set_order_status(o.id, 'cancelled', 'Seller', p_note, p_relist, p_reason);
  elsif p_action in ('approve_cancel','decline_cancel') then
    if o.cancel_request_status is distinct from 'open' then raise exception 'There is no open cancellation request'; end if;
    if p_action = 'approve_cancel' then
      update public.orders set cancel_request_answer = left(trim(coalesce(p_note, '')), 500) where id = o.id;
      perform public.finds_set_order_status(o.id, 'cancelled', 'Seller', 'Cancellation request approved', coalesce(p_relist, true), 'buyer_cancelled');
    else
      if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Tell the buyer why the request was declined'; end if;
      update public.orders set cancel_request_status = 'declined', cancel_request_answer = left(trim(p_note), 500), updated_at = now() where id = o.id;
      insert into public.finds_order_events(order_id, actor, message) values (o.id, 'Seller', 'Cancellation request declined: ' || left(trim(p_note), 300));
    end if;
  elsif p_action = 'accept_return' then
    -- A reported problem the seller settles by taking the piece back.
    if o.status <> 'disputed' then raise exception 'Only an order with a reported problem can be returned'; end if;
    update public.orders set needs_review = false, resolution_note = left(trim(coalesce(p_note, '')), 1000) where id = o.id;
    perform public.finds_set_order_status(o.id, 'returned', 'Seller', coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Seller accepted the return'), p_relist);
  else
    raise exception 'Unknown action';
  end if;
end $$;

-- ---------- Timers: the 24-hour InstaPay window ----------
create or replace function public.finds_order_timers() returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.finds_order_settings%rowtype; r record; n int = 0; seller uuid;
begin
  select * into s from public.finds_order_settings where singleton;
  for r in select id from public.orders
      where status = 'confirmed' and payment_method = 'instapay' and payment_confirmed_at is null and not needs_review
        and payment_due_at < now() for update skip locked loop
    perform public.finds_set_order_status(r.id, 'cancelled', 'Website', 'The InstaPay payment wasn''t confirmed within 24 hours', true, 'payment_timeout');
    n = n + 1;
  end loop;
  for r in select id, order_number, shop_id, product_name from public.orders
      where status in ('confirmed','preparing') and not needs_review and overdue_alerted_at is null
        and created_at < now() - s.preparing_overdue_days * interval '1 day' for update skip locked loop
    update public.orders set overdue_alerted_at = now() where id = r.id;
    select owner_id into seller from public.shops where id = r.shop_id;
    perform public.finds_notify(seller, 'order_overdue', 'Order ' || r.order_number || ' hasn’t shipped yet',
      r.product_name || ' was ordered ' || s.preparing_overdue_days || ' days ago. Mark it in transit, or cancel it if you can’t deliver.', '#/dashboard/orders');
    perform public.finds_notify_admins('order_overdue', 'Order ' || r.order_number || ' hasn’t shipped after ' || s.preparing_overdue_days || ' days', r.product_name, '#/dashboard/orders');
    n = n + 1;
  end loop;
  for r in select id from public.orders where status = 'shipped' and not needs_review
      and coalesce(shipped_at, updated_at) < now() - (coalesce((select max(m[1]::int) from regexp_matches(delivery_days, '([0-9]+)', 'g') m), 7)
        + s.presumed_delivery_buffer_days) * interval '1 day' for update skip locked loop
    perform public.finds_set_order_status(r.id, 'delivered', 'Website', 'Presumed delivered after the delivery window');
    n = n + 1;
  end loop;
  for r in select id from public.orders where status = 'delivered' and not needs_review
      and protection_ends_at < now() for update skip locked loop
    perform public.finds_set_order_status(r.id, 'completed', 'Website', null, null, null, 'auto');
    n = n + 1;
  end loop;
  return n;
end $$;

-- ---------- Notifications and emails ----------
create or replace function public.finds_notify_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  seller uuid; shop_name text; num text = new.order_number; piece text = new.product_name;
  track text = '#/track/' || new.order_number; dash text = '#/dashboard/orders/' || new.order_number;
  reason text = replace(coalesce(new.cancel_reason, 'other'), '_', ' ');
begin
  select owner_id, name into seller, shop_name from public.shops where id = new.shop_id;
  if tg_op = 'INSERT' then
    -- The buyer's confirmation is the email (finds_queue_order_emails); the seller and admins see it here.
    perform public.finds_notify(seller, 'order_new', 'New order ' || num || ': ' || piece,
      'EGP ' || new.price || ' · ' || new.buyer_name || ', ' || new.phone || ', ' || new.city || '. '
      || case when new.payment_method = 'instapay'
           then 'Paying by InstaPay. When the money shows in your InstaPay or banking app, tap Payment confirmed. If it isn’t confirmed within 24 hours, the order cancels itself.'
           else 'Cash on delivery. Contact the buyer to arrange delivery, then mark it in transit.' end, dash);
    perform public.finds_notify_admins('order_new', 'New order ' || num || ' at ' || shop_name,
      piece || ' · EGP ' || new.price || ' · ' || new.city || ' · ' || case when new.payment_method = 'instapay' then 'InstaPay' else 'cash on delivery' end, dash);
    return new;
  end if;

  if new.status is distinct from old.status then
    case new.status
      when 'preparing' then
        if new.payment_method = 'instapay' and new.payment_confirmed_at is not null then
          perform public.finds_notify(new.buyer_id, 'payment_confirmed', 'Payment confirmed for ' || num,
            shop_name || ' received your InstaPay payment and is preparing your order.', track);
        end if;
      when 'shipped' then
        perform public.finds_notify(new.buyer_id, 'order_shipped', 'Order ' || num || ' is in transit',
          case when new.courier <> '' then 'Courier: ' || new.courier || '. ' else '' end || 'Confirm you received it once it arrives.', track);
      when 'delivered' then
        perform public.finds_notify(new.buyer_id, 'order_delivered', 'Did order ' || num || ' arrive?',
          'Confirm you received it, or report a problem, before it completes automatically.', track);
      when 'completed' then
        if new.completed_via <> 'buyer' then
          perform public.finds_notify(new.buyer_id, 'order_completed', 'Order ' || num || ' is complete', piece, track);
        end if;
        perform public.finds_notify(seller, 'order_completed', 'Order ' || num || ' completed', piece || ' · EGP ' || new.price, '#/dashboard/balance');
      when 'cancelled' then
        if not (new.cancel_reason = 'buyer_cancelled' and old.cancel_request_status is distinct from 'open') then
          perform public.finds_notify(new.buyer_id, 'order_cancelled', 'Order ' || num || ' was cancelled', 'Reason: ' || reason || '.', track);
        end if;
        if new.cancel_reason in ('buyer_cancelled','admin','seller_timeout','payment_timeout') and old.cancel_request_status is distinct from 'open' then
          perform public.finds_notify(seller, 'order_cancelled', 'Order ' || num || ' was cancelled', 'Reason: ' || reason || '. The piece is back on sale.', dash);
        end if;
      when 'disputed' then
        perform public.finds_notify(seller, 'order_disputed', 'Problem reported on ' || num,
          'The buyer reported: ' || replace(coalesce(new.dispute_reason, 'other'), '_', ' ') || '. Contact the buyer to sort it out. If you take the piece back, mark the order returned.', dash);
        perform public.finds_notify_admins('order_disputed', 'Problem reported on ' || num, shop_name || ' · ' || replace(coalesce(new.dispute_reason, 'other'), '_', ' '), dash);
      when 'returned' then
        perform public.finds_notify(new.buyer_id, 'order_returned', 'Order ' || num || ' was marked returned', coalesce(nullif(new.resolution_note, ''), new.status_note), track);
        perform public.finds_notify(seller, 'order_returned', 'Order ' || num || ' was marked returned', coalesce(nullif(new.resolution_note, ''), new.status_note), dash);
      else null;
    end case;
  end if;

  if new.cancel_request_status is distinct from old.cancel_request_status then
    if new.cancel_request_status = 'open' then
      perform public.finds_notify(seller, 'cancel_request', 'Buyer asked to cancel ' || num, coalesce(nullif(new.cancel_request_reason, ''), 'No reason given.'), dash);
    elsif new.cancel_request_status = 'declined' then
      perform public.finds_notify(new.buyer_id, 'cancel_declined', 'Cancellation request declined for ' || num, new.cancel_request_answer, track);
    end if;
  end if;
  return new;
end $$;

create or replace function public.finds_queue_order_emails() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.finds_order_settings%rowtype; seller text; q text[] = '{}'; item text;
begin
  select * into s from public.finds_order_settings where singleton;
  if tg_op = 'INSERT' then
    -- New orders: only the buyer is emailed. Sellers and admins are told in their dashboard.
    q = array['buyer:placed'];
  else
    if new.status is distinct from old.status then
      q = case new.status
        when 'preparing' then array['buyer:accepted']
        when 'shipped' then array['buyer:shipped']
        when 'delivered' then array['buyer:delivered']
        when 'completed' then case when new.completed_via = 'buyer' then '{}'::text[] else array['buyer:completed'] end
        when 'disputed' then array['seller:dispute']
        when 'returned' then array['buyer:returned', 'seller:returned']
        when 'cancelled' then array['buyer:cancelled'] || case
          when new.cancel_reason in ('seller_timeout','payment_timeout','admin')
            or (new.cancel_reason = 'buyer_cancelled' and old.cancel_request_status is distinct from 'open')
          then array['seller:cancelled'] else '{}'::text[] end
        else '{}'::text[] end;
    end if;
    if new.cancel_request_status is distinct from old.cancel_request_status then
      if new.cancel_request_status = 'open' then q = q || array['seller:cancel_request'];
      elsif new.cancel_request_status = 'declined' then q = q || array['buyer:cancel_declined']; end if;
    end if;
  end if;
  if cardinality(q) = 0 then return new; end if;
  select u.email into seller from public.shops sh join auth.users u on u.id = sh.owner_id where sh.id = new.shop_id;
  foreach item in array q loop
    if split_part(item, ':', 1) = 'buyer' and s.email_buyers and new.buyer_email is not null then
      insert into public.finds_emails(order_id, recipient, kind, to_email) values (new.id, 'buyer', split_part(item, ':', 2), new.buyer_email);
    elsif split_part(item, ':', 1) = 'seller' and s.email_sellers and seller is not null then
      insert into public.finds_emails(order_id, recipient, kind, to_email) values (new.id, 'seller', split_part(item, ':', 2), seller);
    end if;
  end loop;
  return new;
end $$;

create or replace function public.finds_claim_emails(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare out jsonb;
begin
  update public.finds_emails set status = 'skipped', last_error = 'Not sent within 24 hours'
    where status in ('pending','sending') and created_at < now() - interval '24 hours';
  with c as (
    select id from public.finds_emails
    where ((status = 'pending' and (attempts = 0 or claimed_at < now() - interval '4 minutes'))
        or (status = 'sending' and claimed_at < now() - interval '10 minutes')) and attempts < 30
    order by id limit least(greatest(coalesce(p_limit, 20), 1), 50) for update skip locked
  ), u as (
    update public.finds_emails e set status = 'sending', claimed_at = now(), attempts = e.attempts + 1
    from c where e.id = c.id returning e.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'recipient', u.recipient, 'to', u.to_email,
    'order', jsonb_build_object('number', o.order_number, 'status', o.status, 'product', o.product_name, 'productCode', pr.code, 'price', o.price,
      'shop', sh.name, 'paymentNote', sh.payment_note, 'buyerName', o.buyer_name, 'phone', o.phone, 'buyerEmail', o.buyer_email,
      'city', o.city, 'address', o.address, 'mapLink', o.map_link, 'deliveryDays', o.delivery_days, 'createdAt', o.created_at,
      'courier', o.courier, 'tracking', o.tracking_note, 'protectionEndsAt', o.protection_ends_at,
      'cancelReason', o.cancel_reason, 'statusNote', o.status_note, 'cancelRequestReason', o.cancel_request_reason,
      'cancelRequestAnswer', o.cancel_request_answer, 'disputeReason', o.dispute_reason, 'disputeMessage', o.dispute_message,
      'resolution', o.resolution_note, 'responseHours', st.expiry_hours,
      'paymentMethod', o.payment_method, 'paymentDueAt', o.payment_due_at, 'buyerPaidRef', o.buyer_paid_ref,
      'paymentConfirmedAt', o.payment_confirmed_at,
      'instapayAddress', case when o.payment_method = 'instapay' then sh.instapay_address end)) order by u.id), '[]'::jsonb)
  into out
  from u join public.orders o on o.id = u.order_id join public.shops sh on sh.id = o.shop_id
  left join public.products pr on pr.id = o.product_id
  cross join public.finds_order_settings st where st.singleton;
  return out;
end $$;
revoke all on function public.finds_claim_emails(integer) from public, anon, authenticated;
grant execute on function public.finds_claim_emails(integer) to service_role;

commit;
