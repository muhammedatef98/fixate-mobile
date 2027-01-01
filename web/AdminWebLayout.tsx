import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Redirect, Slot, usePathname } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  useFonts,
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import { AppProvider, useApp } from '../contexts/AppContext';
import { AuthProvider, useAuth } from '../contexts/AuthContext';
import { ThemeProvider } from '../contexts/ThemeContext';
import { useIsAdmin } from '../hooks/useAdminGuard';
import { usePermissions } from '../hooks/usePermissions';
import { getColors } from '../constants/theme';
import { RIYAL_FONT_BOLD, RIYAL_FONT_REGULAR } from '../components/Riyal';
import ErrorBoundary from '../components/ErrorBoundary';
import GearLoader from '../components/GearLoader';
import { EmptyState } from '../components/ui/EmptyState';
import AdminSidebar from './AdminSidebar';
import AdminSignIn from './AdminSignIn';
import SecondStepScreen from '../components/admin/SecondStepScreen';
import { isSecondStepPending } from '../services/secondStepService';
import { AlertHost, clearAlerts } from './shims/Alert';
import { mayOpen, visibleNav } from './adminNav';
import { useIdleSignOut } from './idleSession';
import { usePendingCounts } from './usePendingCounts';
import '../i18n';

/** Below this window width the menu shrinks to icons. */
const RAIL_BELOW = 1000;
const CONTENT_MAX_WIDTH = 1180;

const CSS = `
  a:focus-visible, [role=button]:focus-visible, [role=link]:focus-visible, button:focus-visible {
    outline: 2px solid #059669; outline-offset: 2px;
  }
  input, textarea { outline-color: #10B981; }
  [data-sheet] > * { background-color: transparent !important; }
`;

function Shell() {
  const { user, loading, signOut, secondStep } = useAuth();
  const { isAdmin, checking } = useIsAdmin();
  const { can, isFullAdmin } = usePermissions();
  const { language, isDark } = useApp();
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const [refreshes, setRefreshes] = useState(0);
  const [wasIdle, setWasIdle] = useState(false);
  const C = getColors(isDark);
  const isRTL = language === 'ar';

  const counts = usePendingCounts(isAdmin && !checking, isFullAdmin, pathname);
  const waiting = Object.values(counts).reduce((sum, n) => sum + n, 0);

  // Before the idle check on purpose: a stored session can be found idle in this same pass.
  useEffect(() => {
    if (user) setWasIdle(false);
    else clearAlerts();
  }, [user]);

  const onIdle = useCallback(() => {
    setWasIdle(true);
    void signOut();
  }, [signOut]);
  useIdleSignOut(!loading && !!user, onIdle);

  useEffect(() => {
    document.title = (waiting > 0 ? `(${waiting}) ` : '') + (isRTL ? 'إدارة Fixate' : 'Fixate admin');
    document.documentElement.lang = language;
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
  }, [isRTL, language, isDark, waiting]);

  if (!loading && !user) return <AdminSignIn wasIdle={wasIdle} />;

  if (user && isSecondStepPending(secondStep)) return <SecondStepScreen />;

  if (checking) {
    return (
      <View style={[styles.center, { backgroundColor: C.background }]}>
        <GearLoader size={56} />
      </View>
    );
  }

  const home = visibleNav(can)[0]?.items[0]?.path;

  if (!isAdmin || !home) {
    return (
      <View style={[styles.center, { backgroundColor: C.background }]}>
        <EmptyState
          icon="shield-lock-outline"
          title={isRTL ? 'هذا الحساب ليس حساب إدارة' : 'This is not an admin account'}
          description={isRTL ? 'سجّل الخروج وادخل بحساب له صلاحية الإدارة.' : 'Sign out and use an account with admin access.'}
          actionLabel={isRTL ? 'تسجيل الخروج' : 'Sign out'}
          onAction={() => void signOut()}
        />
      </View>
    );
  }

  if (!mayOpen(pathname, can)) return <Redirect href={home as any} />;

  return (
    <View style={[styles.shell, { backgroundColor: C.background, flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
      <AdminSidebar isRail={width < RAIL_BELOW} counts={counts} onRefresh={() => setRefreshes((n) => n + 1)} />
      <View role="main" style={styles.main}>
        <View style={styles.content}>
          <ErrorBoundary key={`${pathname}:${refreshes}`}>
            <Slot />
          </ErrorBoundary>
        </View>
      </View>
    </View>
  );
}

/** Root of the computer version: fonts, sign-in gate, menu, then the admin screen. */
export default function AdminWebLayout() {
  const [fontsReady, fontError] = useFonts({
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
    [RIYAL_FONT_REGULAR]: require('../assets/fonts/SaudiRiyal-Regular.ttf'),
    [RIYAL_FONT_BOLD]: require('../assets/fonts/SaudiRiyal-Bold.ttf'),
  });
  if (!fontsReady && !fontError) return <Text> </Text>;

  return (
    <SafeAreaProvider>
      <style>{CSS}</style>
      <AppProvider>
        <AuthProvider>
          <ThemeProvider>
            <Shell />
            <AlertHost />
          </ThemeProvider>
        </AuthProvider>
      </AppProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  shell: { flex: 1 },
  main: { flex: 1, alignItems: 'center', minWidth: 0 },
  content: { flex: 1, width: '100%', maxWidth: CONTENT_MAX_WIDTH },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
