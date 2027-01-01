import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  StatusBar,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useIsAdmin } from '../hooks/useAdminGuard';
import { getColors, SPACING, BORDER_RADIUS } from '../constants/theme';
import { adminListRatings } from '../services/reviewService';
import { formatAppDateOnly } from '../lib/formatDate';
import GearLoader from '../components/GearLoader';
import ScreenHeader from '../components/ui/ScreenHeader';
import { AdminFilterChips, ADMIN_GUTTER } from '../components/admin/AdminUI';
import { deviceName } from '../utils/deviceName';
import ErrorState from '../components/ErrorState';

interface AdminRatingRow {
  id: string;
  order_id: string;
  technician_id: string | null;
  technician_name?: string | null;
  customer_id: string | null;
  rating: number;
  comment?: string | null;
  created_at?: string;
  device_brand?: string | null;
  device_model?: string | null;
  final_price?: number | null;
  estimated_price?: number | null;
}

// Admin-only screen for browsing all technician ratings. Access is enforced
// by RLS — non-admins get an empty result back. We additionally gate
// rendering on `userProfile.is_admin` so the menu link is meaningful.
export default function AdminRatingsScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const { userProfile } = useAuth();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const { isAdmin } = useIsAdmin();

  const [rows, setRows] = useState<AdminRatingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<'all' | 'low' | 'commented'>('all');

  const load = useCallback(async () => {
    if (!isAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = (await adminListRatings(300)) as AdminRatingRow[];
      setRows(data);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = rows.filter((r) => {
    if (filter === 'low') return r.rating <= 3;
    if (filter === 'commented') return !!r.comment && r.comment.trim().length > 0;
    return true;
  });

  const styles = makeStyles(COLORS, isRTL);

  if (!isAdmin) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.center}>
          <MaterialCommunityIcons name="lock-outline" size={48} color={COLORS.textSecondary} />
          <Text style={[styles.bodyText, { marginTop: 8 }]}>
            {isRTL ? 'هذه الصفحة للمشرفين فقط' : 'Admins only'}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <ScreenHeader
        title={isRTL ? 'التقييمات والتعليقات' : 'Ratings & Reviews'}
        onBack={() => router.back()}
      />

      <AdminFilterChips
        filters={[
          { key: 'all', ar: 'الكل', en: 'All' },
          { key: 'low', ar: 'تقييم منخفض', en: 'Low (≤3)' },
          { key: 'commented', ar: 'مع تعليق', en: 'With comment' },
        ]}
        value={filter}
        onChange={setFilter}
      />

      {loading ? (
        <View style={styles.center}>
          <GearLoader size={48} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: ADMIN_GUTTER, paddingBottom: 40 }}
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
          {loadFailed && rows.length === 0 ? (
            <ErrorState onRetry={load} />
          ) : filtered.length === 0 ? (
            <View style={styles.center}>
              <MaterialCommunityIcons name="star-off-outline" size={48} color={COLORS.textSecondary} />
              <Text style={[styles.bodyText, { marginTop: 8 }]}>
                {isRTL ? 'لا توجد تقييمات بعد' : 'No ratings yet'}
              </Text>
            </View>
          ) : (
            filtered.map((r) => (
              <View key={r.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <View style={styles.starsRow}>
                    {[1, 2, 3, 4, 5].map((s) => (
                      <MaterialCommunityIcons
                        key={s}
                        name={s <= r.rating ? 'star' : 'star-outline'}
                        size={16}
                        color={s <= r.rating ? '#f59e0b' : COLORS.border}
                      />
                    ))}
                  </View>
                  <Text style={styles.metaText}>
                    {r.created_at ? formatAppDateOnly(r.created_at, isRTL) : ''}
                  </Text>
                </View>
                {r.comment ? (
                  <Text style={styles.commentText}>{`“${r.comment}”`}</Text>
                ) : (
                  <Text style={styles.noCommentText}>
                    {isRTL ? 'بدون تعليق' : 'No comment'}
                  </Text>
                )}
                <View style={styles.metaRow}>
                  <Text style={styles.metaLine} numberOfLines={1}>
                    {isRTL ? 'الفني: ' : 'Technician: '}
                    <Text style={styles.metaId}>{r.technician_name || r.technician_id?.slice(0, 8) || '—'}</Text>
                  </Text>
                  <Text style={styles.metaLine} numberOfLines={1}>
                    {isRTL ? 'الجهاز: ' : 'Device: '}
                    <Text style={styles.metaId}>
                      {deviceName(r.device_brand, r.device_model) || '—'}
                    </Text>
                  </Text>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const makeStyles = (C: any, isRTL: boolean) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.background },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: SPACING.l },
    bodyText: { color: C.textSecondary, fontSize: 14 },
    card: {
      backgroundColor: C.card,
      borderRadius: BORDER_RADIUS.lg,
      padding: 14,
      marginBottom: 10,
      borderWidth: 1,
      borderColor: C.border,
    },
    cardHeader: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 6,
    },
    starsRow: { flexDirection: 'row', gap: 2 },
    metaText: { color: C.textSecondary, fontSize: 11 },
    commentText: {
      color: C.text,
      fontSize: 13,
      lineHeight: 19,
      textAlign: isRTL ? 'right' : 'left',
      writingDirection: isRTL ? 'rtl' : 'ltr',
    },
    noCommentText: {
      color: C.textSecondary,
      fontSize: 12,
      fontStyle: 'italic',
      textAlign: isRTL ? 'right' : 'left',
    },
    metaRow: { marginTop: 10, gap: 4 },
    metaLine: {
      color: C.textSecondary,
      fontSize: 11,
      textAlign: isRTL ? 'right' : 'left',
    },
    metaId: { color: C.text, fontWeight: '700' },
  });
