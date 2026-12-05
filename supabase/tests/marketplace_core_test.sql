-- Synthetic database checks for 202612030006_marketplace_core.sql.
-- Run against a local or test database only:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/marketplace_core_test.sql
-- Everything runs in one transaction and is rolled back, even on success.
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

insert into public.finds_order_settings(singleton, expiry_hours) values (true, 48) on conflict do nothing;
insert into auth.users(id, email, aud, role, instance_id) values
  ('70000000-0000-4000-8000-000000000001', 't-seller-one@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('70000000-0000-4000-8000-000000000002', 't-seller-two@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('70000000-0000-4000-8000-000000000003', 't-admin@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into auth.users(id, email, aud, role, instance_id, raw_user_meta_data) values
  ('70000000-0000-4000-8000-000000000004', 't-buyer-one@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', '{"finds_signup":"buyer","full_name":"Buyer One"}'),
  ('70000000-0000-4000-8000-000000000005', 't-buyer-two@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', '{"finds_signup":"buyer"}');
insert into public.profiles(id, role) values
  ('70000000-0000-4000-8000-000000000001', 'seller'), ('70000000-0000-4000-8000-000000000002', 'seller'),
  ('70000000-0000-4000-8000-000000000003', 'admin');
select pg_temp.ok((select role from public.profiles where id = '70000000-0000-4000-8000-000000000004') = 'buyer', 'buyer sign-up creates a buyer profile');
select pg_temp.ok((select full_name from public.profiles where id = '70000000-0000-4000-8000-000000000004') = 'Buyer One', 'buyer name copied');
select pg_temp.ok(not exists (select 1 from public.profiles where id = '70000000-0000-4000-8000-000000000001' and role = 'buyer'), 'invited accounts are not buyers');

insert into public.shops(id, name, owner_id, other_cities_days, status, commission_live_at, delivery_times) values
  ('t-one', 'Test One', '70000000-0000-4000-8000-000000000001', '3-5', 'live', now() - interval '20 days', '[{"city":"Alexandria","days":"1-2"}]'),
  ('t-two', 'Test Two', '70000000-0000-4000-8000-000000000002', '3-5', 'live', now(), '[]');
select pg_temp.ok((select status from public.shops where id = 't-one') = 'live', 'shop inserted live');

-- Storage files the dashboard would have uploaded.
insert into storage.objects(bucket_id, name) select 'product-photos', x from unnest(array['t-one/a1.webp','t-one/a2.webp','t-two/f.webp','t-two/abc.webp']) x;
insert into storage.objects(bucket_id, name) select 'product-photos', 't-one/p' || g || '.webp' from generate_series(2, 9) g;
create temp table t_ids(k text primary key, v text);
grant all on t_ids to authenticated;

-- ---------- Seller product pipeline ----------
set local role authenticated;
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select pg_temp.fails($$insert into public.products(id, shop_id, name, price) values ('x', 't-one', 'x', 1)$$, 'seller direct insert');
select pg_temp.fails($$update public.shops set sort_order = 1 where id = 't-one'$$, 'seller direct shop update');
select pg_temp.fails($$select public.seller_save_product('{"shop_id":"t-two","name":"Not mine","price":10,"condition":"Good"}')$$, 'seller saving into another shop');
select pg_temp.fails($$select public.seller_save_product('{"shop_id":"t-one","name":"Bad photo","price":10,"condition":"Good","photos":["https://evil.example/x.webp"]}')$$, 'outside photo URL');
select pg_temp.fails($$select public.seller_save_product('{"shop_id":"t-one","name":"Other folder","price":10,"condition":"Good","photos":["http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-two/abc.webp"]}')$$, 'photo from another shop folder');
select pg_temp.fails($$select public.seller_save_product('{"shop_id":"t-one","name":"Missing file","price":10,"condition":"Good","photos":["http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-one/nothere.webp"]}')$$, 'photo URL with no uploaded file');
select pg_temp.fails($$select public.seller_save_product('{"shop_id":"t-one","name":"Foreign host","price":10,"condition":"Good","photos":["https://someone-else.supabase.co/storage/v1/object/public/product-photos/t-one/a1.webp"]}')$$, 'photo hosted on another Supabase project');
select pg_temp.ok((select count(*) from storage.objects where bucket_id = 'product-photos' and name like 't-one/%') > 0, 'seller can see own shop photos');
select pg_temp.ok(not exists (select 1 from storage.objects where bucket_id = 'product-photos' and name like 't-two/%'), 'seller cannot list another shop''s photos');
select pg_temp.fails($$select public.seller_save_product('{"shop_id":"t-one","name":"No photo","price":10,"condition":"Good","size":"M","item_type":"Tops","submit":true}')$$, 'submit without photo');
insert into t_ids select 'p1', public.seller_save_product('{"shop_id":"t-one","name":"Linen shirt","description":"Soft linen","price":500,"size":"M","condition":"Like new","style":"Old Money","item_type":"Shirts","photos":["http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-one/a1.webp","http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-one/a2.webp"],"submit":true}');
insert into t_ids select 'draft', public.seller_save_product('{"shop_id":"t-one","name":"Draft piece","price":100,"condition":"Good"}');
select pg_temp.ok((select listing_status from public.products where id = (select v from t_ids where k = 'p1')) = 'published', 'a new shop''s piece publishes straight away');
select pg_temp.ok((select image from public.products where id = (select v from t_ids where k = 'p1')) like '%/t-one/a1.webp', 'image follows first photo');
select pg_temp.ok(exists (select 1 from public.buyer_products where id = (select v from t_ids where k = 'p1') and description = 'Soft linen'), 'published piece is public at once');
select pg_temp.ok(not exists (select 1 from pg_proc where proname in ('admin_review_product','finds_notify_product')), 'the review queue is gone');
select pg_temp.ok(not exists (select 1 from public.finds_notifications where kind like 'product_%' and created_at > now() - interval '1 minute'), 'publishing sends no review notifications');
select pg_temp.act('70000000-0000-4000-8000-000000000002');
select pg_temp.ok(not exists (select 1 from public.products where shop_id = 't-one'), 'seller two cannot read seller one products');
select pg_temp.fails($$select public.seller_product_action((select v from t_ids where k = 'draft'), 'delete')$$, 'seller two deleting seller one draft');
select pg_temp.fails($$select public.seller_product_action((select v from t_ids where k = 'p1'), 'archive')$$, 'seller two archiving seller one piece');
select pg_temp.fails($$select public.seller_product_action((select v from t_ids where k = 'p1'), 'mark_sold')$$, 'seller two marking seller one piece sold');
select pg_temp.fails($$select public.seller_save_product(jsonb_build_object('id', (select v from t_ids where k = 'p1'), 'name', 'Hijacked', 'price', 1, 'condition', 'Good'))$$, 'seller two editing seller one piece');
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select public.seller_product_action((select v from t_ids where k = 'draft'), 'delete');
select pg_temp.ok(not exists (select 1 from public.products where id = (select v from t_ids where k = 'draft')), 'draft deleted');

-- Edits to a live piece apply immediately, price rises included.
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select public.seller_save_product(jsonb_build_object('id', (select v from t_ids where k = 'p1'), 'name', 'Renamed shirt', 'description', 'Soft linen', 'price', 450, 'size', 'M', 'condition', 'Like new', 'style', 'Old Money', 'item_type', 'Shirts',
  'photos', jsonb_build_array('http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-one/a1.webp')));
select pg_temp.ok((select name = 'Renamed shirt' and price = 450 from public.buyer_products where id = (select v from t_ids where k = 'p1')), 'live edit and price drop apply immediately');
select public.seller_save_product(jsonb_build_object('id', (select v from t_ids where k = 'p1'), 'name', 'Renamed shirt', 'description', 'Soft linen', 'price', 500, 'size', 'M', 'condition', 'Like new', 'style', 'Old Money', 'item_type', 'Shirts',
  'photos', jsonb_build_array('http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-one/a1.webp')));
select pg_temp.ok((select price from public.buyer_products where id = (select v from t_ids where k = 'p1')) = 500, 'a price rise applies immediately too');
select public.seller_save_product(jsonb_build_object('id', (select v from t_ids where k = 'p1'), 'name', 'Renamed shirt', 'description', 'Soft linen', 'price', 450, 'size', 'M', 'condition', 'Like new', 'style', 'Old Money', 'item_type', 'Shirts',
  'photos', jsonb_build_array('http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-one/a1.webp')));
select pg_temp.ok((select name || cardinality(photos) || coalesce(pending_changes::text, 'none') from public.products where id = (select v from t_ids where k = 'p1')) = 'Renamed shirt1none', 'nothing is held back as pending');
select public.seller_product_action((select v from t_ids where k = 'p1'), 'archive');
select pg_temp.ok(not exists (select 1 from public.buyer_products where id = (select v from t_ids where k = 'p1')), 'archiving takes the piece down at once');
select public.seller_product_action((select v from t_ids where k = 'p1'), 'unarchive');
select pg_temp.ok(exists (select 1 from public.buyer_products where id = (select v from t_ids where k = 'p1')), 'restoring puts it back at once');

-- A product for the free shop and a few more for lifecycle paths.
select pg_temp.act('70000000-0000-4000-8000-000000000003');
insert into t_ids select 'free', public.seller_save_product('{"shop_id":"t-two","name":"Free period piece","price":300,"size":"S","condition":"Good","item_type":"Tops","photos":["http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-two/f.webp"],"submit":true}');
insert into t_ids select 'p' || g, public.seller_save_product(jsonb_build_object('shop_id', 't-one', 'name', 'Piece ' || g, 'price', 100 * g, 'size', 'L', 'condition', 'Good', 'item_type', 'Tops',
  'photos', jsonb_build_array('http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-one/p' || g || '.webp'), 'submit', true)) from generate_series(2, 9) g;
select pg_temp.ok((select count(*) from public.buyer_products where shop_id in ('t-one','t-two')) = 10, 'admin-saved products publish directly');

-- ---------- Placing orders ----------
reset role;
select pg_temp.fails($$select public.place_finds_order((select v from t_ids where k = 'p1'), 'Buyer', '12345', 'Alexandria', 'Street 1, building 2', null, null, 'guest@finds.invalid')$$, 'non-Egyptian phone');
insert into t_ids select 'o1', public.place_finds_order((select v from t_ids where k = 'p1'), 'Buyer One', '010 1234 0001', 'Alexandria', 'Area: Smouha, Street: 1, Building: 2', null, '70000000-0000-4000-8000-000000000004')->>'orderNumber';
select pg_temp.ok((select phone from public.orders where order_number = (select v from t_ids where k = 'o1')) = '+201012340001', 'phone normalised');
select pg_temp.ok((select buyer_email from public.orders where order_number = (select v from t_ids where k = 'o1')) = 't-buyer-one@finds.invalid', 'signed-in buyer email taken from the account');
select pg_temp.ok((select string_agg(recipient || ':' || kind || ':' || to_email, ',' order by id) from public.finds_emails where order_id = (select id from public.orders where order_number = (select v from t_ids where k = 'o1')))
  = 'buyer:placed:t-buyer-one@finds.invalid', 'placing emails the buyer only');
select pg_temp.ok((select string_agg(distinct n.kind || ':' || coalesce(p.role, '?'), ',') from public.finds_notifications n left join public.profiles p on p.id = n.user_id
  where n.link like '%' || (select v from t_ids where k = 'o1')) = 'order_new:admin,order_new:seller', 'placing notifies the seller and admins in the dashboard, not the buyer');
select pg_temp.ok((select count(*) from public.finds_notifications where user_id = '70000000-0000-4000-8000-000000000004' and link like '%' || (select v from t_ids where k = 'o1')) = 0, 'no in-app confirmation for the buyer');
select pg_temp.ok((select body from public.finds_notifications where user_id = '70000000-0000-4000-8000-000000000001' and kind = 'order_new' and link = '#/dashboard/orders/' || (select v from t_ids where k = 'o1')) like '%Buyer One%+201012340001%Alexandria%', 'seller notification carries the buyer details and opens the order');
select pg_temp.ok((select delivery_days from public.orders where order_number = (select v from t_ids where k = 'o1')) = '1-2', 'city delivery days');
select pg_temp.ok((select status from public.orders where order_number = (select v from t_ids where k = 'o1')) = 'confirmed', 'orders start confirmed');
select pg_temp.fails($$select public.place_finds_order((select v from t_ids where k = 'p1'), 'Someone', '01198765432', 'Cairo', 'Street 1, building 2', null, null, 'guest@finds.invalid')$$, 'second order on a reserved piece');
select pg_temp.fails($$select public.place_finds_order((select v from t_ids where k = 'p2'), 'No Email', '01012349999', 'Cairo', 'Street 1, building 2', null)$$, 'guest order without an email');
select pg_temp.fails($$select public.place_finds_order((select v from t_ids where k = 'p2'), 'Bad Email', '01012349999', 'Cairo', 'Street 1, building 2', null, null, 'not-an-email')$$, 'guest order with an invalid email');
insert into t_ids select 'o2', public.place_finds_order((select v from t_ids where k = 'p2'), 'Buyer One', '+201012340001', 'Cairo', 'Street 1, building 2', null, null, 'guest@finds.invalid')->>'orderNumber';
select pg_temp.fails($$select public.place_finds_order((select v from t_ids where k = 'p3'), 'Buyer One', '00201012340001', 'Cairo', 'Street 1, building 2', null, null, 'guest@finds.invalid')$$, 'third active order on one phone');
select pg_temp.ok((select status from public.products where id = (select v from t_ids where k = 'p3')) = 'available', 'refused order leaves piece available');

-- Guest tracking and instant cancel.
select pg_temp.ok(public.track_finds_order((select v from t_ids where k = 'o2'), '01012340001')->>'status' = 'confirmed', 'track with local phone format');
select pg_temp.ok(public.track_finds_order((select v from t_ids where k = 'o2'), '01099999999') is null, 'track with wrong phone');
select pg_temp.ok(public.track_finds_order((select v from t_ids where k = 'o2'), '01012340001')->'actions' ? 'cancel', 'cancel offered while confirmed');
select public.guest_order_action((select v from t_ids where k = 'o2'), '01012340001', 'cancel');
select pg_temp.ok((select status || cancel_reason from public.orders where order_number = (select v from t_ids where k = 'o2')) = 'cancelledbuyer_cancelled', 'buyer instant cancel');
select pg_temp.ok((select status from public.products where id = (select v from t_ids where k = 'p2')) = 'available', 'cancelled piece relisted');
select pg_temp.ok((select string_agg(recipient || ':' || kind, ',' order by id) from public.finds_emails where order_id = (select id from public.orders where order_number = (select v from t_ids where k = 'o2')))
  = 'buyer:placed,buyer:cancelled,seller:cancelled', 'buyer cancel emails buyer and seller');

-- ---------- Visibility between roles ----------
set local role authenticated;
select pg_temp.act('70000000-0000-4000-8000-000000000002');
select pg_temp.ok(not exists (select 1 from public.orders where shop_id = 't-one'), 'seller two cannot read seller one orders');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'o1')), 'prepare')$$, 'seller two acting on seller one order');
select pg_temp.act('70000000-0000-4000-8000-000000000005');
select pg_temp.ok(jsonb_array_length(public.buyer_orders()) = 0, 'other buyer sees no orders');
select pg_temp.ok(not exists (select 1 from public.orders), 'other buyer reads no order rows');
select pg_temp.fails($$select public.buyer_order_action((select v from t_ids where k = 'o1'), 'cancel')$$, 'other buyer cancelling');
select pg_temp.act('70000000-0000-4000-8000-000000000004');
select pg_temp.ok(jsonb_array_length(public.buyer_orders()) = 1, 'buyer sees own order');
select pg_temp.fails($$update public.profiles set role = 'admin' where id = auth.uid()$$, 'buyer promoting themselves');
select pg_temp.fails($$select public.seller_save_product('{"shop_id":"t-one","name":"x","price":1,"condition":"Good"}')$$, 'buyer saving a product');
select pg_temp.fails($$select public.admin_save_shop('t-one', 'suspended', 'new', 1)$$, 'buyer changing shop status');

-- Saved addresses are private.
insert into public.buyer_addresses(label, city, area, street, building) values ('Home', 'Alexandria', 'Smouha', 'Street 1', 'Building 2');
select pg_temp.fails($$insert into public.buyer_addresses(user_id, city, area, street, building) values ('70000000-0000-4000-8000-000000000005', 'Cairo', 'A', 'B', 'C')$$, 'address for someone else');
select public.buyer_save_profile('Buyer One', '01012340001');
select pg_temp.ok((select phone from public.profiles where id = auth.uid()) = '+201012340001', 'buyer profile phone saved');
select pg_temp.act('70000000-0000-4000-8000-000000000005');
select pg_temp.ok(not exists (select 1 from public.buyer_addresses), 'other buyer cannot read addresses');
select pg_temp.ok(not exists (select 1 from public.profiles where id <> auth.uid()), 'buyers read only their own profile');

-- ---------- Order lifecycle with cancellation request and completion ----------
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'o1')), 'prepare');
select pg_temp.fails($$select public.seller_save_product(jsonb_build_object('id', (select v from t_ids where k = 'p1'), 'name', 'Renamed shirt', 'price', 100, 'size', 'M', 'condition', 'Like new', 'item_type', 'Shirts', 'photos', jsonb_build_array('http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-one/a1.webp')))$$, 'price change during an active order');
select pg_temp.fails($$select public.seller_product_action((select v from t_ids where k = 'p1'), 'mark_sold')$$, 'sold elsewhere during an order');
select pg_temp.act('70000000-0000-4000-8000-000000000004');
select public.buyer_order_action((select v from t_ids where k = 'o1'), 'request_cancel', null, 'Changed my mind');
select pg_temp.fails($$select public.buyer_order_action((select v from t_ids where k = 'o1'), 'request_cancel')$$, 'second cancellation request');
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'o1')), 'ship')$$, 'shipping with an open request');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'o1')), 'decline_cancel')$$, 'decline without a reason');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'o1')), 'decline_cancel', 'Already packed and paid');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'o1')), 'ship', null, null, null, 'Bosta', 'AWB 123');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'o1')), 'complete')$$, 'seller completing an order');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'o1')), 'deliver');
select pg_temp.ok((select protection_ends_at between now() + interval '71 hours' and now() + interval '73 hours' from public.orders where order_number = (select v from t_ids where k = 'o1')), 'protection period starts at delivery');
select pg_temp.ok(not exists (select 1 from public.finds_commissions where shop_id = 't-one'), 'no commission at delivered');
select pg_temp.ok((select status from public.buyer_products where id = (select v from t_ids where k = 'p1')) = 'sold', 'reserved piece shows sold publicly');
select pg_temp.act('70000000-0000-4000-8000-000000000004');
select pg_temp.ok(public.buyer_order_action((select v from t_ids where k = 'o1'), 'confirm')->>'status' = 'completed', 'buyer confirms receipt');
reset role;
select pg_temp.ok((select rate = 0.1 and amount = 45 and order_id is not null from public.finds_commissions where shop_id = 't-one'), '10% commission on order price after free period');
select pg_temp.ok((select completed_via from public.orders where order_number = (select v from t_ids where k = 'o1')) = 'buyer', 'completed by buyer');
select pg_temp.ok((select string_agg(recipient || ':' || kind, ',' order by id) from public.finds_emails where order_id = (select id from public.orders where order_number = (select v from t_ids where k = 'o1')))
  = 'buyer:placed,buyer:accepted,seller:cancel_request,buyer:cancel_declined,buyer:shipped,buyer:delivered', 'each step emails the right person once');
select pg_temp.ok((select status from public.products where id = (select v from t_ids where k = 'p1')) = 'sold', 'completed piece sold');

-- Free period: order in a shop that went live today.
insert into t_ids select 'of', public.place_finds_order((select v from t_ids where k = 'free'), 'Buyer Two', '01512340002', 'Cairo', 'Street 1, building 2', null, null, 'guest@finds.invalid')->>'orderNumber';
select public.finds_set_order_status(id, 'shipped', 'Seller') from public.orders where order_number = (select v from t_ids where k = 'of');
select public.guest_order_action((select v from t_ids where k = 'of'), '01512340002', 'confirm');
select pg_temp.ok((select rate = 0 and amount = 0 from public.finds_commissions where shop_id = 't-two'), 'free period commission is zero');

-- ---------- Timers ----------
insert into t_ids select 'ot', public.place_finds_order((select v from t_ids where k = 'p3'), 'Timeout', '01112340003', 'Cairo', 'Street 1, building 2', null, null, 'guest@finds.invalid')->>'orderNumber';
insert into t_ids select 'op', public.place_finds_order((select v from t_ids where k = 'p4'), 'Presumed', '01112340004', 'Cairo', 'Street 1, building 2', null, null, 'guest@finds.invalid')->>'orderNumber';
insert into t_ids select 'oa', public.place_finds_order((select v from t_ids where k = 'p5'), 'Auto', '01112340005', 'Cairo', 'Street 1, building 2', null, null, 'guest@finds.invalid')->>'orderNumber';
update public.orders set created_at = now() - interval '5 days' where order_number = (select v from t_ids where k = 'ot');
select public.finds_set_order_status(id, 'shipped', 'Seller') from public.orders where order_number = (select v from t_ids where k = 'op');
update public.orders set shipped_at = now() - interval '9 days' where order_number = (select v from t_ids where k = 'op');
select public.finds_set_order_status(id, 'shipped', 'Seller') from public.orders where order_number = (select v from t_ids where k = 'oa');
select public.finds_set_order_status(id, 'delivered', 'Seller') from public.orders where order_number = (select v from t_ids where k = 'oa');
update public.orders set protection_ends_at = now() - interval '1 minute' where order_number = (select v from t_ids where k = 'oa');
select pg_temp.ok(public.expire_finds_orders() = 3, 'timers act on three orders');
select pg_temp.ok((select status = 'confirmed' and overdue_alerted_at is not null from public.orders where order_number = (select v from t_ids where k = 'ot')), 'unshipped order is flagged, not cancelled');
select pg_temp.ok((select status from public.products where id = (select v from t_ids where k = 'p3')) = 'ordered', 'flagged order keeps the piece reserved');
select pg_temp.ok((select count(*) from public.finds_notifications where kind = 'order_overdue') = 1 + (select count(*) from public.profiles p join auth.users u on u.id = p.id where p.role = 'admin'), 'seller and admin told once about the unshipped order');
select pg_temp.ok((select status from public.orders where order_number = (select v from t_ids where k = 'op')) = 'delivered', 'presumed delivered (5 days + 3 buffer)');
select pg_temp.ok((select status || completed_via from public.orders where order_number = (select v from t_ids where k = 'oa')) = 'completedauto', 'protection expiry completes');
select pg_temp.ok((select count(*) from public.finds_commissions where shop_id = 't-one' and status <> 'Void') = 2, 'auto completion charged once');

-- ---------- Disputes, returns, seller cancellation ----------
insert into t_ids select 'od', public.place_finds_order((select v from t_ids where k = 'p6'), 'Dispute', '01212340006', 'Cairo', 'Street 1, building 2', null, null, 'guest@finds.invalid')->>'orderNumber';
select public.finds_set_order_status(id, 'shipped', 'Seller') from public.orders where order_number = (select v from t_ids where k = 'od');
select pg_temp.fails($$select public.guest_order_action((select v from t_ids where k = 'od'), '01212340006', 'report')$$, 'report without a reason');
select public.guest_order_action((select v from t_ids where k = 'od'), '01212340006', 'report', 'damaged', 'Torn sleeve');
update public.orders set protection_ends_at = now() - interval '1 day' where order_number = (select v from t_ids where k = 'od');
select public.expire_finds_orders();
select pg_temp.ok((select status from public.orders where order_number = (select v from t_ids where k = 'od')) = 'disputed', 'disputed order never auto-completes');
set local role authenticated;
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'od')), 'deliver')$$, 'seller moving a disputed order back to delivered');
-- Admins watch orders but cannot change them, by any route.
select pg_temp.act('70000000-0000-4000-8000-000000000003');
select pg_temp.ok(not exists (select 1 from pg_proc where proname in ('admin_order_action','admin_delete_test_order')), 'admin order actions no longer exist');
select pg_temp.ok(exists (select 1 from public.orders where id = (select id from public.orders where order_number = (select v from t_ids where k = 'od')) and phone = '+201212340006'), 'admin still sees the order and the buyer details');
select pg_temp.ok(exists (select 1 from public.finds_order_events where order_id = (select id from public.orders where order_number = (select v from t_ids where k = 'od'))), 'admin still sees the order timeline');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'od')), 'accept_return', 'Admin override')$$, 'admin settling a dispute through the seller action');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'od')), 'cancel', 'x', 'other')$$, 'admin cancelling an order');
select pg_temp.fails($$select public.finds_set_order_status((select id from public.orders where order_number = (select v from t_ids where k = 'od')), 'completed', 'Admin')$$, 'admin calling the internal status function');
select pg_temp.fails($$select public.finds_buyer_action((select id from public.orders where order_number = (select v from t_ids where k = 'od')), 'withdraw_report', null, null)$$, 'admin calling the internal buyer action');
select pg_temp.fails($$update public.orders set status = 'completed' where id = (select id from public.orders where order_number = (select v from t_ids where k = 'od'))$$, 'admin writing an order row');
select pg_temp.fails($$delete from public.orders where id = (select id from public.orders where order_number = (select v from t_ids where k = 'od'))$$, 'admin deleting an order');
select pg_temp.fails($$insert into public.finds_order_events(order_id, actor, message) values ((select id from public.orders where order_number = (select v from t_ids where k = 'od')), 'Admin', 'x')$$, 'admin writing the order timeline');
select pg_temp.fails($$select public.guest_order_action((select v from t_ids where k = 'od'), '01212340006', 'withdraw_report')$$, 'admin using the guest action');
select pg_temp.ok((select status from public.orders where id = (select id from public.orders where order_number = (select v from t_ids where k = 'od'))) = 'disputed', 'the order is unchanged after every admin attempt');
select pg_temp.act('70000000-0000-4000-8000-000000000002');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'od')), 'accept_return')$$, 'another seller accepting the return');
-- The seller settles it by taking the piece back.
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'od')), 'accept_return', 'Buyer returned the piece');
select pg_temp.ok((select status from public.orders where id = (select id from public.orders where order_number = (select v from t_ids where k = 'od'))) = 'returned', 'seller accepts the return');
select pg_temp.ok((select actor from public.finds_order_events where order_id = (select id from public.orders where order_number = (select v from t_ids where k = 'od')) order by id desc limit 1) = 'Seller', 'the timeline shows the seller did it');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'od')), 'accept_return')$$, 'accepting a return twice');
select pg_temp.ok((select listing_status from public.products where id = (select v from t_ids where k = 'p6')) = 'archived', 'returned piece kept off sale');
select pg_temp.ok((select resolution_note from public.orders where order_number = (select v from t_ids where k = 'od')) = 'Buyer returned the piece', 'resolution note stored');
-- A completed order reversed later still voids its commission (no website action does this any more).
reset role;
select public.finds_set_order_status((select id from public.orders where order_number = (select v from t_ids where k = 'oa')), 'returned', 'Test', 'Late return', true);
set local role authenticated;
select pg_temp.ok((select status from public.finds_commissions where order_id = (select id from public.orders where order_number = (select v from t_ids where k = 'oa'))) = 'Void', 'reversal voids commission');
select pg_temp.ok((select listing_status || status from public.products where id = (select v from t_ids where k = 'p5')) = 'publishedavailable', 'relisted after return');

reset role;
insert into t_ids select 'os', public.place_finds_order((select v from t_ids where k = 'p7'), 'Refused', '01012340007', 'Cairo', 'Street 1, building 2', null, null, 'guest@finds.invalid')->>'orderNumber';
set local role authenticated;
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'os')), 'ship');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'os')), 'cancel', null, 'other')$$, 'other reason needs a note');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_ids where k = 'os')), 'cancel', null, 'buyer_refused_delivery');
select pg_temp.ok((select listing_status from public.products where id = (select v from t_ids where k = 'p7')) = 'archived', 'post-shipping cancel keeps piece off sale by default');
select pg_temp.fails($$select public.seller_product_action((select v from t_ids where k = 'p7'), 'delete')$$, 'deleting a piece with orders');
select public.seller_product_action((select v from t_ids where k = 'p7'), 'unarchive');
select public.seller_product_action((select v from t_ids where k = 'p8'), 'mark_sold');
select pg_temp.ok(not exists (select 1 from public.finds_commissions where product_id = (select v from t_ids where k = 'p8')), 'sold elsewhere has no commission');
select public.seller_product_action((select v from t_ids where k = 'p8'), 'mark_available');
select pg_temp.ok(exists (select 1 from public.finds_order_events e join public.orders o on o.id = e.order_id where o.order_number = (select v from t_ids where k = 'os')), 'seller reads own order timeline');
select pg_temp.ok(exists (select 1 from public.finds_activity where shop_id = 't-one'), 'seller reads own activity');
select pg_temp.ok(not exists (select 1 from public.finds_activity where shop_id = 't-two'), 'seller cannot read other shop activity');

-- ---------- Shop status ----------
select pg_temp.act('70000000-0000-4000-8000-000000000003');
select public.admin_save_shop('t-one', 'suspended', 'new', 5);
select pg_temp.ok(not exists (select 1 from public.buyer_products where shop_id = 't-one') and not exists (select 1 from public.buyer_shops where id = 't-one'), 'suspended shop hidden');
reset role;
insert into public.shops(id, name, other_cities_days) values ('t-new', 'Brand new', '2');
select pg_temp.ok((select status from public.shops where id = 't-new') = 'draft' and not exists (select 1 from public.buyer_shops where id = 't-new'), 'new shops start as hidden drafts');
set local role authenticated;
select pg_temp.act('70000000-0000-4000-8000-000000000003');
select public.admin_save_shop('t-new', 'live', 'new', 10);
select pg_temp.ok((select commission_live_at is not null from public.shops where id = 't-new'), 'going live starts the commission clock');

-- ---------- Commission payments ----------
reset role;
set local role authenticated;
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select pg_temp.fails($$update public.finds_commissions set amount = 0$$, 'seller editing the ledger');
select pg_temp.fails($$select public.finds_set_commission_terms('t-one', now(), 100)$$, 'seller changing commission terms');
select pg_temp.ok((select balance from public.finds_commission_balances() where shop_id = 't-one') = 45, 'balance is the unvoided commission');
select public.finds_payment_sent('t-one', 'IP-1');
select pg_temp.fails($$select public.finds_payment_sent('t-one', 'IP-2')$$, 'second pending payment');
select pg_temp.fails($$select public.finds_payment_received((select id from public.finds_commission_payments where shop_id = 't-one'))$$, 'seller confirming own payment');
select pg_temp.act('70000000-0000-4000-8000-000000000003');
select public.finds_payment_received((select id from public.finds_commission_payments where shop_id = 't-one'));
select pg_temp.ok((select count(*) from public.finds_commissions where shop_id = 't-one' and status = 'Paid') = 1, 'payment marks commission paid');
-- A paid sale later returned becomes a credit, not a deleted record.
reset role;
select public.finds_set_order_status((select id from public.orders where order_number = (select v from t_ids where k = 'o1')), 'returned', 'Test', 'Returned after payment', false);
set local role authenticated;
select pg_temp.act('70000000-0000-4000-8000-000000000003');
select pg_temp.ok((select balance from public.finds_commission_balances() where shop_id = 't-one') = -45, 'reversal after payment becomes a credit');

-- ---------- Anonymous access ----------
reset role;
set local role anon;
select pg_temp.fails($$select public.place_finds_order('x', 'x', '01012345678', 'Cairo', 'Street 1 building 2', null)$$, 'anon calling place_finds_order directly');
select pg_temp.fails($$select public.guest_order_action('FN-00001', '01012345678', 'cancel')$$, 'anon calling guest actions directly');
select pg_temp.fails($$select public.seller_save_product('{}')$$, 'anon saving products');
select pg_temp.fails($$select * from public.buyer_addresses$$, 'anon reading addresses');
select pg_temp.ok(not exists (select 1 from storage.objects where bucket_id = 'product-photos'), 'anon cannot list the photo bucket');
select pg_temp.ok((select count(*) from public.buyer_products) > 0, 'anon reads public catalogue');

reset role;

-- ---------- Order emails ----------
select public.expire_finds_orders();
select pg_temp.ok((select count(*) from public.finds_notifications where kind = 'order_overdue') = 1 + (select count(*) from public.profiles p join auth.users u on u.id = p.id where p.role = 'admin'), 'overdue alert is not repeated');
set local role authenticated;
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select pg_temp.ok((select count(*) from public.finds_emails) = 0, 'sellers cannot read the email log');
select pg_temp.act('70000000-0000-4000-8000-000000000004');
select pg_temp.ok((select count(*) from public.finds_emails) = 0, 'buyers cannot read the email log');
select pg_temp.fails($$select public.finds_claim_emails(5)$$, 'signed-in user claiming emails');
select pg_temp.act('70000000-0000-4000-8000-000000000003');
select pg_temp.ok((select count(*) from public.finds_emails) > 10, 'admin reads the email log');
reset role;
set local role anon;
select pg_temp.fails($$select * from public.finds_emails$$, 'anon reading the email log');
reset role;
set local role service_role;
create temp table t_claim as select public.finds_claim_emails(50) j;
select pg_temp.ok((select jsonb_array_length(j) from t_claim) = 50 or (select count(*) from public.finds_emails where status = 'pending') = 0, 'sender claims a batch');
select pg_temp.ok((select j->0->'order'->>'number' like 'FN-%' and j->0->'order'->>'shop' is not null from t_claim), 'claimed email carries order details');
select pg_temp.ok((select count(*) from public.finds_emails where status = 'sending') = (select jsonb_array_length(j) from t_claim), 'claimed emails are locked');
select public.finds_email_result(((select j->0->>'id' from t_claim))::bigint, true);
select public.finds_email_result(((select j->1->>'id' from t_claim))::bigint, false, 'Email service answered 400', true);
select public.finds_email_result(((select j->2->>'id' from t_claim))::bigint, false, 'timeout');
select pg_temp.ok((select status from public.finds_emails where id = (select j->0->>'id' from t_claim)::bigint) = 'sent', 'sent email recorded');
select pg_temp.ok((select status from public.finds_emails where id = (select j->1->>'id' from t_claim)::bigint) = 'failed', 'permanent failure recorded');
select pg_temp.ok((select status from public.finds_emails where id = (select j->2->>'id' from t_claim)::bigint) = 'pending', 'temporary failure retried');
reset role;
update public.finds_emails set created_at = now() - interval '2 days' where id = (select j->2->>'id' from t_claim)::bigint;
set local role service_role;
select public.finds_claim_emails(1);
reset role;
select pg_temp.ok((select status from public.finds_emails where id = (select j->2->>'id' from t_claim)::bigint) = 'skipped', 'stale emails are dropped, not sent late');
update public.shops set status = 'live' where id = 't-one';
update public.finds_order_settings set email_buyers = false, email_sellers = false;
insert into t_ids select 'oe', public.place_finds_order((select pr.id from public.products pr join public.shops sh on sh.id = pr.shop_id where pr.status = 'available' and pr.listing_status = 'published' and sh.status = 'live' limit 1), 'Quiet', '01012348888', 'Cairo', 'Street 1, building 2', null, null, 'quiet@finds.invalid')->>'orderNumber';
select pg_temp.ok(not exists (select 1 from public.finds_emails e join public.orders o on o.id = e.order_id where o.order_number = (select v from t_ids where k = 'oe')), 'emails can be switched off in settings');

-- ---------- Repeated submissions ----------
update public.shops set status = 'live' where id = 't-two';
insert into public.products(id, shop_id, name, price, condition, status, listing_status, photos)
  values ('t-retry-piece', 't-two', 'Retry piece', 250, 'Good', 'available', 'published', array['http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-two/f.webp']);
insert into t_ids values ('free2', 't-retry-piece');
insert into t_ids select 'rk', public.place_finds_order((select v from t_ids where k = 'free2'), 'Retry', '01012347777', 'Cairo', 'Street 1, building 2', null, null, 'retry@finds.invalid', 'key-0000-1111-2222-3333')->>'orderNumber';
select pg_temp.ok(public.place_finds_order((select v from t_ids where k = 'free2'), 'Retry', '01012347777', 'Cairo', 'Street 1, building 2', null, null, 'retry@finds.invalid', 'key-0000-1111-2222-3333')->>'orderNumber' = (select v from t_ids where k = 'rk'), 'same submission returns the same order');
select pg_temp.ok((select count(*) from public.orders where request_key = 'key-0000-1111-2222-3333') = 1, 'repeated submission creates one order');
select pg_temp.fails($$select public.place_finds_order((select v from t_ids where k = 'free2'), 'Other', '01012346666', 'Cairo', 'Street 1, building 2', null, null, 'other@finds.invalid', 'key-9999-1111-2222-3333')$$, 'a new submission for a reserved piece is refused');
select pg_temp.fails($$select public.place_finds_order((select v from t_ids where k = 'p1'), 'Retry', '01012347777', 'Cairo', 'Street 1, building 2', null, null, 'retry@finds.invalid', 'key-0000-1111-2222-3333')$$, 'a key reused for another piece is refused');

-- ---------- Notifications ----------
select pg_temp.ok((select count(*) from public.finds_notifications n where n.user_id = '70000000-0000-4000-8000-000000000001' and n.kind = 'order_new') >= 3, 'seller notified of each new order');
select pg_temp.ok(not exists (select 1 from public.finds_notifications where user_id = '70000000-0000-4000-8000-000000000004' and kind = 'order_confirmed'), 'registered buyer gets the order confirmation by email, not in the site');
select pg_temp.ok(exists (select 1 from public.finds_notifications where user_id = '70000000-0000-4000-8000-000000000004' and kind = 'order_shipped' and title like '%in transit%'), 'registered buyer notified when in transit');
select pg_temp.ok(exists (select 1 from public.finds_notifications where user_id = '70000000-0000-4000-8000-000000000003' and kind = 'order_disputed'), 'admin notified of a dispute');
select pg_temp.ok(not exists (select 1 from public.finds_notifications where user_id in ('70000000-0000-4000-8000-000000000001','70000000-0000-4000-8000-000000000003') and kind in ('review','review_approved','review_rejected')), 'no review notifications for sellers or admins');
select pg_temp.ok(not exists (select 1 from public.finds_emails where recipient = 'seller' and kind = 'new_order' and order_id in (select id from public.orders where order_number in (select v from t_ids))), 'sellers never get a new-order email');
select pg_temp.ok(not exists (select 1 from public.finds_emails e join public.profiles p on p.id in (select id from auth.users where email = e.to_email) where p.role = 'admin' and e.order_id in (select id from public.orders where order_number in (select v from t_ids))), 'admins never get order emails');
select pg_temp.ok(not exists (select order_id from public.finds_emails where kind = 'placed' and order_id in (select id from public.orders where order_number in (select v from t_ids)) group by order_id having count(*) > 1), 'never more than one confirmation email per order');
select pg_temp.ok(exists (select 1 from public.finds_notifications where user_id = '70000000-0000-4000-8000-000000000003' and kind = 'payment_sent'), 'admin notified of a reported payment');
select pg_temp.ok(exists (select 1 from public.finds_notifications where user_id = '70000000-0000-4000-8000-000000000001' and kind = 'payment_received'), 'seller notified the payment arrived');
select pg_temp.ok(not exists (select 1 from public.finds_notifications where user_id = '70000000-0000-4000-8000-000000000002' and title like '%' || (select v from t_ids where k = 'o1') || '%'), 'other sellers get nothing about this shop');
set local role authenticated;
select pg_temp.act('70000000-0000-4000-8000-000000000002');
select pg_temp.ok((select count(*) from public.finds_notifications where user_id <> '70000000-0000-4000-8000-000000000002') = 0, 'users only read their own notifications');
select pg_temp.fails($$insert into public.finds_notifications(user_id, kind, title) values ('70000000-0000-4000-8000-000000000001', 'x', 'fake')$$, 'users cannot write notifications');
select pg_temp.fails($$update public.finds_notifications set title = 'x'$$, 'users cannot edit notifications');
select pg_temp.act('70000000-0000-4000-8000-000000000001');
select pg_temp.ok(public.mark_notifications_read(array[(select min(id) from public.finds_notifications)]) = 1, 'mark one read');
select pg_temp.ok(public.mark_notifications_read() > 0, 'mark all read');
select pg_temp.ok(not exists (select 1 from public.finds_notifications where read_at is null), 'nothing left unread');
select pg_temp.act('70000000-0000-4000-8000-000000000002');
select pg_temp.ok(public.mark_notifications_read() >= 0, 'marking runs for any user');
reset role;
select pg_temp.ok(exists (select 1 from public.finds_notifications where user_id = '70000000-0000-4000-8000-000000000003' and read_at is null), 'reading never touches other users');
set local role anon;
select pg_temp.fails($$select * from public.finds_notifications$$, 'anon reading notifications');
reset role;

-- ---------- Imports ----------
insert into storage.objects(bucket_id, name) values ('product-photos', 't-two/imp-aaa.webp'), ('product-photos', 't-two/imp-bbb.webp');
set local role authenticated;
select pg_temp.act('70000000-0000-4000-8000-000000000002');
select pg_temp.fails($$select public.admin_import_product('t-two', '{"import_ref":"ig:A1","name":"x","price":100,"condition":"Good","photos":[]}')$$, 'seller cannot import');
select pg_temp.act('70000000-0000-4000-8000-000000000003');
create temp table t_imp as select public.admin_import_product('t-two', jsonb_build_object('import_ref', 'ig:A1', 'import_hash', repeat('a', 64), 'name', 'Imported skirt',
  'price', 450, 'size', 'M', 'condition', 'Like new', 'item_type', 'Skirts', 'import_notes', 'Price read from the caption',
  'photos', jsonb_build_array('http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-two/imp-aaa.webp'))) j;
select pg_temp.ok((select j->>'result' from t_imp) = 'created', 'admin imports a piece');
select pg_temp.ok((select listing_status || import_ref from public.products where id = (select j->>'id' from t_imp)) = 'publishedig:A1', 'imported piece is published straight away');
select pg_temp.ok(public.admin_import_product('t-two', jsonb_build_object('import_ref', 'ig:A1', 'name', 'Imported skirt', 'price', 450, 'condition', 'Good',
  'photos', jsonb_build_array('http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-two/imp-aaa.webp')))->>'result' = 'exists', 'same reference is not imported twice');
select pg_temp.ok(public.admin_import_product('t-two', jsonb_build_object('import_ref', 'ig:OTHER', 'import_hash', repeat('a', 64), 'name', 'Same photo', 'price', 300, 'condition', 'Good',
  'photos', jsonb_build_array('http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-two/imp-aaa.webp')))->>'result' = 'exists', 'same first photo is not imported twice');
select pg_temp.fails($$select public.admin_import_product('t-two', jsonb_build_object('import_ref', 'ig:B2', 'name', 'Bad price', 'price', 0, 'condition', 'Good', 'photos', jsonb_build_array('http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-two/imp-bbb.webp')))$$, 'import with a zero price');
select pg_temp.fails($$select public.admin_import_product('t-two', jsonb_build_object('import_ref', 'ig:B3', 'name', 'No photo', 'price', 100, 'condition', 'Good', 'photos', '[]'::jsonb))$$, 'import without photos');
select pg_temp.fails($$select public.admin_import_product('t-two', jsonb_build_object('import_ref', 'ig:B4', 'name', 'Wrong folder', 'price', 100, 'condition', 'Good', 'photos', jsonb_build_array('http://127.0.0.1:54321/storage/v1/object/public/product-photos/t-one/a1.webp')))$$, 'import with another shop photo');
select pg_temp.fails($$select public.admin_import_product('no-such-shop', '{"import_ref":"x","name":"x","price":100,"condition":"Good"}')$$, 'import into a missing shop');
select public.admin_import_finished('t-two', 1, 3, 'test.json');
reset role;
select pg_temp.ok(exists (select 1 from public.finds_notifications where user_id = '70000000-0000-4000-8000-000000000002' and kind = 'import'), 'seller told about imported pieces');
select pg_temp.ok(exists (select 1 from public.finds_activity where kind = 'import' and shop_id = 't-two'), 'import logged in activity');
select pg_temp.ok((select count(*) from public.finds_notifications where kind = 'review' and title like '%Imported skirt%') = 0, 'imported pieces are announced once, not one by one');

-- ---------- The buyer withdraws a report: the order completes with normal commission ----------
insert into t_ids select 'ow', public.place_finds_order((select v from t_ids where k = 'p9'), 'Withdraw', '01212340009', 'Cairo', 'Street 1, building 2', null, null, 'withdraw@finds.invalid')->>'orderNumber';
select public.finds_set_order_status(id, 'delivered', 'Seller') from public.orders where order_number = (select v from t_ids where k = 'ow');
select pg_temp.ok(not (public.track_finds_order((select v from t_ids where k = 'ow'), '01212340009')->'actions' ? 'withdraw_report'), 'withdraw is not offered before a report');
select pg_temp.fails($$select public.guest_order_action((select v from t_ids where k = 'ow'), '01212340009', 'withdraw_report')$$, 'withdrawing without a report');
select public.guest_order_action((select v from t_ids where k = 'ow'), '01212340009', 'report', 'not_as_described', 'Wrong colour');
select pg_temp.ok(exists (select 1 from public.finds_notifications n join public.shops s on s.owner_id = n.user_id and s.id = 't-one' where n.kind = 'order_disputed' and n.body like '%Contact the buyer%'), 'the seller is told to sort it out with the buyer');
select pg_temp.ok(public.track_finds_order((select v from t_ids where k = 'ow'), '01212340009')->'actions' = '["withdraw_report"]', 'only withdraw is offered while a report is open');
select pg_temp.fails($$select public.guest_order_action((select v from t_ids where k = 'ow'), '01299999999', 'withdraw_report')$$, 'withdrawing with the wrong phone');
select pg_temp.ok(public.guest_order_action((select v from t_ids where k = 'ow'), '01212340009', 'withdraw_report')->>'status' = 'completed', 'buyer withdraws the report');
select pg_temp.ok((select completed_via || resolution_note from public.orders where order_number = (select v from t_ids where k = 'ow')) = 'buyerBuyer withdrew the problem report', 'completed by the buyer, with a note');
select pg_temp.ok((select rate = 0.1 and amount = 90 and status = 'Unpaid' from public.finds_commissions where order_id = (select id from public.orders where order_number = (select v from t_ids where k = 'ow'))), 'normal 10% commission once the report is withdrawn');
select pg_temp.ok((select status from public.products where id = (select v from t_ids where k = 'p9')) = 'sold', 'the piece is sold');

select 'marketplace core: all checks passed' as result;
rollback;
