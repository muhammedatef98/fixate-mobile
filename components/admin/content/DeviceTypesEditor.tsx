import React, { useState } from 'react';
import { Alert, StyleSheet, Switch, Text, View } from 'react-native';
import { useApp } from '../../../contexts/AppContext';
import { BORDER_RADIUS, getColors } from '../../../constants/theme';
import { listDeviceTypes, updateDeviceType } from '../../../services/appContentService';
import type { DeviceTypeRow } from '../../../utils/appContent';
import { toNumber } from '../../../utils/adminForm';
import { getFriendlyError } from '../../../utils/errorMessages';
import AdminActionRow from '../AdminActionRow';
import AdminFormDialog, { type AdminForm } from '../AdminFormDialog';

/** Which device types a customer can order, what they are called and their order. */
export default function DeviceTypesEditor({ saved }: { saved: DeviceTypeRow[] }) {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const t = (ar: string, en: string) => (isRTL ? ar : en);
  const align = { textAlign: isRTL ? ('right' as const) : ('left' as const) };
  const [types, setTypes] = useState(saved);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [form, setForm] = useState<AdminForm | null>(null);

  const change = async (row: DeviceTypeRow, patch: Partial<Omit<DeviceTypeRow, 'id' | 'code'>>) => {
    await updateDeviceType(row.id, patch);
    setTypes(await listDeviceTypes());
  };
  const toggle = async (row: DeviceTypeRow) => {
    setBusyId(row.id);
    try {
      await change(row, { enabled: !row.enabled });
    } catch (e) {
      Alert.alert(t('خطأ', 'Error'), getFriendlyError(e, language));
    } finally {
      setBusyId(null);
    }
  };
  const edit = (row: DeviceTypeRow) => setForm({
    title: t('تعديل نوع الجهاز', 'Edit device type'),
    fields: [
      { key: 'ar', label: t('الاسم بالعربية', 'Arabic name'), kind: 'text', isRequired: true, initial: row.name_ar },
      { key: 'en', label: t('الاسم بالإنجليزية', 'English name'), kind: 'text', isRequired: true, initial: row.name_en },
      { key: 'order', label: t('الترتيب (الأصغر أولاً)', 'Position (smallest first)'), kind: 'number', isRequired: true, initial: String(row.sort_order) },
    ],
    submitLabel: t('حفظ', 'Save'),
    onSubmit: (v) => change(row, { name_ar: v.ar.trim(), name_en: v.en.trim(), sort_order: Math.round(toNumber(v.order)) }),
  });

  return (
    <View style={{ gap: 12 }}>
      <Text style={[align, { color: C.textSecondary, fontSize: 13, lineHeight: 21 }]}>
        {t('النوع المغلق يظهر للعميل «قريباً» ولا يقبل طلبات. الأنواع التي ليس لها قائمة ماركات يكتب العميل اسم جهازه فيها بنفسه.', 'A type that is off shows as "Soon" and takes no orders. For types without a brand list, the customer types the device name.')}
      </Text>
      {types.map((row) => (
        <View key={row.id} style={[styles.card, { backgroundColor: C.card, borderColor: C.border }]}>
          <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 12 }}>
            <Text style={[align, { flex: 1, color: C.text, fontWeight: '700', fontSize: 15 }]}>{isRTL ? row.name_ar : row.name_en}</Text>
            <Text style={{ color: row.enabled ? C.primary : C.textSecondary, fontSize: 13, fontWeight: '600' }}>{row.enabled ? t('متاح', 'Available') : t('قريباً', 'Soon')}</Text>
            <Switch
              value={row.enabled}
              disabled={busyId === row.id}
              onValueChange={() => void toggle(row)}
              accessibilityLabel={isRTL ? row.name_ar : row.name_en}
              trackColor={{ false: C.border, true: C.primary }}
            />
          </View>
          <AdminActionRow actions={[{ key: 'edit', icon: 'pencil-outline', label: t('الاسم والترتيب', 'Name and position'), onPress: () => edit(row) }]} />
        </View>
      ))}
      <AdminFormDialog form={form} onClose={() => setForm(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: BORDER_RADIUS.lg, padding: 14, gap: 8 },
});
