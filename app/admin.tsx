import { realEmail } from '../utils/realEmail';
import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useIsAdmin } from '../hooks/useAdminGuard';
import { usePermissions } from '../hooks/usePermissions';
import { getColors, SPACING } from '../constants/theme';
import { safeBack } from '../utils/navigation';
import { supabase } from '../services/supabaseClient';
import {
  AdminSectionLabel,
  AdminStatTile,
  AdminAttentionBar,
  AdminQuickAction,
  AdminActivityRow,
  AdminEmptyState,
  adminTimeAgo,
  ADMIN_GUTTER,
} from '../components/admin/AdminUI';
import { formatAppTimeOnly } from '../lib/formatDate';
import { logger } from '../utils/logger';
import { Riyal } from '../components/Riyal';
import { ORDER_STATUS_LABELS_AR, ORDER_STATUS_LABELS_EN } from '../types/order';
import ScreenHeader from '../components/ui/ScreenHeader';
import HeaderAction from '../components/ui/HeaderAction';
import HeroCard from '../components/ui/HeroCard';
import { ListGroup, ListRow } from '../components/ui/ListGroup';
import { deviceName } from '../utils/deviceName';
import ErrorState from '../components/ErrorState';

interface Stats {
  totalUsers: number;
  totalTechnicians: number;
  totalOrders: number;
  totalListings: number;
  revenue: number;
  pendingVerifications: number;
  pendingCouriers: number;
  pendingListings: number;
  unreadThreads: number;
  // New: week-over-week deltas used as trend hints on stat tiles.
  newUsersThisWeek: number;
  newOrdersThisWeek: number;
  newListingsThisWeek: number;
  newTechniciansThisWeek: number;
  ordersToday: number;
  revenueToday: number;
}

type ActivityItem = {
  id: string;
  kind: 'order' | 'listing' | 'user' | 'technician';
  title: string;
  meta: string;
  time: string;
  raw: string; // ISO for sort
  onPress?: () => void;
};

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export default function AdminDashboardScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const { user, userProfile, signOut } = useAuth();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';

  const { isAdmin, checking: adminChecking } = useIsAdmin();
  const { can } = usePermissions();
  const [stats, setStats] = useState<Stats>({
    totalUsers: 0, totalTechnicians: 0, totalOrders: 0, totalListings: 0,
    revenue: 0, pendingVerifications: 0, pendingCouriers: 0, pendingListings: 0, unreadThreads: 0,
    newUsersThisWeek: 0, newOrdersThisWeek: 0, newListingsThisWeek: 0,
    newTechniciansThisWeek: 0, ordersToday: 0, revenueToday: 0,
  });
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);

  const weekAgoIso = useMemo(() => new Date(Date.now() - WEEK_MS).toISOString(), []);
  const dayStartIso = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }, []);

  const loadStats = async () => {
    try {
      const results = await Promise.all([
        supabase.from('users').select('*', { count: 'exact', head: true }),
        supabase.from('technicians').select('*', { count: 'exact', head: true }).eq('verification_status', 'approved'),
        supabase.from('orders').select('*', { count: 'exact', head: true }),
        supabase.from('market_listings').select('*', { count: 'exact', head: true }),
        supabase.from('technicians').select('*', { count: 'exact', head: true }).eq('verification_status', 'submitted'),
        supabase.from('couriers').select('*', { count: 'exact', head: true }).in('verification_status', ['submitted', 'pending']),
        supabase.from('market_listings').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
        supabase.from('support_threads').select('*', { count: 'exact', head: true }).eq('unread_for_admin', true),
        supabase.from('orders').select('accepted_offer_amount, final_price, estimated_price').eq('status', 'completed'),
        supabase.from('users').select('*', { count: 'exact', head: true }).gte('created_at', weekAgoIso),
        supabase.from('orders').select('*', { count: 'exact', head: true }).gte('created_at', weekAgoIso),
        supabase.from('market_listings').select('*', { count: 'exact', head: true }).gte('created_at', weekAgoIso),
        supabase.from('technicians').select('*', { count: 'exact', head: true }).gte('created_at', weekAgoIso),
        supabase.from('orders').select('*', { count: 'exact', head: true }).gte('created_at', dayStartIso),
        supabase.from('orders').select('accepted_offer_amount, final_price, estimated_price').eq('status', 'completed').gte('created_at', dayStartIso),
        supabase
          .from('orders')
          .select('id, order_number, device_brand, device_model, status, created_at')
          .order('created_at', { ascending: false })
          .limit(5),
        supabase
          .from('market_listings')
          .select('id, title, status, created_at')
          .order('created_at', { ascending: false })
          .limit(5),
        supabase
          .from('users')
          .select('id, name, phone, created_at')
          .order('created_at', { ascending: false })
          .limit(5),
      ]);
      // A failed query must not read as "0 orders, 0 revenue".
      const failed = results.find((r) => r.error);
      if (failed?.error) throw failed.error;
      const [
        { count: totalUsers },
        { count: totalTechnicians },
        { count: totalOrders },
        { count: totalListings },
        { count: pendingVerifications },
        { count: pendingCouriers },
        { count: pendingListings },
        { count: unreadThreads },
        { data: completed },
        // Week-over-week growth queries — each is a fast COUNT(head:true)
        // so the dashboard load stays within a single Promise.all batch.
        { count: newUsersThisWeek },
        { count: newOrdersThisWeek },
        { count: newListingsThisWeek },
        { count: newTechniciansThisWeek },
        { count: ordersToday },
        { data: completedToday },
        // Recent activity tails — five most recent of each type.
        { data: recentOrders },
        { data: recentListings },
        { data: recentUsers },
      ] = results;

      const revenue = (completed ?? []).reduce(
        (sum: number, o: any) => sum + Number(o.accepted_offer_amount ?? o.final_price ?? o.estimated_price ?? 0),
        0
      );
      const revenueToday = (completedToday ?? []).reduce(
        (sum: number, o: any) => sum + Number(o.accepted_offer_amount ?? o.final_price ?? o.estimated_price ?? 0),
        0
      );

      setStats({
        totalUsers: totalUsers ?? 0,
        totalTechnicians: totalTechnicians ?? 0,
        totalOrders: totalOrders ?? 0,
        totalListings: totalListings ?? 0,
        revenue,
        pendingVerifications: pendingVerifications ?? 0,
        pendingCouriers: pendingCouriers ?? 0,
        pendingListings: pendingListings ?? 0,
        unreadThreads: unreadThreads ?? 0,
        newUsersThisWeek: newUsersThisWeek ?? 0,
        newOrdersThisWeek: newOrdersThisWeek ?? 0,
        newListingsThisWeek: newListingsThisWeek ?? 0,
        newTechniciansThisWeek: newTechniciansThisWeek ?? 0,
        ordersToday: ordersToday ?? 0,
        revenueToday,
      });

      // Merge the three "recent" queries into a single chronologically
      // sorted activity feed. We cap at six rows so the dashboard stays
      // glanceable instead of turning into an event log.
      const merged: ActivityItem[] = [
        ...((recentOrders ?? []) as any[]).map((o) => ({
          id: `o:${o.id}`,
          kind: 'order' as const,
          title:
            (o.order_number ? `#${o.order_number} · ` : '') +
            (deviceName(o.device_brand, o.device_model) ||
              (isRTL ? 'طلب جديد' : 'New order')),
          meta:
            (isRTL ? 'الحالة: ' : 'Status: ') +
            ((isRTL ? ORDER_STATUS_LABELS_AR : ORDER_STATUS_LABELS_EN)[
              o.status as keyof typeof ORDER_STATUS_LABELS_AR
            ] ?? o.status),
          time: adminTimeAgo(o.created_at, isRTL),
          raw: o.created_at,
          onPress: () => router.push({ pathname: '/admin-order-detail', params: { id: o.id } } as any),
        })),
        ...((recentListings ?? []) as any[]).map((l) => ({
          id: `l:${l.id}`,
          kind: 'listing' as const,
          title: l.title || (isRTL ? 'إعلان جديد' : 'New listing'),
          meta: (isRTL ? 'الحالة: ' : 'Status: ') + l.status,
          time: adminTimeAgo(l.created_at, isRTL),
          raw: l.created_at,
          onPress: () => router.push('/admin-market' as any),
        })),
        ...((recentUsers ?? []) as any[]).map((u) => ({
          id: `u:${u.id}`,
          kind: 'user' as const,
          title: u.name || u.phone || (isRTL ? 'مستخدم جديد' : 'New user'),
          meta: u.phone || '',
          time: adminTimeAgo(u.created_at, isRTL),
          raw: u.created_at,
          onPress: () => router.push('/admin-users' as any),
        })),
      ]
        .filter((x) => x.raw)
        .sort((a, b) => new Date(b.raw).getTime() - new Date(a.raw).getTime())
        .slice(0, 3);
      setActivity(merged);
      setLastRefresh(new Date());
      setLoadFailed(false);
    } catch {
      // Keep prior data on screen; with none yet, the error state offers a retry.
      setLoadFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (isAdmin) loadStats();
  }, [isAdmin]);

  const s = styles(COLORS, isRTL);

  if (adminChecking) {
    return (
      <SafeAreaView style={[s.container, { justifyContent: 'center', alignItems: 'center' }]}>
        <ActivityIndicator color={COLORS.primary} size="large" />
      </SafeAreaView>
    );
  }

  if (!isAdmin) {
    return (
      <SafeAreaView style={s.container}>
        <ScreenHeader title={isRTL ? 'الإدارة' : 'Admin'} onBack={() => safeBack()} />
        <AdminEmptyState
          variant="error"
          icon="shield-alert-outline"
          title={isRTL ? 'غير مصرّح' : 'Unauthorized'}
          body={isRTL ? 'هذه الصفحة للأدمن فقط' : 'This page is restricted to admins'}
        />
      </SafeAreaView>
    );
  }

  // Total items needing the admin's attention right now. Drives the
  // attention bar visibility above the stats.
  const needsAttention =
    (stats.pendingVerifications ?? 0) +
    (stats.pendingCouriers ?? 0) +
    (stats.pendingListings ?? 0) +
    (stats.unreadThreads ?? 0);

  // Pick the most pressing destination for the attention bar's CTA.
  const attentionTarget =
    stats.unreadThreads > 0 ? '/admin-support'
      : stats.pendingVerifications > 0 ? '/admin-verifications'
      : stats.pendingCouriers > 0 ? '/admin-couriers'
      : '/admin-market';

  const greetingName =
    (userProfile as any)?.name?.split(' ')[0] ||
    realEmail(user?.email).split('@')[0] ||
    (isRTL ? 'الأدمن' : 'admin');

  const lastRefreshLabel = lastRefresh
    ? (isRTL
        ? `آخر تحديث ${formatAppTimeOnly(lastRefresh, true)}`
        : `Updated ${formatAppTimeOnly(lastRefresh, false)}`)
    : null;

  return (
    <SafeAreaView style={s.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <ScreenHeader
        title={isRTL ? 'لوحة الإدارة' : 'Admin panel'}
        subtitle={lastRefreshLabel ?? undefined}
        onBack={() => safeBack('/(customer)')}
        right={
          <HeaderAction
            icon="refresh"
            onPress={() => { setRefreshing(true); loadStats(); }}
            accessibilityLabel={isRTL ? 'تحديث' : 'Refresh'}
          />
        }
      />

      {loadFailed && !lastRefresh ? (
        <ErrorState onRetry={() => { setLoading(true); void loadStats(); }} />
      ) : (
      <ScrollView
        contentContainerStyle={{ padding: ADMIN_GUTTER, paddingBottom: 80 }}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); loadStats(); }}
            tintColor={COLORS.primary}
          />
        }
      >
        {/* ── Greeting hero — admin identity + key today metrics ──── */}
        <TouchableOpacity onPress={() => router.push('/admin-reports' as any)} activeOpacity={0.9} accessibilityRole="button">
          <HeroCard watermark="shield-crown-outline" style={s.hero}>
            <Text style={s.heroEyebrow}>
              {isRTL ? `أهلاً يا ${greetingName}، إجمالي الإيرادات` : `Hi ${greetingName}, total revenue`}
            </Text>
            <Text style={s.heroValue}>
              {'\u2066'}<Riyal /> {loading ? '···' : stats.revenue.toLocaleString('en-US')}{'\u2069'}
            </Text>
            <View style={s.heroMetrics}>
              <View style={s.heroMetric}>
                <Text style={s.heroMetricLabel}>{isRTL ? 'إيرادات اليوم' : "Today's revenue"}</Text>
                <Text style={s.heroMetricValue}>
                  {'\u2066'}<Riyal /> {stats.revenueToday.toLocaleString('en-US')}{'\u2069'}
                </Text>
              </View>
              <View style={s.heroMetric}>
                <Text style={s.heroMetricLabel}>{isRTL ? 'طلبات اليوم' : 'Orders today'}</Text>
                <Text style={s.heroMetricValue}>{stats.ordersToday}</Text>
              </View>
            </View>
          </HeroCard>
        </TouchableOpacity>

        {/* ── Needs attention alert ───────────────────────────────── */}
        <AdminAttentionBar
          count={needsAttention}
          title={
            isRTL
              ? needsAttention === 1 ? 'عنصر واحد يحتاج مراجعتك' : `${needsAttention} عناصر تحتاج مراجعتك`
              : `${needsAttention} items need your attention`
          }
          body={
            [
              stats.pendingVerifications > 0
                ? (isRTL ? `${stats.pendingVerifications} طلبات فنيين` : `${stats.pendingVerifications} technician applications`)
                : null,
              stats.pendingCouriers > 0
                ? (isRTL ? `${stats.pendingCouriers} طلبات مناديب` : `${stats.pendingCouriers} courier applications`)
                : null,
              stats.pendingListings > 0
                ? (isRTL ? `${stats.pendingListings} إعلانات معلّقة` : `${stats.pendingListings} pending listings`)
                : null,
              stats.unreadThreads > 0
                ? (isRTL ? stats.unreadThreads === 1 ? 'رسالة دعم واحدة' : `${stats.unreadThreads} رسائل دعم` : `${stats.unreadThreads} unread support threads`)
                : null,
            ].filter(Boolean).join(' · ')
          }
          ctaLabel={isRTL ? 'مراجعة' : 'Review'}
          onPress={() => router.push(attentionTarget as any)}
        />

        {/* ── Quick action shortcuts — single tap to the most-used flows */}
        <AdminSectionLabel
          icon="flash-outline"
          text={isRTL ? 'إجراءات سريعة' : 'Quick actions'}
        />
        <View style={s.quickRow}>
          <AdminQuickAction
            icon="account-check-outline"
            label={isRTL ? 'الفنيون' : 'Technicians'}
            badge={stats.pendingVerifications}
            color="#8b5cf6"
            onPress={() => router.push('/admin-verifications' as any)}
          />
          <AdminQuickAction
            icon="storefront-check-outline"
            label={isRTL ? 'الإعلانات' : 'Listings'}
            badge={stats.pendingListings}
            color="#f59e0b"
            onPress={() => router.push('/admin-market' as any)}
          />
          <AdminQuickAction
            icon="forum-outline"
            label={isRTL ? 'الدعم' : 'Support'}
            badge={stats.unreadThreads}
            color="#06b6d4"
            onPress={() => router.push('/admin-support' as any)}
          />
          <AdminQuickAction
            icon="bullhorn-outline"
            label={isRTL ? 'إشعار' : 'Broadcast'}
            color="#ec4899"
            onPress={() => router.push('/admin-broadcasts' as any)}
          />
        </View>

        {/* ── Platform Overview — preserved exactly, with new trend hints */}
        <AdminSectionLabel
          icon="view-dashboard-outline"
          text={isRTL ? 'نظرة عامة على المنصة' : 'Platform Overview'}
          hint={isRTL ? 'آخر 7 أيام' : 'last 7 days'}
        />
        <View style={s.statsGrid}>
          <AdminStatTile
            icon="account-multiple" label={isRTL ? 'المستخدمون' : 'Users'}
            value={stats.totalUsers.toLocaleString('en-US')}
            color="#10b981" loading={loading}
            hint={stats.newUsersThisWeek > 0
              ? (isRTL ? `+${stats.newUsersThisWeek} هذا الأسبوع` : `+${stats.newUsersThisWeek} this week`)
              : undefined}
            onPress={() => router.push('/admin-users' as any)}
          />
          <AdminStatTile
            icon="account-wrench" label={isRTL ? 'الفنيون' : 'Technicians'}
            value={stats.totalTechnicians.toLocaleString('en-US')}
            color="#8b5cf6" loading={loading}
            hint={stats.newTechniciansThisWeek > 0
              ? (isRTL ? `+${stats.newTechniciansThisWeek} هذا الأسبوع` : `+${stats.newTechniciansThisWeek} this week`)
              : undefined}
            onPress={() => router.push('/admin-verifications' as any)}
          />
          <AdminStatTile
            icon="clipboard-text" label={isRTL ? 'الطلبات' : 'Orders'}
            value={stats.totalOrders.toLocaleString('en-US')}
            color="#3b82f6" loading={loading}
            hint={stats.newOrdersThisWeek > 0
              ? (isRTL ? `+${stats.newOrdersThisWeek} هذا الأسبوع` : `+${stats.newOrdersThisWeek} this week`)
              : undefined}
            onPress={() => router.push('/admin-orders' as any)}
          />
          <AdminStatTile
            icon="storefront" label={isRTL ? 'الإعلانات' : 'Listings'}
            value={stats.totalListings.toLocaleString('en-US')}
            color="#f59e0b" loading={loading}
            hint={stats.newListingsThisWeek > 0
              ? (isRTL ? `+${stats.newListingsThisWeek} هذا الأسبوع` : `+${stats.newListingsThisWeek} this week`)
              : undefined}
            onPress={() => router.push('/admin-market' as any)}
          />
        </View>

        {/* ── Recent activity feed (new) ──────────────────────────── */}
        {activity.length > 0 ? (
          <>
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <AdminSectionLabel
                  icon="pulse"
                  text={isRTL ? 'النشاط الأخير' : 'Recent activity'}
                />
              </View>
              <TouchableOpacity
                onPress={() => router.push('/admin-activity' as any)}
                style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 2, paddingHorizontal: 8, paddingVertical: 4 }}
                accessibilityRole="button"
                accessibilityLabel={isRTL ? 'عرض كل النشاط' : 'View all activity'}
              >
                <Text style={{ color: COLORS.primary, fontWeight: '700', fontSize: 13 }}>
                  {isRTL ? 'عرض الكل' : 'View all'}
                </Text>
                <MaterialCommunityIcons name={isRTL ? 'chevron-left' : 'chevron-right'} size={18} color={COLORS.primary} />
              </TouchableOpacity>
            </View>
            {activity.map((a) => (
              <AdminActivityRow
                key={a.id}
                icon={
                  a.kind === 'order' ? 'clipboard-text-outline'
                    : a.kind === 'listing' ? 'storefront-outline'
                    : a.kind === 'technician' ? 'account-wrench-outline'
                    : 'account-plus-outline'
                }
                iconColor={
                  a.kind === 'order' ? '#3b82f6'
                    : a.kind === 'listing' ? '#f59e0b'
                    : a.kind === 'technician' ? '#8b5cf6'
                    : '#10b981'
                }
                title={a.title}
                meta={a.meta}
                time={a.time}
                onPress={a.onPress}
              />
            ))}
          </>
        ) : null}

        {/* On a computer the side menu (web/AdminSidebar) replaces these lists. */}
        {Platform.OS !== 'web' && (
        <>
        {/* ── Operations — every existing action card preserved ──── */}
        <ListGroup title={isRTL ? 'العمليات' : 'Operations'} style={s.group}>
        <ListRow
          icon="account-check" color="#8b5cf6"
          label={isRTL ? 'إدارة الفنيين' : 'Technician Management'}
          caption={isRTL ? 'مراجعة الطلبات وتفعيل الفني المتنقل' : 'Review applications, toggle mobile technicians'}
          badge={stats.pendingVerifications}
          onPress={() => router.push('/admin-verifications')}
        />
        <ListRow
          icon="moped" color="#f97316"
          label={isRTL ? 'المناديب والتوصيل' : 'Couriers & Dispatch'}
          caption={isRTL ? 'مراجعة تسجيل المناديب ومتابعة مهمات التوصيل' : 'Review courier applications, monitor delivery tasks'}
          onPress={() => router.push('/admin-couriers' as any)}
        />
        <ListRow
          icon="card-account-details-outline" color="#0EA5A4"
          label={isRTL ? 'توثيق المستخدمين' : 'User ID Verifications'}
          caption={isRTL ? 'مراجعة طلبات توثيق الهوية / الإقامة' : 'Review Saudi ID / Iqama applications'}
          onPress={() => router.push('/admin-user-verifications' as any)}
        />
        <ListRow
          icon="clipboard-list-outline" color="#3b82f6"
          label={isRTL ? 'إدارة الطلبات' : 'Orders Management'}
          caption={isRTL ? 'متابعة جميع طلبات الإصلاح وحالاتها' : 'Track all repair orders and their status'}
          onPress={() => router.push('/admin-orders')}
        />
        <ListRow
          icon="shield-check-outline" color="#8b5cf6"
          label={isRTL ? 'ضمانات الإصلاح' : 'Repair Warranties'}
          caption={isRTL ? 'متابعة الضمانات السارية والمنتهية لكل إصلاح' : 'Track active & expired warranties per repair'}
          onPress={() => router.push('/admin-warranties' as any)}
        />
        <ListRow
          icon="storefront-outline" color="#f59e0b"
          label={isRTL ? 'إعلانات السوق' : 'Market Listings'}
          caption={isRTL ? 'الموافقة على الإعلانات المعلّقة أو رفضها' : 'Approve or reject pending listings'}
          badge={stats.pendingListings}
          onPress={() => router.push('/admin-market')}
        />
        <ListRow
          icon="account-group-outline" color="#10b981"
          label={isRTL ? 'إدارة المستخدمين' : 'User Management'}
          caption={isRTL ? 'تصفّح وبحث في جميع حسابات المستخدمين' : 'Browse and search all user accounts'}
          onPress={() => router.push('/admin-users')}
        />
        <ListRow
          icon="chart-box-outline" color="#0ea5a4"
          label={isRTL ? 'التقارير' : 'Reports'}
          caption={isRTL ? 'الإيرادات، الطلبات، الفنيون، السوق، الخصومات' : 'Revenue, orders, technicians, market, discounts'}
          onPress={() => router.push('/admin-reports' as any)}
        />
        <ListRow
          icon="calculator-variant-outline" color="#16a34a"
          label={isRTL ? 'المحاسبة' : 'Accounting'}
          caption={isRTL ? 'الإيرادات، تكلفة القطع، صافي الربح وأرباح الفنيين' : 'Revenue, parts cost, net profit & technician earnings'}
          onPress={() => router.push('/admin-accounting' as any)}
        />
        <ListRow
          icon="bank-transfer-out" color="#0d9488"
          label={isRTL ? 'أرصدة وسحوبات الفنيين' : 'Technician payouts'}
          caption={isRTL ? 'الموافقة على السحب وتعديل الأرصدة' : 'Approve withdrawals and change balances'}
          onPress={() => router.push('/admin-payouts' as any)}
        />
        <ListRow
          icon="text-box-edit-outline" color="#6366f1"
          label={isRTL ? 'محتوى التطبيق' : 'App content'}
          caption={isRTL ? 'بيانات التواصل والأسئلة والشروط وأنواع الأجهزة' : 'Contact details, help, terms and device types'}
          onPress={() => router.push('/admin-content' as any)}
        />
        <ListRow
          icon="star-outline" color="#f59e0b"
          label={isRTL ? 'التقييمات والتعليقات' : 'Ratings & Reviews'}
          caption={isRTL ? 'متابعة تقييمات العملاء للفنيين' : 'Review customer ratings of technicians'}
          onPress={() => router.push('/admin-ratings' as any)}
        />
        <ListRow
          icon="truck-outline" color="#0ea5e9"
          label={isRTL ? 'موردو قطع الغيار' : 'Spare-parts Suppliers'}
          caption={isRTL ? 'إدارة موردي قطع الغيار للفنيين' : 'Manage spare-parts suppliers for technicians'}
          onPress={() => router.push('/admin-suppliers' as any)}
        />
        <ListRow
          icon="map-marker-radius" color="#06b6d4"
          label={isRTL ? 'مناطق الخدمة' : 'Service Areas'}
          caption={isRTL ? 'إدارة المناطق، المدن، الأحياء ورسوم التوصيل' : 'Manage regions, cities, neighborhoods & delivery fees'}
          onPress={() => router.push('/admin-service-areas' as any)}
        />
        <ListRow
          icon="tune-variant" color="#f59e0b"
          label={isRTL ? 'تسعير الإصلاح' : 'Repair Pricing'}
          caption={isRTL ? 'قواعد أسعار الإصلاح لكل جهاز/ماركة/موديل/عطل' : 'Pricing rules per device / brand / model / repair'}
          onPress={() => router.push('/admin-pricing-rules' as any)}
        />
        <ListRow
          icon="tag-multiple" color="#8b5cf6"
          label={isRTL ? 'الإكسسوارات والحماية' : 'Accessories & Protection'}
          caption={isRTL ? 'إدارة أسعار الإضافات في إنشاء الطلب' : 'Manage add-on pricing in request creation'}
          onPress={() => router.push('/admin-pricing-addons' as any)}
        />
        <ListRow
          icon="sale" color="#ec4899"
          label={isRTL ? 'عروض وخصومات' : 'Offers & Discounts'}
          caption={isRTL ? 'إنشاء وإدارة العروض الترويجية للعملاء' : 'Create & manage customer promotions'}
          onPress={() => router.push('/admin-offers' as any)}
        />
        </ListGroup>

        {/* ── Communication ───────────────────────────────────────── */}
        <ListGroup title={isRTL ? 'التواصل' : 'Communication'} style={s.group}>
        <ListRow
          icon="forum-outline" color="#06b6d4"
          label={isRTL ? 'صندوق الدعم' : 'Support inbox'}
          caption={isRTL ? 'محادثات الدعم مع العملاء' : 'Support conversations with customers'}
          badge={stats.unreadThreads}
          onPress={() => router.push('/admin-support')}
        />
        <ListRow
          icon="bullhorn-outline" color="#ec4899"
          label={isRTL ? 'الإشعارات العامة' : 'Broadcasts'}
          caption={isRTL ? 'إرسال إشعار لجميع المستخدمين' : 'Send a notification to all users'}
          onPress={() => router.push('/admin-broadcasts' as any)}
        />
        <ListRow
          icon="account-group-outline" color="#6366f1"
          label={isRTL ? 'مجتمع الفنيين' : 'Technician Community'}
          caption={isRTL ? 'إدارة المنشورات والتعليقات والبلاغات' : 'Manage posts, comments & reports'}
          onPress={() => router.push('/admin-community' as any)}
        />
        </ListGroup>

        {/* ── Finance ─────────────────────────────────────────────── */}
        {can('billing_management') && (
          <ListGroup title={isRTL ? 'المالية' : 'Finance'} style={s.group}>
            <ListRow
              icon="file-document-outline" color="#0ea5e9"
              label={isRTL ? 'الفوترة والفواتير' : 'Billing & Invoices'}
              caption={isRTL ? 'عرض الفواتير، المدفوعات، وإعدادات الفوترة' : 'View invoices, payments and billing settings'}
              onPress={() => router.push('/admin-billing' as any)}
            />
          </ListGroup>
        )}

        {/* ── Configuration ───────────────────────────────────────── */}
        <ListGroup title={isRTL ? 'الإعدادات' : 'Configuration'} style={s.group}>
        {can('staff_management') && (
          <ListRow
            icon="account-group-outline" color="#14b8a6"
            label={isRTL ? 'الفريق والصلاحيات' : 'Admin Team & Roles'}
            caption={isRTL ? 'إدارة الموظفين والأدوار والصلاحيات' : 'Manage staff, roles and permissions'}
            onPress={() => router.push('/admin-team' as any)}
          />
        )}
        <ListRow
          icon="tune-vertical" color="#6366f1"
          label={isRTL ? 'إعدادات المنصة' : 'Platform Settings'}
          caption={isRTL ? 'الرسوم، العمولة، وضع الصيانة، الإعلانات' : 'Fees, commission, maintenance mode, announcements'}
          onPress={() => router.push('/admin-platform-settings')}
        />
        <ListRow
          icon="ticket-percent-outline" color="#f59e0b"
          label={isRTL ? 'أكواد الخصم' : 'Discount codes'}
          caption={isRTL ? 'إنشاء وإدارة الأكواد الترويجية' : 'Create and manage promo codes'}
          onPress={() => router.push('/admin-discount-codes')}
        />
        </ListGroup>

        <ListGroup style={s.group}>
          <ListRow
            icon="logout"
            label={isRTL ? 'تسجيل الخروج' : 'Sign out'}
            danger
            onPress={async () => {
              try { await signOut(); } catch (e) { logger.warn('admin: sign-out failed', e); }
              router.replace('/role-selection');
            }}
          />
        </ListGroup>
        </>
        )}
      </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = (C: any, isRTL: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.background },
    title: { fontSize: 18, fontWeight: '700', },

    group: { marginTop: 24 },
    hero: { marginBottom: 16 },
    heroValue: { color: '#fff', fontSize: 34, lineHeight: 50, fontWeight: '700', textAlign: isRTL ? 'right' : 'left' },
    heroEyebrow: { color: '#ffffffd9', fontSize: 14, textAlign: isRTL ? 'right' : 'left' },
    heroMetrics: { flexDirection: isRTL ? 'row-reverse' : 'row', marginTop: 16, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ffffff4d' },
    heroMetric: { flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start', gap: 2 },
    heroMetricValue: { color: '#fff', fontSize: 18, fontWeight: '700' },
    heroMetricLabel: { color: '#ffffffcc', fontSize: 12 },

    quickRow: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      gap: 10,
    },

    statsGrid: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
  });


