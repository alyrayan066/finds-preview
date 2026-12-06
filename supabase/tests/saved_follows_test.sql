-- Database checks for 202612080040_saved_and_follows.sql. Local or test database only:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/saved_follows_test.sql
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
create temp table t_out(k text primary key, v text);
grant all on t_out to authenticated, anon;

insert into auth.users(id, email, aud, role, instance_id) values
  ('71000000-0000-4000-8000-000000000001', 'sf-seller@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('71000000-0000-4000-8000-000000000002', 'sf-buyer@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('71000000-0000-4000-8000-000000000003', 'sf-buyer2@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('71000000-0000-4000-8000-000000000004', 'sf-seller2@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
insert into public.profiles(id, role) values ('71000000-0000-4000-8000-000000000001', 'seller'), ('71000000-0000-4000-8000-000000000002', 'buyer'),
  ('71000000-0000-4000-8000-000000000003', 'buyer'), ('71000000-0000-4000-8000-000000000004', 'seller')
  on conflict (id) do update set role = excluded.role;
insert into public.shops(id, name, owner_id, other_cities_days, status, delivery_times) values
  ('sf-live', 'SF Live', '71000000-0000-4000-8000-000000000001', '3-5', 'live', '[]'),
  ('sf-draft', 'SF Draft', '71000000-0000-4000-8000-000000000004', '3-5', 'draft', '[]');
insert into public.products(id, shop_id, name, price, condition, listing_status, published_at, status) values
  ('sf-p1', 'sf-live', 'SF One', 100, 'Good', 'published', now() - interval '2 days', 'available'),
  ('sf-p2', 'sf-live', 'SF Two', 200, 'Good', 'published', now() - interval '2 days', 'available'),
  ('sf-draft-piece', 'sf-live', 'SF Draft piece', 300, 'Good', 'draft', null, 'available'),
  ('sf-hidden', 'sf-draft', 'SF Hidden', 400, 'Good', 'published', now(), 'available');

-- Saving
set local role authenticated;
select pg_temp.act('71000000-0000-4000-8000-000000000002');
insert into public.saved_pieces(product_id) values ('sf-p1'), ('sf-p2');
select pg_temp.ok((select count(*) from public.saved_pieces) = 2, 'a buyer saves two published pieces');
select pg_temp.fails($$insert into public.saved_pieces(product_id) values ('sf-draft-piece')$$, 'saving a draft piece');
select pg_temp.fails($$insert into public.saved_pieces(product_id) values ('sf-hidden')$$, 'saving a piece from a hidden shop');
select pg_temp.fails($$insert into public.saved_pieces(product_id) values ('sf-p1')$$, 'saving the same piece twice');
select pg_temp.fails($$insert into public.saved_pieces(user_id, product_id) values ('71000000-0000-4000-8000-000000000003', 'sf-p1')$$, 'saving into someone else''s list');
select pg_temp.fails($$update public.saved_pieces set created_at = now() - interval '1 year'$$, 'editing saved rows');
select pg_temp.act('71000000-0000-4000-8000-000000000003');
select pg_temp.ok((select count(*) from public.saved_pieces) = 0, 'another buyer sees none of those saves');
delete from public.saved_pieces where product_id = 'sf-p1';
select pg_temp.act('71000000-0000-4000-8000-000000000002');
select pg_temp.ok((select count(*) from public.saved_pieces) = 2, 'another buyer cannot remove them');
reset role;
update public.products set status = 'sold' where id = 'sf-p2';
update public.products set listing_status = 'archived' where id = 'sf-p1';
set local role authenticated;
select pg_temp.act('71000000-0000-4000-8000-000000000002');
select pg_temp.ok((select string_agg(product_id || ':' || state, ',' order by product_id) from public.my_saved_pieces()) = 'sf-p1:unavailable,sf-p2:sold', 'saved pieces say when they are sold or no longer shown');
delete from public.saved_pieces where product_id = 'sf-p1';
select pg_temp.ok((select count(*) from public.saved_pieces) = 1, 'a buyer removes a saved piece');
reset role;
update public.products set status = 'available', listing_status = 'published' where id in ('sf-p1', 'sf-p2');

-- Following
set local role authenticated;
select pg_temp.act('71000000-0000-4000-8000-000000000002');
insert into public.shop_follows(shop_id) values ('sf-live');
select pg_temp.fails($$insert into public.shop_follows(shop_id) values ('sf-draft')$$, 'following a shop that is not live');
select pg_temp.fails($$insert into public.shop_follows(user_id, shop_id) values ('71000000-0000-4000-8000-000000000003', 'sf-live')$$, 'following on someone else''s behalf');
select pg_temp.fails($$update public.shop_follows set last_notified_at = now() + interval '1 year'$$, 'pushing back your own notification clock');
update public.shop_follows set notify = false where shop_id = 'sf-live';
select pg_temp.ok((select notify from public.my_followed_shops() where shop_id = 'sf-live') = false, 'a follower can mute a shop');
update public.shop_follows set notify = true where shop_id = 'sf-live';
select pg_temp.ok((select available from public.my_followed_shops() where shop_id = 'sf-live') = 2, 'followed shops show how many pieces are for sale');
select pg_temp.act('71000000-0000-4000-8000-000000000003');
insert into public.shop_follows(shop_id) values ('sf-live');
select pg_temp.ok((select count(*) from public.shop_follows) = 1, 'each person sees only their own follows');
select pg_temp.fails($$select public.shop_audience('sf-live')$$, 'a buyer reading a shop''s audience');
select pg_temp.act('71000000-0000-4000-8000-000000000004');
select pg_temp.fails($$select public.shop_audience('sf-live')$$, 'another seller reading a shop''s audience');
select pg_temp.fails($$select public.finds_notify_followers()$$, 'a signed-in person running the notification job');
select pg_temp.act('71000000-0000-4000-8000-000000000001');
select pg_temp.ok((select (public.shop_audience('sf-live')->>'followers')::int) = 2 and (select (public.shop_audience('sf-live')->'saves'->>'sf-p2')::int) = 1, 'the shop''s seller sees follower and save counts');
select pg_temp.ok((select public.shop_audience('sf-live')::text) !~ '71000000-0000-4000-8000-00000000000[23]', 'counts never include who');
reset role;
set local role anon;
select pg_temp.fails($$select count(*) from public.saved_pieces$$, 'anonymous visitors reading saves');
select pg_temp.fails($$select public.my_saved_pieces()$$, 'anonymous visitors calling my_saved_pieces');
reset role;

-- New-piece notifications. Inside one transaction now() stands still, so times are set explicitly.
update public.shop_follows set created_at = now() - interval '3 hours';
select pg_temp.ok(public.finds_notify_followers() = 0, 'nothing new since following: no notification');
insert into public.products(id, shop_id, name, price, condition, listing_status, published_at, status) values
  ('sf-n1', 'sf-live', 'SF New one', 150, 'Good', 'published', now() - interval '2 hours', 'available'),
  ('sf-n2', 'sf-live', 'SF New two', 160, 'Good', 'published', now() - interval '2 hours', 'available');
select pg_temp.ok(public.finds_notify_followers() = 2, 'two new pieces: each follower gets one notification');
select pg_temp.ok((select title from public.finds_notifications where user_id = '71000000-0000-4000-8000-000000000002' and kind = 'new_pieces') = 'SF Live added 2 new pieces', 'the notification counts the new pieces');
select pg_temp.ok((select link from public.finds_notifications where user_id = '71000000-0000-4000-8000-000000000002' and kind = 'new_pieces') = '#/shop/sf-live', 'the notification opens the shop');
insert into public.products(id, shop_id, name, price, condition, listing_status, published_at, status) values
  ('sf-n3', 'sf-live', 'SF New three', 170, 'Good', 'published', now() + interval '1 minute', 'available');
select pg_temp.ok(public.finds_notify_followers() = 0, 'another piece the same day waits: no second notification');
-- A day later: the first two were announced 21 hours ago, the third came after.
update public.shop_follows set last_notified_at = now() - interval '21 hours';
update public.products set published_at = now() - interval '22 hours' where id in ('sf-n1', 'sf-n2');
update public.products set published_at = now() - interval '1 hour' where id = 'sf-n3';
select pg_temp.ok(public.finds_notify_followers() = 2, 'the next day the waiting piece is announced');
select pg_temp.ok((select title from public.finds_notifications where user_id = '71000000-0000-4000-8000-000000000002' and kind = 'new_pieces' order by id desc limit 1) = 'SF Live added 1 new piece', 'only what is new since the last notification is counted');
update public.shop_follows set last_notified_at = now() - interval '21 hours';
update public.products set published_at = now() - interval '22 hours' where id = 'sf-n3';
update public.shop_follows set notify = false where user_id = '71000000-0000-4000-8000-000000000003';
update public.profiles set notify_new_pieces = false where id = '71000000-0000-4000-8000-000000000002';
insert into public.products(id, shop_id, name, price, condition, listing_status, published_at, status) values
  ('sf-n4', 'sf-live', 'SF New four', 180, 'Good', 'published', now() - interval '1 hour', 'available');
select pg_temp.ok(public.finds_notify_followers() = 0, 'a muted shop and a buyer who turned these off get nothing');
set local role authenticated;
select pg_temp.act('71000000-0000-4000-8000-000000000002');
select public.set_notify_new_pieces(true);
reset role;
select pg_temp.ok((select notify_new_pieces from public.profiles where id = '71000000-0000-4000-8000-000000000002'), 'a buyer turns new-piece notifications back on');
select pg_temp.ok(public.finds_notify_followers() = 1, 'and gets the waiting notification');
insert into auth.users(id, email, aud, role, instance_id) values ('71000000-0000-4000-8000-000000000005', 'sf-owner-follow@finds.invalid', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update public.shop_follows set last_notified_at = now() - interval '21 hours';
select pg_temp.ok(not exists (select 1 from public.finds_notifications where user_id = '71000000-0000-4000-8000-000000000001' and kind = 'new_pieces'), 'a seller is never told about their own new pieces');

-- Deleting the account takes saves and follows with it.
delete from auth.users where id = '71000000-0000-4000-8000-000000000002';
select pg_temp.ok(not exists (select 1 from public.saved_pieces where user_id = '71000000-0000-4000-8000-000000000002')
  and not exists (select 1 from public.shop_follows where user_id = '71000000-0000-4000-8000-000000000002'), 'deleting an account removes its saves and follows');

select 'saved and follows: all checks passed' as result;
rollback;
