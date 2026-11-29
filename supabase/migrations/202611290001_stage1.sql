-- Finds Stage 1: private seller records and public, status-redacted views.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'seller'))
);
create table public.shops (
  id text primary key default gen_random_uuid()::text,
  owner_id uuid unique references auth.users(id),
  name text not null check (length(trim(name)) > 0),
  sort_order integer not null default 1000,
  description text not null default '', logo text not null default 'images/finds-logo-blue.svg',
  cover text not null default 'images/shop-velvet-loop-cover.svg', instagram text not null default '',
  delivery_times jsonb not null default '[]'::jsonb,
  other_cities_days text not null default ''
);
create table public.products (
  id text primary key default gen_random_uuid()::text,
  shop_id text not null references public.shops(id),
  name text not null check (length(trim(name)) > 0),
  price numeric(12,2) not null check (price >= 0), size text not null default '',
  condition text not null default '', style text not null default '', item_type text not null default '',
  status text not null default 'available' check (status in ('available','ordered','in_transit','sold')),
  image text not null default 'images/product-fn-001.svg', alternate_image text not null default ''
);
create table public.status_log (
  id bigint generated always as identity primary key,
  product_id text not null references public.products(id),
  old_status text not null, new_status text not null,
  actor_id uuid references auth.users(id), changed_at timestamptz not null default now()
);
create function public.is_finds_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin')
$$;
create function public.owns_finds_shop(shop text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.shops where id = shop and owner_id = auth.uid())
$$;
revoke all on function public.is_finds_admin() from public;
revoke all on function public.owns_finds_shop(text) from public;
grant execute on function public.is_finds_admin() to authenticated;
grant execute on function public.owns_finds_shop(text) to authenticated;

alter table public.profiles enable row level security;
alter table public.shops enable row level security;
alter table public.products enable row level security;
alter table public.status_log enable row level security;
create policy profile_read on public.profiles for select to authenticated using (id = auth.uid() or public.is_finds_admin());
create policy shops_read on public.shops for select to authenticated using (owner_id = auth.uid() or public.is_finds_admin());
create policy shops_update on public.shops for update to authenticated using (owner_id = auth.uid() or public.is_finds_admin()) with check (owner_id = auth.uid() or public.is_finds_admin());
create policy shops_admin_insert on public.shops for insert to authenticated with check (public.is_finds_admin());
create policy products_read on public.products for select to authenticated using (public.owns_finds_shop(shop_id) or public.is_finds_admin());
create policy products_insert on public.products for insert to authenticated with check (public.owns_finds_shop(shop_id) or public.is_finds_admin());
create policy products_update on public.products for update to authenticated using (public.owns_finds_shop(shop_id) or public.is_finds_admin()) with check (public.owns_finds_shop(shop_id) or public.is_finds_admin());
create policy audit_read on public.status_log for select to authenticated using (exists(select 1 from public.products p where p.id = product_id and (public.owns_finds_shop(p.shop_id) or public.is_finds_admin())));
revoke all on public.profiles, public.shops, public.products, public.status_log from anon, authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update on public.shops, public.products to authenticated;
grant select on public.status_log to authenticated;
grant all on public.profiles, public.shops, public.products, public.status_log to service_role;
grant usage, select on sequence public.status_log_id_seq to service_role;

create function public.log_product_status() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status is distinct from new.status then
    insert into public.status_log(product_id, old_status, new_status, actor_id)
    values (old.id, old.status, new.status, auth.uid());
  end if;
  return new;
end $$;
revoke all on function public.log_product_status() from public;
create trigger product_status_changed after update of status on public.products for each row execute function public.log_product_status();

-- Owner-executed views deliberately expose only public fields and redacted status.
create view public.buyer_shops with (security_barrier = true) as
  select id, name, sort_order, description, logo, cover, instagram, delivery_times, other_cities_days from public.shops;
create view public.buyer_products with (security_barrier = true) as
  select id, shop_id, name, price, size, condition, style, item_type,
    case when status = 'available' then 'available' else 'sold' end as status,
    image, alternate_image from public.products;
grant select on public.buyer_shops, public.buyer_products to anon, authenticated;

insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('product-photos','product-photos',true, 3145728, array['image/jpeg','image/webp','image/png'])
on conflict (id) do nothing;
create policy photo_public_read on storage.objects for select to anon, authenticated using (bucket_id = 'product-photos');
create policy photo_owner_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'product-photos' and (public.owns_finds_shop((storage.foldername(name))[1]) or public.is_finds_admin()));
create policy photo_owner_update on storage.objects for update to authenticated using (
  bucket_id = 'product-photos' and (public.owns_finds_shop((storage.foldername(name))[1]) or public.is_finds_admin()))
  with check (bucket_id = 'product-photos' and (public.owns_finds_shop((storage.foldername(name))[1]) or public.is_finds_admin()));
