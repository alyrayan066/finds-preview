-- Thrifted pieces: an explicit yes/no a seller or admin sets on each piece. Nothing is guessed.
-- Adds products.is_thrifted (default false), shows it on the public buyer_products view, and lets the
-- dashboard save and the importer set it. An edit that doesn't send the field keeps the current value.
-- Permissions don't change: the table and view grants are table-level, and replacing the view and
-- functions keeps their existing grants.
-- Also fixes seller_save_product's owner check, which let any signed-in user save pieces in a shop that
-- has no owner (the null comparison didn't fail).

alter table public.products add column if not exists is_thrifted boolean not null default false;

create or replace view public.buyer_products with (security_barrier = true) as
 SELECT p.id,
    p.shop_id,
    p.name,
    p.price,
    p.size,
    p.condition,
    p.style,
    p.item_type,
        CASE
            WHEN p.status = 'available'::text THEN 'available'::text
            ELSE 'sold'::text
        END AS status,
    p.image,
    p.alternate_image,
    p.description,
    p.photos,
    p.is_thrifted
   FROM public.products p
     JOIN public.shops s ON s.id = p.shop_id
  WHERE p.listing_status = 'published'::text AND s.status = 'live'::text;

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
  v_size text = trim(coalesce(p->>'size', '')); v_cond text = coalesce(p->>'condition', '');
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
  if v_cond not in ('New with tags','Like new','Good','Worn') then raise exception 'Choose a condition'; end if;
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
  begin v_thrift = (p->>'is_thrifted')::boolean; exception when others then raise exception 'is_thrifted must be true or false'; end;
  select coalesce(array_agg(x), '{}') into v_photos from jsonb_array_elements_text(coalesce(p->'photos', '[]'::jsonb)) x;
  if length(v_name) not between 1 and 120 then raise exception 'Name is required (up to 120 characters)'; end if;
  if length(v_desc) > 2000 then raise exception 'Description is too long'; end if;
  if v_price is null or v_price <= 0 or v_price > 1000000 then raise exception 'Invalid price'; end if;
  if length(v_size) > 40 or length(v_style) > 40 or length(v_type) > 40 then raise exception 'Size, style and type must be short'; end if;
  if v_cond not in ('New with tags','Like new','Good','Worn') then raise exception 'Invalid condition'; end if;
  if cardinality(v_photos) not between 1 and 6 then raise exception 'Between 1 and 6 photos are required'; end if;
  if not public.finds_valid_photos(sh.id, v_photos, '{}') then raise exception 'Photos must be uploaded to the shop folder first'; end if;
  insert into public.products(shop_id, name, description, price, size, condition, style, item_type, photos, is_thrifted,
    listing_status, submitted_at, published_at, import_ref, import_hash, import_notes, imported_at)
  values (sh.id, v_name, v_desc, v_price, v_size, v_cond, v_style, v_type, v_photos, coalesce(v_thrift, false),
    'published', now(), now(), v_ref, v_hash, left(coalesce(p->>'import_notes', ''), 1000), now())
  returning * into pr;
  return jsonb_build_object('result', 'created', 'id', pr.id);
end $function$;
