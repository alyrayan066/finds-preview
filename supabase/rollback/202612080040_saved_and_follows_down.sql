-- Undo 202612080040_saved_and_follows.sql. Deletes every saved piece and follow.
begin;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.unschedule(jobid) from cron.job where jobname = 'finds-notify-followers'$q$;
  end if;
end $$;
drop function if exists public.finds_notify_followers();
drop function if exists public.shop_audience(text);
drop function if exists public.my_followed_shops();
drop function if exists public.my_saved_pieces();
drop function if exists public.set_notify_new_pieces(boolean);
drop table if exists public.shop_follows;
drop table if exists public.saved_pieces;
drop function if exists public.finds_saved_follow_guard();
alter table public.profiles drop column if exists notify_new_pieces;
delete from public.finds_notifications where kind = 'new_pieces';
commit;
