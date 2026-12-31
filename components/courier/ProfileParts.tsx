import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors, getShadows, BORDER_RADIUS } from '../../constants/theme';

/** One figure on the courier's performance grid. */
export function StatTile({
  icon,
  color,
  value,
  label,
  hint,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  color: string;
  value: React.ReactNode;
  label: string;
  hint: string;
}) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  const isRTL = language === 'ar';

  return (
    <View style={[styles.statTile, { backgroundColor: COLORS.card, borderColor: COLORS.border }, SHADOWS.small]}>
      <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ color: COLORS.text, fontSize: 24, fontWeight: '700', flexShrink: 1, writingDirection: isRTL ? 'rtl' : 'ltr' }} numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </Text>
        <View style={[styles.statIcon, { backgroundColor: color + '18' }]}>
          <MaterialCommunityIcons name={icon} size={19} color={color} />
        </View>
      </View>
      <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: '600', marginTop: 8, textAlign: isRTL ? 'right' : 'left' }}>
        {label}
      </Text>
      <Text style={{ color: COLORS.textSecondary, fontSize: 11.5, marginTop: 1, textAlign: isRTL ? 'right' : 'left' }} numberOfLines={1}>
        {hint}
      </Text>
    </View>
  );
}

/** One line of the settings list; `trailing` replaces the default chevron. */
export function SettingRow({
  icon,
  label,
  onPress,
  danger = false,
  isLast = false,
  trailing,
}: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  label: string;
  onPress?: () => void;
  danger?: boolean;
  isLast?: boolean;
  trailing?: React.ReactNode;
}) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const tint = danger ? COLORS.error : COLORS.primary;
  const rowStyle = [
    styles.actionRow,
    { flexDirection: isRTL ? ('row-reverse' as const) : ('row' as const), borderBottomColor: COLORS.border },
    isLast && styles.actionRowLast,
  ];
  const content = (
    <>
      <View style={[styles.rowIcon, { backgroundColor: tint + '14' }]}>
        <MaterialCommunityIcons name={icon} size={18} color={tint} />
      </View>
      <Text style={[styles.actionText, { color: danger ? COLORS.error : COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}>
        {label}
      </Text>
      {trailing ??
        (!danger && (
          <MaterialCommunityIcons name={isRTL ? 'chevron-left' : 'chevron-right'} size={22} color={COLORS.textLight} />
        ))}
    </>
  );

  // A row that only holds a switch must not be a touchable: it would swallow the
  // switch and read as one disabled button to a screen reader.
  if (!onPress) return <View style={rowStyle}>{content}</View>;

  return (
    <TouchableOpacity style={rowStyle} onPress={onPress} accessibilityRole="button">
      {content}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  // Two per row: four across left no room for the labels.
  statTile: { flexGrow: 1, flexBasis: '45%', borderRadius: BORDER_RADIUS.xl, borderWidth: 1, padding: 16 },
  statIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  actionRow: {
    alignItems: 'center',
    gap: 12,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  actionRowLast: { borderBottomWidth: 0, marginBottom: -8 },
  actionText: { fontSize: 15, fontWeight: '600', flex: 1 },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
