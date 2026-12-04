-- Stage 5: in-site notifications, product imports, and timers for automatically
-- confirmed orders. Runs after 202612030006_marketplace_core.sql, in one transaction.
begin;

alter table public.finds_activity drop constraint finds_activity_kind_check;
alter table public.finds_activity add constraint finds_activity_kind_check
  check (kind in ('product','shop','order','settings','account','import'));

-- ---------------------------------------------------------------------------
-- Notifications: one row per recipient. Only the database writes them.
-- ---------------------------------------------------------------------------
create table public.finds_notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (length(kind) <= 40),
  title text not null check (length(title) <= 200),
  body text not null default '' check (length(body) <= 600),
  link text not null default '' check (link = '' or link ~ '^#/[A-Za-z0-9/_.-]*$'),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index finds_notifications_user on public.finds_notifications(user_id, id desc);
create index finds_notifications_unread on public.finds_notifications(user_id) where read_at is null;
alter table public.finds_notifications enable row level security;
revoke all on public.finds_notifications from public, anon, authenticated;
grant select on public.finds_notifications to authenticated;
grant all on public.finds_notifications to service_role;
create policy finds_notifications_own on public.finds_notifications for select to authenticated using (user_id = auth.uid());

create function public.mark_notifications_read(p_ids bigint[] default null) returns integer
language sql security definer set search_path = '' as $$
  with u as (
    update public.finds_notifications set read_at = now()
    where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids))
    returning 1)
  select count(*)::int from u
$$;
revoke all on function public.mark_notifications_read(bigint[]) from public, anon, authenticated;
grant execute on function public.mark_notifications_read(bigint[]) to authenticated;

create function public.finds_notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text) returns void
language sql security definer set search_path = '' as $$
  insert into public.finds_notifications(user_id, kind, title, body, link)
  select p_user, p_kind, left(p_title, 200), left(coalesce(p_body, ''), 600), coalesce(p_link, '')
  where p_user is not null
$$;
revoke all on function public.finds_notify(uuid,text,text,text,text) from public, anon, authenticated;

create function public.finds_notify_admins(p_kind text, p_title text, p_body text, p_link text) returns void
language sql security definer set search_path = '' as $$
  insert into public.finds_notifications(user_id, kind, title, body, link)
  select p.id, p_kind, left(p_title, 200), left(coalesce(p_body, ''), 600), coalesce(p_link, '')
  from public.profiles p join auth.users u on u.id = p.id where p.role = 'admin'
$$;
revoke all on function public.finds_notify_admins(text,text,text,text) from public, anon, authenticated;

-- Order events for the buyer (registered buyers only; guests get emails),
-- the shop's seller and the Finds admins.
create function public.finds_notify_order() returns trigger
language plpgsql security definer set search_path = '' as $$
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
end $$;
revoke all on function public.finds_notify_order() from public, anon, authenticated;
create trigger finds_notify_order after insert or update of status, cancel_request_status on public.orders
  for each row execute function public.finds_notify_order();

-- Review queue: admins hear about new submissions, sellers hear the decision.
-- Imported pieces are announced once per import, not one by one.
create function public.finds_notify_product() returns trigger
language plpgsql security definer set search_path = '' as $$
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
end $$;
revoke all on function public.finds_notify_product() from public, anon, authenticated;

-- Commission payments: admin hears about a reported payment, the seller hears it was received.
create function public.finds_notify_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare seller uuid; shop_name text;
begin
  select owner_id, name into seller, shop_name from public.shops where id = new.shop_id;
  if tg_op = 'INSERT' and new.status = 'Sent' then
    perform public.finds_notify_admins('payment_sent', shop_name || ' reported a payment', 'EGP ' || new.amount || ' via InstaPay. Check it, then mark it received.', '#/dashboard/commissions');
  elsif tg_op = 'UPDATE' and new.status = 'Received' and old.status is distinct from 'Received' then
    perform public.finds_notify(seller, 'payment_received', 'Payment received', 'Finds received your payment of EGP ' || new.amount || '.', '#/dashboard/balance');
  end if;
  return new;
end $$;
revoke all on function public.finds_notify_payment() from public, anon, authenticated;
create trigger finds_notify_payment after insert or update of status on public.finds_commission_payments
  for each row execute function public.finds_notify_payment();

-- ---------------------------------------------------------------------------
-- Timers. Orders are confirmed automatically, so nothing is cancelled for
-- seller silence; an order not shipped in time is flagged to the seller and admin.
-- ---------------------------------------------------------------------------
alter table public.orders add column overdue_alerted_at timestamptz;

create or replace function public.finds_order_timers() returns integer
language plpgsql security definer set search_path = '' as $$
declare s public.finds_order_settings%rowtype; r record; n int = 0; seller uuid;
begin
  select * into s from public.finds_order_settings where singleton;
  for r in select id, order_number, shop_id, product_name from public.orders
      where status in ('confirmed','preparing') and not needs_review and overdue_alerted_at is null
        and created_at < now() - s.preparing_overdue_days * interval '1 day' for update skip locked loop
    update public.orders set overdue_alerted_at = now() where id = r.id;
    select owner_id into seller from public.shops where id = r.shop_id;
    perform public.finds_notify(seller, 'order_overdue', 'Order ' || r.order_number || ' hasn’t shipped yet',
      r.product_name || ' was ordered ' || s.preparing_overdue_days || ' days ago. Mark it in transit, or cancel it if you can’t deliver.', '#/dashboard/orders');
    perform public.finds_notify_admins('order_overdue', 'Order ' || r.order_number || ' hasn’t shipped after ' || s.preparing_overdue_days || ' days', r.product_name, '#/dashboard/orders');
    n = n + 1;
  end loop;
  for r in select id from public.orders where status = 'shipped' and not needs_review
      and coalesce(shipped_at, updated_at) < now() - (coalesce((select max(m[1]::int) from regexp_matches(delivery_days, '([0-9]+)', 'g') m), 7)
        + s.presumed_delivery_buffer_days) * interval '1 day' for update skip locked loop
    perform public.finds_set_order_status(r.id, 'delivered', 'Website', 'Presumed delivered after the delivery window');
    n = n + 1;
  end loop;
  for r in select id from public.orders where status = 'delivered' and not needs_review
      and protection_ends_at < now() for update skip locked loop
    perform public.finds_set_order_status(r.id, 'completed', 'Website', null, null, null, 'auto');
    n = n + 1;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Product imports (Python tool, run by an admin). Imported pieces always go to
-- the review queue. import_ref (the Instagram post or seller reference) and
-- import_hash (SHA-256 of the first photo) stop a repeated import duplicating pieces.
-- ---------------------------------------------------------------------------
alter table public.products
  add column import_ref text check (import_ref is null or length(import_ref) between 1 and 200),
  add column import_hash text check (import_hash is null or import_hash ~ '^[0-9a-f]{64}$'),
  add column import_notes text not null default '' check (length(import_notes) <= 1000),
  add column imported_at timestamptz;
create unique index products_import_ref on public.products(shop_id, import_ref) where import_ref is not null;
create unique index products_import_hash on public.products(shop_id, import_hash) where import_hash is not null;

create trigger finds_notify_product after insert or update of listing_status, pending_changes on public.products
  for each row execute function public.finds_notify_product();

create function public.admin_import_product(p_shop text, p jsonb) returns jsonb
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
    listing_status, submitted_at, import_ref, import_hash, import_notes, imported_at)
  values (sh.id, v_name, v_desc, v_price, v_size, v_cond, v_style, v_type, v_photos,
    'pending_review', now(), v_ref, v_hash, left(coalesce(p->>'import_notes', ''), 1000), now())
  returning * into pr;
  return jsonb_build_object('result', 'created', 'id', pr.id);
end $$;
revoke all on function public.admin_import_product(text,jsonb) from public, anon, authenticated;
grant execute on function public.admin_import_product(text,jsonb) to authenticated;

-- Called once at the end of an import: activity log, a note to the seller and the admins.
create function public.admin_import_finished(p_shop text, p_created integer, p_skipped integer, p_file text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare sh public.shops%rowtype;
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  select * into sh from public.shops where id = p_shop;
  if not found then raise exception 'Shop % not found', p_shop; end if;
  perform public.finds_log('import', sh.id, null, 'Import' || coalesce(' of ' || left(p_file, 120), '') || ': '
    || greatest(p_created, 0) || ' pieces added for review, ' || greatest(p_skipped, 0) || ' skipped');
  if p_created > 0 then
    perform public.finds_notify(sh.owner_id, 'import', p_created || ' pieces were added to your shop',
      'Finds imported them from your Instagram. They go live after review; you can edit them meanwhile.', '#/dashboard/products');
    perform public.finds_notify_admins('review', p_created || ' imported pieces from ' || sh.name || ' are waiting for review', '', '#/dashboard/review');
  end if;
end $$;
revoke all on function public.admin_import_finished(text,integer,integer,text) from public, anon, authenticated;
grant execute on function public.admin_import_finished(text,integer,integer,text) to authenticated;

commit;
