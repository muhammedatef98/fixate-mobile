import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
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
      <Text style={{ color: COLORS.textSecondary, fontSize: 12, marginTop: 1, textAlign: isRTL ? 'right' : 'left' }} numberOfLines={1}>
        {hint}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Two per row: four across left no room for the labels.
  statTile: { flexGrow: 1, flexBasis: '45%', borderRadius: BORDER_RADIUS.xl, borderWidth: 1, padding: 16 },
  statIcon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
