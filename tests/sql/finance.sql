-- Finance and admin checks for migration 202612050009. Runs inside one
-- transaction and rolls everything back. LOCAL DATABASE ONLY:
--   docker exec -i supabase_db_finds-preview psql -U postgres -v ON_ERROR_STOP=1 < tests/sql/finance.sql
\set QUIET on
begin;
create temp table t_ids(k text primary key, v text);
grant all on t_ids to authenticated;

create function pg_temp.as_user(email text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users u where u.email = as_user.email), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ok(cond boolean, what text) returns void language plpgsql as $$
begin
  if cond then raise notice 'ok   %', what; else raise exception 'FAIL %', what; end if;
end $$;
create function pg_temp.bal(shop text) returns numeric language sql as $$
  select coalesce(sum(c.amount) filter (where c.status <> 'Void'), 0) from public.finds_commissions c where c.shop_id = shop
$$;

-- A shop that went live 30 days ago with 14 free days, and five orders.
insert into public.shops(id, name, status, commission_live_at, commission_free_days, other_cities_days)
values ('fin-test', 'Finance Test', 'live', now() - interval '30 days', 14, '3');
insert into public.products(id, shop_id, name, price) select 'fin-p' || g, 'fin-test', 'Piece ' || g, 100 * g from generate_series(1, 6) g;
insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, delivery_days, status, created_at)
values
  ('fin-p1', 'fin-test', 'Piece 1', 100, 'B', '+201000000001', 'Alexandria', 'x', '1-2', 'confirmed', now() - interval '25 days'),
  ('fin-p2', 'fin-test', 'Piece 2', 200, 'B', '+201000000002', 'Alexandria', 'x', '1-2', 'confirmed', now() - interval '10 days'),
  ('fin-p3', 'fin-test', 'Piece 3', 300, 'B', '+201000000003', 'Alexandria', 'x', '1-2', 'confirmed', now() - interval '5 days'),
  ('fin-p4', 'fin-test', 'Piece 4', 400, 'B', '+201000000004', 'Alexandria', 'x', '1-2', 'confirmed', now() - interval '4 days'),
  ('fin-p5', 'fin-test', 'Piece 5', 555.55, 'B', '+201000000005', 'Alexandria', 'x', '1-2', 'confirmed', now() - interval '3 days');
select pg_temp.as_user('admin@finds.test');
reset role;
select public.finds_set_order_status(id, 'completed', 'Admin', null, null, null, 'admin') from public.orders where product_id in ('fin-p1','fin-p2','fin-p3','fin-p5');
select public.finds_set_order_status(id, 'cancelled', 'Admin', null, null, 'buyer_cancelled') from public.orders where product_id = 'fin-p4';
reset role;

select pg_temp.ok((select rate from public.finds_commissions where product_id = 'fin-p1') = 0, 'order placed inside the 14 free days is charged 0%');
select pg_temp.ok((select amount from public.finds_commissions where product_id = 'fin-p2') = 20, 'order placed after the free period is charged 10% (EGP 20 on 200)');
select pg_temp.ok((select amount from public.finds_commissions where product_id = 'fin-p5') = 55.56, '10% of 555.55 rounds to 55.56');
select pg_temp.ok(not exists (select 1 from public.finds_commissions where product_id = 'fin-p4'), 'cancelled order creates no commission');
select pg_temp.ok(pg_temp.bal('fin-test') = 105.56, 'commission total 0 + 20 + 30 + 55.56');

-- A completed order that is returned loses its commission.
select pg_temp.as_user('admin@finds.test');
reset role;
select public.finds_set_order_status(id, 'returned', 'Admin', 'test') from public.orders where product_id = 'fin-p5';
reset role;
select pg_temp.ok((select status from public.finds_commissions where product_id = 'fin-p5') = 'Void', 'returned order voids its commission');
select pg_temp.ok((select balance from public.finds_commission_balances() where shop_id = 'fin-test') = 50, 'balance is 50 after the return');

-- Partial payment: 25 covers the 0% row and the oldest 20, not the 30.
select pg_temp.as_user('admin@finds.test');
select public.admin_record_commission_payment('fin-test', 25, (now() at time zone 'Africa/Cairo')::date, 'instapay', 'IP-1', 'first half');
reset role;
select pg_temp.ok((select balance from public.finds_commission_balances() where shop_id = 'fin-test') = 25, 'partial payment of 25 leaves 25 owed');
select pg_temp.ok((select status from public.finds_commissions where product_id = 'fin-p2') = 'Paid', 'oldest charged commission marked Paid');
select pg_temp.ok((select status from public.finds_commissions where product_id = 'fin-p3') = 'Unpaid', 'commission not fully covered stays Unpaid');
select pg_temp.ok((select count(*) from public.orders where shop_id = 'fin-test' and status = 'completed') = 3
  and (select max(updated_at) from public.orders where shop_id = 'fin-test') < now() + interval '1 second', 'orders untouched by commission payment');

-- Second payment settles the rest.
select pg_temp.as_user('admin@finds.test');
select public.admin_record_commission_payment('fin-test', 25, (now() at time zone 'Africa/Cairo')::date, 'cash', null, null);
reset role;
select pg_temp.ok((select balance from public.finds_commission_balances() where shop_id = 'fin-test') = 0, 'second payment clears the balance');
select pg_temp.ok((select count(*) from public.finds_commissions where shop_id = 'fin-test' and status = 'Unpaid') = 0, 'every standing commission is Paid');
select pg_temp.ok((select count(*) from public.finds_commission_payments where shop_id = 'fin-test' and status = 'Received') = 2, 'two payments recorded');

-- Adjustments move the balance both ways and are logged.
select pg_temp.as_user('admin@finds.test');
select public.admin_commission_adjustment('fin-test', 12.50, 'Late delivery penalty agreed with seller');
select public.admin_commission_adjustment('fin-test', -2.50, 'Goodwill credit');
reset role;
select pg_temp.ok((select balance from public.finds_commission_balances() where shop_id = 'fin-test') = 10, 'adjustments +12.50 and -2.50 give 10 owed');
select pg_temp.ok((select count(*) from public.finds_commission_events where shop_id = 'fin-test' and action = 'adjustment') = 2, 'adjustments are in the commission history');

-- Validation.
select pg_temp.as_user('admin@finds.test');
do $$ begin perform public.admin_record_commission_payment('fin-test', 0, current_date, 'cash'); raise exception 'FAIL zero payment accepted';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   zero payment refused'; end $$;
do $$ begin perform public.admin_record_commission_payment('fin-test', 10.555, current_date, 'cash'); raise exception 'FAIL 3 decimals accepted';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   amount with 3 decimals refused'; end $$;
do $$ begin perform public.admin_record_commission_payment('fin-test', 10, current_date + 2, 'cash'); raise exception 'FAIL future date accepted';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   future payment date refused'; end $$;
do $$ begin perform public.admin_record_commission_payment('fin-test', 10, current_date, 'paypal'); raise exception 'FAIL bad method accepted';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   unknown payment method refused'; end $$;
do $$ begin perform public.admin_commission_adjustment('fin-test', 5, ''); raise exception 'FAIL adjustment without reason';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   adjustment without a reason refused'; end $$;
reset role;

-- Who can do what.
select pg_temp.as_user('seller.loop@finds.test');
do $$ begin perform public.admin_record_commission_payment('fin-test', 10, current_date, 'cash'); raise exception 'FAIL seller recorded a payment';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   seller cannot record payments'; end $$;
do $$ begin perform public.admin_commission_adjustment('test-velvet-loop', -500, 'my own credit'); raise exception 'FAIL seller adjusted own balance';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   seller cannot adjust their own balance'; end $$;
do $$ begin perform public.admin_finance_snapshot(); raise exception 'FAIL seller read the snapshot';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   seller cannot read the finance snapshot'; end $$;
select pg_temp.ok((select count(*) from public.finds_commission_adjustments where shop_id = 'fin-test') = 0, 'seller cannot see another shop''s adjustments');
select pg_temp.ok((select count(*) from public.finds_commission_balances() where shop_id = 'fin-test') = 0, 'seller cannot see another shop''s balance');
do $$ begin insert into public.finds_commission_adjustments(shop_id, amount, reason) values ('test-velvet-loop', -9, 'direct'); raise exception 'FAIL direct insert';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   no direct writes to adjustments'; end $$;
do $$ begin update public.profiles set role = 'admin' where id = auth.uid(); if found then raise exception 'FAIL seller became admin'; end if; raise notice 'ok   seller cannot make themselves admin (no rows changed)';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   seller cannot make themselves admin'; end $$;
do $$ begin perform public.admin_list_admins(); raise exception 'FAIL seller listed admins';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   seller cannot list admins'; end $$;
reset role;
select pg_temp.as_user('buyer@finds.test');
do $$ begin perform public.admin_finance_snapshot(); raise exception 'FAIL buyer read the snapshot';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   buyer cannot read the finance snapshot'; end $$;
do $$ begin update public.profiles set role = 'admin', is_owner = true where id = auth.uid(); if found then raise exception 'FAIL buyer became admin'; end if; raise notice 'ok   buyer cannot make themselves admin';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   buyer cannot make themselves admin'; end $$;
reset role;
set local role anon;
do $$ begin perform public.admin_finance_snapshot(); raise exception 'FAIL anonymous read the snapshot';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   anonymous visitors cannot read the snapshot'; end $$;
reset role;

-- Snapshot content.
select pg_temp.as_user('admin@finds.test');
insert into t_ids select 'snap', public.admin_finance_snapshot()::text;
reset role;
select pg_temp.ok((select (v::jsonb->'shops') @> '[{"id":"fin-test","balance":10.00}]' from t_ids where k = 'snap'), 'snapshot shop balance matches the balance function');
select pg_temp.ok((select jsonb_array_length(jsonb_path_query_array(v::jsonb, '$.commissions[*] ? (@.shop_id == "fin-test")')) from t_ids where k = 'snap') = 4, 'snapshot lists all 4 commission rows, void included');
select pg_temp.ok((select jsonb_array_length(jsonb_path_query_array(v::jsonb, '$.payments[*] ? (@.shop_id == "fin-test")')) from t_ids where k = 'snap') = 2, 'snapshot lists both payments');

-- Owner and admins.
insert into auth.users(id, email, instance_id, aud, role) values (gen_random_uuid(), 'second.admin@finds.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
insert into public.profiles(id, role) select id, 'admin' from auth.users where email = 'second.admin@finds.test';
insert into t_ids select 'second', id::text from auth.users where email = 'second.admin@finds.test';
insert into t_ids select 'owner', id::text from auth.users where email = 'admin@finds.test';
select pg_temp.as_user('second.admin@finds.test');
select pg_temp.ok(not public.is_finds_owner(), 'a second admin is not the owner');
do $$ begin perform public.owner_revoke_admin((select v::uuid from t_ids where k = 'owner')); raise exception 'FAIL non-owner revoked the owner';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   a non-owner admin cannot remove admins'; end $$;
reset role;
select pg_temp.as_user('admin@finds.test');
select pg_temp.ok(public.is_finds_owner(), 'admin@finds.test is the owner');
select pg_temp.ok((select count(*) from public.admin_list_admins()) = 2, 'owner sees both admins');
do $$ begin perform public.owner_revoke_admin(auth.uid()); raise exception 'FAIL owner removed self';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   owner cannot remove themselves'; end $$;
select public.owner_revoke_admin((select v::uuid from t_ids where k = 'second'));
reset role;
select pg_temp.ok((select p.role from public.profiles p join auth.users u on u.id = p.id where u.email = 'second.admin@finds.test') = 'buyer', 'revoked admin becomes a buyer account');
select pg_temp.as_user('second.admin@finds.test');
do $$ begin perform public.admin_finance_snapshot(); raise exception 'FAIL revoked admin still has access';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   revoked admin loses access immediately'; end $$;
reset role;
do $$ begin update public.profiles set is_owner = true where id = (select id from auth.users where email = 'second.admin@finds.test'); raise exception 'FAIL second owner allowed';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   only one owner, and only an admin can be owner'; end $$;

-- Commission start dates are never invented for shops marked manual.
insert into public.shops(id, name, status, commission_live_at, commission_free_days, other_cities_days, commission_start_manual)
values ('fin-manual', 'Manual Start', 'live', null, 14, '3', true), ('fin-fresh', 'Fresh Shop', 'draft', null, 14, '3', false);
select pg_temp.as_user('admin@finds.test');
select public.admin_save_shop('fin-manual', 'suspended', 'new', 0);
select public.admin_save_shop('fin-manual', 'live', 'new', 0);
select public.admin_save_shop('fin-manual', 'draft', 'new', 0);
select public.admin_save_shop('fin-manual', 'live', 'new', 0);
reset role;
select pg_temp.ok((select commission_live_at from public.shops where id = 'fin-manual') is null, 'a manual-start shop gets no date when it goes live again');
select pg_temp.as_user('admin@finds.test');
select public.admin_save_shop('fin-fresh', 'live', 'new', 0);
select public.finds_set_commission_terms('fin-manual', now() - interval '3 days', 14);
reset role;
select pg_temp.ok((select commission_live_at from public.shops where id = 'fin-fresh') is not null, 'a new shop still starts its clock on first launch');
select pg_temp.ok((select commission_live_at::date from public.shops where id = 'fin-manual') = (now() - interval '3 days')::date, 'an admin can set the manual shop''s date explicitly');
select pg_temp.as_user('admin@finds.test');
do $$ begin perform public.finds_email_has_account('admin@finds.test'); raise exception 'FAIL email lookup open to users';
exception when others then if sqlerrm like 'FAIL%' then raise; end if; raise notice 'ok   email lookup is not callable by signed-in users'; end $$;
reset role;
set local role service_role;
select pg_temp.ok(public.finds_email_has_account(' Admin@Finds.test ') and not public.finds_email_has_account('nobody@finds.test'), 'email lookup works for the invite function only');
reset role;

rollback;
\echo finance.sql finished: all checks passed
