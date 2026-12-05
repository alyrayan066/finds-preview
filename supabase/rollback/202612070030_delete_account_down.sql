-- Undo 202612070030_delete_account.sql. Fails if any record already points at a deleted account
-- (those rows have a null person now); that history cannot be restored.
begin;
drop function if exists public.delete_my_account(text);
alter table public.status_log drop constraint status_log_actor_id_fkey,
  add constraint status_log_actor_id_fkey foreign key (actor_id) references auth.users(id);
alter table public.finds_commissions drop constraint finds_commissions_sold_by_fkey,
  add constraint finds_commissions_sold_by_fkey foreign key (sold_by) references auth.users(id);
alter table public.finds_commission_events drop constraint finds_commission_events_actor_id_fkey,
  add constraint finds_commission_events_actor_id_fkey foreign key (actor_id) references auth.users(id);
alter table public.finds_commission_payments drop constraint finds_commission_payments_sent_by_fkey,
  add constraint finds_commission_payments_sent_by_fkey foreign key (sent_by) references auth.users(id);
alter table public.finds_commission_payments drop constraint finds_commission_payments_received_by_fkey,
  add constraint finds_commission_payments_received_by_fkey foreign key (received_by) references auth.users(id);
alter table public.finds_commission_payments drop constraint finds_commission_payments_recorded_by_fkey,
  add constraint finds_commission_payments_recorded_by_fkey foreign key (recorded_by) references auth.users(id);
alter table public.finds_commission_adjustments drop constraint finds_commission_adjustments_created_by_fkey,
  add constraint finds_commission_adjustments_created_by_fkey foreign key (created_by) references auth.users(id);
alter table public.shops drop constraint shops_owner_id_fkey,
  add constraint shops_owner_id_fkey foreign key (owner_id) references auth.users(id);
commit;
