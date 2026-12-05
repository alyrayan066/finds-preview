-- Rollback for 202612100060_site_stats.sql. Deletes the daily visit counts.
begin;
drop function if exists public.site_stats(integer);
drop function if exists public.shop_stats(text, integer);
drop function if exists public.record_view(text, text, text);
drop table if exists public.site_stats_daily;
delete from public.order_request_limits where bucket = 'views';
commit;
