-- Stage 6: security and performance hardening found in the review.
-- Changes permissions and indexes only. No rows are changed or deleted except
-- expired rate-limit counters (order_request_limits rows older than a day).

-- 1. Product photos must live in this project's own storage.
-- Before: any https://<anything>.supabase.co host was accepted, so a seller could get a
-- photo approved and later swap the image on a project they control.
create or replace function public.finds_valid_photos(p_shop text, p_photos text[], p_existing text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(bool_and(
    x = any(coalesce(p_existing, '{}'))
    or (x ~ '^(https://cztyzngwyzjnpltapqve\.supabase\.co|http://(127\.0\.0\.1|localhost):54321)/storage/v1/object/public/product-photos/[^/?#]+/[A-Za-z0-9_-]+\.(webp|jpe?g|png)$'
        and exists (select 1 from storage.objects o where o.bucket_id = 'product-photos'
          and o.name = p_shop || '/' || substring(x from '/product-photos/[^/?#]+/([A-Za-z0-9_-]+\.(?:webp|jpe?g|png))$')
          and substring(x from '/product-photos/([^/?#]+)/') = p_shop))
  ), true) from unnest(p_photos) x
$$;
revoke all on function public.finds_valid_photos(text, text[], text[]) from public, anon, authenticated;

-- 2. A photo a piece uses can't be replaced. Before, a seller could overwrite (or delete and
-- re-upload) an approved photo under the same link, so the public saw a picture Finds never
-- reviewed. Files are now never overwritten, and a seller can only delete a file no piece uses
-- (live photos, photos waiting for review, and their _t.webp grid previews). The admin can
-- still delete anything.
create or replace function public.finds_photo_in_use(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.products p
    cross join lateral unnest(p.photos || array[p.image, p.alternate_image]
      || array(select jsonb_array_elements_text(case when jsonb_typeof(p.pending_changes->'photos') = 'array' then p.pending_changes->'photos' else '[]'::jsonb end))) x
    where right(x, length('/product-photos/' || regexp_replace(p_name, '_t\.webp$', '_m.webp'))) = '/product-photos/' || regexp_replace(p_name, '_t\.webp$', '_m.webp'))
$$;
revoke all on function public.finds_photo_in_use(text) from public, anon, authenticated;
grant execute on function public.finds_photo_in_use(text) to authenticated;
drop policy if exists photo_owner_update on storage.objects;
alter policy photo_owner_delete on storage.objects
  using (bucket_id = 'product-photos' and (public.is_finds_admin()
    or (public.owns_finds_shop((storage.foldername(name))[1]) and not public.finds_photo_in_use(name))));

-- 3. Nobody can list the photo bucket. Public photo links keep working (public buckets
-- serve /object/public/ without a policy); sellers and the admin still see their own
-- files, which uploads and deletes need.
drop policy if exists photo_public_read on storage.objects;
create policy photo_owner_read on storage.objects for select to authenticated
  using (bucket_id = 'product-photos' and (public.owns_finds_shop((storage.foldername(name))[1]) or public.is_finds_admin()));

-- 4. Row-level policies read the signed-in user once per query instead of once per row.
alter policy profile_read on public.profiles using (id = (select auth.uid()) or public.is_finds_admin());
alter policy shops_read on public.shops using (owner_id = (select auth.uid()) or public.is_finds_admin());
alter policy buyer_addresses_own on public.buyer_addresses using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter policy orders_buyer_read on public.orders using (buyer_id = (select auth.uid()));
alter policy finds_notifications_own on public.finds_notifications using (user_id = (select auth.uid()));

-- 5. Indexes for the lookups the dashboards make per shop and per product.
create index if not exists orders_shop on public.orders (shop_id, created_at desc);
create index if not exists finds_commissions_shop on public.finds_commissions (shop_id);
create index if not exists finds_commission_events_shop on public.finds_commission_events (shop_id);
create index if not exists finds_payment_items_commission on public.finds_payment_items (commission_id);
create index if not exists finds_activity_shop on public.finds_activity (shop_id) where shop_id is not null;
create index if not exists status_log_product on public.status_log (product_id);

-- 6. Rate-limit counters were never removed. Old ones are now cleared now and then.
create or replace function public.order_limit(b text, k text, max_attempts integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
 if random() < 0.02 then delete from public.order_request_limits where window_start < now() - interval '1 day'; end if;
 insert into public.order_request_limits(bucket,key_hash) values(b,k)
 on conflict(bucket,key_hash) do update set attempts=case when public.order_request_limits.window_start < now()-interval '15 minutes' then 1 else public.order_request_limits.attempts+1 end, window_start=case when public.order_request_limits.window_start < now()-interval '15 minutes' then now() else public.order_request_limits.window_start end returning attempts into n;
 return n<=max_attempts;
end $$;
revoke all on function public.order_limit(text,text,int) from public, anon, authenticated;
grant execute on function public.order_limit(text,text,int) to service_role;
delete from public.order_request_limits where window_start < now() - interval '1 day';

-- 7. Supabase's automatic "enable RLS on new tables" helper is an event-trigger function;
-- it doesn't need to be callable through the API.
do $$ begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
