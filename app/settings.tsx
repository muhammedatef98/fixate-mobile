import React from 'react';
import { View, Text, StyleSheet, SafeAreaView, StatusBar, ScrollView, Switch } from 'react-native';
import { useRouter } from 'expo-router';
import appConfig from '../app.json';
import { safeBack } from '../utils/navigation';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { tapLight } from '../utils/haptics';
import { getColors, SPACING } from '../constants/theme';
import { useIsAdmin } from '../hooks/useAdminGuard';
import IntlogyCredit from '../components/IntlogyCredit';
import ScreenHeader from '../components/ui/ScreenHeader';
import LanguageToggle from '../components/ui/LanguageToggle';
import { ListGroup, ListRow } from '../components/ui/ListGroup';
import { realEmail } from '../utils/realEmail';

export default function SettingsScreen() {
  const router = useRouter();
  const { language, setLanguage, isDark, toggleTheme } = useApp();
  const { user, userProfile } = useAuth();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  // Admin entry is gated on the JWT app_metadata.is_admin claim
  // (server-controlled). useIsAdmin reads that claim and reports a
  // single boolean — never trusts client-mutable user_metadata.
  const { isAdmin } = useIsAdmin();

  const appVersion = (appConfig as any).expo?.version ?? '1.0.0';

  const handleResetPassword = () => {
    // Use the in-app OTP-based reset flow (forgot-password screen).
    // The email-link flow needed Supabase project SMTP, which isn't
    // configured. The OTP flow uses our send-otp Edge Function and works.
    router.push({
      pathname: '/forgot-password',
      params: { email: realEmail(user?.email) },
    } as any);
  };

  const handleDeleteAccount = () => {
    router.push('/(customer)/delete-account');
  };

  const styles = createStyles(COLORS, isRTL);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <ScreenHeader title={isRTL ? 'الإعدادات' : 'Settings'} onBack={() => safeBack('/(customer)')} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
        {/* Only for users with admin access. */}
        {isAdmin && (
          <ListGroup title={isRTL ? 'الإدارة' : 'Admin'}>
          <ListRow
            icon="shield-star-outline"
            label={isRTL ? 'لوحة الإدارة' : 'Admin panel'}
            caption={isRTL ? 'فنيين، دعم، إحصائيات وأكثر' : 'Verifications, support inbox, stats'}
            onPress={() => { tapLight(); router.push('/admin'); }}
          />
          <ListRow
            icon="clipboard-check-outline"
            label={isRTL ? 'مراجعة طلبات الفنيين' : 'Technician verifications'}
            onPress={() => { tapLight(); router.push('/admin-verifications'); }}
          />
          </ListGroup>
        )}

        <ListGroup title={isRTL ? 'العامة' : 'General'}>
          <ListRow
            icon="translate"
            label={isRTL ? 'اللغة' : 'Language'}
            trailing={<LanguageToggle />}
          />
          <ListRow
            icon={isDark ? 'weather-night' : 'white-balance-sunny'}
            label={isRTL ? 'الوضع الداكن' : 'Dark mode'}
            trailing={
              <Switch
                value={isDark}
                onValueChange={toggleTheme}
                style={{ alignSelf: 'center' }}
                trackColor={{ false: COLORS.border, true: COLORS.primary }}
                thumbColor="#fff"
                accessibilityLabel={isRTL ? 'تبديل الوضع الداكن' : 'Toggle dark mode'}
              />
            }
          />
          <ListRow
            icon="bell-outline"
            label={isRTL ? 'إعدادات الإشعارات' : 'Notification preferences'}
            onPress={() => router.push('/notifications-settings')}
          />
          {/* Multi-role: the same account can also work as a technician or
              courier — the role hub shows where they stand in each role. */}
          <ListRow
            icon="swap-horizontal"
            label={isRTL ? 'تبديل الدور' : 'Switch role'}
            caption={isRTL ? 'عميل، فني أو مندوب بنفس الحساب' : 'Customer, technician or courier, one account'}
            onPress={() => router.replace('/role-selection')}
          />
        </ListGroup>

        <ListGroup title={isRTL ? 'الحساب' : 'Account'}>
          <ListRow
            icon="account-outline"
            label={isRTL ? 'تعديل الملف الشخصي' : 'Edit profile'}
            onPress={() => router.push('/edit-profile')}
          />
          {/* Phone sign-ups have no email, so there is no password to reset. */}
          {!!realEmail(user?.email) && (
            <ListRow
              icon="lock-outline"
              label={isRTL ? 'إعادة تعيين كلمة المرور' : 'Reset password'}
              onPress={handleResetPassword}
            />
          )}
          <ListRow
            icon="account-remove-outline"
            label={isRTL ? 'حذف الحساب' : 'Delete account'}
            danger
            onPress={handleDeleteAccount}
          />
        </ListGroup>

        <ListGroup title={isRTL ? 'حول التطبيق' : 'About'}>
          <ListRow
            icon="file-document-outline"
            label={isRTL ? 'الشروط والأحكام' : 'Terms of service'}
            onPress={() => router.push('/terms')}
          />
          <ListRow
            icon="shield-check-outline"
            label={isRTL ? 'سياسة الخصوصية' : 'Privacy policy'}
            onPress={() => router.push('/privacy')}
          />
          <ListRow
            icon="help-circle-outline"
            label={isRTL ? 'تواصل معنا' : 'Contact us'}
            onPress={() => router.push('/contact')}
          />
        </ListGroup>

        <View style={styles.versionRow}>
          <Text style={styles.versionText}>
            {isRTL ? 'إصدار التطبيق' : 'App version'}: {appVersion}
          </Text>
          <IntlogyCredit isDark={isDark} style={{ marginTop: 8 }} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (C: any, isRTL: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.background },
    content: { padding: SPACING.md, paddingBottom: SPACING.xl, gap: SPACING.lg },
    versionRow: { alignItems: 'center', marginTop: SPACING.xl, paddingBottom: SPACING.lg },
    versionText: { color: C.textSecondary, fontSize: 12 },
  });
