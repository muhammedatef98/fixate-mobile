import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { BORDER_RADIUS, getColors } from '../constants/theme';
import { Button } from '../components/ui/Button';
import { OTP_LENGTH, sendPhoneOtp, verifyPhoneOtp } from '../services/phoneOtpService';
import { validatePhone } from '../utils/validation';
import { getFriendlyError } from '../utils/errorMessages';
import { markUsed } from './idleSession';

type Step = 'phone' | 'code' | 'email';

/** Sign-in of the computer version: phone code, or email and password. */
export default function AdminSignIn({ wasIdle }: { wasIdle?: boolean }) {
  const { language, isDark } = useApp();
  const { login } = useAuth();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const textAlign = isRTL ? 'right' : 'left';

  const [step, setStep] = useState<Step>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const go = (next: Step) => {
    setError(null);
    setCode('');
    setStep(next);
  };

  const isReady =
    step === 'phone' ? validatePhone(phone) : step === 'code' ? code.length === OTP_LENGTH : !!email.trim() && !!password;

  // On success AuthContext updates and the layout swaps this screen out.
  const submit = async () => {
    if (busy || !isReady) return;
    setBusy(true);
    setError(null);
    markUsed();
    try {
      if (step === 'phone') {
        await sendPhoneOtp(phone, language);
        go('code');
      } else if (step === 'code') {
        await verifyPhoneOtp(phone, code, language);
      } else {
        await login(email.trim(), password);
      }
    } catch (e) {
      setError(getFriendlyError(e, language));
    } finally {
      setBusy(false);
    }
  };

  const field = (label: string, props: React.ComponentProps<typeof TextInput>) => (
    <View style={styles.field}>
      <Text style={[styles.label, { color: C.textSecondary, textAlign }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={C.textLight}
        autoCapitalize="none"
        autoCorrect={false}
        onSubmitEditing={() => void submit()}
        {...props}
        style={[styles.input, { color: C.text, backgroundColor: C.background, borderColor: error ? C.error : C.borderStrong }]}
      />
    </View>
  );

  const title =
    step === 'code' ? (isRTL ? 'اكتب كود التحقق' : 'Enter the code') : isRTL ? 'لوحة إدارة Fixate' : 'Fixate admin';
  const hint =
    step === 'code'
      ? isRTL ? 'أرسلناه في رسالة إلى جوالك.' : 'We sent it to your phone.'
      : isRTL ? 'ادخل بنفس حساب الإدارة الذي تستخدمه في التطبيق.' : 'Use the same admin account as in the app.';
  const action =
    step === 'phone' ? (isRTL ? 'إرسال الكود' : 'Send code') : isRTL ? 'دخول' : 'Sign in';

  return (
    <View style={[styles.page, { backgroundColor: C.background }]}>
      <View style={[styles.card, { backgroundColor: C.card, borderColor: C.border }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: C.text, textAlign }]}>{title}</Text>
        <Text style={[styles.hint, { color: C.textSecondary, textAlign }]}>{hint}</Text>

        {wasIdle && !error && (
          <Text role="status" style={[styles.notice, { color: C.text, backgroundColor: C.cardAlt, textAlign }]}>
            {isRTL ? 'خرجت من الحساب تلقائيًا لأن الصفحة لم تُستخدم لمدة نصف ساعة.' : 'You were signed out after half an hour without use.'}
          </Text>
        )}

        {step === 'phone' &&
          field(isRTL ? 'رقم الجوال' : 'Mobile number', {
            value: phone,
            onChangeText: (v) => setPhone(v.replace(/[^\d+]/g, '')),
            placeholder: '05XXXXXXXX',
            keyboardType: 'phone-pad',
            autoComplete: 'tel',
            maxLength: 13,
            autoFocus: true,
          })}
        {step === 'code' &&
          field(isRTL ? 'الكود' : 'Code', {
            value: code,
            onChangeText: (v) => setCode(v.replace(/\D/g, '').slice(0, OTP_LENGTH)),
            keyboardType: 'number-pad',
            autoComplete: 'one-time-code',
            autoFocus: true,
          })}
        {step === 'email' && (
          <>
            {field(isRTL ? 'البريد الإلكتروني' : 'Email', {
              value: email,
              onChangeText: setEmail,
              keyboardType: 'email-address',
              autoComplete: 'email',
              autoFocus: true,
            })}
            {field(isRTL ? 'كلمة المرور' : 'Password', {
              value: password,
              onChangeText: setPassword,
              secureTextEntry: true,
              autoComplete: 'current-password',
            })}
          </>
        )}

        {!!error && <Text role="alert" style={[styles.error, { color: C.error, textAlign }]}>{error}</Text>}

        <Button title={action} onPress={() => void submit()} disabled={!isReady} loading={busy} size="large" fullWidth />

        <Pressable accessibilityRole="button" onPress={() => go(step === 'phone' ? 'email' : 'phone')} style={styles.switch}>
          <Text style={[styles.switchText, { color: C.primaryDark }]}>
            {step === 'phone'
              ? isRTL ? 'الدخول بالبريد الإلكتروني' : 'Use email instead'
              : step === 'code'
                ? isRTL ? 'تغيير الرقم' : 'Change number'
                : isRTL ? 'الدخول برقم الجوال' : 'Use phone instead'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 420, borderWidth: 1, borderRadius: BORDER_RADIUS.xl, padding: 32, gap: 12 },
  title: { fontSize: 24, lineHeight: 36, fontWeight: '700' },
  hint: { fontSize: 14, lineHeight: 22, marginBottom: 8 },
  field: { gap: 6, marginBottom: 4 },
  label: { fontSize: 14, lineHeight: 22, fontWeight: '600' },
  input: { height: 50, borderWidth: 1, borderRadius: BORDER_RADIUS.md, paddingHorizontal: 14, fontSize: 16 },
  notice: { fontSize: 14, lineHeight: 22, padding: 12, borderRadius: BORDER_RADIUS.md, marginBottom: 4 },
  error: { fontSize: 14, lineHeight: 22, fontWeight: '600' },
  switch: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 12 },
  switchText: { fontSize: 14, lineHeight: 22, fontWeight: '600' },
});
