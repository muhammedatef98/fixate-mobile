import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors, getShadows, BORDER_RADIUS } from '../../constants/theme';
import { deliveryLegLabel, localizeTaskNotes, type DeliveryTask } from '../../services/courierService';
import { formatAppDate } from '../../lib/formatDate';
import { AnimatedTouchable } from '../ui/PressableScale';
import { Riyal, formatAmount } from '../Riyal';
import RouteTimeline from './RouteTimeline';

interface DeliveryTaskCardProps {
  task: DeliveryTask;
  /** 'available' renders the Accept CTA; 'mine' opens the task. */
  mode: 'available' | 'mine';
  onAccept?: (task: DeliveryTask) => void;
  onOpen?: (task: DeliveryTask) => void;
  /** id of the task currently being accepted — disables CTAs during the race. */
  acceptingId?: string | null;
}

/**
 * One delivery-task card, shared by the Available pool and My Tasks. Open and
 * active tasks show the full route and one main action; finished ones collapse
 * to a single row, so history stays easy to scan.
 */
export default function DeliveryTaskCard({
  task,
  mode,
  onAccept,
  onOpen,
  acceptingId = null,
}: DeliveryTaskCardProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  const isRTL = language === 'ar';
  const row = isRTL ? 'row-reverse' : 'row';
  const textAlign = isRTL ? 'right' : 'left';

  // Available tasks expand on tap so the courier can read the full route and
  // notes BEFORE committing to Accept.
  const [expanded, setExpanded] = useState(false);

  const isPickupLeg = task.task_type === 'pickup';
  // Return legs get their own colour so the two directions are never confused.
  const accent = isPickupLeg ? COLORS.primary : COLORS.purple;
  const legIcon = isPickupLeg ? 'package-up' : 'package-down';
  const legLabel = isPickupLeg
    ? isRTL ? 'مهمة استلام' : 'Pickup task'
    : isRTL ? 'مهمة إعادة' : 'Return task';
  const isDone = task.status === 'completed' || task.status === 'cancelled';
  const fee = Number(task.courier_fee ?? 0);
  const cardStyle = [
    styles.card,
    { backgroundColor: COLORS.card, borderColor: COLORS.border },
    SHADOWS.small,
  ];

  if (mode === 'mine' && isDone) {
    const isCancelled = task.status === 'cancelled';
    const endedAt = task.completed_at ?? task.created_at;
    // The customer's name is what tells one finished task from another.
    const customer = isPickupLeg ? task.pickup_contact_name : task.dropoff_contact_name;
    return (
      <TouchableOpacity
        onPress={() => onOpen?.(task)}
        activeOpacity={0.7}
        accessibilityRole="button"
        style={[...cardStyle, styles.historyCard, { flexDirection: row }]}
      >
        <View style={[styles.historyIcon, { backgroundColor: accent + '18' }]}>
          <MaterialCommunityIcons name={legIcon} size={22} color={accent} />
        </View>
        <View style={styles.flex}>
          <Text style={[styles.historyTitle, { color: COLORS.text, textAlign }]} numberOfLines={1}>
            {customer ? `${legLabel} · ${customer}` : legLabel}
          </Text>
          <View style={[styles.historyMeta, { flexDirection: row }]}>
            <MaterialCommunityIcons
              name={isCancelled ? 'close-circle' : 'check-circle'}
              size={14}
              color={isCancelled ? COLORS.error : COLORS.primary}
            />
            <Text style={[styles.caption, { color: COLORS.textSecondary }]} numberOfLines={1}>
              {isCancelled ? (isRTL ? 'ملغاة · ' : 'Cancelled · ') : ''}
              {formatAppDate(endedAt, isRTL)}
            </Text>
          </View>
        </View>
        {fee > 0 && (
          <Text style={[styles.fee, { color: COLORS.text, writingDirection: isRTL ? 'rtl' : 'ltr' }]}>
            {formatAmount(fee)} <Riyal bold />
          </Text>
        )}
        <MaterialCommunityIcons
          name={isRTL ? 'chevron-left' : 'chevron-right'}
          size={22}
          color={COLORS.textLight}
        />
      </TouchableOpacity>
    );
  }

  const isAvailable = mode === 'available';
  const isAccepting = acceptingId === task.id;

  return (
    <View style={cardStyle}>
      <TouchableOpacity
        activeOpacity={0.85}
        disabled={!isAvailable}
        onPress={() => setExpanded((v) => !v)}
        accessibilityRole={isAvailable ? 'button' : undefined}
        accessibilityState={isAvailable ? { expanded } : undefined}
        accessibilityHint={isAvailable ? (isRTL ? 'يعرض تفاصيل المهمة' : 'Shows task details') : undefined}
      >
        <View style={[styles.top, { flexDirection: row }]}>
          <View style={[styles.legIcon, { backgroundColor: accent + '18' }]}>
            <MaterialCommunityIcons name={legIcon} size={24} color={accent} />
          </View>
          <View style={styles.flex}>
            <Text style={[styles.title, { color: COLORS.text, textAlign }]}>{legLabel}</Text>
            <Text style={[styles.caption, { color: COLORS.textSecondary, textAlign }]}>
              {isAvailable
                ? formatAppDate(task.created_at, isRTL)
                : deliveryLegLabel(task.task_type, task.status)[isRTL ? 'ar' : 'en']}
            </Text>
          </View>
          {fee > 0 && (
            <View style={[styles.feePill, { backgroundColor: COLORS.primarySoft }]}>
              <Text style={[styles.fee, { color: COLORS.primary, writingDirection: isRTL ? 'rtl' : 'ltr' }]}>
                {formatAmount(fee)} <Riyal bold />
              </Text>
            </View>
          )}
        </View>

        <View style={[styles.divider, { backgroundColor: COLORS.border }]} />

        <RouteTimeline
          accent={accent}
          addressLines={expanded ? undefined : 1}
          from={{
            label: isPickupLeg
              ? isRTL ? 'من العميل' : 'From customer'
              : isRTL ? 'من الفني' : 'From technician',
            name: task.pickup_contact_name,
            address: task.pickup_address,
          }}
          to={{
            label: isPickupLeg
              ? isRTL ? 'إلى الفني' : 'To technician'
              : isRTL ? 'إلى العميل' : 'To customer',
            name: task.dropoff_contact_name,
            address: task.dropoff_address,
          }}
        />

        {expanded && !!task.notes && (
          <View style={[styles.notes, { backgroundColor: COLORS.cardAlt, flexDirection: row }]}>
            <MaterialCommunityIcons name="information-outline" size={17} color={COLORS.textSecondary} />
            <Text style={[styles.notesText, { color: COLORS.textSecondary, textAlign }]}>
              {localizeTaskNotes(task.notes, isRTL)}
            </Text>
          </View>
        )}

        {isAvailable && (
          <View style={[styles.expandRow, { flexDirection: row }]}>
            <Text style={[styles.expandText, { color: COLORS.primary }]}>
              {expanded
                ? isRTL ? 'إخفاء التفاصيل' : 'Hide details'
                : isRTL ? 'عرض التفاصيل' : 'Show details'}
            </Text>
            <MaterialCommunityIcons
              name={expanded ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={COLORS.primary}
            />
          </View>
        )}
      </TouchableOpacity>

      <AnimatedTouchable
        style={[
          styles.cta,
          isAvailable ? styles.ctaAfterExpand : styles.ctaAfterRoute,
          { flexDirection: row, backgroundColor: COLORS.primary, opacity: isAccepting ? 0.6 : 1 },
        ]}
        activeOpacity={0.9}
        onPress={() => (isAvailable ? onAccept?.(task) : onOpen?.(task))}
        disabled={isAvailable && acceptingId !== null}
        accessibilityRole="button"
      >
        {isAccepting ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <>
            <Text style={styles.ctaText}>
              {isAvailable
                ? isRTL ? 'قبول المهمة' : 'Accept task'
                : isRTL ? 'متابعة المهمة' : 'Continue task'}
            </Text>
            <MaterialCommunityIcons
              name={isAvailable ? 'check' : isRTL ? 'arrow-left' : 'arrow-right'}
              size={20}
              color="#fff"
            />
          </>
        )}
      </AnimatedTouchable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: BORDER_RADIUS.xl, borderWidth: 1, padding: 18 },
  top: { alignItems: 'center', gap: 12 },
  legIcon: { width: 46, height: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '700' },
  caption: { fontSize: 12.5, lineHeight: 19 },
  feePill: { borderRadius: BORDER_RADIUS.full, paddingHorizontal: 12, paddingVertical: 6 },
  fee: { fontSize: 14, fontWeight: '700' },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 16 },
  notes: { gap: 8, borderRadius: BORDER_RADIUS.md, padding: 12, marginTop: 14 },
  notesText: { flex: 1, fontSize: 13, lineHeight: 20 },
  expandRow: { alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 44, marginTop: 6 },
  expandText: { fontSize: 13, fontWeight: '600' },
  cta: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 50,
    borderRadius: BORDER_RADIUS.lg,
  },
  ctaAfterExpand: { marginTop: 4 },
  ctaAfterRoute: { marginTop: 18 },
  ctaText: { color: '#fff', fontWeight: '700', fontSize: 15.5 },
  historyCard: { alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 14 },
  historyIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  historyTitle: { fontSize: 14.5, fontWeight: '700' },
  historyMeta: { alignItems: 'center', gap: 5, marginTop: 3 },
});
