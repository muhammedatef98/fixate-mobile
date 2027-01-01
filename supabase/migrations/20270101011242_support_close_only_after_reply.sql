-- Support chats close for inactivity only when support has answered and the
-- customer went quiet. A customer who is still waiting is never closed out.

create or replace function public.support_idle_sweep(
  warn_minutes integer default 5, grace_minutes integer default 1
) returns integer
language plpgsql security definer set search_path to 'public' as $function$
declare
  v_closed integer;
begin
  -- Phase 1: warn once when the last real message is from support.
  with last_real as (
    select distinct on (m.thread_id) m.thread_id, m.is_admin, m.created_at
      from public.support_messages m
      where coalesce(m.is_system, false) = false
      order by m.thread_id, m.created_at desc
  ),
  to_warn as (
    select t.id
      from public.support_threads t
      join last_real lr on lr.thread_id = t.id
      where t.status <> 'closed'
        and t.warned_at is null
        and lr.is_admin
        and lr.created_at < now() - make_interval(mins => warn_minutes)
  ),
  warned as (
    insert into public.support_messages (thread_id, sender_id, is_admin, is_system, content)
    select id, null, true, true,
      E'⏳ سيتم إغلاق هذه المحادثة تلقائياً بسبب عدم النشاط. أرسل رسالة للمتابعة.\n\n———\n\nThis chat will close automatically due to inactivity. Send a message to keep it open.'
    from to_warn
    returning thread_id
  )
  update public.support_threads t
     set warned_at = now()
    from to_warn w
   where t.id = w.id;

  -- Phase 2: close if nobody has written since the warning.
  update public.support_threads t
     set status = 'closed', closed_at = now(), closed_reason = 'auto_idle',
         auto_reply_sent = false
   where t.status <> 'closed'
     and t.warned_at is not null
     and t.warned_at < now() - make_interval(mins => grace_minutes);
  get diagnostics v_closed = row_count;
  return v_closed;
end $function$;

-- A support reply restarts the countdown too. Before, an old warning stayed on
-- the chat, so replying to a closed chat closed it again within a minute.
create or replace function public.support_reset_warned_on_user_msg() returns trigger
language plpgsql security definer set search_path to 'public' as $function$
begin
  if coalesce(new.is_system, false) = false then
    update public.support_threads
       set warned_at = null
     where id = new.thread_id and warned_at is not null;
  end if;
  return new;
end $function$;

-- The older job closed waiting customers after 5 minutes without any warning.
select cron.unschedule(jobid) from cron.job where jobname = 'auto-close-idle-support-threads';
drop function if exists public.support_close_idle_threads(integer);
