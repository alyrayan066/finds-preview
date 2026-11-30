-- Stage 3B. Review and back up before deployment. No historical events are invented.
-- Nullable means unchanged/unknown; the admin view detects known sample values without writing existing rows.
alter table public.shops add column delivery_is_sample boolean;
create table public.finds_order_events (
 id bigint generated always as identity primary key,
 order_id bigint not null references public.orders(id) on delete cascade,
 occurred_at timestamptz not null default now(),
 actor text not null, message text not null
);
alter table public.finds_order_events enable row level security;
revoke all on public.finds_order_events from public, anon, authenticated;
grant select on public.finds_order_events to authenticated;
create policy finds_order_events_admin_only on public.finds_order_events for select to authenticated using (public.is_finds_admin());
create index finds_order_events_order on public.finds_order_events(order_id, occurred_at, id);

create function public.finds_log_order_event() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  insert into public.finds_order_events(order_id,actor,message,occurred_at) values
   (new.id,'Buyer','Order '||new.order_number||' created by the website',new.created_at),
   (new.id,'Website','Expected delivery '||new.delivery_days||' days shown to buyer',new.created_at);
 elsif old.status is distinct from new.status then
  insert into public.finds_order_events(order_id,actor,message) values (new.id,
    case when current_setting('finds.expiring',true)='yes' then 'Website' else 'Seller' end,
    case when current_setting('finds.expiring',true)='yes' and new.status='cancelled' then 'Automatically cancelled after the expiry period'
      when old.status='received' and new.status='confirmed' then 'Confirmed'
      when old.status='received' and new.status='cancelled' then 'Declined'
      when new.status='in_transit' then 'Marked in transit'
      when old.status='in_transit' and new.status='confirmed' then 'Status reversed to ordered'
      when new.status='cancelled' then 'Cancelled'
      else 'Status changed from '||old.status||' to '||new.status end);
 end if;
 return new;
end $$;
revoke all on function public.finds_log_order_event() from public, anon, authenticated;
create trigger finds_order_event after insert or update of status on public.orders for each row execute function public.finds_log_order_event();

create function public.finds_log_product_order_event() returns trigger language plpgsql security definer set search_path='' as $$
declare oid bigint;
begin
 if old.status is not distinct from new.status then return new; end if;
 -- In-transit transitions are already recorded by the order-status trigger.
 if new.status='sold' or (old.status='sold' and new.status<>'sold') then
  select id into oid from public.orders where product_id=new.id and status in ('confirmed','in_transit') order by created_at desc,id desc limit 1;
  if oid is not null then insert into public.finds_order_events(order_id,actor,message) values (oid,'Seller',case when new.status='sold' then 'Marked sold' else 'Status reversed from sold to '||replace(new.status,'_',' ') end); end if;
 end if;
 return new;
end $$;
revoke all on function public.finds_log_product_order_event() from public, anon, authenticated;
create trigger finds_product_order_event after update of status on public.products for each row execute function public.finds_log_product_order_event();

-- Preserve the existing expiry logic and 48-hour setting, tagging events only within this transaction.
create or replace function public.expire_finds_orders() returns integer language plpgsql security definer set search_path='' as $$
declare o record; n int=0;
begin
 perform set_config('finds.expiring','yes',true);
 for o in select id, product_id from public.orders where status='received' and created_at < now() - (select expiry_hours * interval '1 hour' from public.finds_order_settings where singleton) for update skip locked loop
  update public.orders set status='cancelled',updated_at=now() where id=o.id;
  update public.products set status='available' where id=o.product_id and status='ordered'; n=n+1;
 end loop;
 perform set_config('finds.expiring','no',true);
 return n;
end $$;
revoke all on function public.expire_finds_orders() from public,anon,authenticated;
grant execute on function public.expire_finds_orders() to service_role;

create table public.finds_maintenance_runs (kind text primary key, last_run timestamptz not null default now());
alter table public.finds_maintenance_runs enable row level security;
revoke all on public.finds_maintenance_runs from public,anon,authenticated;
create function public.finds_keep_alive() returns void language sql security definer set search_path='' as $$
 insert into public.finds_maintenance_runs(kind,last_run) values('keep-alive',now()) on conflict(kind) do update set last_run=excluded.last_run
$$;
revoke all on function public.finds_keep_alive() from public,anon,authenticated;
grant execute on function public.finds_keep_alive() to service_role;

create function public.finds_system_check() returns jsonb language plpgsql security definer set search_path='' as $$
declare keep_run timestamptz; expiry_run timestamptz; expiry_status text;
begin
 if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
 select last_run into keep_run from public.finds_maintenance_runs where kind='keep-alive';
 if to_regclass('cron.job_run_details') is not null and to_regclass('cron.job') is not null then
  execute 'select d.start_time,d.status from cron.job_run_details d join cron.job j on j.jobid=d.jobid where j.jobname=$1 order by d.start_time desc limit 1' into expiry_run,expiry_status using 'finds-expire-orders';
 end if;
 return jsonb_build_object('keepAlive',keep_run,'expiryRun',expiry_run,'expiryStatus',expiry_status);
end $$;
revoke all on function public.finds_system_check() from public,anon;
grant execute on function public.finds_system_check() to authenticated;
