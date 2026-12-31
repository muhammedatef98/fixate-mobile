import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  Animated,
  StatusBar,
  Alert,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import BottomNav from '../../components/BottomNav';
import { useLoyalty } from '../../contexts/LoyaltyContext';
import { auth } from '../../lib/supabase-api';
import { supabase } from '../../services/supabaseClient';
import { getCurrentIsRTL } from '../../utils/applyFont';
import { getColors, getShadows, SPACING, BORDER_RADIUS } from '../../constants/theme';
import Avatar from '../../components/Avatar';
import { formatAppDateOnly } from '../../lib/formatDate';
import { getWalletBalance } from '../../services/customerWalletService';
import { logger } from '../../utils/logger';
import IntlogyCredit from '../../components/IntlogyCredit';
import ScreenHeader from '../../components/ui/ScreenHeader';
import HeaderAction from '../../components/ui/HeaderAction';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Riyal from '../../components/Riyal';
import HeroCard from '../../components/ui/HeroCard';
import { ListGroup, ListRow } from '../../components/ui/ListGroup';

interface MenuRow {
  id: string;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  iconColor?: string;
  labelAr: string;
  labelEn: string;
  hintAr?: React.ReactNode;
  hintEn?: React.ReactNode;
}

export default function ProfileScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const { user, userProfile, signOut } = useAuth();
  const { summary: loyaltySummary, enabled: loyaltyEnabled } = useLoyalty();
  const isRTL = language === 'ar';
  const COLORS = getColors(isDark);
  const SHADOWS = getShadows(isDark);

  const [stats, setStats] = useState({ total: 0, completed: 0, addresses: 0, spent: 0 });
  const [walletBalance, setWalletBalance] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(20)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 320, useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, friction: 8, useNativeDriver: true }),
    ]).start();
    loadStats();
  }, [user?.id]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadStats();
    setRefreshing(false);
  }, [user?.id]);

  const loadStats = async () => {
    if (!user?.id) return;
    try {
      const [{ count: total }, { count: completed }, { count: addresses }, { data: spentRows }] = await Promise.all([
        supabase.from('orders').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
        supabase.from('orders').select('*', { count: 'exact', head: true }).eq('user_id', user.id).eq('status', 'completed'),
        supabase.from('user_addresses').select('*', { count: 'exact', head: true }).eq('user_id', user.id),
        // Total amount spent = sum of completed-order prices (final, else estimate).
        supabase.from('orders').select('accepted_offer_amount, final_price, estimated_price').eq('user_id', user.id).eq('status', 'completed'),
      ]);
      const spent = (spentRows ?? []).reduce(
        (sum: number, o: any) => sum + Number(o.accepted_offer_amount ?? o.final_price ?? o.estimated_price ?? 0),
        0
      );
      setStats({ total: total ?? 0, completed: completed ?? 0, addresses: addresses ?? 0, spent });
      setWalletBalance(await getWalletBalance(user.id));
    } catch (e) {
      logger.warn('customer-profile: failed to load profile stats/wallet', e);
    }
  };

  const handleLogout = () => {
    Alert.alert(
      isRTL ? 'تسجيل الخروج' : 'Sign out',
      isRTL ? 'هل أنت متأكد من تسجيل الخروج؟' : 'Are you sure you want to sign out?',
      [
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
        {
          text: isRTL ? 'خروج' : 'Sign out',
          style: 'destructive',
          onPress: async () => {
            try { await signOut(); } catch (e) { logger.warn('customer-profile: signOut failed', e); }
            try { await auth.signOut(); } catch (e) { logger.warn('customer-profile: auth.signOut failed', e); }
            router.replace('/role-selection');
          },
        },
      ]
    );
  };

  const goto = (route: string) => router.push(route as any);

  // Loyalty row is conditionally inserted — feature-flag gated through the
  // LoyaltyContext so the menu item only shows when an admin has enabled
  // the loyalty programme in platform settings.
  const accountRows: MenuRow[] = [
    { id: 'orders', icon: 'clipboard-text-outline', labelAr: 'طلباتي', labelEn: 'My orders', hintAr: 'كل الطلبات والحالة', hintEn: 'All orders and status' },
    ...(loyaltyEnabled
      ? [{ id: 'loyalty', icon: 'star-outline', iconColor: '#f59e0b', labelAr: 'نقاط الولاء', labelEn: 'Loyalty points', hintAr: `${loyaltySummary.balance} نقطة متاحة`, hintEn: `${loyaltySummary.balance} points available` } as MenuRow]
      : []),
    { id: 'wallet', icon: 'wallet-outline', labelAr: 'محفظتي', labelEn: 'Wallet', hintAr: <>الرصيد: {'\u2066'}<Riyal /> {walletBalance.toFixed(2)}{'\u2069'}</>, hintEn: <>Balance: <Riyal /> {walletBalance.toFixed(2)}</> },
    { id: 'addresses', icon: 'map-marker-outline', labelAr: 'عناويني', labelEn: 'Addresses', hintAr: `${stats.addresses} ${isRTL ? 'عنوان محفوظ' : 'saved'}`, hintEn: `${stats.addresses} saved` },
    { id: 'edit', icon: 'account-edit-outline', labelAr: 'تعديل البيانات', labelEn: 'Edit profile', hintAr: 'الاسم، الجوال، الصورة', hintEn: 'Name, phone, photo' },
  ];

  const supportRows: MenuRow[] = [
    { id: 'support', icon: 'chat-processing-outline', iconColor: '#10b981', labelAr: 'محادثة الدعم', labelEn: 'Live support', hintAr: 'تواصل مباشر مع فريقنا', hintEn: 'Chat with our team' },
    { id: 'notifs', icon: 'bell-outline', labelAr: 'الإشعارات', labelEn: 'Notifications', hintAr: 'تخصيص التنبيهات', hintEn: 'Customise alerts' },
    { id: 'settings', icon: 'cog-outline', labelAr: 'الإعدادات', labelEn: 'Settings', hintAr: 'اللغة، الوضع الداكن', hintEn: 'Language, dark mode' },
    { id: 'help', icon: 'help-circle-outline', labelAr: 'تواصل معنا', labelEn: 'Contact us', hintAr: 'تواصل سريع مع الدعم', hintEn: 'Reach out to support' },
  ];

  const handleRow = (id: string) => {
    switch (id) {
      case 'orders': goto('/(customer)/orders'); break;
      case 'loyalty': goto('/loyalty'); break;
      case 'wallet': goto('/wallet'); break;
      case 'addresses': goto('/addresses'); break;
      case 'edit': goto('/edit-profile'); break;
      case 'support': goto('/support-chat'); break;
      case 'notifs': goto('/notifications-settings'); break;
      case 'settings': goto('/settings'); break;
      case 'help': goto('/contact'); break;
    }
  };

  const styles = makeStyles(COLORS, isRTL, SHADOWS);
  // Signup stamps name with the email-prefix as a placeholder until the user
  // sets their real name. Treat that as "not set" and show a friendly
  // greeting so the green card never reads as "muhammedatef998".
  const rawName = userProfile?.name?.trim() ?? '';
  const emailPrefix = (user?.email ?? '').split('@')[0]?.trim() ?? '';
  const isPlaceholderName = !rawName
    || rawName.includes('@')
    || (!!emailPrefix && rawName.toLowerCase() === emailPrefix.toLowerCase());
  const displayName = isPlaceholderName
    ? (isRTL ? 'أهلاً بك' : 'Welcome')
    : rawName;
  // Prefer the auth email (canonical, kept fresh by Supabase) and only
  // fall back to the profile row if the auth user has no email — which
  // happens for phone-OTP-only accounts.
  const displayEmail =
    (user?.email?.trim() || '') ||
    (userProfile?.email?.trim() || '');
  const displayPhone =
    ((userProfile as { phone?: string | null } | null)?.phone ?? '').trim() ||
    ((user as { phone?: string | null } | null)?.phone ?? '').trim();
  // "Account created on" — prefer the auth user's created_at (canonical),
  // fall back to the profile row.
  const createdIso =
    ((user as { created_at?: string | null } | null)?.created_at ?? '') ||
    ((userProfile as { created_at?: string | null } | null)?.created_at ?? '');
  const memberSince = createdIso ? formatAppDateOnly(createdIso, isRTL) : null;
  const spentLabel =
    stats.spent > 0
      ? stats.spent.toLocaleString('en-US', { maximumFractionDigits: 0 })
      : '0';

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      <ScreenHeader
        title={isRTL ? 'حسابي' : 'My account'}
        right={<HeaderAction icon="settings-outline" onPress={() => goto('/settings')} accessibilityLabel={isRTL ? 'الإعدادات' : 'Settings'} />}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 100 }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={COLORS.primary} colors={[COLORS.primary]} />
        }
      >
        <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }], paddingHorizontal: SPACING.m, paddingTop: SPACING.m, paddingBottom: SPACING.l }}>
          {/* Profile hero — primary-tinted card with decorative orbs and
              contact details (email + phone) shown as icon-prefixed rows so
              they read as data, not labels. */}
          <HeroCard watermark="account-circle-outline" style={styles.hero}>

            <View style={styles.heroAvatarRow}>
              <TouchableOpacity
                style={styles.heroAvatarWrap}
                activeOpacity={0.85}
                onPress={() => goto('/edit-profile')}
                accessibilityRole="button"
                accessibilityLabel={isRTL ? 'تغيير الصورة' : 'Change photo'}
              >
                <Avatar
                  name={displayName}
                  uri={userProfile?.avatar_url}
                  size={72}
                  style={styles.avatar}
                />
                <View style={[styles.heroAvatarCam, { borderColor: COLORS.primary }]}>
                  <Ionicons name="camera" size={11} color={COLORS.primary} />
                </View>
              </TouchableOpacity>
              <View style={styles.heroNameWrap}>
                <Text style={styles.heroName} numberOfLines={1}>{displayName}</Text>
                {(userProfile as any)?.is_verified ? (
                  <View style={styles.heroVerifyChip}>
                    <Ionicons name="shield-checkmark" size={10} color="#fff" />
                    <Text style={styles.heroVerifyText}>
                      {isRTL ? 'حساب موثّق' : 'Verified account'}
                    </Text>
                  </View>
                ) : (
                  <TouchableOpacity
                    accessibilityRole="button"
                    activeOpacity={0.85}
                    onPress={() => router.push('/verify-identity' as any)}
                    style={styles.heroVerifyChip}
                  >
                    <Ionicons name="shield-outline" size={10} color="#fff" />
                    <Text style={styles.heroVerifyText}>
                      {isRTL ? 'احصل على علامة التوثيق' : 'Get verified'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Contact rows */}
            <View style={styles.heroContacts}>
              {!!displayEmail && (
                <View style={styles.heroContactRow}>
                  <Ionicons name="mail-outline" size={18} color="#ffffffcc" />
                  <Text style={styles.heroContactText} numberOfLines={1}>
                    {displayEmail}
                  </Text>
                </View>
              )}
              {!!displayPhone && (
                <View style={styles.heroContactRow}>
                  <Ionicons name="call-outline" size={18} color="#ffffffcc" />
                  <Text style={styles.heroContactText} numberOfLines={1}>
                    {displayPhone}
                  </Text>
                </View>
              )}
              {!!memberSince && (
                <View style={styles.heroContactRow}>
                  <Ionicons name="calendar-outline" size={18} color="#ffffffcc" />
                  <Text style={styles.heroContactText} numberOfLines={1}>
                    {isRTL ? `عضو منذ ${memberSince}` : `Member since ${memberSince}`}
                  </Text>
                </View>
              )}
            </View>

            <TouchableOpacity onPress={() => goto('/edit-profile')} style={styles.editPill}>
              <Ionicons name="pencil-outline" size={13} color={COLORS.primary} />
              <Text style={styles.editPillText}>{isRTL ? 'تعديل البيانات' : 'Edit profile'}</Text>
            </TouchableOpacity>
          </HeroCard>

          {/* Stat tiles — three independent cards instead of one fused row
              so each metric reads as its own glanceable card. */}
          <View style={styles.statsGrid}>
            <StatCard
              icon="receipt-outline"
              color="#3b82f6"
              label={isRTL ? 'الطلبات' : 'Orders'}
              value={stats.total}
              COLORS={COLORS}
              SHADOWS={SHADOWS}
            />
            <StatCard
              icon="checkmark-done-circle-outline"
              color="#10b981"
              label={isRTL ? 'مكتملة' : 'Completed'}
              value={stats.completed}
              COLORS={COLORS}
              SHADOWS={SHADOWS}
            />
            <StatCard
              icon="cash-outline"
              color="#f59e0b"
              label={isRTL ? 'الإنفاق' : 'Spent'}
              value={<>{'\u2066'}<Riyal /> {spentLabel}{'\u2069'}</>}
              COLORS={COLORS}
              SHADOWS={SHADOWS}
            />
          </View>

          {/* Account section */}
          <ListGroup title={isRTL ? 'حسابي' : 'Account'} style={styles.group}>
            {accountRows.map((row) => (
              <ListRow
                key={row.id}
                icon={row.icon}
                color={row.iconColor}
                label={isRTL ? row.labelAr : row.labelEn}
                caption={isRTL ? row.hintAr : row.hintEn}
                onPress={() => handleRow(row.id)}
              />
            ))}
          </ListGroup>

          {/* Support section */}
          <ListGroup title={isRTL ? 'الدعم والإعدادات' : 'Support & settings'} style={styles.group}>
            {supportRows.map((row) => (
              <ListRow
                key={row.id}
                icon={row.icon}
                color={row.iconColor}
                label={isRTL ? row.labelAr : row.labelEn}
                caption={isRTL ? row.hintAr : row.hintEn}
                onPress={() => handleRow(row.id)}
              />
            ))}
          </ListGroup>

          {/* Logout */}
          <TouchableOpacity style={styles.logoutBtn} onPress={handleLogout} accessibilityRole="button">
            <Ionicons name="log-out-outline" size={20} color="#ef4444" />
            <Text style={styles.logoutText}>{isRTL ? 'تسجيل الخروج' : 'Sign out'}</Text>
          </TouchableOpacity>

          <Text style={styles.versionText}>Fixate · v1.0.0</Text>
          <IntlogyCredit isDark={isDark} style={{ marginTop: 6 }} />
        </Animated.View>
      </ScrollView>

      <BottomNav />
    </SafeAreaView>
  );
}

interface StatCardProps {
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  label: string;
  value: React.ReactNode;
  COLORS: ReturnType<typeof getColors>;
  SHADOWS: ReturnType<typeof getShadows>;
}

function StatCard({ icon, color, label, value, COLORS, SHADOWS }: StatCardProps) {
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: COLORS.card,
        borderRadius: BORDER_RADIUS.md,
        padding: 12,
        gap: 8,
        alignItems: getCurrentIsRTL() ? 'flex-end' : 'flex-start',
        borderWidth: 1,
        borderColor: COLORS.border,
        ...SHADOWS.small,
      }}
    >
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 10,
          backgroundColor: color + '18',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name={icon} size={17} color={color} />
      </View>
      <Text style={{ color: COLORS.text, fontSize: 18, fontWeight: '700', }}>
        {value}
      </Text>
      <Text style={{ color: COLORS.textSecondary, fontSize: 11, fontWeight: '700' }}>
        {label}
      </Text>
    </View>
  );
}

const makeStyles = (C: any, isRTL: boolean, SHADOWS: any) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.background },

    hero: { marginBottom: 18 },
    group: { marginTop: SPACING.l },
    heroAvatarRow: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: 14,
    },
    heroAvatarWrap: { position: 'relative' },
    heroAvatarCam: {
      position: 'absolute',
      [isRTL ? 'left' : 'right']: -2,
      bottom: -2,
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: '#fff',
      borderWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroNameWrap: { flex: 1 },
    avatar: {
      borderWidth: 3, borderColor: 'rgba(255,255,255,0.30)',
    },
    heroName: {
      color: '#fff',
      fontSize: 20,
      fontWeight: '700',
      textAlign: isRTL ? 'right' : 'left',
    },
    heroVerifyChip: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: 'rgba(255,255,255,0.22)',
      paddingHorizontal: 9,
      paddingVertical: 4,
      borderRadius: 999,
      alignSelf: isRTL ? 'flex-end' : 'flex-start',
      marginTop: 6,
    },
    heroVerifyText: { color: '#fff', fontSize: 11, fontWeight: '700', },

    heroContacts: {
      marginTop: 16,
      gap: 8,
    },
    heroContactRow: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: 10,
    },
    heroContactText: {
      flex: 1,
      color: '#fffffff2',
      fontSize: 14,
      lineHeight: 22,
      fontWeight: '500',
      textAlign: isRTL ? 'right' : 'left',
    },

    editPill: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: '#fff',
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: 999,
      marginTop: 18,
      minHeight: 44,
      alignSelf: 'stretch',
    },
    editPillText: { color: '#047857', fontSize: 14, fontWeight: '700' },

    statsGrid: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      gap: 10,
    },

    logoutBtn: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      paddingVertical: 13,
      borderRadius: BORDER_RADIUS.lg,
      backgroundColor: '#ef444412',
      borderWidth: 1,
      borderColor: '#ef444433',
    },
    logoutText: { color: '#ef4444', fontWeight: '700', fontSize: 14 },

    versionText: {
      textAlign: 'center', color: C.textSecondary, fontSize: 11,
      fontWeight: '700', marginTop: 18, opacity: 0.6,
    },
  });
