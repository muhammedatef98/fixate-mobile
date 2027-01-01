import React, { useState } from 'react';
import { Alert, Text } from 'react-native';
import { useApp } from '../../../contexts/AppContext';
import { getColors } from '../../../constants/theme';
import {
  assignTechnician, listTechnicianOptions, markRefunded, recordPayment, setOrderStatus, updateOrder,
} from '../../../services/adminControlService';
import { listPaymentMethods } from '../../../services/paymentMethodsService';
import { isTerminalStatus, ORDER_STATUS_LABELS_AR, ORDER_STATUS_LABELS_EN, type OrderStatus } from '../../../types/order';
import { changedValues, toNumber, type AdminFormField } from '../../../utils/adminForm';
import { getFriendlyError } from '../../../utils/errorMessages';
import { ESTIMATED_REPAIR_OPTIONS } from '../../../utils/estimatedRepair';
import { ksaInputToIso, isoToKsaInput } from '../../../utils/ksaTime';
import { fmtSAR, getOrderTotals } from '../../../utils/orderMoney';
import AdminActionRow, { type AdminAction } from '../AdminActionRow';
import AdminFormDialog, { type AdminForm } from '../AdminFormDialog';
import AdminSection from '../AdminSection';

const STEPS: OrderStatus[] = [
  'accepted', 'picking_up', 'diagnosing', 'waiting_parts', 'repairing', 'testing', 'delivering', 'completed',
];
/** Statuses in which the server lets a payment be recorded. */
const UNPAYABLE: OrderStatus[] = ['pending', 'awaiting_payment', 'cancelled', 'rejected', 'expired'];

interface Props {
  order: any;
  /** The lowest open offer, suggested as the price when assigning. */
  suggestedPrice: number | null;
  onChanged: () => void;
}

export default function OrderControls({ order, suggestedPrice, onChanged }: Props) {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const t = (ar: string, en: string) => (isRTL ? ar : en);
  const labels = isRTL ? ORDER_STATUS_LABELS_AR : ORDER_STATUS_LABELS_EN;
  const [form, setForm] = useState<AdminForm | null>(null);

  const status = order.status as OrderStatus;
  const isClosed = isTerminalStatus(status);
  const totals = getOrderTotals(order);
  const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

  const open = (next: AdminForm) =>
    setForm({ ...next, onSubmit: async (v) => { await next.onSubmit(v); onChanged(); } });

  const openLoaded = async (build: () => Promise<AdminForm>) => {
    try {
      open(await build());
    } catch (e) {
      Alert.alert(t('خطأ', 'Error'), getFriendlyError(e, language));
    }
  };

  const assign = () => openLoaded(async () => {
    const options = (await listTechnicianOptions(isRTL)).filter((o) => o.value !== order.user_id);
    return {
      title: order.technician_id ? t('نقل الطلب إلى فني آخر', 'Move to another technician') : t('إسناد الطلب إلى فني', 'Assign a technician'),
      hint: isClosed
        ? t('سيُفتح الطلب من جديد بحالة «مقبول»، ويصل إشعار للعميل والفني.', 'The order reopens as "Accepted", and the customer and technician are notified.')
        : t('تُغلق بقية العروض، ويصل إشعار للعميل والفني.', 'Other offers close, and the customer and technician are notified.'),
      fields: [
        { key: 'technician', label: t('الفني', 'Technician'), kind: 'choice', isRequired: true, options, initial: str(order.technician_id) },
        {
          key: 'price', label: t('السعر المتفق عليه (ريال، بدون التوصيل)', 'Agreed price (SAR, without delivery)'),
          kind: 'number', isRequired: true, initial: str(order.accepted_offer_amount ?? suggestedPrice ?? order.estimated_price),
        },
      ],
      submitLabel: t('إسناد', 'Assign'),
      onSubmit: (v) => assignTechnician(order.id, v.technician, toNumber(v.price)),
    };
  });

  const changeStatus = () => open({
    title: t('تغيير حالة الطلب', 'Change order status'),
    hint: t(
      'يصل إشعار للعميل والفني. الإكمال يصدر الفاتورة ويحسب العمولة والنقاط، ولا يمكن التراجع عنه.',
      'The customer and technician are notified. Completing issues the invoice, commission and points, and cannot be undone.'
    ),
    fields: [{
      key: 'status', label: t('الحالة الجديدة', 'New status'), kind: 'choice', isRequired: true,
      options: STEPS.filter((s) => s !== status).map((s) => ({ value: s, label: labels[s] })),
    }],
    submitLabel: t('تغيير الحالة', 'Change status'),
    onSubmit: (v) => setOrderStatus(order.id, v.status, ORDER_STATUS_LABELS_AR[v.status as OrderStatus]),
  });

  const cancel = () => open({
    title: t('إلغاء الطلب', 'Cancel the order'),
    hint: t(
      'تُغلق العروض ومهمات التوصيل التي لم تبدأ، ويرى العميل والفني السبب.',
      'Open offers and delivery tasks that have not started are closed. The customer and technician see the reason.'
    ) + (totals.paid > 0 ? t(` مدفوع على الطلب ${fmtSAR(totals.paid, true)}، سجّل ردها بعد الإلغاء.`, ` ${fmtSAR(totals.paid, false)} was paid; record the refund afterwards.`) : ''),
    fields: [{ key: 'reason', label: t('سبب الإلغاء', 'Reason'), kind: 'multiline', isRequired: true }],
    submitLabel: t('إلغاء الطلب', 'Cancel order'),
    isDanger: true,
    onSubmit: (v) => setOrderStatus(order.id, 'cancelled', ORDER_STATUS_LABELS_AR.cancelled, v.reason),
  });

  const editMoney = () => openLoaded(async () => {
    const methods = await listPaymentMethods();
    const fields: AdminFormField[] = isClosed
      ? []
      : [
          ...(order.technician_id
            ? [{ key: 'price', label: t('السعر المتفق عليه', 'Agreed price'), kind: 'number' as const, isRequired: true, initial: str(order.accepted_offer_amount) }]
            : []),
          { key: 'delivery_fee', label: t('رسوم التوصيل', 'Delivery fee'), kind: 'number', initial: str(order.delivery_fee) },
          { key: 'discount_amount', label: t('الخصم', 'Discount'), kind: 'number', initial: str(order.discount_amount) },
          ...(totals.paid > 0
            ? []
            : [{
                key: 'payment_method', label: t('طريقة الدفع', 'Payment method'), kind: 'choice' as const, initial: str(order.payment_method),
                options: methods.filter((m) => m.enabled || m.code === order.payment_method)
                  .map((m) => ({ value: m.code, label: isRTL ? m.name_ar : m.name_en })),
              }]),
        ];
    const all: AdminFormField[] = [
      ...fields,
      { key: 'spare_parts_cost', label: t('تكلفة قطع الغيار (داخلية)', 'Parts cost (internal)'), kind: 'number', initial: str(order.spare_parts_cost) },
    ];
    return {
      title: t('تعديل المبالغ', 'Edit amounts'),
      hint: isClosed
        ? t('الطلب مغلق، فالمتاح هو تكلفة القطع للتقارير فقط.', 'The order is closed: only the parts cost, used in reports, can change.')
        : t('لو تغيّر الإجمالي يصل إشعار للعميل بالمبلغ الجديد.', 'If the total changes, the customer is notified of the new amount.'),
      fields: all,
      submitLabel: t('حفظ', 'Save'),
      onSubmit: async (v) => {
        const changes = changedValues(all, v);
        if (Object.keys(changes).length > 0) await updateOrder(order.id, changes);
      },
    };
  });

  const editDetails = () => {
    const fields: AdminFormField[] = [
      { key: 'address', label: t('العنوان', 'Address'), kind: 'multiline', initial: str(order.address) },
      { key: 'customer_phone', label: t('هاتف التواصل', 'Contact phone'), kind: 'phone', initial: str(order.customer_phone) },
      {
        key: 'scheduled_date', label: t('الموعد بتوقيت السعودية', 'Appointment (Saudi time)'), kind: 'text',
        placeholder: '2027-01-31 16:30', initial: isoToKsaInput(order.scheduled_date),
      },
      {
        key: 'estimated_repair', label: t('مدة الإصلاح المتوقعة', 'Expected repair time'), kind: 'choice', initial: str(order.estimated_repair),
        options: ESTIMATED_REPAIR_OPTIONS.map((o) => ({ value: o.key, label: isRTL ? o.ar : o.en })),
      },
    ];
    open({
      title: t('تعديل بيانات الطلب', 'Edit order details'),
      hint: t('تتحدث بيانات مهمة التوصيل المرتبطة أيضاً.', 'The linked delivery task is updated too.'),
      fields,
      submitLabel: t('حفظ', 'Save'),
      onSubmit: async (v) => {
        const changes = changedValues(fields, v);
        if (typeof changes.scheduled_date === 'string') changes.scheduled_date = ksaInputToIso(changes.scheduled_date);
        if (Object.keys(changes).length > 0) await updateOrder(order.id, changes);
      },
    });
  };

  const pay = () => open({
    title: t('تسجيل دفعة', 'Record a payment'),
    hint: t(
      `المتبقي ${fmtSAR(totals.remaining, true)}. هذا تسجيل لمبلغ استُلم بالفعل، ولا يسحب أي أموال.`,
      `${fmtSAR(totals.remaining, false)} left. This records money already received; it charges nothing.`
    ),
    fields: [
      { key: 'amount', label: t('المبلغ (ريال)', 'Amount (SAR)'), kind: 'number', isRequired: true, initial: str(totals.remaining) },
      {
        key: 'method', label: t('المبلغ مع من؟', 'Who holds the money?'), kind: 'choice', isRequired: true,
        options: [
          { value: 'cash', label: t('نقداً مع الفني', 'Cash, with the technician'), caption: t('تُخصم عمولة المنصة من رصيده', 'The platform share is taken from his balance') },
          { value: 'bank_transfer', label: t('تحويل إلى حساب فيكسات', 'Transfer to the Fixate account'), caption: t('يُضاف نصيب الفني إلى رصيده', 'His share is added to his balance') },
        ],
      },
      { key: 'note', label: t('ملاحظة (مثل رقم التحويل)', 'Note (e.g. transfer number)'), kind: 'text' },
    ],
    submitLabel: t('تسجيل الدفعة', 'Record payment'),
    onSubmit: (v) => recordPayment(order.id, toNumber(v.amount), v.method, v.note),
  });

  const refund = () => open({
    title: t('تسجيل رد المبلغ', 'Record the refund'),
    hint: t(
      `سجّل هذا بعد أن ترد ${fmtSAR(totals.paid, true)} للعميل بنفسك. اللوحة لا تحوّل أموالاً.`,
      `Record this after you returned ${fmtSAR(totals.paid, false)} to the customer yourself. No money is moved from here.`
    ),
    fields: [],
    submitLabel: t('تم رد المبلغ', 'Refund was made'),
    onSubmit: () => markRefunded(order.id),
  });

  const actions: AdminAction[] = [
    ...(status !== 'completed'
      ? [{ key: 'assign', icon: 'account-switch-outline' as const, label: order.technician_id ? t('تغيير الفني', 'Change technician') : t('إسناد لفني', 'Assign'), onPress: () => void assign() }]
      : []),
    ...(!isClosed && order.technician_id
      ? [{ key: 'status', icon: 'progress-wrench' as const, label: t('تغيير الحالة', 'Change status'), onPress: changeStatus }]
      : []),
    { key: 'money', icon: 'cash-edit', label: t('تعديل المبالغ', 'Edit amounts'), onPress: () => void editMoney() },
    ...(!UNPAYABLE.includes(status) && totals.remaining > 0
      ? [{ key: 'pay', icon: 'cash-plus' as const, label: t('تسجيل دفعة', 'Record payment'), onPress: pay }]
      : []),
    ...(!isClosed ? [{ key: 'details', icon: 'pencil-outline' as const, label: t('تعديل البيانات', 'Edit details'), onPress: editDetails }] : []),
    ...(isClosed && status !== 'completed' && totals.paid > 0
      ? [{ key: 'refund', icon: 'cash-refund' as const, label: t('تسجيل رد المبلغ', 'Record refund'), onPress: refund }]
      : []),
    ...(!isClosed ? [{ key: 'cancel', icon: 'close-circle-outline' as const, label: t('إلغاء الطلب', 'Cancel order'), onPress: cancel, isDanger: true }] : []),
  ];

  return (
    <AdminSection title={t('التحكم في الطلب', 'Manage order')} icon="tune-variant">
      <AdminActionRow actions={actions} />
      <Text style={{ color: C.textSecondary, fontSize: 12, lineHeight: 19, marginTop: 10, textAlign: isRTL ? 'right' : 'left' }}>
        {t('كل تغيير يُسجَّل باسمك في سجل التعديلات.', 'Every change is recorded under your name in the change log.')}
      </Text>
      <AdminFormDialog form={form} onClose={() => setForm(null)} />
    </AdminSection>
  );
}
