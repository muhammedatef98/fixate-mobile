import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Svg, { Path } from 'react-native-svg';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { BORDER_RADIUS, getColors } from '../../constants/theme';
import { CODE_LENGTH, confirmCode, qrShape, startSetup, type AuthenticatorSetup } from '../../services/secondStepService';
import { getFriendlyError } from '../../utils/errorMessages';
import { logger } from '../../utils/logger';
import { Button } from '../ui/Button';

const QR_MARGIN = 4;

/**
 * Stands in front of every admin page until the authenticator code is typed.
 * Someone without an authenticator app yet sets it up here first.
 */
export default function SecondStepScreen() {
  const { language, isDark } = useApp();
  const { secondStep, signOut, refreshAdminPermissions } = useAuth();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const textAlign = isRTL ? 'right' : 'left';
  const t = (ar: string, en: string) => (isRTL ? ar : en);

  const needsSetup = secondStep !== 'code';
  const [setup, setSetup] = useState<AuthenticatorSetup | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prepare = useCallback(async () => {
    setError(null);
    try {
      setSetup(await startSetup());
    } catch (e) {
      logger.error('[SecondStep] setup failed', e);
      setError(getFriendlyError(e, language));
    }
  }, [language]);

  useEffect(() => {
    if (needsSetup) void prepare();
    // Once per visit: changing the language must not replace the code being scanned.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsSetup]);

  const qr = useMemo(() => (setup ? qrShape(setup.uri) : null), [setup]);

  const submit = async (value: string) => {
    if (busy || value.length !== CODE_LENGTH || (needsSetup && !setup)) return;
    setBusy(true);
    setError(null);
    try {
      await confirmCode(value, setup?.factorId);
      await refreshAdminPermissions();
    } catch (e) {
      setCode('');
      setError(getFriendlyError(e, language));
    } finally {
      setBusy(false);
    }
  };

  const onCode = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, CODE_LENGTH);
    setCode(digits);
    void submit(digits);
  };

  const copySecret = async () => {
    if (!setup) return;
    await Clipboard.setStringAsync(setup.secret);
    setCopied(true);
  };

  const openApp = async () => {
    if (!setup) return;
    try {
      await Linking.openURL(setup.uri);
    } catch {
      setError(t('لا يوجد تطبيق أكواد على هذا الجهاز. ثبّت واحدًا أو انسخ المفتاح.', 'No authenticator app on this device. Install one, or copy the key.'));
    }
  };

  const text = [styles.text, { color: C.textSecondary, textAlign } as const];

  return (
    <ScrollView
      style={[StyleSheet.absoluteFill, { backgroundColor: C.background }]}
      contentContainerStyle={styles.page}
      keyboardShouldPersistTaps="handled"
    >
      <View style={[styles.card, { backgroundColor: C.card, borderColor: C.border }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: C.text, textAlign }]}>
          {needsSetup ? t('أضف خطوة تحقق ثانية', 'Add a second step') : t('اكتب كود التحقق', 'Enter your code')}
        </Text>
        <Text style={text}>
          {needsSetup
            ? t(
                'بعدها لن تكفي كلمة المرور أو رسالة الجوال وحدها لفتح الإدارة. تحتاج تطبيق أكواد مثل Google Authenticator أو «كلمات السر» في الآيفون.',
                'After this, a password or a text message alone will not open the admin area. You need an authenticator app such as Google Authenticator, or Passwords on iPhone.',
              )
            : t('افتح تطبيق الأكواد واكتب الكود الظاهر بجانب Fixate.', 'Open your authenticator app and type the code shown next to Fixate.')}
        </Text>

        {needsSetup && setup && qr && (
          <View style={styles.setup}>
            {Platform.OS === 'web' ? (
              <View style={styles.qr} accessibilityRole="image" accessibilityLabel={t('رمز QR لتطبيق الأكواد', 'QR code for your authenticator app')}>
                <Svg width={188} height={188} viewBox={`${-QR_MARGIN} ${-QR_MARGIN} ${qr.size + QR_MARGIN * 2} ${qr.size + QR_MARGIN * 2}`}>
                  <Path d={qr.path} fill="#000000" />
                </Svg>
              </View>
            ) : (
              <Button title={t('افتح تطبيق الأكواد', 'Open authenticator app')} variant="outline" onPress={() => void openApp()} fullWidth />
            )}
            <Text style={text}>{t('أو أضفه يدويًا بهذا المفتاح، ولا تعطه لأحد:', 'Or add it by hand with this key, and share it with no one:')}</Text>
            <Text selectable style={[styles.secret, { color: C.text, backgroundColor: C.cardAlt }]}>{setup.secret}</Text>
            <Pressable accessibilityRole="button" onPress={() => void copySecret()} style={styles.link}>
              <Text style={[styles.linkText, { color: C.primaryDark }]}>{copied ? t('تم النسخ', 'Copied') : t('نسخ المفتاح', 'Copy key')}</Text>
            </Pressable>
          </View>
        )}

        {(!needsSetup || setup) && (
          <>
            <Text style={[styles.label, { color: C.textSecondary, textAlign }]}>
              {t('الكود من التطبيق (6 أرقام)', 'Code from the app (6 digits)')}
            </Text>
            <TextInput
              accessibilityLabel={t('كود التحقق', 'Verification code')}
              value={code}
              onChangeText={onCode}
              editable={!busy}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              autoFocus={!needsSetup}
              style={[styles.input, { color: C.text, backgroundColor: C.background, borderColor: error ? C.error : C.borderStrong }]}
            />
          </>
        )}

        {!!error && <Text accessibilityRole="alert" style={[styles.error, { color: C.error, textAlign }]}>{error}</Text>}

        {needsSetup && !setup ? (
          <Button title={t('حاول مرة أخرى', 'Try again')} onPress={() => void prepare()} loading={!error} size="large" fullWidth />
        ) : (
          <Button title={t('تأكيد', 'Confirm')} onPress={() => void submit(code)} disabled={code.length !== CODE_LENGTH} loading={busy} size="large" fullWidth />
        )}

        <Pressable accessibilityRole="button" onPress={() => void signOut()} style={styles.link}>
          <Text style={[styles.linkText, { color: C.primaryDark }]}>{t('تسجيل الخروج', 'Sign out')}</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: { width: '100%', maxWidth: 440, borderWidth: 1, borderRadius: BORDER_RADIUS.xl, padding: 28, gap: 12 },
  title: { fontSize: 24, lineHeight: 36, fontWeight: '700' },
  text: { fontSize: 14, lineHeight: 24 },
  setup: { gap: 12, marginVertical: 4 },
  // White in the dark theme too: cameras need the contrast.
  qr: { alignSelf: 'center', backgroundColor: '#FFFFFF', borderRadius: BORDER_RADIUS.md, padding: 6 },
  secret: { fontSize: 15, lineHeight: 24, padding: 12, borderRadius: BORDER_RADIUS.md, textAlign: 'center', writingDirection: 'ltr' },
  label: { fontSize: 14, lineHeight: 22, fontWeight: '600' },
  input: { height: 54, borderWidth: 1, borderRadius: BORDER_RADIUS.md, paddingHorizontal: 14, fontSize: 22, textAlign: 'center', writingDirection: 'ltr' },
  error: { fontSize: 14, lineHeight: 22, fontWeight: '600' },
  link: { alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 12 },
  linkText: { fontSize: 14, lineHeight: 22, fontWeight: '600' },
});
