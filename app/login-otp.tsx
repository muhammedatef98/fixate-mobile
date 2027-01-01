import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  Animated,
  Easing,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../contexts/AppContext';
import { getColors, SPACING, BORDER_RADIUS } from '../constants/theme';
import { normalizeSaudiPhone, validatePhone } from '../utils/validation';
import { tapMedium, success } from '../utils/haptics';
import {
  sendPhoneOtp,
  verifyPhoneOtp,
  OTP_LENGTH,
  OTP_TTL_SECONDS,
  RESEND_COOLDOWN_SECONDS,
} from '../services/phoneOtpService';
import { supabase } from '../services/supabaseClient';
import { Button } from '../components/ui/Button';
import AuthIntro from '../components/auth/AuthIntro';
import OtpBoxes from '../components/auth/OtpBoxes';
import ScreenHeader from '../components/ui/ScreenHeader';
import { getFriendlyError } from '../utils/errorMessages';

/**
 * Phone-only OTP login/registration. The same screen handles both cases —
 * the verify edge function creates the auth user on first sign-in. We do
 * NOT collect a name or password here; the goal is the fastest possible
 * path from "open app" to "signed in".
 *
 * UI brief:
 *  - one calm, premium screen with three phases (phone → otp → name)
 *  - large breathing room around the input, no dense form noise
 *  - per-digit OTP boxes for clear focus + better readability
 *  - short, plain copy on each step — Arabic-first, RTL-clean
 */
export default function LoginOtpScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';

  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'phone' | 'otp' | 'name'>('phone');
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [expiresIn, setExpiresIn] = useState(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const hiddenOtpRef = useRef<TextInput>(null);
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => () => { if (tickRef.current) clearInterval(tickRef.current); }, []);

  // Cross-fade content on step change so transitions don't feel jumpy.
  useEffect(() => {
    fadeAnim.setValue(0);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [step, fadeAnim]);

  const runShake = () => {
    shakeAnim.setValue(0);
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 1,  duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -1, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 1,  duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0,  duration: 60, useNativeDriver: true }),
    ]).start();
  };

  const startTimers = (ttl: number) => {
    setResendIn(RESEND_COOLDOWN_SECONDS);
    setExpiresIn(ttl);
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = setInterval(() => {
      setResendIn((s) => (s > 0 ? s - 1 : 0));
      setExpiresIn((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
  };

  const isPhoneValid = validatePhone(phone);
  const sentTo = normalizeSaudiPhone(phone);

  const formatMmSs = (s: number) => {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  };

  const sendCode = async () => {
    setError(null);
    if (!isPhoneValid) {
      setError(isRTL ? 'رقم الجوال غير صحيح' : 'Invalid phone number');
      runShake();
      return;
    }
    setLoading(true);
    try {
      const { expiresIn: ttl } = await sendPhoneOtp(phone, language);
      tapMedium();
      setCode('');
      setStep('otp');
      startTimers(ttl);
      // Focus the hidden input so the keypad pops immediately.
      setTimeout(() => hiddenOtpRef.current?.focus(), 50);
    } catch (e) {
      setError(getFriendlyError(e, isRTL ? 'ar' : 'en'));
      runShake();
    } finally {
      setLoading(false);
    }
  };

  const verify = async (entered: string = code) => {
    if (loading) return;
    setError(null);
    if (entered.length !== OTP_LENGTH) {
      setError(isRTL ? `الكود يجب أن يكون ${OTP_LENGTH} أرقام` : `Code must be ${OTP_LENGTH} digits`);
      runShake();
      return;
    }
    if (expiresIn <= 0) {
      setError(isRTL ? 'انتهت صلاحية الكود، اطلب كوداً جديداً' : 'Code expired, request a new one');
      runShake();
      return;
    }
    setLoading(true);
    try {
      await verifyPhoneOtp(phone, entered, language);
      success();
      // Multi-role: one account may hold several roles, so a technician or
      // courier signing in here simply enters the CUSTOMER flow of the same
      // account — no wall. We still detect a missing display name to finish
      // first-time profile setup.
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (user) {
          const { data: profile } = await supabase
            .from('users')
            .select('name')
            .eq('id', user.id)
            .maybeSingle();
          const existingName = ((profile as any)?.name ?? '').trim();
          if (!existingName) {
            setStep('name');
            setLoading(false);
            return;
          }
        }
      } catch {
        // Profile lookup failure: fall through to the customer area.
      }
      router.replace('/(customer)');
    } catch (e) {
      setError(getFriendlyError(e, isRTL ? 'ar' : 'en'));
      runShake();
    } finally {
      setLoading(false);
    }
  };

  const saveName = async () => {
    setError(null);
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError(isRTL ? 'الرجاء إدخال اسمك' : 'Please enter your name');
      runShake();
      return;
    }
    setLoading(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const { error: saveError } = await supabase
          .from('users')
          .update({ name: trimmed })
          .eq('id', user.id);
        if (saveError) throw saveError;
      }
      success();
      router.replace('/(customer)');
    } catch (e) {
      setError(getFriendlyError(e, isRTL ? 'ar' : 'en'));
      runShake();
    } finally {
      setLoading(false);
    }
  };

  const styles = createStyles(COLORS, isRTL);
  const shake = shakeAnim.interpolate({ inputRange: [-1, 1], outputRange: [-8, 8] });

  const handleBack = () => {
    setError(null);
    if (step === 'otp') {
      setStep('phone');
    } else if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/role-selection');
    }
  };


  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <ScreenHeader
        title={
          step === 'name'
            ? (isRTL ? 'إكمال الحساب' : 'Complete your account')
            : (isRTL ? 'تسجيل الدخول' : 'Sign in')
        }
        onBack={step === 'name' ? undefined : handleBack}
      />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
        <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateX: shake }] }]}>
          {step === 'phone' ? (
            <>
              <AuthIntro
                icon="cellphone"
                title={isRTL ? 'مرحباً بك في Fixate' : 'Welcome to Fixate'}
                subtitle={isRTL
                  ? `اكتب رقم جوالك ونرسل لك كوداً من ${OTP_LENGTH} أرقام.`
                  : `Enter your mobile number and we'll text you a ${OTP_LENGTH}-digit code.`}
              />

              <Text style={styles.fieldLabel}>{isRTL ? 'رقم الجوال' : 'Mobile number'}</Text>
              <View style={[styles.phoneRow, { borderColor: error ? COLORS.error : COLORS.border }]}>
                <View style={styles.dial}>
                  <Text style={styles.dialText}>+966</Text>
                </View>
                <TextInput
                  value={phone}
                  onChangeText={(v) => { setError(null); setPhone(v.replace(/[^\d+]/g, '')); }}
                  placeholder="5XXXXXXXX"
                  placeholderTextColor={COLORS.textSecondary}
                  keyboardType="phone-pad"
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={styles.phoneInput}
                  textAlign="left"
                  maxLength={13}
                  returnKeyType="send"
                  onSubmitEditing={() => isPhoneValid && !loading && sendCode()}
                />
              </View>

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <Button
                title={isRTL ? 'إرسال الكود' : 'Send code'}
                onPress={sendCode}
                disabled={!isPhoneValid}
                loading={loading}
                size="large"
                fullWidth
              />

              {/* Secondary path — email auth for customers. Phone OTP
                  above remains the primary, visually-first option. */}
              <View style={styles.dividerRow}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>{isRTL ? 'أو' : 'or'}</Text>
                <View style={styles.dividerLine} />
              </View>
              <Button
                title={isRTL ? 'متابعة بالبريد الإلكتروني' : 'Continue with email'}
                onPress={() => router.push('/email-auth')}
                variant="secondary"
                size="large"
                fullWidth
                icon={<Ionicons name="mail-outline" size={18} color={COLORS.text} />}
              />

              <Text style={styles.hint}>
                {isRTL ? 'بمتابعتك توافق على ' : 'By continuing you agree to the '}
                <Text style={styles.hintLink} accessibilityRole="link" onPress={() => router.push('/terms')}>
                  {isRTL ? 'شروط الاستخدام' : 'Terms'}
                </Text>
                {isRTL ? ' و' : ' and '}
                <Text style={styles.hintLink} accessibilityRole="link" onPress={() => router.push('/privacy')}>
                  {isRTL ? 'سياسة الخصوصية' : 'Privacy Policy'}
                </Text>
                .
              </Text>
            </>
          ) : step === 'otp' ? (
            <>
              <AuthIntro
                icon="message-text-outline"
                title={isRTL ? 'أدخل كود التحقق' : 'Enter verification code'}
                subtitle={<>
                  {isRTL ? 'أرسلناه إلى ' : 'Sent to '}
                  <Text style={styles.sentTo}>{`\u2066${sentTo}\u2069`}</Text>
                </>}
              />

              <OtpBoxes
                value={code}
                onChange={(v) => { setError(null); setCode(v); }}
                onComplete={(entered) => { void verify(entered); }}
                length={OTP_LENGTH}
                hasError={!!error}
                inputRef={hiddenOtpRef}
              />

              <View style={styles.expiryRow}>
                <MaterialCommunityIcons
                  name={expiresIn > 0 ? 'clock-outline' : 'clock-alert-outline'}
                  size={13}
                  color={expiresIn > 0 ? COLORS.textSecondary : COLORS.error}
                />
                <Text style={[styles.expiry, expiresIn === 0 && { color: COLORS.error }]}>
                  {expiresIn > 0
                    ? (isRTL ? `صالح لمدة ${formatMmSs(expiresIn)}` : `Valid for ${formatMmSs(expiresIn)}`)
                    : (isRTL ? 'انتهت صلاحية الكود' : 'Code expired')}
                </Text>
              </View>

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <Button
                title={isRTL ? 'تأكيد ودخول' : 'Verify and sign in'}
                onPress={() => verify()}
                disabled={code.length !== OTP_LENGTH || expiresIn <= 0}
                loading={loading}
                size="large"
                fullWidth
              />

              {resendIn > 0 ? (
                <View style={styles.resendRow}>
                  <Text style={styles.resendDisabled}>
                    {isRTL ? `إعادة الإرسال خلال ${resendIn} ث` : `Resend in ${resendIn}s`}
                  </Text>
                </View>
              ) : (
                <TouchableOpacity
                  onPress={sendCode}
                  disabled={loading}
                  style={styles.resendBtn}
                  accessibilityRole="button"
                >
                  <Ionicons name="refresh" size={14} color={COLORS.primary} />
                  <Text style={styles.resend}>
                    {isRTL ? 'إعادة إرسال الكود' : 'Resend code'}
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={() => { setError(null); setStep('phone'); }}
                style={styles.resendBtn}
                accessibilityRole="button"
              >
                <Text style={{ color: COLORS.textSecondary, fontSize: 14, fontWeight: '600' }}>
                  {isRTL ? 'تغيير الرقم' : 'Change number'}
                </Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <AuthIntro
                icon="account-outline"
                title={isRTL ? 'ما اسمك؟' : "What's your name?"}
                subtitle={isRTL ? 'خطوة أخيرة لإكمال حسابك' : 'One last step to set up your account'}
              />

              <Text style={styles.fieldLabel}>{isRTL ? 'الاسم الكامل' : 'Full name'}</Text>
              <View style={[styles.phoneRow, { borderColor: error ? COLORS.error : COLORS.border }]}>
                <TextInput
                  value={name}
                  onChangeText={(v) => { setError(null); setName(v); }}
                  placeholder={isRTL ? 'اكتب اسمك هنا' : 'Type your name'}
                  placeholderTextColor={COLORS.textSecondary}
                  autoCapitalize="words"
                  style={[styles.phoneInput, { paddingHorizontal: 14 }]}
                  textAlign={isRTL ? 'right' : 'left'}
                  autoFocus
                  maxLength={60}
                  returnKeyType="done"
                  onSubmitEditing={() => name.trim().length >= 2 && !loading && saveName()}
                />
              </View>

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <Button
                title={isRTL ? 'متابعة' : 'Continue'}
                onPress={saveName}
                disabled={name.trim().length < 2}
                loading={loading}
                size="large"
                fullWidth
              />
            </>
          )}
        </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (C: any, isRTL: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.background },
    content: { flex: 1, paddingHorizontal: SPACING.md, paddingTop: SPACING.md, gap: 12 },
    sentTo: { color: C.text, fontWeight: '700' },
    fieldLabel: {
      color: C.textSecondary,
      fontWeight: '600',
      fontSize: 14,
      marginTop: 8,
      textAlign: isRTL ? 'right' : 'left',
    },
    // Phone numbers read left to right in both languages.
    phoneRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderRadius: BORDER_RADIUS.lg,
      overflow: 'hidden',
      backgroundColor: C.card,
    },
    dial: {
      paddingHorizontal: 14,
      paddingVertical: 16,
      alignSelf: 'stretch',
      justifyContent: 'center',
      borderRightWidth: 1,
      borderColor: C.border,
    },
    dialText: { fontSize: 16, fontWeight: '700', color: C.text },
    phoneInput: { flex: 1, padding: 16, fontSize: 16, color: C.text },

    expiryRow: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      marginTop: 4,
    },
    expiry: { color: C.textSecondary, fontSize: 12, fontWeight: '600' },

    resendRow: { alignItems: 'center', marginTop: 6 },
    resendDisabled: { color: C.textSecondary, fontSize: 13 },
    resendBtn: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 8,
      marginTop: 2,
    },
    resend: { color: C.primary, fontWeight: '700', fontSize: 14 },

    errorText: {
      color: C.error,
      fontSize: 13,
      fontWeight: '600',
      textAlign: isRTL ? 'right' : 'left',
      writingDirection: isRTL ? 'rtl' : 'ltr',
      marginTop: 2,
    },

    hintLink: { color: C.primary, fontSize: 13, fontWeight: '700' },
    hint: {
      color: C.textSecondary,
      fontSize: 13,
      textAlign: 'center',
      writingDirection: isRTL ? 'rtl' : 'ltr',
      lineHeight: 22,
      marginTop: 6,
    },

    dividerRow: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: 10,
      marginTop: 18,
      marginBottom: 12,
    },
    dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: C.border },
    dividerText: { color: C.textSecondary, fontSize: 12, fontWeight: '700' },
  });

// Re-export so legacy callers that imported the constant directly still build.
export { OTP_TTL_SECONDS };
