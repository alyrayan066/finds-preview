-- Saved pieces and following shops.
--
-- * saved_pieces: a buyer's saved pieces. Own rows only; a piece can be saved only while buyers can see it.
-- * shop_follows: shops a person follows, with a per-shop switch for new-piece notifications.
-- * profiles.notify_new_pieces: one switch for all new-piece notifications.
-- * finds_notify_followers(): run by the scheduler. At most one "new pieces" notification per
--   followed shop per 20 hours, counting every piece published since the last one. In-site only, no email.
-- * Sellers see how many people follow their shop and save each piece, as counts only (never who).
-- Rollback: supabase/rollback/202612080040_saved_and_follows_down.sql

begin;

create table public.saved_pieces (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, product_id)
);
create index saved_pieces_product on public.saved_pieces(product_id);
alter table public.saved_pieces enable row level security;
create policy saved_pieces_read on public.saved_pieces for select to authenticated using (user_id = (select auth.uid()));
create policy saved_pieces_add on public.saved_pieces for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (select 1 from public.buyer_products b where b.id = product_id));
create policy saved_pieces_remove on public.saved_pieces for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.saved_pieces from anon, authenticated;
grant select, insert, delete on public.saved_pieces to authenticated;

create table public.shop_follows (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  shop_id text not null references public.shops(id) on delete cascade,
  notify boolean not null default true,
  created_at timestamptz not null default now(),
  last_notified_at timestamptz,
  primary key (user_id, shop_id)
);
create index shop_follows_shop on public.shop_follows(shop_id);
alter table public.shop_follows enable row level security;
create policy shop_follows_read on public.shop_follows for select to authenticated using (user_id = (select auth.uid()));
create policy shop_follows_add on public.shop_follows for insert to authenticated with check (
  user_id = (select auth.uid()) and exists (select 1 from public.buyer_shops b where b.id = shop_id));
create policy shop_follows_change on public.shop_follows for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy shop_follows_remove on public.shop_follows for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.shop_follows from anon, authenticated;
grant select, insert, delete on public.shop_follows to authenticated;
grant update (notify) on public.shop_follows to authenticated;

-- Keeps lists to a sensible size and stops a client from setting its own timestamps.
create function public.finds_saved_follow_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.created_at = now();
  if tg_table_name = 'saved_pieces' then
    if (select count(*) from public.saved_pieces where user_id = new.user_id) >= 500 then
      raise exception 'FINDS:You can save up to 500 pieces. Remove some to save more.';
    end if;
  else
    new.last_notified_at = null;
    if (select count(*) from public.shop_follows where user_id = new.user_id) >= 200 then
      raise exception 'FINDS:You can follow up to 200 shops.';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.finds_saved_follow_guard() from public, anon, authenticated;
create trigger saved_pieces_guard before insert on public.saved_pieces for each row execute function public.finds_saved_follow_guard();
create trigger shop_follows_guard before insert on public.shop_follows for each row execute function public.finds_saved_follow_guard();

alter table public.profiles add column notify_new_pieces boolean not null default true;

create function public.set_notify_new_pieces(p_on boolean) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set notify_new_pieces = coalesce(p_on, true) where id = auth.uid();
$$;
revoke all on function public.set_notify_new_pieces(boolean) from public, anon, authenticated;
grant execute on function public.set_notify_new_pieces(boolean) to authenticated;

-- Saved pieces with what a buyer needs to know now, including pieces that are no longer shown.
create function public.my_saved_pieces() returns table (
  product_id text, name text, price numeric, photo text, shop_id text, shop_name text, state text, saved_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.price, coalesce(p.photos[1], p.image), s.id, s.name,
    case when p.listing_status <> 'published' or s.status <> 'live' then 'unavailable'
         when p.status = 'available' then 'available'
         when p.status in ('ordered', 'in_transit') then 'reserved'
         else 'sold' end,
    sp.created_at
  from public.saved_pieces sp
  join public.products p on p.id = sp.product_id
  join public.shops s on s.id = p.shop_id
  where sp.user_id = auth.uid()
  order by sp.created_at desc
$$;
revoke all on function public.my_saved_pieces() from public, anon, authenticated;
grant execute on function public.my_saved_pieces() to authenticated;

-- Followed shops, with how many pieces each has for sale.
create function public.my_followed_shops() returns table (
  shop_id text, name text, logo text, available integer, notify boolean, followed_at timestamptz, live boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.name, s.logo,
    (select count(*)::int from public.products p where p.shop_id = s.id and p.listing_status = 'published' and p.status = 'available'),
    f.notify, f.created_at, s.status = 'live'
  from public.shop_follows f join public.shops s on s.id = f.shop_id
  where f.user_id = auth.uid()
  order by f.created_at desc
$$;
revoke all on function public.my_followed_shops() from public, anon, authenticated;
grant execute on function public.my_followed_shops() to authenticated;

-- Counts only, for the shop's own seller (and admins): never who saved or follows.
create function public.shop_audience(p_shop text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.owns_finds_shop(p_shop) or public.is_finds_admin()) then
    raise exception 'FINDS:Only this shop''s seller can see its followers.';
  end if;
  return jsonb_build_object(
    'followers', (select count(*) from public.shop_follows where shop_id = p_shop),
    'saves', coalesce((select jsonb_object_agg(product_id, n) from (
        select sp.product_id, count(*) n from public.saved_pieces sp join public.products p on p.id = sp.product_id
        where p.shop_id = p_shop group by sp.product_id) x), '{}'::jsonb));
end $$;
revoke all on function public.shop_audience(text) from public, anon, authenticated;
grant execute on function public.shop_audience(text) to authenticated;

-- One "new pieces" notification per followed shop per 20 hours, counting everything published since the last.
create function public.finds_notify_followers() returns integer
language plpgsql security definer set search_path = '' as $$
declare f record; n integer; sent integer := 0;
begin
  for f in
    select fo.user_id, fo.shop_id, s.name, greatest(fo.created_at, coalesce(fo.last_notified_at, fo.created_at)) as since
    from public.shop_follows fo
    join public.shops s on s.id = fo.shop_id and s.status = 'live'
    join public.profiles pr on pr.id = fo.user_id and pr.notify_new_pieces
    where fo.notify and (fo.last_notified_at is null or fo.last_notified_at < now() - interval '20 hours')
      and s.owner_id is distinct from fo.user_id
    for update of fo skip locked
  loop
    select count(*) into n from public.products p
    where p.shop_id = f.shop_id and p.listing_status = 'published' and p.status = 'available' and p.published_at > f.since;
    continue when n = 0;
    perform public.finds_notify(f.user_id, 'new_pieces',
      format('%s added %s new piece%s', f.name, n, case when n = 1 then '' else 's' end),
      'A shop you follow has something new. Each piece is one of a kind.', '#/shop/' || f.shop_id);
    update public.shop_follows set last_notified_at = now() where user_id = f.user_id and shop_id = f.shop_id;
    sent := sent + 1;
  end loop;
  return sent;
end $$;
revoke all on function public.finds_notify_followers() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('finds-notify-followers', '*/10 * * * *', 'select public.finds_notify_followers()');
  end if;
end $$;

commit;
