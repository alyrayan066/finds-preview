-- Ownerless shops: seller_save_shop and send_shop_message refuse non-admins on a shop with no owner.
--
-- Both checked "owner_id = the signed-in user". For a shop with no owner that comparison is null, not
-- false, so "not (null or false)" is null and the IF never raised: any signed-in user could edit an
-- ownerless shop's details or post in its message thread as that shop. coalesce(..., false) turns the
-- null into a refusal, the same fix migration 202612120100_thrifted.sql made in seller_save_product.
-- Nothing else in either function changes. Replacing a function keeps its existing grants; they are
-- restated below anyway. No table or data changes.

begin;

create or replace function public.seller_save_shop(p_shop text, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare sh public.shops%rowtype; d jsonb = coalesce(p->'delivery_times', '[]'::jsonb); x jsonb;
begin
  select * into sh from public.shops where id = p_shop for update;
  if not found or not (coalesce(sh.owner_id = auth.uid(), false) or public.is_finds_admin()) then raise exception 'Shop not found'; end if;
  if length(trim(coalesce(p->>'name', ''))) not between 1 and 120 then raise exception 'Shop name is required (up to 120 characters)'; end if;
  if length(coalesce(p->>'description', '')) > 1000 then raise exception 'Description is too long (1000 characters max)'; end if;
  if coalesce(p->>'instagram', '') !~ '^@?[A-Za-z0-9._]{0,30}$' then raise exception 'Instagram handle can only use letters, numbers, dots and underscores'; end if;
  if length(coalesce(p->>'payment_note', '')) > 300 then raise exception 'Payment note is too long (300 characters max)'; end if;
  if coalesce(p->>'other_cities_days', '') !~ '^[0-9]+(\s*-\s*[0-9]+)?$' then raise exception 'Other cities: enter days as a number or a range such as 3-5'; end if;
  if jsonb_typeof(d) <> 'array' or jsonb_array_length(d) > 30 then raise exception 'Invalid delivery times'; end if;
  if p ? 'accepts_returns' and jsonb_typeof(p->'accepts_returns') not in ('boolean', 'null') then raise exception 'Invalid returns setting'; end if;
  for x in select * from jsonb_array_elements(d) loop
    if length(trim(coalesce(x->>'city', ''))) not between 2 and 50 or coalesce(x->>'days', '') !~ '^[0-9]+(\s*-\s*[0-9]+)?$' then
      raise exception 'Each delivery row needs a city and days such as 1-2';
    end if;
  end loop;
  update public.shops set
    name = trim(p->>'name'), description = coalesce(p->>'description', ''),
    instagram = regexp_replace(coalesce(p->>'instagram', ''), '^@', ''),
    payment_note = trim(coalesce(p->>'payment_note', '')),
    delivery_times = d, other_cities_days = trim(p->>'other_cities_days'),
    delivery_is_sample = case when d = sh.delivery_times and trim(p->>'other_cities_days') = sh.other_cities_days then sh.delivery_is_sample else false end,
    accepts_returns = case when p ? 'accepts_returns' then (p->>'accepts_returns')::boolean else sh.accepts_returns end
  where id = sh.id;
  perform public.finds_log('shop', sh.id, sh.id, 'Shop details saved');
end $$;
revoke all on function public.seller_save_shop(text,jsonb) from public, anon, authenticated;
grant execute on function public.seller_save_shop(text,jsonb) to authenticated;

create or replace function public.send_shop_message(p_shop text, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); admin boolean := public.is_finds_admin(); sh public.shops%rowtype;
  clean text := trim(coalesce(p_body, '')); who text; new_id bigint;
begin
  if me is null then raise exception 'FINDS:Sign in to send a message.'; end if;
  select * into sh from public.shops where id = p_shop;
  if not found or not (admin or coalesce(sh.owner_id = me, false)) then raise exception 'FINDS:Shop not found.'; end if;
  if length(clean) = 0 then raise exception 'FINDS:Write a message first.'; end if;
  if length(clean) > 2000 then raise exception 'FINDS:Messages can be up to 2,000 characters.'; end if;
  if not public.order_limit('message', me::text, 40) then raise exception 'FINDS:Too many messages. Try again in a few minutes.'; end if;
  select coalesce(nullif(trim(p.full_name), ''), split_part(u.email, '@', 1)) into who
    from public.profiles p join auth.users u on u.id = p.id where p.id = me;
  who := left(case when admin and sh.owner_id is distinct from me then 'Finds · ' || coalesce(who, 'Admin') else sh.name end, 120);
  insert into public.finds_messages(shop_id, sender_id, sender_name, from_admin, body)
    values (sh.id, me, who, admin and sh.owner_id is distinct from me, clean) returning id into new_id;
  if admin and sh.owner_id is distinct from me then
    perform public.finds_notify(sh.owner_id, 'message', 'New message from Finds', left(clean, 140), '#/dashboard/messages');
  else
    perform public.finds_notify_admins('message', 'Message from ' || sh.name, left(clean, 140), '#/dashboard/messages/' || sh.id);
  end if;
  return new_id;
end $$;
revoke all on function public.send_shop_message(text, text) from public, anon, authenticated;
grant execute on function public.send_shop_message(text, text) to authenticated;

commit;
