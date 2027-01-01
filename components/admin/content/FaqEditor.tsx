import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../../contexts/AppContext';
import { BORDER_RADIUS, getColors } from '../../../constants/theme';
import { FAQ_CATEGORIES, FAQS, type FaqCategory } from '../../../constants/faqs';
import { CONTENT_KEYS, readContent, saveContent } from '../../../services/appContentService';
import { mergeFaqs, parseFaqOverrides, type FaqOverride, type FaqOverrides, type ManagedFaq } from '../../../utils/appContent';
import type { AdminFormField } from '../../../utils/adminForm';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import AdminActionRow from '../AdminActionRow';
import AdminFormDialog, { type AdminForm } from '../AdminFormDialog';
import { AdminStatusPill } from '../AdminUI';

/** The questions the help assistant answers and lists. */
export default function FaqEditor({ saved }: { saved: unknown }) {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const t = (ar: string, en: string) => (isRTL ? ar : en);
  const align = { textAlign: isRTL ? ('right' as const) : ('left' as const) };
  const [overrides, setOverrides] = useState<FaqOverrides>(() => parseFaqOverrides(saved));
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<AdminForm | null>(null);

  const faqs = useMemo(() => mergeFaqs(FAQS, overrides), [overrides]);
  const query = search.trim().toLowerCase();
  const shown = faqs.filter((f) => !query || `${f.q_ar} ${f.a_ar} ${f.q_en}`.toLowerCase().includes(query));
  const categoryName = (cat: FaqCategory) => {
    const c = FAQ_CATEGORIES.find((x) => x.id === cat);
    return c ? (isRTL ? c.ar : c.en) : cat;
  };

  /** Starts from what is stored now, so another admin's change is not undone. */
  const store = async (change: (current: FaqOverrides) => FaqOverrides) => {
    const next = change(parseFaqOverrides(await readContent(CONTENT_KEYS.faqs)));
    await saveContent(CONTENT_KEYS.faqs, next);
    setOverrides(next);
  };
  const patch = (id: string, value: FaqOverride) => store((cur) => ({ ...cur, [id]: { ...cur[id], ...value } }));
  const remove = (id: string) => store((cur) => Object.fromEntries(Object.entries(cur).filter(([k]) => k !== id)));

  const fields = (f?: ManagedFaq): AdminFormField[] => [
    { key: 'q_ar', label: t('السؤال بالعربية', 'Question in Arabic'), kind: 'text', isRequired: true, initial: f?.q_ar },
    { key: 'a_ar', label: t('الإجابة بالعربية', 'Answer in Arabic'), kind: 'multiline', isRequired: true, initial: f?.a_ar },
    { key: 'q_en', label: t('السؤال بالإنجليزية', 'Question in English'), kind: 'text', initial: f?.q_en },
    { key: 'a_en', label: t('الإجابة بالإنجليزية', 'Answer in English'), kind: 'multiline', initial: f?.a_en },
    {
      key: 'cat', label: t('القسم', 'Section'), kind: 'choice', isRequired: true, initial: f?.cat,
      options: FAQ_CATEGORIES.map((c) => ({ value: c.id, label: isRTL ? c.ar : c.en })),
    },
  ];
  const toOverride = (v: Record<string, string>): FaqOverride => ({
    q_ar: v.q_ar.trim(), a_ar: v.a_ar.trim(),
    q_en: v.q_en.trim() || v.q_ar.trim(), a_en: v.a_en.trim() || v.a_ar.trim(),
    cat: v.cat as FaqCategory,
  });

  const add = () => setForm({
    title: t('سؤال جديد', 'New question'),
    fields: fields(),
    submitLabel: t('إضافة', 'Add'),
    onSubmit: (v) => patch(`custom-${Date.now()}`, toOverride(v)),
  });
  const edit = (f: ManagedFaq) => setForm({
    title: t('تعديل السؤال', 'Edit question'),
    fields: fields(f),
    submitLabel: t('حفظ', 'Save'),
    onSubmit: (v) => patch(f.id, toOverride(v)),
  });
  const toggle = (f: ManagedFaq) => setForm({
    title: f.isHidden ? t('إظهار السؤال', 'Show question') : t('إخفاء السؤال', 'Hide question'),
    hint: f.q_ar,
    fields: [],
    submitLabel: f.isHidden ? t('إظهار', 'Show') : t('إخفاء', 'Hide'),
    onSubmit: () => patch(f.id, { isHidden: !f.isHidden }),
  });
  const discard = (f: ManagedFaq) => setForm({
    title: f.isCustom ? t('حذف السؤال نهائياً', 'Delete question') : t('الرجوع للنص الأصلي', 'Restore the original'),
    hint: f.q_ar,
    fields: [],
    isDanger: f.isCustom,
    submitLabel: f.isCustom ? t('حذف', 'Delete') : t('رجوع للأصلي', 'Restore'),
    onSubmit: () => remove(f.id),
  });

  return (
    <View style={{ gap: 12 }}>
      <Button title={t('إضافة سؤال', 'Add question')} icon={<MaterialCommunityIcons name="plus" size={20} color="#fff" />} onPress={add} />
      <Input value={search} onChangeText={setSearch} placeholder={t(`ابحث في ${faqs.length} سؤال`, `Search ${faqs.length} questions`)} />
      {shown.length === 0 && <Text style={[align, { color: C.textSecondary }]}>{t('لا توجد نتائج مطابقة.', 'No matching results.')}</Text>}
      {shown.map((f) => (
        <View key={f.id} style={[styles.card, { backgroundColor: C.card, borderColor: C.border }]}>
          <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', gap: 8, flexWrap: 'wrap' }}>
            <AdminStatusPill label={categoryName(f.cat)} tone="neutral" />
            {f.isHidden && <AdminStatusPill label={t('مخفي', 'Hidden')} tone="warning" />}
            {!f.isCustom && !!overrides[f.id]?.q_ar && <AdminStatusPill label={t('معدّل', 'Edited')} tone="info" />}
          </View>
          <Text style={[align, { color: C.text, fontWeight: '700', fontSize: 15, lineHeight: 23 }]}>{isRTL ? f.q_ar : f.q_en}</Text>
          <Text style={[align, { color: C.textSecondary, fontSize: 13, lineHeight: 21 }]} numberOfLines={3}>{isRTL ? f.a_ar : f.a_en}</Text>
          <AdminActionRow
            actions={[
              { key: 'edit', icon: 'pencil-outline', label: t('تعديل', 'Edit'), onPress: () => edit(f) },
              { key: 'toggle', icon: f.isHidden ? 'eye-outline' : 'eye-off-outline', label: f.isHidden ? t('إظهار', 'Show') : t('إخفاء', 'Hide'), onPress: () => toggle(f) },
              ...(f.isCustom
                ? [{ key: 'delete', icon: 'trash-can-outline' as const, label: t('حذف', 'Delete'), isDanger: true, onPress: () => discard(f) }]
                : overrides[f.id]
                  ? [{ key: 'restore', icon: 'restore' as const, label: t('الأصلي', 'Original'), onPress: () => discard(f) }]
                  : []),
            ]}
          />
        </View>
      ))}
      <AdminFormDialog form={form} onClose={() => setForm(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: BORDER_RADIUS.lg, padding: 14, gap: 8 },
});
