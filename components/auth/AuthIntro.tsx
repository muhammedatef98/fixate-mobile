import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors, SPACING } from '../../constants/theme';
import { getTextAlign, getWritingDirection } from '../../utils/rtl';

interface AuthIntroProps {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  title: string;
  subtitle?: React.ReactNode;
}

/** Icon, title and one line of help at the top of every sign-in step. */
export default function AuthIntro({ icon, title, subtitle }: AuthIntroProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const direction = { textAlign: getTextAlign(isRTL), writingDirection: getWritingDirection(isRTL) };

  return (
    <View style={styles.wrap}>
      <View
        style={[styles.bubble, { backgroundColor: COLORS.primarySoft, alignSelf: isRTL ? 'flex-end' : 'flex-start' }]}
      >
        <MaterialCommunityIcons name={icon} size={28} color={COLORS.primary} />
      </View>
      <Text style={[styles.title, direction, { color: COLORS.text }]}>{title}</Text>
      {!!subtitle && <Text style={[styles.subtitle, direction, { color: COLORS.textSecondary }]}>{subtitle}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: SPACING.sm },
  bubble: { width: 60, height: 60, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: SPACING.md },
  title: { fontSize: 26, lineHeight: 40, fontWeight: '700' },
  subtitle: { fontSize: 15, lineHeight: 24, marginTop: 2 },
});
