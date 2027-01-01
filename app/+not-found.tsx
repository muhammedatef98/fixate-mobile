import { useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState } from '../components/ui/EmptyState';
import { getColors } from '../constants/theme';
import { useApp } from '../contexts/AppContext';

/** Shown when a link points at a screen that doesn't exist. */
export default function NotFoundScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const isRTL = language === 'ar';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: getColors(isDark).background }]}>
      <EmptyState
        icon="map-marker-question-outline"
        title={isRTL ? 'هذه الصفحة غير موجودة' : "This page doesn't exist"}
        description={isRTL ? 'ربما تغيّر الرابط أو انتهت صلاحيته.' : 'The link may have changed or expired.'}
        actionLabel={isRTL ? 'العودة للرئيسية' : 'Back to home'}
        onAction={() => router.replace('/')}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ container: { flex: 1, justifyContent: 'center' } });
