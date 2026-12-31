import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors } from '../../constants/theme';

export interface RouteStop {
  label: string;
  name?: string | null;
  address?: string | null;
}

interface RouteTimelineProps {
  from: RouteStop;
  to: RouteStop;
  accent: string;
  /** Lines shown per address; omit for the full address. */
  addressLines?: number;
}

/** From and to of a delivery, joined by a line so the direction reads at a glance. */
export default function RouteTimeline({ from, to, accent, addressLines }: RouteTimelineProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const textAlign = isRTL ? 'right' : 'left';

  const renderStop = (stop: RouteStop, isLast: boolean) => (
    <View style={[styles.stop, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
      <View style={styles.rail}>
        <View style={[styles.marker, { backgroundColor: isLast ? accent : accent + '1F' }]}>
          <MaterialCommunityIcons
            name={isLast ? 'map-marker' : 'circle-medium'}
            size={isLast ? 14 : 18}
            color={isLast ? '#fff' : accent}
          />
        </View>
        {!isLast && <View style={[styles.connector, { backgroundColor: accent + '40' }]} />}
      </View>
      <View style={[styles.stopText, !isLast && styles.stopGap]}>
        <Text style={[styles.label, { color: COLORS.textSecondary, textAlign }]}>{stop.label}</Text>
        {!!stop.name && (
          <Text style={[styles.name, { color: COLORS.text, textAlign }]} numberOfLines={1}>
            {stop.name}
          </Text>
        )}
        {(!!stop.address || !stop.name) && (
          <Text
            style={[styles.address, { color: COLORS.textSecondary, textAlign }]}
            numberOfLines={addressLines}
          >
            {stop.address || (isRTL ? 'يُنسَّق عبر المحادثة' : 'Coordinated in chat')}
          </Text>
        )}
      </View>
    </View>
  );

  return (
    <View>
      {renderStop(from, false)}
      {renderStop(to, true)}
    </View>
  );
}

const styles = StyleSheet.create({
  stop: { gap: 12 },
  rail: { alignItems: 'center', width: 24 },
  marker: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  connector: { flex: 1, width: 2, borderRadius: 1, marginVertical: 4 },
  stopText: { flex: 1 },
  stopGap: { paddingBottom: 16 },
  label: { fontSize: 11.5, fontWeight: '600' },
  name: { fontSize: 15, fontWeight: '700', marginTop: 1 },
  address: { fontSize: 13, lineHeight: 20, marginTop: 1 },
});
