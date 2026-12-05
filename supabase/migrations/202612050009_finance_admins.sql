-- Stage 15: commission collection (partial payments recorded by an admin),
-- manual balance adjustments, an admin-only finance snapshot, and an owner
-- who can invite and revoke other admins.
--
-- Commission amounts are still created only by finds_commission_order(); this
-- migration never inserts, changes or deletes existing commissions, payments,
-- orders or balances.
begin;

-- ---------------------------------------------------------------------------
-- Payments recorded directly by an admin (any amount, so partial payments work)
-- ---------------------------------------------------------------------------
alter table public.finds_commission_payments
  add column method text check (method in ('instapay','bank_transfer','cash','other')),
  add column paid_on date,
  add column note text not null default '' check (length(note) <= 500),
  add column recorded_by uuid references auth.users(id);

create table public.finds_commission_adjustments (
  id bigint generated always as identity primary key,
  shop_id text not null references public.shops(id),
  amount numeric(12,2) not null check (amount <> 0 and abs(amount) <= 1000000),
  reason text not null check (length(trim(reason)) between 3 and 500),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);
create index finds_commission_adjustments_shop on public.finds_commission_adjustments (shop_id);
alter table public.finds_commission_adjustments enable row level security;
revoke all on public.finds_commission_adjustments from public, anon, authenticated;
grant select on public.finds_commission_adjustments to authenticated;
grant all on public.finds_commission_adjustments to service_role;
create policy commission_adjustments_read on public.finds_commission_adjustments for select to authenticated
  using (public.owns_finds_shop(shop_id) or public.is_finds_admin());

alter table public.finds_commission_events drop constraint finds_commission_events_action_check;
alter table public.finds_commission_events add column adjustment_id bigint references public.finds_commission_adjustments(id);
alter table public.finds_commission_events add constraint finds_commission_events_action_check
  check (action in ('sale','reversal','payment_sent','payment_received','payment_recorded','adjustment'));

-- Balance = commissions that still stand + adjustments - payments received.
-- Positive: the shop owes Finds. Negative: a credit.
create or replace function public.finds_commission_balances() returns table(shop_id text, balance numeric)
language sql stable security definer set search_path = '' as $$
  select s.id,
    coalesce((select sum(c.amount) from public.finds_commissions c where c.shop_id = s.id and c.status <> 'Void'), 0)
    + coalesce((select sum(a.amount) from public.finds_commission_adjustments a where a.shop_id = s.id), 0)
    - coalesce((select sum(p.amount) from public.finds_commission_payments p where p.shop_id = s.id and p.status = 'Received'), 0)
  from public.shops s where public.owns_finds_shop(s.id) or public.is_finds_admin()
$$;

-- Marks the oldest unpaid commissions as Paid while received money covers them.
-- Never marks anything Paid without received money; never un-marks.
create function public.finds_settle_commissions(p_shop text, p_payment bigint) returns integer
language plpgsql security definer set search_path = '' as $$
declare available numeric; r record; n int = 0;
begin
  available = coalesce((select sum(amount) from public.finds_commission_payments where shop_id = p_shop and status = 'Received'), 0)
    - coalesce((select sum(amount) from public.finds_commissions where shop_id = p_shop and status = 'Paid'), 0);
  for r in select id, amount from public.finds_commissions where shop_id = p_shop and status = 'Unpaid' order by sold_at, id loop
    exit when r.amount > available;
    available = available - r.amount;
    update public.finds_commissions set status = 'Paid', paid_at = now() where id = r.id;
    insert into public.finds_payment_items(payment_id, commission_id) values (p_payment, r.id) on conflict do nothing;
    n = n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.finds_settle_commissions(text,bigint) from public, anon, authenticated;

create function public.admin_record_commission_payment(
  p_shop text, p_amount numeric, p_paid_on date, p_method text, p_reference text default null, p_note text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare pid bigint; settled int; sh public.shops%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  select * into sh from public.shops where id = p_shop;
  if not found then raise exception 'Shop not found'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter an amount above 0 with at most 2 decimals'; end if;
  if p_paid_on is null or p_paid_on > (now() at time zone 'Africa/Cairo')::date or p_paid_on < date '2026-01-01' then
    raise exception 'Enter the date the money arrived (not in the future)'; end if;
  if p_method is null or p_method not in ('instapay','bank_transfer','cash','other') then raise exception 'Choose how the seller paid'; end if;
  if length(coalesce(p_reference, '')) > 200 or length(coalesce(p_note, '')) > 500 then raise exception 'Reference or note is too long'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finds-commission:' || p_shop, 0));
  insert into public.finds_commission_payments(shop_id, amount, reference, status, sent_at, received_at, received_by, method, paid_on, note, recorded_by)
  values (p_shop, p_amount, nullif(trim(coalesce(p_reference, '')), ''), 'Received', now(), now(), auth.uid(), p_method, p_paid_on,
          trim(coalesce(p_note, '')), auth.uid())
  returning id into pid;
  settled = public.finds_settle_commissions(p_shop, pid);
  insert into public.finds_commission_events(shop_id, payment_id, action, actor_id) values (p_shop, pid, 'payment_recorded', auth.uid());
  perform public.finds_log('shop', p_shop, pid::text, 'Commission payment recorded: EGP ' || p_amount || ' (' || p_method || ')');
  return jsonb_build_object('id', pid, 'settled', settled,
    'balance', (select balance from public.finds_commission_balances() b where b.shop_id = p_shop));
end $$;
revoke all on function public.admin_record_commission_payment(text,numeric,date,text,text,text) from public, anon, authenticated;
grant execute on function public.admin_record_commission_payment(text,numeric,date,text,text,text) to authenticated;

-- Confirming a seller-reported payment also settles commissions oldest-first,
-- so partial and full payments behave the same way.
create or replace function public.finds_payment_received(p_payment bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.finds_commission_payments%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin only'; end if;
  select * into p from public.finds_commission_payments where id = p_payment;
  if not found then raise exception 'Payment not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finds-commission:' || p.shop_id, 0));
  update public.finds_commission_payments set status = 'Received', received_at = now(), received_by = auth.uid()
    where id = p_payment and status = 'Sent';
  if not found then raise exception 'Payment already received'; end if;
  update public.finds_commissions set status = 'Paid', paid_at = now()
    where status = 'Unpaid' and id in (select commission_id from public.finds_payment_items where payment_id = p_payment);
  perform public.finds_settle_commissions(p.shop_id, p_payment);
  insert into public.finds_commission_events(shop_id, payment_id, action, actor_id) values (p.shop_id, p_payment, 'payment_received', auth.uid());
end $$;

create function public.admin_commission_adjustment(p_shop text, p_amount numeric, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare aid bigint;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  if not exists (select 1 from public.shops where id = p_shop) then raise exception 'Shop not found'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 1000000 or p_amount <> round(p_amount, 2) then
    raise exception 'Enter a non-zero amount with at most 2 decimals'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'Explain the adjustment'; end if;
  if length(p_reason) > 500 then raise exception 'Reason is too long (500 characters max)'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finds-commission:' || p_shop, 0));
  insert into public.finds_commission_adjustments(shop_id, amount, reason, created_by)
  values (p_shop, p_amount, trim(p_reason), auth.uid()) returning id into aid;
  insert into public.finds_commission_events(shop_id, adjustment_id, action, actor_id) values (p_shop, aid, 'adjustment', auth.uid());
  perform public.finds_log('shop', p_shop, aid::text, 'Balance adjusted by EGP ' || p_amount || ': ' || trim(p_reason));
  return jsonb_build_object('id', aid, 'balance', (select balance from public.finds_commission_balances() b where b.shop_id = p_shop));
end $$;
revoke all on function public.admin_commission_adjustment(text,numeric,text) from public, anon, authenticated;
grant execute on function public.admin_commission_adjustment(text,numeric,text) to authenticated;

-- The seller hears about a payment an admin recorded directly.
create or replace function public.finds_notify_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare seller uuid; shop_name text;
begin
  select owner_id, name into seller, shop_name from public.shops where id = new.shop_id;
  if tg_op = 'INSERT' and new.status = 'Sent' then
    perform public.finds_notify_admins('payment_sent', shop_name || ' reported a payment', 'EGP ' || new.amount || ' via InstaPay. Check it, then mark it received.', '#/dashboard/commissions');
  elsif tg_op = 'INSERT' and new.status = 'Received' then
    perform public.finds_notify(seller, 'payment_received', 'Payment received', 'Finds recorded your payment of EGP ' || new.amount || '.', '#/dashboard/balance');
  elsif tg_op = 'UPDATE' and new.status = 'Received' and old.status is distinct from 'Received' then
    perform public.finds_notify(seller, 'payment_received', 'Payment received', 'Finds received your payment of EGP ' || new.amount || '.', '#/dashboard/balance');
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Owner and admins
-- ---------------------------------------------------------------------------
alter table public.profiles add column is_owner boolean not null default false;
create unique index profiles_one_owner on public.profiles (is_owner) where is_owner;
alter table public.profiles add constraint profiles_owner_is_admin check (not is_owner or role = 'admin');
-- Initial owner: only when there is exactly one admin, that admin becomes the owner.
update public.profiles set is_owner = true
  where role = 'admin' and (select count(*) from public.profiles where role = 'admin') = 1
    and not exists (select 1 from public.profiles where is_owner);

create function public.is_finds_owner() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and is_owner)
$$;
revoke all on function public.is_finds_owner() from public, anon;
grant execute on function public.is_finds_owner() to authenticated;

create function public.admin_list_admins() returns table(id uuid, email text, full_name text, is_owner boolean,
  created_at timestamptz, last_sign_in_at timestamptz, invited_pending boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  return query select p.id, u.email::text, p.full_name, p.is_owner, p.created_at, u.last_sign_in_at,
      (u.last_sign_in_at is null)
    from public.profiles p join auth.users u on u.id = p.id where p.role = 'admin' order by p.is_owner desc, p.created_at;
end $$;
revoke all on function public.admin_list_admins() from public, anon, authenticated;
grant execute on function public.admin_list_admins() to authenticated;

-- Revoking turns the account into an ordinary buyer account. Every admin check
-- reads the role from this table, so access ends immediately.
create function public.owner_revoke_admin(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare em text;
begin
  if not public.is_finds_owner() then raise exception 'Only the owner can remove admins'; end if;
  if p_user = auth.uid() then raise exception 'You can''t remove your own admin access'; end if;
  update public.profiles set role = 'buyer' where id = p_user and role = 'admin' and not is_owner;
  if not found then raise exception 'That account isn''t a removable admin'; end if;
  select email into em from auth.users where id = p_user;
  perform public.finds_log('account', null, p_user::text, 'Admin access removed for ' || coalesce(em, p_user::text));
end $$;
revoke all on function public.owner_revoke_admin(uuid) from public, anon, authenticated;
grant execute on function public.owner_revoke_admin(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- One read for the finance dashboards. Admin only. Read-only.
-- ---------------------------------------------------------------------------
create function public.admin_finance_snapshot() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  return jsonb_build_object(
    'generated_at', now(),
    'settings', (select to_jsonb(s) from public.finds_order_settings s where singleton),
    'shops', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'name', s.name, 'status', s.status, 'created_at', s.created_at,
        'commission_live_at', s.commission_live_at, 'commission_free_days', s.commission_free_days,
        'instagram', s.instagram, 'owner_id', s.owner_id, 'owner_email', u.email, 'owner_name', p.full_name,
        'owner_phone', p.phone, 'owner_joined_at', u.created_at, 'owner_last_sign_in_at', u.last_sign_in_at,
        'balance', b.balance) order by s.name)
      from public.shops s
      left join auth.users u on u.id = s.owner_id
      left join public.profiles p on p.id = s.owner_id
      left join public.finds_commission_balances() b on b.shop_id = s.id), '[]'),
    'commissions', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'shop_id', c.shop_id, 'order_id', c.order_id, 'product_id', c.product_id, 'product_name', c.product_name, 'price', c.price,
        'rate', c.rate, 'amount', c.amount, 'status', c.status, 'sold_at', c.sold_at, 'paid_at', c.paid_at,
        'voided_at', c.voided_at) order by c.sold_at) from public.finds_commissions c), '[]'),
    'payments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'shop_id', p.shop_id, 'amount', p.amount, 'reference', p.reference, 'status', p.status,
        'sent_at', p.sent_at, 'received_at', p.received_at, 'method', p.method, 'paid_on', p.paid_on, 'note', p.note,
        'recorded_by', ru.email, 'reported_by_seller', p.sent_by is not null and p.recorded_by is null) order by p.sent_at)
      from public.finds_commission_payments p left join auth.users ru on ru.id = coalesce(p.recorded_by, p.received_by)), '[]'),
    'adjustments', coalesce((select jsonb_agg(jsonb_build_object(
        'id', a.id, 'shop_id', a.shop_id, 'amount', a.amount, 'reason', a.reason, 'created_at', a.created_at,
        'created_by', au.email) order by a.created_at)
      from public.finds_commission_adjustments a left join auth.users au on au.id = a.created_by), '[]'),
    'orders', coalesce((select jsonb_agg(jsonb_build_object(
        'id', o.id, 'order_number', o.order_number, 'shop_id', o.shop_id, 'product_id', o.product_id, 'product_name', o.product_name, 'price', o.price,
        'status', o.status, 'created_at', o.created_at, 'preparing_at', o.preparing_at, 'shipped_at', o.shipped_at,
        'delivered_at', o.delivered_at, 'completed_at', o.completed_at, 'ended_at', o.ended_at,
        'cancel_reason', o.cancel_reason, 'delivery_days', o.delivery_days, 'needs_review', o.needs_review) order by o.created_at)
      from public.orders o), '[]')
  );
end $$;
revoke all on function public.admin_finance_snapshot() from public, anon, authenticated;
grant execute on function public.admin_finance_snapshot() to authenticated;

-- ---------------------------------------------------------------------------
-- Commission start dates are never invented. Shops that are already live (or
-- suspended) without a start date are marked so that going live again never
-- starts their clock automatically; only an admin setting the date explicitly
-- (finds_set_commission_terms) does. New shops still start on their first launch.
-- ---------------------------------------------------------------------------
alter table public.shops add column commission_start_manual boolean not null default false;
update public.shops set commission_start_manual = true where status <> 'draft' and commission_live_at is null;

create or replace function public.admin_save_shop(p_shop text, p_status text, p_trust text, p_sort integer) returns void
language plpgsql security definer set search_path = '' as $$
declare sh public.shops%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  if p_status not in ('draft','live','suspended') or p_trust not in ('new','trusted') or p_sort is null then raise exception 'Invalid shop settings'; end if;
  select * into sh from public.shops where id = p_shop for update;
  if not found then raise exception 'Shop not found'; end if;
  update public.shops set status = p_status, trust_level = p_trust, sort_order = p_sort,
    -- Going live starts the commission clock if it was never set, except for
    -- shops whose start date must be set by hand.
    commission_live_at = case when p_status = 'live' and sh.status <> 'live' and commission_live_at is null and not commission_start_manual then now() else commission_live_at end
  where id = sh.id;
  if sh.status <> p_status then perform public.finds_log('shop', sh.id, sh.id, 'Shop status: ' || sh.status || ' → ' || p_status); end if;
  if sh.trust_level <> p_trust then perform public.finds_log('shop', sh.id, sh.id, 'Trust level: ' || sh.trust_level || ' → ' || p_trust); end if;
end $$;

-- Lets the invite function refuse an email that already has an account before
-- it generates any link (generating one would replace a pending seller's link).
create function public.finds_email_has_account(p_email text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.users where lower(email) = lower(trim(p_email)))
$$;
revoke all on function public.finds_email_has_account(text) from public, anon, authenticated;
grant execute on function public.finds_email_has_account(text) to service_role;

commit;
