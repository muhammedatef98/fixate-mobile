-- Who changed what in the admin area.
-- Until now only team changes reached admin_audit_log; prices, commission,
-- settings, money and account status could change without a trace. Rows are
-- written by triggers, so they do not depend on which client made the change,
-- and admin_audit_log has no write policy, so they cannot be edited through the API.

create or replace function public.log_admin_change()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_uid uuid := auth.uid();
  v_old jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  v_new jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  v_row jsonb := case when tg_op = 'DELETE' then v_old else v_new end;
  v_changed jsonb := '{}'::jsonb;
  v_col text;
begin
  -- Customers, technicians and the server's own jobs are not admin actions.
  if v_uid is null
     or not (public.is_admin(v_uid) or public.has_admin_permission(v_uid, 'billing_management')) then
    return null;
  end if;

  -- tg_argv: id column, label column, then the columns worth recording.
  for v_col in select unnest(tg_argv[2:]) loop
    if (v_old -> v_col) is distinct from (v_new -> v_col) then
      v_changed := v_changed || jsonb_build_object(v_col, jsonb_build_array(v_old -> v_col, v_new -> v_col));
    end if;
  end loop;
  if v_changed = '{}'::jsonb then return null; end if;

  insert into public.admin_audit_log (actor_id, action, target_type, target_id, details)
  values (v_uid, 'data.' || lower(tg_op), tg_table_name, v_row ->> tg_argv[0],
          jsonb_strip_nulls(jsonb_build_object('label', v_row ->> tg_argv[1])) || jsonb_build_object('changed', v_changed));
  return null;
end $function$;

revoke all on function public.log_admin_change() from public, anon, authenticated;

do $$
declare
  t record;
begin
  for t in select * from (values
    ('platform_settings',         array['key', 'key', 'value']),
    ('commission_settings',       array['id', '', 'technician_pct']),
    ('pricing_rules',             array['id', 'model', 'price', 'active', 'repair_type']),
    ('pricing_addons',            array['id', 'name_ar', 'price', 'active']),
    ('discount_codes',            array['id', 'code', 'discount_type', 'discount_value', 'max_discount', 'usage_limit', 'per_user_limit', 'expires_at', 'is_active']),
    ('payment_methods',           array['id', 'name_ar', 'enabled', 'is_coming_soon', 'show_in_request_step', 'show_in_payment_page']),
    ('offers',                    array['id', 'title', 'discount_pct', 'valid_until', 'is_active']),
    ('invoices',                  array['id', 'invoice_number', 'status']),
    ('technician_withdrawals',    array['id', '', 'status', 'amount']),
    ('technician_wallet_entries', array['id', '', 'amount', 'kind']),
    -- No names or phone numbers here: the id is enough to find the account.
    ('users',                     array['id', '', 'account_status', 'is_admin', 'is_verified']),
    ('technicians',               array['id', '', 'verification_status', 'technician_status']),
    ('couriers',                  array['id', '', 'verification_status', 'courier_status']),
    ('user_verifications',        array['id', '', 'status'])
  ) as v(tbl, args) loop
    execute format('drop trigger if exists log_admin_change_trg on public.%I', t.tbl);
    execute format(
      'create trigger log_admin_change_trg after insert or update or delete on public.%I
         for each row execute function public.log_admin_change(%s)',
      t.tbl, (select string_agg(quote_literal(a), ', ') from unnest(t.args) a));
  end loop;
end $$;

-- An admin could sign a moderation entry with another admin's id.
drop policy if exists "Admins write moderation logs" on public.moderation_logs;
create policy "Admins write moderation logs" on public.moderation_logs
  for insert to authenticated
  with check (public.is_admin((select auth.uid())) and actor_id = (select auth.uid()));
