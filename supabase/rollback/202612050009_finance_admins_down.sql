-- Rollback for migration 202612050009_finance_admins. Not applied automatically.
-- Restores the function definitions that were live before the migration and
-- removes everything it added.
--
-- Safe as-is only while no admin-recorded payments or adjustments exist. Once
-- they do, rolling back would delete adjustment records and payment details,
-- and payments recorded by an admin would still count in balances. Export them
-- from Finds Importer (Reports) before running this.
begin;

do $$ begin
  if exists (select 1 from public.finds_commission_adjustments)
     or exists (select 1 from public.finds_commission_payments where recorded_by is not null) then
    raise exception 'Admin-recorded payments or adjustments exist. Export them, then remove this check deliberately if you still want to roll back.';
  end if;
end $$;

drop function if exists public.admin_finance_snapshot();
drop function if exists public.owner_revoke_admin(uuid);
drop function if exists public.admin_list_admins();
drop function if exists public.is_finds_owner();
drop function if exists public.admin_commission_adjustment(text,numeric,text);
drop function if exists public.admin_record_commission_payment(text,numeric,date,text,text,text);
drop function if exists public.finds_settle_commissions(text,bigint);
drop function if exists public.finds_email_has_account(text);

create or replace function public.finds_commission_balances() returns table(shop_id text, balance numeric)
language sql stable security definer set search_path = '' as $$
 select s.id, coalesce((select sum(c.amount) from public.finds_commissions c where c.shop_id=s.id and c.status<>'Void'),0) - coalesce((select sum(p.amount) from public.finds_commission_payments p where p.shop_id=s.id and p.status='Received'),0)
 from public.shops s where public.owns_finds_shop(s.id) or public.is_finds_admin()
$$;

create or replace function public.finds_payment_received(p_payment bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.finds_commission_payments%rowtype; cid bigint;
begin
 if not public.is_finds_admin() then raise exception 'Admin only'; end if;
 select * into p from public.finds_commission_payments where id=p_payment;
 if not found then raise exception 'Payment not found'; end if;
 perform pg_advisory_xact_lock(hashtextextended('finds-commission:'||p.shop_id,0));
 update public.finds_commission_payments set status='Received',received_at=now(),received_by=auth.uid() where id=p_payment and status='Sent';
 if not found then raise exception 'Payment already received'; end if;
 update public.finds_commissions set status='Paid',paid_at=now() where status='Unpaid' and id in (select commission_id from public.finds_payment_items where payment_id=p_payment);
 insert into public.finds_commission_events(shop_id,payment_id,action,actor_id) values(p.shop_id,p_payment,'payment_received',auth.uid());
end $$;

create or replace function public.finds_notify_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare seller uuid; shop_name text;
begin
  select owner_id, name into seller, shop_name from public.shops where id = new.shop_id;
  if tg_op = 'INSERT' and new.status = 'Sent' then
    perform public.finds_notify_admins('payment_sent', shop_name || ' reported a payment', 'EGP ' || new.amount || ' via InstaPay. Check it, then mark it received.', '#/dashboard/commissions');
  elsif tg_op = 'UPDATE' and new.status = 'Received' and old.status is distinct from 'Received' then
    perform public.finds_notify(seller, 'payment_received', 'Payment received', 'Finds received your payment of EGP ' || new.amount || '.', '#/dashboard/balance');
  end if;
  return new;
end $$;

create or replace function public.admin_save_shop(p_shop text, p_status text, p_trust text, p_sort integer) returns void
language plpgsql security definer set search_path = '' as $$
declare sh public.shops%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  if p_status not in ('draft','live','suspended') or p_trust not in ('new','trusted') or p_sort is null then raise exception 'Invalid shop settings'; end if;
  select * into sh from public.shops where id = p_shop for update;
  if not found then raise exception 'Shop not found'; end if;
  update public.shops set status = p_status, trust_level = p_trust, sort_order = p_sort,
    commission_live_at = case when p_status = 'live' and sh.status <> 'live' and commission_live_at is null then now() else commission_live_at end
  where id = sh.id;
  if sh.status <> p_status then perform public.finds_log('shop', sh.id, sh.id, 'Shop status: ' || sh.status || ' → ' || p_status); end if;
  if sh.trust_level <> p_trust then perform public.finds_log('shop', sh.id, sh.id, 'Trust level: ' || sh.trust_level || ' → ' || p_trust); end if;
end $$;

delete from public.finds_commission_events where action in ('payment_recorded','adjustment');
alter table public.finds_commission_events drop constraint finds_commission_events_action_check;
alter table public.finds_commission_events drop column adjustment_id;
alter table public.finds_commission_events add constraint finds_commission_events_action_check
  check (action in ('sale','reversal','payment_sent','payment_received'));
drop table public.finds_commission_adjustments;
alter table public.finds_commission_payments drop column method, drop column paid_on, drop column note, drop column recorded_by;
alter table public.shops drop column commission_start_manual;
alter table public.profiles drop constraint profiles_owner_is_admin;
drop index public.profiles_one_owner;
alter table public.profiles drop column is_owner;

commit;
