-- Rollback for 202612100070_ordering_switch.sql. Ordering is open again afterwards.
begin;
drop trigger if exists finds_orders_require_open on public.orders;
drop function if exists public.finds_orders_require_open();
drop function if exists public.finds_ordering_open();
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
    email_sellers = coalesce((p->>'email_sellers')::boolean, email_sellers)
  where singleton;
  perform public.finds_log('settings', null, null, 'Order and publishing settings saved');
end $$;
alter table public.finds_order_settings drop column if exists ordering_open;
commit;
