-- Database checks for 202612100060_site_stats.sql. Local or test database only:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/site_stats_test.sql
-- One transaction, rolled back.
begin;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.fails(sql text, what text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then return; end;
  raise exception 'FAILED (should have been refused): %', what;
end $$;
create function pg_temp.act(uid uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(uid::text, ''), true); end $$;
create function pg_temp.ip(addr text) returns void language plpgsql as $$
begin perform set_config('request.headers', json_build_object('x-forwarded-for', addr)::text, true); end $$;
create temp table t_out(k text primary key, v jsonb);
grant all on t_out to authenticated, anon;

delete from public.site_stats_daily;
delete from public.order_request_limits where bucket = 'views';
insert into auth.users(id, email, aud, role, instance_id) values
  ('73000000-0000-4000-8000-000000000001', 'st-seller@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('73000000-0000-4000-8000-000000000002', 'st-seller2@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('73000000-0000-4000-8000-000000000003', 'st-admin@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('73000000-0000-4000-8000-000000000004', 'st-buyer@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.profiles(id, role) values ('73000000-0000-4000-8000-000000000001', 'seller'), ('73000000-0000-4000-8000-000000000002', 'seller'),
  ('73000000-0000-4000-8000-000000000003', 'admin'), ('73000000-0000-4000-8000-000000000004', 'buyer')
  on conflict (id) do update set role = excluded.role;
insert into public.shops(id, name, owner_id, other_cities_days, status, delivery_times) values
  ('st-shop', 'ST Shop', '73000000-0000-4000-8000-000000000001', '3-5', 'live', '[]'),
  ('st-other', 'ST Other', '73000000-0000-4000-8000-000000000002', '3-5', 'live', '[]'),
  ('st-hidden', 'ST Hidden', null, '3-5', 'draft', '[]');
insert into public.products(id, shop_id, name, price, condition, listing_status, published_at, status) values
  ('st-p1', 'st-shop', 'ST One', 100, 'Good', 'published', now() - interval '2 days', 'available'),
  ('st-p2', 'st-shop', 'ST Two', 200, 'Good', 'published', now() - interval '2 days', 'available'),
  ('st-draft', 'st-shop', 'ST Draft', 300, 'Good', 'draft', null, 'available'),
  ('st-o1', 'st-other', 'ST Other piece', 300, 'Good', 'published', now(), 'available');

-- Recording, as a visitor
set local role anon;
select pg_temp.act(null);
select pg_temp.ip('203.0.113.7');
select pg_temp.ok(public.record_view('visit', 'home', 'instagram.com'), 'a visit from Instagram is counted');
select pg_temp.ok(public.record_view('visit', 'product', 'WWW.Google.com'), 'the source domain is cleaned');
select pg_temp.ok(public.record_view('page', 'home', 'instagram.com'), 'a page view is counted');
select pg_temp.ok(public.record_view('page', 'home', ''), 'another page view is counted');
select pg_temp.ok(public.record_view('shop', 'st-shop', 'instagram.com'), 'a shop view is counted');
select pg_temp.ok(public.record_view('product', 'st-p1', 'instagram.com'), 'a piece view is counted');
select pg_temp.ok(public.record_view('product', 'st-p1', 'instagram.com'), 'a second piece view is counted');
select pg_temp.ok(public.record_view('product', 'st-p2', ''), 'a direct piece view is counted');
select pg_temp.ok(public.record_view('product', 'st-o1', ''), 'a view of another shop''s piece is counted');
select pg_temp.ok(not public.record_view('product', 'st-draft', ''), 'a draft piece is not counted');
select pg_temp.ok(not public.record_view('shop', 'st-hidden', ''), 'a hidden shop is not counted');
select pg_temp.ok(not public.record_view('page', 'dashboard', ''), 'pages outside the public list are not counted');
select pg_temp.ok(not public.record_view('secret', 'x', ''), 'unknown kinds are not counted');
select pg_temp.ok(not public.record_view('page', '', ''), 'an empty key is not counted');
select pg_temp.ok(public.record_view('page', 'shops', 'bad source/<script>') , 'an odd source is stored as other');
select pg_temp.fails($$select * from public.site_stats_daily$$, 'reading the counts table directly');
select pg_temp.fails($$insert into public.site_stats_daily(day, kind, key, views) values (current_date, 'page', 'home', 1000)$$, 'writing the counts table directly');
select pg_temp.fails($$select public.site_stats(30)$$, 'a visitor reading site stats');
select pg_temp.fails($$select public.shop_stats('st-shop', 30)$$, 'a visitor reading shop stats');
reset role;
select pg_temp.ok((select views from public.site_stats_daily where kind = 'product' and key = 'st-p1' and source = 'instagram.com') = 2, 'two views of a piece add up in one daily row');
select pg_temp.ok(exists(select 1 from public.site_stats_daily where kind = 'visit' and source = 'google.com'), 'www. is removed from sources');
select pg_temp.ok(exists(select 1 from public.site_stats_daily where kind = 'page' and key = 'shops' and source = 'other'), 'an unreadable source is stored as other');
select pg_temp.ok((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'site_stats_daily'
  and column_name ~ 'ip|user|account|session|agent|cookie') = 0, 'the counts table has no column for people, devices or addresses');
select pg_temp.ok(not exists(select 1 from public.order_request_limits where bucket = 'views' and key_hash like '%203.0.113.7%'), 'the abuse limit keeps only a hash of the address');

-- Abuse limit: one address can't inflate the numbers
set local role anon;
select pg_temp.ip('198.51.100.9');
do $$ begin for i in 1..120 loop perform public.record_view('product', 'st-p2', 'spam.example'); end loop; end $$;
select pg_temp.ok(not public.record_view('product', 'st-p2', 'spam.example'), 'the 121st view from one address within 15 minutes is refused');
select pg_temp.ip('198.51.100.10');
select pg_temp.ok(public.record_view('product', 'st-p2', ''), 'other addresses still count');
reset role;
select pg_temp.ok((select views from public.site_stats_daily where kind = 'product' and key = 'st-p2' and source = 'spam.example') = 120, 'refused views are not added');
delete from public.site_stats_daily where source = 'spam.example';

-- Own browsing isn't counted
set local role authenticated;
select pg_temp.act('73000000-0000-4000-8000-000000000001');
select pg_temp.ok(not public.record_view('product', 'st-p1', ''), 'a seller viewing their own piece is not counted');
select pg_temp.ok(not public.record_view('shop', 'st-shop', ''), 'a seller viewing their own shop is not counted');
select pg_temp.ok(public.record_view('product', 'st-o1', ''), 'a seller viewing another shop is counted');
select pg_temp.act('73000000-0000-4000-8000-000000000003');
select pg_temp.ok(not public.record_view('page', 'home', ''), 'admins are not counted');
select pg_temp.act('73000000-0000-4000-8000-000000000004');
select pg_temp.ok(public.record_view('shop', 'st-shop', ''), 'a signed-in buyer is counted');
reset role;

-- Orders for conversion
insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, delivery_days, status, created_at) values
  ('st-p1', 'st-shop', 'ST One', 100, 'N', '+201000000301', 'Alexandria', 'x', '1-2', 'confirmed', now()),
  ('st-o1', 'st-other', 'ST Other piece', 300, 'N', '+201000000302', 'Alexandria', 'x', '1-2', 'confirmed', now());

-- Reading: a seller sees only their own shop
set local role authenticated;
select pg_temp.act('73000000-0000-4000-8000-000000000001');
insert into t_out values ('shop', public.shop_stats('st-shop', 7));
select pg_temp.fails($$select public.shop_stats('st-other', 7)$$, 'a seller reading another shop''s stats');
select pg_temp.fails($$select public.site_stats(7)$$, 'a seller reading site-wide stats');
select pg_temp.ok(jsonb_array_length((select v from t_out where k = 'shop')->'daily') = 7, 'shop stats cover the days asked for');
select pg_temp.ok(((select v from t_out where k = 'shop')->'daily'->6->>'shop_views')::int = 2, 'today''s shop views: one visitor and one buyer');
select pg_temp.ok(((select v from t_out where k = 'shop')->'daily'->6->>'piece_views')::int = 4, 'today''s piece views exclude other shops and refused views');
select pg_temp.ok(((select v from t_out where k = 'shop')->'daily'->6->>'orders')::int = 1, 'today''s orders for this shop only');
select pg_temp.ok((select v from t_out where k = 'shop')->'pieces'->0 = '{"id":"st-p1","name":"ST One","views":2,"orders":1}'::jsonb, 'the top piece with its views and orders');
select pg_temp.ok((select v from t_out where k = 'shop')->'sources' @> '[{"source":"instagram.com","views":3},{"source":"","views":3}]', 'sources for this shop''s pages');
select pg_temp.ok(not ((select v from t_out where k = 'shop')::text ~ 'ST Other|google'), 'nothing from other shops or the site''s own visits leaks in');
select pg_temp.act('73000000-0000-4000-8000-000000000004');
select pg_temp.fails($$select public.shop_stats('st-shop', 7)$$, 'a buyer reading shop stats');
select pg_temp.fails($$select public.site_stats(7)$$, 'a buyer reading site stats');

-- Reading: admins see everything
select pg_temp.act('73000000-0000-4000-8000-000000000003');
insert into t_out values ('site', public.site_stats(30));
insert into t_out values ('admin-shop', public.shop_stats('st-other', 30));
select pg_temp.ok(jsonb_array_length((select v from t_out where k = 'site')->'daily') = 30, 'site stats cover 30 days');
select pg_temp.ok(((select v from t_out where k = 'site')->'daily'->29->>'visits')::int = 2, 'today''s visits');
select pg_temp.ok(((select v from t_out where k = 'site')->'daily'->29->>'orders')::int >= 2, 'today''s orders site-wide');
select pg_temp.ok((select v from t_out where k = 'site')->'pieces'->0->>'views' = '2', 'most-viewed pieces');
select pg_temp.ok((select v from t_out where k = 'site')->'shops'->0->>'id' = 'st-shop', 'most-viewed shops');
select pg_temp.ok((select v from t_out where k = 'site')->'sources' @> '[{"source":"instagram.com","visits":1},{"source":"google.com","visits":1}]', 'where visits came from');
select pg_temp.ok((select v from t_out where k = 'site')->'pages'->0->>'page' = 'home', 'most-viewed pages');
select pg_temp.ok(((select v from t_out where k = 'admin-shop')->'daily'->29->>'piece_views')::int = 2, 'an admin reads any shop''s stats');
select pg_temp.ok(public.shop_stats('st-shop', 9999)->>'days' = '365', 'the range is capped at a year');
reset role;

rollback;
\echo 'site_stats_test: all checks passed'
