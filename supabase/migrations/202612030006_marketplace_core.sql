-- Marketplace core: order lifecycle, buyer accounts, publishing pipeline,
-- seller writes through validated functions, commissions on completed orders.
-- Apply only after 202611300005_stage4.sql. Ships together with the updated
-- `orders` Edge Function and frontend (see docs/STAGE-4-MARKETPLACE-CORE.md).
begin;

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
insert into public.finds_order_settings(singleton, expiry_hours) values (true, 48) on conflict (singleton) do nothing;
alter table public.finds_order_settings
  add column protection_days integer not null default 3 check (protection_days between 1 and 30),
  add column presumed_delivery_buffer_days integer not null default 3 check (presumed_delivery_buffer_days between 0 and 30),
  add column cancel_request_escalate_hours integer not null default 24 check (cancel_request_escalate_hours between 1 and 720),
  add column preparing_overdue_days integer not null default 4 check (preparing_overdue_days between 1 and 60),
  add column max_active_orders_per_phone integer not null default 2 check (max_active_orders_per_phone between 1 and 20),
  add column trusted_publishing_enabled boolean not null default false,
  add column email_buyers boolean not null default true,
  add column email_sellers boolean not null default true;
-- Orders are confirmed automatically, so expiry_hours is no longer used by the
-- timers; preparing_overdue_days flags orders that haven't shipped.

-- Free-text activity feed for admin (product reviews, shop changes, settings).
create table public.finds_activity (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('product','shop','order','settings','account')),
  shop_id text references public.shops(id) on delete set null,
  entity_id text,
  message text not null check (length(message) <= 500)
);
create index finds_activity_recent on public.finds_activity(occurred_at desc);
alter table public.finds_activity enable row level security;
revoke all on public.finds_activity from public, anon, authenticated;
grant select on public.finds_activity to authenticated;
grant all on public.finds_activity to service_role;
create policy finds_activity_read on public.finds_activity for select to authenticated
  using (public.is_finds_admin() or (shop_id is not null and public.owns_finds_shop(shop_id)));

create function public.finds_log(p_kind text, p_shop text, p_entity text, p_message text) returns void
language sql security definer set search_path = '' as $$
  insert into public.finds_activity(actor_id, kind, shop_id, entity_id, message)
  values (auth.uid(), p_kind, p_shop, p_entity, left(p_message, 500));
$$;
revoke all on function public.finds_log(text,text,text,text) from public, anon, authenticated;

-- Egyptian mobile numbers only: 010, 011, 012, 015. Stored as +201XXXXXXXXX.
create function public.finds_normalize_phone(p text) returns text
language sql immutable set search_path = '' as $$
  select case
    when d ~ '^01[0125][0-9]{8}$' then '+2' || d
    when d ~ '^201[0125][0-9]{8}$' then '+' || d
    when d ~ '^00201[0125][0-9]{8}$' then '+' || substr(d, 3)
    else null end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x
$$;
revoke all on function public.finds_normalize_phone(text) from public, anon, authenticated;
grant execute on function public.finds_normalize_phone(text) to service_role;

-- ---------------------------------------------------------------------------
-- Accounts: buyers
-- ---------------------------------------------------------------------------
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin','seller','buyer'));
alter table public.profiles
  add column full_name text not null default '' check (length(full_name) <= 120),
  add column phone text check (phone is null or phone ~ '^\+201[0125][0-9]{8}$'),
  add column created_at timestamptz not null default now();

-- Only browser sign-ups that ask for a buyer account get one automatically.
-- Seller and admin accounts are created by invitation and never pass this flag.
create function public.finds_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.raw_user_meta_data->>'finds_signup' = 'buyer' then
    insert into public.profiles(id, role, full_name)
    values (new.id, 'buyer', left(coalesce(new.raw_user_meta_data->>'full_name', ''), 120))
    on conflict (id) do nothing;
  end if;
  return new;
end $$;
revoke all on function public.finds_new_user() from public, anon, authenticated;
create trigger finds_new_user after insert on auth.users for each row execute function public.finds_new_user();

-- Signed-in user without a profile (e.g. signed up before this migration):
-- becomes a buyer. Never changes an existing role.
create function public.ensure_buyer_profile() returns text
language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  if auth.uid() is null then raise exception 'Login required'; end if;
  insert into public.profiles(id, role) values (auth.uid(), 'buyer') on conflict (id) do nothing;
  select role into r from public.profiles where id = auth.uid();
  return r;
end $$;
revoke all on function public.ensure_buyer_profile() from public, anon, authenticated;
grant execute on function public.ensure_buyer_profile() to authenticated;

create function public.buyer_save_profile(p_name text, p_phone text) returns void
language plpgsql security definer set search_path = '' as $$
declare ph text = nullif(trim(coalesce(p_phone, '')), '');
begin
  if auth.uid() is null then raise exception 'Login required'; end if;
  if length(trim(coalesce(p_name, ''))) > 120 then raise exception 'Name is too long'; end if;
  if ph is not null then
    ph = public.finds_normalize_phone(ph);
    if ph is null then raise exception 'Enter an Egyptian mobile number, e.g. 010 1234 5678'; end if;
  end if;
  update public.profiles set full_name = trim(coalesce(p_name, '')), phone = ph where id = auth.uid();
  if not found then raise exception 'Profile not found'; end if;
end $$;
revoke all on function public.buyer_save_profile(text,text) from public, anon, authenticated;
grant execute on function public.buyer_save_profile(text,text) to authenticated;

create table public.buyer_addresses (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label text not null default '' check (length(label) <= 40),
  city text not null check (length(trim(city)) between 2 and 50),
  area text not null check (length(trim(area)) between 1 and 150),
  street text not null check (length(trim(street)) between 1 and 150),
  building text not null check (length(trim(building)) between 1 and 150),
  floor text not null default '' check (length(floor) <= 150),
  apartment text not null default '' check (length(apartment) <= 150),
  landmark text not null default '' check (length(landmark) <= 150),
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index buyer_addresses_user on public.buyer_addresses(user_id);
create unique index buyer_addresses_one_default on public.buyer_addresses(user_id) where is_default;
alter table public.buyer_addresses enable row level security;
revoke all on public.buyer_addresses from public, anon, authenticated;
grant select, insert, update, delete on public.buyer_addresses to authenticated;
grant all on public.buyer_addresses to service_role;
create policy buyer_addresses_own on public.buyer_addresses for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create function public.finds_address_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.buyer_addresses where user_id = new.user_id) >= 10 then
    raise exception 'You can save up to 10 addresses';
  end if;
  return new;
end $$;
revoke all on function public.finds_address_limit() from public, anon, authenticated;
create trigger finds_address_limit before insert on public.buyer_addresses for each row execute function public.finds_address_limit();

-- ---------------------------------------------------------------------------
-- Shops: publishing status, trust, payment note
-- ---------------------------------------------------------------------------
alter table public.shops
  add column status text not null default 'live' check (status in ('draft','live','suspended')),
  add column trust_level text not null default 'new' check (trust_level in ('new','trusted')),
  add column payment_note text not null default '' check (length(payment_note) <= 300),
  add column created_at timestamptz not null default now();
-- Every existing shop is public today and stays public. New shops start as drafts.
alter table public.shops alter column status set default 'draft';

-- ---------------------------------------------------------------------------
-- Products: listing pipeline, description, photos
-- ---------------------------------------------------------------------------
alter table public.products
  add column listing_status text not null default 'published'
    check (listing_status in ('draft','pending_review','published','archived','rejected')),
  add column description text not null default '' check (length(description) <= 2000),
  add column photos text[] not null default '{}' check (cardinality(photos) <= 6),
  add column pending_changes jsonb,
  add column review_note text not null default '' check (length(review_note) <= 500),
  add column submitted_at timestamptz,
  add column published_at timestamptz,
  add column created_at timestamptz not null default now(),
  add column updated_at timestamptz not null default now();
-- Every existing product is public today and stays public.
update public.products set
  photos = array_remove(array[nullif(image, ''), nullif(alternate_image, '')], null),
  published_at = now();
alter table public.products alter column listing_status set default 'draft';

-- image / alternate_image stay as the first two photos so older readers keep working.
create function public.finds_product_photos() returns trigger
language plpgsql set search_path = '' as $$
begin
  if cardinality(new.photos) > 0 then
    new.image = new.photos[1];
    new.alternate_image = coalesce(new.photos[2], '');
  end if;
  new.updated_at = now();
  return new;
end $$;
revoke all on function public.finds_product_photos() from public, anon, authenticated;
create trigger finds_product_photos before insert or update on public.products for each row execute function public.finds_product_photos();

-- ---------------------------------------------------------------------------
-- Orders: lifecycle
-- ---------------------------------------------------------------------------
drop trigger if exists product_order_sync on public.products;
drop function if exists public.sync_finds_order_status();
drop trigger if exists finds_product_order_event on public.products;
drop function if exists public.finds_log_product_order_event();
drop trigger if exists finds_commission_product on public.products;
drop function if exists public.finds_commission_product();
drop function if exists public.seller_order_decision(text,text);
drop index if exists public.orders_one_active_product;

alter table public.orders drop constraint orders_status_check;
alter table public.orders
  add column buyer_id uuid references auth.users(id) on delete set null,
  add column buyer_email text check (buyer_email is null or (length(buyer_email) <= 254 and buyer_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  add column cancel_reason text check (cancel_reason in ('buyer_cancelled','buyer_unreachable','buyer_refused_delivery','item_unavailable','seller_timeout','admin','legacy','other')),
  add column status_note text not null default '' check (length(status_note) <= 500),
  add column courier text not null default '' check (length(courier) <= 120),
  add column tracking_note text not null default '' check (length(tracking_note) <= 300),
  add column preparing_at timestamptz,
  add column shipped_at timestamptz,
  add column delivered_at timestamptz,
  add column protection_ends_at timestamptz,
  add column completed_at timestamptz,
  add column completed_via text check (completed_via in ('buyer','auto','admin')),
  add column ended_at timestamptz,
  add column cancel_request_status text check (cancel_request_status in ('open','approved','declined')),
  add column cancel_request_reason text not null default '' check (length(cancel_request_reason) <= 500),
  add column cancel_requested_at timestamptz,
  add column cancel_request_answer text not null default '' check (length(cancel_request_answer) <= 500),
  add column dispute_reason text check (dispute_reason in ('not_received','not_as_described','damaged','wrong_item','other')),
  add column dispute_message text not null default '' check (length(dispute_message) <= 1000),
  add column disputed_at timestamptz,
  add column resolution_note text not null default '' check (length(resolution_note) <= 1000),
  add column needs_review boolean not null default false,
  add column request_key text unique check (request_key ~ '^[A-Za-z0-9-]{16,64}$');

-- Existing orders: only clear cases are mapped. Orders whose product status
-- disagrees with the order are flagged for admin review and ignored by timers.
update public.orders o set needs_review = true
  where o.status in ('confirmed','in_transit') and exists (select 1 from public.products p where p.id = o.product_id and p.status = 'sold');
update public.orders o set needs_review = true
  where o.status in ('received','confirmed','in_transit') and exists (select 1 from public.products p where p.id = o.product_id and p.status = 'available');
update public.orders set status = case status
    when 'received' then 'confirmed'
    when 'confirmed' then 'preparing'
    when 'in_transit' then 'shipped'
    else status end,
  preparing_at = case when status = 'confirmed' then updated_at end,
  shipped_at = case when status = 'in_transit' then updated_at end,
  cancel_reason = case when status = 'cancelled' then 'legacy' end,
  ended_at = case when status = 'cancelled' then updated_at end;
update public.orders set phone = coalesce(public.finds_normalize_phone(phone), phone);

alter table public.orders add constraint orders_status_check
  check (status in ('confirmed','preparing','shipped','delivered','completed','disputed','returned','cancelled'));
alter table public.orders alter column status set default 'confirmed';
create unique index orders_one_active_product on public.orders(product_id)
  where status in ('confirmed','preparing','shipped','delivered','disputed');
create index orders_buyer on public.orders(buyer_id) where buyer_id is not null;
create index orders_phone_active on public.orders(phone) where status in ('confirmed','preparing','shipped','delivered','disputed');

create policy orders_buyer_read on public.orders for select to authenticated using (buyer_id = auth.uid());
create policy finds_order_events_seller on public.finds_order_events for select to authenticated
  using (exists (select 1 from public.orders o where o.id = order_id and public.owns_finds_shop(o.shop_id)));

create or replace function public.finds_log_order_event() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.finds_order_events(order_id, actor, message, occurred_at) values
    (new.id, 'Buyer', 'Order ' || new.order_number || ' placed and confirmed', new.created_at),
    (new.id, 'Website', 'Expected delivery ' || new.delivery_days || ' days shown to buyer', new.created_at);
  return new;
end $$;
drop trigger if exists finds_order_event on public.orders;
create trigger finds_order_event after insert on public.orders for each row execute function public.finds_log_order_event();

-- The one place an order changes state. Keeps the product in step in the same
-- transaction and records the event. Callers check who is allowed to do what.
create function public.finds_set_order_status(
  p_order bigint, p_to text, p_actor text, p_note text default null,
  p_relist boolean default null, p_reason text default null, p_via text default null
) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders%rowtype; s public.finds_order_settings%rowtype;
  relist boolean; note text = nullif(trim(coalesce(p_note, '')), '');
  labels jsonb = '{"confirmed":"Confirmed","preparing":"Preparing","shipped":"In transit","delivered":"Delivered","completed":"Completed","disputed":"Problem reported","returned":"Returned","cancelled":"Cancelled"}';
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  select * into s from public.finds_order_settings where singleton;
  if o.status = p_to then return o; end if;

  update public.orders set
    status = p_to, updated_at = now(),
    preparing_at = case when p_to = 'preparing' then now() else preparing_at end,
    shipped_at = case when p_to = 'shipped' then now() else shipped_at end,
    delivered_at = case when p_to = 'delivered' then now() else delivered_at end,
    protection_ends_at = case when p_to = 'delivered' then now() + s.protection_days * interval '1 day' else protection_ends_at end,
    completed_at = case when p_to = 'completed' then now() else completed_at end,
    completed_via = case when p_to = 'completed' then p_via else completed_via end,
    disputed_at = case when p_to = 'disputed' then now() else disputed_at end,
    ended_at = case when p_to in ('completed','returned','cancelled') then now() else ended_at end,
    cancel_reason = case when p_to = 'cancelled' then coalesce(p_reason, 'other') else cancel_reason end,
    status_note = case when p_to in ('cancelled','returned') then coalesce(note, '') else status_note end,
    cancel_request_status = case when p_to in ('shipped','delivered','completed','returned','cancelled') and cancel_request_status = 'open'
      then case when p_to = 'cancelled' then 'approved' else 'declined' end else cancel_request_status end
  where id = o.id returning * into o;

  if p_to in ('confirmed','preparing') then
    update public.products set status = 'ordered' where id = o.product_id and status <> 'ordered';
  elsif p_to in ('shipped','delivered','disputed') then
    update public.products set status = 'in_transit' where id = o.product_id and status <> 'in_transit';
  elsif p_to = 'completed' then
    update public.products set status = 'sold' where id = o.product_id and status <> 'sold';
  else
    -- cancelled / returned: before shipping the piece goes straight back on sale;
    -- after shipping it stays off sale unless the seller or admin chooses to relist.
    relist = case
      when p_reason = 'item_unavailable' then false
      when o.shipped_at is null and o.delivered_at is null then coalesce(p_relist, true)
      else coalesce(p_relist, false) end;
    update public.products set status = 'available',
      listing_status = case when relist or listing_status <> 'published' then listing_status else 'archived' end
    where id = o.product_id;
  end if;

  insert into public.finds_order_events(order_id, actor, message)
  values (o.id, p_actor, coalesce(labels->>p_to, p_to)
    || case when p_to = 'cancelled' then ' (' || replace(coalesce(p_reason, 'other'), '_', ' ') || ')' else '' end
    || case when p_via = 'auto' then ' automatically after the protection period' else '' end
    || case when relist is not null then case when relist then '; piece relisted' else '; piece kept off sale' end else '' end
    || case when note is not null then ': ' || left(note, 300) else '' end);
  return o;
end $$;
revoke all on function public.finds_set_order_status(bigint,text,text,text,boolean,text,text) from public, anon, authenticated;

-- Commission is created only when an order completes, from the order's own
-- price. The free period is judged by the order's creation date.
create function public.finds_commission_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare sh public.shops%rowtype; r numeric(4,3); cid bigint;
begin
  if new.status = old.status then return new; end if;
  if new.status = 'completed' then
    perform pg_advisory_xact_lock(hashtextextended('finds-commission:' || new.shop_id, 0));
    select * into sh from public.shops where id = new.shop_id;
    -- No start date configured: no commission is recorded (unchanged rule).
    if sh.commission_live_at is null then return new; end if;
    if exists (select 1 from public.finds_commissions where order_id = new.id and status <> 'Void') then return new; end if;
    -- An older product-based row for this piece (from before this migration) is
    -- kept instead of charging twice.
    if exists (select 1 from public.finds_commissions where product_id = new.product_id and status <> 'Void') then return new; end if;
    r = case when new.created_at < sh.commission_live_at + sh.commission_free_days * interval '1 day' then 0 else 0.1 end;
    insert into public.finds_commissions(shop_id, product_id, order_id, product_name, price, rate, amount, sold_by)
    values (new.shop_id, new.product_id, new.id, new.product_name, new.price, r, round(new.price * r, 2), auth.uid())
    returning id into cid;
    insert into public.finds_commission_events(shop_id, commission_id, action, actor_id) values (new.shop_id, cid, 'sale', auth.uid());
  elsif old.status = 'completed' then
    perform pg_advisory_xact_lock(hashtextextended('finds-commission:' || old.shop_id, 0));
    update public.finds_commissions set status = 'Void', voided_at = now()
      where order_id = old.id and status <> 'Void' returning id into cid;
    if cid is not null then
      insert into public.finds_commission_events(shop_id, commission_id, action, actor_id) values (old.shop_id, cid, 'reversal', auth.uid());
    end if;
  end if;
  return new;
end $$;
revoke all on function public.finds_commission_order() from public, anon, authenticated;
alter table public.finds_commissions add column order_id bigint references public.orders(id);
create unique index finds_one_commission_per_order on public.finds_commissions(order_id) where order_id is not null and status <> 'Void';
create trigger finds_commission_order after update of status on public.orders for each row execute function public.finds_commission_order();

-- Products can't change shop once they have commission history.
create function public.finds_guard_product_shop() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.shop_id is distinct from old.shop_id and (
    exists (select 1 from public.finds_commissions where product_id = old.id)
    or exists (select 1 from public.orders where product_id = old.id)) then
    raise exception 'Cannot move a product with order or commission history';
  end if;
  return new;
end $$;
revoke all on function public.finds_guard_product_shop() from public, anon, authenticated;
create trigger finds_guard_product_shop before update of shop_id on public.products for each row execute function public.finds_guard_product_shop();

-- ---------------------------------------------------------------------------
-- Placing and tracking orders
-- ---------------------------------------------------------------------------
drop function public.place_finds_order(text,text,text,text,text,text);
create function public.place_finds_order(
  pid text, buyer text, buyer_phone text, buyer_city text, buyer_address text, pin text, buyer_user uuid default null,
  buyer_email text default null, request_key text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.products%rowtype; s public.shops%rowtype; days text; o public.orders%rowtype; ph text; lim int; em text;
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
        'shopName', s.name, 'price', o.price, 'city', o.city, 'paymentNote', s.payment_note, 'email', o.buyer_email, 'repeated', true);
    end if;
  end if;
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
  select x->>'days' into days from jsonb_array_elements(s.delivery_times) x where lower(x->>'city') = lower(trim(buyer_city)) limit 1;
  days = coalesce(nullif(days, ''), nullif(s.other_cities_days, ''), 'Not specified');
  insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, map_link, delivery_days, status, buyer_id, buyer_email, request_key)
  values (p.id, p.shop_id, p.name, p.price, trim(buyer), ph, trim(buyer_city), trim(buyer_address), pin, days, 'confirmed', buyer_user, em, request_key)
  returning * into o;
  return jsonb_build_object('orderNumber', o.order_number, 'deliveryDays', o.delivery_days, 'productName', o.product_name,
    'shopName', s.name, 'price', o.price, 'city', o.city, 'paymentNote', s.payment_note, 'email', em);
end $$;
revoke all on function public.place_finds_order(text,text,text,text,text,text,uuid,text,text) from public, anon, authenticated;
grant execute on function public.place_finds_order(text,text,text,text,text,text,uuid,text,text) to service_role;

-- What a buyer may see about their own order, and what they can do next.
create function public.finds_order_for_buyer(o public.orders) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'orderNumber', o.order_number, 'status', o.status, 'productId', o.product_id,
    'productName', o.product_name, 'price', o.price, 'image', p.image, 'shopId', o.shop_id, 'shopName', s.name,
    'shopInstagram', s.instagram, 'paymentNote', s.payment_note, 'city', o.city, 'deliveryDays', o.delivery_days,
    'createdAt', o.created_at, 'preparingAt', o.preparing_at, 'shippedAt', o.shipped_at, 'deliveredAt', o.delivered_at,
    'protectionEndsAt', o.protection_ends_at, 'completedAt', o.completed_at, 'completedVia', o.completed_via,
    'endedAt', o.ended_at, 'cancelReason', o.cancel_reason, 'statusNote', o.status_note,
    'courier', o.courier, 'trackingNote', o.tracking_note,
    'cancelRequest', case when o.cancel_request_status is null then null else jsonb_build_object(
      'status', o.cancel_request_status, 'requestedAt', o.cancel_requested_at, 'answer', o.cancel_request_answer) end,
    'dispute', case when o.disputed_at is null then null else jsonb_build_object(
      'reason', o.dispute_reason, 'at', o.disputed_at, 'resolution', o.resolution_note) end,
    'actions', to_jsonb(array_remove(array[
      case when o.status in ('confirmed','preparing') then 'cancel' end,
      case when o.status in ('shipped','delivered') then 'confirm' end,
      case when o.status in ('shipped','delivered') then 'report' end], null)))
  from public.shops s left join public.products p on p.id = o.product_id where s.id = o.shop_id
$$;
revoke all on function public.finds_order_for_buyer(public.orders) from public, anon, authenticated;

drop function public.track_finds_order(text,text);
create function public.track_finds_order(num text, buyer_phone text) returns jsonb
language sql security definer set search_path = '' as $$
  select public.finds_order_for_buyer(o) from public.orders o
  where o.order_number = upper(trim(num)) and o.phone = public.finds_normalize_phone(buyer_phone) limit 1
$$;
revoke all on function public.track_finds_order(text,text) from public, anon, authenticated;
grant execute on function public.track_finds_order(text,text) to service_role;

create function public.buyer_orders() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.finds_order_for_buyer(o) order by o.created_at desc), '[]'::jsonb)
  from public.orders o where auth.uid() is not null and o.buyer_id = auth.uid()
$$;
revoke all on function public.buyer_orders() from public, anon, authenticated;
grant execute on function public.buyer_orders() to authenticated;

-- Buyer actions. Identity is checked by the callers below.
create function public.finds_buyer_action(p_order bigint, p_action text, p_reason text, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype; msg text = left(trim(coalesce(p_message, '')), 1000);
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'FINDS:Order not found.'; end if;
  if p_action = 'cancel' then
    if o.status not in ('confirmed','preparing') then raise exception 'FINDS:This order is already on its way and can no longer be cancelled. You can report a problem once it arrives.'; end if;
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
  else
    raise exception 'FINDS:Unknown action.';
  end if;
  return public.finds_order_for_buyer(o);
end $$;
revoke all on function public.finds_buyer_action(bigint,text,text,text) from public, anon, authenticated;

create function public.guest_order_action(num text, buyer_phone text, p_action text, p_reason text default null, p_message text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare oid bigint;
begin
  select id into oid from public.orders where order_number = upper(trim(num)) and phone = public.finds_normalize_phone(buyer_phone);
  if oid is null then raise exception 'FINDS:Order number or phone not found.'; end if;
  return public.finds_buyer_action(oid, p_action, p_reason, p_message);
end $$;
revoke all on function public.guest_order_action(text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.guest_order_action(text,text,text,text,text) to service_role;

create function public.buyer_order_action(num text, p_action text, p_reason text default null, p_message text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare oid bigint;
begin
  select id into oid from public.orders where order_number = upper(trim(num)) and buyer_id = auth.uid() and auth.uid() is not null;
  if oid is null then raise exception 'FINDS:Order not found.'; end if;
  return public.finds_buyer_action(oid, p_action, p_reason, p_message);
end $$;
revoke all on function public.buyer_order_action(text,text,text,text) from public, anon, authenticated;
grant execute on function public.buyer_order_action(text,text,text,text) to authenticated;

-- ---------------------------------------------------------------------------
-- Seller and admin order actions
-- ---------------------------------------------------------------------------
create function public.seller_order_action(
  p_order bigint, p_action text, p_note text default null, p_reason text default null,
  p_relist boolean default null, p_courier text default null, p_tracking text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype; admin boolean = public.is_finds_admin(); who text;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not (public.owns_finds_shop(o.shop_id) or admin) then raise exception 'Order not found'; end if;
  who = case when public.owns_finds_shop(o.shop_id) then 'Seller' else 'Admin' end;
  if o.needs_review and not admin then raise exception 'This order is waiting for an admin review'; end if;
  if p_action = 'prepare' then
    if o.status <> 'confirmed' then raise exception 'Only a new order can be confirmed'; end if;
    perform public.finds_set_order_status(o.id, 'preparing', who, p_note);
  elsif p_action = 'ship' then
    if o.status not in ('confirmed','preparing') then raise exception 'This order can''t be marked shipped now'; end if;
    if o.cancel_request_status = 'open' then raise exception 'Answer the buyer''s cancellation request first'; end if;
    update public.orders set courier = left(trim(coalesce(p_courier, '')), 120), tracking_note = left(trim(coalesce(p_tracking, '')), 300) where id = o.id;
    perform public.finds_set_order_status(o.id, 'shipped', who, p_note);
  elsif p_action = 'deliver' then
    if o.status <> 'shipped' then raise exception 'Only a shipped order can be marked delivered'; end if;
    perform public.finds_set_order_status(o.id, 'delivered', who, p_note);
  elsif p_action = 'cancel' then
    if o.status not in ('confirmed','preparing','shipped') then raise exception 'This order can''t be cancelled by the seller now'; end if;
    if coalesce(p_reason, '') not in ('buyer_unreachable','buyer_refused_delivery','item_unavailable','other') then raise exception 'Choose a cancellation reason'; end if;
    if p_reason = 'other' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Add a short note explaining the cancellation'; end if;
    perform public.finds_set_order_status(o.id, 'cancelled', who, p_note, p_relist, p_reason);
  elsif p_action in ('approve_cancel','decline_cancel') then
    if o.cancel_request_status is distinct from 'open' then raise exception 'There is no open cancellation request'; end if;
    if p_action = 'approve_cancel' then
      update public.orders set cancel_request_answer = left(trim(coalesce(p_note, '')), 500) where id = o.id;
      perform public.finds_set_order_status(o.id, 'cancelled', who, 'Cancellation request approved', coalesce(p_relist, true), 'buyer_cancelled');
    else
      if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Tell the buyer why the request was declined'; end if;
      update public.orders set cancel_request_status = 'declined', cancel_request_answer = left(trim(p_note), 500), updated_at = now() where id = o.id;
      insert into public.finds_order_events(order_id, actor, message) values (o.id, who, 'Cancellation request declined: ' || left(trim(p_note), 300));
    end if;
  else
    raise exception 'Unknown action';
  end if;
end $$;
revoke all on function public.seller_order_action(bigint,text,text,text,boolean,text,text) from public, anon, authenticated;
grant execute on function public.seller_order_action(bigint,text,text,text,boolean,text,text) to authenticated;

-- Admin: resolve disputes, review migrated orders, or correct any order.
create function public.admin_order_action(p_order bigint, p_to text, p_note text, p_relist boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'A note is required for admin decisions'; end if;
  if p_to not in ('confirmed','preparing','shipped','delivered','completed','returned','cancelled') then raise exception 'Invalid status'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status in ('completed','returned','cancelled') and p_to not in ('completed','returned','cancelled') then
    if exists (select 1 from public.orders where product_id = o.product_id and id <> o.id and status in ('confirmed','preparing','shipped','delivered','disputed')) then
      raise exception 'This piece has another active order';
    end if;
  end if;
  update public.orders set needs_review = false,
    resolution_note = case when o.status = 'disputed' then left(trim(p_note), 1000) else resolution_note end
  where id = o.id;
  if o.status = p_to then
    insert into public.finds_order_events(order_id, actor, message) values (o.id, 'Admin', 'Reviewed, status kept: ' || left(trim(p_note), 300));
  else
    perform public.finds_set_order_status(o.id, p_to, 'Admin', p_note, p_relist, case when p_to = 'cancelled' then 'admin' end,
      case when p_to = 'completed' then 'admin' end);
  end if;
end $$;
revoke all on function public.admin_order_action(bigint,text,text,boolean) from public, anon, authenticated;
grant execute on function public.admin_order_action(bigint,text,text,boolean) to authenticated;

create or replace function public.admin_delete_test_order(num text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  select * into o from public.orders where order_number = upper(trim(num)) for update;
  if not found then raise exception 'Order not found'; end if;
  if exists (select 1 from public.finds_commissions where order_id = o.id) then raise exception 'This order has commission history and can''t be deleted'; end if;
  delete from public.finds_order_events where order_id = o.id;
  delete from public.orders where id = o.id;
  if o.status in ('confirmed','preparing','shipped','delivered','disputed') then
    update public.products set status = 'available' where id = o.product_id and status in ('ordered','in_transit');
  end if;
end $$;

-- Timers: seller response window, presumed delivery, protection expiry.
create function public.finds_order_timers() returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.finds_order_settings%rowtype; r record; n int = 0;
begin
  select * into s from public.finds_order_settings where singleton;
  for r in select id from public.orders where status = 'confirmed' and not needs_review
      and created_at < now() - s.expiry_hours * interval '1 hour' for update skip locked loop
    perform public.finds_set_order_status(r.id, 'cancelled', 'Website', 'The seller didn''t confirm the order in time', true, 'seller_timeout');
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
revoke all on function public.finds_order_timers() from public, anon, authenticated;
grant execute on function public.finds_order_timers() to service_role;

-- ---------------------------------------------------------------------------
-- Order emails. Order changes queue emails here; the orders Edge Function sends
-- them (the email service key lives only in Edge Function secrets).
-- ---------------------------------------------------------------------------
create table public.finds_emails (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders(id) on delete cascade,
  recipient text not null check (recipient in ('buyer','seller')),
  kind text not null,
  to_email text not null,
  status text not null default 'pending' check (status in ('pending','sending','sent','failed','skipped')),
  attempts integer not null default 0,
  last_error text not null default '',
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  sent_at timestamptz
);
create index finds_emails_queue on public.finds_emails(id) where status in ('pending','sending');
create index finds_emails_order on public.finds_emails(order_id);
alter table public.finds_emails enable row level security;
revoke all on public.finds_emails from public, anon, authenticated;
grant select on public.finds_emails to authenticated;
grant all on public.finds_emails to service_role;
create policy finds_emails_admin_read on public.finds_emails for select to authenticated using (public.is_finds_admin());

create function public.finds_queue_order_emails() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.finds_order_settings%rowtype; seller text; q text[] = '{}'; item text;
begin
  select * into s from public.finds_order_settings where singleton;
  if tg_op = 'INSERT' then
    q = array['buyer:placed', 'seller:new_order'];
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
          when new.cancel_reason in ('seller_timeout','admin')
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
revoke all on function public.finds_queue_order_emails() from public, anon, authenticated;
create trigger finds_queue_order_emails after insert or update of status, cancel_request_status on public.orders
  for each row execute function public.finds_queue_order_emails();

-- The sender claims a batch, sends it, then reports each result. Emails not
-- sent within a day are dropped rather than arriving out of date.
create function public.finds_claim_emails(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare out jsonb;
begin
  update public.finds_emails set status = 'skipped', last_error = 'Not sent within 24 hours'
    where status in ('pending','sending') and created_at < now() - interval '24 hours';
  with c as (
    select id from public.finds_emails
    where (status = 'pending' or (status = 'sending' and claimed_at < now() - interval '10 minutes')) and attempts < 3
    order by id limit least(greatest(coalesce(p_limit, 20), 1), 50) for update skip locked
  ), u as (
    update public.finds_emails e set status = 'sending', claimed_at = now(), attempts = e.attempts + 1
    from c where e.id = c.id returning e.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'recipient', u.recipient, 'to', u.to_email,
    'order', jsonb_build_object('number', o.order_number, 'status', o.status, 'product', o.product_name, 'price', o.price,
      'shop', sh.name, 'paymentNote', sh.payment_note, 'buyerName', o.buyer_name, 'phone', o.phone, 'buyerEmail', o.buyer_email,
      'city', o.city, 'address', o.address, 'mapLink', o.map_link, 'deliveryDays', o.delivery_days, 'createdAt', o.created_at,
      'courier', o.courier, 'tracking', o.tracking_note, 'protectionEndsAt', o.protection_ends_at,
      'cancelReason', o.cancel_reason, 'statusNote', o.status_note, 'cancelRequestReason', o.cancel_request_reason,
      'cancelRequestAnswer', o.cancel_request_answer, 'disputeReason', o.dispute_reason, 'disputeMessage', o.dispute_message,
      'resolution', o.resolution_note, 'responseHours', st.expiry_hours)) order by u.id), '[]'::jsonb)
  into out
  from u join public.orders o on o.id = u.order_id join public.shops sh on sh.id = o.shop_id
  cross join public.finds_order_settings st where st.singleton;
  return out;
end $$;
revoke all on function public.finds_claim_emails(integer) from public, anon, authenticated;
grant execute on function public.finds_claim_emails(integer) to service_role;

create function public.finds_email_result(p_id bigint, p_ok boolean, p_error text default null, p_permanent boolean default false) returns void
language sql security definer set search_path = '' as $$
  update public.finds_emails set
    status = case when p_ok then 'sent' when p_permanent or attempts >= 3 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() else sent_at end,
    last_error = case when p_ok then '' else left(coalesce(p_error, 'Unknown error'), 500) end
  where id = p_id and status = 'sending'
$$;
revoke all on function public.finds_email_result(bigint,boolean,text,boolean) from public, anon, authenticated;
grant execute on function public.finds_email_result(bigint,boolean,text,boolean) to service_role;

-- The scheduled job in production calls expire_finds_orders(); keep the name.
create or replace function public.expire_finds_orders() returns integer
language sql security definer set search_path = '' as $$ select public.finds_order_timers() $$;

-- ---------------------------------------------------------------------------
-- Seller writes go through these functions only
-- ---------------------------------------------------------------------------
revoke insert, update, delete on public.products, public.shops from authenticated;
drop policy if exists products_insert on public.products;
drop policy if exists products_update on public.products;
drop policy if exists shops_update on public.shops;
drop policy if exists shops_admin_insert on public.shops;

create function public.seller_save_shop(p_shop text, p jsonb) returns void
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
revoke all on function public.seller_save_shop(text,jsonb) from public, anon, authenticated;
grant execute on function public.seller_save_shop(text,jsonb) to authenticated;

create function public.admin_save_shop(p_shop text, p_status text, p_trust text, p_sort integer) returns void
language plpgsql security definer set search_path = '' as $$
declare sh public.shops%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  if p_status not in ('draft','live','suspended') or p_trust not in ('new','trusted') or p_sort is null then raise exception 'Invalid shop settings'; end if;
  select * into sh from public.shops where id = p_shop for update;
  if not found then raise exception 'Shop not found'; end if;
  update public.shops set status = p_status, trust_level = p_trust, sort_order = p_sort,
    -- Going live starts the commission clock if it was never set.
    commission_live_at = case when p_status = 'live' and sh.status <> 'live' and commission_live_at is null then now() else commission_live_at end
  where id = sh.id;
  if sh.status <> p_status then perform public.finds_log('shop', sh.id, sh.id, 'Shop status: ' || sh.status || ' → ' || p_status); end if;
  if sh.trust_level <> p_trust then perform public.finds_log('shop', sh.id, sh.id, 'Trust level: ' || sh.trust_level || ' → ' || p_trust); end if;
end $$;
revoke all on function public.admin_save_shop(text,text,text,integer) from public, anon, authenticated;
grant execute on function public.admin_save_shop(text,text,text,integer) to authenticated;

-- Photos must be files that exist in the shop's own storage folder, served by
-- Supabase (or the local development stack). Legacy paths already on the product are kept.
create function public.finds_valid_photos(p_shop text, p_photos text[], p_existing text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(bool_and(
    x = any(coalesce(p_existing, '{}'))
    or (x ~ '^(https://[a-z0-9-]+\.supabase\.co|http://(127\.0\.0\.1|localhost):54321)/storage/v1/object/public/product-photos/[^/?#]+/[A-Za-z0-9_-]+\.(webp|jpe?g|png)$'
        and exists (select 1 from storage.objects o where o.bucket_id = 'product-photos'
          and o.name = p_shop || '/' || substring(x from '/product-photos/[^/?#]+/([A-Za-z0-9_-]+\.(?:webp|jpe?g|png))$')
          and substring(x from '/product-photos/([^/?#]+)/') = p_shop))
  ), true) from unnest(p_photos) x
$$;
revoke all on function public.finds_valid_photos(text,text[],text[]) from public, anon, authenticated;

create function public.seller_save_product(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  pr public.products%rowtype; sh public.shops%rowtype; admin boolean = public.is_finds_admin();
  submit boolean = coalesce((p->>'submit')::boolean, false);
  auto_publish boolean;
  v_name text = trim(coalesce(p->>'name', '')); v_desc text = coalesce(p->>'description', '');
  v_size text = trim(coalesce(p->>'size', '')); v_cond text = coalesce(p->>'condition', '');
  v_style text = trim(coalesce(p->>'style', '')); v_type text = trim(coalesce(p->>'item_type', ''));
  v_price numeric; v_photos text[];
  content jsonb; live_content jsonb; is_new boolean;
begin
  begin v_price = (p->>'price')::numeric; exception when others then raise exception 'Enter a valid price'; end;
  select coalesce(array_agg(x), '{}') into v_photos from jsonb_array_elements_text(coalesce(p->'photos', '[]'::jsonb)) x;
  if nullif(p->>'id', '') is not null then
    select * into pr from public.products where id = p->>'id' for update;
    if not found then raise exception 'Product not found'; end if;
  end if;
  is_new = pr.id is null;
  select * into sh from public.shops where id = coalesce(pr.shop_id, p->>'shop_id');
  if not found or not (sh.owner_id = auth.uid() or admin) then raise exception 'Shop not found'; end if;

  if length(v_name) not between 1 and 120 then raise exception 'Name is required (up to 120 characters)'; end if;
  if length(v_desc) > 2000 then raise exception 'Description is too long (2000 characters max)'; end if;
  if v_price is null or v_price < 0 or v_price > 1000000 then raise exception 'Enter a valid price'; end if;
  if length(v_size) > 40 or length(v_style) > 40 or length(v_type) > 40 then raise exception 'Size, style and type must be short'; end if;
  if v_cond not in ('New with tags','Like new','Good','Worn') then raise exception 'Choose a condition'; end if;
  if cardinality(v_photos) > 6 then raise exception 'Up to 6 photos per piece'; end if;
  if not public.finds_valid_photos(sh.id, v_photos, case when is_new then '{}' else pr.photos end) then raise exception 'Photos must be uploaded through the dashboard'; end if;
  if submit and (cardinality(v_photos) = 0 or v_type = '' or v_size = '') then raise exception 'Add at least one photo, a size and an item type before submitting'; end if;

  -- Admin is the reviewer; trusted shops publish directly only when the setting is on.
  auto_publish = admin or (sh.trust_level = 'trusted' and coalesce((select trusted_publishing_enabled from public.finds_order_settings where singleton), false));

  if is_new then
    insert into public.products(shop_id, name, description, price, size, condition, style, item_type, photos,
      listing_status, submitted_at, published_at)
    values (sh.id, v_name, v_desc, v_price, v_size, v_cond, v_style, v_type, v_photos,
      case when submit and auto_publish then 'published' when submit then 'pending_review' else 'draft' end,
      case when submit then now() end, case when submit and auto_publish then now() end)
    returning * into pr;
    perform public.finds_log('product', sh.id, pr.id, '“' || v_name || '” created as ' || replace(pr.listing_status, '_', ' '));
    return pr.id;
  end if;

  if pr.status in ('ordered','in_transit') and v_price <> pr.price then raise exception 'The price can''t change while the piece has an active order'; end if;

  if pr.listing_status in ('draft','pending_review','rejected') or (pr.listing_status = 'published' and auto_publish) or pr.listing_status = 'archived' then
    update public.products set name = v_name, description = v_desc, price = v_price, size = v_size, condition = v_cond,
      style = v_style, item_type = v_type, photos = v_photos, pending_changes = null,
      listing_status = case
        when listing_status in ('published','archived') then listing_status
        when submit and auto_publish then 'published'
        when submit then 'pending_review'
        else 'draft' end,
      submitted_at = case when submit and listing_status not in ('published','archived') then now() else submitted_at end,
      published_at = case when submit and auto_publish and listing_status not in ('published','archived') then now() else published_at end,
      review_note = case when submit then '' else review_note end
    where id = pr.id returning * into pr;
    perform public.finds_log('product', sh.id, pr.id, '“' || v_name || '” saved (' || replace(pr.listing_status, '_', ' ') || ')');
    return pr.id;
  end if;

  -- Live product in a reviewed shop: a lower price applies now; everything else waits for review.
  content = jsonb_build_object('name', v_name, 'description', v_desc, 'size', v_size, 'condition', v_cond,
    'style', v_style, 'item_type', v_type, 'photos', to_jsonb(v_photos), 'price', v_price);
  live_content = jsonb_build_object('name', pr.name, 'description', pr.description, 'size', pr.size, 'condition', pr.condition,
    'style', pr.style, 'item_type', pr.item_type, 'photos', to_jsonb(pr.photos), 'price', greatest(pr.price, v_price));
  if v_price < pr.price then
    update public.products set price = v_price where id = pr.id;
    content = content - 'price';
    live_content = live_content - 'price';
  elsif v_price = pr.price then
    content = content - 'price';
    live_content = live_content - 'price';
  end if;
  update public.products set
    pending_changes = case when content = live_content then null else content end,
    submitted_at = case when content = live_content then submitted_at else now() end,
    review_note = ''
  where id = pr.id returning * into pr;
  perform public.finds_log('product', sh.id, pr.id, '“' || v_name || '” ' || case when pr.pending_changes is null then 'saved' else 'changes sent for review' end);
  return pr.id;
end $$;
revoke all on function public.seller_save_product(jsonb) from public, anon, authenticated;
grant execute on function public.seller_save_product(jsonb) to authenticated;

create function public.seller_product_action(p_id text, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare pr public.products%rowtype; admin boolean = public.is_finds_admin();
begin
  select * into pr from public.products where id = p_id for update;
  if not found or not (public.owns_finds_shop(pr.shop_id) or admin) then raise exception 'Product not found'; end if;
  if p_action = 'archive' then
    if pr.status in ('ordered','in_transit') then raise exception 'This piece has an active order'; end if;
    update public.products set listing_status = 'archived', pending_changes = null where id = pr.id;
  elsif p_action = 'unarchive' then
    if pr.listing_status <> 'archived' then raise exception 'Only archived pieces can be restored'; end if;
    update public.products set listing_status = case when published_at is not null then 'published' else 'draft' end where id = pr.id;
  elsif p_action = 'withdraw' then
    if pr.listing_status <> 'pending_review' then raise exception 'This piece isn''t waiting for review'; end if;
    update public.products set listing_status = 'draft' where id = pr.id;
  elsif p_action = 'discard_changes' then
    update public.products set pending_changes = null where id = pr.id;
  elsif p_action = 'mark_sold' then
    -- Sold outside Finds: no order, so no commission. Blocked during an order.
    if pr.status <> 'available' then raise exception 'Only an available piece can be marked sold'; end if;
    update public.products set status = 'sold' where id = pr.id;
  elsif p_action = 'mark_available' then
    if pr.status <> 'sold' then raise exception 'This piece isn''t marked sold'; end if;
    if exists (select 1 from public.orders where product_id = pr.id and status = 'completed') then
      raise exception 'This piece was sold through a Finds order';
    end if;
    update public.products set status = 'available' where id = pr.id;
  elsif p_action = 'delete' then
    if exists (select 1 from public.orders where product_id = pr.id) or exists (select 1 from public.finds_commissions where product_id = pr.id) then
      raise exception 'Pieces with orders can''t be deleted; archive it instead';
    end if;
    if pr.published_at is not null and not admin then raise exception 'Published pieces can''t be deleted; archive it instead'; end if;
    delete from public.status_log where product_id = pr.id;
    delete from public.products where id = pr.id;
  else
    raise exception 'Unknown action';
  end if;
  perform public.finds_log('product', pr.shop_id, pr.id, '“' || pr.name || '” ' || replace(p_action, '_', ' '));
end $$;
revoke all on function public.seller_product_action(text,text) from public, anon, authenticated;
grant execute on function public.seller_product_action(text,text) to authenticated;

create function public.admin_review_product(p_id text, p_decision text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare pr public.products%rowtype; c jsonb; note text = left(trim(coalesce(p_note, '')), 500);
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  if p_decision not in ('approve','reject') then raise exception 'Invalid decision'; end if;
  if p_decision = 'reject' and length(note) < 3 then raise exception 'Add a note so the seller knows what to fix'; end if;
  select * into pr from public.products where id = p_id for update;
  if not found then raise exception 'Product not found'; end if;
  if pr.listing_status = 'pending_review' then
    update public.products set listing_status = case when p_decision = 'approve' then 'published' else 'rejected' end,
      published_at = case when p_decision = 'approve' then coalesce(published_at, now()) else published_at end,
      review_note = case when p_decision = 'reject' then note else '' end
    where id = pr.id;
  elsif pr.pending_changes is not null then
    c = pr.pending_changes;
    if p_decision = 'approve' then
      if c ? 'price' and pr.status in ('ordered','in_transit') then raise exception 'The price can''t change while the piece has an active order'; end if;
      update public.products set
        name = coalesce(c->>'name', name), description = coalesce(c->>'description', description),
        size = coalesce(c->>'size', size), condition = coalesce(c->>'condition', condition),
        style = coalesce(c->>'style', style), item_type = coalesce(c->>'item_type', item_type),
        photos = case when c ? 'photos' then array(select jsonb_array_elements_text(c->'photos')) else photos end,
        price = coalesce((c->>'price')::numeric, price),
        pending_changes = null, review_note = ''
      where id = pr.id;
    else
      update public.products set pending_changes = null, review_note = note where id = pr.id;
    end if;
  else
    raise exception 'Nothing is waiting for review on this piece';
  end if;
  perform public.finds_log('product', pr.shop_id, pr.id, '“' || pr.name || '” ' || case when p_decision = 'approve' then 'approved' else 'rejected' end
    || case when note <> '' then ': ' || note else '' end);
end $$;
revoke all on function public.admin_review_product(text,text,text) from public, anon, authenticated;
grant execute on function public.admin_review_product(text,text,text) to authenticated;

create function public.admin_save_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  update public.finds_order_settings set
    expiry_hours = coalesce((p->>'expiry_hours')::int, expiry_hours),
    protection_days = coalesce((p->>'protection_days')::int, protection_days),
    presumed_delivery_buffer_days = coalesce((p->>'presumed_delivery_buffer_days')::int, presumed_delivery_buffer_days),
    cancel_request_escalate_hours = coalesce((p->>'cancel_request_escalate_hours')::int, cancel_request_escalate_hours),
    preparing_overdue_days = coalesce((p->>'preparing_overdue_days')::int, preparing_overdue_days),
    max_active_orders_per_phone = coalesce((p->>'max_active_orders_per_phone')::int, max_active_orders_per_phone),
    trusted_publishing_enabled = coalesce((p->>'trusted_publishing_enabled')::boolean, trusted_publishing_enabled),
    email_buyers = coalesce((p->>'email_buyers')::boolean, email_buyers),
    email_sellers = coalesce((p->>'email_sellers')::boolean, email_sellers)
  where singleton;
  perform public.finds_log('settings', null, null, 'Order and publishing settings saved');
end $$;
revoke all on function public.admin_save_settings(jsonb) from public, anon, authenticated;
grant execute on function public.admin_save_settings(jsonb) to authenticated;
grant select on public.finds_order_settings to authenticated;
alter table public.finds_order_settings enable row level security;
create policy finds_settings_read on public.finds_order_settings for select to authenticated using (true);

-- Admin can see who owns which account, for the sellers page.
create function public.admin_accounts() returns table(id uuid, email text, role text, full_name text, created_at timestamptz, last_sign_in_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  return query select p.id, u.email::text, p.role, p.full_name, p.created_at, u.last_sign_in_at
    from public.profiles p join auth.users u on u.id = p.id order by p.created_at desc;
end $$;
revoke all on function public.admin_accounts() from public, anon, authenticated;
grant execute on function public.admin_accounts() to authenticated;

-- ---------------------------------------------------------------------------
-- Public views: only published products from live shops
-- ---------------------------------------------------------------------------
create or replace view public.buyer_shops with (security_barrier = true) as
  select id, name, sort_order, description, logo, cover, instagram, delivery_times, other_cities_days, payment_note
  from public.shops where status = 'live';
create or replace view public.buyer_products with (security_barrier = true) as
  select p.id, p.shop_id, p.name, p.price, p.size, p.condition, p.style, p.item_type,
    case when p.status = 'available' then 'available' else 'sold' end as status,
    p.image, p.alternate_image, p.description, p.photos
  from public.products p join public.shops s on s.id = p.shop_id
  where p.listing_status = 'published' and s.status = 'live';
grant select on public.buyer_shops, public.buyer_products to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage: sellers can remove photos in their own shop folder only
-- ---------------------------------------------------------------------------
create policy photo_owner_delete on storage.objects for delete to authenticated using (
  bucket_id = 'product-photos' and (public.owns_finds_shop((storage.foldername(name))[1]) or public.is_finds_admin()));

commit;
