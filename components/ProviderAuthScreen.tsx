import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
  SafeAreaView,
  ScrollView,
  StatusBar,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../contexts/AppContext';
import { supabase } from '../lib/supabase';
import { signUpWithPhoneOrEmail } from '../services/authService';
import { getFriendlyError } from '../utils/errorMessages';
import { getColors, SPACING } from '../constants/theme';
import { validatePassword, getPasswordChecks } from '../utils/validation';
import PasswordRequirements from './PasswordRequirements';
import IntlogyCredit from './IntlogyCredit';
import AuthIntro from './auth/AuthIntro';
import PasswordField from './auth/PasswordField';
import { Button } from './ui/Button';
import { Input } from './ui/Input';
import ScreenHeader from './ui/ScreenHeader';
import SegmentedTabs from './ui/SegmentedTabs';

export type ProviderFlow = 'technician' | 'courier';

interface ProviderAuthScreenProps {
  flow: ProviderFlow;
}

/**
 * Shared auth screen for the provider side of the app — the
 * "Technician & Courier Portal". Extracted from the old technician-only
 * screen so the courier role (a distinct first-class role, not a technician
 * subtype) gets its own route segment (/courier-auth) while reusing one
 * battle-tested form. Each flow enforces its own role on login and routes to
 * its own portal/onboarding, so the root-layout auth guard (which keys off
 * the route segment) always agrees with the screen's own navigation.
 */
export default function ProviderAuthScreen({ flow }: ProviderAuthScreenProps) {
  const router = useRouter();
  const { language, isDark } = useApp();
  const isRTL = language === 'ar';
  const themeColors = getColors(isDark);
  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pwFocused, setPwFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isCourier = flow === 'courier';
  const portalTarget = isCourier ? '/(courier)' : '/(technician)';
  const onboardingTarget = isCourier ? '/courier-onboarding' : '/technician-onboarding';

  // Live password validity (sign-up only) for the inline success state.
  const pwAllValid = Object.values(getPasswordChecks(password)).every(Boolean);

  const COLORS = {
    primary: themeColors.primary,
    background: themeColors.background,
    white: themeColors.card,
    text: themeColors.text,
    gray: themeColors.textSecondary,
    border: themeColors.border,
    error: themeColors.error,
  };

  const handleAuth = async () => {
    setError(null);
    if (!email || !password || (!isLogin && !name)) {
      setError(isRTL ? 'الرجاء ملء جميع الحقول' : 'Please fill all fields');
      return;
    }

    // Enforce the same password policy as the customer signup so the rule the
    // user sees (special character, etc.) is actually required to proceed.
    if (!isLogin) {
      const passCheck = validatePassword(password, isRTL ? 'ar' : 'en');
      if (!passCheck.isValid) {
        setError(passCheck.errors[0] ?? (isRTL ? 'كلمة المرور ضعيفة' : 'Weak password'));
        return;
      }
    }

    setLoading(true);
    try {
      if (isLogin) {
        const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (authError) throw authError;

        if (authData.user) {
          // Multi-role: ANY existing account may enter the provider portal.
          // The (technician)/(courier) group layout gates what happens next —
          // no role profile means it funnels the user into onboarding, an
          // unapproved profile shows the pending/rejected screen. So there is
          // no role wall here anymore; one account can hold several roles.
          router.replace(portalTarget as any);
        }
      } else {
        // Route signup through the auto-confirming Edge Function so we don't
        // depend on Supabase project SMTP being configured.
        await signUpWithPhoneOrEmail({
          email,
          password,
          name,
          phone,
          role: flow,
        });

        Alert.alert(
          isRTL ? 'تم بنجاح' : 'Success',
          isRTL
            ? 'تم إنشاء حسابك. أكمل ملفك الشخصي للموافقة.'
            : 'Account created. Complete your profile to get approved.'
        );
        router.replace(onboardingTarget as any);
      }
    } catch (e: any) {
      // Existing account trying to "sign up" again: with multi-role accounts
      // they should just SIGN IN — the same account then applies for this
      // role via onboarding. Flip to the login tab with a clear hint.
      const msg = String(e?.message ?? '').toLowerCase();
      if (!isLogin && (msg.includes('already') || msg.includes('مسجّل مسبقاً'))) {
        setIsLogin(true);
        setError(
          isRTL
            ? 'عندك حساب بالفعل بهذا البريد — سجّل الدخول به وسنكمل تسجيلك في هذا الدور.'
            : 'You already have an account with this email — sign in and we\'ll continue your registration for this role.'
        );
      } else {
        setError(getFriendlyError(e, language));
      }
    } finally {
      setLoading(false);
    }
  };

  const styles = createStyles(COLORS, isRTL);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      <ScreenHeader
        title={isCourier
          ? isRTL ? 'بوابة المناديب' : 'Courier portal'
          : isRTL ? 'بوابة الفنيين' : 'Technician portal'}
        onBack={() => (router.canGoBack() ? router.back() : router.replace('/role-selection'))}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          <SegmentedTabs
            tabs={[
              { key: 'login', label: isRTL ? 'تسجيل الدخول' : 'Sign in' },
              { key: 'signup', label: isRTL ? 'إنشاء حساب' : 'Create account' },
            ]}
            value={isLogin ? 'login' : 'signup'}
            onChange={(key) => { setIsLogin(key === 'login'); setError(null); }}
            style={styles.tabs}
          />

          <AuthIntro
            icon={isCourier ? 'moped' : 'account-wrench'}
            title={isLogin
              ? isRTL ? 'مرحباً بعودتك' : 'Welcome back'
              : isCourier
                ? isRTL ? 'انضم لفريق المناديب' : 'Join our couriers'
                : isRTL ? 'انضم لفريق الفنيين' : 'Join our technicians'}
            subtitle={isLogin
              ? isRTL ? 'سجّل الدخول لمتابعة طلباتك وأرباحك.' : 'Sign in to follow your orders and earnings.'
              : isRTL ? 'أنشئ حسابك، ثم أكمل بياناتك لنراجعها.' : 'Create your account, then complete your profile for review.'}
          />

          <View style={styles.form}>
            {!isLogin && (
              <>
                <Input
                  label={isRTL ? 'الاسم الكامل' : 'Full name'}
                  icon={<MaterialCommunityIcons name="account-outline" size={20} color={COLORS.gray} />}
                  placeholder={isRTL ? 'اكتب اسمك الكامل' : 'Your full name'}
                  value={name}
                  onChangeText={(v) => { setError(null); setName(v); }}
                />
                <Input
                  label={isRTL ? 'رقم الجوال' : 'Mobile number'}
                  icon={<MaterialCommunityIcons name="phone-outline" size={20} color={COLORS.gray} />}
                  placeholder="05XXXXXXXX"
                  value={phone}
                  onChangeText={(v) => { setError(null); setPhone(v); }}
                  keyboardType="phone-pad"
                />
              </>
            )}

            <Input
              label={isRTL ? 'البريد الإلكتروني' : 'Email'}
              icon={<MaterialCommunityIcons name="email-outline" size={20} color={COLORS.gray} />}
              placeholder="name@example.com"
              value={email}
              onChangeText={(v) => { setError(null); setEmail(v); }}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <PasswordField
              value={password}
              onChangeText={(v) => { setError(null); setPassword(v); }}
              onFocus={() => setPwFocused(true)}
              onBlur={() => setPwFocused(false)}
              isValid={!isLogin && password.length > 0 && pwAllValid}
              showIcon
            />

            {/* Live, always-visible password requirements during signup. */}
            {!isLogin && (
              <PasswordRequirements
                password={password}
                isRTL={isRTL}
                COLORS={{
                  text: COLORS.text,
                  textSecondary: COLORS.gray,
                  error: themeColors.error,
                  primary: COLORS.primary,
                  card: COLORS.white,
                  border: COLORS.border,
                }}
                visible={pwFocused || password.length > 0}
              />
            )}

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <Button
              title={isLogin ? (isRTL ? 'تسجيل الدخول' : 'Sign in') : (isRTL ? 'إنشاء حساب' : 'Create account')}
              onPress={handleAuth}
              loading={loading}
              size="large"
              fullWidth
            />

            {isLogin && (
              <View style={styles.altRow}>
                <TouchableOpacity onPress={() => router.push('/forgot-password')} accessibilityRole="button">
                  <Text style={styles.altLink}>{isRTL ? 'نسيت كلمة المرور؟' : 'Forgot password?'}</Text>
                </TouchableOpacity>
              </View>
            )}

          </View>

          {/* Brand credit as a quiet footer at the bottom of the form. */}
          <View style={{ flex: 1 }} />
          <IntlogyCredit isDark={isDark} style={{ marginTop: 28 }} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const createStyles = (COLORS: any, isRTL: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    paddingBottom: 40,
  },
  tabs: { marginBottom: SPACING.lg },
  form: {
    marginTop: SPACING.sm,
    gap: 16,
  },
  errorText: {
    color: COLORS.error,
    fontSize: 13,
    fontWeight: '600',
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
  },
  altRow: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 40,
  },
  altLink: {
    color: COLORS.primary,
    fontSize: 14,
    fontWeight: '700',
  },
});
