import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors, getShadows, BORDER_RADIUS, SPACING } from '../../constants/theme';
import { formatAppDate } from '../../lib/formatDate';
import {
  getOrderStatusColor,
  ORDER_STATUS_LABELS_AR,
  ORDER_STATUS_LABELS_EN,
  type OrderStatus,
} from '../../types/order';
import { deviceIcon } from '../../utils/deviceIcon';
import { deviceName } from '../../utils/deviceName';
import { Riyal } from '../Riyal';

interface TechOrderCardProps {
  order: any;
  onPress: () => void;
  /** Marks a request that just arrived. */
  isNew?: boolean;
  /** Call to action at the bottom; the whole card opens the same order. */
  actionLabel?: string;
}

/** A repair order as the technician sees it in every list. */
export default function TechOrderCard({ order, onPress, isNew = false, actionLabel }: TechOrderCardProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const row = { flexDirection: isRTL ? ('row-reverse' as const) : ('row' as const) };
  const align = { textAlign: isRTL ? ('right' as const) : ('left' as const) };

  const statusColor = getOrderStatusColor(order.status);
  const statusLabel =
    order.status === 'pending'
      ? isRTL ? 'متاح للعروض' : 'Open for offers'
      : (isRTL ? ORDER_STATUS_LABELS_AR : ORDER_STATUS_LABELS_EN)[order.status as OrderStatus] ?? order.status;
  const agreed = order.accepted_offer_amount ?? order.final_price;
  const price = agreed ?? order.estimated_price;
  const place = order.address || order.location;
  const isClosed = ['rejected', 'cancelled', 'expired'].includes(order.status);

  return (
    <TouchableOpacity
      style={[
        styles.card,
        { backgroundColor: COLORS.card, borderColor: COLORS.border },
        getShadows(isDark).small,
        isClosed && styles.closed,
      ]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
    >
      <View style={[styles.top, row]}>
        <View style={[styles.tile, { backgroundColor: COLORS.primarySoft }]}>
          <MaterialCommunityIcons name={deviceIcon(order.service_id)} size={24} color={COLORS.primary} />
        </View>
        <View style={styles.flex}>
          <Text style={[styles.title, align, { color: COLORS.text }]} numberOfLines={1}>
            {deviceName(order.device_brand, order.device_model)}
          </Text>
          <Text style={[styles.issue, align, { color: COLORS.textSecondary }]} numberOfLines={2}>
            {order.issue_description || (isRTL ? 'لا يوجد وصف' : 'No description')}
          </Text>
        </View>
        <View style={[styles.badge, { backgroundColor: isNew ? COLORS.primary : statusColor + '1A' }]}>
          <Text style={[styles.badgeText, { color: isNew ? '#fff' : statusColor }]}>
            {isNew ? (isRTL ? 'جديد' : 'New') : statusLabel}
          </Text>
        </View>
      </View>

      {!!place && (
        <View style={[styles.detail, row]}>
          <MaterialCommunityIcons name="map-marker-outline" size={16} color={COLORS.textSecondary} />
          <Text style={[styles.detailText, align, { color: COLORS.textSecondary }]} numberOfLines={1}>
            {place}
          </Text>
        </View>
      )}
      <View style={[styles.detail, row]}>
        <MaterialCommunityIcons name="clock-outline" size={16} color={COLORS.textSecondary} />
        <Text style={[styles.detailText, align, { color: COLORS.textSecondary }]} numberOfLines={1}>
          {formatAppDate(order.created_at, isRTL)}
        </Text>
      </View>

      {price != null && (
        <View style={[styles.priceRow, row, { borderTopColor: COLORS.border }]}>
          <Text style={[styles.priceLabel, { color: COLORS.textSecondary }]}>
            {agreed != null
              ? isRTL ? 'السعر المتفق عليه' : 'Agreed price'
              : isRTL ? 'تقدير مبدئي للعميل' : "Customer's estimate"}
          </Text>
          <Text style={[styles.price, { color: agreed != null ? COLORS.primary : COLORS.text }]}>
            {'\u2066'}<Riyal /> {price}{'\u2069'}
          </Text>
        </View>
      )}

      {!!actionLabel && (
        <View style={[styles.action, { backgroundColor: COLORS.primary }]}>
          <Text style={styles.actionText}>{actionLabel}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { borderRadius: BORDER_RADIUS.xl, borderWidth: 1, padding: SPACING.md, gap: 8 },
  closed: { opacity: 0.6 },
  top: { alignItems: 'flex-start', gap: 12, marginBottom: 4 },
  tile: { width: 48, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, lineHeight: 26, fontWeight: '700' },
  issue: { fontSize: 14, lineHeight: 22 },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontSize: 12, lineHeight: 20, fontWeight: '700' },
  detail: { alignItems: 'center', gap: 6 },
  detailText: { flex: 1, fontSize: 13, lineHeight: 20 },
  priceRow: {
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 12,
    marginTop: 4,
  },
  priceLabel: { fontSize: 13, lineHeight: 20 },
  price: { fontSize: 17, lineHeight: 26, fontWeight: '700' },
  action: { minHeight: 48, borderRadius: BORDER_RADIUS.md, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  actionText: { color: '#fff', fontSize: 15, fontWeight: '700' },
});
