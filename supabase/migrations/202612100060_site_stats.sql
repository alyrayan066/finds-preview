-- Privacy-conscious visit counts.
--
-- The browser reports each page it shows; the database keeps only daily totals per
-- page, piece and shop, plus the domain the visit came from. No cookies, no IP
-- address, no account id is stored. A one-way hash of the IP lives for up to a day in
-- the existing abuse-limit table, as it does for orders.
-- Admins' own browsing, and sellers' browsing of their own shop, aren't counted.
--
-- Sellers read only their own shop's numbers (shop_stats); admins read everything
-- (site_stats). Orders come from the orders table, so conversion is real.
-- Rollback: supabase/rollback/202612100060_site_stats_down.sql
begin;

create table public.site_stats_daily (
  day date not null,
  kind text not null check (kind in ('visit', 'page', 'product', 'shop')),
  key text not null check (length(key) between 1 and 80),
  source text not null default '' check (source ~ '^[a-z0-9.-]{0,80}$'),
  views integer not null default 0 check (views >= 0),
  primary key (day, kind, key, source)
);
create index site_stats_daily_kind_key on public.site_stats_daily (kind, key, day);
alter table public.site_stats_daily enable row level security;
revoke all on public.site_stats_daily from public, anon, authenticated;

create function public.record_view(p_kind text, p_key text, p_source text default '') returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  k text = left(trim(coalesce(p_key, '')), 80);
  src text = lower(left(trim(coalesce(p_source, '')), 80));
  shop text; ip text; allowed boolean;
begin
  if p_kind not in ('visit', 'page', 'product', 'shop') or k = '' then return false; end if;
  if src !~ '^[a-z0-9.-]{0,80}$' then src = 'other'; end if;
  src = regexp_replace(src, '^(www|m|l|lm)\.', '');
  if p_kind in ('visit', 'page') and k not in ('home','items','search','style','item','browse','product','shop','shops','policy','legal','order','track','order-confirmation','account','saved','notifications','for-sellers','not-found') then
    return false;
  end if;
  if p_kind = 'product' then
    select p.shop_id into shop from public.buyer_products p where p.id = k;
    if shop is null then return false; end if;
  elsif p_kind = 'shop' then
    select s.id into shop from public.buyer_shops s where s.id = k;
    if shop is null then return false; end if;
  end if;
  if public.is_finds_admin() or (shop is not null and public.owns_finds_shop(shop)) then return false; end if;
  ip = split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1);
  allowed = public.order_limit('views', case when ip = '' then 'no-ip' else encode(extensions.digest('views:' || trim(ip), 'sha256'), 'hex') end, case when ip = '' then 600 else 120 end);
  if not allowed then return false; end if;
  insert into public.site_stats_daily as t (day, kind, key, source, views)
  values ((now() at time zone 'Africa/Cairo')::date, p_kind, k, src, 1)
  on conflict (day, kind, key, source) do update set views = t.views + 1;
  return true;
end $$;
revoke all on function public.record_view(text, text, text) from public;
grant execute on function public.record_view(text, text, text) to anon, authenticated;

create function public.shop_stats(p_shop text, p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  n int = least(greatest(coalesce(p_days, 30), 1), 365);
  since date = (now() at time zone 'Africa/Cairo')::date - (n - 1);
  pids text[];
begin
  if not (public.owns_finds_shop(p_shop) or public.is_finds_admin()) then raise exception 'Shop not found'; end if;
  select coalesce(array_agg(id), '{}') into pids from public.products where shop_id = p_shop;
  return jsonb_build_object(
    'days', n,
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day,
        'shop_views', coalesce((select sum(views) from public.site_stats_daily where day = d.day and kind = 'shop' and key = p_shop), 0),
        'piece_views', coalesce((select sum(views) from public.site_stats_daily where day = d.day and kind = 'product' and key = any(pids)), 0),
        'orders', (select count(*) from public.orders o where o.shop_id = p_shop and (o.created_at at time zone 'Africa/Cairo')::date = d.day)) order by d.day), '[]')
      from (select generate_series(since, since + (n - 1), interval '1 day')::date as day) d),
    'pieces', (select coalesce(jsonb_agg(x order by x.views desc, x.orders desc), '[]') from (
        select p.id, p.name, coalesce(v.views, 0)::int as views, coalesce(o.orders, 0)::int as orders
        from public.products p
        left join (select key, sum(views) as views from public.site_stats_daily where kind = 'product' and day >= since group by key) v on v.key = p.id
        left join (select product_id, count(*) as orders from public.orders where created_at >= since::timestamp at time zone 'Africa/Cairo' group by product_id) o on o.product_id = p.id
        where p.shop_id = p_shop and (coalesce(v.views, 0) > 0 or coalesce(o.orders, 0) > 0)
        order by views desc, orders desc limit 10) x),
    'sources', (select coalesce(jsonb_agg(jsonb_build_object('source', s.source, 'views', s.views) order by s.views desc), '[]') from (
        select source, sum(views)::int as views from public.site_stats_daily
        where day >= since and ((kind = 'shop' and key = p_shop) or (kind = 'product' and key = any(pids)))
        group by source order by views desc limit 8) s)
  );
end $$;
revoke all on function public.shop_stats(text, integer) from public, anon;
grant execute on function public.shop_stats(text, integer) to authenticated;

create function public.site_stats(p_days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  n int = least(greatest(coalesce(p_days, 30), 1), 365);
  since date = (now() at time zone 'Africa/Cairo')::date - (n - 1);
begin
  if not public.is_finds_admin() then raise exception 'Admin access required'; end if;
  return jsonb_build_object(
    'days', n,
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day,
        'visits', coalesce((select sum(views) from public.site_stats_daily where day = d.day and kind = 'visit'), 0),
        'page_views', coalesce((select sum(views) from public.site_stats_daily where day = d.day and kind = 'page'), 0),
        'piece_views', coalesce((select sum(views) from public.site_stats_daily where day = d.day and kind = 'product'), 0),
        'orders', (select count(*) from public.orders o where (o.created_at at time zone 'Africa/Cairo')::date = d.day)) order by d.day), '[]')
      from (select generate_series(since, since + (n - 1), interval '1 day')::date as day) d),
    'pieces', (select coalesce(jsonb_agg(x order by x.views desc), '[]') from (
        select v.key as id, p.name, s.name as shop, v.views::int,
          (select count(*) from public.orders o where o.product_id = v.key and o.created_at >= since::timestamp at time zone 'Africa/Cairo')::int as orders
        from (select key, sum(views) as views from public.site_stats_daily where kind = 'product' and day >= since group by key) v
        join public.products p on p.id = v.key left join public.shops s on s.id = p.shop_id
        order by v.views desc limit 10) x),
    'shops', (select coalesce(jsonb_agg(x order by x.views desc), '[]') from (
        select v.key as id, s.name, v.views::int,
          (select count(*) from public.orders o where o.shop_id = v.key and o.created_at >= since::timestamp at time zone 'Africa/Cairo')::int as orders
        from (select key, sum(views) as views from public.site_stats_daily where kind = 'shop' and day >= since group by key) v
        join public.shops s on s.id = v.key
        order by v.views desc limit 10) x),
    'sources', (select coalesce(jsonb_agg(jsonb_build_object('source', s.source, 'visits', s.visits) order by s.visits desc), '[]') from (
        select source, sum(views)::int as visits from public.site_stats_daily where kind = 'visit' and day >= since
        group by source order by visits desc limit 10) s),
    'pages', (select coalesce(jsonb_agg(jsonb_build_object('page', s.key, 'views', s.views) order by s.views desc), '[]') from (
        select key, sum(views)::int as views from public.site_stats_daily where kind = 'page' and day >= since
        group by key order by views desc limit 12) s)
  );
end $$;
revoke all on function public.site_stats(integer) from public, anon;
grant execute on function public.site_stats(integer) to authenticated;

commit;
