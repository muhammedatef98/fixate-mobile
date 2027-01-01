import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, SafeAreaView,
  RefreshControl, ActivityIndicator, StatusBar,
} from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { getColors, getShadows, BORDER_RADIUS, SPACING } from '../../constants/theme';
import { supabase } from '../../services/supabaseClient';
import Avatar from '../../components/Avatar';
import { TECH_NAV_HEIGHT } from '../../components/BottomNavTech';
import { logger } from '../../utils/logger';
import { selection } from '../../utils/haptics';
import { formatAppDateOnly, formatAppTimeOnly } from '../../lib/formatDate';
import { deliveryLegLabel, type DeliveryTaskStatus, type DeliveryTaskType } from '../../utils/deliveryTasks';
import ScreenHeader from '../../components/ui/ScreenHeader';
import { EmptyState } from '../../components/ui/EmptyState';
import SegmentedTabs from '../../components/ui/SegmentedTabs';
import { deviceName } from '../../utils/deviceName';
import ErrorState from '../../components/ErrorState';

/**
 * Technician "Chats" tab — one row per order the technician is involved in,
 * sorted by latest message activity. Tapping a row opens the existing per-order
 * chat at /chat/[id]. Read-only listing; no chat creation happens here.
 */
type ChatRow = {
  orderId: string;
  customerId: string | null;
  customerName: string;
  customerAvatar: string | null;
  /** Read out by screen readers: "[Customer] — #[Order Number]". */
  title: string;
  orderNo: string;
  orderStatus: string;
  lastMessage: string | null;
  lastAt: string | null;
  unread: number;
};

/** One courier↔technician conversation (one per delivery task). */
type CourierChatRow = {
  taskId: string;
  /** "[Device] — #[Order Number]" — same identity pattern as customer rows. */
  title: string;
  taskType: DeliveryTaskType;
  taskStatus: DeliveryTaskStatus;
  courierName: string;
  courierAvatar: string | null;
  lastMessage: string | null;
  lastAt: string | null;
  unread: number;
};

/** Color-coded status chip mapping (Fix 6d): pending = orange, active = blue,
 *  completed = green, rejected/cancelled = red. */
const statusMeta = (status: string, isRTL: boolean): { label: string; color: string } => {
  switch (status) {
    case 'completed':
      return { label: isRTL ? 'مكتمل' : 'Completed', color: '#10B981' };
    case 'rejected':
      return { label: isRTL ? 'مرفوض' : 'Rejected', color: '#EF4444' };
    case 'cancelled':
      return { label: isRTL ? 'ملغى' : 'Cancelled', color: '#EF4444' };
    case 'pending':
    case 'quoted':
    case 'awaiting_payment':
      return { label: isRTL ? 'قيد الانتظار' : 'Pending', color: '#F59E0B' };
    default:
      // accepted / in_progress / repairing / delivering … — work in motion.
      return { label: isRTL ? 'نشط' : 'Active', color: '#3B82F6' };
  }
};

export default function TechnicianChats() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const isRTL = language === 'ar';
  const C = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  const styles = createStyles(C, isRTL, SHADOWS);

  const { user } = useAuth();

  const [rows, setRows] = useState<ChatRow[]>([]);
  // Courier conversations live in their own tab: they are operational
  // (per-delivery-task) threads, not customer support — mixing them into one
  // list made courier messages effectively invisible.
  const [courierRows, setCourierRows] = useState<CourierChatRow[]>([]);
  const [tab, setTab] = useState<'customers' | 'couriers'>('customers');
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!user?.id) { setLoading(false); return; }
    try {
      // Pull two sources in parallel so a chat shows up even when the order
      // isn't (yet) formally assigned to this technician:
      //   1. Orders explicitly owned by the technician (technician_id = me)
      //   2. Any order I've sent a message in (sender_id = me)
      // The second source ensures messages the tech just sent always appear
      // here, even if technician_id propagation lags or the order is still
      // in an "available" / pending state.
      const [
        { data: ownedOrders, error: ownedErr },
        { data: myMessages, error: msgsErr },
      ] = await Promise.all([
        supabase
          .from('orders')
          .select('id, user_id, service_type, status, created_at, device_brand, device_model, order_number')
          .eq('technician_id', user.id)
          .order('created_at', { ascending: false })
          .limit(60),
        supabase
          .from('messages')
          .select('order_id')
          .eq('sender_id', user.id)
          .order('created_at', { ascending: false })
          .limit(200),
      ]);

      if (ownedErr) throw ownedErr;
      if (msgsErr) logger.warn('chats: messages-by-sender query failed', msgsErr);

      const ownedList = ownedOrders ?? [];
      const ownedIds = new Set(ownedList.map((o: any) => o.id));
      const extraIds = Array.from(
        new Set(
          (myMessages ?? [])
            .map((m: any) => m.order_id)
            .filter((id: string) => id && !ownedIds.has(id))
        )
      );

      let extraOrders: any[] = [];
      if (extraIds.length > 0) {
        const { data: more, error: moreErr } = await supabase
          .from('orders')
          .select('id, user_id, service_type, status, created_at, device_brand, device_model, order_number')
          .in('id', extraIds);
        if (moreErr) logger.warn('chats: extra orders query failed', moreErr);
        extraOrders = more ?? [];
      }

      const list = [...ownedList, ...extraOrders];

      if (list.length === 0) {
        setRows([]);
        return;
      }

      const orderIds = list.map((o: any) => o.id);
      const customerIds = Array.from(
        new Set(list.map((o: any) => o.user_id).filter(Boolean))
      );

      const [{ data: messages }, { data: customers }] = await Promise.all([
        supabase
          .from('messages')
          .select('order_id, content, created_at, sender_id, is_read')
          .in('order_id', orderIds)
          .order('created_at', { ascending: false }),
        customerIds.length > 0
          ? supabase
              .from('public_user_cards')
              .select('id, name, avatar_url')
              .in('id', customerIds)
          : Promise.resolve({ data: [] as any[] }),
      ]);

      const customersById = new Map<string, any>(
        (customers ?? []).map((c: any) => [c.id, c])
      );

      const latestByOrder = new Map<string, any>();
      const unreadByOrder = new Map<string, number>();
      for (const m of messages ?? []) {
        if (!latestByOrder.has(m.order_id)) latestByOrder.set(m.order_id, m);
        if (m.sender_id !== user.id && m.is_read === false) {
          unreadByOrder.set(m.order_id, (unreadByOrder.get(m.order_id) ?? 0) + 1);
        }
      }

      // ── Courier conversations: one per delivery task on my orders that
      // has an assigned courier. Loaded here (not merged into the customer
      // list) so each leg is exactly one unambiguous thread.
      try {
        const myOrderIds = ownedList.map((o: any) => o.id);
        if (myOrderIds.length > 0) {
          const { data: tasks } = await supabase
            .from('delivery_tasks')
            .select('id, order_id, task_type, status, courier_id, created_at')
            .in('order_id', myOrderIds)
            .not('courier_id', 'is', null)
            .neq('status', 'cancelled')
            .order('created_at', { ascending: false });

          const taskList = tasks ?? [];
          if (taskList.length > 0) {
            const taskIds = taskList.map((t: any) => t.id);
            const courierIds = Array.from(
              new Set(taskList.map((t: any) => t.courier_id).filter(Boolean))
            );
            const [{ data: courierMsgs }, { data: courierCards }] = await Promise.all([
              supabase
                .from('courier_chat_messages')
                .select('task_id, content, created_at, sender_id, is_read')
                .in('task_id', taskIds)
                // RLS already hides the courier↔customer thread from
                // technicians; the explicit filter keeps intent obvious.
                .eq('thread', 'technician')
                .order('created_at', { ascending: false }),
              courierIds.length > 0
                ? supabase
                    .from('public_user_cards')
                    .select('id, name, avatar_url')
                    .in('id', courierIds)
                : Promise.resolve({ data: [] as any[] }),
            ]);

            const cardById = new Map<string, any>(
              (courierCards ?? []).map((c: any) => [c.id, c])
            );
            const latestByTask = new Map<string, any>();
            const unreadByTask = new Map<string, number>();
            for (const m of courierMsgs ?? []) {
              if (!latestByTask.has(m.task_id)) latestByTask.set(m.task_id, m);
              if (m.sender_id !== user.id && m.is_read === false) {
                unreadByTask.set(m.task_id, (unreadByTask.get(m.task_id) ?? 0) + 1);
              }
            }
            const orderById = new Map<string, any>(ownedList.map((o: any) => [o.id, o]));
            const courierBuilt: CourierChatRow[] = taskList.map((t: any) => {
              const o = orderById.get(t.order_id);
              const orderNo = o?.order_number
                ? `#${o.order_number}`
                : `#${String(t.order_id).slice(0, 8)}`;
              const deviceLabel =
                deviceName(o?.device_brand, o?.device_model) ||
                (isRTL ? 'جهاز' : 'Device');
              const card = t.courier_id ? cardById.get(t.courier_id) : null;
              const last = latestByTask.get(t.id);
              return {
                taskId: t.id,
                title: `${deviceLabel} — ${orderNo}`,
                taskType: t.task_type as DeliveryTaskType,
                taskStatus: t.status as DeliveryTaskStatus,
                courierName: card?.name || (isRTL ? 'مندوب التوصيل' : 'Courier'),
                courierAvatar: card?.avatar_url ?? null,
                lastMessage: last?.content ?? null,
                lastAt: last?.created_at ?? t.created_at ?? null,
                unread: unreadByTask.get(t.id) ?? 0,
              };
            });
            courierBuilt.sort((a, b) => {
              const ta = a.lastAt ? new Date(a.lastAt).getTime() : 0;
              const tb = b.lastAt ? new Date(b.lastAt).getTime() : 0;
              return tb - ta;
            });
            setCourierRows(courierBuilt);
          } else {
            setCourierRows([]);
          }
        } else {
          setCourierRows([]);
        }
      } catch (e) {
        logger.warn('chats: courier threads load failed', e);
      }

      const built: ChatRow[] = list.map((o: any) => {
        const last = latestByOrder.get(o.id);
        const cust = o.user_id ? customersById.get(o.user_id) : null;
        // Each conversation is titled "customer name — #order"; when the
        // customer has no name the order number stands alone. order_number
        // falls back to a short id slice when missing.
        const orderNo = o.order_number
          ? `#${o.order_number}`
          : o.id
          ? `#${String(o.id).slice(0, 8)}`
          : '';
        const custName = (cust?.name ?? '').trim();
        return {
          orderId: o.id,
          customerId: o.user_id ?? null,
          customerName: custName || (isRTL ? 'عميل' : 'Customer'),
          customerAvatar: cust?.avatar_url ?? null,
          title: custName ? `${custName} — ${orderNo}` : orderNo,
          orderNo,
          orderStatus: o.status || 'pending',
          lastMessage: last?.content ?? null,
          lastAt: last?.created_at ?? o.created_at ?? null,
          unread: unreadByOrder.get(o.id) ?? 0,
        };
      });

      built.sort((a, b) => {
        const ta = a.lastAt ? new Date(a.lastAt).getTime() : 0;
        const tb = b.lastAt ? new Date(b.lastAt).getTime() : 0;
        return tb - ta;
      });

      setRows(built);
      setLoadFailed(false);
    } catch (e) {
      logger.warn('chats load failed', e);
      setLoadFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user?.id, isRTL]);

  useEffect(() => { load(); }, [load]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const openChat = (row: ChatRow) => {
    selection();
    router.push(`/chat/${row.orderId}` as any);
  };

  const openCourierChat = (row: CourierChatRow) => {
    selection();
    router.push({ pathname: '/courier-chat/[taskId]', params: { taskId: row.taskId } } as any);
  };

  const formatWhen = (iso: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) {
      return formatAppTimeOnly(d, isRTL);
    }
    return formatAppDateOnly(d, isRTL);
  };

  const renderItem = ({ item }: { item: ChatRow }) => {
    const sMeta = statusMeta(item.orderStatus, isRTL);
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => openChat(item)}
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${sMeta.label}`}
      >
        <Avatar name={item.customerName} uri={item.customerAvatar ?? undefined} size={50} />
        <View style={styles.rowBody}>
          <View style={styles.rowTop}>
            <Text style={styles.name} numberOfLines={1}>{item.customerName}</Text>
            <Text style={styles.when}>{formatWhen(item.lastAt)}</Text>
          </View>
          <Text style={styles.preview} numberOfLines={1}>
            {item.lastMessage
              ? item.lastMessage
              : (isRTL ? 'لا توجد رسائل بعد — ابدأ المحادثة' : 'No messages yet — start the chat')}
          </Text>
          <View style={styles.metaRow}>
            <View style={[styles.statusChip, { backgroundColor: sMeta.color + '18' }]}>
              <View style={[styles.statusDot, { backgroundColor: sMeta.color }]} />
              <Text style={[styles.statusChipText, { color: sMeta.color }]} numberOfLines={1}>
                {sMeta.label}
              </Text>
            </View>
            <Text style={styles.orderNo} numberOfLines={1}>{item.orderNo}</Text>
            {item.unread > 0 ? (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadText}>{item.unread}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const renderCourierItem = ({ item }: { item: CourierChatRow }) => {
    const legLabel = deliveryLegLabel(item.taskType, item.taskStatus)[isRTL ? 'ar' : 'en'];
    const closed = item.taskStatus === 'completed' || item.taskStatus === 'cancelled';
    const chipColor = closed ? '#10B981' : '#0EA5E9';
    return (
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => openCourierChat(item)}
        style={styles.row}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${legLabel}`}
      >
        <View style={styles.courierAvatar}>
          <MaterialCommunityIcons name="moped" size={24} color="#0EA5E9" />
        </View>
        <View style={styles.rowBody}>
          <View style={styles.rowTop}>
            <Text style={styles.name} numberOfLines={2}>{item.title}</Text>
            <Text style={styles.when}>{formatWhen(item.lastAt)}</Text>
          </View>
          <Text style={styles.preview} numberOfLines={1}>
            {item.lastMessage
              ? item.lastMessage
              : (isRTL ? 'لا توجد رسائل بعد — نسّق التسليم' : 'No messages yet — coordinate the hand-over')}
          </Text>
          <View style={styles.metaRow}>
            <View style={[styles.statusChip, { backgroundColor: chipColor + '18' }]}>
              <View style={[styles.statusDot, { backgroundColor: chipColor }]} />
              <Text style={[styles.statusChipText, { color: chipColor }]} numberOfLines={1}>
                {legLabel}
              </Text>
            </View>
            {item.unread > 0 ? (
              <View style={styles.unreadBadge}>
                <Text style={styles.unreadText}>{item.unread}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={C.background} />

      <ScreenHeader title={isRTL ? 'المحادثات' : 'Chats'} />

      {/* Customer vs courier conversations — separate operational threads. */}
      <SegmentedTabs
        value={tab}
        onChange={setTab}
        style={styles.tabs}
        tabs={[
          { key: 'customers', label: isRTL ? 'العملاء' : 'Customers', count: rows.reduce((sum, r) => sum + r.unread, 0) },
          { key: 'couriers', label: isRTL ? 'المندوبون' : 'Couriers', count: courierRows.reduce((sum, r) => sum + r.unread, 0) },
        ]}
      />

      {loading ? (
        <View style={styles.centerFill}>
          <ActivityIndicator color={C.primary} />
        </View>
      ) : loadFailed && rows.length === 0 ? (
        <ErrorState onRetry={() => { setLoading(true); void load(); }} />
      ) : tab === 'customers' && rows.length === 0 ? (
        <EmptyState
          icon="chat-outline"
          title={isRTL ? 'لا توجد محادثات بعد' : 'No conversations yet'}
          description={
            isRTL
              ? 'ستظهر هنا محادثاتك مع العملاء بعد قبول أول طلب صيانة.'
              : 'Your chats with customers will appear here once you accept your first repair job.'
          }
        />
      ) : tab === 'couriers' && courierRows.length === 0 ? (
        <EmptyState
          icon="moped-outline"
          title={isRTL ? 'لا توجد محادثات توصيل' : 'No courier conversations'}
          description={
            isRTL
              ? 'عندما يقبل مندوب مهمة استلام أو إعادة لأحد طلباتك، تظهر محادثتكما هنا لتنسيق التسليم.'
              : 'When a courier accepts a pickup or return task on one of your orders, your conversation appears here to coordinate the hand-over.'
          }
        />
      ) : tab === 'customers' ? (
        <FlatList
          data={rows}
          keyExtractor={(it) => it.orderId}
          renderItem={renderItem}
          contentContainerStyle={{
            padding: 16,
            paddingBottom: TECH_NAV_HEIGHT + 24,
            gap: 10,
          }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
              tintColor={C.primary}
            />
          }
        />
      ) : (
        <FlatList
          data={courierRows}
          keyExtractor={(it) => it.taskId}
          renderItem={renderCourierItem}
          contentContainerStyle={{
            padding: 16,
            paddingBottom: TECH_NAV_HEIGHT + 24,
            gap: 10,
          }}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
              tintColor={C.primary}
            />
          }
        />
      )}
    </SafeAreaView>
  );
}

const createStyles = (C: any, isRTL: boolean, SHADOWS: any) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: C.background },

    centerFill: { flex: 1, alignItems: 'center', justifyContent: 'center' },

    row: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center', gap: 12,
      backgroundColor: C.card,
      borderRadius: BORDER_RADIUS.lg,
      borderWidth: 1, borderColor: C.border,
      padding: 12,
      ...SHADOWS.small,
    },
    rowBody: { flex: 1, gap: 4 },
    rowTop: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center', justifyContent: 'space-between', gap: 8,
    },
    name: { flex: 1, color: C.text, fontWeight: '700', fontSize: 15,
      textAlign: isRTL ? 'right' : 'left' },
    orderNo: { flex: 1, marginHorizontal: 8, color: C.textSecondary, fontSize: 12, fontWeight: '700',
      textAlign: isRTL ? 'right' : 'left' },
    when: { color: C.textSecondary, fontSize: 11, fontWeight: '700' },
    preview: { color: C.textSecondary, fontSize: 13,
      textAlign: isRTL ? 'right' : 'left' },
    metaRow: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center', justifyContent: 'space-between',
      marginTop: 4,
    },
    statusChip: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: 5,
      paddingHorizontal: 9, paddingVertical: 4,
      borderRadius: 999,
      maxWidth: '75%',
    },
    statusDot: { width: 6, height: 6, borderRadius: 3 },
    statusChipText: { fontSize: 11, fontWeight: '700' },
    unreadBadge: {
      minWidth: 20, height: 20, borderRadius: 10,
      backgroundColor: C.primary,
      alignItems: 'center', justifyContent: 'center',
      paddingHorizontal: 6,
    },
    unreadText: { color: '#fff', fontSize: 11, fontWeight: '700' },
    tabs: { marginHorizontal: SPACING.md, marginBottom: SPACING.sm },
    courierAvatar: {
      width: 50, height: 50, borderRadius: 25,
      alignItems: 'center', justifyContent: 'center',
      backgroundColor: '#0EA5E918',
    },
  });
