-- Apply only after reviewing the current production data and backing it up.
-- These explicitly named Stage 1 sample shops are placeholders, not real sellers.
update public.shops set delivery_times='[{"city":"Alexandria","days":"1-2"},{"city":"Cairo","days":"2-3"}]'::jsonb, other_cities_days='3-5'
where id in ('velvet-loop','cobalt-club','sunday-elsewhere');
update public.shops set instagram='' where instagram='seller_username';
alter table public.shops add constraint finds_other_cities_days_required
  check (other_cities_days ~ '^[0-9]+([[:space:]]*-[[:space:]]*[0-9]+)?$') not valid;
-- NOT VALID protects any existing real shop without inventing its delivery time;
-- it nevertheless enforces the requirement on all future inserts and updates.

create or replace function public.admin_status_log()
returns table(product_id text, product_name text, old_status text, new_status text, actor text, changed_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  return query select l.product_id, p.name, l.old_status, l.new_status,
    case when l.actor_id is null then 'System' else coalesce(u.email::text,l.actor_id::text) end, l.changed_at
    from public.status_log l join public.products p on p.id=l.product_id
    left join auth.users u on u.id=l.actor_id order by l.changed_at desc,l.id desc;
end $$;
revoke all on function public.admin_status_log() from public,anon;
grant execute on function public.admin_status_log() to authenticated;

-- No direct DELETE grant: a confirmed admin action is the only deletion path.
create or replace function public.admin_delete_test_order(num text) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  select * into o from public.orders where order_number=upper(trim(num)) for update;
  if not found then raise exception 'Order not found'; end if;
  delete from public.orders where id=o.id;
  if o.status in ('received','confirmed','in_transit') and not exists (
    select 1 from public.orders where product_id=o.product_id and status in ('received','confirmed','in_transit')
  ) then
    update public.products set status='available' where id=o.product_id and status in ('ordered','in_transit');
  end if;
end $$;
revoke all on function public.admin_delete_test_order(text) from public,anon;
grant execute on function public.admin_delete_test_order(text) to authenticated;
