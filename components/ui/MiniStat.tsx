import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors, getShadows, BORDER_RADIUS } from '../../constants/theme';

interface MiniStatProps {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  color: string;
  label: string;
  value: React.ReactNode;
}

/** Compact figure tile, sized for three in a row. */
export default function MiniStat({ icon, color, label, value }: MiniStatProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const alignItems = language === 'ar' ? 'flex-end' : 'flex-start';

  return (
    <View
      style={[styles.tile, { alignItems, backgroundColor: COLORS.card, borderColor: COLORS.border }, getShadows(isDark).small]}
    >
      <View style={[styles.icon, { backgroundColor: color + '18' }]}>
        <MaterialCommunityIcons name={icon} size={18} color={color} />
      </View>
      <Text style={[styles.value, { color: COLORS.text }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={[styles.label, { color: COLORS.textSecondary }]} numberOfLines={1} adjustsFontSizeToFit>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, borderRadius: BORDER_RADIUS.lg, borderWidth: 1, padding: 14, gap: 4 },
  icon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  value: { fontSize: 20, lineHeight: 30, fontWeight: '700' },
  label: { fontSize: 12, fontWeight: '500' },
});
