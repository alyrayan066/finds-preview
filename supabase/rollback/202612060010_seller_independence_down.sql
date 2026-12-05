-- Rollback for 202612060010_seller_independence.sql: restores the review queue,
-- admin order actions and the previous order notifications exactly as they were.
-- Product data applied by the migration (pending edits, published pieces) is not
-- reverted: those changes were made live and stay live.
begin;

CREATE OR REPLACE FUNCTION public.seller_save_product(p jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pr public.products%rowtype; sh public.shops%rowtype; admin boolean = public.is_finds_admin();
  submit boolean = coalesce((p->>'submit')::boolean, false);
  auto_publish boolean;
  v_name text = trim(coalesce(p->>'name', '')); v_desc text = coalesce(p->>'description', '');
  v_size text = trim(coalesce(p->>'size', '')); v_cond text = coalesce(p->>'condition', '');
  v_style text = trim(coalesce(p->>'style', '')); v_type text = trim(coalesce(p->>'item_type', ''));
  v_price numeric; v_photos text[];
  content jsonb; live_content jsonb; is_new boolean;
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
  if submit and (cardinality(v_photos) = 0 or v_type = '' or v_size = '') then raise exception 'Add at least one photo, a size and an item type before submitting'; end if;

  -- Admin is the reviewer; trusted shops publish directly only when the setting is on.
  auto_publish = admin or (sh.trust_level = 'trusted' and coalesce((select trusted_publishing_enabled from public.finds_order_settings where singleton), false));

  if is_new then
    insert into public.products(shop_id, name, description, price, size, condition, style, item_type, photos,
      listing_status, submitted_at, published_at)
    values (sh.id, v_name, v_desc, v_price, v_size, v_cond, v_style, v_type, v_photos,
      case when submit and auto_publish then 'published' when submit then 'pending_review' else 'draft' end,
      case when submit then now() end, case when submit and auto_publish then now() end)
    returning * into pr;
    perform public.finds_log('product', sh.id, pr.id, '“' || v_name || '” created as ' || replace(pr.listing_status, '_', ' '));
    return pr.id;
  end if;

  if pr.status in ('ordered','in_transit') and v_price <> pr.price then raise exception 'The price can''t change while the piece has an active order'; end if;

  if pr.listing_status in ('draft','pending_review','rejected') or (pr.listing_status = 'published' and auto_publish) or pr.listing_status = 'archived' then
    update public.products set name = v_name, description = v_desc, price = v_price, size = v_size, condition = v_cond,
      style = v_style, item_type = v_type, photos = v_photos, pending_changes = null,
      listing_status = case
        when listing_status in ('published','archived') then listing_status
        when submit and auto_publish then 'published'
        when submit then 'pending_review'
        else 'draft' end,
      submitted_at = case when submit and listing_status not in ('published','archived') then now() else submitted_at end,
      published_at = case when submit and auto_publish and listing_status not in ('published','archived') then now() else published_at end,
      review_note = case when submit then '' else review_note end
    where id = pr.id returning * into pr;
    perform public.finds_log('product', sh.id, pr.id, '“' || v_name || '” saved (' || replace(pr.listing_status, '_', ' ') || ')');
    return pr.id;
  end if;

  -- Live product in a reviewed shop: a lower price applies now; everything else waits for review.
  content = jsonb_build_object('name', v_name, 'description', v_desc, 'size', v_size, 'condition', v_cond,
    'style', v_style, 'item_type', v_type, 'photos', to_jsonb(v_photos), 'price', v_price);
  live_content = jsonb_build_object('name', pr.name, 'description', pr.description, 'size', pr.size, 'condition', pr.condition,
    'style', pr.style, 'item_type', pr.item_type, 'photos', to_jsonb(pr.photos), 'price', greatest(pr.price, v_price));
  if v_price < pr.price then
    update public.products set price = v_price where id = pr.id;
    content = content - 'price';
    live_content = live_content - 'price';
  elsif v_price = pr.price then
    content = content - 'price';
    live_content = live_content - 'price';
  end if;
  update public.products set
    pending_changes = case when content = live_content then null else content end,
    submitted_at = case when content = live_content then submitted_at else now() end,
    review_note = ''
  where id = pr.id returning * into pr;
  perform public.finds_log('product', sh.id, pr.id, '“' || v_name || '” ' || case when pr.pending_changes is null then 'saved' else 'changes sent for review' end);
  return pr.id;
end $function$;


CREATE OR REPLACE FUNCTION public.admin_import_product(p_shop text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    listing_status, submitted_at, import_ref, import_hash, import_notes, imported_at)
  values (sh.id, v_name, v_desc, v_price, v_size, v_cond, v_style, v_type, v_photos,
    'pending_review', now(), v_ref, v_hash, left(coalesce(p->>'import_notes', ''), 1000), now())
  returning * into pr;
  return jsonb_build_object('result', 'created', 'id', pr.id);
end $function$;


CREATE OR REPLACE FUNCTION public.seller_order_action(p_order bigint, p_action text, p_note text DEFAULT NULL::text, p_reason text DEFAULT NULL::text, p_relist boolean DEFAULT NULL::boolean, p_courier text DEFAULT NULL::text, p_tracking text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders%rowtype; admin boolean = public.is_finds_admin(); who text;
begin
  select * into o from public.orders where id = p_order for update;
  if not found or not (public.owns_finds_shop(o.shop_id) or admin) then raise exception 'Order not found'; end if;
  who = case when public.owns_finds_shop(o.shop_id) then 'Seller' else 'Admin' end;
  if o.needs_review and not admin then raise exception 'This order is waiting for an admin review'; end if;
  if p_action = 'prepare' then
    if o.status <> 'confirmed' then raise exception 'Only a new order can be confirmed'; end if;
    perform public.finds_set_order_status(o.id, 'preparing', who, p_note);
  elsif p_action = 'ship' then
    if o.status not in ('confirmed','preparing') then raise exception 'This order can''t be marked shipped now'; end if;
    if o.cancel_request_status = 'open' then raise exception 'Answer the buyer''s cancellation request first'; end if;
    update public.orders set courier = left(trim(coalesce(p_courier, '')), 120), tracking_note = left(trim(coalesce(p_tracking, '')), 300) where id = o.id;
    perform public.finds_set_order_status(o.id, 'shipped', who, p_note);
  elsif p_action = 'deliver' then
    if o.status <> 'shipped' then raise exception 'Only a shipped order can be marked delivered'; end if;
    perform public.finds_set_order_status(o.id, 'delivered', who, p_note);
  elsif p_action = 'cancel' then
    if o.status not in ('confirmed','preparing','shipped') then raise exception 'This order can''t be cancelled by the seller now'; end if;
    if coalesce(p_reason, '') not in ('buyer_unreachable','buyer_refused_delivery','item_unavailable','other') then raise exception 'Choose a cancellation reason'; end if;
    if p_reason = 'other' and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Add a short note explaining the cancellation'; end if;
    perform public.finds_set_order_status(o.id, 'cancelled', who, p_note, p_relist, p_reason);
  elsif p_action in ('approve_cancel','decline_cancel') then
    if o.cancel_request_status is distinct from 'open' then raise exception 'There is no open cancellation request'; end if;
    if p_action = 'approve_cancel' then
      update public.orders set cancel_request_answer = left(trim(coalesce(p_note, '')), 500) where id = o.id;
      perform public.finds_set_order_status(o.id, 'cancelled', who, 'Cancellation request approved', coalesce(p_relist, true), 'buyer_cancelled');
    else
      if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'Tell the buyer why the request was declined'; end if;
      update public.orders set cancel_request_status = 'declined', cancel_request_answer = left(trim(p_note), 500), updated_at = now() where id = o.id;
      insert into public.finds_order_events(order_id, actor, message) values (o.id, who, 'Cancellation request declined: ' || left(trim(p_note), 300));
    end if;
  else
    raise exception 'Unknown action';
  end if;
end $function$;


CREATE OR REPLACE FUNCTION public.finds_buyer_action(p_order bigint, p_action text, p_reason text, p_message text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  else
    raise exception 'FINDS:Unknown action.';
  end if;
  return public.finds_order_for_buyer(o);
end $function$;


CREATE OR REPLACE FUNCTION public.finds_order_for_buyer(o orders)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      case when o.status in ('shipped','delivered') then 'report' end], null)))
  from public.shops s left join public.products p on p.id = o.product_id where s.id = o.shop_id
$function$;


CREATE OR REPLACE FUNCTION public.finds_notify_order()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  seller uuid; shop_name text; num text = new.order_number; piece text = new.product_name;
  track text = '#/track/' || new.order_number; dash text = '#/dashboard/orders';
  reason text = replace(coalesce(new.cancel_reason, 'other'), '_', ' ');
begin
  select owner_id, name into seller, shop_name from public.shops where id = new.shop_id;
  if tg_op = 'INSERT' then
    perform public.finds_notify(seller, 'order_new', 'New order ' || num || ': ' || piece,
      'Confirmed automatically. Contact ' || new.buyer_name || ' on ' || new.phone || ' to arrange payment and delivery, then mark it in transit.', dash);
    perform public.finds_notify(new.buyer_id, 'order_confirmed', 'Order ' || num || ' confirmed',
      shop_name || ' will contact you to arrange payment and delivery.', track);
    perform public.finds_notify_admins('order_new', 'New order ' || num || ' at ' || shop_name, piece || ' · EGP ' || new.price, dash);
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
        perform public.finds_notify(seller, 'order_disputed', 'Problem reported on ' || num, 'The buyer reported: ' || replace(coalesce(new.dispute_reason, 'other'), '_', ' ') || '. Finds will contact you.', dash);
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
end $function$;


CREATE OR REPLACE FUNCTION public.finds_queue_order_emails()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.finds_order_settings%rowtype; seller text; q text[] = '{}'; item text;
begin
  select * into s from public.finds_order_settings where singleton;
  if tg_op = 'INSERT' then
    q = array['buyer:placed', 'seller:new_order'];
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
end $function$;


CREATE OR REPLACE FUNCTION public.admin_review_product(p_id text, p_decision text, p_note text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pr public.products%rowtype; c jsonb; note text = left(trim(coalesce(p_note, '')), 500);
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  if p_decision not in ('approve','reject') then raise exception 'Invalid decision'; end if;
  if p_decision = 'reject' and length(note) < 3 then raise exception 'Add a note so the seller knows what to fix'; end if;
  select * into pr from public.products where id = p_id for update;
  if not found then raise exception 'Product not found'; end if;
  if pr.listing_status = 'pending_review' then
    update public.products set listing_status = case when p_decision = 'approve' then 'published' else 'rejected' end,
      published_at = case when p_decision = 'approve' then coalesce(published_at, now()) else published_at end,
      review_note = case when p_decision = 'reject' then note else '' end
    where id = pr.id;
  elsif pr.pending_changes is not null then
    c = pr.pending_changes;
    if p_decision = 'approve' then
      if c ? 'price' and pr.status in ('ordered','in_transit') then raise exception 'The price can''t change while the piece has an active order'; end if;
      update public.products set
        name = coalesce(c->>'name', name), description = coalesce(c->>'description', description),
        size = coalesce(c->>'size', size), condition = coalesce(c->>'condition', condition),
        style = coalesce(c->>'style', style), item_type = coalesce(c->>'item_type', item_type),
        photos = case when c ? 'photos' then array(select jsonb_array_elements_text(c->'photos')) else photos end,
        price = coalesce((c->>'price')::numeric, price),
        pending_changes = null, review_note = ''
      where id = pr.id;
    else
      update public.products set pending_changes = null, review_note = note where id = pr.id;
    end if;
  else
    raise exception 'Nothing is waiting for review on this piece';
  end if;
  perform public.finds_log('product', pr.shop_id, pr.id, '“' || pr.name || '” ' || case when p_decision = 'approve' then 'approved' else 'rejected' end
    || case when note <> '' then ': ' || note else '' end);
end $function$;


CREATE OR REPLACE FUNCTION public.admin_order_action(p_order bigint, p_to text, p_note text, p_relist boolean DEFAULT NULL::boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'A note is required for admin decisions'; end if;
  if p_to not in ('confirmed','preparing','shipped','delivered','completed','returned','cancelled') then raise exception 'Invalid status'; end if;
  select * into o from public.orders where id = p_order for update;
  if not found then raise exception 'Order not found'; end if;
  if o.status in ('completed','returned','cancelled') and p_to not in ('completed','returned','cancelled') then
    if exists (select 1 from public.orders where product_id = o.product_id and id <> o.id and status in ('confirmed','preparing','shipped','delivered','disputed')) then
      raise exception 'This piece has another active order';
    end if;
  end if;
  update public.orders set needs_review = false,
    resolution_note = case when o.status = 'disputed' then left(trim(p_note), 1000) else resolution_note end
  where id = o.id;
  if o.status = p_to then
    insert into public.finds_order_events(order_id, actor, message) values (o.id, 'Admin', 'Reviewed, status kept: ' || left(trim(p_note), 300));
  else
    perform public.finds_set_order_status(o.id, p_to, 'Admin', p_note, p_relist, case when p_to = 'cancelled' then 'admin' end,
      case when p_to = 'completed' then 'admin' end);
  end if;
end $function$;


CREATE OR REPLACE FUNCTION public.admin_delete_test_order(num text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare o public.orders%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  select * into o from public.orders where order_number = upper(trim(num)) for update;
  if not found then raise exception 'Order not found'; end if;
  if exists (select 1 from public.finds_commissions where order_id = o.id) then raise exception 'This order has commission history and can''t be deleted'; end if;
  delete from public.finds_order_events where order_id = o.id;
  delete from public.orders where id = o.id;
  if o.status in ('confirmed','preparing','shipped','delivered','disputed') then
    update public.products set status = 'available' where id = o.product_id and status in ('ordered','in_transit');
  end if;
end $function$;


CREATE OR REPLACE FUNCTION public.finds_notify_product()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare seller uuid; shop_name text; piece text = '“' || new.name || '”';
begin
  select owner_id, name into seller, shop_name from public.shops where id = new.shop_id;
  if new.listing_status = 'pending_review' and (tg_op = 'INSERT' or old.listing_status <> 'pending_review')
     and not (tg_op = 'INSERT' and new.import_ref is not null) then
    perform public.finds_notify_admins('review', piece || ' is waiting for review', shop_name, '#/dashboard/review');
  end if;
  if tg_op = 'UPDATE' then
    if old.pending_changes is null and new.pending_changes is not null then
      perform public.finds_notify_admins('review', 'Changes to ' || piece || ' are waiting for review', shop_name, '#/dashboard/review');
    end if;
    if public.is_finds_admin() and not public.owns_finds_shop(new.shop_id) then
      if old.listing_status = 'pending_review' and new.listing_status = 'published' then
        perform public.finds_notify(seller, 'review_approved', piece || ' is live', 'Buyers can now see and order it.', '#/dashboard/products');
      elsif old.listing_status = 'pending_review' and new.listing_status = 'rejected' then
        perform public.finds_notify(seller, 'review_rejected', piece || ' needs changes', new.review_note, '#/dashboard/products');
      elsif old.pending_changes is not null and new.pending_changes is null then
        perform public.finds_notify(seller, case when new.review_note = '' then 'review_approved' else 'review_rejected' end,
          case when new.review_note = '' then 'Your changes to ' || piece || ' are live' else 'Your changes to ' || piece || ' weren’t approved' end,
          new.review_note, '#/dashboard/products');
      end if;
    end if;
  end if;
  return new;
end $function$;


drop trigger if exists finds_notify_product on public.products;
create trigger finds_notify_product after insert or update of listing_status, pending_changes on public.products
  for each row execute function public.finds_notify_product();

revoke all on function public.finds_notify_product() from public, anon, authenticated;
revoke all on function public.admin_review_product(text, text, text) from public, anon;
revoke all on function public.admin_order_action(bigint, text, text, boolean) from public, anon;
revoke all on function public.admin_delete_test_order(text) from public, anon;
grant execute on function public.admin_review_product(text, text, text) to authenticated;
grant execute on function public.admin_order_action(bigint, text, text, boolean) to authenticated;
grant execute on function public.admin_delete_test_order(text) to authenticated;

commit;
