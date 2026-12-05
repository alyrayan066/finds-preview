-- People can delete their own account: buyers, sellers and admins.
--
-- One call, one transaction: check the password, check nothing would be left broken,
-- then delete the login. Records other people rely on are kept without the person:
-- orders keep the delivery details the buyer typed (sellers and Finds need them for
-- tracking, returns and commission), and money records keep who/when as "deleted account".
--   * Buyer: always allowed. Saved addresses, notifications and the profile go with the login.
--   * Seller: not while the shop has an open order or owes Finds commission. The shop is
--     suspended (hidden from buyers), kept for its order history, and admins are told.
--   * Admin: allowed. The owner account cannot be deleted.
-- A wrong password counts toward a limit of 5 tries per 15 minutes.
-- Rollback: supabase/rollback/202612070030_delete_account_down.sql

begin;

-- Records that name the person who did something keep the record and forget the person.
alter table public.status_log drop constraint status_log_actor_id_fkey,
  add constraint status_log_actor_id_fkey foreign key (actor_id) references auth.users(id) on delete set null;
alter table public.finds_commissions drop constraint finds_commissions_sold_by_fkey,
  add constraint finds_commissions_sold_by_fkey foreign key (sold_by) references auth.users(id) on delete set null;
alter table public.finds_commission_events drop constraint finds_commission_events_actor_id_fkey,
  add constraint finds_commission_events_actor_id_fkey foreign key (actor_id) references auth.users(id) on delete set null;
alter table public.finds_commission_payments drop constraint finds_commission_payments_sent_by_fkey,
  add constraint finds_commission_payments_sent_by_fkey foreign key (sent_by) references auth.users(id) on delete set null;
alter table public.finds_commission_payments drop constraint finds_commission_payments_received_by_fkey,
  add constraint finds_commission_payments_received_by_fkey foreign key (received_by) references auth.users(id) on delete set null;
alter table public.finds_commission_payments drop constraint finds_commission_payments_recorded_by_fkey,
  add constraint finds_commission_payments_recorded_by_fkey foreign key (recorded_by) references auth.users(id) on delete set null;
alter table public.finds_commission_adjustments drop constraint finds_commission_adjustments_created_by_fkey,
  add constraint finds_commission_adjustments_created_by_fkey foreign key (created_by) references auth.users(id) on delete set null;
alter table public.shops drop constraint shops_owner_id_fkey,
  add constraint shops_owner_id_fkey foreign key (owner_id) references auth.users(id) on delete set null;

create or replace function public.delete_my_account(p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  me public.profiles;
  hash text;
  sh record;
  open_n int;
  owed numeric;
  shop_names text := '';
  a record;
begin
  if uid is null then return jsonb_build_object('error', 'Sign in first.'); end if;
  if not public.order_limit('delete-account', 'user:' || uid::text, 5) then
    return jsonb_build_object('error', 'Too many tries. Wait 15 minutes and try again.');
  end if;
  select encrypted_password into hash from auth.users where id = uid;
  if not found then return jsonb_build_object('error', 'This account no longer exists.'); end if;
  if coalesce(hash, '') = '' or extensions.crypt(coalesce(p_password, ''), hash) <> hash then
    return jsonb_build_object('error', 'That password isn’t right.');
  end if;
  select * into me from public.profiles where id = uid;
  if me.is_owner then
    return jsonb_build_object('error', 'The owner account can’t be deleted.');
  end if;

  for sh in select s.id, s.name from public.shops s where s.owner_id = uid loop
    select count(*) into open_n from public.orders o where o.shop_id = sh.id and o.status not in ('completed', 'returned', 'cancelled');
    if open_n > 0 then
      return jsonb_build_object('error', format('%s has %s open order%s. Finish or cancel %s before deleting your account.', sh.name, open_n, case when open_n = 1 then '' else 's' end, case when open_n = 1 then 'it' else 'them' end));
    end if;
    owed := coalesce((select sum(c.amount) from public.finds_commissions c where c.shop_id = sh.id and c.status <> 'Void'), 0)
      + coalesce((select sum(x.amount) from public.finds_commission_adjustments x where x.shop_id = sh.id), 0)
      - coalesce((select sum(p.amount) from public.finds_commission_payments p where p.shop_id = sh.id and p.status = 'Received'), 0);
    if owed > 0 then
      return jsonb_build_object('error', format('%s still owes Finds EGP %s in commission. Once your payment is confirmed you can delete your account.', sh.name, to_char(owed, 'FM999G999G990D00')));
    end if;
    update public.shops set status = 'suspended' where id = sh.id;
    perform public.finds_log('account', sh.id, sh.id, format('The seller of %s deleted their account. The shop is suspended and hidden from buyers.', sh.name));
    shop_names := shop_names || case when shop_names = '' then '' else ', ' end || sh.name;
  end loop;

  if shop_names <> '' then
    for a in select p.id from public.profiles p where p.role = 'admin' and p.id <> uid loop
      perform public.finds_notify(a.id, 'account', 'A seller deleted their account', format('%s is now suspended and hidden from buyers. Its orders and commission history are kept.', shop_names), '#/dashboard/sellers');
    end loop;
  else
    perform public.finds_log('account', null, null, format('A%s account was deleted by its owner.', case me.role when 'admin' then 'n admin' when 'seller' then ' seller' else ' buyer' end));
  end if;

  delete from auth.users where id = uid;
  return jsonb_build_object('deleted', true);
end $$;
revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;

commit;
