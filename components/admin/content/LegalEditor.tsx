import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useApp } from '../../../contexts/AppContext';
import { getColors } from '../../../constants/theme';
import { CONTENT_KEYS, readContent, saveContent, type LegalDoc } from '../../../services/appContentService';
import { confirmAction } from '../../../utils/confirmStatusChange';
import { getFriendlyError } from '../../../utils/errorMessages';
import GearLoader from '../../GearLoader';
import ErrorState from '../../ErrorState';
import PolicyDocument from '../../PolicyDocument';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';
import SegmentedTabs from '../../ui/SegmentedTabs';

interface Props {
  doc: LegalDoc;
  builtIn: { ar: string; en: string };
}

/** Edits one legal text, one language at a time, with a preview. */
export default function LegalEditor({ doc, builtIn }: Props) {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const t = (ar: string, en: string) => (isRTL ? ar : en);
  const [textLanguage, setTextLanguage] = useState<'ar' | 'en'>('ar');
  const [isPreview, setIsPreview] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const key = CONTENT_KEYS.legal(doc, textLanguage);

  const load = async (isOn: () => boolean) => {
    setSaved(null);
    setHasFailed(false);
    setMessage(null);
    try {
      const value = await readContent(key);
      if (!isOn()) return;
      const current = typeof value === 'string' && value.trim() ? value : builtIn[textLanguage];
      setSaved(current);
      setText(current);
    } catch {
      if (isOn()) setHasFailed(true);
    }
  };

  useEffect(() => {
    let isOn = true;
    void load(() => isOn);
    return () => { isOn = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const store = async (next: string) => {
    setIsBusy(true);
    try {
      // The built-in text is stored as "nothing", so app updates still reach it.
      await saveContent(key, next === builtIn[textLanguage] ? '' : next);
      setSaved(next);
      setText(next);
      setMessage({ isError: false, text: t('تم الحفظ.', 'Saved.') });
    } catch (e) {
      setMessage({ isError: true, text: getFriendlyError(e, language) });
    } finally {
      setIsBusy(false);
    }
  };

  const switchLanguage = async (next: 'ar' | 'en') => {
    if (next === textLanguage) return;
    const isDirty = saved !== null && text !== saved;
    if (isDirty && !(await confirmAction(t('تعديلات لم تُحفظ', 'Unsaved changes'), t('سيضيع ما كتبته في هذا النص.', 'What you wrote in this text will be lost.'), isRTL, true))) return;
    setTextLanguage(next);
  };

  const restore = async () => {
    if (await confirmAction(t('الرجوع للنص الأصلي', 'Restore the original'), t('يُستبدل النص الحالي بالنص الأصلي الموجود في التطبيق.', 'The current text is replaced by the one built into the app.'), isRTL, true)) {
      await store(builtIn[textLanguage]);
    }
  };

  if (hasFailed) return <ErrorState onRetry={() => void load(() => true)} />;
  const align = { textAlign: isRTL ? ('right' as const) : ('left' as const) };
  return (
    <View style={{ gap: 14 }}>
      <SegmentedTabs
        tabs={[{ key: 'ar', label: t('النص العربي', 'Arabic text') }, { key: 'en', label: t('النص الإنجليزي', 'English text') }]}
        value={textLanguage}
        onChange={(k) => void switchLanguage(k as 'ar' | 'en')}
      />
      {saved === null ? (
        <GearLoader size={40} style={{ marginTop: 24 }} />
      ) : (
        <>
          <Text style={[align, { color: C.textSecondary, fontSize: 13, lineHeight: 21 }]}>
            {t('عنوان رئيسي: # ثم النص. عنوان فرعي: ## ثم النص. نقطة في قائمة: - ثم النص. خط عريض: **النص**.', 'Heading: # then text. Subheading: ## then text. List item: - then text. Bold: **text**.')}
          </Text>
          {isPreview ? (
            <PolicyDocument content={text} isRTL={textLanguage === 'ar'} COLORS={C} />
          ) : (
            <Input
              value={text}
              onChangeText={(v) => { setText(v); setMessage(null); }}
              multiline
              textAlignVertical="top"
              accessibilityLabel={t('نص المستند', 'Document text')}
              style={{ minHeight: 420, textAlign: textLanguage === 'ar' ? 'right' : 'left' }}
            />
          )}
          {!!message && <Text style={[align, { color: message.isError ? C.error : C.primary, fontWeight: '600' }]}>{message.text}</Text>}
          <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8 }}>
            <Button title={t('حفظ', 'Save')} loading={isBusy} disabled={!text.trim() || text === saved} onPress={() => void store(text)} />
            <Button title={isPreview ? t('رجوع للتعديل', 'Back to editing') : t('معاينة', 'Preview')} variant="outline" onPress={() => setIsPreview(!isPreview)} />
            {saved !== builtIn[textLanguage] && (
              <Button title={t('الرجوع للنص الأصلي', 'Restore the original')} variant="ghost" disabled={isBusy} onPress={() => void restore()} />
            )}
          </View>
        </>
      )}
    </View>
  );
}
