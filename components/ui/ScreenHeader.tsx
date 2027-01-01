import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useApp } from '../../contexts/AppContext';
import { getColors, SPACING } from '../../constants/theme';
import { AnimatedBackButton } from '../AnimatedBackButton';

const SIDE_SIZE = 44;

interface ScreenHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Pushed screens pass this and get a back button with a centred title. */
  onBack?: () => void;
  /** Trailing action(s), e.g. a HeaderAction. */
  right?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * The header of every screen. Tab roots (no `onBack`) get a large title on the
 * reading side; pushed screens get a round back button and a centred title.
 */
export default function ScreenHeader({ title, subtitle, onBack, right, style }: ScreenHeaderProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const isRoot = !onBack;
  const textAlign = isRoot ? (isRTL ? 'right' : 'left') : 'center';

  return (
    <View style={[styles.row, { flexDirection: isRTL ? 'row-reverse' : 'row' }, style]}>
      {onBack && (
        <View style={[styles.side, { alignItems: isRTL ? 'flex-end' : 'flex-start' }]}>
          <AnimatedBackButton
            onPress={onBack}
            color={COLORS.text}
            backgroundColor={COLORS.card}
            size={SIDE_SIZE}
            rtl
            accessibilityLabel={isRTL ? 'رجوع' : 'Back'}
          />
        </View>
      )}
      <View style={styles.center}>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[isRoot ? styles.rootTitle : styles.title, { color: COLORS.text, textAlign }]}
        >
          {title}
        </Text>
        {!!subtitle && (
          <Text numberOfLines={1} style={[styles.subtitle, { color: COLORS.textSecondary, textAlign }]}>
            {subtitle}
          </Text>
        )}
      </View>
      {(right || onBack) && (
        <View style={[styles.side, { alignItems: isRTL ? 'flex-start' : 'flex-end' }]}>{right}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.sm + 4,
    minHeight: 64,
  },
  side: { minWidth: SIDE_SIZE },
  center: { flex: 1 },
  rootTitle: { fontSize: 28, lineHeight: 40, fontWeight: '700' },
  title: { fontSize: 18, lineHeight: 28, fontWeight: '700' },
  subtitle: { fontSize: 13, lineHeight: 20 },
});
