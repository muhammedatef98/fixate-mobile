import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { getColors, SPACING } from '../../constants/theme';
import {
  getAvailableDeliveryTasks,
  acceptDeliveryTask,
  subscribeToAvailableDeliveryTasks,
  getCourierAvailability,
  setCourierAvailability,
  type DeliveryTask,
} from '../../services/courierService';
import DeliveryTaskCard from '../../components/courier/DeliveryTaskCard';
import CourierHero from '../../components/courier/CourierHero';
import HeroSwitch from '../../components/courier/HeroSwitch';
import NotificationBell from '../../components/NotificationBell';
import { COURIER_NAV_HEIGHT } from '../../components/BottomNavCourier';
import { SkeletonOrderCard } from '../../components/SkeletonLoader';
import { getFriendlyError } from '../../utils/errorMessages';
import { confirmAcceptTask } from '../../utils/confirmStatusChange';
import { logger } from '../../utils/logger';

/**
 * Available tab: the open delivery-task pool, realtime. Claiming is atomic
 * server-side (accept_delivery_task RPC); losing a race surfaces a clear
 * "someone else took it" message and drops the card.
 */
export default function CourierAvailableScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const { user, userProfile } = useAuth();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';

  const [available, setAvailable] = useState<DeliveryTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  // Online/offline. An offline courier can't claim tasks (server-enforced in
  // accept_delivery_task); this is the courier's own working-status switch.
  const [isOnline, setIsOnline] = useState(true);
  const [togglingOnline, setTogglingOnline] = useState(false);

  useEffect(() => {
    if (!user?.id) return;
    getCourierAvailability(user.id).then(setIsOnline).catch(() => {});
  }, [user?.id]);

  const toggleOnline = async (next: boolean) => {
    if (!user?.id) return;
    const prev = isOnline;
    setIsOnline(next); // optimistic
    setTogglingOnline(true);
    try {
      await setCourierAvailability(user.id, next);
    } catch (e) {
      // Revert and tell them — a wrong online/offline belief misroutes work.
      logger.warn('toggle courier availability failed', e);
      setIsOnline(prev);
      Alert.alert(
        isRTL ? 'تعذّر تحديث الحالة' : "Couldn't update status",
        isRTL
          ? 'لم نتمكن من حفظ حالة الإتاحة. تحقق من اتصالك وحاول مرة أخرى.'
          : "We couldn't save your availability. Check your connection and try again."
      );
    } finally {
      setTogglingOnline(false);
    }
  };

  const load = useCallback(async () => {
    if (!user) return;
    try {
      setErrorMessage(null);
      setAvailable(await getAvailableDeliveryTasks());
    } catch (e) {
      logger.warn('courier available load failed', e);
      setErrorMessage(getFriendlyError(e, language));
    } finally {
      setLoading(false);
    }
  }, [user, language]);

  useEffect(() => {
    void load();
    const cleanup = subscribeToAvailableDeliveryTasks(() => void load());
    return cleanup;
  }, [load]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const handleAccept = async (task: DeliveryTask) => {
    // Fast local guard so an offline courier gets a clear prompt without a
    // round-trip; the RPC enforces the same rule server-side regardless.
    if (!isOnline) {
      Alert.alert(
        isRTL ? 'أنت غير متاح' : "You're offline",
        isRTL
          ? 'فعّل الإتاحة من الأعلى لتتمكن من قبول المهمات.'
          : 'Turn on availability at the top to accept tasks.'
      );
      return;
    }
    if (!(await confirmAcceptTask(isRTL))) return;
    setAcceptingId(task.id);
    try {
      await acceptDeliveryTask(task.id);
      await load();
      router.push({ pathname: '/(courier)/task/[id]', params: { id: task.id } } as any);
    } catch (e: any) {
      const msg = String(e?.message ?? '');
      const raced = msg.includes('task_no_longer_available');
      const offline = msg.includes('courier_unavailable');
      if (raced) setAvailable((prev) => prev.filter((t) => t.id !== task.id));
      if (offline) setIsOnline(false);
      Alert.alert(
        isRTL ? 'تنبيه' : 'Notice',
        raced
          ? isRTL
            ? 'هذه المهمة لم تعد متاحة — قبلها مندوب آخر.'
            : 'This task is no longer available — another courier took it.'
          : offline
            ? isRTL
              ? 'أنت غير متاح حالياً. فعّل الإتاحة لقبول المهمات.'
              : "You're currently offline. Turn on availability to accept tasks."
            : getFriendlyError(e, language)
      );
    } finally {
      setAcceptingId(null);
    }
  };

  const firstName = (userProfile?.name ?? '').trim().split(/\s+/)[0];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.background }} edges={['top']}>
      <View style={[styles.header, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 13, color: COLORS.textSecondary, textAlign: isRTL ? 'right' : 'left' }}>
            {isRTL ? 'بوابة المندوب' : 'Courier portal'}
          </Text>
          <Text
            style={{ fontSize: 23, fontWeight: '700', color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }}
            numberOfLines={1}
          >
            {isRTL ? `أهلاً${firstName ? ` ${firstName}` : ''}` : `Hello${firstName ? `, ${firstName}` : ''}`}
          </Text>
        </View>
          <NotificationBell color={COLORS.text} size={24} />
      </View>

      {/* Online / offline — the courier's working-status switch. Offline stops
          them from claiming new tasks (also enforced server-side). */}
      <CourierHero watermark="moped" muted={!isOnline} style={styles.hero}>
        <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 14 }}>
          <View style={styles.heroIcon}>
            <MaterialCommunityIcons name={isOnline ? 'flash' : 'flash-off'} size={24} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.heroTitle, { textAlign: isRTL ? 'right' : 'left' }]}>
              {isOnline
                ? (isRTL ? 'أنت متاح الآن' : "You're online")
                : (isRTL ? 'أنت غير متاح' : "You're offline")}
            </Text>
            <Text style={[styles.heroSub, { textAlign: isRTL ? 'right' : 'left' }]}>
              {isOnline
                ? (isRTL ? 'يمكنك قبول المهمات الجديدة' : 'You can accept new tasks')
                : (isRTL ? 'فعّل الإتاحة لقبول المهمات' : 'Go online to accept tasks')}
            </Text>
          </View>
          <HeroSwitch
            value={isOnline}
            onValueChange={(next) => void toggleOnline(next)}
            disabled={togglingOnline}
            accessibilityLabel={isRTL ? 'متاح لاستقبال المهمات' : 'Available for tasks'}
          />
        </View>
      </CourierHero>

      {loading ? (
        <View style={{ paddingTop: 16, paddingHorizontal: 16 }}>
          <SkeletonOrderCard />
          <SkeletonOrderCard />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            padding: SPACING.lg,
            paddingBottom: COURIER_NAV_HEIGHT + SPACING.lg,
            gap: SPACING.md,
          }}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={COLORS.primary} />
          }
        >
          {errorMessage && (
            <View style={[styles.errorBanner, { flexDirection: isRTL ? 'row-reverse' : 'row', backgroundColor: COLORS.error + '15', borderColor: COLORS.error + '40' }]}>
              <Text style={{ color: COLORS.text, fontSize: 13, flex: 1, textAlign: isRTL ? 'right' : 'left' }}>{errorMessage}</Text>
              <TouchableOpacity onPress={() => void load()} accessibilityRole="button">
                <Text style={{ color: COLORS.primary, fontWeight: '700', fontSize: 13 }}>
                  {isRTL ? 'إعادة المحاولة' : 'Retry'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {errorMessage && available.length === 0 ? null : available.length === 0 ? (
            <View style={styles.empty}>
              <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <MaterialCommunityIcons name="truck-fast-outline" size={46} color={COLORS.primary} />
              </View>
              <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '800', textAlign: 'center', marginTop: 12 }}>
                {isRTL ? 'لا توجد مهمات متاحة الآن' : 'No tasks available right now'}
              </Text>
              <Text style={{ color: COLORS.textSecondary, fontSize: 13.5, lineHeight: 20, textAlign: 'center', marginTop: 6 }}>
                {isRTL
                  ? 'تظهر المهمات الجديدة هنا فوراً — أبقِ التطبيق مفتوحاً أو اسحب للتحديث.'
                  : 'New tasks appear here instantly — keep the app open or pull to refresh.'}
              </Text>
              <View style={[styles.hintCard, { backgroundColor: COLORS.card, borderColor: COLORS.border }]}>
                <Text style={{ color: COLORS.text, fontWeight: '800', fontSize: 13, marginBottom: 8, textAlign: isRTL ? 'right' : 'left' }}>
                  {isRTL ? 'كيف تعمل المهمات؟' : 'How tasks work'}
                </Text>
                {[
                  isRTL
                    ? 'مهمة الاستلام: خذ الجهاز من العميل وسلّمه للفني.'
                    : 'Pickup task: collect the device from the customer and hand it to the technician.',
                  isRTL
                    ? 'مهمة الإعادة: خذ الجهاز المُصلَح من الفني وأعده للعميل.'
                    : 'Return task: collect the repaired device from the technician and return it to the customer.',
                  isRTL
                    ? 'بعد قبول المهمة تظهر لك الاتجاهات والاتصال ومحادثة الفني حسب مرحلتك.'
                    : 'Once you accept, directions, calling and the technician chat appear for your current stage.',
                ].map((line, i) => (
                  <View key={i} style={{ flexDirection: isRTL ? 'row-reverse' : 'row', gap: 8, marginBottom: 6 }}>
                    <MaterialCommunityIcons name="check-circle-outline" size={15} color={COLORS.primary} style={{ marginTop: 2 }} />
                    <Text style={{ flex: 1, color: COLORS.textSecondary, fontSize: 12.5, lineHeight: 18, textAlign: isRTL ? 'right' : 'left' }}>
                      {line}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <>
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ color: COLORS.text, fontSize: 17, fontWeight: '700' }}>
                {isRTL ? 'المهمات المتاحة' : 'Available tasks'}
              </Text>
              <View style={[styles.countPill, { backgroundColor: COLORS.primarySoft }]}>
                <Text style={{ color: COLORS.primary, fontWeight: '700', fontSize: 13 }}>{available.length}</Text>
              </View>
            </View>
            {available.map((t) => (
              <DeliveryTaskCard
                key={t.id}
                task={t}
                mode="available"
                onAccept={handleAccept}
                acceptingId={acceptingId}
              />
            ))}
            </>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  header: {
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  countPill: {
    minWidth: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  hero: { marginHorizontal: SPACING.lg, marginBottom: SPACING.sm },
  heroIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#ffffff26',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroTitle: { color: '#fff', fontSize: 18, fontWeight: '700' },
  heroSub: { color: '#ffffffe6', fontSize: 13, lineHeight: 20, marginTop: 1 },
  empty: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 8 },
  hintCard: {
    alignSelf: 'stretch',
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginTop: 20,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
  },
});
