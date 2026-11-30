-- Synthetic only. Run in the separate test project, after Stage 4 migration.
-- All fixtures and changes in this script roll back, even on success.
begin;
insert into auth.users(id,email,aud,role) values
 ('44444444-0000-4000-8000-000000000001','stage4-seller-one@finds.invalid','authenticated','authenticated'),
 ('44444444-0000-4000-8000-000000000002','stage4-seller-two@finds.invalid','authenticated','authenticated'),
 ('44444444-0000-4000-8000-000000000003','stage4-admin@finds.invalid','authenticated','authenticated');
insert into public.profiles(id,role) values
 ('44444444-0000-4000-8000-000000000001','seller'),('44444444-0000-4000-8000-000000000002','seller'),('44444444-0000-4000-8000-000000000003','admin');
insert into public.shops(id,name,owner_id,commission_live_at,commission_free_days,other_cities_days) values
 ('stage4-one','Synthetic One','44444444-0000-4000-8000-000000000001',now()-interval '13 days',14,'3-5'),
 ('stage4-two','Synthetic Two','44444444-0000-4000-8000-000000000002',now()-interval '14 days',14,'3-5'),
 ('stage4-unknown','Unknown launch',null,null,14,'3-5');
insert into public.shops(id,name,other_cities_days) values ('stage4-default','Synthetic new shop','3-5');
insert into public.products(id,shop_id,name,price) values ('stage4-p1','stage4-one','Free item',100),('stage4-p2','stage4-two','Boundary item',200),('stage4-p3','stage4-two','Later item',50),('stage4-p4','stage4-unknown','Unknown order item',10),('stage4-p5','stage4-default','Unknown direct sale',10);
do $$ begin if (select commission_live_at from public.shops where id='stage4-default') is not null then raise exception 'New shop launch date was inferred'; end if; end $$;
select set_config('request.jwt.claim.sub','44444444-0000-4000-8000-000000000001',true);
set local role authenticated;
update public.products set status='sold' where id='stage4-p1';
do $$ begin
 if not exists(select 1 from public.finds_commissions where product_id='stage4-p1' and rate=0 and amount=0 and status='Unpaid') then raise exception 'Free sale incorrect'; end if;
 begin update public.shops set commission_free_days=100 where id='stage4-one'; raise exception 'seller altered terms'; exception when others then if sqlerrm='seller altered terms' then raise; end if; end;
 begin update public.finds_commissions set amount=0 where product_id='stage4-p1'; raise exception 'seller edited ledger'; exception when insufficient_privilege then null; end;
 begin delete from public.finds_commissions where product_id='stage4-p1'; raise exception 'seller deleted ledger'; exception when insufficient_privilege then null; end;
 if exists(select 1 from public.finds_commissions where shop_id='stage4-two') then raise exception 'cross-shop read'; end if;
 begin perform public.finds_payment_received(1); raise exception 'seller confirmed payment'; exception when others then if sqlerrm='seller confirmed payment' then raise; end if; end;
end $$;
update public.products set status='available' where id='stage4-p1';
update public.products set status='sold' where id='stage4-p1';
do $$ begin if (select count(*) from public.finds_commissions where product_id='stage4-p1')<>2 or (select count(*) from public.finds_commissions where product_id='stage4-p1' and status='Void')<>1 then raise exception 'resale history incorrect'; end if; end $$;
select set_config('request.jwt.claim.sub','44444444-0000-4000-8000-000000000002',true);
update public.products set status='sold' where id='stage4-p2';
do $$ declare pid bigint; begin
 if not exists(select 1 from public.finds_commissions where product_id='stage4-p2' and rate=0.1 and amount=20) then raise exception '14-day boundary incorrect'; end if;
 if (select balance from public.finds_commission_balances() where shop_id='stage4-two')<>20 then raise exception 'initial balance incorrect'; end if;
 pid=public.finds_payment_sent('stage4-two','synthetic ref');
 begin perform public.finds_payment_sent('stage4-two',null); raise exception 'duplicate payment allowed'; exception when others then if sqlerrm='duplicate payment allowed' then raise; end if; end;
end $$;
update public.products set status='sold' where id='stage4-p3';
select set_config('request.jwt.claim.sub','44444444-0000-4000-8000-000000000003',true);
do $$ declare pid bigint; begin
 select id into pid from public.finds_commission_payments where shop_id='stage4-two';
 perform public.finds_payment_received(pid);
 if (select balance from public.finds_commission_balances() where shop_id='stage4-two')<>5 then raise exception 'post-snapshot balance incorrect'; end if;
 if not exists(select 1 from public.finds_commissions where product_id='stage4-p2' and status='Paid' and paid_at is not null) or not exists(select 1 from public.finds_commissions where product_id='stage4-p3' and status='Unpaid') then raise exception 'snapshot allocation incorrect'; end if;
 begin perform public.finds_payment_received(pid); raise exception 'duplicate receipt allowed'; exception when others then if sqlerrm='duplicate receipt allowed' then raise; end if; end;
 perform public.finds_set_commission_terms('stage4-one',now()-interval '20 days',30);
 update public.products set status='sold' where id='stage4-p5';
 if not exists(select 1 from public.products where id='stage4-p5' and status='sold') or exists(select 1 from public.finds_commissions where product_id='stage4-p5') then raise exception 'Unconfigured direct sale failed or charged commission'; end if;
end $$;
reset role;
select public.place_finds_order('stage4-p4','Synthetic Buyer','01234567890','Cairo','Synthetic address 123',null);
set local role authenticated;
do $$ declare n text; begin
 select order_number into n from public.orders where product_id='stage4-p4';
 perform public.seller_order_decision(n,'confirm');
 update public.products set status='in_transit' where id='stage4-p4';
 update public.products set status='sold' where id='stage4-p4';
 if not exists(select 1 from public.products where id='stage4-p4' and status='sold') then raise exception 'Unconfigured order sale failed'; end if;
 if exists(select 1 from public.finds_commissions where product_id='stage4-p4') then raise exception 'Unconfigured order generated commission'; end if;
 if not exists(select 1 from public.orders where product_id='stage4-p4' and status='in_transit') then raise exception 'Order state not preserved'; end if;
end $$;
select set_config('request.jwt.claim.sub','44444444-0000-4000-8000-000000000001',true);
update public.products set status='available' where id='stage4-p1';
update public.products set status='sold' where id='stage4-p1';
do $$ begin if not exists(select 1 from public.finds_commissions where product_id='stage4-p1' and status='Unpaid' and rate=0) then raise exception 'custom 30-day period failed'; end if; end $$;
select set_config('request.jwt.claim.sub','44444444-0000-4000-8000-000000000002',true);
update public.products set status='available' where id='stage4-p2';
do $$ begin
 if (select balance from public.finds_commission_balances() where shop_id='stage4-two')<>-15 then raise exception 'paid reversal credit incorrect'; end if;
 if not exists(select 1 from public.finds_commissions where product_id='stage4-p2' and status='Void' and paid_at is not null and voided_at is not null) then raise exception 'reversal lost paid history'; end if;
 if (select count(*) from public.finds_commission_events where shop_id='stage4-two' and actor_id is not null)<>5 then raise exception 'event log incomplete'; end if;
end $$;
reset role;
select 'PASS: free/boundary rates, reversal/resale, RLS, protected terms, payments, credit, unconfigured direct sale and order lifecycle without commission' as result;
rollback;
