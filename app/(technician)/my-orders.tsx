import React, { useState, useEffect } from 'react';
import { StyleSheet, ScrollView, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { getColors, getShadows, SPACING } from '../../constants/theme';
import { requests, auth } from '../../lib/supabase-api';
import { useApp } from '../../contexts/AppContext';
import { logger } from '../../utils/logger';
import { safeBack } from '../../utils/navigation';
import { AdminFilterChips, type AdminFilterChip } from '../../components/admin/AdminUI';
import ErrorState from '../../components/ErrorState';
import { SkeletonOrderCard } from '../../components/SkeletonLoader';
import { getFriendlyError } from '../../utils/errorMessages';
import ScreenHeader from '../../components/ui/ScreenHeader';
import EmptyState from '../../components/ui/EmptyState';
import TechOrderCard from '../../components/technician/TechOrderCard';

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

  const renderOrderCard = (order: any) =>
    order?.id ? (
      <TechOrderCard
        key={order.id}
        order={order}
        // Status changes happen in manage-order, which records the cash first.
        actionLabel={
          order.status === 'accepted' || IN_PROGRESS_STATUSES.includes(order.status)
            ? isRTL ? 'متابعة الطلب' : 'Manage order'
            : undefined
        }
        onPress={() => router.push({ pathname: '/(technician)/manage-order', params: { id: order.id } })}
      />
    ) : null;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]}>
      {/* Header */}
      <ScreenHeader
        title={language === 'ar' ? 'أعمالي' : 'My Jobs'}
        onBack={() => safeBack('/(technician)')}
      />

      {/* Status filter bar — admin-style pill chips */}
      <AdminFilterChips filters={ORDER_FILTERS} value={filter} onChange={setFilter} />

      {/* Orders List */}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={{ paddingBottom: 120, gap: SPACING.md }}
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
          <EmptyState
            icon="briefcase-outline"
            title={
              orders.length === 0
                ? isRTL ? 'لا توجد أعمال بعد' : 'No jobs yet'
                : isRTL ? 'لا توجد طلبات بهذه الحالة' : 'No orders with this status'
            }
            description={
              orders.length === 0
                ? isRTL ? 'قدّم عرضك على الطلبات المتاحة لتبدأ' : 'Send an offer on an available request to start'
                : undefined
            }
          />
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
  scrollView: {
    flex: 1,
    paddingHorizontal: SPACING.md,
  },
});
