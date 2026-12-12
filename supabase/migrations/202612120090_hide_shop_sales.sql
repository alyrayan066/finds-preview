-- Shop sales numbers are private: only the shop's owner (seller dashboard) and admins see them.
--
-- * buyer_shop_stats (read by anyone, including signed-out visitors) no longer has completed_orders.
--   Reviews, rating, typical dispatch time and the "Verified by Finds" mark are unchanged.
-- * Nothing is deleted: orders, their statuses and every dashboard and finance figure stay as they are.
-- Rollback: supabase/rollback/202612120090_hide_shop_sales_down.sql

begin;

drop view public.buyer_shop_stats;
create view public.buyer_shop_stats with (security_barrier = true) as
  select s.id as shop_id,
    (select count(*)::int from public.shop_reviews r where r.shop_id = s.id and r.status = 'visible') as review_count,
    (select round(avg(r.rating), 1) from public.shop_reviews r where r.shop_id = s.id and r.status = 'visible') as rating,
    (select case when count(*) >= 5 then round(percentile_cont(0.5) within group (order by extract(epoch from o.shipped_at - o.created_at) / 3600)::numeric, 0)::int end
       from public.orders o where o.shop_id = s.id and o.shipped_at is not null and o.shipped_at >= o.created_at) as dispatch_hours,
    v.verified_at, v.note as verified_note
  from public.shops s left join public.shop_verifications v on v.shop_id = s.id
  where s.status = 'live';
-- Same permissions the view has today (checked on the live database): visitors and signed-in users can read it;
-- service_role keeps its existing non-read privileges. Nothing else changes.
revoke all on public.buyer_shop_stats from public, anon, authenticated, service_role;
grant select, truncate, references, trigger, maintain on public.buyer_shop_stats to anon, authenticated;
grant truncate, references, trigger, maintain on public.buyer_shop_stats to service_role;

commit;
