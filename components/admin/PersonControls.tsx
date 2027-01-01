import React, { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '../../contexts/AppContext';
import { adjustPoints, adjustWallet, getPoints, messageUser, updateProfile } from '../../services/adminControlService';
import { getWalletBalance } from '../../services/walletService';
import { changedValues, toNumber, type AdminFormField } from '../../utils/adminForm';
import { getFriendlyError } from '../../utils/errorMessages';
import AdminActionRow, { type AdminAction } from './AdminActionRow';
import AdminFormDialog, { type AdminForm } from './AdminFormDialog';

interface Props {
  userId: string;
  name?: string | null;
  /** The profile row these screens edit, and the fields an admin may change. */
  profile: { table: 'users' | 'technicians' | 'couriers'; rowId: string; fields: AdminFormField[] };
  hasPoints?: boolean;
  hasWallet?: boolean;
  onProfileSaved: (changes: Record<string, string | number | null>) => void;
  /** Called before leaving the page, so an open sheet can close. */
  onLeave?: () => void;
}

/** Message, edit, points, balance and orders of one person. */
export default function PersonControls({ userId, name, profile, hasPoints, hasWallet, onProfileSaved, onLeave }: Props) {
  const router = useRouter();
  const { language } = useApp();
  const isRTL = language === 'ar';
  const t = (ar: string, en: string) => (isRTL ? ar : en);
  const [form, setForm] = useState<AdminForm | null>(null);

  useEffect(() => setForm(null), [userId]);

  const message = () => setForm({
    title: t('إرسال رسالة', 'Send a message') + (name ? ` · ${name}` : ''),
    hint: t('تظهر في إشعارات التطبيق، وتصل كتنبيه على الهاتف لو كان مفعّلاً.', 'It appears in the app notifications, and as a phone alert if those are on.'),
    fields: [
      { key: 'title', label: t('العنوان', 'Title'), kind: 'text', isRequired: true },
      { key: 'body', label: t('نص الرسالة', 'Message'), kind: 'multiline', isRequired: true },
    ],
    submitLabel: t('إرسال', 'Send'),
    onSubmit: (v) => messageUser(userId, v.title, v.body),
  });

  const edit = () => setForm({
    title: t('تعديل البيانات', 'Edit details'),
    hint: t('رقم الدخول والبريد لا يتغيران من هنا، لأنهما مرتبطان بتسجيل الدخول.', 'The sign-in phone and email are not changed here, as they belong to the login itself.'),
    fields: profile.fields,
    submitLabel: t('حفظ', 'Save'),
    onSubmit: async (v) => {
      const changes = changedValues(profile.fields, v);
      if (Object.keys(changes).length === 0) return;
      await updateProfile(profile.table, profile.rowId, changes);
      onProfileSaved(changes);
    },
  });

  /** Points and balances share a form: a signed number and a reason. */
  const adjust = async (title: string, unit: string, load: () => Promise<number | null>, save: (n: number, reason: string) => Promise<unknown>) => {
    try {
      const current = await load();
      setForm({
        title,
        hint: t(
          `الرصيد الحالي: ${current ?? '—'} ${unit}. اكتب رقماً للإضافة، أو رقماً بالسالب للخصم.`,
          `Current balance: ${current ?? '—'} ${unit}. Enter a number to add, or a negative number to deduct.`
        ),
        fields: [
          { key: 'amount', label: `${t('التعديل', 'Change')} (${unit})`, kind: 'number', isRequired: true, placeholder: '-50' },
          { key: 'reason', label: t('السبب (يظهر لصاحب الرصيد)', 'Reason (the owner sees it)'), kind: 'text', isRequired: true },
        ],
        submitLabel: t('تعديل الرصيد', 'Change balance'),
        onSubmit: (v) => save(toNumber(v.amount), v.reason),
      });
    } catch (e) {
      Alert.alert(t('خطأ', 'Error'), getFriendlyError(e, language));
    }
  };

  const actions: AdminAction[] = [
    { key: 'message', icon: 'message-text-outline', label: t('رسالة', 'Message'), onPress: message },
    { key: 'edit', icon: 'pencil-outline', label: t('تعديل البيانات', 'Edit details'), onPress: edit },
    ...(hasPoints
      ? [{
          key: 'points', icon: 'star-circle-outline' as const, label: t('نقاط الولاء', 'Loyalty points'),
          onPress: () => void adjust(t('تعديل نقاط الولاء', 'Change loyalty points'), t('نقطة', 'points'), () => getPoints(userId), (n, r) => adjustPoints(userId, n, r)),
        }]
      : []),
    ...(hasWallet
      ? [{
          key: 'wallet', icon: 'wallet-outline' as const, label: t('رصيد الفني', 'Balance'),
          onPress: () => void adjust(t('تعديل رصيد الفني', 'Change technician balance'), t('ريال', 'SAR'), () => getWalletBalance(userId), (n, r) => adjustWallet(userId, n, r)),
        }]
      : []),
    {
      key: 'orders', icon: 'clipboard-list-outline', label: t('الطلبات', 'Orders'),
      onPress: () => {
        onLeave?.();
        router.push({ pathname: '/admin-orders', params: { person: userId, name: name ?? '' } } as any);
      },
    },
  ];

  return (
    <>
      <AdminActionRow actions={actions} />
      <AdminFormDialog form={form} onClose={() => setForm(null)} />
    </>
  );
}
