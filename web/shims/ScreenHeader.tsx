import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { usePathname } from 'expo-router';
import { useApp } from '../../contexts/AppContext';
import { getColors } from '../../constants/theme';
import { AnimatedBackButton } from '../../components/AnimatedBackButton';
import type PhoneScreenHeader from '../../components/ui/ScreenHeader';
import { ADMIN_NAV } from '../adminNav';

const MENU_PATHS = new Set(ADMIN_NAV.flatMap((g) => g.items.map((i) => i.path)));

/** Page title of the computer version. Pages in the menu need no back button. */
export default function ScreenHeader({ title, subtitle, onBack, right, style }: React.ComponentProps<typeof PhoneScreenHeader>) {
  const { language, isDark } = useApp();
  const pathname = usePathname();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const showBack = !!onBack && !MENU_PATHS.has(pathname);

  return (
    <View style={[styles.row, { flexDirection: isRTL ? 'row-reverse' : 'row' }, style]}>
      {showBack && (
        <AnimatedBackButton
          onPress={onBack}
          color={C.text}
          backgroundColor={C.card}
          size={44}
          rtl
          accessibilityLabel={isRTL ? 'رجوع' : 'Back'}
        />
      )}
      <View style={styles.text}>
        <Text accessibilityRole="header" numberOfLines={1} style={[styles.title, { color: C.text }]}>{title}</Text>
        {!!subtitle && <Text numberOfLines={1} style={[styles.subtitle, { color: C.textSecondary }]}>{subtitle}</Text>}
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { alignItems: 'center', gap: 16, paddingHorizontal: 16, paddingTop: 20, paddingBottom: 12, minHeight: 84 },
  text: { flex: 1 },
  title: { fontSize: 26, lineHeight: 38, fontWeight: '700' },
  subtitle: { fontSize: 14, lineHeight: 22 },
});
