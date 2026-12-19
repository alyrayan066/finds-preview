-- Synthetic database checks for 202612200130_instapay_payments.sql.
-- Run against a local or test database only:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/instapay_payments_test.sql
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

update public.finds_order_settings set ordering_open = true, email_buyers = true, email_sellers = true where singleton;
insert into auth.users(id, email, aud, role, instance_id) values
  ('71000000-0000-4000-8000-000000000001', 'p-seller-one@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('71000000-0000-4000-8000-000000000002', 'p-seller-two@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into auth.users(id, email, aud, role, instance_id, raw_user_meta_data) values
  ('71000000-0000-4000-8000-000000000004', 'p-buyer@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000', '{"finds_signup":"buyer","full_name":"Pay Buyer"}');
insert into public.profiles(id, role) values ('71000000-0000-4000-8000-000000000001', 'seller'), ('71000000-0000-4000-8000-000000000002', 'seller')
  on conflict (id) do update set role = excluded.role;
insert into public.shops(id, name, owner_id, other_cities_days, status, delivery_times) values
  ('p-one', 'Pay One', '71000000-0000-4000-8000-000000000001', '3-5', 'live', '[]'),
  ('p-two', 'Pay Two', '71000000-0000-4000-8000-000000000002', '3-5', 'live', '[]');
insert into public.products(id, shop_id, name, price, status, listing_status) values
  ('p-a', 'p-one', 'Piece A', 700, 'available', 'published'), ('p-b', 'p-one', 'Piece B', 300, 'available', 'published'),
  ('p-c', 'p-one', 'Piece C', 200, 'available', 'published'), ('p-d', 'p-two', 'Piece D', 100, 'available', 'published'),
  ('p-e', 'p-one', 'Piece E', 150, 'available', 'published');

-- ---------- Shop settings ----------
select pg_temp.ok((select accepts_cod and instapay_address = '' from public.shops where id = 'p-one'), 'new shops take cash on delivery only');
set local role authenticated;
select pg_temp.act('71000000-0000-4000-8000-000000000001');
select pg_temp.fails($$select public.seller_save_shop('p-one', '{"name":"Pay One","other_cities_days":"3-5","instapay_address":"bad address!"}')$$, 'invalid InstaPay address');
select pg_temp.fails($$select public.seller_save_shop('p-one', '{"name":"Pay One","other_cities_days":"3-5","instapay_address":"me@gmail.com"}')$$, 'an email is not an InstaPay address');
select pg_temp.fails($$select public.seller_save_shop('p-one', '{"name":"Pay One","other_cities_days":"3-5","accepts_cod":false,"instapay_address":""}')$$, 'a shop must offer one way to pay');
select pg_temp.fails($$select public.seller_save_shop('p-one', '{"name":"Pay One","other_cities_days":"3-5","accepts_cod":"yes"}')$$, 'cash on delivery must be true or false');
select public.seller_save_shop('p-one', '{"name":"Pay One","other_cities_days":"3-5","instapay_address":" Pay.One "}');
select pg_temp.ok((select instapay_address from public.shops where id = 'p-one') = 'pay.one@instapay', 'address trimmed, lower-cased and completed with @instapay');
select public.seller_save_shop('p-one', '{"name":"Pay One","other_cities_days":"3-5"}');
select pg_temp.ok((select instapay_address = 'pay.one@instapay' and accepts_cod from public.shops where id = 'p-one'), 'a save without the payment fields keeps them');
select pg_temp.act('71000000-0000-4000-8000-000000000002');
select pg_temp.fails($$select public.seller_save_shop('p-one', '{"name":"Pay One","other_cities_days":"3-5","instapay_address":"thief@instapay"}')$$, 'another seller changing the InstaPay address');
select pg_temp.act('71000000-0000-4000-8000-000000000001');
select public.seller_save_shop('p-one', '{"name":"Pay One","other_cities_days":"3-5","accepts_cod":false}');
reset role;

-- The public view says which ways to pay are offered, never the address.
select pg_temp.ok((select accepts_instapay and not accepts_cod from public.buyer_shops where id = 'p-one'), 'public view shows InstaPay only');
select pg_temp.ok((select accepts_cod and not accepts_instapay from public.buyer_shops where id = 'p-two'), 'public view shows cash on delivery only');
select pg_temp.ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'buyer_shops' and column_name = 'instapay_address'), 'address not in the public view');
select pg_temp.ok(not has_column_privilege('anon', 'public.shops', 'instapay_address', 'select'), 'visitors can''t read the shops table');

-- ---------- Placing orders (the orders Edge Function calls this as the service role) ----------
select pg_temp.fails($$select public.place_finds_order('p-a', 'Guest Buyer', '01012345678', 'Alexandria', 'Street 1, building 2, Smouha', null, null, 'guest@finds.invalid', null, 'cod')$$, 'cash on delivery at a shop that doesn''t take it');
select pg_temp.ok((select status from public.products where id = 'p-a') = 'available', 'a refused order releases the reservation');
select pg_temp.fails($$select public.place_finds_order('p-d', 'Guest Buyer', '01012345678', 'Alexandria', 'Street 1, building 2, Smouha', null, null, 'guest@finds.invalid', null, 'instapay')$$, 'InstaPay at a shop without an address');
select pg_temp.fails($$select public.place_finds_order('p-d', 'Guest Buyer', '01012345678', 'Alexandria', 'Street 1, building 2, Smouha', null, null, 'guest@finds.invalid', null, 'card')$$, 'unknown payment method');
create temp table t_o(k text primary key, v jsonb);
insert into t_o select 'guest', public.place_finds_order('p-a', 'Guest Buyer', '01012345678', 'Alexandria', 'Street 1, building 2, Smouha', null, null, 'guest@finds.invalid', 'req-guest-0000000001', 'instapay');
select pg_temp.ok((select v->>'paymentMethod' = 'instapay' and v->>'instapayAddress' = 'pay.one@instapay' from t_o where k = 'guest'), 'the buyer gets the address after ordering');
select pg_temp.ok((select payment_due_at between now() + interval '23 hours 59 minutes' and now() + interval '24 hours 1 minute' from public.orders where order_number = (select v->>'orderNumber' from t_o where k = 'guest')), '24-hour window starts at the order');
select pg_temp.ok((select (public.place_finds_order('p-a', 'Guest Buyer', '01012345678', 'Alexandria', 'Street 1, building 2, Smouha', null, null, 'guest@finds.invalid', 'req-guest-0000000001', 'instapay'))->>'repeated' = 'true'), 'a repeated submission returns the same order');
insert into t_o select 'cod', public.place_finds_order('p-d', 'Cod Buyer', '01112345678', 'Alexandria', 'Street 9, building 3, Smouha', null, null, 'cod@finds.invalid', null);
select pg_temp.ok((select payment_method = 'cod' and payment_due_at is null from public.orders where order_number = (select v->>'orderNumber' from t_o where k = 'cod')), 'no method given means cash on delivery, with no deadline');
select pg_temp.ok((select v->'instapayAddress' = 'null'::jsonb from t_o where k = 'cod'), 'cash orders get no address');
insert into t_o select 'reg', public.place_finds_order('p-b', 'Pay Buyer', '01212345678', 'Alexandria', 'Street 5, building 1, Smouha', null, '71000000-0000-4000-8000-000000000004', null, null, 'instapay');
insert into t_o select 'late', public.place_finds_order('p-c', 'Late Buyer', '01512345678', 'Alexandria', 'Street 7, building 4, Smouha', null, null, 'late@finds.invalid', null, 'instapay');
select pg_temp.ok((select count(*) from public.finds_notifications n join public.orders o on n.link = '#/dashboard/orders/' || o.order_number
  where o.order_number = (select v->>'orderNumber' from t_o where k = 'guest') and n.kind = 'order_new' and n.body like '%tap Payment confirmed%') = 1, 'the seller is told to confirm the InstaPay payment');

-- ---------- Buyer sees the address and can say they paid ----------
create temp table t_n(k text primary key, v text);
insert into t_n select k, v->>'orderNumber' from t_o;
grant select on t_n, t_o to authenticated;
select pg_temp.ok((select (x->'payment'->>'instapayAddress') = 'pay.one@instapay' and x->'actions' ? 'mark_paid' and x->'actions' ? 'cancel'
  from public.track_finds_order((select v from t_n where k = 'guest'), '01012345678') x), 'guest order page shows the address and I''ve paid');
select pg_temp.ok((select not (x->'actions' ? 'mark_paid') from public.track_finds_order((select v from t_n where k = 'cod'), '01112345678') x), 'cash orders have no I''ve paid');

set local role authenticated;
select pg_temp.act('71000000-0000-4000-8000-000000000001');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_n where k = 'guest')), 'ship')$$, 'shipping before the payment is confirmed');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_n where k = 'guest')), 'prepare')$$, 'preparing before the payment is confirmed');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_n where k = 'guest')), 'payment_missing')$$, 'not received before the buyer says they paid');
reset role;

select public.guest_order_action((select v from t_n where k = 'guest'), '01012345678', 'mark_paid', null, '  REF-12345  ');
select pg_temp.ok((select buyer_paid_at is not null and buyer_paid_ref = 'REF-12345' from public.orders where order_number = (select v from t_n where k = 'guest')), 'I''ve paid saves the time and reference');
select pg_temp.ok(exists (select 1 from public.finds_notifications where user_id = '71000000-0000-4000-8000-000000000001' and kind = 'payment_sent' and body like '%REF-12345%'), 'the seller is notified with the reference');
select pg_temp.ok(exists (select 1 from public.finds_emails e join public.orders o on o.id = e.order_id where o.order_number = (select v from t_n where k = 'guest') and e.kind = 'buyer_paid' and e.recipient = 'seller'), 'the seller is emailed');
select pg_temp.fails($$select public.guest_order_action((select v from t_n where k = 'guest'), '01012345678', 'mark_paid', null, null)$$, 'saying I''ve paid twice');
select pg_temp.fails($$select public.guest_order_action((select v from t_n where k = 'cod'), '01112345678', 'mark_paid', null, null)$$, 'I''ve paid on a cash order');
select pg_temp.fails($$select public.guest_order_action((select v from t_n where k = 'guest'), '01099999999', 'mark_paid', null, null)$$, 'I''ve paid with the wrong phone');

-- ---------- Seller: not received yet, then confirmed ----------
set local role authenticated;
select pg_temp.act('71000000-0000-4000-8000-000000000002');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_n where k = 'guest')), 'confirm_payment')$$, 'another seller confirming the payment');
select pg_temp.act('71000000-0000-4000-8000-000000000001');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_n where k = 'guest')), 'payment_missing');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_n where k = 'guest')), 'payment_missing')$$, 'not received twice in a row');
reset role;
select pg_temp.ok(exists (select 1 from public.finds_emails e join public.orders o on o.id = e.order_id where o.order_number = (select v from t_n where k = 'guest') and e.kind = 'payment_missing' and e.recipient = 'buyer'), 'the buyer is emailed to check the transfer');
select pg_temp.ok((select x->'actions' ? 'mark_paid' from public.track_finds_order((select v from t_n where k = 'guest'), '01012345678') x), 'the buyer can say I''ve paid again');
select public.guest_order_action((select v from t_n where k = 'guest'), '01012345678', 'mark_paid', null, 'REF-2');
select pg_temp.ok((select payment_missing_at is null and buyer_paid_ref = 'REF-2' from public.orders where order_number = (select v from t_n where k = 'guest')), 'paying again clears not received');

set local role authenticated;
select pg_temp.act('71000000-0000-4000-8000-000000000001');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_n where k = 'guest')), 'confirm_payment');
select pg_temp.fails($$select public.seller_order_action((select id from public.orders where order_number = (select v from t_n where k = 'guest')), 'confirm_payment')$$, 'confirming twice');
reset role;
select pg_temp.ok((select status = 'preparing' and payment_confirmed_at is not null from public.orders where order_number = (select v from t_n where k = 'guest')), 'payment confirmed moves the order to preparing');
select pg_temp.ok(exists (select 1 from public.finds_emails e join public.orders o on o.id = e.order_id where o.order_number = (select v from t_n where k = 'guest') and e.kind = 'accepted' and e.recipient = 'buyer'), 'the buyer is emailed that the payment is confirmed');
select pg_temp.ok((select x->'payment'->'instapayAddress' = 'null'::jsonb and not (x->'actions' ? 'cancel') and x->'actions' ? 'request_cancel' and not (x->'actions' ? 'mark_paid')
  from public.track_finds_order((select v from t_n where k = 'guest'), '01012345678') x), 'once paid: no address, no instant cancel, ask the seller instead');
select pg_temp.fails($$select public.guest_order_action((select v from t_n where k = 'guest'), '01012345678', 'cancel', null, null)$$, 'instant cancel after the payment is confirmed');

-- A registered buyer confirms their payment, gets an in-site notice when the seller confirms, and the order ships.
set local role authenticated;
select pg_temp.act('71000000-0000-4000-8000-000000000004');
select public.buyer_order_action((select v from t_n where k = 'reg'), 'mark_paid', null, null);
select pg_temp.act('71000000-0000-4000-8000-000000000001');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_n where k = 'reg')), 'confirm_payment');
select public.seller_order_action((select id from public.orders where order_number = (select v from t_n where k = 'reg')), 'ship', null, null, null, 'Bosta', null);
reset role;
select pg_temp.ok(exists (select 1 from public.finds_notifications where user_id = '71000000-0000-4000-8000-000000000004' and kind = 'payment_confirmed'), 'registered buyer notified of the confirmed payment');
select pg_temp.ok((select status from public.orders where order_number = (select v from t_n where k = 'reg')) = 'shipped', 'a paid order ships');

-- ---------- The 24-hour window ----------
update public.orders set payment_due_at = now() - interval '1 minute', created_at = now() - interval '25 hours' where order_number = (select v from t_n where k = 'late');
update public.orders set created_at = now() - interval '30 hours' where order_number = (select v from t_n where k = 'cod');
select public.finds_order_timers();
select pg_temp.ok((select status = 'cancelled' and cancel_reason = 'payment_timeout' from public.orders where order_number = (select v from t_n where k = 'late')), 'an unconfirmed InstaPay order cancels after 24 hours');
select pg_temp.ok((select status = 'available' and listing_status = 'published' from public.products where id = 'p-c'), 'its piece goes back on sale');
select pg_temp.ok(exists (select 1 from public.finds_notifications where user_id = '71000000-0000-4000-8000-000000000001' and kind = 'order_cancelled' and body like '%payment timeout%'), 'the seller is told why');
select pg_temp.ok((select count(*) from public.finds_emails e join public.orders o on o.id = e.order_id where o.order_number = (select v from t_n where k = 'late') and e.kind = 'cancelled') = 2, 'buyer and seller are emailed');
select pg_temp.ok((select status from public.orders where order_number = (select v from t_n where k = 'cod')) = 'confirmed', 'cash orders have no payment deadline');
select pg_temp.ok((select status from public.orders where order_number = (select v from t_n where k = 'guest')) = 'preparing', 'a confirmed InstaPay order is never cancelled by the timer');

-- A buyer who said they paid but the seller never confirmed is still cancelled at 24 hours.
insert into t_n select 'late2', public.place_finds_order('p-e', 'Late Two', '01512345678', 'Alexandria', 'Street 7, building 4, Smouha', null, null, 'late2@finds.invalid', null, 'instapay')->>'orderNumber';
select public.guest_order_action((select v from t_n where k = 'late2'), '01512345678', 'mark_paid', null, null);
select public.finds_order_timers();
select pg_temp.ok((select status from public.orders where order_number = (select v from t_n where k = 'late2')) = 'confirmed', 'not cancelled before the deadline');
update public.orders set payment_due_at = now() - interval '1 second' where order_number = (select v from t_n where k = 'late2');
select public.finds_order_timers();
select pg_temp.ok((select cancel_reason from public.orders where order_number = (select v from t_n where k = 'late2')) = 'payment_timeout', 'cancelled at the deadline even after I''ve paid');

select 'instapay_payments_test: all checks passed' as result;
rollback;
