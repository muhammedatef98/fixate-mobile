import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useApp } from '../../contexts/AppContext';
import { getColors, SPACING } from '../../constants/theme';
import { AnimatedBackButton } from '../AnimatedBackButton';

interface ChatHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onBack: () => void;
  avatar?: React.ReactNode;
  /** Sits right after the title, e.g. a verified badge. */
  titleBadge?: React.ReactNode;
  /** Makes the avatar and title one button, e.g. to open the listing. */
  onPressTitle?: () => void;
  titleAccessibilityLabel?: string;
  right?: React.ReactNode;
}

/** Header of every conversation: back, who you are talking to, quick actions. */
export default function ChatHeader({
  title,
  subtitle,
  onBack,
  avatar,
  titleBadge,
  onPressTitle,
  titleAccessibilityLabel,
  right,
}: ChatHeaderProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const flexDirection = isRTL ? 'row-reverse' : 'row';
  const textAlign = isRTL ? 'right' : 'left';

  const person = (
    <>
      {avatar}
      <View style={styles.text}>
        <View style={[styles.titleRow, { flexDirection }]}>
          <Text numberOfLines={1} style={[styles.title, { color: COLORS.text, textAlign }]}>
            {title}
          </Text>
          {titleBadge}
        </View>
        {!!subtitle && (
          <Text numberOfLines={1} style={[styles.subtitle, { color: COLORS.textSecondary, textAlign }]}>
            {subtitle}
          </Text>
        )}
      </View>
    </>
  );

  return (
    <View style={[styles.row, { flexDirection, borderBottomColor: COLORS.border }]}>
      <AnimatedBackButton
        onPress={onBack}
        color={COLORS.text}
        backgroundColor={COLORS.card}
        size={44}
        rtl
        accessibilityLabel={isRTL ? 'رجوع' : 'Back'}
      />
      {onPressTitle ? (
        <TouchableOpacity
          style={[styles.person, { flexDirection }]}
          activeOpacity={0.7}
          onPress={onPressTitle}
          accessibilityRole="button"
          accessibilityLabel={titleAccessibilityLabel}
        >
          {person}
        </TouchableOpacity>
      ) : (
        <View style={[styles.person, { flexDirection }]}>{person}</View>
      )}
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    gap: SPACING.sm + 4,
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.sm + 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  person: { flex: 1, alignItems: 'center', gap: 10 },
  text: { flex: 1 },
  titleRow: { alignItems: 'center', gap: 4 },
  title: { fontSize: 16, lineHeight: 24, fontWeight: '700', flexShrink: 1 },
  subtitle: { fontSize: 12, lineHeight: 18 },
});
