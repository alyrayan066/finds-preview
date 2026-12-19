-- InstaPay orders: tell the buyer straight away, in the app, where to pay and by when,
-- and give the seller a clearer warning not to prepare anything before the money arrives.
-- Only finds_notify_order changes. Undo: supabase/rollback/202612200300_instapay_order_notices_down.sql

begin;

create or replace function public.finds_notify_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  seller uuid; shop_name text; num text = new.order_number; piece text = new.product_name;
  track text = '#/track/' || new.order_number; dash text = '#/dashboard/orders/' || new.order_number;
  reason text = replace(coalesce(new.cancel_reason, 'other'), '_', ' '); ipa text;
begin
  select owner_id, name into seller, shop_name from public.shops where id = new.shop_id;
  if tg_op = 'INSERT' then
    -- The buyer's confirmation is the email (finds_queue_order_emails); the seller and admins see it here.
    perform public.finds_notify(seller, 'order_new', 'New order ' || num || ': ' || piece,
      'EGP ' || new.price || ' · ' || new.buyer_name || ', ' || new.phone || ', ' || new.city || '. '
      || case when new.payment_method = 'instapay'
           then 'Paying by InstaPay. The buyer has 24 hours to pay. Don’t prepare or ship anything until the money shows in your own InstaPay or banking app, then tap Payment confirmed. If it isn’t confirmed within 24 hours of the order, the order cancels itself and the piece goes back on sale.'
           else 'Cash on delivery. Contact the buyer to arrange delivery, then mark it in transit.' end, dash);
    -- InstaPay buyers with an account also get the address and the deadline in the app (guests get them by email).
    if new.payment_method = 'instapay' and new.buyer_id is not null then
      select instapay_address into ipa from public.shops where id = new.shop_id;
      perform public.finds_notify(new.buyer_id, 'payment_due', 'Pay for order ' || num || ' by InstaPay',
        'Send EGP ' || new.price || ' to ' || ipa || ' before '
        || to_char(new.payment_due_at at time zone 'Africa/Cairo', 'Dy FMDD Mon, HH24:MI') || ' (Cairo time), then tap I’ve paid on your order page. '
        || 'Your order only goes ahead once the seller confirms your payment. If that doesn’t happen within 24 hours, the order is cancelled.', track);
    end if;
    perform public.finds_notify_admins('order_new', 'New order ' || num || ' at ' || shop_name,
      piece || ' · EGP ' || new.price || ' · ' || new.city || ' · ' || case when new.payment_method = 'instapay' then 'InstaPay' else 'cash on delivery' end, dash);
    return new;
  end if;

  if new.status is distinct from old.status then
    case new.status
      when 'preparing' then
        if new.payment_method = 'instapay' and new.payment_confirmed_at is not null then
          perform public.finds_notify(new.buyer_id, 'payment_confirmed', 'Payment confirmed for ' || num,
            shop_name || ' received your InstaPay payment and is preparing your order.', track);
        end if;
      when 'shipped' then
        perform public.finds_notify(new.buyer_id, 'order_shipped', 'Order ' || num || ' is in transit',
          case when new.courier <> '' then 'Courier: ' || new.courier || '. ' else '' end || 'Confirm you received it once it arrives.', track);
      when 'delivered' then
        perform public.finds_notify(new.buyer_id, 'order_delivered', 'Did order ' || num || ' arrive?',
          'Confirm you received it, or report a problem, before it completes automatically.', track);
      when 'completed' then
        if new.completed_via <> 'buyer' then
          perform public.finds_notify(new.buyer_id, 'order_completed', 'Order ' || num || ' is complete', piece, track);
        end if;
        perform public.finds_notify(seller, 'order_completed', 'Order ' || num || ' completed', piece || ' · EGP ' || new.price, '#/dashboard/balance');
      when 'cancelled' then
        if not (new.cancel_reason = 'buyer_cancelled' and old.cancel_request_status is distinct from 'open') then
          perform public.finds_notify(new.buyer_id, 'order_cancelled', 'Order ' || num || ' was cancelled', 'Reason: ' || reason || '.', track);
        end if;
        if new.cancel_reason in ('buyer_cancelled','admin','seller_timeout','payment_timeout') and old.cancel_request_status is distinct from 'open' then
          perform public.finds_notify(seller, 'order_cancelled', 'Order ' || num || ' was cancelled', 'Reason: ' || reason || '. The piece is back on sale.', dash);
        end if;
      when 'disputed' then
        perform public.finds_notify(seller, 'order_disputed', 'Problem reported on ' || num,
          'The buyer reported: ' || replace(coalesce(new.dispute_reason, 'other'), '_', ' ') || '. Contact the buyer to sort it out. If you take the piece back, mark the order returned.', dash);
        perform public.finds_notify_admins('order_disputed', 'Problem reported on ' || num, shop_name || ' · ' || replace(coalesce(new.dispute_reason, 'other'), '_', ' '), dash);
      when 'returned' then
        perform public.finds_notify(new.buyer_id, 'order_returned', 'Order ' || num || ' was marked returned', coalesce(nullif(new.resolution_note, ''), new.status_note), track);
        perform public.finds_notify(seller, 'order_returned', 'Order ' || num || ' was marked returned', coalesce(nullif(new.resolution_note, ''), new.status_note), dash);
      else null;
    end case;
  end if;

  if new.cancel_request_status is distinct from old.cancel_request_status then
    if new.cancel_request_status = 'open' then
      perform public.finds_notify(seller, 'cancel_request', 'Buyer asked to cancel ' || num, coalesce(nullif(new.cancel_request_reason, ''), 'No reason given.'), dash);
    elsif new.cancel_request_status = 'declined' then
      perform public.finds_notify(new.buyer_id, 'cancel_declined', 'Cancellation request declined for ' || num, new.cancel_request_answer, track);
    end if;
  end if;
  return new;
end $$;

commit;
