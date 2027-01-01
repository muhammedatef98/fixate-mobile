-- Undoes 20270101100000_admin_full_control.sql. What admins already changed stays.
do $$
declare f regprocedure; t text;
begin
  for f in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (
      'admin_set_order_status', 'admin_assign_technician', 'admin_update_order', 'admin_mark_order_refunded',
      'admin_create_delivery_task', 'admin_manage_delivery_task', 'admin_decide_withdrawal',
      'admin_adjust_technician_wallet', 'admin_adjust_points', 'admin_notify_user',
      '_open_delivery_task', '_cancel_open_delivery_tasks', '_order_is_closed', '_require_admin') loop
    execute format('drop function %s', f);
  end loop;
  foreach t in array array['messages', 'payments', 'loyalty_transactions'] loop
    execute format('drop policy if exists "Admins read all" on public.%I', t);
  end loop;
  foreach t in array array['orders', 'delivery_tasks', 'loyalty_transactions', 'request_faqs', 'request_device_types'] loop
    execute format('drop trigger if exists log_admin_change_trg on public.%I', t);
  end loop;
  execute replace(pg_get_functiondef('public.process_due_scheduled_notifications()'::regprocedure),
    'u.id in (select a.id from public.audience_user_ids(r.audience) a)',
    'r.audience = ''all'' or (r.audience = ''customers'' and (u.role = ''customer'' or u.role is null)) or (r.audience = ''technicians'' and u.role = ''technician'')');
end $$;
-- notify-segment calls this, so put supabase/rollback/notify-segment.v4.ts.txt back first.
drop function if exists public.audience_user_ids(text);

drop policy if exists "Admins approve withdrawals" on public.technician_withdrawals;
create policy "Admins approve withdrawals" on public.technician_withdrawals for update
  using (public.is_admin((select auth.uid()))) with check (public.is_admin((select auth.uid())));

-- Not validated: rows already sent to couriers may exist.
alter table public.broadcasts drop constraint if exists broadcasts_audience_check;
alter table public.broadcasts add constraint broadcasts_audience_check
  check (audience in ('all', 'customers', 'technicians')) not valid;
alter table public.scheduled_notifications drop constraint if exists scheduled_notifications_audience_check;
alter table public.scheduled_notifications add constraint scheduled_notifications_audience_check
  check (audience in ('all', 'customers', 'technicians')) not valid;

-- Holds the admins' private notes: empty or export it before dropping.
-- drop table public.order_admin_notes;

create or replace function public.notify_order_changes()
returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_device text;
  v_ar text;
  v_en text;
begin
  v_device := trim(coalesce(NEW.device_brand, '') || ' ' || coalesce(NEW.device_model, ''));

  if (OLD.technician_id is null and NEW.technician_id is not null) then
    perform public.create_notification(
      NEW.user_id,
      'تم تعيين فني لطلبك',
      'A technician was assigned',
      'تم تعيين فني للعمل على طلبك (' || v_device || ').',
      'A technician has been assigned to your order (' || v_device || ').',
      'order', NEW.id);
    perform public.create_notification(
      NEW.technician_id,
      'طلب جديد مُسند إليك',
      'New job assigned to you',
      'تم إسناد طلب جديد إليك (' || v_device || ').',
      'A new job has been assigned to you (' || v_device || ').',
      'order', NEW.id);
  elsif (NEW.status is distinct from OLD.status) then
    case NEW.status
      when 'pending'          then v_ar := 'قيد الانتظار';            v_en := 'Pending';
      when 'confirmed'        then v_ar := 'مؤكد';                    v_en := 'Confirmed';
      when 'accepted'         then v_ar := 'مقبول';                   v_en := 'Accepted';
      when 'picking_up'       then v_ar := 'جاري الاستلام';           v_en := 'Picking up';
      when 'diagnosing'       then v_ar := 'جاري الفحص';              v_en := 'Diagnosing';
      when 'quoted'           then v_ar := 'تم إرسال عرض السعر';      v_en := 'Quote sent';
      when 'waiting_parts'    then v_ar := 'بانتظار قطع الغيار';      v_en := 'Waiting for parts';
      when 'repairing'        then v_ar := 'جاري الإصلاح';            v_en := 'Repairing';
      when 'testing'          then v_ar := 'جاري الاختبار';           v_en := 'Testing';
      when 'delivering'       then v_ar := 'جاري التوصيل';            v_en := 'Out for delivery';
      when 'completed'        then v_ar := 'مكتمل';                   v_en := 'Completed';
      when 'cancelled'        then v_ar := 'ملغي';                    v_en := 'Cancelled';
      else v_ar := NEW.status; v_en := NEW.status;
    end case;
    perform public.create_notification(
      NEW.user_id,
      'تحديث على طلبك',
      'Order status updated',
      'حالة طلبك الآن: ' || v_ar,
      'Your order is now: ' || v_en,
      'order', NEW.id);
  end if;

  return NEW;
end;
$function$;
