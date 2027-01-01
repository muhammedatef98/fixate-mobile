-- Local test for closing idle support chats. Run with supabase/tests/run.sh.
\set ON_ERROR_STOP on
create schema cron;
create table cron.job (jobid bigint, jobname text);
insert into cron.job values (1, 'auto-close-idle-support-threads'), (2, 'support-idle-sweep');
create function cron.unschedule(id bigint) returns boolean language sql as $$ delete from cron.job where jobid = id; select true $$;
create table public.support_threads (id int primary key, status text default 'waiting', warned_at timestamptz,
  closed_at timestamptz, closed_reason text, auto_reply_sent boolean);
create table public.support_messages (id serial, thread_id int, sender_id uuid, is_admin boolean, is_system boolean default false,
  content text, created_at timestamptz default now());
\ir ../migrations/20270101011242_support_close_only_after_reply.sql
\ir ../migrations/20270101011242_support_close_only_after_reply.sql
create trigger t after insert on public.support_messages for each row execute function public.support_reset_warned_on_user_msg();
insert into public.support_threads (id) values (1), (2), (3);
insert into public.support_messages (thread_id, is_admin, is_system, created_at) values
  (1, false, false, now() - interval '3 hours'), (1, true, true, now() - interval '3 hours'),  -- waiting, auto-reply only
  (2, false, false, now() - interval '20 minutes'), (2, true, false, now() - interval '10 minutes'),  -- answered, silent
  (3, true, false, now() - interval '2 minutes');  -- just answered
do $$ begin
  assert (select count(*) = 1 from cron.job), 'old job removed';
  perform public.support_idle_sweep(5, 1);
  assert (select array_agg(id) = array[2] from public.support_threads where warned_at is not null), 'only the answered, silent chat is warned';
  update public.support_threads set warned_at = now() - interval '2 minutes' where id = 2;
  assert public.support_idle_sweep(5, 1) = 1, 'closes after the warning';
  assert (select array_agg(id) = array[2] from public.support_threads where status = 'closed'), 'waiting customer stays open';
  -- Support writes again on the closed chat: it must not close right away.
  update public.support_threads set status = 'assigned' where id = 2;
  insert into public.support_messages (thread_id, is_admin) values (2, true);
  assert public.support_idle_sweep(5, 1) = 0, 'reply restarts the countdown';
  assert (select status = 'assigned' and warned_at is null from public.support_threads where id = 2), 'still open';
end $$;
\echo 'support_idle: ok'
