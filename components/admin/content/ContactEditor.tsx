import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useApp } from '../../../contexts/AppContext';
import { getColors } from '../../../constants/theme';
import { CONTENT_KEYS, saveContent } from '../../../services/appContentService';
import { DEFAULT_CONTACT, mergeContact, type ContactDetails } from '../../../utils/appContent';
import { getFriendlyError } from '../../../utils/errorMessages';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/Input';

const FIELDS: { key: keyof ContactDetails; ar: string; en: string; isPhone?: boolean }[] = [
  { key: 'phone', ar: 'رقم الاتصال', en: 'Phone', isPhone: true },
  { key: 'whatsapp', ar: 'رقم واتساب (بكود الدولة، مثل 9665…)', en: 'WhatsApp (with country code, e.g. 9665…)', isPhone: true },
  { key: 'email', ar: 'البريد', en: 'Email' },
  { key: 'hoursAr', ar: 'أوقات العمل بالعربية', en: 'Working hours in Arabic' },
  { key: 'hoursEn', ar: 'أوقات العمل بالإنجليزية', en: 'Working hours in English' },
  { key: 'locationAr', ar: 'العنوان بالعربية', en: 'Address in Arabic' },
  { key: 'locationEn', ar: 'العنوان بالإنجليزية', en: 'Address in English' },
];

/** Western digits only, as the phone and WhatsApp links need them. */
const phoneDigits = (v: string) => v.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[^\d+]/g, '');

export default function ContactEditor({ saved }: { saved: unknown }) {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const [values, setValues] = useState<ContactDetails>(() => mergeContact(saved));
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);

  const save = async () => {
    const clean: ContactDetails = {
      ...values,
      phone: phoneDigits(values.phone),
      whatsapp: phoneDigits(values.whatsapp).replace(/^(\+|00)/, ''),
      email: values.email.trim(),
    };
    if (!/^\S+@\S+\.\S+$/.test(clean.email)) {
      setMessage({ isError: true, text: isRTL ? 'البريد غير صحيح.' : 'The email is not valid.' });
      return;
    }
    if (clean.phone.length < 7 || !/^[1-9]\d{9,14}$/.test(clean.whatsapp)) {
      setMessage({ isError: true, text: isRTL ? 'راجع الأرقام: واتساب يبدأ بكود الدولة، مثل 9665.' : 'Check the numbers: WhatsApp starts with the country code, e.g. 9665.' });
      return;
    }
    setIsBusy(true);
    try {
      await saveContent(CONTENT_KEYS.contact, clean);
      setValues(mergeContact(clean));
      setMessage({ isError: false, text: isRTL ? 'تم الحفظ.' : 'Saved.' });
    } catch (e) {
      setMessage({ isError: true, text: getFriendlyError(e, language) });
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <View style={{ gap: 14 }}>
      {FIELDS.map((f) => (
        <Input
          key={f.key}
          label={isRTL ? f.ar : f.en}
          value={values[f.key]}
          placeholder={DEFAULT_CONTACT[f.key]}
          keyboardType={f.isPhone ? 'phone-pad' : 'default'}
          onChangeText={(v) => { setValues((prev) => ({ ...prev, [f.key]: v })); setMessage(null); }}
        />
      ))}
      {!!message && (
        <Text style={{ color: message.isError ? C.error : C.primary, fontWeight: '600', textAlign: isRTL ? 'right' : 'left' }}>{message.text}</Text>
      )}
      <Button title={isRTL ? 'حفظ' : 'Save'} loading={isBusy} onPress={() => void save()} />
    </View>
  );
}
