import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { completionDate } from '../../utils/completionDate';
import { View, Text, StyleSheet, ScrollView, Dimensions, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { getColors, getShadows, SPACING, BORDER_RADIUS } from '../../constants/theme';
import { requests, auth } from '../../lib/supabase-api';
import { useApp } from '../../contexts/AppContext';
import { logger } from '../../utils/logger';
import * as walletService from '../../services/walletService';
import { describeWallet } from '../../utils/walletDisplay';
import { useAuth } from '../../contexts/AuthContext';
import { formatAppDate } from '../../lib/formatDate';
import { Riyal } from '../../components/Riyal';
import ErrorState from '../../components/ErrorState';
import { SkeletonOrderCard } from '../../components/SkeletonLoader';
import { getPlatformSettings } from '../../services/platformSettingsService';
import { getFriendlyError } from '../../utils/errorMessages';
import { jobNetEarning } from '../../utils/technicianEarnings';
import ScreenHeader from '../../components/ui/ScreenHeader';
import SegmentedTabs from '../../components/ui/SegmentedTabs';
import HeroCard from '../../components/ui/HeroCard';
import { ListGroup, ListRow } from '../../components/ui/ListGroup';
import EmptyState from '../../components/ui/EmptyState';
import { deviceName } from '../../utils/deviceName';

const { width } = Dimensions.get('window');

const PERIOD_TABS = [
  { id: 'today', labelAr: 'اليوم', labelEn: 'Today' },
  { id: 'week', labelAr: 'الأسبوع', labelEn: 'Week' },
  { id: 'month', labelAr: 'الشهر', labelEn: 'Month' },
  { id: 'all', labelAr: 'الكل', labelEn: 'All' },
];

export default function EarningsScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  
  const [selectedPeriod, setSelectedPeriod] = useState('today');
  // All completed jobs, fetched once; the period tabs filter this client-side
  // (they're the same dataset sliced by date, so re-fetching per tab was waste).
  const [completed, setCompleted] = useState<any[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const { user } = useAuth();
  const isRTL = language === 'ar';
  const styles = makeStyles(isRTL);
  const localStyles = makeLocalStyles(isRTL);
  const [wallet, setWallet] = useState<number | null>(null);
  const [commissionRate, setCommissionRate] = useState(0);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const walletView = describeWallet(wallet, isRTL);

  const load = useCallback(async () => {
    try {
      const currentUser = await auth.getCurrentUser();
      if (!currentUser) return;
      setErrorMessage(null);
      const [allOrders, bal, settings] = await Promise.all([
        requests.getMyOrders(),
        walletService.getWalletBalance(currentUser.id),
        getPlatformSettings(),
      ]);
      setCompleted(
        (allOrders as any[]).filter(
          (o) => o.technician_id === currentUser.id && o.status === 'completed'
        )
      );
      setWallet(bal);
      setCommissionRate(settings.commissionRate);
    } catch (error) {
      logger.error('Error loading earnings:', error);
      setErrorMessage(getFriendlyError(error, language));
    } finally {
      setLoading(false);
    }
  }, [language]);

  useEffect(() => {
    load();
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  // After commission and spare parts, so it matches what the wallet does.
  const netOf = useCallback((o: any): number => jobNetEarning(o, commissionRate), [commissionRate]);

  // Period filtering + totals, recomputed from the single fetched dataset.
  const { orders, earnings } = useMemo(() => {
    const now = Date.now();
    const cutoff =
      selectedPeriod === 'week' ? now - 7 * 24 * 60 * 60 * 1000
      : selectedPeriod === 'month' ? now - 30 * 24 * 60 * 60 * 1000
      : null;
    const today = new Date().toDateString();
    const filtered = completed.filter((o) => {
      if (selectedPeriod === 'today') return new Date(completionDate(o) ?? 0).toDateString() === today;
      if (cutoff !== null) return new Date(completionDate(o) ?? 0).getTime() >= cutoff;
      return true; // 'all'
    });
    const total = filtered.reduce((sum, o) => sum + netOf(o), 0);
    return {
      orders: filtered,
      earnings: { total, orders: filtered.length, average: filtered.length > 0 ? total / filtered.length : 0 },
    };
  }, [completed, selectedPeriod, netOf]);

  const renderEarningCard = (order: any) => (
    <View
      key={order.id}
      style={[styles.earningCard, { backgroundColor: COLORS.card }, SHADOWS.small]}
    >
      <View style={styles.earningHeader}>
        <View style={styles.earningInfo}>
          <Text style={[styles.earningTitle, { color: COLORS.text }]}>
            {deviceName(order.device_brand, order.device_model)}
          </Text>
          <Text style={[styles.earningDate, { color: COLORS.textSecondary }]}>
            {formatAppDate(completionDate(order), isRTL)}
          </Text>
        </View>
        <View style={[styles.earningAmount, { backgroundColor: COLORS.primary + '15' }]}>
          <Text style={[styles.earningAmountText, { color: COLORS.primary }]}>
            +{'\u2066'}<Riyal /> {netOf(order)}{'\u2069'}
          </Text>
        </View>
      </View>
    </View>
  );

  const header = (
    <ScreenHeader title={language === 'ar' ? 'الأرباح' : 'Earnings'} onBack={() => router.back()} />
  );

  if (loading || (errorMessage && completed.length === 0)) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]}>
        {header}
        {loading ? (
          <View style={{ padding: SPACING.md }}>
            <SkeletonOrderCard />
            <SkeletonOrderCard />
            <SkeletonOrderCard />
          </View>
        ) : (
          <ErrorState message={errorMessage ?? ''} onRetry={() => { setLoading(true); void load(); }} />
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]}>
      {header}

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 120 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} colors={[COLORS.primary]} />
        }
      >
        <HeroCard watermark="cash-multiple" style={styles.totalCard}>
          <Text style={styles.totalLabel}>{isRTL ? 'صافي الأرباح' : 'Net earnings'}</Text>
          <Text style={styles.totalAmount}>
            {'\u2066'}<Riyal /> {earnings.total.toFixed(2)}{'\u2069'}
          </Text>
          <Text style={styles.totalHint}>
            {isRTL ? 'بعد خصم العمولة وقطع الغيار' : 'After commission and spare parts'}
          </Text>
          <View style={styles.totalStats}>
            <View style={styles.totalStatItem}>
              <Text style={styles.totalStatLabel}>{isRTL ? 'طلبات مكتملة' : 'Completed jobs'}</Text>
              <Text style={styles.totalStatValue}>{earnings.orders}</Text>
            </View>
            <View style={styles.totalStatItem}>
              <Text style={styles.totalStatLabel}>{isRTL ? 'متوسط الربح' : 'Average'}</Text>
              <Text style={styles.totalStatValue}>
                {'\u2066'}<Riyal /> {earnings.average.toFixed(0)}{'\u2069'}
              </Text>
            </View>
          </View>
        </HeroCard>

        {/* Balance held for or owed by the technician. Payouts are handled by
            the operations team, so there is no withdraw button here. */}
        <ListGroup style={styles.balance}>
          <ListRow
            icon="wallet-outline"
            label={walletView.label}
            trailing={
              <Text style={[styles.balanceValue, { color: COLORS.primary }]}>
                {'\u2066'}<Riyal /> {walletView.amount === null ? '—' : walletView.amount.toFixed(2)}{'\u2069'}
              </Text>
            }
          />
        </ListGroup>

        {/* Period Tabs */}
        <SegmentedTabs
          value={selectedPeriod}
          onChange={setSelectedPeriod}
          style={styles.tabs}
          tabs={PERIOD_TABS.map((tab) => ({ key: tab.id, label: isRTL ? tab.labelAr : tab.labelEn }))}
        />

        {/* Earnings History */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: COLORS.text }]}>
            {language === 'ar' ? 'سجل الأرباح' : 'Earnings History'}
          </Text>
          
          {orders.length === 0 ? (
            <EmptyState
              icon="cash-remove"
              title={isRTL ? 'لا توجد أرباح في هذه الفترة' : 'No earnings in this period'}
              description={isRTL ? 'أرباحك تظهر هنا بعد إكمال أي طلب' : 'Earnings appear here once you complete a job'}
            />
          ) : (
            orders.map(renderEarningCard)
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeLocalStyles = (isRTL: boolean) => StyleSheet.create({
});

const makeStyles = (isRTL: boolean) => StyleSheet.create({
  container: {
    flex: 1,
  },
  totalCard: { margin: SPACING.md },
  totalLabel: { color: '#ffffffd9', fontSize: 14, textAlign: isRTL ? 'right' : 'left' },
  totalAmount: { color: '#fff', fontSize: 36, lineHeight: 52, fontWeight: '700', textAlign: isRTL ? 'right' : 'left' },
  totalHint: { color: '#ffffffd9', fontSize: 13, textAlign: isRTL ? 'right' : 'left' },
  totalStats: { flexDirection: isRTL ? 'row-reverse' : 'row', marginTop: 18, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ffffff4d' },
  totalStatItem: { flex: 1, alignItems: isRTL ? 'flex-end' : 'flex-start', gap: 2 },
  totalStatValue: { color: '#fff', fontSize: 18, fontWeight: '700' },
  totalStatLabel: { color: '#ffffffcc', fontSize: 12 },
  balance: { marginHorizontal: SPACING.md, marginBottom: SPACING.lg },
  balanceValue: { fontSize: 18, fontWeight: '700' },
  tabs: { marginHorizontal: SPACING.md, marginBottom: SPACING.lg },
  section: { paddingHorizontal: SPACING.md, marginBottom: SPACING.xl },
  sectionTitle: {
    textAlign: isRTL ? 'right' : 'left',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: SPACING.md,
  },
  earningCard: {
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.md,
  },
  earningHeader: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  earningInfo: {
    flex: 1,
  },
  earningTitle: {
    textAlign: isRTL ? 'right' : 'left',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: SPACING.xs,
  },
  earningDate: {
    textAlign: isRTL ? 'right' : 'left',
    fontSize: 12,
  },
  earningAmount: {
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderRadius: BORDER_RADIUS.md,
  },
  earningAmountText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
