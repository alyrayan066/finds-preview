-- Order email retries: temporary failures wait 4 minutes between attempts and are retried up to 30 times;
-- permanent failures stop at once; nothing is sent twice. Runs in a transaction and rolls back.
-- psql "$DB_URL" -v ON_ERROR_STOP=1 -f tests/sql/email_retry.sql
begin;
set local role service_role;
do $$
declare o bigint; e1 bigint; e2 bigint; claimed jsonb; n int;
begin
  select id into o from public.orders order by id limit 1;
  if o is null then raise exception 'email_retry.sql needs at least one order (load the local test data)'; end if;
  update public.finds_emails set status = 'sent' where status in ('pending','sending');
  insert into public.finds_emails(order_id, recipient, kind, to_email) values (o, 'buyer', 'placed', 'retry.one@finds.test') returning id into e1;
  insert into public.finds_emails(order_id, recipient, kind, to_email) values (o, 'buyer', 'placed', 'retry.two@finds.test') returning id into e2;

  claimed = public.finds_claim_emails(50);
  if jsonb_array_length(claimed) <> 2 then raise exception 'first claim should take both new emails, got %', jsonb_array_length(claimed); end if;
  perform public.finds_email_result(e1, false, 'Email server could not be reached.', false);
  perform public.finds_email_result(e2, false, 'Email server answered 550: no such user', true);
  if (select status from public.finds_emails where id = e1) <> 'pending' then raise exception 'a temporary failure should stay pending'; end if;
  if (select status from public.finds_emails where id = e2) <> 'failed' then raise exception 'a permanent failure should fail at once'; end if;

  claimed = public.finds_claim_emails(50);
  if jsonb_array_length(claimed) <> 0 then raise exception 'a failed email must not be retried within 4 minutes'; end if;

  for n in 2..29 loop
    update public.finds_emails set claimed_at = now() - interval '5 minutes' where id = e1;
    claimed = public.finds_claim_emails(50);
    if jsonb_array_length(claimed) <> 1 then raise exception 'attempt % should be claimed', n; end if;
    perform public.finds_email_result(e1, false, 'Email server could not be reached.', false);
  end loop;
  if (select status || '/' || attempts from public.finds_emails where id = e1) <> 'pending/29' then raise exception 'after 29 temporary failures the email should still be pending, got %', (select status || '/' || attempts from public.finds_emails where id = e1); end if;

  update public.finds_emails set claimed_at = now() - interval '5 minutes' where id = e1;
  claimed = public.finds_claim_emails(50);
  perform public.finds_email_result(e1, true);
  if (select status from public.finds_emails where id = e1) <> 'sent' then raise exception 'attempt 30 succeeding should mark it sent'; end if;
  perform public.finds_email_result(e1, false, 'late duplicate report', false);
  if (select status from public.finds_emails where id = e1) <> 'sent' then raise exception 'a sent email must stay sent'; end if;
  update public.finds_emails set claimed_at = now() - interval '1 hour' where id = e1;
  if jsonb_array_length(public.finds_claim_emails(50)) <> 0 then raise exception 'a sent email must never be claimed again'; end if;

  insert into public.finds_emails(order_id, recipient, kind, to_email, created_at) values (o, 'buyer', 'placed', 'retry.old@finds.test', now() - interval '25 hours') returning id into e2;
  perform public.finds_claim_emails(50);
  if (select status from public.finds_emails where id = e2) <> 'skipped' then raise exception 'an email older than 24 hours should be dropped'; end if;
  raise notice 'email_retry_test.sql: all checks passed';
end $$;
rollback;
