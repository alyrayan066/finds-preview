-- Demo finance data for the LOCAL test copy only, so the console's charts,
-- forecasts and collections have something to show. Never run this against
-- the live project.
--   docker exec -i supabase_db_finds-preview psql -U postgres -v ON_ERROR_STOP=1 < tools/local/demo_finance.sql
\set QUIET on
do $$ begin
  if not exists (select 1 from auth.users where email = 'admin@finds.test') then
    raise exception 'This is not the local test copy (admin@finds.test is missing). Stopping.';
  end if;
  if exists (select 1 from public.shops where id like 'demo-%') then
    raise exception 'Demo finance data is already loaded. Reset the local copy to load it again.';
  end if;
end $$;

begin;
select setseed(0.15);

insert into public.shops(id, name, status, commission_live_at, commission_free_days, other_cities_days, created_at) values
  ('demo-atelier-noor', 'TEST Atelier Noor', 'live', now() - interval '150 days', 14, '3-5', now() - interval '155 days'),
  ('demo-second-tide', 'TEST Second Tide', 'live', now() - interval '95 days', 14, '3-5', now() - interval '100 days'),
  ('demo-kiosk-91', 'TEST Kiosk 91', 'live', now() - interval '40 days', 14, '3-5', now() - interval '45 days'),
  ('demo-fresh-rack', 'TEST Fresh Rack', 'live', now() - interval '6 days', 14, '3-5', now() - interval '9 days'),
  ('demo-no-start', 'TEST No Start Date', 'live', null, 14, '3-5', now() - interval '30 days');

create temp table demo_plan as
with shops as (
  select * from (values ('demo-atelier-noor', 150, 0.55), ('demo-second-tide', 95, 0.45), ('demo-kiosk-91', 40, 0.5), ('demo-fresh-rack', 6, 0.4), ('demo-no-start', 30, 0.15)) v(shop, age, daily)
), days as (
  select shop, d, daily from shops, generate_series(1, age) d
)
select shop, d as days_ago, row_number() over () as n,
  (250 + floor(random() * 22) * 50)::numeric as price,
  case when random() < 0.08 then 'cancelled' when random() < 0.04 then 'returned' when d <= 4 then 'shipped' else 'completed' end as final
from days, generate_series(1, 3) k
where random() < daily * (case when k = 1 then 1 else 0.35 end) * (0.7 + 0.6 * (1 - d::numeric / 160));

insert into public.products(id, shop_id, name, price, status)
select 'demo-p' || n, shop, 'Demo piece ' || n, price, 'sold' from demo_plan;

insert into public.orders(product_id, shop_id, product_name, price, buyer_name, phone, city, address, delivery_days, status, created_at)
select 'demo-p' || n, shop, 'Demo piece ' || n, price, 'Demo buyer', '+2010000' || lpad(n::text, 5, '0'), 'Alexandria', 'Demo street', '1-2', 'confirmed',
  date_trunc('day', now()) - days_ago * interval '1 day' + (9 + floor(random() * 12)) * interval '1 hour'
from demo_plan;

update public.orders o set status = 'shipped', shipped_at = o.created_at + interval '2 days', preparing_at = o.created_at + interval '1 day'
from demo_plan p where o.product_id = 'demo-p' || p.n and p.final in ('shipped', 'completed', 'returned');
update public.orders o set status = 'completed', completed_at = least(now(), o.created_at + interval '4 days'), completed_via = 'buyer', delivered_at = o.created_at + interval '3 days'
from demo_plan p where o.product_id = 'demo-p' || p.n and p.final in ('completed', 'returned');
update public.orders o set status = 'returned', ended_at = least(now(), o.completed_at + interval '2 days')
from demo_plan p where o.product_id = 'demo-p' || p.n and p.final = 'returned';
update public.orders o set status = 'cancelled', cancel_reason = 'buyer_cancelled', ended_at = o.created_at + interval '1 day'
from demo_plan p where o.product_id = 'demo-p' || p.n and p.final = 'cancelled';
update public.finds_commissions c set sold_at = o.completed_at, voided_at = case when c.status = 'Void' then o.ended_at end
from public.orders o where c.order_id = o.id and o.shop_id like 'demo-%';
commit;

-- Payments and an adjustment, through the same admin functions the console uses.
begin;
select set_config('request.jwt.claims', json_build_object('sub', (select id from auth.users where email = 'admin@finds.test'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.admin_record_commission_payment('demo-atelier-noor', 600, (current_date - 60), 'instapay', 'IP-58210', null);
select public.admin_record_commission_payment('demo-atelier-noor', 450, (current_date - 25), 'bank_transfer', 'CIB-7731', 'Paid for October');
select public.admin_record_commission_payment('demo-second-tide', 300, (current_date - 20), 'cash', null, 'Handed over at the pop-up');
select public.admin_commission_adjustment('demo-second-tide', -25, 'Goodwill credit: courier lost one parcel');
select public.admin_commission_adjustment('demo-kiosk-91', 40, 'Late cancellation fee agreed with the seller');
commit;

insert into public.finds_commission_payments(shop_id, amount, reference, status, sent_at)
values ('demo-kiosk-91', 120, 'IP-90044', 'Sent', now() - interval '1 day');

select s.id, s.name, count(o.*) filter (where o.status = 'completed') completed, b.balance
from public.shops s left join public.orders o on o.shop_id = s.id
left join public.finds_commission_balances() b on b.shop_id = s.id
where s.id like 'demo-%' group by s.id, s.name, b.balance order by 1;
