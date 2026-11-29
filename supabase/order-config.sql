-- Single configuration for the automatic cancellation age (in hours).
-- Apply this in the Supabase SQL Editor after Stage 2 migrations.
insert into public.finds_order_settings(singleton, expiry_hours)
values (true, 48)
on conflict (singleton) do update set expiry_hours = excluded.expiry_hours;
