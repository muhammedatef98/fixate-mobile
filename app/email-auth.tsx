import React, { useEffect, useRef, useState } from 'react';
import {
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  KeyboardAvoidingView,
  Platform,
  Animated,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useApp } from '../contexts/AppContext';
import { getColors, SPACING } from '../constants/theme';
import { validateEmail, validatePassword, validateName, getPasswordChecks } from '../utils/validation';
import PasswordRequirements from '../components/PasswordRequirements';
import { tapMedium, success } from '../utils/haptics';
import {
  signUpWithPhoneOrEmail,
  loginWithPhoneOrEmail,
} from '../services/authService';
import { sendOtp, verifyOtp } from '../services/customOtpService';
import { getFriendlyError } from '../utils/errorMessages';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import AuthIntro from '../components/auth/AuthIntro';
import OtpBoxes from '../components/auth/OtpBoxes';
import PasswordField from '../components/auth/PasswordField';
import ScreenHeader from '../components/ui/ScreenHeader';
import SegmentedTabs from '../components/ui/SegmentedTabs';

/**
 * Secondary auth path: email-based login/signup for customers only.
 *
 * Phone OTP via Authentica remains the primary path (app/login-otp.tsx).
 * This screen is reachable through the "Continue with email" link on the
 * phone screen. Technician auth is unchanged — see app/technician-auth.tsx.
 *
 * Two top-level modes:
 *   - 'code'     → Supabase-side email OTP (send-otp / verify-otp edge fns)
 *   - 'password' → email + password, with a link to switch sign-in / sign-up
 *
 * Signup role is pinned to 'customer' (the signup edge function honours
 * handle_new_user's whitelist, M-3). Multi-role: any existing account —
 * including technicians and couriers — may sign in here and use the
 * customer flow of the same account.
 */

const OTP_LENGTH = 6;
const OTP_TTL_SECONDS = 10 * 60;
const RESEND_COOLDOWN_SECONDS = 60;

type Mode = 'code' | 'password';
type PwSub = 'signin' | 'signup';
type CodeStep = 'email' | 'otp';

export default function EmailAuthScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';

  // Layout state
  const [mode, setMode]     = useState<Mode>('code');
  const [pwSub, setPwSub]   = useState<PwSub>('signin');
  const [codeStep, setCodeStep] = useState<CodeStep>('email');

  // Field state — shared across modes where reasonable.
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [name, setName]         = useState('');
  const [code, setCode]         = useState('');
  const [pwFocused, setPwFocused] = useState(false);

  // Live password validity (sign-up only) for inline success state.
  const pwChecks = getPasswordChecks(password);
  const pwAllValid = Object.values(pwChecks).every(Boolean);

  // UI state
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const [expiresIn, setExpiresIn] = useState(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const shakeAnim = useRef(new Animated.Value(0)).current;
  const hiddenOtpRef = useRef<TextInput>(null);

  useEffect(() => () => { if (tickRef.current) clearInterval(tickRef.current); }, []);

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

  const formatMmSs = (s: number) => {
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${String(r).padStart(2, '0')}`;
  };

  // Multi-role: one account may hold several roles, so a technician or
  // courier signing in from the email path simply enters the CUSTOMER flow of
  // the same account — no wall. BlockedScreen still handles suspended accounts.
  const finishAndRouteCustomer = async () => {
    success();
    router.replace('/(customer)');
  };

  // ─── Email OTP flow ───────────────────────────────────────────────────
  const sendCodeEmail = async () => {
    setError(null);
    if (!validateEmail(email)) {
      setError(isRTL ? 'البريد الإلكتروني غير صحيح' : 'Invalid email address');
      runShake();
      return;
    }
    setLoading(true);
    try {
      await sendOtp(email.trim().toLowerCase(), 'login', language);
      tapMedium();
      setCode('');
      setCodeStep('otp');
      startTimers(OTP_TTL_SECONDS);
      setTimeout(() => hiddenOtpRef.current?.focus(), 50);
    } catch (e: any) {
      setError(getFriendlyError(e, language));
      runShake();
    } finally {
      setLoading(false);
    }
  };

  const verifyCodeEmail = async (entered: string = code) => {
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
      await verifyOtp(email.trim().toLowerCase(), entered, 'login');
      await finishAndRouteCustomer();
    } catch (e: any) {
      setError(getFriendlyError(e, language));
      runShake();
    } finally {
      setLoading(false);
    }
  };

  // ─── Email + password flow ────────────────────────────────────────────
  const submitPassword = async () => {
    setError(null);
    if (!validateEmail(email)) {
      setError(isRTL ? 'البريد الإلكتروني غير صحيح' : 'Invalid email address');
      runShake();
      return;
    }
    if (pwSub === 'signin') {
      if (!password) {
        setError(isRTL ? 'كلمة المرور مطلوبة' : 'Password is required');
        runShake();
        return;
      }
      setLoading(true);
      try {
        await loginWithPhoneOrEmail({ email: email.trim().toLowerCase(), password });
        await finishAndRouteCustomer();
      } catch (e: any) {
        setError(getFriendlyError(e, language));
        runShake();
      } finally {
        setLoading(false);
      }
      return;
    }

    // sign up
    const nameCheck = validateName(name);
    if (!nameCheck.valid) {
      setError(nameCheck.message);
      runShake();
      return;
    }
    const passCheck = validatePassword(password);
    if (!passCheck.isValid) {
      setError(passCheck.errors[0] ?? (isRTL ? 'كلمة المرور ضعيفة' : 'Weak password'));
      runShake();
      return;
    }
    setLoading(true);
    try {
      // Role is pinned to 'customer'. signup edge function and the
      // handle_new_user trigger both whitelist roles, so a tampered
      // client value still resolves to 'customer'.
      await signUpWithPhoneOrEmail({
        email: email.trim().toLowerCase(),
        password,
        name: name.trim(),
        role: 'customer',
      });
      await finishAndRouteCustomer();
    } catch (e: any) {
      setError(getFriendlyError(e, language));
      runShake();
    } finally {
      setLoading(false);
    }
  };

  const goBackFromOtp = () => {
    setError(null);
    setCode('');
    setCodeStep('email');
  };

  const styles = createStyles(COLORS, isRTL);
  const shake = shakeAnim.interpolate({ inputRange: [-1, 1], outputRange: [-8, 8] });

  const emailField = (
    <Input
      label={isRTL ? 'البريد الإلكتروني' : 'Email'}
      value={email}
      onChangeText={(v) => { setError(null); setEmail(v); }}
      placeholder="name@example.com"
      keyboardType="email-address"
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType={mode === 'code' ? 'send' : 'next'}
      onSubmitEditing={() => mode === 'code' && !loading && sendCodeEmail()}
    />
  );

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      {/* Header */}
      <ScreenHeader
        title={isRTL ? 'الدخول بالبريد' : 'Sign in with email'}
        onBack={() => {
            if (mode === 'code' && codeStep === 'otp') {
              goBackFromOtp();
              return;
            }
            if (router.canGoBack()) router.back();
            else router.replace('/login-otp');
          }}
      />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
        <Animated.View style={[styles.content, { transform: [{ translateX: shake }] }]}>
          {/* Mode segmented selector — hidden on the OTP digit step. */}
          {codeStep === 'email' && (
            <SegmentedTabs
              tabs={[
                { key: 'code', label: isRTL ? 'كود تحقّق' : 'Code' },
                { key: 'password', label: isRTL ? 'كلمة مرور' : 'Password' },
              ]}
              value={mode}
              onChange={(m) => { setMode(m); setError(null); }}
              style={{ marginBottom: 8 }}
            />
          )}

          {/* CODE MODE */}
          {mode === 'code' && codeStep === 'email' && (
            <>
              <AuthIntro
                icon="email-outline"
                title={isRTL ? 'دخول سريع بكود' : 'Quick sign-in with a code'}
                subtitle={isRTL
                  ? `نرسل لك كوداً من ${OTP_LENGTH} أرقام على بريدك.`
                  : `We'll email you a ${OTP_LENGTH}-digit code.`}
              />

              {emailField}

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <Button
                title={isRTL ? 'إرسال الكود' : 'Send code'}
                onPress={sendCodeEmail}
                disabled={!email}
                loading={loading}
                size="large"
                fullWidth
              />
            </>
          )}

          {mode === 'code' && codeStep === 'otp' && (
            <>
              <AuthIntro
                icon="message-text-outline"
                title={isRTL ? 'أدخل كود التحقّق' : 'Enter the code'}
                subtitle={<>
                  {isRTL ? 'أرسلناه إلى ' : 'Sent to '}
                  <Text style={styles.sentTo}>{`\u2066${email}\u2069`}</Text>
                </>}
              />

              <OtpBoxes
                value={code}
                onChange={(v) => { setError(null); setCode(v); }}
                onComplete={(entered) => { void verifyCodeEmail(entered); }}
                length={OTP_LENGTH}
                hasError={!!error}
                inputRef={hiddenOtpRef}
              />

              <Text style={styles.expiry}>
                {expiresIn > 0
                  ? (isRTL ? `صالح لمدة ${formatMmSs(expiresIn)}` : `Valid for ${formatMmSs(expiresIn)}`)
                  : (isRTL ? 'انتهت صلاحية الكود' : 'Code expired')}
              </Text>

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <Button
                title={isRTL ? 'تأكيد ودخول' : 'Verify and sign in'}
                onPress={() => verifyCodeEmail()}
                disabled={code.length !== OTP_LENGTH || expiresIn <= 0}
                loading={loading}
                size="large"
                fullWidth
              />

              {resendIn > 0 ? (
                <Text style={styles.resendDisabled}>
                  {isRTL ? `إعادة الإرسال خلال ${resendIn} ث` : `Resend in ${resendIn}s`}
                </Text>
              ) : (
                <TouchableOpacity onPress={sendCodeEmail} disabled={loading}>
                  <Text style={[styles.resend, { color: COLORS.primary }]}>
                    {isRTL ? 'إعادة إرسال الكود' : 'Resend code'}
                  </Text>
                </TouchableOpacity>
              )}
            </>
          )}

          {/* PASSWORD MODE */}
          {mode === 'password' && (
            <>
              <AuthIntro
                icon="lock-outline"
                title={pwSub === 'signin'
                  ? (isRTL ? 'مرحباً بعودتك' : 'Welcome back')
                  : (isRTL ? 'إنشاء حساب' : 'Create account')}
                subtitle={pwSub === 'signin'
                  ? (isRTL ? 'ادخل ببريدك وكلمة المرور.' : 'Sign in with your email and password.')
                  : (isRTL ? 'اكتب بياناتك لإنشاء حساب جديد.' : 'Fill in your details to get started.')}
              />

              {pwSub === 'signup' && (
                <Input
                  label={isRTL ? 'الاسم' : 'Name'}
                  value={name}
                  onChangeText={(v) => { setError(null); setName(v); }}
                  placeholder={isRTL ? 'اكتب اسمك الكامل' : 'Your full name'}
                  autoCapitalize="words"
                  returnKeyType="next"
                />
              )}

              {emailField}

              <PasswordField
                value={password}
                onChangeText={(v) => { setError(null); setPassword(v); }}
                onFocus={() => setPwFocused(true)}
                onBlur={() => setPwFocused(false)}
                isValid={pwSub === 'signup' && password.length > 0 && pwAllValid}
                returnKeyType={pwSub === 'signin' ? 'send' : 'done'}
                onSubmitEditing={() => !loading && submitPassword()}
              />

              {/* Live, always-visible requirements while creating an account. */}
              {pwSub === 'signup' && (
                <PasswordRequirements
                  password={password}
                  isRTL={isRTL}
                  COLORS={COLORS}
                  visible={pwFocused || password.length > 0}
                />
              )}

              {error ? <Text style={styles.errorText}>{error}</Text> : null}

              <Button
                title={pwSub === 'signin' ? (isRTL ? 'دخول' : 'Sign in') : (isRTL ? 'إنشاء حساب' : 'Create account')}
                onPress={submitPassword}
                loading={loading}
                size="large"
                fullWidth
              />

              {pwSub === 'signin' && (
                <TouchableOpacity
                  onPress={() => router.push('/forgot-password')}
                  accessibilityRole="button"
                  style={styles.linkRow}
                >
                  <Text style={styles.link}>{isRTL ? 'نسيت كلمة المرور؟' : 'Forgot password?'}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={() => { setPwSub(pwSub === 'signin' ? 'signup' : 'signin'); setError(null); }}
                accessibilityRole="button"
                style={styles.linkRow}
              >
                <Text style={styles.linkHint}>
                  {pwSub === 'signin'
                    ? (isRTL ? 'ليس لديك حساب؟ ' : 'New here? ')
                    : (isRTL ? 'لديك حساب؟ ' : 'Already have an account? ')}
                  <Text style={styles.link}>
                    {pwSub === 'signin'
                      ? (isRTL ? 'أنشئ حساباً' : 'Create an account')
                      : (isRTL ? 'سجّل الدخول' : 'Sign in')}
                  </Text>
                </Text>
              </TouchableOpacity>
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
    content: { flex: 1, paddingHorizontal: SPACING.md, paddingTop: SPACING.sm, gap: 14 },
    sentTo: { color: C.text, fontWeight: '700' },
    linkRow: { minHeight: 40, alignItems: 'center', justifyContent: 'center' },
    linkHint: { color: C.textSecondary, fontSize: 14, writingDirection: isRTL ? 'rtl' : 'ltr' },
    link: { color: C.primary, fontSize: 14, fontWeight: '700' },

    expiry: { color: C.textSecondary, fontSize: 12, fontWeight: '600', textAlign: 'center', marginTop: 4 },

    resend: { fontWeight: '700', fontSize: 14, textAlign: 'center', marginTop: 6 },
    resendDisabled: { color: C.textSecondary, fontSize: 13, textAlign: 'center', marginTop: 6 },

    errorText: {
      color: C.error,
      fontSize: 13,
      fontWeight: '600',
      textAlign: isRTL ? 'right' : 'left',
      writingDirection: isRTL ? 'rtl' : 'ltr',
      marginTop: 2,
    },
  });
