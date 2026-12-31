import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, Alert, Switch } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { getColors, getShadows, SPACING, BORDER_RADIUS } from '../../constants/theme';
import {
  getMyCourierProfile,
  getMyDeliveryTasks,
  getCourierRatingSummary,
  type CourierProfile,
} from '../../services/courierService';
import { computeCourierStats, type CourierStats } from '../../utils/deliveryTasks';
import { formatAppDateOnly } from '../../lib/formatDate';
import { COURIER_NAV_HEIGHT } from '../../components/BottomNavCourier';
import { SettingRow, StatTile } from '../../components/courier/ProfileParts';
import CourierHero from '../../components/courier/CourierHero';
import { Riyal, formatAmount } from '../../components/Riyal';
import { logger } from '../../utils/logger';
import { getFriendlyError } from '../../utils/errorMessages';

const VEHICLE_LABELS: Record<string, { ar: string; en: string; icon: string }> = {
  car: { ar: 'سيارة', en: 'Car', icon: 'car' },
  motorcycle: { ar: 'دراجة نارية', en: 'Motorcycle', icon: 'motorbike' },
  van: { ar: 'فان', en: 'Van', icon: 'van-utility' },
};

/**
 * Courier account tab: identity (from the users row), work profile (city,
 * vehicle, verification state, total deliveries) and session actions.
 * Mirrors the technician profile's role in the tab bar — the courier portal
 * shouldn't feel like a stripped-down afterthought.
 */
export default function CourierProfileScreen() {
  const router = useRouter();
  const { language, isDark, setLanguage, toggleTheme } = useApp();
  const { user, userProfile, signOut } = useAuth();
  const COLORS = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  const isRTL = language === 'ar';

  const [courier, setCourier] = useState<CourierProfile | null>(null);
  // Stats derive from the courier's actual delivery tasks (source of truth),
  // not the denormalized counter — see computeCourierStats.
  const [stats, setStats] = useState<CourierStats | null>(null);
  const [rating, setRating] = useState<{ average: number; count: number }>({ average: 0, count: 0 });
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const [profile, tasks, ratingSummary] = await Promise.all([
        getMyCourierProfile(user.id),
        getMyDeliveryTasks(user.id),
        getCourierRatingSummary(user.id),
      ]);
      setCourier(profile);
      setStats(computeCourierStats(tasks));
      setRating(ratingSummary);
      setLoadError(null);
    } catch (e) {
      logger.warn('courier profile load failed', e);
      setLoadError(getFriendlyError(e, language));
    }
  }, [user, language]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const displayName = userProfile?.name || (isRTL ? 'مندوب توصيل' : 'Courier');
  const vehicle = courier?.vehicle_type ? VEHICLE_LABELS[courier.vehicle_type] : null;
  const isApproved = ['approved', 'verified'].includes(courier?.verification_status ?? '');

  const confirmSignOut = () => {
    Alert.alert(
      isRTL ? 'تسجيل الخروج' : 'Sign out',
      isRTL ? 'هل تريد تسجيل الخروج؟' : 'Are you sure you want to sign out?',
      [
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel' },
        {
          text: isRTL ? 'تسجيل الخروج' : 'Sign out',
          style: 'destructive',
          onPress: async () => {
            await signOut();
            router.replace('/role-selection');
          },
        },
      ]
    );
  };

  const Row = ({
    icon,
    label,
    value,
    color,
  }: {
    icon: string;
    label: string;
    value: string;
    color?: string;
  }) => (
    <View style={[styles.row, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
      <View style={[styles.rowIcon, { backgroundColor: COLORS.primary + '14' }]}>
        <MaterialCommunityIcons name={icon as any} size={18} color={COLORS.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: COLORS.textSecondary, fontSize: 12, textAlign: isRTL ? 'right' : 'left' }}>
          {label}
        </Text>
        <Text
          style={{
            color: color ?? COLORS.text,
            fontSize: 15,
            fontWeight: '700',
            marginTop: 1,
            textAlign: isRTL ? 'right' : 'left',
          }}
        >
          {value}
        </Text>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{
          padding: SPACING.lg,
          paddingBottom: COURIER_NAV_HEIGHT + SPACING.lg,
          gap: SPACING.lg,
        }}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={COLORS.primary} />
        }
      >
        {loadError && (
          <Text style={{ color: COLORS.error, fontSize: 13, textAlign: isRTL ? 'right' : 'left' }} onPress={() => void load()}>
            {loadError} {isRTL ? 'اضغط لإعادة المحاولة.' : 'Tap to retry.'}
          </Text>
        )}
        <CourierHero watermark="moped">
          <View style={[styles.identity, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{displayName.trim().charAt(0).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.heroName, { textAlign: isRTL ? 'right' : 'left' }]} numberOfLines={1}>
                {displayName}
              </Text>
              {!!userProfile?.email && (
                <Text style={[styles.heroEmail, { textAlign: isRTL ? 'right' : 'left' }]} numberOfLines={1}>
                  {userProfile.email}
                </Text>
              )}
            </View>
          </View>
          {!!courier && (
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
              <View style={[styles.heroChip, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                <MaterialCommunityIcons name={isApproved ? 'check-decagram' : 'clock-outline'} size={15} color="#fff" />
                <Text style={styles.heroChipText}>
                  {isApproved
                    ? isRTL ? 'مندوب معتمد' : 'Approved courier'
                    : isRTL ? 'قيد المراجعة' : 'Under review'}
                </Text>
              </View>
              {/* Working status: mirrors the switch on the Available tab. */}
              {isApproved && (
                <View style={[styles.heroChip, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
                  <View style={[styles.heroDot, { opacity: courier.available ? 1 : 0.45 }]} />
                  <Text style={styles.heroChipText}>
                    {courier.available
                      ? isRTL ? 'متاح الآن' : 'Online'
                      : isRTL ? 'غير متاح' : 'Offline'}
                  </Text>
                </View>
              )}
            </View>
          )}
        </CourierHero>

        {/* Performance — real numbers from the courier's own tasks. */}
        <View style={{ gap: 12 }}>
          <Text style={[styles.sectionTitle, { color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}>
            {isRTL ? 'أدائي' : 'My performance'}
          </Text>
          <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', flexWrap: 'wrap', gap: 12 }}>
            <StatTile
              icon="check-circle-outline"
              color={COLORS.primary}
              value={formatAmount(stats?.completed)}
              label={isRTL ? 'توصيلة مكتملة' : 'Completed'}
              hint={
                isRTL
                  ? `${stats?.pickupCompleted ?? 0} استلام · ${stats?.returnCompleted ?? 0} إعادة`
                  : `${stats?.pickupCompleted ?? 0} pickups · ${stats?.returnCompleted ?? 0} returns`
              }
            />
            <StatTile
              icon="star-outline"
              color={COLORS.orange}
              value={rating.count > 0 ? rating.average.toFixed(1) : '—'}
              label={isRTL ? 'التقييم' : 'Rating'}
              hint={
                rating.count > 0
                  ? isRTL ? `عدد التقييمات: ${rating.count}` : `Reviews: ${rating.count}`
                  : isRTL ? 'لا توجد تقييمات بعد' : 'No reviews yet'
              }
            />
            <StatTile
              icon="cash"
              color={COLORS.purple}
              value={<>{formatAmount(stats?.feesEarned)} <Riyal bold size={18} /></>}
              label={isRTL ? 'الأجور' : 'Fees'}
              hint={isRTL ? 'من المهمات المكتملة' : 'From completed tasks'}
            />
            <StatTile
              icon="progress-clock"
              color={COLORS.info}
              value={formatAmount(stats?.active)}
              label={isRTL ? 'مهمات نشطة' : 'Active tasks'}
              hint={isRTL ? 'قيد التنفيذ الآن' : 'In progress now'}
            />
          </View>
        </View>

        {/* Work profile */}
        <View style={[styles.card, { backgroundColor: COLORS.card, borderColor: COLORS.border }, SHADOWS.small]}>
          <Text style={[styles.sectionTitle, { color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}>
            {isRTL ? 'بيانات العمل' : 'Work profile'}
          </Text>
          <Row
            icon="map-marker-outline"
            label={isRTL ? 'المدينة' : 'City'}
            value={courier?.city || (isRTL ? 'غير محددة' : 'Not set')}
          />
          <Row
            icon={vehicle?.icon ?? 'car'}
            label={isRTL ? 'وسيلة التوصيل' : 'Vehicle'}
            value={vehicle ? (isRTL ? vehicle.ar : vehicle.en) : isRTL ? 'غير محددة' : 'Not set'}
          />
          {!!courier?.driver_license_number && (
            <Row
              icon="card-account-details-star-outline"
              label={isRTL ? 'رخصة القيادة' : 'Driver license'}
              value={courier.driver_license_number}
            />
          )}
          {!!courier?.vehicle_registration_number && (
            <Row
              icon="clipboard-text-outline"
              label={isRTL ? 'استمارة المركبة' : 'Vehicle registration'}
              value={courier.vehicle_registration_number}
            />
          )}
          {!!courier?.created_at && (
            <Row
              icon="calendar-check-outline"
              label={isRTL ? 'مندوب منذ' : 'Courier since'}
              value={formatAppDateOnly(courier.created_at, isRTL)}
            />
          )}
          <TouchableOpacity
            style={[styles.editBtn, { flexDirection: isRTL ? 'row-reverse' : 'row', borderColor: COLORS.primary }]}
            onPress={() => router.push('/courier-onboarding' as any)}
            accessibilityRole="button"
          >
            <MaterialCommunityIcons name="pencil-outline" size={16} color={COLORS.primary} />
            <Text style={{ color: COLORS.primary, fontWeight: '700', fontSize: 13 }}>
              {isRTL ? 'تعديل بيانات العمل' : 'Edit work details'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Settings & session */}
        <View style={[styles.card, { backgroundColor: COLORS.card, borderColor: COLORS.border }, SHADOWS.small]}>
          <Text style={[styles.sectionTitle, { color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}>
            {isRTL ? 'الإعدادات' : 'Settings'}
          </Text>
          {/* Dark mode — direct toggle, same preference the whole app uses. */}
          <SettingRow
            icon={isDark ? 'weather-night' : 'white-balance-sunny'}
            label={isRTL ? 'الوضع الداكن' : 'Dark mode'}
            trailing={
              <Switch
                value={isDark}
                onValueChange={toggleTheme}
                style={{ alignSelf: 'center' }}
                trackColor={{ false: COLORS.border, true: COLORS.primary }}
                thumbColor="#fff"
                accessibilityLabel={isRTL ? 'تبديل الوضع الداكن' : 'Toggle dark mode'}
              />
            }
          />
          <SettingRow
            icon="translate"
            label={isRTL ? 'اللغة' : 'Language'}
            onPress={() => setLanguage(isRTL ? 'en' : 'ar')}
            trailing={
              <Text style={{ color: COLORS.primary, fontSize: 14, fontWeight: '600' }}>
                {isRTL ? 'English' : 'العربية'}
              </Text>
            }
          />
          <SettingRow
            icon="bell-outline"
            label={isRTL ? 'إعدادات الإشعارات' : 'Notification preferences'}
            onPress={() => router.push('/notifications-settings')}
          />
          <SettingRow
            icon="account-cog-outline"
            label={isRTL ? 'إعدادات الحساب' : 'Account settings'}
            onPress={() => router.push('/settings')}
          />
          <SettingRow
            icon="lifebuoy"
            label={isRTL ? 'المساعدة والدعم' : 'Help & support'}
            onPress={() => router.push('/contact')}
          />
          <SettingRow
            icon="swap-horizontal"
            label={isRTL ? 'تبديل الدور' : 'Switch role'}
            onPress={() => router.replace('/role-selection')}
          />
          <SettingRow
            icon="logout"
            label={isRTL ? 'تسجيل الخروج' : 'Sign out'}
            onPress={confirmSignOut}
            danger
            isLast
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: BORDER_RADIUS.xl,
    borderWidth: 1,
    padding: 18,
    gap: 2,
  },
  identity: { alignItems: 'center', gap: 14 },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffffff2E',
    borderWidth: 2,
    borderColor: '#ffffff66',
  },
  avatarText: { color: '#fff', fontSize: 25, fontWeight: '700' },
  heroName: { color: '#fff', fontSize: 20, fontWeight: '700' },
  heroEmail: { color: '#ffffffe6', fontSize: 13, marginTop: 2 },
  heroChip: {
    alignItems: 'center',
    gap: 6,
    borderRadius: BORDER_RADIUS.full,
    backgroundColor: '#ffffff2E',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  heroChipText: { color: '#fff', fontSize: 12.5, fontWeight: '600' },
  heroDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#fff' },
  sectionTitle: { fontSize: 17, fontWeight: '700' },
  row: { alignItems: 'center', gap: 12, paddingVertical: 8 },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: BORDER_RADIUS.md,
    paddingVertical: 11,
    marginTop: 10,
  },
});
