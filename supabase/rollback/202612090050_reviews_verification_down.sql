-- Undo 202612090050_reviews_verification.sql. Deletes every review and verification mark.
begin;
drop function if exists public.set_shop_verified(text, boolean, text);
drop function if exists public.moderate_review(bigint, boolean, text);
drop function if exists public.reply_to_review(bigint, text);
drop function if exists public.submit_review(text, integer, text);
drop function if exists public.my_reviewable_orders();
drop view if exists public.buyer_shop_stats;
drop view if exists public.buyer_reviews;
drop table if exists public.shop_verifications;
drop table if exists public.shop_reviews;
delete from public.finds_notifications where kind in ('review_new', 'review_reply', 'review_hidden');
commit;
