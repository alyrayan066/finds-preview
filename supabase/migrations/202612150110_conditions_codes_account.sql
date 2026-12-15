-- Conditions, product codes and safer account changes.
--
-- 1. Conditions are now New, Very Good, Good and OK. The condition alone tells buyers whether a piece is
--    thrifted (New = not thrifted; Very Good, Good, OK = thrifted), so the Thrifted badge is gone from the
--    site. Existing pieces are renamed one to one, keeping their meaning:
--      New with tags -> New, Like new -> Very Good, Good -> Good, Worn -> OK.
--    Saves and imports still accept the old names (an older Importer keeps working) and store the new one.
--    products.is_thrifted is kept untouched (no data is dropped); nothing shows it any more.
-- 2. Every piece gets a short product code (products.code, e.g. FN-013), unique, made by the database.
--    Demo pieces keep their FN-001..FN-012 ids as codes. The code is NOT in the public buyer_products
--    view: only the shop's owner and admins can read it (products RLS), and it goes in order emails.
-- 3. change_my_password: changing a password needs the current password (5 tries per 15 minutes),
--    a new password of 8-72 characters that differs from the old one, and signs out every other session.
-- 4. delete_my_account now also needs the typed word DELETE, checked by the server.
-- Rollback: supabase/rollback/202612150110_conditions_codes_account_down.sql
begin;

-- 1. Conditions -------------------------------------------------------------------------------------
create or replace function public.finds_condition(p text) returns text
language sql immutable set search_path = '' as $$
  select case lower(trim(coalesce(p, '')))
    when 'new' then 'New' when 'new with tags' then 'New'
    when 'very good' then 'Very Good' when 'like new' then 'Very Good'
    when 'good' then 'Good'
    when 'ok' then 'OK' when 'worn' then 'OK'
    else null end
$$;
grant execute on function public.finds_condition(text) to anon, authenticated, service_role;

update public.products set condition = public.finds_condition(condition)
  where public.finds_condition(condition) is not null and condition is distinct from public.finds_condition(condition);

-- 2. Product codes ----------------------------------------------------------------------------------
create sequence if not exists public.products_code_seq;
alter table public.products add column if not exists code text;
update public.products set code = upper(id) where code is null and id ~* '^FN-[0-9]{1,4}$';
select pg_catalog.setval('public.products_code_seq',
  greatest(coalesce((select max(substring(code from 4)::int) from public.products where code ~ '^FN-[0-9]+$'), 0), 12));
update public.products p set code = 'FN-' || lpad(nextval('public.products_code_seq')::text, 3, '0')
  from (select id from public.products where code is null order by coalesce(published_at, updated_at), id) x
  where p.id = x.id;
alter table public.products alter column code set default ('FN-' || lpad(nextval('public.products_code_seq')::text, 3, '0'));
alter table public.products alter column code set not null;
alter table public.products add constraint products_code_key unique (code);
grant usage on sequence public.products_code_seq to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.seller_save_product(p jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  pr public.products%rowtype; sh public.shops%rowtype; admin boolean = public.is_finds_admin();
  submit boolean = coalesce((p->>'submit')::boolean, false);
  v_name text = trim(coalesce(p->>'name', '')); v_desc text = coalesce(p->>'description', '');
  v_size text = trim(coalesce(p->>'size', '')); v_cond text = public.finds_condition(p->>'condition');
  v_style text = trim(coalesce(p->>'style', '')); v_type text = trim(coalesce(p->>'item_type', ''));
  v_price numeric; v_photos text[]; is_new boolean; v_thrift boolean;
begin
  begin v_price = (p->>'price')::numeric; exception when others then raise exception 'Enter a valid price'; end;
  begin v_thrift = (p->>'is_thrifted')::boolean; exception when others then raise exception 'Thrifted must be yes or no'; end;
  select coalesce(array_agg(x), '{}') into v_photos from jsonb_array_elements_text(coalesce(p->'photos', '[]'::jsonb)) x;
  if nullif(p->>'id', '') is not null then
    select * into pr from public.products where id = p->>'id' for update;
    if not found then raise exception 'Product not found'; end if;
  end if;
  is_new = pr.id is null;
  select * into sh from public.shops where id = coalesce(pr.shop_id, p->>'shop_id');
  -- coalesce: a shop with no owner must refuse non-admins (owner_id = uid is null there, which let saves through).
  if not found or not (coalesce(sh.owner_id = auth.uid(), false) or admin) then raise exception 'Shop not found'; end if;
  if length(v_name) not between 1 and 120 then raise exception 'Name is required (up to 120 characters)'; end if;
  if length(v_desc) > 2000 then raise exception 'Description is too long (2000 characters max)'; end if;
  if v_price is null or v_price < 0 or v_price > 1000000 then raise exception 'Enter a valid price'; end if;
  if length(v_size) > 40 or length(v_style) > 40 or length(v_type) > 40 then raise exception 'Size, style and type must be short'; end if;
  if v_cond is null then raise exception 'Choose a condition'; end if;
  if cardinality(v_photos) > 6 then raise exception 'Up to 6 photos per piece'; end if;
  if not public.finds_valid_photos(sh.id, v_photos, case when is_new then '{}' else pr.photos end) then raise exception 'Photos must be uploaded through the dashboard'; end if;
  if submit and (cardinality(v_photos) = 0 or v_type = '' or v_size = '') then raise exception 'Add at least one photo, a size and an item type before publishing'; end if;

  if is_new then
    insert into public.products(shop_id, name, description, price, size, condition, style, item_type, photos, is_thrifted,
      listing_status, submitted_at, published_at)
    values (sh.id, v_name, v_desc, v_price, v_size, v_cond, v_style, v_type, v_photos, coalesce(v_thrift, false),
      case when submit then 'published' else 'draft' end, case when submit then now() end, case when submit then now() end)
    returning * into pr;
    perform public.finds_log('product', sh.id, pr.id, '“' || v_name || '” created as ' || pr.listing_status);
    return pr.id;
  end if;

  if pr.status in ('ordered','in_transit') and v_price <> pr.price then raise exception 'The price can''t change while the piece has an active order'; end if;

  update public.products set name = v_name, description = v_desc, price = v_price, size = v_size, condition = v_cond,
    style = v_style, item_type = v_type, photos = v_photos, is_thrifted = coalesce(v_thrift, is_thrifted), pending_changes = null, review_note = '',
    listing_status = case when listing_status in ('published','archived') then listing_status when submit then 'published' else 'draft' end,
    submitted_at = case when submit and listing_status not in ('published','archived') then now() else submitted_at end,
    published_at = case when submit and listing_status not in ('published','archived') then coalesce(published_at, now()) else published_at end
  where id = pr.id returning * into pr;
  perform public.finds_log('product', sh.id, pr.id, '“' || v_name || '” saved (' || pr.listing_status || ')');
  return pr.id;
end $function$;

CREATE OR REPLACE FUNCTION public.admin_import_product(p_shop text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  sh public.shops%rowtype; pr public.products%rowtype; v_price numeric; v_photos text[]; v_thrift boolean;
  v_ref text = nullif(trim(coalesce(p->>'import_ref', '')), ''); v_hash text = nullif(p->>'import_hash', '');
  v_name text = trim(coalesce(p->>'name', '')); v_desc text = coalesce(p->>'description', '');
  v_size text = trim(coalesce(p->>'size', '')); v_cond text = public.finds_condition(p->>'condition');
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
  begin v_thrift = (p->>'is_thrifted')::boolean; exception when others then raise exception 'is_thrifted must be true or false'; end;
  select coalesce(array_agg(x), '{}') into v_photos from jsonb_array_elements_text(coalesce(p->'photos', '[]'::jsonb)) x;
  if length(v_name) not between 1 and 120 then raise exception 'Name is required (up to 120 characters)'; end if;
  if length(v_desc) > 2000 then raise exception 'Description is too long'; end if;
  if v_price is null or v_price <= 0 or v_price > 1000000 then raise exception 'Invalid price'; end if;
  if length(v_size) > 40 or length(v_style) > 40 or length(v_type) > 40 then raise exception 'Size, style and type must be short'; end if;
  if v_cond is null then raise exception 'Invalid condition'; end if;
  if cardinality(v_photos) not between 1 and 6 then raise exception 'Between 1 and 6 photos are required'; end if;
  if not public.finds_valid_photos(sh.id, v_photos, '{}') then raise exception 'Photos must be uploaded to the shop folder first'; end if;
  insert into public.products(shop_id, name, description, price, size, condition, style, item_type, photos, is_thrifted,
    listing_status, submitted_at, published_at, import_ref, import_hash, import_notes, imported_at)
  values (sh.id, v_name, v_desc, v_price, v_size, v_cond, v_style, v_type, v_photos, coalesce(v_thrift, false),
    'published', now(), now(), v_ref, v_hash, left(coalesce(p->>'import_notes', ''), 1000), now())
  returning * into pr;
  return jsonb_build_object('result', 'created', 'id', pr.id);
end $function$;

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
    'order', jsonb_build_object('number', o.order_number, 'status', o.status, 'product', o.product_name, 'productCode', pr.code, 'price', o.price,
      'shop', sh.name, 'paymentNote', sh.payment_note, 'buyerName', o.buyer_name, 'phone', o.phone, 'buyerEmail', o.buyer_email,
      'city', o.city, 'address', o.address, 'mapLink', o.map_link, 'deliveryDays', o.delivery_days, 'createdAt', o.created_at,
      'courier', o.courier, 'tracking', o.tracking_note, 'protectionEndsAt', o.protection_ends_at,
      'cancelReason', o.cancel_reason, 'statusNote', o.status_note, 'cancelRequestReason', o.cancel_request_reason,
      'cancelRequestAnswer', o.cancel_request_answer, 'disputeReason', o.dispute_reason, 'disputeMessage', o.dispute_message,
      'resolution', o.resolution_note, 'responseHours', st.expiry_hours)) order by u.id), '[]'::jsonb)
  into out
  from u join public.orders o on o.id = u.order_id join public.shops sh on sh.id = o.shop_id
  left join public.products pr on pr.id = o.product_id
  cross join public.finds_order_settings st where st.singleton;
  return out;
end $$;
revoke all on function public.finds_claim_emails(integer) from public, anon, authenticated;
grant execute on function public.finds_claim_emails(integer) to service_role;

-- 3. Password changes -------------------------------------------------------------------------------
create or replace function public.change_my_password(p_current text, p_new text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  hash text;
  sid uuid;
  ended int;
begin
  if uid is null then return jsonb_build_object('error', 'Sign in first.'); end if;
  if not public.order_limit('change-password', 'user:' || uid::text, 5) then
    return jsonb_build_object('error', 'Too many tries. Wait 15 minutes and try again.');
  end if;
  select encrypted_password into hash from auth.users where id = uid;
  if not found then return jsonb_build_object('error', 'This account no longer exists.'); end if;
  if coalesce(hash, '') = '' or extensions.crypt(coalesce(p_current, ''), hash) <> hash then
    return jsonb_build_object('error', 'Your current password isn’t right.');
  end if;
  if length(coalesce(p_new, '')) < 8 then return jsonb_build_object('error', 'Use at least 8 characters for your new password.'); end if;
  if octet_length(p_new) > 72 then return jsonb_build_object('error', 'That password is too long (72 characters max).'); end if;
  if extensions.crypt(p_new, hash) = hash then return jsonb_build_object('error', 'Choose a password you haven’t been using.'); end if;

  update auth.users set encrypted_password = extensions.crypt(p_new, extensions.gen_salt('bf', 10)), updated_at = now()
    where id = uid;
  -- Every other signed-in device must sign in again with the new password.
  begin sid := nullif(auth.jwt() ->> 'session_id', '')::uuid; exception when others then sid := null; end;
  delete from auth.sessions where user_id = uid and (sid is null or id <> sid);
  get diagnostics ended = row_count;
  perform public.finds_log('account', null, null, 'A password was changed by its owner.');
  return jsonb_build_object('changed', true, 'signedOutSessions', ended);
end $$;
revoke all on function public.change_my_password(text, text) from public, anon;
grant execute on function public.change_my_password(text, text) to authenticated;

-- 4. Account deletion -------------------------------------------------------------------------------
drop function if exists public.delete_my_account(text);
create or replace function public.delete_my_account(p_password text, p_confirm text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  me public.profiles;
  hash text;
  sh record;
  open_n int;
  owed numeric;
  shop_names text := '';
  a record;
begin
  if uid is null then return jsonb_build_object('error', 'Sign in first.'); end if;
  -- An explicit, typed confirmation is required by the server, not only the page.
  if coalesce(upper(trim(p_confirm)), '') <> 'DELETE' then
    return jsonb_build_object('error', 'Type DELETE to confirm.');
  end if;
  if not public.order_limit('delete-account', 'user:' || uid::text, 5) then
    return jsonb_build_object('error', 'Too many tries. Wait 15 minutes and try again.');
  end if;
  select encrypted_password into hash from auth.users where id = uid;
  if not found then return jsonb_build_object('error', 'This account no longer exists.'); end if;
  if coalesce(hash, '') = '' or extensions.crypt(coalesce(p_password, ''), hash) <> hash then
    return jsonb_build_object('error', 'That password isn’t right.');
  end if;
  select * into me from public.profiles where id = uid;
  if me.is_owner then
    return jsonb_build_object('error', 'The owner account can’t be deleted.');
  end if;

  for sh in select s.id, s.name from public.shops s where s.owner_id = uid loop
    select count(*) into open_n from public.orders o where o.shop_id = sh.id and o.status not in ('completed', 'returned', 'cancelled');
    if open_n > 0 then
      return jsonb_build_object('error', format('%s has %s open order%s. Finish or cancel %s before deleting your account.', sh.name, open_n, case when open_n = 1 then '' else 's' end, case when open_n = 1 then 'it' else 'them' end));
    end if;
    owed := coalesce((select sum(c.amount) from public.finds_commissions c where c.shop_id = sh.id and c.status <> 'Void'), 0)
      + coalesce((select sum(x.amount) from public.finds_commission_adjustments x where x.shop_id = sh.id), 0)
      - coalesce((select sum(p.amount) from public.finds_commission_payments p where p.shop_id = sh.id and p.status = 'Received'), 0);
    if owed > 0 then
      return jsonb_build_object('error', format('%s still owes Finds EGP %s in commission. Once your payment is confirmed you can delete your account.', sh.name, to_char(owed, 'FM999G999G990D00')));
    end if;
    update public.shops set status = 'suspended' where id = sh.id;
    perform public.finds_log('account', sh.id, sh.id, format('The seller of %s deleted their account. The shop is suspended and hidden from buyers.', sh.name));
    shop_names := shop_names || case when shop_names = '' then '' else ', ' end || sh.name;
  end loop;

  if shop_names <> '' then
    for a in select p.id from public.profiles p where p.role = 'admin' and p.id <> uid loop
      perform public.finds_notify(a.id, 'account', 'A seller deleted their account', format('%s is now suspended and hidden from buyers. Its orders and commission history are kept.', shop_names), '#/dashboard/sellers');
    end loop;
  else
    perform public.finds_log('account', null, null, format('A%s account was deleted by its owner.', case me.role when 'admin' then 'n admin' when 'seller' then ' seller' else ' buyer' end));
  end if;

  delete from auth.users where id = uid;
  return jsonb_build_object('deleted', true);
end $$;
revoke all on function public.delete_my_account(text, text) from public, anon;
grant execute on function public.delete_my_account(text, text) to authenticated;

commit;
