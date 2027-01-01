-- Undoes 20270101080000_admin_change_log.sql. Entries already logged stay.
do $$
declare t text;
begin
  for t in select c.relname from pg_trigger g join pg_class c on c.oid = g.tgrelid
           where g.tgname = 'log_admin_change_trg' and c.relnamespace = 'public'::regnamespace loop
    execute format('drop trigger log_admin_change_trg on public.%I', t);
  end loop;
end $$;
drop function if exists public.log_admin_change();
drop policy if exists "Admins write moderation logs" on public.moderation_logs;
create policy "Admins write moderation logs" on public.moderation_logs
  for insert to authenticated with check (public.is_admin((select auth.uid())));
