import React, { useState, useEffect, useRef, useMemo } from 'react';
import { completionDate } from '../../utils/completionDate';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  Dimensions,
  Animated,
  RefreshControl,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import { getColors, getShadows, SPACING, BORDER_RADIUS } from '../../constants/theme';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import * as orderService from '../../services/orderService';
import {
  subscribeToPendingOrders,
  subscribeToAvailableOrderRemovals,
  subscribeToOrders,
} from '../../services/realtimeService';
import { supabase } from '../../services/supabaseClient';
import { logger } from '../../utils/logger';
import NotificationBell from '../../components/NotificationBell';
import { formatAppDate } from '../../lib/formatDate';
import { AdminFilterChips, type AdminFilterChip } from '../../components/admin/AdminUI';
import ErrorState from '../../components/ErrorState';
import { getFriendlyError } from '../../utils/errorMessages';
import { SkeletonOrderCard } from '../../components/SkeletonLoader';
import { Riyal } from '../../components/Riyal';
import { getPlatformSettings } from '../../services/platformSettingsService';
import { jobNetEarning } from '../../utils/technicianEarnings';
import { getOrderStatusColor } from '../../types/order';
import { TECH_NAV_HEIGHT } from '../../components/BottomNavTech';
import { EmptyState } from '../../components/ui/EmptyState';
import HeroCard from '../../components/ui/HeroCard';
import HeroSwitch from '../../components/ui/HeroSwitch';
import { ListGroup, ListRow } from '../../components/ui/ListGroup';
import ScreenHeader from '../../components/ui/ScreenHeader';
import SegmentedTabs from '../../components/ui/SegmentedTabs';
import { deviceName } from '../../utils/deviceName';

const { width } = Dimensions.get('window');

// Status filter chips for the "My Orders" tab — same pill-chip style as the
// customer orders screen (batch 2). RTL order: الكل · مكتملة · قيد التنفيذ ·
// مقبولة · مرفوضة · ملغاة. "in_progress" maps to the whole active lifecycle.
type OrderFilterKey = 'all' | 'completed' | 'in_progress' | 'accepted' | 'rejected' | 'cancelled';

const ORDER_FILTER_KEYS: { key: OrderFilterKey; ar: string; en: string }[] = [
  { key: 'all', ar: 'الكل', en: 'All' },
  { key: 'completed', ar: 'مكتملة', en: 'Completed' },
  { key: 'in_progress', ar: 'قيد التنفيذ', en: 'In progress' },
  { key: 'accepted', ar: 'مقبولة', en: 'Accepted' },
  { key: 'rejected', ar: 'مرفوضة', en: 'Rejected' },
  { key: 'cancelled', ar: 'ملغاة', en: 'Cancelled' },
];

const IN_PROGRESS_STATUSES = [
  'pending', 'picking_up', 'diagnosing', 'quoted', 'awaiting_payment',
  'waiting_parts', 'repairing', 'testing', 'delivering',
];

const matchesOrderFilter = (status: string, key: OrderFilterKey): boolean => {
  switch (key) {
    case 'all': return true;
    case 'accepted': return status === 'accepted';
    case 'in_progress': return IN_PROGRESS_STATUSES.includes(status);
    case 'completed': return status === 'completed';
    case 'rejected': return status === 'rejected';
    case 'cancelled': return status === 'cancelled';
    default: return true;
  }
};

export default function TechnicianHomeScreen() {
  const router = useRouter();
  const { isDark, language } = useApp();
  const { user, userProfile, signOut } = useAuth();
  const COLORS = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  const isRTL = language === 'ar';

  const [availableOrders, setAvailableOrders] = useState<orderService.Order[]>([]);
  const [myOrders, setMyOrders] = useState<orderService.Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Surfaces a retryable error state instead of a silent empty list when the
  // orders fetch fails (previously a failure looked identical to "no orders").
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [commissionRate, setCommissionRate] = useState(0);
  const [activeTab, setActiveTab] = useState<'available' | 'my-orders'>('available');
  // Client-side status filter for the "My Orders" tab.
  const [myOrdersFilter, setMyOrdersFilter] = useState<OrderFilterKey>('all');
  // Overall technician availability for repair work — separate from
  // per-service availability. Backed by technicians.available; degrades
  // gracefully (local-only) if the row isn't ready yet.
  const [isAvailable, setIsAvailable] = useState(true);
  const [togglingAvailability, setTogglingAvailability] = useState(false);

  // Content renders at full opacity immediately — the Stack navigator owns the
  // entrance motion, so a screen-level mount fade only delays perceived paint.
  const fadeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!user) return;
    (async () => {
      try {
        const { data } = await supabase
          .from('technicians')
          .select('available')
          .eq('user_id', user.id)
          .maybeSingle();
        if (data && typeof data.available === 'boolean') setIsAvailable(data.available);
      } catch (e) {
        logger.warn('load availability fell back to default', e);
      }
    })();
  }, [user?.id]);

  const toggleAvailability = async (next: boolean) => {
    if (!user) return;
    const prev = isAvailable;
    setIsAvailable(next); // optimistic
    setTogglingAvailability(true);
    try {
      const { error } = await supabase
        .from('technicians')
        .update({ available: next })
        .eq('user_id', user.id);
      if (error) throw error;
    } catch (e) {
      // Persist failed — revert the optimistic switch and tell the technician
      // so we never leave them believing they're online/offline when the
      // backend disagrees (that would silently cost or misroute jobs).
      logger.warn('toggleAvailability failed to persist', e);
      setIsAvailable(prev);
      Alert.alert(
        isRTL ? 'تعذّر تحديث الحالة' : "Couldn't update status",
        isRTL
          ? 'لم نتمكن من حفظ حالة الإتاحة. تحقق من اتصالك وحاول مرة أخرى.'
          : "We couldn't save your availability. Check your connection and try again.",
      );
    } finally {
      setTogglingAvailability(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, []);

  // Live updates so the technician never needs to pull-to-refresh: new requests
  // appear at the top of the available pool, taken/cancelled ones drop out
  // instantly, and the technician's own orders update in place (e.g. when a
  // customer accepts their offer). All updates are deduped by id and applied
  // with functional setState so re-renders stay minimal.
  useEffect(() => {
    if (!user?.id) return;

    const cleanupNew = subscribeToPendingOrders((order) => {
      if (order.technician_id) return;
      setAvailableOrders((prev) =>
        prev.some((o) => o.id === order.id) ? prev : [order, ...prev]
      );
    });

    const cleanupRemove = subscribeToAvailableOrderRemovals((orderId) => {
      setAvailableOrders((prev) => prev.filter((o) => o.id !== orderId));
    });

    const cleanupMine = subscribeToOrders((order) => {
      if (order.technician_id === user.id) {
        // One of my orders changed (accepted offer, status advance, payment…):
        // upsert into My Orders and make sure it's not still in the pool.
        setMyOrders((prev) => {
          const idx = prev.findIndex((o) => o.id === order.id);
          if (idx === -1) return [order, ...prev];
          const next = [...prev];
          next[idx] = { ...next[idx], ...order };
          return next;
        });
        setAvailableOrders((prev) => prev.filter((o) => o.id !== order.id));
      } else if (order.status !== 'pending' || order.technician_id) {
        // A visible pending order left the pool (assigned/expired/cancelled).
        setAvailableOrders((prev) => prev.filter((o) => o.id !== order.id));
      }
    });

    return () => {
      cleanupNew();
      cleanupRemove();
      cleanupMine();
    };
  }, [user?.id]);

  const loadOrders = async () => {
    try {
      setErrorMessage(null);

      // Available orders (pending, unassigned) and the technician's own orders
      // are independent queries — fetch them in parallel to cut the dashboard's
      // initial wait roughly in half vs. the previous sequential awaits.
      const [available, myOrdersList, settings] = await Promise.all([
        orderService.getAvailableOrders(),
        user ? orderService.getTechnicianOrders(user.id) : Promise.resolve([]),
        getPlatformSettings(),
      ]);
      setCommissionRate(settings.commissionRate);
      logger.debug('Available orders fetched:', available);
      setAvailableOrders(available || []);
      setMyOrders(myOrdersList || []);
    } catch (error) {
      logger.error('Error loading orders:', error);
      setErrorMessage(getFriendlyError(error, language));
    } finally {
      setLoading(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadOrders();
    setRefreshing(false);
  };

  // ── Computed dashboard metrics ─────────────────────────────────────────
  // Today's earnings: what the technician keeps (after commission) from their
  // jobs completed since midnight local time. Used to be hard-coded to 0,
  // which made the card useless and discouraged the technician.
  const todaysEarnings = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    return myOrders.reduce((sum, o) => {
      if (o.status !== 'completed') return sum;
      const ts = completionDate(o);
      if (!ts) return sum;
      const t = new Date(ts).getTime();
      if (!Number.isFinite(t) || t < startOfDay.getTime()) return sum;
      return sum + jobNetEarning(o as any, commissionRate);
    }, 0);
  }, [myOrders, commissionRate]);

  // Time-aware greeting feels more personal than a static "Welcome".
  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (isRTL) {
      if (h < 12) return 'صباح الخير';
      return 'مساء الخير';
    }
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  }, [isRTL]);

  // Format dates with Gregorian even on Arabic locale so technicians never
  // see Hijri on their home cards.
  const fmtOrderTime = (iso?: string): string => formatAppDate(iso, isRTL);

  // Orders posted within the last 30 minutes are flagged as "NEW" — gives
  // the technician an obvious nudge to grab a fresh job before peers.
  const FRESH_MS = 30 * 60 * 1000;
  const isFreshOrder = (iso?: string): boolean => {
    if (!iso) return false;
    const t = new Date(iso).getTime();
    return Number.isFinite(t) && (Date.now() - t) < FRESH_MS;
  };

  // Shared ORDER_STATUS_META — keeps status colors identical to the customer
  // list/detail screens.
  const getStatusColor = getOrderStatusColor;

  const getStatusText = (status: string) => {
    const statusTexts: { [key: string]: { ar: string; en: string } } = {
      pending: { ar: 'متاح للعروض', en: 'Open for offers' },
      accepted: { ar: 'مقبول', en: 'Accepted' },
      picking_up: { ar: 'جاري الاستلام', en: 'Picking Up' },
      diagnosing: { ar: 'جاري الفحص', en: 'Diagnosing' },
      quoted: { ar: 'بانتظار موافقة العميل', en: 'Awaiting Approval' },
      repairing: { ar: 'جاري الإصلاح', en: 'Repairing' },
      delivering: { ar: 'جاري التوصيل', en: 'Delivering' },
      completed: { ar: 'مكتمل', en: 'Completed' },
      cancelled: { ar: 'ملغي', en: 'Cancelled' },
      rejected: { ar: 'مرفوض', en: 'Rejected' },
    };
    return isRTL ? statusTexts[status]?.ar : statusTexts[status]?.en;
  };

  const renderOrderCard = (order: orderService.Order, isAvailable: boolean = false) => (
    <TouchableOpacity
      key={order.id}
      style={[styles.orderCard, SHADOWS.neuFlat]}
      // Always open the full details screen — the technician reviews every
      // request detail there and submits their price offer from inside it.
      onPress={() => router.push(`/(technician)/manage-order?id=${order.id}`)}
      activeOpacity={0.7}
    >
      <View style={styles.orderHeader}>
        <View style={styles.orderHeaderLeft}>
          <View style={styles.deviceTile}>
          <MaterialCommunityIcons 
            name={order.device_brand?.toLowerCase().includes('apple') ? 'apple' : 
                  order.device_brand?.toLowerCase().includes('samsung') ? 'android' : 
                  'cellphone'} 
            size={24}
            color={COLORS.primary}
          />
          </View>
          <View style={styles.orderInfo}>
            <Text style={[styles.orderTitle, { color: COLORS.text }]}>
              {deviceName(order.device_brand, order.device_model)}
            </Text>
            <Text style={[styles.orderSubtitle, { color: COLORS.textSecondary }]} numberOfLines={2}>
              {order.issue_description || (isRTL ? 'لا يوجد وصف' : 'No description')}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 6 }}>
          {isAvailable && isFreshOrder(order.created_at) && (
            <View style={styles.newBadge}>
              <View style={styles.newDot} />
              <Text style={styles.newBadgeText}>{isRTL ? 'جديد' : 'NEW'}</Text>
            </View>
          )}
          <View style={[styles.statusBadge, { backgroundColor: `${getStatusColor(order.status)}20` }]}>
            <Text style={[styles.statusText, { color: getStatusColor(order.status) }]}>
              {getStatusText(order.status)}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.orderDetails}>
        {order.address && (
          <View style={styles.detailRow}>
            <Ionicons name="location-outline" size={16} color={COLORS.textSecondary} />
            <Text style={[styles.detailText, { color: COLORS.textSecondary }]} numberOfLines={1}>
              {order.address}
            </Text>
          </View>
        )}
        
        <View style={styles.detailRow}>
          <Ionicons name="time-outline" size={16} color={COLORS.textSecondary} />
          <Text style={[styles.detailText, { color: COLORS.textSecondary }]}>
            {fmtOrderTime(order.created_at)}
          </Text>
        </View>

        {order.service_type && (
          <View style={styles.detailRow}>
            <MaterialCommunityIcons 
              name={order.service_type === 'mobile' ? 'account-wrench' : 'truck-delivery'} 
              size={16} 
              color={COLORS.textSecondary} 
            />
            <Text style={[styles.detailText, { color: COLORS.textSecondary }]}>
              {order.service_type === 'mobile' 
                ? (isRTL ? 'فني متنقل' : 'Mobile Service')
                : (isRTL ? 'استلام وتوصيل' : 'Pickup & Delivery')}
            </Text>
          </View>
        )}
      </View>

      {isAvailable && (
        <TouchableOpacity
          style={[styles.acceptButton, { backgroundColor: COLORS.primary }]}
          onPress={() => router.push(`/(technician)/manage-order?id=${order.id}`)}
          activeOpacity={0.8}
        >
          <Ionicons name="document-text-outline" size={20} color="#fff" />
          <Text style={styles.acceptButtonText}>
            {isRTL ? 'عرض التفاصيل وتقديم عرض' : 'View details & submit offer'}
          </Text>
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );

  const renderEmptyState = () => {
    // Two distinct empty-state messages on the "Available" tab depending on
    // whether the technician is off-duty (their own toggle) or simply has
    // no inbound work right now. Off-duty surfaces a one-tap recovery.
    const isAvailableTab = activeTab === 'available';
    const offDuty = isAvailableTab && !isAvailable;
    if (offDuty) {
      return (
        <EmptyState
          tone="warning"
          icon="power-sleep"
          title={isRTL ? 'أنت في وضع عدم الإتاحة' : 'You are off duty'}
          description={isRTL ? 'فعّل الإتاحة لاستقبال طلبات جديدة' : 'Toggle availability on to receive jobs'}
          actionLabel={isRTL ? 'تفعيل الإتاحة' : 'Turn on availability'}
          onAction={() => toggleAvailability(true)}
        />
      );
    }
    return (
      <EmptyState
        icon={isAvailableTab ? 'clipboard-search-outline' : 'clipboard-check-outline'}
        title={
          isAvailableTab
            ? (isRTL ? 'لا توجد طلبات متاحة' : 'No available orders')
            : (isRTL ? 'لا توجد طلبات حالية' : 'No current orders')
        }
        description={
          isAvailableTab
            ? (isRTL ? 'ستظهر هنا الطلبات الجديدة من العملاء' : 'New customer orders will appear here')
            : (isRTL ? 'الطلبات التي قبلتها ستظهر هنا' : 'Orders you accept will appear here')
        }
      />
    );
  };

  const styles = createStyles(COLORS, SHADOWS, isRTL);

  // "My Orders" tab, filtered by the selected status chip (client-side).
  const visibleMyOrders = myOrders.filter((o) => matchesOrderFilter(o.status, myOrdersFilter));
  const listedOrders = activeTab === 'available' ? availableOrders : visibleMyOrders;

  // Per-status counts on the My Orders filter chips (parity with the customer
  // orders screen) so the technician sees the spread without tapping each chip.
  const myOrdersFilterChips: AdminFilterChip<OrderFilterKey>[] = useMemo(
    () =>
      ORDER_FILTER_KEYS.map((f) => ({
        ...f,
        count: myOrders.filter((o) => matchesOrderFilter(o.status, f.key)).length,
      })),
    [myOrders]
  );

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={COLORS.background} />
      
<ScreenHeader
        title={userProfile?.name || (isRTL ? 'فني معتمد' : 'Certified Tech')}
        subtitle={greeting}
        right={<NotificationBell />}
      />

      <Animated.View style={[styles.content, { opacity: fadeAnim }]}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} />}
          contentContainerStyle={styles.scrollContent}
        >
          {/* Working status + today's figures */}
          <HeroCard watermark="wrench" muted={!isAvailable}>
            <View style={styles.heroRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.heroTitle}>
                  {isAvailable ? (isRTL ? 'أنت متاح الآن' : "You're available") : (isRTL ? 'أنت غير متاح' : "You're off duty")}
                </Text>
                <Text style={styles.heroSub}>
                  {isAvailable
                    ? (isRTL ? 'تظهر لك الطلبات الجديدة' : 'You receive new repair requests')
                    : (isRTL ? 'لن تصلك طلبات جديدة' : 'You will not get new requests')}
                </Text>
              </View>
              <HeroSwitch
                value={isAvailable}
                onValueChange={toggleAvailability}
                disabled={togglingAvailability}
                accessibilityLabel={isRTL ? 'متاح لاستقبال الطلبات' : 'Available for jobs'}
              />
            </View>
            <View style={styles.heroStats}>
              {[
                {
                  key: 'today',
                  label: isRTL ? 'أرباح اليوم' : "Today's earnings",
                  value: <>{'\u2066'}<Riyal /> {todaysEarnings.toLocaleString('en-US')}{'\u2069'}</>,
                },
                {
                  key: 'done',
                  label: isRTL ? 'مكتملة' : 'Completed',
                  value: myOrders.filter((o) => o.status === 'completed').length,
                },
                { key: 'open', label: isRTL ? 'متاحة' : 'Available', value: availableOrders.length },
              ].map((stat, i) => (
                <React.Fragment key={stat.key}>
                  {i > 0 && <View style={styles.heroDivider} />}
                  <View style={styles.heroStat}>
                    <Text style={styles.heroStatValue} numberOfLines={1} adjustsFontSizeToFit>{stat.value}</Text>
                    <Text style={styles.heroStatLabel} numberOfLines={1}>{stat.label}</Text>
                  </View>
                </React.Fragment>
              ))}
            </View>
          </HeroCard>

          <ListGroup>
            <ListRow
              icon="tune-variant"
              label={isRTL ? 'إدارة الخدمات المتاحة' : 'Manage available services'}
              caption={isRTL ? 'اختر أنواع الإصلاح التي تستقبلها' : 'Choose which repairs you take'}
              onPress={() => router.push('/(technician)/service-availability')}
            />
          </ListGroup>

          <SegmentedTabs
            value={activeTab}
            onChange={setActiveTab}
            tabs={[
              { key: 'available', label: isRTL ? 'طلبات متاحة' : 'Available', count: availableOrders.length },
              { key: 'my-orders', label: isRTL ? 'طلباتي' : 'My Orders', count: myOrders.length },
            ]}
          />

          {activeTab === 'my-orders' && (
            <View style={styles.chips}>
              <AdminFilterChips filters={myOrdersFilterChips} value={myOrdersFilter} onChange={setMyOrdersFilter} />
            </View>
          )}

          {loading ? (
            <View>
              <SkeletonOrderCard />
              <SkeletonOrderCard />
              <SkeletonOrderCard />
            </View>
          ) : errorMessage && availableOrders.length === 0 && myOrders.length === 0 ? (
            <ErrorState message={errorMessage} onRetry={loadOrders} />
          ) : listedOrders.length > 0 ? (
            listedOrders.map((order) => renderOrderCard(order, activeTab === 'available'))
          ) : (
            renderEmptyState()
          )}
        </ScrollView>
      </Animated.View>
    </SafeAreaView>
  );
}

const createStyles = (COLORS: any, SHADOWS: any, isRTL: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  newBadge: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: '#10B981',
  },
  newDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#fff',
  },
  newBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '700',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.xs,
    paddingBottom: TECH_NAV_HEIGHT + SPACING.lg,
    gap: SPACING.md,
  },
  heroRow: { flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: SPACING.md },
  heroTitle: { color: '#fff', fontSize: 20, lineHeight: 30, fontWeight: '700', textAlign: isRTL ? 'right' : 'left' },
  heroSub: { color: '#ffffffd9', fontSize: 14, lineHeight: 22, textAlign: isRTL ? 'right' : 'left' },
  heroStats: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    marginTop: SPACING.md + 2,
    paddingVertical: 12,
    borderRadius: 18,
    backgroundColor: '#ffffff1f',
  },
  heroStat: { flex: 1, alignItems: 'center', paddingHorizontal: 6 },
  heroDivider: { width: 1, height: 28, backgroundColor: '#ffffff33' },
  heroStatValue: { color: '#fff', fontSize: 18, lineHeight: 26, fontWeight: '700' },
  heroStatLabel: { color: '#ffffffd9', fontSize: 12, lineHeight: 18 },
  // The chips row carries its own side padding; cancel the scroll view's.
  chips: { marginHorizontal: -SPACING.md, marginVertical: -SPACING.sm },
  deviceTile: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderCard: {
    backgroundColor: COLORS.card,
    borderRadius: BORDER_RADIUS.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: SPACING.md,
  },
  orderHeader: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  orderHeaderLeft: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    gap: SPACING.sm,
    flex: 1,
  },
  orderInfo: {
    flex: 1,
    alignItems: isRTL ? 'flex-end' : 'flex-start',
  },
  orderTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  orderSubtitle: {
    fontSize: 13,
  },
  statusBadge: {
    paddingHorizontal: SPACING.sm,
    paddingVertical: 4,
    borderRadius: BORDER_RADIUS.full,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  orderDetails: {
    gap: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  detailRow: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    gap: SPACING.xs,
  },
  detailText: {
    fontSize: 13,
    flex: 1,
  },
  acceptButton: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.xs,
    minHeight: 48,
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.xs,
  },
  acceptButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '600',
  },
});
