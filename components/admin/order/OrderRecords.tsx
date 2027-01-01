import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useApp } from '../../../contexts/AppContext';
import { BORDER_RADIUS, getColors } from '../../../constants/theme';
import {
  addOrderNote, createDeliveryTask, listOrderMessages, listOrderNotes, listOrderPayments, listOrderTasks,
  type OrderMessage, type OrderNote, type OrderPayment,
} from '../../../services/adminControlService';
import type { DeliveryTask } from '../../../services/courierService';
import { supabase } from '../../../services/supabaseClient';
import { isTerminalStatus } from '../../../types/order';
import { fmtAdminDateTime } from '../../../utils/dateFormat';
import { getFriendlyError } from '../../../utils/errorMessages';
import { fmtSAR } from '../../../utils/orderMoney';
import AdminActionRow, { type AdminAction } from '../AdminActionRow';
import AdminFormDialog, { type AdminForm } from '../AdminFormDialog';
import AdminSection from '../AdminSection';
import DeliveryTaskCard from '../DeliveryTaskCard';

interface Records {
  tasks: DeliveryTask[];
  payments: OrderPayment[];
  messages: OrderMessage[];
  notes: OrderNote[];
  names: Record<string, string>;
  /** Parts that could not be read, so an error never looks like "nothing here". */
  errors: Partial<Record<'tasks' | 'payments' | 'messages' | 'notes', string>>;
}

const PROVIDERS: Record<string, [string, string]> = {
  cash: ['نقداً', 'Cash'], cod: ['نقداً', 'Cash'], bank_transfer: ['تحويل بنكي', 'Bank transfer'], card: ['بطاقة', 'Card'],
};
const PAYMENT_STATUS: Record<string, [string, string]> = {
  succeeded: ['مدفوعة', 'Paid'], refunded: ['تم ردها', 'Refunded'], pending: ['معلقة', 'Pending'],
  processing: ['قيد المعالجة', 'Processing'], failed: ['فشلت', 'Failed'], cancelled: ['ملغاة', 'Cancelled'],
};
const SHOWN_MESSAGES = 30;

interface Props {
  order: any;
  onChanged: () => void;
}

/** Deliveries, payments, the chat and private notes of one order. */
export default function OrderRecords({ order, onChanged }: Props) {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const t = (ar: string, en: string) => (isRTL ? ar : en);
  const align = { textAlign: isRTL ? ('right' as const) : ('left' as const) };
  const [data, setData] = useState<Records | null>(null);
  const [form, setForm] = useState<AdminForm | null>(null);

  const load = useCallback(async () => {
    const errors: Records['errors'] = {};
    const read = <T,>(key: keyof Records['errors'], query: Promise<T[]>): Promise<T[]> =>
      query.catch((e) => {
        errors[key] = getFriendlyError(e, language);
        return [];
      });
    const [tasks, payments, messages, notes] = await Promise.all([
      read('tasks', listOrderTasks(order.id)),
      read('payments', listOrderPayments(order.id)),
      read('messages', listOrderMessages(order.id)),
      read('notes', listOrderNotes(order.id)),
    ]);
    const ids = [...new Set([...tasks.map((x) => x.courier_id), ...messages.map((x) => x.sender_id), ...notes.map((x) => x.author_id)])].filter(Boolean);
    const { data: people } = ids.length ? await supabase.from('users').select('id, name').in('id', ids) : { data: [] };
    setData({ tasks, payments, messages, notes, errors, names: Object.fromEntries((people ?? []).map((p: any) => [p.id, p.name ?? ''])) });
  }, [order.id, language]);

  // updated_at moves with every change made from the controls above.
  useEffect(() => { void load(); }, [load, order.updated_at]);

  if (!data) return null;
  const reload = () => { void load(); onChanged(); };
  const note = (text: string) => <Text style={[align, { color: C.textSecondary, fontSize: 13, lineHeight: 20 }]}>{text}</Text>;
  const empty = (key: keyof Records['errors'], text: string) => note(data.errors[key] ?? text);

  const canAddTask = !!order.technician_id && !isTerminalStatus(order.status);
  const newTask = (type: 'pickup' | 'return'): AdminAction[] => {
    if (!canAddTask || data.tasks.some((x) => x.task_type === type && x.status !== 'cancelled')) return [];
    const label = type === 'pickup' ? t('إنشاء مهمة استلام', 'Create pickup task') : t('إنشاء مهمة إعادة', 'Create return task');
    return [{
      key: type, icon: 'moped-outline', label,
      onPress: () => setForm({
        title: label,
        hint: t('تظهر المهمة للمناديب المتاحين، وبعدها يمكنك إسنادها لمندوب بعينه.', 'The task appears to available couriers; you can then assign it to one of them.'),
        fields: [], submitLabel: t('إنشاء المهمة', 'Create task'),
        onSubmit: async () => { await createDeliveryTask(order.id, type); reload(); },
      }),
    }];
  };
  const whoSent = (id: string) =>
    id === order.user_id ? t('العميل', 'Customer') : id === order.technician_id ? t('الفني', 'Technician') : data.names[id] || t('مستخدم', 'User');

  return (
    <>
      <AdminSection title={t('التوصيل', 'Delivery')} icon="moped-outline">
        <View style={{ gap: 12 }}>
          {data.tasks.length === 0 && empty('tasks', t('لا توجد مهمات توصيل على هذا الطلب.', 'This order has no delivery tasks.'))}
          {data.tasks.map((task) => (
            <DeliveryTaskCard key={task.id} task={task} courierName={data.names[task.courier_id ?? '']} onChanged={reload} />
          ))}
          {!data.errors.tasks && <AdminActionRow actions={[...newTask('pickup'), ...newTask('return')]} />}
        </View>
      </AdminSection>

      <AdminSection title={t('الدفعات المسجّلة', 'Recorded payments')} icon="cash-register">
        {data.payments.length === 0 && empty('payments', t('لم تُسجَّل أي دفعة بعد.', 'No payment has been recorded yet.'))}
        {data.payments.map((p) => (
          <View key={p.id} style={[styles.row, { flexDirection: isRTL ? 'row-reverse' : 'row', borderColor: C.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={[align, { color: C.text, fontWeight: '700', fontSize: 14 }]}>
                {fmtSAR(Number(p.amount), isRTL)} · {PROVIDERS[p.provider]?.[isRTL ? 0 : 1] ?? p.provider}
              </Text>
              {note([fmtAdminDateTime(p.created_at, isRTL), p.metadata?.note].filter(Boolean).join(' · '))}
            </View>
            <Text style={{ color: p.status === 'succeeded' ? C.primary : C.textSecondary, fontWeight: '700', fontSize: 12 }}>
              {PAYMENT_STATUS[p.status]?.[isRTL ? 0 : 1] ?? p.status}
            </Text>
          </View>
        ))}
      </AdminSection>

      <AdminSection title={t('محادثة العميل والفني', 'Customer and technician chat')} icon="chat-outline">
        {data.messages.length === 0 && empty('messages', t('لا توجد رسائل.', 'No messages.'))}
        {data.messages.length > SHOWN_MESSAGES && note(t(`آخر ${SHOWN_MESSAGES} رسالة`, `Last ${SHOWN_MESSAGES} messages`))}
        {data.messages.slice(-SHOWN_MESSAGES).map((m) => (
          <View key={m.id} style={[styles.message, { backgroundColor: m.sender_id === order.user_id ? C.cardAlt : C.primary + '12' }]}>
            <Text style={[align, { color: C.textSecondary, fontSize: 11, fontWeight: '700' }]}>
              {whoSent(m.sender_id)} · {fmtAdminDateTime(m.created_at, isRTL)}
            </Text>
            <Text style={[align, { color: C.text, fontSize: 14, lineHeight: 22 }]}>
              {m.content || (m.attachment_type === 'location' ? t('موقع على الخريطة', 'Map location') : t('صورة أو مرفق', 'Photo or attachment'))}
            </Text>
          </View>
        ))}
      </AdminSection>

      <AdminSection title={t('ملاحظات داخلية (للإدارة فقط)', 'Internal notes (admins only)')} icon="note-edit-outline">
        <View style={{ gap: 10 }}>
          {data.notes.length === 0 && empty('notes', t('لا توجد ملاحظات.', 'No notes.'))}
          {data.notes.map((n) => (
            <View key={n.id}>
              <Text style={[align, { color: C.text, fontSize: 14, lineHeight: 22 }]}>{n.body}</Text>
              {note([data.names[n.author_id ?? ''], fmtAdminDateTime(n.created_at, isRTL)].filter(Boolean).join(' · '))}
            </View>
          ))}
          {!data.errors.notes && (
            <AdminActionRow
              actions={[{
                key: 'note', icon: 'plus', label: t('إضافة ملاحظة', 'Add note'),
                onPress: () => setForm({
                  title: t('ملاحظة داخلية', 'Internal note'),
                  hint: t('لا يراها العميل ولا الفني.', 'Neither the customer nor the technician sees it.'),
                  fields: [{ key: 'body', label: t('الملاحظة', 'Note'), kind: 'multiline', isRequired: true }],
                  submitLabel: t('حفظ', 'Save'),
                  onSubmit: async (v) => { await addOrderNote(order.id, v.body); await load(); },
                }),
              }]}
            />
          )}
        </View>
      </AdminSection>
      <AdminFormDialog form={form} onClose={() => setForm(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', gap: 12, paddingVertical: 8 },
  message: { borderRadius: BORDER_RADIUS.md, padding: 10, marginTop: 8, gap: 2 },
});
