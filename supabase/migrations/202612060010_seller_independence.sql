-- Sellers manage their own pieces without review, admins watch orders without
-- changing them, and new-order notifications go to the right channel.
--
-- 1. Products: saving or submitting a piece publishes it straight away, and edits
--    to a live piece apply straight away. The review queue and its function go.
--    Anything still waiting for review is applied now.
-- 2. Orders: admin_order_action and admin_delete_test_order are removed, and
--    seller_order_action no longer accepts admins. Disputes are settled between
--    the buyer (withdraw the report) and the seller (accept the return).
-- 3. Notifications: the buyer's order confirmation is the email only; the seller
--    and admins get the new order in their dashboard only, never by email.
--
-- Orders, payments and commissions are not touched. Rollback:
-- supabase/rollback/202612060010_seller_independence_down.sql
begin;

-- ---------- 1. Products ----------

-- Apply edits that were waiting for review, as an approval would have.
update public.products set
  name = coalesce(pending_changes->>'name', name), description = coalesce(pending_changes->>'description', description),
  size = coalesce(pending_changes->>'size', size), condition = coalesce(pending_changes->>'condition', condition),
  style = coalesce(pending_changes->>'style', style), item_type = coalesce(pending_changes->>'item_type', item_type),
  photos = case when pending_changes ? 'photos' then array(select jsonb_array_elements_text(pending_changes->'photos')) else photos end,
  price = case when status in ('ordered','in_transit') then price else coalesce((pending_changes->>'price')::numeric, price) end,
  pending_changes = null, review_note = ''
where pending_changes is not null;

update public.products set listing_status = 'published', published_at = coalesce(published_at, now()), review_note = ''
where listing_status = 'pending_review';

create or replace function public.seller_save_product(p jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare
  pr public.products%rowtype; sh public.shops%rowtype; admin boolean = public.is_finds_admin();
  submit boolean = coalesce((p->>'submit')::boolean, false);
  v_name text = trim(coalesce(p->>'name', '')); v_desc text = coalesce(p->>'description', '');
  v_size text = trim(coalesce(p->>'size', '')); v_cond text = coalesce(p->>'condition', '');
  v_style text = trim(coalesce(p->>'style', '')); v_type text = trim(coalesce(p->>'item_type', ''));
  v_price numeric; v_photos text[]; is_new boolean;
begin
  begin v_price = (p->>'price')::numeric; exception when others then raise exception 'Enter a valid price'; end;
  select coalesce(array_agg(x), '{}') into v_photos from jsonb_array_elements_text(coalesce(p->'photos', '[]'::jsonb)) x;
  if nullif(p->>'id', '') is not null then
    select * into pr from public.products where id = p->>'id' for update;
    if not found then raise exception 'Product not found'; end if;
  end if;
  is_new = pr.id is null;
  select * into sh from public.shops where id = coalesce(pr.shop_id, p->>'shop_id');
  if not found or not (sh.owner_id = auth.uid() or admin) then raise exception 'Shop not found'; end if;
  if length(v_name) not between 1 and 120 then raise exception 'Name is required (up to 120 characters)'; end if;
  if length(v_desc) > 2000 then raise exception 'Description is too long (2000 characters max)'; end if;
  if v_price is null or v_price < 0 or v_price > 1000000 then raise exception 'Enter a valid price'; end if;
  if length(v_size) > 40 or length(v_style) > 40 or length(v_type) > 40 then raise exception 'Size, style and type must be short'; end if;
  if v_cond not in ('New with tags','Like new','Good','Worn') then raise exception 'Choose a condition'; end if;
  if cardinality(v_photos) > 6 then raise exception 'Up to 6 photos per piece'; end if;
  if not public.finds_valid_photos(sh.id, v_photos, case when is_new then '{}' else pr.photos end) then raise exception 'Photos must be uploaded through the dashboard'; end if;
  if submit and (cardinality(v_photos) = 0 or v_type = '' or v_size = '') then raise exception 'Add at least one photo, a size and an item type before publishing'; end if;

  if is_new then
    insert into public.products(shop_id, name, description, price, size, condition, style, item_type, photos,
      listing_status, submitted_at, published_at)
    values (sh.id, v_name, v_desc, v_price, v_size, v_cond, v_style, v_type, v_photos,
      case when submit then 'published' else 'draft' end, case when submit then now() end, case when submit then now() end)
    returning * into pr;
    perform public.finds_log('product', sh.id, pr.id, '“' || v_name || '” created as ' || pr.listing_status);
    return pr.id;
  end if;

  if pr.status in ('ordered','in_transit') and v_price <> pr.price then raise exception 'The price can''t change while the piece has an active order'; end if;

  update public.products set name = v_name, description = v_desc, price = v_price, size = v_size, condition = v_cond,
    style = v_style, item_type = v_type, photos = v_photos, pending_changes = null, review_note = '',
    listing_status = case when listing_status in ('published','archived') then listing_status when submit then 'published' else 'draft' end,
    submitted_at = case when submit and listing_status not in ('published','archived') then now() else submitted_at end,
    published_at = case when submit and listing_status not in ('published','archived') then coalesce(published_at, now()) else published_at end
  where id = pr.id returning * into pr;
  perform public.finds_log('product', sh.id, pr.id, '“' || v_name || '” saved (' || pr.listing_status || ')');
  return pr.id;
end $$;

-- Imported pieces go live straight away, like pieces a seller adds.
create or replace function public.admin_import_product(p_shop text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  sh public.shops%rowtype; pr public.products%rowtype; v_price numeric; v_photos text[];
  v_ref text = nullif(trim(coalesce(p->>'import_ref', '')), ''); v_hash text = nullif(p->>'import_hash', '');
  v_name text = trim(coalesce(p->>'name', '')); v_desc text = coalesce(p->>'description', '');
  v_size text = trim(coalesce(p->>'size', '')); v_cond text = coalesce(p->>'condition', '');
  v_style text = trim(coalesce(p->>'style', '')); v_type text = trim(coalesce(p->>'item_type', ''));
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  select * into sh from public.shops where id = p_shop;
  if not found then raise exception 'Shop % not found', p_shop; end if;
  if v_ref is null then raise exception 'import_ref is required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('finds-import:' || p_shop, 0));
  select * into pr from public.products where shop_id = p_shop and import_ref = v_ref;
  if found then return jsonb_build_object('result', 'exists', 'id', pr.id, 'reason', 'Already imported (same reference)'); end if;
  if v_hash is not null then
    select * into pr from public.products where shop_id = p_shop and import_hash = v_hash;
    if found then return jsonb_build_object('result', 'exists', 'id', pr.id, 'reason', 'Already imported (same first photo as “' || pr.name || '”)'); end if;
  end if;
  begin v_price = (p->>'price')::numeric; exception when others then raise exception 'Invalid price'; end;
  select coalesce(array_agg(x), '{}') into v_photos from jsonb_array_elements_text(coalesce(p->'photos', '[]'::jsonb)) x;
  if length(v_name) not between 1 and 120 then raise exception 'Name is required (up to 120 characters)'; end if;
  if length(v_desc) > 2000 then raise exception 'Description is too long'; end if;
  if v_price is null or v_price <= 0 or v_price > 1000000 then raise exception 'Invalid price'; end if;
  if length(v_size) > 40 or length(v_style) > 40 or length(v_type) > 40 then raise exception 'Size, style and type must be short'; end if;
  if v_cond not in ('New with tags','Like new','Good','Worn') then raise exception 'Invalid condition'; end if;
  if cardinality(v_photos) not between 1 and 6 then raise exception 'Between 1 and 6 photos are required'; end if;
  if not public.finds_valid_photos(sh.id, v_photos, '{}') then raise exception 'Photos must be uploaded to the shop folder first'; end if;
  insert into public.products(shop_id, name, description, price, size, condition, style, item_type, photos,
    listing_status, submitted_at, published_at, import_ref, import_hash, import_notes, imported_at)
  values (sh.id, v_name, v_desc, v_price, v_size, v_cond, v_style, v_type, v_photos,
    'published', now(), now(), v_ref, v_hash, left(coalesce(p->>'import_notes', ''), 1000), now())
  returning * into pr;
  return jsonb_build_object('result', 'created', 'id', pr.id);
end $$;

-- No review notifications any more.
drop trigger if exists finds_notify_product on public.products;
drop function if exists public.finds_notify_product();
drop function if exists public.admin_review_product(text, text, text);

-- ---------- 2. Orders: admins watch, buyers and sellers act ----------

drop function if exists public.admin_order_action(bigint, text, text, boolean);
drop function if exists public.admin_delete_test_order(text);

create or replace function public.seller_order_action(p_order bigint, p_action text, p_note text default null, p_reason text default null,
  p_relist boolean default null, p_courier text default null, p_tracking text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not public.owns_finds_shop(o.shop_id) then raise exception 'Order not found'; end if;
  if p_action = 'prepare' then
    if o.status <> 'confirmed' then raise exception 'Only a new order can be confirmed'; end if;
    perform public.finds_set_order_status(o.id, 'preparing', 'Seller', p_note);
  elsif p_action = 'ship' then
    if o.status not in ('confirmed','preparing') then raise exception 'This order can''t be marked shipped now'; end if;
    if o.cancel_request_status = 'open' then raise exception 'Answer the buyer''s cancellation request first'; end if;
    update public.orders set courier = left(trim(coalesce(p_courier, '')), 120), tracking_note = left(trim(coalesce(p_tracking, '')), 300) where id = o.id;
    perform public.finds_set_order_status(o.id, 'shipped', 'Seller', p_note);
  elsif p_action = 'deliver' then
    if o.status <> 'shipped' then raise exception 'Only a shipped order can be marked delivered'; end if;
    perform public.finds_set_order_status(o.id, 'delivered', 'Seller', p_note);
  elsif p_action = 'cancel' then
    if o.status not in ('confirmed','preparing','shipped') then raise exception 'This order can''t be cancelled by the seller now'; end if;
    if coalesce(p_reason, '') not in ('buyer_unreachable','buyer_refused_delivery','item_unavailable','other') then raise exception 'Choose a cancellation reason'; end if;
    if p_reason = 'other' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Add a short note explaining the cancellation'; end if;
    perform public.finds_set_order_status(o.id, 'cancelled', 'Seller', p_note, p_relist, p_reason);
  elsif p_action in ('approve_cancel','decline_cancel') then
    if o.cancel_request_status is distinct from 'open' then raise exception 'There is no open cancellation request'; end if;
    if p_action = 'approve_cancel' then
      update public.orders set cancel_request_answer = left(trim(coalesce(p_note, '')), 500) where id = o.id;
      perform public.finds_set_order_status(o.id, 'cancelled', 'Seller', 'Cancellation request approved', coalesce(p_relist, true), 'buyer_cancelled');
    else
      if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Tell the buyer why the request was declined'; end if;
      update public.orders set cancel_request_status = 'declined', cancel_request_answer = left(trim(p_note), 500), updated_at = now() where id = o.id;
      insert into public.finds_order_events(order_id, actor, message) values (o.id, 'Seller', 'Cancellation request declined: ' || left(trim(p_note), 300));
    end if;
  elsif p_action = 'accept_return' then
    -- A reported problem the seller settles by taking the piece back.
    if o.status <> 'disputed' then raise exception 'Only an order with a reported problem can be returned'; end if;
    update public.orders set needs_review = false, resolution_note = left(trim(coalesce(p_note, '')), 1000) where id = o.id;
    perform public.finds_set_order_status(o.id, 'returned', 'Seller', coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Seller accepted the return'), p_relist);
  else
    raise exception 'Unknown action';
  end if;
end $$;

create or replace function public.finds_buyer_action(p_order bigint, p_action text, p_reason text, p_message text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders%rowtype; msg text = left(trim(coalesce(p_message, '')), 1000);
begin
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'FINDS:Order not found.'; end if;
  if p_action = 'cancel' then
    if o.status not in ('confirmed','preparing') then raise exception 'FINDS:This order is already on its way and can no longer be cancelled. You can report a problem once it arrives.'; end if;
    o = public.finds_set_order_status(o.id, 'cancelled', 'Buyer', msg, true, 'buyer_cancelled');
  elsif p_action = 'request_cancel' then
    if o.status <> 'preparing' then raise exception 'FINDS:Cancellation can only be requested after the seller has confirmed and before shipping.'; end if;
    if o.cancel_request_status is not null then raise exception 'FINDS:A cancellation request was already made for this order.'; end if;
    update public.orders set cancel_request_status = 'open', cancel_request_reason = left(msg, 500),
      cancel_requested_at = now(), updated_at = now() where id = o.id returning * into o;
    insert into public.finds_order_events(order_id, actor, message)
      values (o.id, 'Buyer', 'Cancellation requested' || case when msg <> '' then ': ' || left(msg, 300) else '' end);
  elsif p_action = 'confirm' then
    if o.status not in ('shipped','delivered') then raise exception 'FINDS:This order can''t be confirmed right now.'; end if;
    o = public.finds_set_order_status(o.id, 'completed', 'Buyer', 'Buyer confirmed receipt', null, null, 'buyer');
  elsif p_action = 'report' then
    if o.status not in ('shipped','delivered') then raise exception 'FINDS:A problem can only be reported once the order has shipped.'; end if;
    if coalesce(p_reason, '') not in ('not_received','not_as_described','damaged','wrong_item','other') then raise exception 'FINDS:Choose what went wrong.'; end if;
    update public.orders set dispute_reason = p_reason, dispute_message = msg where id = o.id;
    o = public.finds_set_order_status(o.id, 'disputed', 'Buyer', replace(p_reason, '_', ' ') || case when msg <> '' then ' — ' || left(msg, 250) else '' end);
  elsif p_action = 'withdraw_report' then
    -- The buyer and seller sorted it out: the buyer keeps the piece and the order completes.
    if o.status <> 'disputed' then raise exception 'FINDS:There is no open problem report on this order.'; end if;
    update public.orders set needs_review = false, resolution_note = 'Buyer withdrew the problem report' where id = o.id;
    o = public.finds_set_order_status(o.id, 'completed', 'Buyer', 'Problem resolved; buyer withdrew the report', null, null, 'buyer');
  else
    raise exception 'FINDS:Unknown action.';
  end if;
  return public.finds_order_for_buyer(o);
end $$;

create or replace function public.finds_order_for_buyer(o public.orders) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', o.id, 'orderNumber', o.order_number, 'status', o.status, 'productId', o.product_id,
    'productName', o.product_name, 'price', o.price, 'image', p.image, 'shopId', o.shop_id, 'shopName', s.name,
    'shopInstagram', s.instagram, 'paymentNote', s.payment_note, 'city', o.city, 'deliveryDays', o.delivery_days,
    'createdAt', o.created_at, 'preparingAt', o.preparing_at, 'shippedAt', o.shipped_at, 'deliveredAt', o.delivered_at,
    'protectionEndsAt', o.protection_ends_at, 'completedAt', o.completed_at, 'completedVia', o.completed_via,
    'endedAt', o.ended_at, 'cancelReason', o.cancel_reason, 'statusNote', o.status_note,
    'courier', o.courier, 'trackingNote', o.tracking_note,
    'cancelRequest', case when o.cancel_request_status is null then null else jsonb_build_object(
      'status', o.cancel_request_status, 'requestedAt', o.cancel_requested_at, 'answer', o.cancel_request_answer) end,
    'dispute', case when o.disputed_at is null then null else jsonb_build_object(
      'reason', o.dispute_reason, 'at', o.disputed_at, 'resolution', o.resolution_note) end,
    'actions', to_jsonb(array_remove(array[
      case when o.status in ('confirmed','preparing') then 'cancel' end,
      case when o.status in ('shipped','delivered') then 'confirm' end,
      case when o.status in ('shipped','delivered') then 'report' end,
      case when o.status = 'disputed' then 'withdraw_report' end], null)))
  from public.shops s left join public.products p on p.id = o.product_id where s.id = o.shop_id
$$;

-- ---------- 3. Notifications ----------

create or replace function public.finds_notify_order() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  seller uuid; shop_name text; num text = new.order_number; piece text = new.product_name;
  track text = '#/track/' || new.order_number; dash text = '#/dashboard/orders/' || new.order_number;
  reason text = replace(coalesce(new.cancel_reason, 'other'), '_', ' ');
begin
  select owner_id, name into seller, shop_name from public.shops where id = new.shop_id;
  if tg_op = 'INSERT' then
    -- The buyer's confirmation is the email (finds_queue_order_emails); the seller and admins see it here.
    perform public.finds_notify(seller, 'order_new', 'New order ' || num || ': ' || piece,
      'EGP ' || new.price || ' · ' || new.buyer_name || ', ' || new.phone || ', ' || new.city
      || '. Confirmed automatically. Contact the buyer to arrange payment and delivery, then mark it in transit.', dash);
    perform public.finds_notify_admins('order_new', 'New order ' || num || ' at ' || shop_name, piece || ' · EGP ' || new.price || ' · ' || new.city, dash);
    return new;
  end if;

  if new.status is distinct from old.status then
    case new.status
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
        if new.cancel_reason in ('buyer_cancelled','admin','seller_timeout') and old.cancel_request_status is distinct from 'open' then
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

create or replace function public.finds_queue_order_emails() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s public.finds_order_settings%rowtype; seller text; q text[] = '{}'; item text;
begin
  select * into s from public.finds_order_settings where singleton;
  if tg_op = 'INSERT' then
    -- New orders: only the buyer is emailed. Sellers and admins are told in their dashboard.
    q = array['buyer:placed'];
  else
    if new.status is distinct from old.status then
      q = case new.status
        when 'preparing' then array['buyer:accepted']
        when 'shipped' then array['buyer:shipped']
        when 'delivered' then array['buyer:delivered']
        when 'completed' then case when new.completed_via = 'buyer' then '{}'::text[] else array['buyer:completed'] end
        when 'disputed' then array['seller:dispute']
        when 'returned' then array['buyer:returned', 'seller:returned']
        when 'cancelled' then array['buyer:cancelled'] || case
          when new.cancel_reason in ('seller_timeout','admin')
            or (new.cancel_reason = 'buyer_cancelled' and old.cancel_request_status is distinct from 'open')
          then array['seller:cancelled'] else '{}'::text[] end
        else '{}'::text[] end;
    end if;
    if new.cancel_request_status is distinct from old.cancel_request_status then
      if new.cancel_request_status = 'open' then q = q || array['seller:cancel_request'];
      elsif new.cancel_request_status = 'declined' then q = q || array['buyer:cancel_declined']; end if;
    end if;
  end if;
  if cardinality(q) = 0 then return new; end if;
  select u.email into seller from public.shops sh join auth.users u on u.id = sh.owner_id where sh.id = new.shop_id;
  foreach item in array q loop
    if split_part(item, ':', 1) = 'buyer' and s.email_buyers and new.buyer_email is not null then
      insert into public.finds_emails(order_id, recipient, kind, to_email) values (new.id, 'buyer', split_part(item, ':', 2), new.buyer_email);
    elsif split_part(item, ':', 1) = 'seller' and s.email_sellers and seller is not null then
      insert into public.finds_emails(order_id, recipient, kind, to_email) values (new.id, 'seller', split_part(item, ':', 2), seller);
    end if;
  end loop;
  return new;
end $$;

commit;
