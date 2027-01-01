import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useApp } from '../../contexts/AppContext';
import { BORDER_RADIUS, getColors } from '../../constants/theme';
import { listCourierOptions, manageDeliveryTask, type TaskAction } from '../../services/adminControlService';
import type { DeliveryTask } from '../../services/courierService';
import { DELIVERY_STATUS_LABELS } from '../../utils/deliveryTasks';
import { getFriendlyError } from '../../utils/errorMessages';
import AdminActionRow, { type AdminAction } from './AdminActionRow';
import AdminFormDialog, { type AdminForm } from './AdminFormDialog';

interface Props {
  task: DeliveryTask;
  courierName?: string | null;
  onChanged: () => void;
  /** Shown as a link under the addresses, outside the order page. */
  onOpenOrder?: () => void;
}

/** One delivery leg with everything an admin can do to it. */
export default function DeliveryTaskCard({ task, courierName, onChanged, onOpenOrder }: Props) {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const t = (ar: string, en: string) => (isRTL ? ar : en);
  const align = { textAlign: isRTL ? ('right' as const) : ('left' as const) };
  const [form, setForm] = useState<AdminForm | null>(null);
  const isOver = task.status === 'completed' || task.status === 'cancelled';

  const run = async (action: TaskAction, courierId?: string) => {
    await manageDeliveryTask(task.id, action, courierId);
    onChanged();
  };

  const assign = async () => {
    try {
      const options = await listCourierOptions(isRTL);
      setForm({
        title: task.courier_id ? t('نقل المهمة إلى مندوب آخر', 'Move to another courier') : t('إسناد المهمة لمندوب', 'Assign a courier'),
        hint: t('يصل إشعار للمندوب الجديد، وللسابق إن وُجد.', 'The new courier is notified, and the previous one if there was one.'),
        fields: [{
          key: 'courier', label: t('المندوب', 'Courier'), kind: 'choice', isRequired: true,
          options: options.filter((o) => o.value !== task.courier_id),
        }],
        submitLabel: t('إسناد', 'Assign'),
        onSubmit: (v) => run('assign', v.courier),
      });
    } catch (e) {
      Alert.alert(t('خطأ', 'Error'), getFriendlyError(e, language));
    }
  };

  const confirm = (action: TaskAction, title: string, hint: string, submitLabel: string) =>
    setForm({ title, hint, fields: [], submitLabel, isDanger: action === 'cancel', onSubmit: () => run(action) });

  const actions: AdminAction[] = isOver ? [] : [
    ...(task.status !== 'delivered'
      ? [{ key: 'assign', icon: 'account-switch-outline' as const, label: task.courier_id ? t('تغيير المندوب', 'Change courier') : t('إسناد لمندوب', 'Assign'), onPress: () => void assign() }]
      : []),
    ...(task.status === 'accepted'
      ? [{
          key: 'release', icon: 'undo-variant' as const, label: t('سحبها من المندوب', 'Take it back'),
          onPress: () => confirm('release', t('سحب المهمة من المندوب', 'Take the task back'), t('ترجع المهمة متاحة لكل المناديب.', 'The task becomes available to all couriers again.'), t('سحب المهمة', 'Take it back')),
        }]
      : []),
    ...(task.courier_id
      ? [{
          key: 'complete', icon: 'check-circle-outline' as const, label: t('إنهاؤها يدوياً', 'Mark completed'),
          onPress: () => confirm('complete', t('إنهاء المهمة يدوياً', 'Mark the task completed'), t('استخدمها لو تم التسليم فعلاً ولم يسجّله المندوب. لا تُسجَّل أي دفعة، فسجّلها من الطلب لو استُلم مبلغ.', 'Use this if the delivery happened but was not recorded. No payment is recorded; add it on the order if money was collected.'), t('تم التسليم', 'It was delivered')),
        }]
      : []),
    {
      key: 'cancel', icon: 'close-circle-outline', label: t('إلغاء المهمة', 'Cancel task'), isDanger: true,
      onPress: () => confirm('cancel', t('إلغاء مهمة التوصيل', 'Cancel the delivery task'), t('يصل إشعار للمندوب إن وُجد. يمكنك إنشاء المهمة من جديد من صفحة الطلب.', 'The courier is notified if there is one. You can create the task again from the order page.'), t('إلغاء المهمة', 'Cancel task')),
    },
  ];

  return (
    <View style={[styles.card, { backgroundColor: C.card, borderColor: C.border }]}>
      <View style={[styles.head, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
        <Text style={{ color: C.text, fontWeight: '700', fontSize: 14 }}>
          {task.task_type === 'pickup' ? t('استلام من العميل', 'Pickup leg') : t('إعادة للعميل', 'Return leg')}
        </Text>
        <Text style={{ color: isOver ? C.textSecondary : C.primary, fontWeight: '700', fontSize: 12 }}>
          {DELIVERY_STATUS_LABELS[task.status]?.[isRTL ? 'ar' : 'en'] ?? task.status}
        </Text>
      </View>
      <Text style={[align, { color: C.textSecondary, fontSize: 12, lineHeight: 19 }]} numberOfLines={3}>
        {t('من', 'From')}: {task.pickup_address || '—'}
        {'\n'}
        {t('إلى', 'To')}: {task.dropoff_address || '—'}
      </Text>
      <Text style={[align, { color: C.text, fontSize: 13 }]}>
        {t('المندوب', 'Courier')}: {task.courier_id ? courierName || '—' : t('لم يُسند بعد', 'Not assigned yet')}
      </Text>
      {onOpenOrder && (
        <TouchableOpacity onPress={onOpenOrder} accessibilityRole="link" style={{ alignSelf: isRTL ? 'flex-end' : 'flex-start', paddingVertical: 4 }}>
          <Text style={{ color: C.primary, fontWeight: '700', fontSize: 13 }}>{t('فتح الطلب المرتبط', 'Open linked order')}</Text>
        </TouchableOpacity>
      )}
      <AdminActionRow actions={actions} />
      <AdminFormDialog form={form} onClose={() => setForm(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: BORDER_RADIUS.md, padding: 14, gap: 8 },
  head: { alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
