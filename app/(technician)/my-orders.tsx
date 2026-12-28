import React, { useState, useEffect } from 'react';
import { confirmStatusChange } from '../../utils/confirmStatusChange';
import { Alert, View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { getColors, getShadows, SPACING, BORDER_RADIUS } from '../../constants/theme';
import { MaterialIcons, MaterialCommunityIcons } from '@expo/vector-icons';
import { requests, auth } from '../../lib/supabase-api';
import { useApp } from '../../contexts/AppContext';
import { logger } from '../../utils/logger';
import { safeBack } from '../../utils/navigation';
import { formatAppDateOnly } from '../../lib/formatDate';
import { AdminFilterChips, type AdminFilterChip } from '../../components/admin/AdminUI';
import { Riyal } from '../../components/Riyal';
import { RTLMaterialIcon } from '../../components/RTLIcon';
import ErrorState from '../../components/ErrorState';
import { SkeletonOrderCard } from '../../components/SkeletonLoader';
import { getFriendlyError } from '../../utils/errorMessages';

// Status filter chips — same pill-chip style as the customer orders screen
// (reuses AdminFilterChips). RTL order: الكل · مكتملة · قيد التنفيذ · مقبولة ·
// مرفوضة · ملغاة. "in_progress" covers every status between accepted and closed.
type OrderFilterKey = 'all' | 'completed' | 'in_progress' | 'accepted' | 'rejected' | 'cancelled';

const ORDER_FILTERS: AdminFilterChip<OrderFilterKey>[] = [
  { key: 'all', ar: 'الكل', en: 'All' },
  { key: 'completed', ar: 'مكتملة', en: 'Completed' },
  { key: 'in_progress', ar: 'قيد التنفيذ', en: 'In progress' },
  { key: 'accepted', ar: 'مقبولة', en: 'Accepted' },
  { key: 'rejected', ar: 'مرفوضة', en: 'Rejected' },
  { key: 'cancelled', ar: 'ملغاة', en: 'Cancelled' },
];

const IN_PROGRESS_STATUSES = [
  'picking_up', 'diagnosing', 'waiting_parts', 'repairing', 'testing', 'delivering',
];

// Per-status badge config (label + colour). Color-coded: waiting = orange,
// active = blue, completed = green, rejected/cancelled/expired = red.
// EVERY status the pipeline can produce is mapped, and getStatusConfig always
// returns a coloured entry — the badge must never render gray/empty.
const STATUS_CONFIG: Record<string, { labelAr: string; labelEn: string; color: string }> = {
  pending: { labelAr: 'بانتظار العروض', labelEn: 'Awaiting offers', color: '#F59E0B' },
  accepted: { labelAr: 'مقبولة', labelEn: 'Accepted', color: '#F59E0B' },
  awaiting_payment: { labelAr: 'بانتظار الدفع', labelEn: 'Awaiting payment', color: '#F59E0B' },
  quoted: { labelAr: 'بانتظار تأكيد السعر', labelEn: 'Awaiting confirmation', color: '#F59E0B' },
  picking_up: { labelAr: 'جاري الاستلام', labelEn: 'Picking up', color: '#3B82F6' },
  diagnosing: { labelAr: 'تحت الفحص', labelEn: 'Inspecting', color: '#3B82F6' },
  waiting_parts: { labelAr: 'انتظار قطع غيار', labelEn: 'Waiting for parts', color: '#3B82F6' },
  repairing: { labelAr: 'قيد الإصلاح', labelEn: 'Repairing', color: '#3B82F6' },
  in_progress: { labelAr: 'قيد التنفيذ', labelEn: 'In Progress', color: '#3B82F6' },
  testing: { labelAr: 'اختبار الجودة', labelEn: 'Quality testing', color: '#3B82F6' },
  delivering: { labelAr: 'قيد التسليم', labelEn: 'Delivering', color: '#3B82F6' },
  completed: { labelAr: 'مكتملة', labelEn: 'Completed', color: '#10B981' },
  rejected: { labelAr: 'مرفوضة', labelEn: 'Rejected', color: '#EF4444' },
  cancelled: { labelAr: 'ملغاة', labelEn: 'Cancelled', color: '#EF4444' },
  expired: { labelAr: 'منتهية المهلة', labelEn: 'Expired', color: '#EF4444' },
};

// Unknown/future statuses fall back to a coloured "in progress", never gray.
const getStatusConfig = (status: string | null | undefined) =>
  STATUS_CONFIG[status ?? ''] ?? STATUS_CONFIG.in_progress;

export default function MyOrdersScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  const isRTL = language === 'ar';
  const styles = makeStyles(isRTL);

  const [filter, setFilter] = useState<OrderFilterKey>('all');
  const [orders, setOrders] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Load all of the technician's orders once; the chips filter client-side.
  useEffect(() => {
    loadOrders();
  }, []);

  const loadOrders = async () => {
    try {
      const user = await auth.getCurrentUser();
      if (!user) return;

      const allOrders = await requests.getMyOrders();
      const myOrders = allOrders.filter((o: any) => o.technician_id === user.id);

      setOrders(myOrders);
      setErrorMessage(null);
    } catch (error) {
      logger.error('Error loading orders:', error);
      setErrorMessage(getFriendlyError(error, language));
    } finally {
      setLoading(false);
    }
  };

  const visibleOrders = orders.filter((o) => {
    if (filter === 'all') return true;
    if (filter === 'in_progress') return IN_PROGRESS_STATUSES.includes(o.status);
    return o.status === filter;
  });

  const onRefresh = async () => {
    setRefreshing(true);
    await loadOrders();
    setRefreshing(false);
  };

  const startDiagnosing = async (orderId: string) => {
    const isArabic = language === 'ar';
    if (!(await confirmStatusChange(isArabic ? 'بدء الفحص' : 'Start Diagnosing', isArabic))) return;
    try {
      await requests.updateStatus(orderId, 'diagnosing');
      loadOrders();
    } catch (error) {
      logger.error('Error updating order:', error);
      Alert.alert(
        language === 'ar' ? 'خطأ' : 'Error',
        language === 'ar' ? 'فشل تحديث حالة الطلب' : 'Failed to update the order status'
      );
    }
  };

  const renderOrderCard = (order: any) => {
    if (!order || !order.id) return null;
    const statusConfig = getStatusConfig(order.status);
    // A rejected order is final & read-only — mute the card and drop all
    // action buttons so it visually reads as "closed/ended" (Fix 7).
    const isRejected = order.status === 'rejected';

    return (
      <TouchableOpacity
        key={order.id}
        activeOpacity={isRejected ? 1 : 0.7}
        style={[
          styles.orderCard,
          { backgroundColor: COLORS.card },
          SHADOWS.medium,
          isRejected && styles.orderCardClosed,
        ]}
        onPress={() => {
          if (order.id) {
            // Use correct path for technician order management
            router.push({
              pathname: '/(technician)/manage-order',
              params: { id: order.id }
            });
          }
        }}
      >
        <View style={styles.orderHeader}>
          <View style={styles.orderInfo}>
            <Text style={[styles.orderTitle, { color: COLORS.text }]}>
              {order.device_brand} {order.device_model}
            </Text>
            <Text style={[styles.orderIssue, { color: COLORS.textSecondary }]} numberOfLines={2}>
              {order.issue_description}
            </Text>
          </View>
          <View style={[styles.statusBadge, { backgroundColor: `${statusConfig?.color}15` }]}>
            <Text style={[styles.statusText, { color: statusConfig?.color }]}>
              {language === 'ar' ? statusConfig?.labelAr : statusConfig?.labelEn}
            </Text>
          </View>
        </View>

        <View style={styles.orderDetails}>
          <View style={styles.orderDetailItem}>
            <MaterialIcons name="location-on" size={16} color={COLORS.textSecondary} />
            <Text style={[styles.orderDetailText, { color: COLORS.textSecondary }]} numberOfLines={1}>
              {order.location || (language === 'ar' ? 'لم يحدد' : 'Not specified')}
            </Text>
          </View>
          <View style={styles.orderDetailItem}>
            <MaterialIcons name="access-time" size={16} color={COLORS.textSecondary} />
            <Text style={[styles.orderDetailText, { color: COLORS.textSecondary }]}>
              {formatAppDateOnly(order.created_at, language === 'ar')}
            </Text>
          </View>
          <View style={styles.orderDetailItem}>
            <MaterialCommunityIcons name="cash" size={16} color={COLORS.primary} />
            <Text style={[styles.priceText, { color: COLORS.primary }]}>
              {'\u2066'}<Riyal /> {(order as any).accepted_offer_amount ?? (order as any).final_price ?? order.estimated_price}{'\u2069'}
            </Text>
          </View>
        </View>

        {order.status === 'accepted' && (
          <TouchableOpacity
            style={[styles.actionButton, { backgroundColor: '#3B82F6' }]}
            onPress={() => startDiagnosing(order.id)}
          >
            <MaterialIcons name="play-arrow" size={20} color="#FFFFFF" />
            <Text style={styles.actionButtonText}>
              {language === 'ar' ? 'بدء الفحص' : 'Start Diagnosing'}
            </Text>
          </TouchableOpacity>
        )}

        {/* Completion goes through manage-order, which records the cash first. */}
        {IN_PROGRESS_STATUSES.includes(order.status) && (
          <TouchableOpacity
            style={[styles.actionButton, { backgroundColor: COLORS.primary }]}
            onPress={() =>
              router.push({ pathname: '/(technician)/manage-order', params: { id: order.id } })
            }
          >
            <Text style={styles.actionButtonText}>
              {language === 'ar' ? 'متابعة الطلب' : 'Manage Order'}
            </Text>
            <RTLMaterialIcon name="arrow-forward" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        )}

        {/* Rejected = final & read-only: no actions, just a closed marker. */}
        {isRejected && (
          <View style={styles.closedRow}>
            <MaterialCommunityIcons name="lock-outline" size={16} color="#EF4444" />
            <Text style={styles.closedText}>
              {language === 'ar' ? 'تم إنهاء هذا الطلب (مرفوض)' : 'This request is closed (rejected)'}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => safeBack('/(technician)')} accessibilityRole="button" accessibilityLabel={isRTL ? 'رجوع' : 'Back'} hitSlop={12}>
          <RTLMaterialIcon name="arrow-back" size={24} color={COLORS.text} />
        </TouchableOpacity>
        <Text style={[styles.headerTitle, { color: COLORS.text }]}>
          {language === 'ar' ? 'أعمالي' : 'My Jobs'}
        </Text>
        <View style={{ width: 24 }} />
      </View>

      {/* Status filter bar — admin-style pill chips */}
      <AdminFilterChips filters={ORDER_FILTERS} value={filter} onChange={setFilter} />

      {/* Orders List */}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {loading ? (
          <>
            <SkeletonOrderCard />
            <SkeletonOrderCard />
            <SkeletonOrderCard />
          </>
        ) : errorMessage && orders.length === 0 ? (
          <ErrorState message={errorMessage} onRetry={() => { setLoading(true); void loadOrders(); }} />
        ) : visibleOrders.length === 0 ? (
          <View style={[styles.emptyState, { backgroundColor: COLORS.card }, SHADOWS.small]}>
            <MaterialCommunityIcons name="inbox" size={48} color={COLORS.textSecondary} />
            <Text style={[styles.emptyStateText, { color: COLORS.textSecondary }]}>
              {orders.length === 0
                ? isRTL ? 'لا توجد أعمال بعد. قدّم عرضك على الطلبات المتاحة لتبدأ.' : 'No jobs yet. Send an offer on an available request to start.'
                : isRTL ? 'لا توجد طلبات بهذه الحالة' : 'No orders with this status'}
            </Text>
          </View>
        ) : (
          visibleOrders.map(renderOrderCard)
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (isRTL: boolean) => StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
  },
  scrollView: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
  },
  orderCard: {
    padding: SPACING.l,
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.md,
  },
  // Muted, "ended" look for a final (rejected) order.
  orderCardClosed: {
    opacity: 0.6,
  },
  closedRow: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: SPACING.sm,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.sm,
    backgroundColor: '#EF444415',
  },
  closedText: {
    color: '#EF4444',
    fontSize: 12.5,
    fontWeight: '700',
  },
  orderHeader: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  orderInfo: {
    flex: 1,
    marginRight: isRTL ? 0 : SPACING.md,
    marginLeft: isRTL ? SPACING.md : 0,
  },
  orderTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    marginBottom: SPACING.xs,
    textAlign: isRTL ? 'right' : 'left',
  },
  orderIssue: {
    fontSize: 14,
    textAlign: isRTL ? 'right' : 'left',
  },
  statusBadge: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
    alignSelf: 'flex-start',
  },
  statusText: {
    fontSize: 12,
    fontWeight: 'bold',
  },
  orderDetails: {
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  orderDetailItem: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  orderDetailText: {
    fontSize: 13,
    flex: 1,
    textAlign: isRTL ? 'right' : 'left',
  },
  priceText: {
    fontSize: 14,
    fontWeight: 'bold',
  },
  actionButton: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
    paddingVertical: SPACING.md,
    borderRadius: BORDER_RADIUS.sm,
    gap: SPACING.xs,
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: 'bold',
  },
  emptyState: {
    padding: SPACING.xl * 2,
    borderRadius: BORDER_RADIUS.lg,
    alignItems: 'center',
    gap: SPACING.md,
    marginTop: SPACING.xl,
  },
  emptyStateText: {
    fontSize: 14,
    textAlign: 'center',
  },
});
