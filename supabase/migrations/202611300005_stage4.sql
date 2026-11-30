-- Stage 4. Apply only after Stage 3B. Existing shop launch dates are intentionally unknown.
begin;
alter table public.shops add column commission_live_at timestamptz;
alter table public.shops add column commission_free_days integer not null default 14 check (commission_free_days between 0 and 3650);
-- Never infer a launch date: new and existing shops stay unconfigured.

create table public.finds_commissions (
 id bigint generated always as identity primary key,
 shop_id text not null references public.shops(id), product_id text not null references public.products(id),
 product_name text not null, price numeric(12,2) not null check(price>=0), rate numeric(4,3) not null check(rate in (0,0.1)),
 amount numeric(12,2) not null check(amount>=0), status text not null default 'Unpaid' check(status in ('Unpaid','Paid','Void')),
 sold_at timestamptz not null default now(), sold_by uuid references auth.users(id), paid_at timestamptz, voided_at timestamptz
);
create unique index finds_one_current_commission on public.finds_commissions(product_id) where status <> 'Void';
create table public.finds_commission_payments (
 id bigint generated always as identity primary key, shop_id text not null references public.shops(id),
 amount numeric(12,2) not null check(amount>0), reference text check(length(reference)<=200),
 status text not null default 'Sent' check(status in ('Sent','Received')),
 sent_at timestamptz not null default now(), sent_by uuid references auth.users(id),
 received_at timestamptz, received_by uuid references auth.users(id)
);
create unique index finds_one_pending_payment on public.finds_commission_payments(shop_id) where status='Sent';
create table public.finds_payment_items (
 payment_id bigint not null references public.finds_commission_payments(id),
 commission_id bigint not null references public.finds_commissions(id), primary key(payment_id,commission_id)
);
create table public.finds_commission_events (
 id bigint generated always as identity primary key, shop_id text not null references public.shops(id),
 commission_id bigint references public.finds_commissions(id), payment_id bigint references public.finds_commission_payments(id),
 action text not null check(action in ('sale','reversal','payment_sent','payment_received')),
 actor_id uuid references auth.users(id), occurred_at timestamptz not null default now()
);

alter table public.finds_commissions enable row level security;
alter table public.finds_commission_payments enable row level security;
alter table public.finds_payment_items enable row level security;
alter table public.finds_commission_events enable row level security;
revoke all on public.finds_commissions,public.finds_commission_payments,public.finds_payment_items,public.finds_commission_events from public,anon,authenticated;
grant select on public.finds_commissions,public.finds_commission_payments,public.finds_commission_events to authenticated;
create policy commission_read on public.finds_commissions for select to authenticated using(public.owns_finds_shop(shop_id) or public.is_finds_admin());
create policy commission_payment_read on public.finds_commission_payments for select to authenticated using(public.owns_finds_shop(shop_id) or public.is_finds_admin());
create policy commission_events_read on public.finds_commission_events for select to authenticated using(public.owns_finds_shop(shop_id) or public.is_finds_admin());

-- Existing seller shop-update grants must not allow sellers to alter their commission terms.
create function public.finds_guard_commission_terms() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if (new.commission_live_at is distinct from old.commission_live_at or new.commission_free_days is distinct from old.commission_free_days) and not public.is_finds_admin() then
  raise exception 'Only an admin can change commission terms';
 end if;
 return new;
end $$;
revoke all on function public.finds_guard_commission_terms() from public,anon,authenticated;
create trigger finds_guard_commission_terms before update on public.shops for each row execute function public.finds_guard_commission_terms();

create function public.finds_commission_product() returns trigger language plpgsql security definer set search_path='' as $$
declare s public.shops%rowtype; r numeric(4,3); cid bigint;
begin
 if tg_op='UPDATE' and new.shop_id is distinct from old.shop_id and exists(select 1 from public.finds_commissions where product_id=old.id) then raise exception 'Cannot move a product with commission history'; end if;
 if (tg_op='INSERT' and new.status='sold') or (tg_op='UPDATE' and old.status is distinct from new.status and new.status='sold') then
  perform pg_advisory_xact_lock(hashtextextended('finds-commission:'||new.shop_id,0));
  select * into s from public.shops where id=new.shop_id;
  -- Unconfigured (including sample) shops retain normal sales/order behavior.
  -- Do not infer or backfill a launch date or charge for these sales.
  if s.commission_live_at is null or s.commission_live_at > now() then return new; end if;
  r=case when now() < s.commission_live_at + (s.commission_free_days * interval '1 day') then 0 else 0.1 end;
  insert into public.finds_commissions(shop_id,product_id,product_name,price,rate,amount,sold_by) values(new.shop_id,new.id,new.name,new.price,r,round(new.price*r,2),auth.uid()) returning id into cid;
  insert into public.finds_commission_events(shop_id,commission_id,action,actor_id) values(new.shop_id,cid,'sale',auth.uid());
 elsif tg_op='UPDATE' and old.status='sold' and new.status<>'sold' then
  perform pg_advisory_xact_lock(hashtextextended('finds-commission:'||old.shop_id,0));
  update public.finds_commissions set status='Void',voided_at=now() where product_id=old.id and status<>'Void' returning id into cid;
  -- Pre-Stage-4 sold products have no row; their history is not fabricated.
  if cid is not null then insert into public.finds_commission_events(shop_id,commission_id,action,actor_id) values(old.shop_id,cid,'reversal',auth.uid()); end if;
 end if;
 return new;
end $$;
revoke all on function public.finds_commission_product() from public,anon,authenticated;
create trigger finds_commission_product after insert or update on public.products for each row execute function public.finds_commission_product();

-- The account balance is earned commissions less received external payments. A
-- reversal after payment becomes a credit, not a deleted or fabricated refund.
create function public.finds_commission_balances() returns table(shop_id text,balance numeric) language sql stable security definer set search_path='' as $$
 select s.id, coalesce((select sum(c.amount) from public.finds_commissions c where c.shop_id=s.id and c.status<>'Void'),0) - coalesce((select sum(p.amount) from public.finds_commission_payments p where p.shop_id=s.id and p.status='Received'),0)
 from public.shops s where public.owns_finds_shop(s.id) or public.is_finds_admin()
$$;
revoke all on function public.finds_commission_balances() from public,anon,authenticated;
grant execute on function public.finds_commission_balances() to authenticated;

create function public.finds_set_commission_terms(p_shop text,p_live_at timestamptz,p_free_days integer) returns void language plpgsql security definer set search_path='' as $$
begin
 if not public.is_finds_admin() then raise exception 'Admin only'; end if;
 if p_live_at is null or p_live_at>now() or p_free_days is null or p_free_days not between 0 and 3650 then raise exception 'Invalid live date or free period'; end if;
 perform pg_advisory_xact_lock(hashtextextended('finds-commission:'||p_shop,0));
 update public.shops set commission_live_at=p_live_at,commission_free_days=p_free_days where id=p_shop;
 if not found then raise exception 'Shop not found'; end if;
end $$;
revoke all on function public.finds_set_commission_terms(text,timestamptz,integer) from public,anon,authenticated;
grant execute on function public.finds_set_commission_terms(text,timestamptz,integer) to authenticated;

create function public.finds_payment_sent(p_shop text,p_reference text default null) returns bigint language plpgsql security definer set search_path='' as $$
declare bal numeric; pid bigint;
begin
 if not public.owns_finds_shop(p_shop) then raise exception 'Only this shop seller can mark payment sent'; end if;
 if length(coalesce(p_reference,''))>200 then raise exception 'Reference too long'; end if;
 perform pg_advisory_xact_lock(hashtextextended('finds-commission:'||p_shop,0));
 if exists(select 1 from public.finds_commission_payments where shop_id=p_shop and status='Sent') then raise exception 'A payment is already awaiting confirmation'; end if;
 select balance into bal from public.finds_commission_balances() where shop_id=p_shop;
 if bal is null or bal<=0 then raise exception 'There is no positive balance to report'; end if;
 insert into public.finds_commission_payments(shop_id,amount,reference,sent_by) values(p_shop,bal,nullif(trim(p_reference),''),auth.uid()) returning id into pid;
 insert into public.finds_payment_items(payment_id,commission_id) select pid,id from public.finds_commissions where shop_id=p_shop and status='Unpaid';
 insert into public.finds_commission_events(shop_id,payment_id,action,actor_id) values(p_shop,pid,'payment_sent',auth.uid());
 return pid;
end $$;
revoke all on function public.finds_payment_sent(text,text) from public,anon,authenticated;
grant execute on function public.finds_payment_sent(text,text) to authenticated;

create function public.finds_payment_received(p_payment bigint) returns void language plpgsql security definer set search_path='' as $$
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
revoke all on function public.finds_payment_received(bigint) from public,anon,authenticated;
grant execute on function public.finds_payment_received(bigint) to authenticated;
commit;
