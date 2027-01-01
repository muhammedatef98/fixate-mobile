import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { BORDER_RADIUS, getColors, SPACING } from '../../constants/theme';
import { getFriendlyError } from '../../utils/errorMessages';
import { logger } from '../../utils/logger';
import { missingField, type FormValues, type AdminFormField } from '../../utils/adminForm';
import { Button } from '../ui/Button';
import { Input } from '../ui/Input';

export interface AdminForm {
  title: string;
  /** What happens once it is confirmed, including who is told. */
  hint?: string;
  fields: AdminFormField[];
  submitLabel: string;
  /** Cancelling, rejecting or deleting: a red button. */
  isDanger?: boolean;
  /** Rejecting keeps the dialog open and shows the reason. */
  onSubmit: (values: FormValues) => Promise<unknown>;
}

interface Props {
  form: AdminForm | null;
  onClose: () => void;
}

const SEARCH_FROM = 9;

/** One dialog for every admin action: what it does, its fields, and its errors. */
export default function AdminFormDialog({ form, onClose }: Props) {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const align = { textAlign: isRTL ? ('right' as const) : ('left' as const) };
  const [values, setValues] = useState<FormValues>({});
  const [queries, setQueries] = useState<FormValues>({});
  const [error, setError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (!form) return;
    setValues(Object.fromEntries(form.fields.map((f) => [f.key, f.initial ?? ''])));
    setQueries({});
    setError(null);
    setIsBusy(false);
  }, [form]);

  if (!form) return null;
  const set = (key: string, value: string) => setValues((prev) => ({ ...prev, [key]: value }));
  const close = () => {
    if (!isBusy) onClose();
  };

  const submit = async () => {
    const missing = missingField(form.fields, values, isRTL);
    if (missing) {
      setError(missing);
      return;
    }
    setIsBusy(true);
    setError(null);
    try {
      await form.onSubmit(values);
      onClose();
    } catch (e) {
      logger.warn('admin action failed', e);
      setError(getFriendlyError(e, language));
      setIsBusy(false);
    }
  };

  const renderChoice = (field: AdminFormField) => {
    const options = field.options ?? [];
    const query = (queries[field.key] ?? '').trim().toLowerCase();
    const shown = options.filter((o) => !query || `${o.label} ${o.caption ?? ''}`.toLowerCase().includes(query));
    return (
      <View key={field.key}>
        <Text style={[styles.label, align, { color: C.textSecondary }]}>{field.label}</Text>
        {options.length >= SEARCH_FROM && (
          <Input
            value={queries[field.key] ?? ''}
            onChangeText={(v) => setQueries((prev) => ({ ...prev, [field.key]: v }))}
            placeholder={isRTL ? 'بحث…' : 'Search…'}
            style={{ marginBottom: 8 }}
          />
        )}
        {shown.length === 0 && (
          <Text style={[align, { color: C.textSecondary, paddingVertical: 8 }]}>
            {isRTL ? 'لا توجد اختيارات' : 'Nothing to choose from'}
          </Text>
        )}
        <View style={{ gap: 8 }}>
          {shown.map((o) => {
            const isOn = values[field.key] === o.value;
            return (
              <TouchableOpacity
                key={o.value}
                onPress={() => set(field.key, o.value)}
                accessibilityRole="radio"
                accessibilityLabel={o.label}
                accessibilityState={{ checked: isOn }}
                style={[
                  styles.option,
                  {
                    flexDirection: isRTL ? 'row-reverse' : 'row',
                    borderColor: isOn ? C.primary : C.border,
                    backgroundColor: isOn ? C.primary + '14' : C.card,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name={isOn ? 'radiobox-marked' : 'radiobox-blank'}
                  size={20}
                  color={isOn ? C.primary : C.textSecondary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={[align, { color: C.text, fontWeight: '600', fontSize: 14 }]}>{o.label}</Text>
                  {!!o.caption && (
                    <Text style={[align, { color: C.textSecondary, fontSize: 12, marginTop: 2 }]}>{o.caption}</Text>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    );
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={[styles.backdrop, { backgroundColor: C.overlay }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel={isRTL ? 'إغلاق' : 'Close'} />
        <View style={[styles.card, { backgroundColor: C.background, borderColor: C.border }]}>
          <Text style={[styles.title, align, { color: C.text }]} accessibilityRole="header">{form.title}</Text>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body} style={{ flexShrink: 1 }}>
            {!!form.hint && <Text style={[align, { color: C.textSecondary, fontSize: 13, lineHeight: 21 }]}>{form.hint}</Text>}
            {form.fields.map((field) =>
              field.kind === 'choice' ? (
                renderChoice(field)
              ) : (
                <Input
                  key={field.key}
                  label={field.label}
                  value={values[field.key] ?? ''}
                  onChangeText={(v) => set(field.key, v)}
                  placeholder={field.placeholder}
                  keyboardType={field.kind === 'number' ? 'numbers-and-punctuation' : field.kind === 'phone' ? 'phone-pad' : 'default'}
                  multiline={field.kind === 'multiline'}
                  textAlignVertical={field.kind === 'multiline' ? 'top' : undefined}
                  style={field.kind === 'multiline' ? { minHeight: 110 } : undefined}
                />
              )
            )}
          </ScrollView>
          {!!error && (
            <Text style={[styles.error, align, { color: C.error }]} accessibilityLiveRegion="polite">{error}</Text>
          )}
          <View style={[styles.actions, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <Button title={form.submitLabel} loading={isBusy} onPress={() => void submit()} style={form.isDanger ? { backgroundColor: '#DC2626' } : undefined} />
            <Button title={isRTL ? 'رجوع' : 'Back'} variant="ghost" disabled={isBusy} onPress={close} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.md },
  card: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    borderRadius: BORDER_RADIUS.xl,
    borderWidth: 1,
    paddingVertical: SPACING.l,
  },
  title: { fontSize: 18, fontWeight: '700', paddingHorizontal: SPACING.l },
  body: { gap: SPACING.md, paddingHorizontal: SPACING.l, paddingVertical: SPACING.md },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 6 },
  option: { alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: BORDER_RADIUS.md, padding: 12 },
  error: { fontSize: 13, fontWeight: '600', paddingHorizontal: SPACING.l, paddingBottom: SPACING.sm },
  actions: { gap: 8, paddingHorizontal: SPACING.l, paddingTop: SPACING.sm },
});
