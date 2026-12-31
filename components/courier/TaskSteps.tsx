import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import type { DeliveryTaskStatus } from '../../services/courierService';

const STEPS: { status: DeliveryTaskStatus; ar: string; en: string }[] = [
  { status: 'accepted', ar: 'القبول', en: 'Accepted' },
  { status: 'picked_up', ar: 'الاستلام', en: 'Picked up' },
  { status: 'delivered', ar: 'التسليم', en: 'Delivered' },
  { status: 'completed', ar: 'الاكتمال', en: 'Completed' },
];

/** Labelled delivery progress, drawn in white for use inside CourierHero. */
export default function TaskSteps({ status }: { status: DeliveryTaskStatus }) {
  const { language } = useApp();
  const isRTL = language === 'ar';
  const current = STEPS.findIndex((s) => s.status === status);

  return (
    <View style={[styles.row, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
      {STEPS.map((step, i) => {
        const isReached = i <= current;
        return (
          <View key={step.status} style={styles.step}>
            {i > 0 && (
              <View
                style={[
                  styles.line,
                  isRTL ? styles.lineRtl : styles.lineLtr,
                  { backgroundColor: isReached ? '#fff' : '#ffffff40' },
                ]}
              />
            )}
            <View style={[styles.dot, isReached ? styles.dotReached : styles.dotPending]}>
              {isReached && <MaterialCommunityIcons name="check" size={13} color="#059669" />}
            </View>
            <Text style={[styles.label, { opacity: isReached ? 1 : 0.75 }]} numberOfLines={1}>
              {isRTL ? step.ar : step.en}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { marginTop: 20 },
  step: { flex: 1, alignItems: 'center', gap: 6 },
  // Joins this dot to the previous one, leaving a small gap around each.
  line: { position: 'absolute', top: 10, height: 2, width: '100%', transform: [{ scaleX: 0.62 }] },
  lineLtr: { right: '50%' },
  lineRtl: { left: '50%' },
  dot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  dotReached: { backgroundColor: '#fff' },
  dotPending: { borderWidth: 2, borderColor: '#ffffff66' },
  label: { color: '#fff', fontSize: 11.5, fontWeight: '600' },
});
