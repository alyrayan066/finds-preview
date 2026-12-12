-- Database checks for 202612090050_reviews_verification.sql. Local or test database only:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/reviews_verification_test.sql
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
delete from public.order_request_limits;

insert into auth.users(id, email, aud, role, instance_id) values
  ('72000000-0000-4000-8000-000000000001', 'rv-seller@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('72000000-0000-4000-8000-000000000002', 'rv-buyer@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('72000000-0000-4000-8000-000000000003', 'rv-buyer2@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('72000000-0000-4000-8000-000000000004', 'rv-seller2@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('72000000-0000-4000-8000-000000000005', 'rv-admin@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.profiles(id, role, full_name) values
  ('72000000-0000-4000-8000-000000000001', 'seller', 'Sally Seller'), ('72000000-0000-4000-8000-000000000002', 'buyer', 'Nour Ahmed Ali'),
  ('72000000-0000-4000-8000-000000000003', 'buyer', ''), ('72000000-0000-4000-8000-000000000004', 'seller', 'Other Seller'),
  ('72000000-0000-4000-8000-000000000005', 'admin', 'Admin')
  on conflict (id) do update set role = excluded.role, full_name = excluded.full_name;
insert into public.shops(id, name, owner_id, other_cities_days, status, delivery_times) values
  ('rv-shop', 'RV Shop', '72000000-0000-4000-8000-000000000001', '3-5', 'live', '[]'),
  ('rv-shop2', 'RV Shop Two', '72000000-0000-4000-8000-000000000004', '3-5', 'live', '[]');
insert into public.products(id, shop_id, name, price, condition, listing_status, published_at, status)
  select 'rv-p' || g, case when g = 9 then 'rv-shop2' else 'rv-shop' end, 'RV Piece ' || g, 100, 'Good', 'published', now(), 'sold' from generate_series(1, 9) g;
-- p1, p2: buyer's completed orders. p3: buyer's order still in progress. p4: a guest's completed order.
-- p5-p8: more shipped orders for dispatch time. p9: seller 2 buying from seller 1 is not possible here; it is seller 1 buying from themselves below.
insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, delivery_days, status, buyer_id, created_at, shipped_at, completed_at) values
  ('rv-p1', 'rv-shop', 'RV Piece 1', 100, 'N', '+201000000101', 'Alexandria', 'x', '1-2', 'completed', '72000000-0000-4000-8000-000000000002', now() - interval '10 days', now() - interval '10 days' + interval '20 hours', now() - interval '5 days'),
  ('rv-p2', 'rv-shop', 'RV Piece 2', 100, 'N', '+201000000101', 'Alexandria', 'x', '1-2', 'completed', '72000000-0000-4000-8000-000000000002', now() - interval '9 days', now() - interval '9 days' + interval '30 hours', now() - interval '4 days'),
  ('rv-p3', 'rv-shop', 'RV Piece 3', 100, 'N', '+201000000101', 'Alexandria', 'x', '1-2', 'preparing', '72000000-0000-4000-8000-000000000002', now() - interval '2 days', null, null),
  ('rv-p4', 'rv-shop', 'RV Piece 4', 100, 'G', '+201000000102', 'Alexandria', 'x', '1-2', 'completed', null, now() - interval '8 days', now() - interval '8 days' + interval '10 hours', now() - interval '3 days'),
  ('rv-p5', 'rv-shop', 'RV Piece 5', 100, 'B2', '+201000000103', 'Alexandria', 'x', '1-2', 'completed', '72000000-0000-4000-8000-000000000003', now() - interval '8 days', now() - interval '8 days' + interval '40 hours', now() - interval '3 days'),
  ('rv-p6', 'rv-shop', 'RV Piece 6', 100, 'S', '+201000000104', 'Alexandria', 'x', '1-2', 'completed', '72000000-0000-4000-8000-000000000001', now() - interval '8 days', null, now() - interval '3 days');

-- Stats before any review, with 4 shipped orders (p1, p2, p4, p5): no dispatch time yet.
select pg_temp.ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'buyer_shop_stats' and column_name = 'completed_orders'), 'visitors cannot see how many orders a shop has completed');
select pg_temp.ok((select dispatch_hours from public.buyer_shop_stats where shop_id = 'rv-shop') is null, 'no dispatch time with fewer than 5 shipped orders');
select pg_temp.ok((select review_count from public.buyer_shop_stats where shop_id = 'rv-shop') = 0 and (select rating from public.buyer_shop_stats where shop_id = 'rv-shop') is null, 'no rating before any review');

-- Writing reviews
set local role authenticated;
select pg_temp.act('72000000-0000-4000-8000-000000000002');
select pg_temp.ok((select count(*) from public.my_reviewable_orders()) = 2, 'a buyer sees their two completed orders to review');
select public.submit_review((select order_number from public.orders where product_id = 'rv-p1'), 5, '  Lovely piece, fast delivery.  ');
select pg_temp.ok((select body from public.shop_reviews) = 'Lovely piece, fast delivery.' and (select display_name from public.shop_reviews) = 'Nour', 'the review is stored with the buyer''s first name only');
select pg_temp.fails($$select public.submit_review((select order_number from public.orders where product_id = 'rv-p3'), 4, 'x')$$, 'reviewing an order that is not completed');
select pg_temp.fails($$select public.submit_review((select order_number from public.orders where product_id = 'rv-p4'), 1, 'x')$$, 'reviewing a guest order you did not place from your account');
select pg_temp.fails($$select public.submit_review((select order_number from public.orders where product_id = 'rv-p5'), 1, 'x')$$, 'reviewing someone else''s order');
select pg_temp.fails($$select public.submit_review((select order_number from public.orders where product_id = 'rv-p2'), 6, 'x')$$, 'a rating above 5');
select pg_temp.fails($$select public.submit_review((select order_number from public.orders where product_id = 'rv-p2'), 0, 'x')$$, 'a rating below 1');
select pg_temp.fails($$insert into public.shop_reviews(order_id, shop_id, buyer_id, rating) select id, shop_id, '72000000-0000-4000-8000-000000000002', 5 from public.orders where product_id = 'rv-p2'$$, 'writing a review row directly');
select pg_temp.fails($$update public.shop_reviews set rating = 1$$, 'editing a review row directly');
select public.submit_review((select order_number from public.orders where product_id = 'rv-p1'), 4, 'Edited.');
select pg_temp.ok((select count(*) from public.shop_reviews) = 1 and (select rating from public.shop_reviews) = 4, 'submitting again edits the same review: one review per order');
select public.submit_review((select order_number from public.orders where product_id = 'rv-p2'), 2, '');
select pg_temp.act('72000000-0000-4000-8000-000000000001');
select pg_temp.fails($$select public.submit_review((select order_number from public.orders where product_id = 'rv-p6'), 5, 'Best shop')$$, 'a seller reviewing their own shop');
select pg_temp.ok((select count(*) from public.my_reviewable_orders()) = 0, 'a seller is never offered their own shop''s orders to review');
reset role;
select pg_temp.ok((select count(*) from public.finds_notifications where user_id = '72000000-0000-4000-8000-000000000001' and kind = 'review_new') = 2, 'the seller is notified of each new review, not of edits');
select pg_temp.ok((select rating from public.buyer_shop_stats where shop_id = 'rv-shop') = 3.0 and (select review_count from public.buyer_shop_stats where shop_id = 'rv-shop') = 2, 'the average and count come from visible reviews');

-- Editing window
update public.shop_reviews set created_at = now() - interval '31 days' where order_id = (select id from public.orders where product_id = 'rv-p2');
set local role authenticated;
select pg_temp.act('72000000-0000-4000-8000-000000000002');
select pg_temp.fails($$select public.submit_review((select order_number from public.orders where product_id = 'rv-p2'), 5, 'late')$$, 'editing after 30 days');
select pg_temp.ok((select editable from public.my_reviewable_orders() where product_name = 'RV Piece 2') = false, 'the order list says the old review can no longer be edited');

-- Who can read what
select pg_temp.ok((select count(*) from public.shop_reviews) = 2, 'a buyer reads their own reviews');
select pg_temp.act('72000000-0000-4000-8000-000000000003');
select pg_temp.ok((select count(*) from public.shop_reviews) = 0, 'another buyer reads none of them directly');
select pg_temp.act('72000000-0000-4000-8000-000000000004');
select pg_temp.ok((select count(*) from public.shop_reviews) = 0, 'another seller reads none of them directly');
select pg_temp.fails($$select public.reply_to_review((select min(id) from public.buyer_reviews), 'Thanks')$$, 'another seller replying');
select pg_temp.fails($$select public.moderate_review((select min(id) from public.buyer_reviews), true, 'Spam spam')$$, 'a seller hiding a review');
select pg_temp.fails($$select public.set_shop_verified('rv-shop2', true, 'I verified myself, trust me')$$, 'a seller verifying their own shop');
select pg_temp.act('72000000-0000-4000-8000-000000000001');
select pg_temp.ok((select count(*) from public.shop_reviews) = 2, 'the shop''s seller reads its reviews');
select public.reply_to_review((select min(id) from public.shop_reviews), 'Thank you, Nour!');
select pg_temp.fails($$select public.reply_to_review((select min(id) from public.shop_reviews), 'Again')$$, 'replying twice');
select pg_temp.fails($$select public.moderate_review((select min(id) from public.shop_reviews), true, 'I do not like it')$$, 'a seller hiding a review of their own shop');
reset role;
set local role anon;
select pg_temp.ok((select count(*) from public.buyer_reviews where shop_id = 'rv-shop') = 2, 'visitors read visible reviews');
select pg_temp.ok((select reply from public.buyer_reviews where shop_id = 'rv-shop' and reply is not null) = 'Thank you, Nour!', 'visitors read the seller''s reply');
select pg_temp.fails($$select count(*) from public.shop_reviews$$, 'visitors reading the review table directly');
select pg_temp.fails($$select public.submit_review('X', 5, 'x')$$, 'visitors writing a review');
reset role;
select pg_temp.ok((select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'buyer_reviews' and column_name in ('buyer_id', 'order_id')) = 0, 'the public view never names buyers or orders');

-- Moderation
set local role authenticated;
select pg_temp.act('72000000-0000-4000-8000-000000000005');
select pg_temp.fails($$select public.moderate_review((select min(id) from public.shop_reviews), true, '')$$, 'hiding without a reason');
select public.moderate_review((select max(id) from public.shop_reviews), true, 'Personal details in the text');
reset role;
select pg_temp.ok((select review_count from public.buyer_shop_stats where shop_id = 'rv-shop') = 1 and (select rating from public.buyer_shop_stats where shop_id = 'rv-shop') = 4.0, 'a hidden review leaves the public count and average');
select pg_temp.ok(exists (select 1 from public.finds_activity where entity_id like 'review:%' and message like 'Hid review%Personal details%'), 'hiding is logged with its reason');
select pg_temp.ok(exists (select 1 from public.finds_notifications where user_id = '72000000-0000-4000-8000-000000000002' and kind = 'review_hidden'), 'the buyer is told their review was hidden and why');
set local role authenticated;
select pg_temp.act('72000000-0000-4000-8000-000000000005');
select public.moderate_review((select max(id) from public.shop_reviews), false, 'Buyer removed the details');
reset role;
select pg_temp.ok((select review_count from public.buyer_shop_stats where shop_id = 'rv-shop') = 2, 'an admin restores a review');

-- Verification
set local role authenticated;
select pg_temp.act('72000000-0000-4000-8000-000000000005');
select pg_temp.fails($$select public.set_shop_verified('rv-shop', true, 'ok')$$, 'verifying without saying what was checked');
select public.set_shop_verified('rv-shop', true, 'ID checked and met in person in Alexandria');
reset role;
set local role anon;
select pg_temp.ok((select verified_note from public.buyer_shop_stats where shop_id = 'rv-shop') = 'ID checked and met in person in Alexandria', 'visitors see the verification note');
select pg_temp.ok((select verified_at from public.buyer_shop_stats where shop_id = 'rv-shop2') is null, 'other shops are not verified');
reset role;
set local role authenticated;
select pg_temp.act('72000000-0000-4000-8000-000000000005');
select public.set_shop_verified('rv-shop', false, null);
reset role;
select pg_temp.ok((select verified_at from public.buyer_shop_stats where shop_id = 'rv-shop') is null, 'an admin removes the mark');
select pg_temp.ok((select count(*) from public.finds_activity where shop_id = 'rv-shop' and entity_id = 'verified') = 2, 'verification changes are logged');

-- Dispatch time appears at 5 shipped orders (median of 20, 30, 10, 40 and 50 hours is 30)
insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, delivery_days, status, created_at, shipped_at)
  values ('rv-p7', 'rv-shop', 'RV Piece 7', 100, 'G', '+201000000105', 'Alexandria', 'x', '1-2', 'shipped', now() - interval '3 days', now() - interval '3 days' + interval '50 hours');
select pg_temp.ok((select dispatch_hours from public.buyer_shop_stats where shop_id = 'rv-shop') = 30, 'the typical dispatch time shows from 5 shipped orders');

-- Hidden shops and deleted accounts
update public.shops set status = 'suspended' where id = 'rv-shop';
select pg_temp.ok(not exists (select 1 from public.buyer_reviews where shop_id = 'rv-shop') and not exists (select 1 from public.buyer_shop_stats where shop_id = 'rv-shop'), 'a suspended shop''s reviews and stats are not public');
update public.shops set status = 'live' where id = 'rv-shop';
delete from auth.users where id = '72000000-0000-4000-8000-000000000002';
select pg_temp.ok(not exists (select 1 from public.shop_reviews where buyer_id = '72000000-0000-4000-8000-000000000002'), 'deleting an account deletes its reviews');

select 'reviews and verification: all checks passed' as result;
rollback;
