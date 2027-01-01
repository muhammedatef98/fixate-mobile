import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useIsAdmin } from '../hooks/useAdminGuard';
import { getColors, SPACING } from '../constants/theme';
import { supabase } from '../services/supabaseClient';
import {
  AdminScreenHeader,
  AdminSearchBar,
  AdminFilterChips,
  AdminStatusPill,
  AdminEmptyState,
  orderStatusTone,
  type AdminFilterChip,
} from '../components/admin/AdminUI';
import { fmtAdminDate } from '../utils/dateFormat';
import { Button } from '../components/ui/Button';
import { Riyal } from '../components/Riyal';
import GearLoader from '../components/GearLoader';
import { deviceName } from '../utils/deviceName';
import ErrorState from '../components/ErrorState';

interface AdminOrder {
  id: string;
  order_number?: string | null;
  device_brand: string;
  device_model: string;
  status: string;
  estimated_price?: number | null;
  accepted_offer_amount?: number | null;
  final_price?: number | null;
  customer_phone?: string | null;
  created_at?: string | null;
  user_id?: string | null;
  customer?: { name?: string | null } | { name?: string | null }[] | null;
}

type FilterKey = 'all' | 'pending' | 'active' | 'completed' | 'cancelled';

const STATUS_META = (s: string, isRTL: boolean): { label: string; color: string } => {
  const map: Record<string, { ar: string; en: string; color: string }> = {
    pending: { ar: 'بانتظار العروض', en: 'Awaiting offers', color: '#F59E0B' },
    confirmed: { ar: 'مؤكد', en: 'Confirmed', color: '#3B82F6' },
    accepted: { ar: 'مقبول', en: 'Accepted', color: '#3B82F6' },
    picking_up: { ar: 'جاري الاستلام', en: 'Picking up', color: '#6366F1' },
    diagnosing: { ar: 'جاري الفحص', en: 'Diagnosing', color: '#6366F1' },
    quoted: { ar: 'عرض سعر', en: 'Quoted', color: '#8B5CF6' },
    waiting_parts: { ar: 'انتظار قطع', en: 'Waiting parts', color: '#8B5CF6' },
    repairing: { ar: 'جاري الإصلاح', en: 'Repairing', color: '#6366F1' },
    testing: { ar: 'اختبار', en: 'Testing', color: '#6366F1' },
    delivering: { ar: 'جاري التوصيل', en: 'Delivering', color: '#06B6D4' },
    awaiting_payment: { ar: 'بإنتظار الدفع', en: 'Awaiting payment', color: '#D97706' },
    completed: { ar: 'مكتمل', en: 'Completed', color: '#16A34A' },
    cancelled: { ar: 'ملغي', en: 'Cancelled', color: '#DC2626' },
    rejected: { ar: 'مرفوض', en: 'Rejected', color: '#DC2626' },
    expired: { ar: 'انتهت المهلة', en: 'Expired', color: '#94A3B8' },
  };
  const m = map[s];
  return m ? { label: isRTL ? m.ar : m.en, color: m.color } : { label: s, color: '#8A94A3' };
};

const UUID = /^[0-9a-f-]{36}$/i;
/** Closed without a repair: cancelled, declined, or no offer in time. */
const CLOSED = ['cancelled', 'rejected', 'expired'];
const PAGE = 150;

export default function AdminOrdersScreen() {
  const router = useRouter();
  // Opened from a person's file: only the orders they are part of.
  const params = useLocalSearchParams<{ person?: string; name?: string }>();
  const person = UUID.test(params.person ?? '') ? params.person : undefined;
  const { language, isDark } = useApp();
  const { userProfile } = useAuth();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';

  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);

  const { isAdmin, checking: adminChecking } = useIsAdmin();
  // Gate on the admin check (JWT claim + RBAC RPC), never on the users-row
  // fetch: if that read fails, userProfile stays null forever and the screen
  // would hang on a blank spinner (2026-07-05 regression).
  const profileLoaded = !adminChecking;

  const load = useCallback(async () => {
    try {
      let query = supabase
        .from('orders')
        .select(
          'id, order_number, device_brand, device_model, status, estimated_price, accepted_offer_amount, final_price, customer_phone, created_at, user_id, customer:users!user_id(name, phone)'
        )
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .limit(limit);
      if (person) query = query.or(`user_id.eq.${person},technician_id.eq.${person}`);
      const { data, error } = await query;
      if (error) throw error;
      // An open order carries no phone (technicians can read it).
      const rows = (data ?? []) as unknown as (AdminOrder & { customer?: { phone?: string | null } | null })[];
      setOrders(rows.map((o) => ({ ...o, customer_phone: o.customer_phone || o.customer?.phone || null })));
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [person, limit]);

  useEffect(() => {
    if (profileLoaded && isAdmin) load();
  }, [profileLoaded, isAdmin, load]);

  const styles = createStyles(COLORS, isRTL);

  const q = search.trim().toLowerCase();
  const visible = orders.filter((o) => {
    const statusOk =
      filter === 'all'
        ? true
        : filter === 'pending'
          ? o.status === 'pending'
          : filter === 'completed'
            ? o.status === 'completed'
            : filter === 'cancelled'
              ? CLOSED.includes(o.status)
              : !CLOSED.includes(o.status) && o.status !== 'pending' && o.status !== 'completed';
    if (!statusOk) return false;
    if (!q) return true;
    const customerName = Array.isArray(o.customer)
      ? (o.customer[0]?.name ?? '')
      : (o.customer?.name ?? '');
    return (
      (o.order_number ?? '').toLowerCase().includes(q) ||
      deviceName(o.device_brand, o.device_model).toLowerCase().includes(q) ||
      (o.customer_phone ?? '').toLowerCase().includes(q) ||
      customerName.toLowerCase().includes(q)
    );
  });

  if (!profileLoaded) {
    return (
      <SafeAreaView style={[styles.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <GearLoader size={48} />
      </SafeAreaView>
    );
  }

  if (!isAdmin) {
    return (
      <SafeAreaView style={styles.container}>
        <AdminScreenHeader title={isRTL ? 'الطلبات' : 'Orders'} />
        <AdminEmptyState
          variant="error"
          icon="shield-alert-outline"
          title={isRTL ? 'غير مصرّح' : 'Unauthorized'}
          body={isRTL ? 'هذه الصفحة للأدمن فقط' : 'Admins only'}
        />
      </SafeAreaView>
    );
  }

  // Pre-compute counts per status so the filter chips can show how many
  // orders sit in each bucket — saves the admin from clicking each tab
  // just to find where the work is.
  const counts = orders.reduce(
    (acc, o) => {
      acc.all++;
      if (o.status === 'pending') acc.pending++;
      else if (o.status === 'completed') acc.completed++;
      else if (CLOSED.includes(o.status)) acc.cancelled++;
      else acc.active++;
      return acc;
    },
    { all: 0, pending: 0, active: 0, completed: 0, cancelled: 0 } as Record<FilterKey, number>
  );

  const FILTERS: AdminFilterChip<FilterKey>[] = [
    { key: 'all', ar: 'الكل', en: 'All', count: counts.all },
    { key: 'pending', ar: 'بانتظار العروض', en: 'Awaiting offers', count: counts.pending },
    { key: 'active', ar: 'قيد التنفيذ', en: 'In progress', count: counts.active },
    { key: 'completed', ar: 'مكتملة', en: 'Completed', count: counts.completed },
    { key: 'cancelled', ar: 'ملغاة أو منتهية', en: 'Cancelled or expired', count: counts.cancelled },
  ];

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <AdminScreenHeader
        title={
          person
            ? isRTL ? `طلبات ${params.name || 'المستخدم'}` : `Orders of ${params.name || 'this person'}`
            : isRTL ? 'إدارة الطلبات' : 'Orders Management'
        }
        subtitle={
          isRTL ? `${visible.length} من ${orders.length}` : `${visible.length} of ${orders.length}`
        }
        rightIcon="refresh"
        onRightPress={() => {
          setRefreshing(true);
          load();
        }}
        rightLabel={isRTL ? 'تحديث' : 'Refresh'}
      />

      <AdminSearchBar
        value={search}
        onChangeText={setSearch}
        placeholder={
          isRTL ? 'ابحث برقم الطلب أو الجهاز أو الهاتف' : 'Search by request no., device or phone'
        }
        resultCount={search.trim() ? visible.length : undefined}
      />

      <AdminFilterChips<FilterKey> filters={FILTERS} value={filter} onChange={setFilter} />

      <ScrollView
        contentContainerStyle={{ padding: SPACING.lg, paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              load();
            }}
            tintColor={COLORS.primary}
          />
        }
      >
        {loading ? (
          <GearLoader size={48} style={{ marginTop: 40 }} />
        ) : loadFailed && orders.length === 0 ? (
          <ErrorState onRetry={() => { setLoading(true); void load(); }} />
        ) : visible.length === 0 ? (
          <AdminEmptyState
            icon="clipboard-text-outline"
            title={
              search.trim() || filter !== 'all'
                ? isRTL
                  ? 'لا توجد نتائج مطابقة'
                  : 'No matching results'
                : isRTL
                  ? 'لا توجد طلبات بعد'
                  : 'No orders yet'
            }
            body={
              search.trim() || filter !== 'all'
                ? isRTL
                  ? 'جرّب تعديل الفلتر أو البحث'
                  : 'Try a different filter or search term'
                : isRTL
                  ? 'ستظهر الطلبات هنا فور إنشائها'
                  : 'Orders appear here as soon as they are created'
            }
            ctaLabel={
              search.trim() || filter !== 'all'
                ? isRTL
                  ? 'مسح الفلاتر'
                  : 'Clear filters'
                : undefined
            }
            onCtaPress={() => {
              setSearch('');
              setFilter('all');
            }}
          />
        ) : (
          visible.map((o) => {
            const meta = STATUS_META(o.status, isRTL);
            const tone = orderStatusTone(o.status);
            const price = o.accepted_offer_amount ?? o.final_price ?? o.estimated_price ?? 0;
            const customerName = Array.isArray(o.customer)
              ? (o.customer[0]?.name ?? '')
              : (o.customer?.name ?? '');
            return (
              <TouchableOpacity
                key={o.id}
                style={styles.card}
                activeOpacity={0.8}
                onPress={() =>
                  router.push({ pathname: '/admin-order-detail', params: { id: o.id } })
                }
              >
                <View style={styles.cardNumRow}>
                  <View style={styles.numBadge}>
                    <MaterialCommunityIcons name="pound" size={12} color={COLORS.primary} />
                    <Text style={styles.numBadgeText}>{o.order_number ?? '—'}</Text>
                  </View>
                  {o.created_at && (
                    <Text style={styles.date}>{fmtAdminDate(o.created_at, isRTL)}</Text>
                  )}
                </View>
                <View style={styles.cardTop}>
                  <Text style={styles.device} numberOfLines={1}>
                    {deviceName(o.device_brand, o.device_model) ||
                      (isRTL ? 'طلب' : 'Order')}
                  </Text>
                  <AdminStatusPill label={meta.label} tone={tone.tone} icon={tone.icon} />
                </View>
                <View style={styles.cardBottom}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.metaPrimary} numberOfLines={1}>
                      {customerName || (isRTL ? 'بدون اسم' : 'No name')}
                    </Text>
                    {!!o.customer_phone && (
                      <Text style={styles.metaSecondary} numberOfLines={1}>
                        {o.customer_phone}
                      </Text>
                    )}
                  </View>
                  <Text style={styles.price}>
                    {'\u2066'}<Riyal />{' '}
                    {Number(price).toLocaleString('en-US')}{'\u2069'}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })
        )}
        {!loading && orders.length >= limit && (
          <Button
            title={isRTL ? 'عرض طلبات أقدم' : 'Show older orders'}
            variant="outline"
            loading={refreshing}
            onPress={() => {
              setRefreshing(true);
              setLimit(limit + PAGE);
            }}
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (C: any, isRTL: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.background },
    cardNumRow: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 8,
    },
    numBadge: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: 2,
      backgroundColor: C.primary + '15',
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 999,
    },
    numBadgeText: { color: C.primary, fontWeight: '700', fontSize: 11 },
    card: {
      backgroundColor: C.card,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: C.border,
      padding: 16,
      marginBottom: 14,
      shadowColor: '#000',
      shadowOpacity: 0.06,
      shadowRadius: 10,
      shadowOffset: { width: 0, height: 4 },
      elevation: 2,
    },
    cardTop: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    device: { color: C.text, fontWeight: '700', fontSize: 15, flex: 1 },
    cardBottom: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: 8,
    },
    metaPrimary: {
      color: C.text,
      fontSize: 14,
      fontWeight: '700',
      textAlign: isRTL ? 'right' : 'left',
    },
    metaSecondary: {
      color: C.textSecondary,
      fontSize: 12,
      marginTop: 2,
      textAlign: isRTL ? 'right' : 'left',
    },
    price: { color: C.primary, fontWeight: '700', fontSize: 14 },
    date: { color: C.textLight, fontSize: 11, marginTop: 6, textAlign: isRTL ? 'right' : 'left' },
  });
