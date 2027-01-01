import React, { useState, useEffect, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, SafeAreaView,
  Animated, StatusBar, Alert, Switch, ActivityIndicator, RefreshControl,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { getColors, getShadows, SPACING } from '../../constants/theme';
import { supabase } from '../../services/supabaseClient';
import { getTechnicianRating, listTechnicianReviews, type TechnicianReview } from '../../services/reviewService';
import { getWalletBalance } from '../../services/walletService';
import { describeWallet } from '../../utils/walletDisplay';
import Avatar from '../../components/Avatar';
import { logger } from '../../utils/logger';
import { TECH_NAV_HEIGHT } from '../../components/BottomNavTech';
import { Riyal } from '../../components/Riyal';
import ScreenHeader from '../../components/ui/ScreenHeader';
import HeaderAction from '../../components/ui/HeaderAction';
import HeroCard from '../../components/ui/HeroCard';
import HeroSwitch from '../../components/ui/HeroSwitch';
import { ListGroup, ListRow } from '../../components/ui/ListGroup';
import MiniStat from '../../components/ui/MiniStat';
import { realEmail } from '../../utils/realEmail';

/**
 * Technician profile — the "me" hub.
 *
 * This is the destination for everything personal/operational that the
 * three other tabs (Home / Requests / Jobs) shouldn't carry. New sections
 * live here intentionally:
 *
 *   1. Status toggle  — overall availability for repair work
 *   2. Stats row      — completed jobs, rating, years of experience
 *   3. Earnings & Commission — wallet balance + commission % breakdown,
 *                       link to the full earnings history screen
 *   4. Ratings & Reviews — average + count + recent reviews, READ-ONLY
 *   5. Menu items    — existing routes preserved (completed jobs, service
 *                       availability, earnings history, skills, notifications,
 *                       settings, support)
 *   6. Sign out
 *
 * Ratings rendering is strictly read-only — there is no edit, delete or
 * report affordance for the technician, by design.
 */
export default function TechnicianProfile() {
  const router = useRouter();
  const { language, isDark, toggleTheme } = useApp();
  const isRTL = language === 'ar';
  const C = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  const styles = createStyles(C, isRTL, SHADOWS);

  const { user: authUser, userProfile, signOut } = useAuth();

  const [stats, setStats] = useState<{
    total: number; completed: number; cancelled: number;
    rating: number; ratingCount: number; years: number;
  }>({ total: 0, completed: 0, cancelled: 0, rating: 0, ratingCount: 0, years: 0 });
  const [reviews, setReviews] = useState<TechnicianReview[]>([]);
  const [wallet, setWallet] = useState<number | null>(null);
  const walletView = describeWallet(wallet, isRTL);
  const [isAvailable, setIsAvailable] = useState(true);
  const [togglingAvailability, setTogglingAvailability] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Paint content instantly — the Stack navigator provides the entrance
  // motion, so a screen-level mount fade only adds perceived lag on tab-in.
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const slideAnim = useRef(new Animated.Value(0)).current;

  const load = async () => {
    if (!authUser?.id) { setLoading(false); return; }
    try {
      const [
        { count: total },
        { count: completed },
        { count: cancelled },
        { data: tech },
        ratingSummary,
        recentReviews,
        bal,
      ] = await Promise.all([
        supabase.from('orders').select('*', { count: 'exact', head: true }).eq('technician_id', authUser.id),
        supabase.from('orders').select('*', { count: 'exact', head: true }).eq('technician_id', authUser.id).eq('status', 'completed'),
        supabase.from('orders').select('*', { count: 'exact', head: true }).eq('technician_id', authUser.id).eq('status', 'cancelled'),
        supabase.from('technicians').select('years_of_experience, available').eq('user_id', authUser.id).maybeSingle(),
        getTechnicianRating(authUser.id).catch(() => null),
        listTechnicianReviews(authUser.id, 6).catch(() => []),
        getWalletBalance(authUser.id),
      ]);

      setStats({
        total: total ?? 0,
        completed: completed ?? 0,
        cancelled: cancelled ?? 0,
        rating: Number(ratingSummary?.average_rating ?? 0),
        ratingCount: Number(ratingSummary?.rating_count ?? 0),
        years: Number(tech?.years_of_experience ?? 0),
      });
      setReviews(recentReviews);
      setWallet(bal);
      if (tech && typeof tech.available === 'boolean') setIsAvailable(tech.available);
    } catch (e) {
      logger.warn('profile load failed', e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => { load(); }, [authUser?.id]);

  // Re-read on focus so values stay fresh when the technician comes back
  // from a job completion or an earnings withdrawal.
  useFocusEffect(
    React.useCallback(() => {
      load();
    }, [authUser?.id])
  );

  const toggleAvailability = async (next: boolean) => {
    if (!authUser?.id) return;
    const prev = isAvailable;
    setIsAvailable(next); // optimistic
    setTogglingAvailability(true);
    try {
      const { error } = await supabase
        .from('technicians')
        .update({ available: next })
        .eq('user_id', authUser.id);
      if (error) throw error;
    } catch (e) {
      // Persist failed — revert the optimistic switch and surface the error
      // rather than leaving a false availability state.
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

  const handleLogout = () => {
    Alert.alert(
      isRTL ? 'تسجيل الخروج' : 'Logout',
      isRTL ? 'هل أنت متأكد من تسجيل الخروج؟' : 'Are you sure you want to logout?',
      [
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
        { text: isRTL ? 'خروج' : 'Logout', style: 'destructive', onPress: async () => {
          try { await signOut(); } catch (e) { logger.warn('technician-profile: sign-out failed', e); }
          router.replace('/role-selection');
        }}
      ]
    );
  };

  const ratingHint = stats.rating > 0
    ? `★ ${stats.rating.toFixed(1)}${stats.ratingCount > 0 ? ` · ${stats.ratingCount}` : ''}`
    : (isRTL ? 'لا يوجد' : 'None yet');

  const isVerified = Boolean((userProfile as { is_verified?: boolean } | null)?.is_verified);

  const fmt = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 });

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={C.background} />

      <ScreenHeader
        title={isRTL ? 'ملف الفني' : 'My Profile'}
        right={<HeaderAction icon="settings-outline" onPress={() => router.push('/settings')} accessibilityLabel={isRTL ? 'الإعدادات' : 'Settings'} />}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: TECH_NAV_HEIGHT + 24 }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); load(); }}
            tintColor={C.primary}
          />
        }
      >
        <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>

          <HeroCard watermark="account-wrench-outline" muted={!isAvailable} style={styles.hero}>
            <View style={styles.identity}>
              <Avatar name={userProfile?.name} uri={userProfile?.avatar_url} size={68} style={styles.avatar} />
              <View style={{ flex: 1 }}>
                <Text style={styles.userName} numberOfLines={2}>
                  {userProfile?.name || (isRTL ? 'فني معتمد' : 'Certified Tech')}
                </Text>
                <Text style={styles.userEmail} numberOfLines={1}>
                  {realEmail(userProfile?.email) || realEmail(authUser?.email) || (isRTL ? 'فني صيانة' : 'Repair Technician')}
                </Text>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={isVerified}
                  onPress={() => router.push('/verify-identity' as any)}
                  hitSlop={8}
                  style={styles.verifyChip}
                >
                  <MaterialIcons name={isVerified ? 'verified' : 'shield'} size={14} color="#fff" />
                  <Text style={styles.verifyText}>
                    {isVerified
                      ? (isRTL ? 'حساب موثّق' : 'Verified account')
                      : (isRTL ? 'احصل على علامة التوثيق' : 'Get verified')}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Availability: same write as the Home dashboard, so the two
                stay in sync. */}
            <View style={styles.statusRow}>
              <Text style={styles.statusLabel}>
                {isAvailable
                  ? (isRTL ? 'متاح لاستلام طلبات' : 'Available for work')
                  : (isRTL ? 'غير متاح حالياً' : 'Off duty')}
              </Text>
              <HeroSwitch
                value={isAvailable}
                onValueChange={toggleAvailability}
                disabled={togglingAvailability}
                accessibilityLabel={isRTL ? 'متاح لاستلام طلبات' : 'Available for work'}
              />
            </View>
          </HeroCard>

          <View style={styles.statsRow}>
            <MiniStat icon="check-circle-outline" color="#10B981" value={String(stats.completed)} label={isRTL ? 'مكتملة' : 'Completed'} />
            <MiniStat
              icon="star-outline"
              color="#F59E0B"
              value={stats.rating > 0 ? stats.rating.toFixed(1) : '—'}
              label={isRTL ? 'التقييم' : 'Rating'}
            />
            <MiniStat icon="briefcase-outline" color="#3B82F6" value={stats.years > 0 ? `+${stats.years}` : '—'} label={isRTL ? 'سنوات الخبرة' : 'Years'} />
          </View>

          <ListGroup title={isRTL ? 'شغلي' : 'My work'}>
            {/* The profile states the total only; the breakdown is on the
                earnings screen. */}
            <ListRow
              icon="wallet-outline"
              label={isRTL ? 'الأرباح' : 'Earnings'}
              caption={walletView.label}
              onPress={() => router.push('/(technician)/earnings')}
              trailing={
                loading ? (
                  <ActivityIndicator color={C.primary} />
                ) : (
                  <Text style={styles.earnings}>
                    {'\u2066'}<Riyal /> {walletView.amount === null ? '—' : fmt(walletView.amount)}{'\u2069'}
                  </Text>
                )
              }
            />
            <ListRow
              icon="clipboard-check-outline"
              label={isRTL ? 'طلباتي المكتملة' : 'Completed jobs'}
              onPress={() => router.push('/(technician)/my-orders')}
            />
            <ListRow
              icon="star-outline"
              label={isRTL ? 'التقييمات والمراجعات' : 'Ratings & reviews'}
              caption={ratingHint}
              onPress={() => router.push('/(technician)/ratings' as any)}
            />
            <ListRow
              icon="toggle-switch-outline"
              label={isRTL ? 'الخدمات المتاحة' : 'Service availability'}
              onPress={() => router.push('/(technician)/service-availability')}
            />
            <ListRow
              icon="tools"
              label={isRTL ? 'المهارات والخبرات' : 'Skills & experience'}
              onPress={() => router.push('/(technician)/skills')}
            />
          </ListGroup>

          <ListGroup title={isRTL ? 'الحساب والإعدادات' : 'Account & settings'} style={styles.group}>
            <ListRow
              icon={isDark ? 'weather-night' : 'white-balance-sunny'}
              label={isRTL ? 'الوضع الداكن' : 'Dark mode'}
              trailing={
                <Switch
                  value={isDark}
                  onValueChange={toggleTheme}
                  style={{ alignSelf: 'center' }}
                  trackColor={{ false: C.border, true: C.primary }}
                  thumbColor="#fff"
                  accessibilityLabel={isRTL ? 'تبديل الوضع الداكن' : 'Toggle dark mode'}
                />
              }
            />
            <ListRow icon="bell-outline" label={isRTL ? 'الإشعارات' : 'Notifications'} onPress={() => router.push('/notifications-settings')} />
            <ListRow icon="lifebuoy" label={isRTL ? 'الدعم الفني' : 'Support'} onPress={() => router.push('/contact')} />
            <ListRow icon="swap-horizontal" label={isRTL ? 'تبديل الدور' : 'Switch role'} onPress={() => router.replace('/role-selection')} />
            <ListRow icon="logout" label={isRTL ? 'تسجيل الخروج' : 'Sign out'} danger onPress={handleLogout} />
          </ListGroup>
        </Animated.View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (C: any, isRTL: boolean, SHADOWS: any) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.background },
    scrollContent: { padding: 16 },
    hero: { marginBottom: 12 },
    group: { marginTop: SPACING.lg },
    identity: { flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 14 },
    verifyChip: { flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', alignSelf: isRTL ? 'flex-end' : 'flex-start', gap: 5, marginTop: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: '#ffffff33' },
    verifyText: { color: '#fff', fontSize: 12, fontWeight: '600' },
    earnings: { color: C.primary, fontSize: 16, fontWeight: '700' },
    avatar: { borderWidth: 3, borderColor: 'rgba(255,255,255,0.3)' },
    userName: { color: '#fff', fontSize: 20, lineHeight: 30, fontWeight: '700', textAlign: isRTL ? 'right' : 'left' },
    userEmail: { color: '#ffffffd9', fontSize: 13, lineHeight: 20, textAlign: isRTL ? 'right' : 'left' },

    statusRow: { flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#ffffff4d' },
    statusLabel: { color: '#fff', fontSize: 15, fontWeight: '600' },

    statsRow: { flexDirection: isRTL ? 'row-reverse' : 'row', gap: 10, marginBottom: SPACING.lg },
    ratingCount: { color: C.textSecondary, fontSize: 12, fontWeight: '700' },
  });
