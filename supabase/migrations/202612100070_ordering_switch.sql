-- Public preview: one switch that opens or pauses ordering for the whole site.
-- Additive only. Existing orders, tracking, cancellations and dashboards are untouched.
alter table public.finds_order_settings add column if not exists ordering_open boolean not null default true;

-- Anyone may ask whether ordering is open, so the site can say so before a buyer fills in the form.
create or replace function public.finds_ordering_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select ordering_open from public.finds_order_settings where singleton), true)
$$;
revoke all on function public.finds_ordering_open() from public;
grant execute on function public.finds_ordering_open() to anon, authenticated;

-- The database refuses new orders while ordering is paused, whichever way they arrive.
create or replace function public.finds_orders_require_open() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not public.finds_ordering_open() then
    raise exception 'FINDS:Ordering isn''t open yet. Finds is in early preview: you can browse, save pieces and follow shops, and ordering opens soon.';
  end if;
  return new;
end $$;
revoke all on function public.finds_orders_require_open() from public, anon, authenticated;
drop trigger if exists finds_orders_require_open on public.orders;
create trigger finds_orders_require_open before insert on public.orders
  for each row execute function public.finds_orders_require_open();

create or replace function public.admin_save_settings(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  update public.finds_order_settings set
    expiry_hours = coalesce((p->>'expiry_hours')::int, expiry_hours),
    protection_days = coalesce((p->>'protection_days')::int, protection_days),
    presumed_delivery_buffer_days = coalesce((p->>'presumed_delivery_buffer_days')::int, presumed_delivery_buffer_days),
    cancel_request_escalate_hours = coalesce((p->>'cancel_request_escalate_hours')::int, cancel_request_escalate_hours),
    preparing_overdue_days = coalesce((p->>'preparing_overdue_days')::int, preparing_overdue_days),
    max_active_orders_per_phone = coalesce((p->>'max_active_orders_per_phone')::int, max_active_orders_per_phone),
    trusted_publishing_enabled = coalesce((p->>'trusted_publishing_enabled')::boolean, trusted_publishing_enabled),
    email_buyers = coalesce((p->>'email_buyers')::boolean, email_buyers),
    email_sellers = coalesce((p->>'email_sellers')::boolean, email_sellers),
    ordering_open = coalesce((p->>'ordering_open')::boolean, ordering_open)
  where singleton;
  perform public.finds_log('settings', null, null, 'Order and publishing settings saved');
end $$;
revoke all on function public.admin_save_settings(jsonb) from public, anon, authenticated;
grant execute on function public.admin_save_settings(jsonb) to authenticated;
