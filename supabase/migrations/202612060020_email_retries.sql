-- Order emails survive a mail outage.
--
-- Before: an email got 3 attempts. The sender runs after every order action and every
-- 5 minutes, so a mail server that was down for about 10 minutes (or a busy few seconds)
-- used them up and the buyer never got their confirmation.
-- Now: a temporary failure is retried at most once every 4 minutes, up to 30 attempts
-- (about 2 hours). Rejections the mail service marks as permanent still fail at once, and
-- anything not sent within 24 hours is still dropped. Orders are not touched.
-- Rollback: supabase/rollback/202612060020_email_retries_down.sql
begin;

create or replace function public.finds_claim_emails(p_limit integer default 20) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare out jsonb;
begin
  update public.finds_emails set status = 'skipped', last_error = 'Not sent within 24 hours'
    where status in ('pending','sending') and created_at < now() - interval '24 hours';
  with c as (
    select id from public.finds_emails
    where ((status = 'pending' and (attempts = 0 or claimed_at < now() - interval '4 minutes'))
        or (status = 'sending' and claimed_at < now() - interval '10 minutes')) and attempts < 30
    order by id limit least(greatest(coalesce(p_limit, 20), 1), 50) for update skip locked
  ), u as (
    update public.finds_emails e set status = 'sending', claimed_at = now(), attempts = e.attempts + 1
    from c where e.id = c.id returning e.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'recipient', u.recipient, 'to', u.to_email,
    'order', jsonb_build_object('number', o.order_number, 'status', o.status, 'product', o.product_name, 'price', o.price,
      'shop', sh.name, 'paymentNote', sh.payment_note, 'buyerName', o.buyer_name, 'phone', o.phone, 'buyerEmail', o.buyer_email,
      'city', o.city, 'address', o.address, 'mapLink', o.map_link, 'deliveryDays', o.delivery_days, 'createdAt', o.created_at,
      'courier', o.courier, 'tracking', o.tracking_note, 'protectionEndsAt', o.protection_ends_at,
      'cancelReason', o.cancel_reason, 'statusNote', o.status_note, 'cancelRequestReason', o.cancel_request_reason,
      'cancelRequestAnswer', o.cancel_request_answer, 'disputeReason', o.dispute_reason, 'disputeMessage', o.dispute_message,
      'resolution', o.resolution_note, 'responseHours', st.expiry_hours)) order by u.id), '[]'::jsonb)
  into out
  from u join public.orders o on o.id = u.order_id join public.shops sh on sh.id = o.shop_id
  cross join public.finds_order_settings st where st.singleton;
  return out;
end $$;
revoke all on function public.finds_claim_emails(integer) from public, anon, authenticated;
grant execute on function public.finds_claim_emails(integer) to service_role;

create or replace function public.finds_email_result(p_id bigint, p_ok boolean, p_error text default null, p_permanent boolean default false) returns void
language sql security definer set search_path = '' as $$
  update public.finds_emails set
    status = case when p_ok then 'sent' when p_permanent or attempts >= 30 then 'failed' else 'pending' end,
    sent_at = case when p_ok then now() else sent_at end,
    last_error = case when p_ok then '' else left(coalesce(p_error, 'Unknown error'), 500) end
  where id = p_id and status = 'sending'
$$;
revoke all on function public.finds_email_result(bigint,boolean,text,boolean) from public, anon, authenticated;
grant execute on function public.finds_email_result(bigint,boolean,text,boolean) to service_role;

commit;
