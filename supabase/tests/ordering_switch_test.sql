-- Database checks for 202612100070_ordering_switch.sql. Local or test database only:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ordering_switch_test.sql
-- One transaction, rolled back.
begin;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.fails(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then return; end;
  raise exception 'FAILED (should have been refused): %', what;
end $$;
create function pg_temp.refused_with(sql text, expected text, what text) returns void language plpgsql as $$
declare msg text;
begin
  begin execute sql; exception when others then msg := sqlerrm; end;
  if msg is null or position(expected in msg) = 0 then raise exception 'FAILED: % (got %)', what, coalesce(msg, 'no error'); end if;
end $$;
create function pg_temp.act(uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true); end $$;
create temp table t_out(k text primary key, v jsonb);
grant all on t_out to authenticated, anon;

insert into auth.users(id, email, aud, role, instance_id) values
  ('74000000-0000-4000-8000-000000000001', 'os-seller@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('74000000-0000-4000-8000-000000000003', 'os-admin@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.profiles(id, role) values ('74000000-0000-4000-8000-000000000001', 'seller'), ('74000000-0000-4000-8000-000000000003', 'admin')
  on conflict (id) do update set role = excluded.role;
insert into public.shops(id, name, owner_id, other_cities_days, status, delivery_times) values
  ('os-shop', 'OS Shop', '74000000-0000-4000-8000-000000000001', '3-5', 'live', '[]');
insert into public.products(id, shop_id, name, price, condition, listing_status, published_at, status) values
  ('os-p1', 'os-shop', 'OS One', 100, 'Good', 'published', now() - interval '2 days', 'available'),
  ('os-p2', 'os-shop', 'OS Two', 200, 'Good', 'published', now() - interval '2 days', 'available');

-- Open by default, readable by visitors
set local role anon;
select pg_temp.ok(public.finds_ordering_open(), 'open by default');
select pg_temp.fails($$select public.admin_save_settings('{"ordering_open": false}')$$, 'visitor cannot pause ordering');
reset role;

-- A seller cannot pause ordering
select pg_temp.act('74000000-0000-4000-8000-000000000001');
set local role authenticated;
select pg_temp.fails($$select public.admin_save_settings('{"ordering_open": false}')$$, 'seller cannot pause ordering');
select pg_temp.fails($$update public.finds_order_settings set ordering_open = false$$, 'seller cannot write settings directly');
reset role;
select pg_temp.ok(public.finds_ordering_open(), 'still open after refused attempts');

-- Orders work while open
insert into t_out select 'o1', public.place_finds_order('os-p1', 'Buyer One', '010 1234 0071', 'Alexandria', 'Area: Smouha, Street: 1, Building: 2', null, null, 'os-buyer@finds.invalid');
select pg_temp.ok((select v->>'orderNumber' from t_out where k = 'o1') is not null, 'order placed while open');

-- An admin pauses ordering
select pg_temp.act('74000000-0000-4000-8000-000000000003');
set local role authenticated;
select public.admin_save_settings('{"ordering_open": false}');
select pg_temp.ok(not public.finds_ordering_open(), 'admin paused ordering');
reset role;
set local role anon;
select pg_temp.ok(not public.finds_ordering_open(), 'visitors see ordering paused');
reset role;

-- Paused: no new order, the piece stays available, nothing half-written
select pg_temp.refused_with($$select public.place_finds_order('os-p2', 'Buyer Two', '010 1234 0072', 'Alexandria', 'Area: Smouha, Street: 1, Building: 2', null, null, 'os-buyer2@finds.invalid')$$,
  'FINDS:Ordering isn''t open yet', 'order refused while paused');
select pg_temp.fails($$insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, delivery_days) values ('os-p2', 'os-shop', 'OS Two', 200, 'X', '01012340073', 'Alexandria', 'x', '3-5')$$, 'direct insert refused while paused');
select pg_temp.ok((select status from public.products where id = 'os-p2') = 'available', 'piece still available after refused order');
select pg_temp.ok(not exists(select 1 from public.orders where product_id = 'os-p2'), 'no order row for refused order');

-- Existing orders are untouched and can still be tracked and cancelled
select pg_temp.ok(exists(select 1 from public.orders where order_number = (select v->>'orderNumber' from t_out where k = 'o1')), 'existing order kept');
select pg_temp.ok(public.guest_order_action((select v->>'orderNumber' from t_out where k = 'o1'), '010 1234 0071', 'cancel', null, null) is not null, 'existing order can be cancelled while paused');

-- Other settings saves leave the switch alone
select pg_temp.act('74000000-0000-4000-8000-000000000003');
set local role authenticated;
select public.admin_save_settings('{"protection_days": 5}');
select pg_temp.ok(not public.finds_ordering_open(), 'unrelated save keeps ordering paused');
select public.admin_save_settings('{"ordering_open": true}');
select pg_temp.ok(public.finds_ordering_open(), 'admin reopened ordering');
reset role;

insert into t_out select 'o2', public.place_finds_order('os-p2', 'Buyer Two', '010 1234 0072', 'Alexandria', 'Area: Smouha, Street: 1, Building: 2', null, null, 'os-buyer2@finds.invalid');
select pg_temp.ok((select v->>'orderNumber' from t_out where k = 'o2') is not null, 'order placed after reopening');

do $$ begin raise notice 'ordering_switch_test: all checks passed'; end $$;
rollback;
