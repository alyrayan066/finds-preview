-- Rollback for 202612040008_hardening.sql. Restores the production definitions as they were
-- on 4 December 2026, before the migration. Run once in the SQL Editor only if needed.
-- It does not restore the expired rate-limit counters the migration deleted (they carry no data
-- worth keeping) and leaves the new indexes in place (they only speed up reads; drop statements
-- are at the end, commented out).
begin;

create or replace function public.finds_valid_photos(p_shop text, p_photos text[], p_existing text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(bool_and(
    x = any(coalesce(p_existing, '{}'))
    or (x ~ '^(https://[a-z0-9-]+\.supabase\.co|http://(127\.0\.0\.1|localhost):54321)/storage/v1/object/public/product-photos/[^/?#]+/[A-Za-z0-9_-]+\.(webp|jpe?g|png)$'
        and exists (select 1 from storage.objects o where o.bucket_id = 'product-photos'
          and o.name = p_shop || '/' || substring(x from '/product-photos/[^/?#]+/([A-Za-z0-9_-]+\.(?:webp|jpe?g|png))$')
          and substring(x from '/product-photos/([^/?#]+)/') = p_shop))
  ), true) from unnest(p_photos) x
$$;
revoke all on function public.finds_valid_photos(text, text[], text[]) from public, anon, authenticated;

alter policy photo_owner_delete on storage.objects
  using (bucket_id = 'product-photos' and (public.owns_finds_shop((storage.foldername(name))[1]) or public.is_finds_admin()));
drop policy if exists photo_owner_update on storage.objects;
create policy photo_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'product-photos' and (public.owns_finds_shop((storage.foldername(name))[1]) or public.is_finds_admin()))
  with check (bucket_id = 'product-photos' and (public.owns_finds_shop((storage.foldername(name))[1]) or public.is_finds_admin()));
drop policy if exists photo_owner_read on storage.objects;
drop policy if exists photo_public_read on storage.objects;
create policy photo_public_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'product-photos');
drop function if exists public.finds_photo_in_use(text);

alter policy profile_read on public.profiles using (id = auth.uid() or public.is_finds_admin());
alter policy shops_read on public.shops using (owner_id = auth.uid() or public.is_finds_admin());
alter policy buyer_addresses_own on public.buyer_addresses using (user_id = auth.uid()) with check (user_id = auth.uid());
alter policy orders_buyer_read on public.orders using (buyer_id = auth.uid());
alter policy finds_notifications_own on public.finds_notifications using (user_id = auth.uid());

create or replace function public.order_limit(b text, k text, max_attempts integer) returns boolean
language plpgsql security definer set search_path = '' as $$ declare n int; begin insert into public.order_request_limits(bucket,key_hash) values(b,k) on conflict(bucket,key_hash) do update set attempts=case when public.order_request_limits.window_start<now()-interval '15 minutes' then 1 else public.order_request_limits.attempts+1 end,window_start=case when public.order_request_limits.window_start<now()-interval '15 minutes' then now() else public.order_request_limits.window_start end returning attempts into n; return n<=max_attempts; end $$;
revoke all on function public.order_limit(text,text,int) from public, anon, authenticated;
grant execute on function public.order_limit(text,text,int) to service_role;

-- rls_auto_enable() previously had default privileges (executable by PUBLIC). Not restored:
-- it is an event-trigger function and does nothing when called through the API.

-- drop index if exists public.orders_shop, public.finds_commissions_shop, public.finds_commission_events_shop,
--   public.finds_payment_items_commission, public.finds_activity_shop, public.status_log_product;
commit;
