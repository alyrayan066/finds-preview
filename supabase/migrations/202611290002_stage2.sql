-- Stage 2: order PII stays in an RLS-protected table; public access is via server functions only.
create sequence public.finds_order_number_seq minvalue 1 maxvalue 99999 no cycle;
create table public.finds_order_settings (singleton boolean primary key default true check(singleton), expiry_hours integer not null check(expiry_hours > 0));
-- After migrations, apply supabase/order-config.sql to initialize the expiry setting.
create table public.orders (
 id bigint generated always as identity primary key,
 order_number text unique not null default ('FN-' || lpad(nextval('public.finds_order_number_seq')::text,5,'0')),
 product_id text not null references public.products(id), shop_id text not null references public.shops(id),
 product_name text not null, price numeric(12,2) not null, buyer_name text not null, phone text not null,
 city text not null, address text not null, map_link text, delivery_days text not null,
 status text not null default 'received' check(status in ('received','confirmed','in_transit','cancelled')),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index orders_one_active_product on public.orders(product_id) where status in ('received','confirmed','in_transit');
alter table public.orders enable row level security;
revoke all on public.orders, public.finds_order_settings from public, anon, authenticated;
grant select on public.orders to authenticated;
create policy orders_seller_admin_read on public.orders for select to authenticated using (public.owns_finds_shop(shop_id) or public.is_finds_admin());
grant all on public.orders, public.finds_order_settings to service_role;
grant usage,select on sequence public.finds_order_number_seq, public.orders_id_seq to service_role;
create table public.order_request_limits (bucket text not null, key_hash text not null, window_start timestamptz not null default now(), attempts integer not null default 1, primary key(bucket,key_hash));
alter table public.order_request_limits enable row level security;
revoke all on public.order_request_limits from public, anon, authenticated;
grant all on public.order_request_limits to service_role;
create function public.order_limit(b text,k text, max_attempts int) returns boolean language plpgsql security definer set search_path='' as $$
declare n int;
begin
 insert into public.order_request_limits(bucket,key_hash) values(b,k)
 on conflict(bucket,key_hash) do update set attempts=case when public.order_request_limits.window_start < now()-interval '15 minutes' then 1 else public.order_request_limits.attempts+1 end, window_start=case when public.order_request_limits.window_start < now()-interval '15 minutes' then now() else public.order_request_limits.window_start end returning attempts into n;
 return n<=max_attempts;
end $$;
revoke all on function public.order_limit(text,text,int) from public,anon,authenticated;
grant execute on function public.order_limit(text,text,int) to service_role;
create function public.place_finds_order(pid text, buyer text, buyer_phone text, buyer_city text, buyer_address text, pin text) returns jsonb language plpgsql security definer set search_path='' as $$
declare p public.products%rowtype; s public.shops%rowtype; days text; o public.orders%rowtype; normphone text;
begin
 normphone=regexp_replace(buyer_phone,'[^0-9+]','','g');
 if length(trim(buyer)) not between 2 and 120 or normphone !~ '^\+?[0-9]{8,15}$' or length(trim(buyer_city)) not between 2 and 50 or length(trim(buyer_address)) not between 10 and 1000 or (pin is not null and pin !~ '^https://www\.google\.com/maps\?q=-?[0-9]+(\.[0-9]+)?,-?[0-9]+(\.[0-9]+)?$') then raise exception 'Invalid order details'; end if;
 update public.products set status='ordered' where id=pid and status='available' returning * into p;
 if not found then raise exception 'This piece is no longer available'; end if;
 select * into s from public.shops where id=p.shop_id;
 select x->>'days' into days from jsonb_array_elements(s.delivery_times) x where lower(x->>'city')=lower(trim(buyer_city)) limit 1;
 days=coalesce(nullif(days,''),nullif(s.other_cities_days,''),'Not specified');
 insert into public.orders(product_id,shop_id,product_name,price,buyer_name,phone,city,address,map_link,delivery_days) values(p.id,p.shop_id,p.name,p.price,trim(buyer),normphone,trim(buyer_city),trim(buyer_address),pin,days) returning * into o;
 return jsonb_build_object('orderNumber',o.order_number,'deliveryDays',o.delivery_days);
end $$;
revoke all on function public.place_finds_order(text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.place_finds_order(text,text,text,text,text,text) to service_role;
create function public.track_finds_order(num text, buyer_phone text) returns jsonb language sql security definer set search_path='' as $$
 select jsonb_build_object('orderNumber',o.order_number,'status',o.status) from public.orders o where o.order_number=upper(trim(num)) and o.phone=regexp_replace(buyer_phone,'[^0-9+]','','g') limit 1
$$;
revoke all on function public.track_finds_order(text,text) from public,anon,authenticated;
grant execute on function public.track_finds_order(text,text) to service_role;
create function public.seller_order_decision(num text, decision text) returns void language plpgsql security definer set search_path='' as $$
declare o public.orders%rowtype;
begin
 select * into o from public.orders where order_number=num for update;
 if not found or not (public.owns_finds_shop(o.shop_id) or public.is_finds_admin()) then raise exception 'Order not found'; end if;
 if o.status <> 'received' then raise exception 'Order is no longer waiting for confirmation'; end if;
 if decision not in ('confirm','decline') then raise exception 'Invalid decision'; end if;
 if decision='confirm' then update public.orders set status='confirmed',updated_at=now() where id=o.id;
 else update public.orders set status='cancelled',updated_at=now() where id=o.id; update public.products set status='available' where id=o.product_id and status='ordered'; end if;
end $$;
revoke all on function public.seller_order_decision(text,text) from public,anon;
grant execute on function public.seller_order_decision(text,text) to authenticated;
create function public.expire_finds_orders() returns integer language plpgsql security definer set search_path='' as $$
declare o record; n int=0;
begin
 for o in select id, product_id from public.orders where status='received' and created_at < now() - (select expiry_hours * interval '1 hour' from public.finds_order_settings where singleton) for update skip locked loop
  update public.orders set status='cancelled',updated_at=now() where id=o.id;
  update public.products set status='available' where id=o.product_id and status='ordered'; n=n+1;
 end loop; return n;
end $$;
revoke all on function public.expire_finds_orders() from public,anon,authenticated;
grant execute on function public.expire_finds_orders() to service_role;
-- Keep the order state and the Stage 1 seller status control in sync, and prevent a live order from being made available again.
create function public.sync_finds_order_status() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.status is distinct from new.status then
  if new.status='available' and exists(select 1 from public.orders where product_id=new.id and status in ('received','confirmed','in_transit')) then raise exception 'This piece has an active order; decline it first'; end if;
  if new.status <> 'ordered' and exists(select 1 from public.orders where product_id=new.id and status='received') then raise exception 'Confirm or decline the waiting order first'; end if;
  if new.status='in_transit' then update public.orders set status='in_transit',updated_at=now() where product_id=new.id and status='confirmed'; end if;
  if new.status='ordered' then update public.orders set status='confirmed',updated_at=now() where product_id=new.id and status='in_transit'; end if;
 end if;
 return new;
end $$;
revoke all on function public.sync_finds_order_status() from public,anon,authenticated;
create trigger product_order_sync before update of status on public.products for each row execute function public.sync_finds_order_status();
-- In hosted Supabase enable pg_cron, then run the separately documented schedule command.
