-- Database checks for 202612110080_storefront_messages.sql. Local or test database only:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/storefront_messages_test.sql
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
  ('73000000-0000-4000-8000-000000000001', 'sm-seller@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('73000000-0000-4000-8000-000000000002', 'sm-seller2@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('73000000-0000-4000-8000-000000000003', 'sm-buyer@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('73000000-0000-4000-8000-000000000004', 'sm-admin@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.profiles(id, role, full_name) values
  ('73000000-0000-4000-8000-000000000001', 'seller', 'Sara'), ('73000000-0000-4000-8000-000000000002', 'seller', 'Other'),
  ('73000000-0000-4000-8000-000000000003', 'buyer', 'Bassem'), ('73000000-0000-4000-8000-000000000004', 'admin', 'Mona')
  on conflict (id) do update set role = excluded.role, full_name = excluded.full_name;
insert into public.shops(id, name, owner_id, other_cities_days, status, delivery_times) values
  ('sm-shop', 'SM Shop', '73000000-0000-4000-8000-000000000001', '3-5', 'live', '[]'),
  ('sm-shop2', 'SM Shop Two', '73000000-0000-4000-8000-000000000002', '3-5', 'live', '[]');

set local role authenticated;

-- Returns policy ------------------------------------------------------------
select pg_temp.ok((select accepts_returns from public.buyer_shops where id = 'sm-shop') is null, 'returns start unanswered');
select pg_temp.act('73000000-0000-4000-8000-000000000001');
select public.seller_set_returns('sm-shop', true);
select pg_temp.ok((select accepts_returns from public.buyer_shops where id = 'sm-shop'), 'seller answers yes');
select pg_temp.fails($$select public.seller_set_returns('sm-shop2', true)$$, 'seller changes another shop''s returns');
select pg_temp.fails($$select public.seller_set_returns('sm-shop', null)$$, 'empty answer');
select public.seller_save_shop('sm-shop', '{"name":"SM Shop","other_cities_days":"3-5","delivery_times":[],"accepts_returns":false}');
select pg_temp.ok((select accepts_returns from public.buyer_shops where id = 'sm-shop') = false, 'storefront editor saves no returns');
select public.seller_save_shop('sm-shop', '{"name":"SM Shop","other_cities_days":"3-5","delivery_times":[]}');
select pg_temp.ok((select accepts_returns from public.buyer_shops where id = 'sm-shop') = false, 'older editor without the field keeps the answer');
select pg_temp.fails($$select public.seller_save_shop('sm-shop', '{"name":"SM Shop","other_cities_days":"3-5","accepts_returns":"maybe"}')$$, 'non-boolean returns');
select pg_temp.fails($$update public.shops set accepts_returns = true where id = 'sm-shop2'$$, 'direct update by a seller');
select pg_temp.act('73000000-0000-4000-8000-000000000003');
select pg_temp.fails($$select public.seller_set_returns('sm-shop', true)$$, 'buyer sets returns');
reset role;
select pg_temp.ok(not has_function_privilege('anon', 'public.seller_set_returns(text,boolean)', 'execute'), 'visitors cannot call seller_set_returns');
set local role authenticated;

-- Messages ------------------------------------------------------------------
select pg_temp.act('73000000-0000-4000-8000-000000000004');
select pg_temp.ok(public.send_shop_message('sm-shop', '  Hello Sara, welcome to Finds  ') > 0, 'admin writes to a seller');
select pg_temp.ok((select sender_name = 'Finds · Mona' and from_admin and body = 'Hello Sara, welcome to Finds' from public.finds_messages where shop_id = 'sm-shop'), 'admin message stored trimmed, as Finds');
select pg_temp.fails($$select public.send_shop_message('sm-shop', '   ')$$, 'empty message');
select pg_temp.fails($$select public.send_shop_message('sm-shop', repeat('x', 2001))$$, 'over-long message');
select pg_temp.fails($$select public.send_shop_message('no-such-shop', 'hi')$$, 'unknown shop');

select pg_temp.act('73000000-0000-4000-8000-000000000001');
select pg_temp.ok((select count(*) from public.finds_notifications where user_id = '73000000-0000-4000-8000-000000000001' and kind = 'message' and link = '#/dashboard/messages') = 1, 'seller notified once');
select pg_temp.ok((select count(*) from public.finds_messages where read_at is null) = 1, 'seller sees one unread message');
select pg_temp.ok(public.mark_shop_messages_read('sm-shop') = 1, 'seller marks it read');
select pg_temp.ok((select read_at is not null from public.finds_messages where shop_id = 'sm-shop'), 'read time saved');
select pg_temp.ok(public.send_shop_message('sm-shop', 'Thanks!') > 0, 'seller replies');
select pg_temp.ok((select sender_name = 'SM Shop' and not from_admin from public.finds_messages where body = 'Thanks!'), 'seller reply is from the shop');
select pg_temp.ok(public.mark_shop_messages_read('sm-shop') = 0, 'seller''s own reply is not marked read by them');
select pg_temp.fails($$select public.send_shop_message('sm-shop2', 'hi')$$, 'seller writes in another shop''s conversation');
select pg_temp.fails($$select public.mark_shop_messages_read('sm-shop2')$$, 'seller marks another shop''s messages');
select pg_temp.fails($$insert into public.finds_messages(shop_id, from_admin, body) values ('sm-shop', true, 'fake admin')$$, 'seller forges an admin message');
select pg_temp.fails($$update public.finds_messages set body = 'changed'$$, 'seller edits messages');
select pg_temp.fails($$delete from public.finds_messages$$, 'seller deletes messages');

select pg_temp.act('73000000-0000-4000-8000-000000000002');
select pg_temp.ok((select count(*) from public.finds_messages) = 0, 'other seller sees none of it');
select pg_temp.act('73000000-0000-4000-8000-000000000003');
select pg_temp.ok((select count(*) from public.finds_messages) = 0, 'buyer sees none of it');
select pg_temp.fails($$select public.send_shop_message('sm-shop', 'hi')$$, 'buyer writes to a shop');

select pg_temp.act('73000000-0000-4000-8000-000000000004');
select pg_temp.ok((select count(*) from public.finds_messages) = 2, 'admin sees the whole conversation');
select pg_temp.ok((select count(*) from public.finds_notifications where user_id = '73000000-0000-4000-8000-000000000004' and kind = 'message' and link = '#/dashboard/messages/sm-shop') = 1, 'admins notified of the reply');
select pg_temp.ok(public.mark_shop_messages_read('sm-shop') = 1, 'admin marks the seller''s reply read');
select pg_temp.act(null);
select pg_temp.fails($$select public.send_shop_message('sm-shop', 'hi')$$, 'signed-out message');
reset role;
select pg_temp.ok(not has_table_privilege('anon', 'public.finds_messages', 'select'), 'visitors cannot read messages');
select pg_temp.ok(not has_function_privilege('anon', 'public.send_shop_message(text,text)', 'execute'), 'visitors cannot send messages');

-- Message rate limit
set local role authenticated;
select pg_temp.act('73000000-0000-4000-8000-000000000002');
do $$ begin for i in 1..40 loop perform public.send_shop_message('sm-shop2', 'note ' || i); end loop; end $$;
select pg_temp.fails($$select public.send_shop_message('sm-shop2', 'one too many')$$, 'more than 40 messages in 15 minutes');
reset role;

-- Styles --------------------------------------------------------------------
select pg_temp.ok(not exists (select 1 from public.products where style = '90s Vintage'), 'no piece is left on 90s Vintage');
select pg_temp.ok(not exists (select 1 from public.products where pending_changes->>'style' = '90s Vintage'), 'no pending change is left on 90s Vintage');

-- Review removal ------------------------------------------------------------
insert into public.products(id, shop_id, name, price, condition, listing_status, published_at, status)
  values ('sm-p1', 'sm-shop', 'SM Piece', 100, 'Good', 'published', now(), 'sold');
insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, delivery_days, status, buyer_id, created_at, completed_at)
  values ('sm-p1', 'sm-shop', 'SM Piece', 100, 'B', '+201000000301', 'Alexandria', 'x', '1-2', 'completed', '73000000-0000-4000-8000-000000000003', now() - interval '5 days', now() - interval '1 day');
insert into public.shop_reviews(order_id, shop_id, buyer_id, display_name, rating, body, reply, replied_at)
  select id, 'sm-shop', '73000000-0000-4000-8000-000000000003', 'Bassem', 1, 'BUY CHEAP FOLLOWERS at spam.example', 'Not ours', now()
  from public.orders where product_id = 'sm-p1';

set local role authenticated;
select pg_temp.act('73000000-0000-4000-8000-000000000001');
select pg_temp.fails($$select public.admin_remove_review((select id from public.shop_reviews where shop_id = 'sm-shop'), 'I dislike it')$$, 'seller removes a review');
select pg_temp.act('73000000-0000-4000-8000-000000000003');
select pg_temp.fails($$select public.admin_remove_review((select id from public.shop_reviews where shop_id = 'sm-shop'), 'changed my mind')$$, 'buyer removes through admin route');
select pg_temp.act('73000000-0000-4000-8000-000000000004');
select pg_temp.fails($$select public.admin_remove_review((select id from public.shop_reviews where shop_id = 'sm-shop'), 'no')$$, 'removal without a reason');
select pg_temp.ok((select review_count from public.buyer_shop_stats where shop_id = 'sm-shop') = 1, 'review counted before removal');
select public.admin_remove_review((select id from public.shop_reviews where shop_id = 'sm-shop'), 'Spam link');
select pg_temp.ok((select status = 'removed' and body = '' and reply is null and hidden_reason = 'Spam link' from public.shop_reviews where shop_id = 'sm-shop'), 'text and reply wiped, reason kept');
select pg_temp.ok((select review_count from public.buyer_shop_stats where shop_id = 'sm-shop') = 0, 'removed review leaves the shop rating');
select pg_temp.ok(not exists (select 1 from public.buyer_reviews where shop_id = 'sm-shop'), 'removed review is not public');
select pg_temp.ok(exists (select 1 from public.finds_activity where entity_id like 'review:%' and message like 'Removed review % Spam link'), 'removal logged');
select pg_temp.fails($$select public.admin_remove_review((select id from public.shop_reviews where shop_id = 'sm-shop'), 'Spam link again')$$, 'removed twice');
select pg_temp.fails($$select public.moderate_review((select id from public.shop_reviews where shop_id = 'sm-shop'), false, 'Restoring it')$$, 'restoring a removed review');
select pg_temp.ok((select status from public.shop_reviews where shop_id = 'sm-shop') = 'removed', 'still removed');
select pg_temp.act('73000000-0000-4000-8000-000000000003');
select pg_temp.ok((select count(*) from public.finds_notifications where user_id = '73000000-0000-4000-8000-000000000003' and kind = 'review_removed') = 1, 'buyer told why');
select pg_temp.fails($$select public.submit_review((select order_number from public.orders where product_id = 'sm-p1'), 5, 'reposting')$$, 'buyer re-posts a removed review');
select pg_temp.act('73000000-0000-4000-8000-000000000001');
select pg_temp.fails($$select public.reply_to_review((select id from public.shop_reviews where shop_id = 'sm-shop'), 'Replying anyway')$$, 'seller replies to a removed review');
reset role;

rollback;
