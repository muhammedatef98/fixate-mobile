import React, { useState, useEffect } from 'react';
import { confirmStatusChange } from '../../utils/confirmStatusChange';
import HorizontalStrip from '../../components/HorizontalStrip';
import { deviceIcon } from '../../utils/deviceIcon';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  TextInput,
  Modal,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { MaterialIcons, MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';
import OsmMap from '../../components/OsmMap';
import { getColors, getShadows, SPACING, BORDER_RADIUS } from '../../constants/theme';
import { useApp } from '../../contexts/AppContext';
import * as ImagePicker from 'expo-image-picker';
import { requests, auth } from '../../lib/supabase-api';
import type { Order } from '../../lib/supabase-api';
import { getUserProfile } from '../../services/userService';
import {
  submitOffer,
  getMyOfferForOrder,
  withdrawOffer,
  type OrderOffer,
} from '../../services/offerMarketplaceService';
import { createReturnDeliveryTask } from '../../services/courierService';
import { logger } from '../../utils/logger';
import { fmtRequestDateTime } from '../../utils/dateFormat';
import {
  ORDER_STATUS_LABELS_AR,
  ORDER_STATUS_LABELS_EN,
  SPARE_PART_LABELS,
  type SparePartQuality,
  type AddonItem,
} from '../../types/order';
import { safeBack } from '../../utils/navigation';
import ImageViewer from '../../components/ImageViewer';
import ImagePickerSheet from '../../components/ImagePickerSheet';
import SparePartRequestSheet from '../../components/SparePartRequestSheet';
import { supabase } from '../../services/supabaseClient';
import { uploadOrderMedia } from '../../services/storageService';
import { resolveStorageUrls } from '../../utils/resolveStorageUrls';
import {
  startBroadcastingLocation,
  stopBroadcastingLocation,
} from '../../services/locationTrackingService';
import { recordOrderPayment, setEstimatedRepair } from '../../services/orderService';
import { ESTIMATED_REPAIR_OPTIONS, estimatedRepairLabel } from '../../utils/estimatedRepair';
import {
  getDeliveryTasksForOrder,
  subscribeToOrderDeliveryTasks,
  confirmableHandoff,
  confirmDeliveryHandoff,
  type DeliveryTask,
  type HandoffStage,
} from '../../services/courierService';
import { isCourierChatOpen } from '../../services/courierChatService';
import { getOrderTotals, fmtSAR } from '../../utils/orderMoney';
import { Riyal } from '../../components/Riyal';
import GearLoader from '../../components/GearLoader';
import {
  technicianOfferStateMeta,
  customerEstimateDisplay,
  type OfferStatus,
} from '../../utils/offerStatus';
import ScreenHeader from '../../components/ui/ScreenHeader';
import { deviceName } from '../../utils/deviceName';
import HeroCard from '../../components/ui/HeroCard';
import { ListRow } from '../../components/ui/ListGroup';
import { technicianNextStep, technicianStepIndex, technicianSteps } from '../../utils/technicianOrderSteps';
import { getFriendlyError } from '../../utils/errorMessages';
import ErrorState from '../../components/ErrorState';
import { EmptyState } from '../../components/ui/EmptyState';

// Human-readable label for how the customer wants the device serviced.
// Mirrors fulfillmentLabel in available-orders.tsx.
function fulfillmentLabel(type: string | null | undefined, ar: boolean): string {
  switch (type) {
    case 'mobile':
    case 'on_site':
      return ar ? 'خدمة في موقعك' : 'On-site service';
    case 'pickup':
    case 'pickup_delivery':
      return ar ? 'استلام وتسليم' : 'Pickup & delivery';
    case 'personal_handoff':
    case 'handoff':
    case 'drop_off':
      return ar ? 'تسليم باليد' : 'Drop-off / handoff';
    default:
      return ar ? 'طريقة الخدمة غير محددة' : 'Service method not specified';
  }
}

// Post-assignment workflow transitions. There is intentionally no 'accepted'
// entry: assignment happens only through the marketplace (the customer
// accepts one technician's offer via the atomic accept_order_offer RPC).
const STATUS_ACTIONS = [
  { status: 'picking_up', arLabel: 'بدء الاستلام', enLabel: 'Start Pickup', icon: 'car', color: '#3B82F6', arDesc: 'التوجه لاستلام الجهاز من العميل', enDesc: 'Collect the device from the customer' },
  { status: 'diagnosing', arLabel: 'بدء الفحص', enLabel: 'Start Diagnosing', icon: 'magnify', color: '#8B5CF6', arDesc: 'فحص الجهاز وتحديد الأعطال بدقة', enDesc: 'Inspect the device and find the fault' },
  { status: 'waiting_parts', arLabel: 'انتظار قطع غيار', enLabel: 'Waiting for Parts', icon: 'clock-outline', color: '#F59E0B', arDesc: 'الطلب معلق لحين توفر قطع الغيار', enDesc: 'On hold until the parts arrive' },
  { status: 'repairing', arLabel: 'بدء الإصلاح', enLabel: 'Start Repairing', icon: 'tools', color: '#EC4899', arDesc: 'البدء في عملية الإصلاح الفعلية', enDesc: 'Begin the repair work' },
  { status: 'testing', arLabel: 'اختبار الجودة', enLabel: 'Quality Testing', icon: 'flask', color: '#6366F1', arDesc: 'اختبار الجهاز بعد الإصلاح لضمان الجودة', enDesc: 'Test the device after the repair' },
  { status: 'delivering', arLabel: 'بدء التوصيل', enLabel: 'Start Delivery', icon: 'truck-delivery', color: '#06B6D4', arDesc: 'توصيل الجهاز للعميل بعد الإصلاح', enDesc: 'Return the repaired device to the customer' },
  { status: 'completed', arLabel: 'إكمال الطلب', enLabel: 'Complete Order', icon: 'check-all', color: '#10B981', arDesc: 'تسليم الجهاز وإغلاق الطلب', enDesc: 'Hand over the device and close the order' },
];

export default function ManageOrderScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  const isRTL = language === 'ar';
  const styles = makeStyles(isRTL);

  const [order, setOrder] = useState<Order | null>(null);
  const [customer, setCustomer] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [showOtherStatuses, setShowOtherStatuses] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [viewerImages, setViewerImages] = useState<string[]>([]);
  // Order-closure sheet: internal spare-part cost + remaining-balance
  // collection are captured when the technician completes the order.
  const [closeSheetOpen, setCloseSheetOpen] = useState(false);
  const [closingOrder, setClosingOrder] = useState(false);
  const [sparePartsCost, setSparePartsCost] = useState(''); // internal / accounting only
  const [collectedRemaining, setCollectedRemaining] = useState(false);
  // Live delivery task on this order (pickup&delivery) → courier chat entry.
  const [deliveryTask, setDeliveryTask] = useState<DeliveryTask | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [beforePhotos, setBeforePhotos] = useState<string[]>([]);
  const [afterPhotos, setAfterPhotos] = useState<string[]>([]);
  // Signed (display) versions of media / before / after. Raw arrays above
  // stay as the DB values so upload + delete writes use the original paths.
  const [resolvedMedia, setResolvedMedia] = useState<string[]>([]);
  const [resolvedBefore, setResolvedBefore] = useState<string[]>([]);
  const [resolvedAfter, setResolvedAfter] = useState<string[]>([]);
  const [photoSheetOpen, setPhotoSheetOpen] = useState(false);
  const [photoTarget, setPhotoTarget] = useState<'before' | 'after'>('before');
  const [sparePartSheet, setSparePartSheet] = useState(false);
  const [savingEta, setSavingEta] = useState(false);
  const [etaPickerOpen, setEtaPickerOpen] = useState(false);

  const saveEta = async (next: string | null) => {
    const prev = order?.estimated_repair ?? null;
    setOrder((o) => (o ? { ...o, estimated_repair: next } : o));
    setEtaPickerOpen(false);
    setSavingEta(true);
    try {
      if (order) await setEstimatedRepair(order.id, next);
    } catch (e) {
      logger.warn('setEstimatedRepair failed', e);
      setOrder((o) => (o ? { ...o, estimated_repair: prev } : o));
      Alert.alert(isRTL ? 'خطأ' : 'Error', isRTL ? 'تعذّر حفظ المدة' : 'Could not save the estimate');
    } finally {
      setSavingEta(false);
    }
  };
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [claimedByOther, setClaimedByOther] = useState(false);
  // Marketplace: my offer on this (still-open) request.
  const [myOffer, setMyOffer] = useState<OrderOffer | null>(null);
  const [offerAmount, setOfferAmount] = useState('');
  const [offerNote, setOfferNote] = useState('');
  const [submittingOffer, setSubmittingOffer] = useState(false);
  // Return-leg courier request (pickup&delivery orders in 'delivering').
  const [requestingCourier, setRequestingCourier] = useState(false);
  const [returnCourierRequested, setReturnCourierRequested] = useState(false);
  // Handoff handshake — technician confirming a courier hand-over/receipt.
  const [confirmingHandoff, setConfirmingHandoff] = useState(false);

  useEffect(() => {
    loadOrderDetails();

    // Subscribe to real-time updates
    let subscription: any = null;
    let unsubscribeTasks: (() => void) | null = null;
    if (id) {
      subscription = requests.subscribeToUpdates(id as string, (updatedOrder) => {
        if (updatedOrder) {
          setOrder(prev => ({ ...prev, ...updatedOrder }));
        }
      });
      // Courier leg progress (picked_up / delivered / confirmations) lives in
      // delivery_tasks — refresh the surfaced task live so the technician's
      // confirm button appears without a manual reload.
      unsubscribeTasks = subscribeToOrderDeliveryTasks(id as string, () => {
        getDeliveryTasksForOrder(id as string)
          .then((tasks) => {
            const active = tasks.find((t) => t.status !== 'completed' && t.status !== 'cancelled');
            setDeliveryTask(active ?? tasks[tasks.length - 1] ?? null);
          })
          .catch(() => {});
      });
    }

    return () => {
      if (subscription) {
        subscription.unsubscribe();
      }
      unsubscribeTasks?.();
    };
  }, [id]);

  // Live location broadcast — MOBILE jobs only: the technician is the one
  // travelling to the customer. On pickup&delivery orders the courier does
  // all the movement (tracked via courier_locations), so broadcasting the
  // technician's position would be pointless noise + a privacy leak.
  // Foreground-only (no background permission) — practical and battery-safe.
  useEffect(() => {
    if (!order || !id) return;
    const enRoute = ['accepted', 'picking_up', 'diagnosing', 'repairing', 'delivering']
      .includes(order.status);
    const fulfillment = (order as any).fulfillment_type ?? order.service_type;
    const travels = fulfillment === 'mobile';
    let cancelled = false;
    if (enRoute && travels && order.technician_id) {
      (async () => {
        const user = await auth.getCurrentUser();
        if (!cancelled && user && order.technician_id === user.id) {
          startBroadcastingLocation(user.id, String(id));
        }
      })();
    } else {
      stopBroadcastingLocation();
    }
    return () => {
      cancelled = true;
      stopBroadcastingLocation();
    };
  }, [order?.status, order?.technician_id, id]);

  const loadOrderDetails = async () => {
    try {
      const [orderData, me] = await Promise.all([
        requests.getById(id as string),
        auth.getCurrentUser(),
      ]);
      setOrder(orderData);
      setLoadFailed(false);
      // Check at open-time whether another technician already claimed it.
      if (
        orderData &&
        orderData.status !== 'pending' &&
        orderData.technician_id &&
        me?.id &&
        orderData.technician_id !== me.id
      ) {
        setClaimedByOther(true);
      }
      
      // Marketplace: load my offer on a still-open request so the offer card
      // reflects what I already quoted.
      if (orderData && orderData.status === 'pending' && me?.id) {
        const offer = await getMyOfferForOrder(me.id, orderData.id);
        setMyOffer(offer);
        if (offer?.status === 'pending') {
          setOfferAmount(String(Math.round(offer.amount)));
          setOfferNote(offer.note ?? '');
        }
      }

      // Pickup&delivery: surface the live courier task so the technician can
      // open the courier chat / see the leg status.
      if (orderData) {
        try {
          const tasks = await getDeliveryTasksForOrder(orderData.id);
          const active = tasks.find((t) => t.status !== 'completed' && t.status !== 'cancelled');
          setDeliveryTask(active ?? tasks[tasks.length - 1] ?? null);
        } catch {}
      }

      if (orderData?.user_id) {
        // IMPORTANT: use the userService lookup (queries `users` table by id),
        // NOT auth.getUserProfile() — that one returns the currently-signed-in
        // user (the technician), which caused the technician's own name/phone
        // to show up as if it were the customer.
        const customerProfile = await getUserProfile(orderData.user_id);
        setCustomer(customerProfile);
      }
      if (orderData) {
        setNotesDraft((orderData as any).technician_notes ?? '');
        const beforeArr: string[] = (orderData as any).before_photos ?? [];
        const afterArr: string[] = (orderData as any).after_photos ?? [];
        const mediaArr: string[] = (orderData as any).media_urls ?? [];
        setBeforePhotos(beforeArr);
        setAfterPhotos(afterArr);
        const [rm, rb, ra] = await Promise.all([
          resolveStorageUrls(mediaArr),
          resolveStorageUrls(beforeArr),
          resolveStorageUrls(afterArr),
        ]);
        setResolvedMedia(rm);
        setResolvedBefore(rb);
        setResolvedAfter(ra);
      }
    } catch (error) {
      logger.error('Error loading order:', error);
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  // Marketplace: technicians quote instead of claiming. The customer picks a
  // winner; assignment happens atomically server-side (accept_order_offer).
  const handleSubmitOffer = async () => {
    const amount = Number(offerAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      Alert.alert(
        isRTL ? 'تنبيه' : 'Notice',
        isRTL ? 'اكتب سعراً صحيحاً بالريال' : 'Enter a valid price in SAR'
      );
      return;
    }
    setSubmittingOffer(true);
    try {
      const wasResubmission = myOffer?.status === 'rejected' || myOffer?.status === 'withdrawn';
      const offer = await submitOffer(id as string, amount, offerNote.trim() || undefined);
      setMyOffer(offer);
      Alert.alert(
        isRTL ? 'تم الإرسال ✓' : 'Sent ✓',
        wasResubmission
          ? isRTL
            ? 'وصل عرضك الجديد للعميل. سيصلك إشعار إذا تم قبوله.'
            : "Your new offer reached the customer. You'll be notified if it's accepted."
          : isRTL
            ? 'وصل عرضك للعميل. سيصلك إشعار إذا تم قبوله.'
            : "Your offer reached the customer. You'll be notified if it's accepted."
      );
    } catch (error: any) {
      logger.error('Error submitting offer:', error);
      const closed = String(error?.message ?? '').includes('order_not_open');
      Alert.alert(
        isRTL ? 'خطأ' : 'Error',
        closed
          ? (isRTL ? 'هذا الطلب لم يعد متاحاً للعروض.' : 'This request is no longer open for offers.')
          : (isRTL ? 'تعذّر إرسال العرض' : 'Could not send the offer')
      );
    } finally {
      setSubmittingOffer(false);
    }
  };

  const handleWithdrawOffer = async () => {
    if (!myOffer) return;
    try {
      await withdrawOffer(myOffer.id);
      setMyOffer((prev) => (prev ? { ...prev, status: 'withdrawn' } : prev));
      setOfferAmount('');
      setOfferNote('');
    } catch (error) {
      logger.warn('withdraw offer failed', error);
      Alert.alert(
        isRTL ? 'خطأ' : 'Error',
        isRTL ? 'تعذّر سحب العرض' : 'Could not withdraw the offer'
      );
    }
  };

  // Pickup&delivery orders: once the device heads back (delivering), the
  // technician can request a courier for the return leg. Idempotent RPC.
  const handleRequestReturnCourier = async () => {
    setRequestingCourier(true);
    try {
      await createReturnDeliveryTask(id as string);
      setReturnCourierRequested(true);
      Alert.alert(
        isRTL ? 'تم ✓' : 'Done ✓',
        isRTL
          ? 'تم إنشاء مهمة إعادة الجهاز — سيقبلها أقرب مندوب متاح.'
          : 'Return delivery task created — the next available courier will take it.'
      );
    } catch (error) {
      logger.warn('return courier request failed', error);
      Alert.alert(
        isRTL ? 'خطأ' : 'Error',
        isRTL ? 'تعذّر طلب مندوب الإعادة' : 'Could not request the return courier'
      );
    } finally {
      setRequestingCourier(false);
    }
  };

  // Handoff handshake — the technician confirms receiving the device from the
  // courier (pickup leg) or handing it over for the return leg.
  const handleConfirmHandoff = async (taskId: string, stage: HandoffStage) => {
    if (confirmingHandoff) return;
    setConfirmingHandoff(true);
    try {
      const updated = await confirmDeliveryHandoff(taskId, stage);
      setDeliveryTask(updated);
    } catch (error) {
      logger.warn('confirmDeliveryHandoff failed', error);
      Alert.alert(
        isRTL ? 'خطأ' : 'Error',
        isRTL ? 'تعذّر تسجيل التأكيد. حاول مرة أخرى.' : 'Could not record the confirmation. Try again.'
      );
    } finally {
      setConfirmingHandoff(false);
    }
  };

  const handleUpdateStatus = async (newStatus: string) => {
    // Completing an order goes through the closure sheet: internal spare-part
    // cost + confirmation that any remaining balance was collected.
    if (newStatus === 'completed') {
      setCollectedRemaining(false);
      setCloseSheetOpen(true);
      return;
    }
    const statusAction = STATUS_ACTIONS.find(a => a.status === newStatus);
    const label = (isRTL ? statusAction?.arLabel : statusAction?.enLabel) ?? newStatus;
    if (!(await confirmStatusChange(label, isRTL))) return;
    try {
      setUpdating(true);
      await requests.updateStatus(id as string, newStatus as any);

      Alert.alert(
        isRTL ? 'نجح' : 'Success',
        isRTL 
          ? `تم تحديث الحالة إلى: ${statusAction?.arLabel}`
          : `Status updated to: ${statusAction?.enLabel}`
      );
    } catch (error) {
      logger.error('Error updating status:', error);
      Alert.alert(
        isRTL ? 'خطأ' : 'Error',
        isRTL ? 'حدث خطأ أثناء تحديث الحالة' : 'Error updating status'
      );
    } finally {
      setUpdating(false);
    }
  };

  // Close the order: persist the internal spare-part cost (never shown to the
  // customer), record the remaining cash collection when required, then mark
  // the order completed.
  const handleCloseOrder = async () => {
    if (!order || !totals) return;
    const spareCost = Number(sparePartsCost);
    if (sparePartsCost.trim() !== '' && (!Number.isFinite(spareCost) || spareCost < 0)) {
      Alert.alert(isRTL ? 'تنبيه' : 'Notice', isRTL ? 'أدخل تكلفة قطع غيار صحيحة' : 'Enter a valid spare-part cost');
      return;
    }
    if (totals.remaining > 0 && !collectedRemaining) {
      Alert.alert(
        isRTL ? 'تنبيه' : 'Notice',
        isRTL
          ? `أكد أولاً أنك حصّلت المتبقي (${fmtSAR(totals.remaining, isRTL)}) من العميل.`
          : `Please confirm you collected the remaining ${fmtSAR(totals.remaining, isRTL)} from the customer first.`
      );
      return;
    }
    setClosingOrder(true);
    try {
      if (sparePartsCost.trim() !== '' && spareCost > 0) {
        const { error: spareErr } = await supabase
          .from('orders')
          .update({ spare_parts_cost: spareCost })
          .eq('id', id as string);
        if (spareErr) logger.warn('spare_parts_cost update failed', spareErr);
      }
      if (totals.remaining > 0) {
        await recordOrderPayment(
          id as string,
          totals.remaining,
          (order as any).payment_method || 'cash',
          'Collected by technician at order closure'
        );
      }
      await requests.updateStatus(id as string, 'completed' as any);
      setCloseSheetOpen(false);
      setSparePartsCost('');
      Alert.alert(
        isRTL ? 'تم إكمال الطلب 🎉' : 'Order completed 🎉',
        isRTL ? 'تم إغلاق الطلب وتحديث الحسابات.' : 'The order is closed and the accounts are updated.'
      );
    } catch (error) {
      logger.error('close order failed', error);
      Alert.alert(
        isRTL ? 'خطأ' : 'Error',
        isRTL ? 'تعذّر إكمال الطلب، حاول مرة أخرى' : 'Could not complete the order, try again'
      );
    } finally {
      setClosingOrder(false);
    }
  };

  const saveNotes = async () => {
    setSavingNotes(true);
    try {
      const { error } = await supabase
        .from('orders')
        .update({ technician_notes: notesDraft.trim() })
        .eq('id', id as string);
      if (error) throw error;
      Alert.alert(isRTL ? 'تم' : 'Saved', isRTL ? 'تم حفظ الملاحظات' : 'Notes saved');
    } catch (e: any) {
      Alert.alert(isRTL ? 'خطأ' : 'Error', getFriendlyError(e, isRTL ? 'ar' : 'en'));
    } finally {
      setSavingNotes(false);
    }
  };

  const pickPhotos = async (source: 'camera' | 'gallery') => {
    try {
      const perm =
        source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert(
          isRTL ? 'تنبيه' : 'Alert',
          isRTL ? 'نحتاج إذن الوصول' : 'Permission is required'
        );
        return;
      }
      const result =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ quality: 0.7 })
          : await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ['images'],
              allowsMultipleSelection: true,
              quality: 0.7,
            });
      if (result.canceled || !result.assets?.length) return;

      setUploadingPhotos(true);
      const user = await auth.getCurrentUser();
      if (!user) return;
      const uploaded = await uploadOrderMedia(
        user.id,
        result.assets.map((a) => a.uri),
        `orders/${id}/${photoTarget}`
      );
      const column = photoTarget === 'before' ? 'before_photos' : 'after_photos';
      const current = photoTarget === 'before' ? beforePhotos : afterPhotos;
      const next = [...current, ...uploaded].slice(0, 10);
      const { error } = await supabase
        .from('orders')
        .update({ [column]: next })
        .eq('id', id as string);
      if (error) throw error;
      if (photoTarget === 'before') setBeforePhotos(next);
      else setAfterPhotos(next);
      const resolved = await resolveStorageUrls(next);
      if (photoTarget === 'before') setResolvedBefore(resolved);
      else setResolvedAfter(resolved);
    } catch (e: any) {
      Alert.alert(isRTL ? 'خطأ' : 'Error', getFriendlyError(e, isRTL ? 'ar' : 'en'));
    } finally {
      setUploadingPhotos(false);
    }
  };

  const removePhoto = async (kind: 'before' | 'after', url: string) => {
    const column = kind === 'before' ? 'before_photos' : 'after_photos';
    const current = kind === 'before' ? beforePhotos : afterPhotos;
    const next = current.filter((u) => u !== url);
    // Optimistic — revert on failure.
    if (kind === 'before') setBeforePhotos(next);
    else setAfterPhotos(next);
    const currentResolved = kind === 'before' ? resolvedBefore : resolvedAfter;
    try {
      const { error } = await supabase
        .from('orders')
        .update({ [column]: next })
        .eq('id', id as string);
      if (error) throw error;
      const resolved = await resolveStorageUrls(next);
      if (kind === 'before') setResolvedBefore(resolved);
      else setResolvedAfter(resolved);
    } catch (e: any) {
      if (kind === 'before') setBeforePhotos(current);
      else setAfterPhotos(current);
      if (kind === 'before') setResolvedBefore(currentResolved);
      else setResolvedAfter(currentResolved);
      Alert.alert(isRTL ? 'خطأ' : 'Error', getFriendlyError(e, isRTL ? 'ar' : 'en'));
    }
  };

  const openPhotoViewer = (images: string[], index: number) => {
    setViewerImages(images);
    setViewerIndex(index);
    setViewerOpen(true);
  };

  // Payment architecture v2: the accepted marketplace offer IS the agreed
  // price (legacy rows fall back to final_price). All money figures derive
  // from the shared helper so they can't drift from other screens.
  const totals = order ? getOrderTotals(order as any) : null;
  const hasAgreedPrice = !!(
    (order as any)?.accepted_offer_amount != null || (order as any)?.final_price != null
  );

  const getNextActions = () => {
    if (!order) return [];

    // Open (pending) requests are offer-based now — no direct claim. The
    // dedicated offer card below handles this state.
    if (order.status === 'pending') {
      return [];
    }

    // Awaiting the customer's payment confirmation — no manual transitions
    // until they confirm (the accepted offer is already the agreed price).
    if (order.status === 'quoted' || order.status === 'awaiting_payment') return [];

    return STATUS_ACTIONS.filter((a) => {
      if (a.status === 'pending' || a.status === 'accepted') return false;
      if (a.status === order.status) return false;
      return true;
    });
  };

  const openLocation = () => {
    if (order?.latitude && order?.longitude) {
      const url = `https://www.google.com/maps/search/?api=1&query=${order.latitude},${order.longitude}`;
      Linking.openURL(url);
    }
  };

  const openNavigation = () => {
    if (order?.latitude && order?.longitude) {
      const url = `https://www.google.com/maps/dir/?api=1&destination=${order.latitude},${order.longitude}`;
      Linking.openURL(url);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]}>
        <View style={styles.loadingContainer}>
          <GearLoader size={48} />
        </View>
      </SafeAreaView>
    );
  }

  if (!order && loadFailed) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]}>
        <ScreenHeader title={isRTL ? 'تفاصيل الطلب' : 'Order details'} onBack={() => safeBack('/(technician)')} />
        <ErrorState onRetry={() => { setLoading(true); void loadOrderDetails(); }} />
      </SafeAreaView>
    );
  }

  if (!order) {
    return (
      <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]}>
        <ScreenHeader title={isRTL ? 'تفاصيل الطلب' : 'Order details'} onBack={() => safeBack('/(technician)')} />
        <EmptyState
          icon="file-search-outline"
          title={isRTL ? 'لم يتم العثور على الطلب' : 'Order not found'}
          description={isRTL ? 'ربما تم حذفه أو لم تعد طرفاً فيه.' : "It may have been removed, or it's no longer yours to view."}
          actionLabel={isRTL ? 'رجوع' : 'Go back'}
          onAction={() => safeBack('/(technician)')}
        />
      </SafeAreaView>
    );
  }

  const nextActions = getNextActions();
  // Terminal states — no call/contact actions once the order is closed (Fix 2).
  const isTerminal = ['rejected', 'cancelled', 'completed'].includes(order.status);
  const isStopped = claimedByOther || ['rejected', 'cancelled', 'expired'].includes(order.status);
  const fulfillment = (order as any).fulfillment_type ?? order.service_type;
  const steps = technicianSteps(fulfillment);
  const stepIndex = technicianStepIndex(order.status, fulfillment);
  const nextStatus = technicianNextStep(order.status, fulfillment);
  const nextAction = nextActions.find((a) => a.status === nextStatus);
  const otherActions = nextActions.filter((a) => a !== nextAction);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]}>
      {/* Custom header with safeBack — the native Stack header was leaving
          the back button frozen on iOS when this screen was reached via a
          replace from /(technician)/index. */}
      <ScreenHeader
        title={isRTL ? 'إدارة الطلب' : 'Manage order'}
        onBack={() => safeBack('/(technician)')}
      />

      <ScrollView style={styles.scrollView} showsVerticalScrollIndicator={false}>
        <HeroCard watermark={deviceIcon(order.service_id)} muted={isStopped} style={{ marginBottom: SPACING.m }}>
          <Text style={styles.heroStatus}>
            {isRTL ? ORDER_STATUS_LABELS_AR[order.status] : ORDER_STATUS_LABELS_EN[order.status]}
          </Text>
          <Text style={styles.heroDevice}>
            {[deviceName(order.device_brand, order.device_model), (order as any).order_number].filter(Boolean).join(' · ')}
          </Text>
          {!isStopped && stepIndex >= 0 && (
            <>
              <View style={styles.heroBar}>
                {steps.map((step, i) => (
                  <View key={step} style={[styles.heroBarStep, i <= stepIndex && styles.heroBarStepDone]} />
                ))}
              </View>
              <Text style={styles.heroProgress}>
                {isRTL ? `خطوة ${stepIndex + 1} من ${steps.length}` : `Step ${stepIndex + 1} of ${steps.length}`}
              </Text>
            </>
          )}
        </HeroCard>

        {/* Claimed-by-other banner — shown when this technician opened the
            order from a push notification but another tech already accepted. */}
        {claimedByOther && (
          <View style={[styles.card, { backgroundColor: COLORS.warningSoft, borderWidth: 1, borderColor: COLORS.warning }, SHADOWS.small]}>
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
              <MaterialCommunityIcons name="account-clock-outline" size={24} color={COLORS.warning} />
              <Text style={{ flex: 1, color: COLORS.text, fontWeight: '700', fontSize: 15, textAlign: isRTL ? 'right' : 'left' }}>
                {isRTL ? 'اختار العميل فنياً آخر لهذا الطلب' : 'The customer chose another technician for this request'}
              </Text>
            </View>
          </View>
        )}

        {/* Marketplace offer card — open requests take quotes, not claims. */}
        {order.status === 'pending' && !claimedByOther && (
          <View style={[styles.card, { backgroundColor: COLORS.card }, SHADOWS.medium]}>
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <MaterialCommunityIcons name="cash-plus" size={22} color={COLORS.primary} />
              <Text style={{ color: COLORS.text, fontWeight: '700', fontSize: 16 }}>
                {isRTL ? 'قدّم عرض سعر' : 'Submit your offer'}
              </Text>
            </View>
            <Text style={{ color: COLORS.textSecondary, fontSize: 13, lineHeight: 20, textAlign: isRTL ? 'right' : 'left', marginBottom: 10 }}>
              {isRTL
                ? 'يرى العميل عرضك مع عروض الفنيين الآخرين ويختار واحداً.'
                : 'The customer compares offers from nearby technicians and picks one.'}
            </Text>

            {/* The customer's starting estimate — context for pricing the
                offer. Explicitly an estimate, never a committed price. */}
            <View
              style={{
                flexDirection: isRTL ? 'row-reverse' : 'row',
                alignItems: 'center',
                gap: 8,
                backgroundColor: COLORS.primary + '0F',
                borderRadius: BORDER_RADIUS.md,
                padding: 10,
                marginBottom: 12,
              }}
            >
              <MaterialCommunityIcons name="calculator-variant-outline" size={18} color={COLORS.primary} />
              <Text style={{ flex: 1, color: COLORS.text, fontSize: 13, fontWeight: '700', textAlign: isRTL ? 'right' : 'left' }}>
                {customerEstimateDisplay((order as any).estimated_price, isRTL).label}
                {': '}
                {customerEstimateDisplay((order as any).estimated_price, isRTL).value}
              </Text>
              <Text style={{ color: COLORS.textSecondary, fontSize: 11, fontWeight: '700' }}>
                {isRTL ? 'ليس سعراً نهائياً' : 'Not a final price'}
              </Text>
            </View>

            {/* Customer declined my previous offer — explicit, with a clear
                invitation to re-offer (this is NOT "order unavailable"). */}
            {myOffer && (myOffer.status === 'rejected' || myOffer.status === 'withdrawn') && (
              <View
                style={{
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                  alignItems: 'center',
                  gap: 8,
                  backgroundColor: myOffer.status === 'rejected' ? '#EF444412' : COLORS.textSecondary + '12',
                  borderRadius: BORDER_RADIUS.md,
                  padding: 10,
                  marginBottom: 10,
                }}
              >
                <MaterialCommunityIcons
                  name={myOffer.status === 'rejected' ? 'close-octagon-outline' : 'undo-variant'}
                  size={18}
                  color={myOffer.status === 'rejected' ? '#DC2626' : COLORS.textSecondary}
                />
                <Text
                  style={{
                    flex: 1,
                    color: myOffer.status === 'rejected' ? '#B91C1C' : COLORS.textSecondary,
                    fontSize: 13,
                    fontWeight: '700',
                    lineHeight: 18,
                    textAlign: isRTL ? 'right' : 'left',
                  }}
                >
                  {myOffer.status === 'rejected'
                    ? (isRTL
                        ? `رفض العميل عرضك السابق (${Math.round(myOffer.amount)} ريال) — يمكنك تقديم عرض جديد بسعر مختلف.`
                        : `The customer declined your previous offer (${Math.round(myOffer.amount)} SAR) — you can send a new one at a different price.`)
                    : technicianOfferStateMeta(myOffer.status as OfferStatus)[isRTL ? 'ar' : 'en']}
                </Text>
              </View>
            )}

            {myOffer?.status === 'pending' && (
              <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <MaterialCommunityIcons name="check-circle-outline" size={18} color={COLORS.primary} />
                <Text style={{ color: COLORS.text, fontSize: 13, fontWeight: '700', flex: 1, textAlign: isRTL ? 'right' : 'left' }}>
                  {isRTL
                    ? `عرضك الحالي: ${Math.round(myOffer.amount)} ريال — يمكنك تعديله أو سحبه.`
                    : `Your current offer: ${Math.round(myOffer.amount)} SAR — you can revise or withdraw it.`}
                </Text>
                <TouchableOpacity onPress={handleWithdrawOffer} accessibilityRole="button">
                  <Text style={{ color: '#DC2626', fontSize: 13, fontWeight: '700' }}>
                    {isRTL ? 'سحب' : 'Withdraw'}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.md, paddingHorizontal: 12, minHeight: 50, gap: 8 }}>
              <TextInput
                style={{ flex: 1, fontSize: 15, color: COLORS.text }}
                placeholder={isRTL ? 'السعر المعروض' : 'Offered price'}
                placeholderTextColor={COLORS.textSecondary}
                keyboardType="numeric"
                value={offerAmount}
                onChangeText={setOfferAmount}
                textAlign={isRTL ? 'right' : 'left'}
              />
              <Text style={{ color: COLORS.textSecondary, fontWeight: '700' }}><Riyal /></Text>
            </View>
            <View style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.md, paddingHorizontal: 12, paddingVertical: 8, minHeight: 64, marginTop: 10 }}>
              <TextInput
                style={{ fontSize: 14, color: COLORS.text }}
                placeholder={isRTL ? 'ملاحظة للعميل (اختياري)' : 'Note to the customer (optional)'}
                placeholderTextColor={COLORS.textSecondary}
                value={offerNote}
                onChangeText={setOfferNote}
                multiline
                textAlign={isRTL ? 'right' : 'left'}
              />
            </View>
            <TouchableOpacity
              style={{ backgroundColor: COLORS.primary, borderRadius: BORDER_RADIUS.md, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 12, opacity: submittingOffer ? 0.6 : 1 }}
              onPress={handleSubmitOffer}
              disabled={submittingOffer}
              accessibilityRole="button"
            >
              {submittingOffer ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 15 }}>
                  {myOffer?.status === 'pending'
                    ? isRTL ? 'تحديث العرض' : 'Update offer'
                    : myOffer?.status === 'rejected' || myOffer?.status === 'withdrawn'
                      ? isRTL ? 'إرسال عرض جديد' : 'Send a new offer'
                      : isRTL ? 'إرسال العرض' : 'Send offer'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* Fix 4 — REJECTED order: read-only terminal summary. No quote, no
            workflow actions; the device/client info below stays visible. */}
        {order.status === 'rejected' && (
          <View style={[styles.card, { backgroundColor: COLORS.errorSoft, borderWidth: 1, borderColor: COLORS.error }, SHADOWS.small]}>
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
              <MaterialCommunityIcons name="close-octagon" size={24} color={COLORS.error} />
              <Text style={{ flex: 1, color: COLORS.error, fontWeight: '700', fontSize: 16, textAlign: isRTL ? 'right' : 'left' }}>
                {isRTL ? 'الطلب مرفوض' : 'Request rejected'}
              </Text>
            </View>
            <Text style={{ color: COLORS.text, fontSize: 14, lineHeight: 22, marginTop: 10, textAlign: isRTL ? 'right' : 'left', writingDirection: isRTL ? 'rtl' : 'ltr' }}>
              {isRTL ? 'السبب: ' : 'Reason: '}
              {(order as any).rejection_reason || (isRTL ? 'لم يُذكر سبب محدد' : 'No specific reason given')}
            </Text>
            {(order as any).updated_at ? (
              <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 6, marginTop: 10 }}>
                <MaterialCommunityIcons name="clock-outline" size={15} color={COLORS.textSecondary} />
                <Text style={{ color: COLORS.textSecondary, fontSize: 13, fontWeight: '600' }}>
                  {fmtRequestDateTime((order as any).updated_at, isRTL)}
                </Text>
              </View>
            ) : null}
            <Text style={{ color: COLORS.textSecondary, fontSize: 13, marginTop: 10, textAlign: isRTL ? 'right' : 'left' }}>
              {isRTL ? 'هذا الطلب مُغلق ولا يمكن اتخاذ أي إجراء عليه.' : 'This request is closed — no further action is possible.'}
            </Text>
          </View>
        )}

        {/* Awaiting the customer's payment confirmation (they just accepted
            this technician's offer). */}
        {order.status === 'awaiting_payment' && (
          <View style={[styles.card, { backgroundColor: '#0EA5E915', borderWidth: 1, borderColor: '#0EA5E9' }]}>
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10 }}>
              <MaterialCommunityIcons name="credit-card-clock" size={24} color="#0EA5E9" />
              <Text style={{ flex: 1, color: COLORS.text, fontWeight: '700', textAlign: isRTL ? 'right' : 'left' }}>
                {isRTL
                  ? `قبل العميل عرضك (${totals ? fmtSAR(totals.agreedAmount, isRTL) : ''}) — بانتظار تأكيد الدفع قبل بدء العمل.`
                  : `The customer accepted your offer${totals ? ` (${fmtSAR(totals.agreedAmount, isRTL)})` : ''} — awaiting their payment confirmation before work starts.`}
              </Text>
            </View>
          </View>
        )}

        {/* Professional Workflow Control */}
        {!claimedByOther &&
          order.status !== 'quoted' &&
          order.status !== 'awaiting_payment' &&
          order.status !== 'completed' &&
          order.status !== 'cancelled' &&
          order.status !== 'rejected' && (
          <View style={[styles.card, { backgroundColor: COLORS.card }, SHADOWS.medium]}>
            <Text style={[styles.cardTitle, { color: COLORS.text }]}>
              {isRTL ? 'الخطوة التالية' : 'Next step'}
            </Text>
            {nextActions.length === 0 && (
              <Text style={[styles.sectionSubtitle, { color: COLORS.textSecondary }]}>
                {isRTL ? 'لا إجراءات متاحة حالياً' : 'No actions available right now'}
              </Text>
            )}
            {nextAction && (
              <>
                <Text style={[styles.sectionSubtitle, { color: COLORS.textSecondary, marginBottom: SPACING.m }]}>
                  {isRTL ? nextAction.arDesc : nextAction.enDesc}
                </Text>
                <TouchableOpacity
                  style={[styles.nextButton, { backgroundColor: COLORS.primary, opacity: updating ? 0.6 : 1 }]}
                  onPress={() => handleUpdateStatus(nextAction.status)}
                  disabled={updating}
                  accessibilityRole="button"
                >
                  <MaterialCommunityIcons name={nextAction.icon as any} size={22} color="#FFFFFF" />
                  <Text style={styles.nextButtonText}>{isRTL ? nextAction.arLabel : nextAction.enLabel}</Text>
                </TouchableOpacity>
              </>
            )}
            {otherActions.length > 0 && (
              <TouchableOpacity
                style={styles.otherToggle}
                onPress={() => setShowOtherStatuses((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: showOtherStatuses }}
              >
                <Text style={{ color: COLORS.textSecondary, fontSize: 14, fontWeight: '600' }}>
                  {isRTL ? 'اختيار حالة أخرى' : 'Choose another status'}
                </Text>
                <MaterialCommunityIcons
                  name={showOtherStatuses ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color={COLORS.textSecondary}
                />
              </TouchableOpacity>
            )}
            {showOtherStatuses &&
              otherActions.map((action) => (
                <ListRow
                  key={action.status}
                  icon={action.icon as any}
                  label={isRTL ? action.arLabel : action.enLabel}
                  caption={isRTL ? action.arDesc : action.enDesc}
                  onPress={() => {
                    if (!updating) void handleUpdateStatus(action.status);
                  }}
                />
              ))}

            {/* Pickup&delivery: request the return-leg courier once the
                device heads back to the customer. Idempotent server-side. */}
            {order.status === 'delivering' &&
              ['pickup', 'pickup_delivery'].includes(
                ((order as any).fulfillment_type ?? order.service_type) as string
              ) && (
                <TouchableOpacity
                  style={{
                    flexDirection: isRTL ? 'row-reverse' : 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    borderWidth: 1,
                    borderColor: COLORS.primary,
                    borderRadius: BORDER_RADIUS.md,
                    minHeight: 46,
                    marginTop: SPACING.m,
                    opacity: requestingCourier ? 0.6 : 1,
                  }}
                  onPress={handleRequestReturnCourier}
                  disabled={requestingCourier || returnCourierRequested}
                  accessibilityRole="button"
                >
                  <MaterialCommunityIcons name="moped" size={18} color={COLORS.primary} />
                  <Text style={{ color: COLORS.primary, fontWeight: '700', fontSize: 14 }}>
                    {returnCourierRequested
                      ? isRTL ? 'تم طلب مندوب الإعادة ✓' : 'Return courier requested ✓'
                      : isRTL ? 'طلب مندوب لإعادة الجهاز' : 'Request return courier'}
                  </Text>
                </TouchableOpacity>
              )}

            {/* The old FEAT-03 "reject request" action was retired with the
                marketplace model: technicians who don't want an open request
                simply don't offer on it. (Letting any technician mark an open
                customer request 'rejected' was also an abuse vector, and the
                RLS policy that permitted it has been dropped.) */}
          </View>
        )}

        {/* Handoff handshake — confirm receiving the device from the courier
            (pickup leg) or handing it over to him (return leg). */}
        {deliveryTask && (() => {
          const stage = confirmableHandoff(deliveryTask, 'technician');
          if (!stage) return null;
          const label =
            stage === 'delivery'
              ? isRTL ? 'تأكيد استلام الجهاز من المندوب' : 'Confirm receiving the device from the courier'
              : isRTL ? 'تأكيد تسليم الجهاز للمندوب' : 'Confirm handing the device to the courier';
          return (
            <View style={[styles.actionButtonRow, { marginBottom: SPACING.m }]}>
              <TouchableOpacity
                style={[
                  styles.chatButton,
                  { backgroundColor: COLORS.primary, flex: 1, opacity: confirmingHandoff ? 0.7 : 1 },
                  SHADOWS.small,
                ]}
                disabled={confirmingHandoff}
                onPress={() => void handleConfirmHandoff(deliveryTask.id, stage)}
                accessibilityRole="button"
                accessibilityLabel={label}
              >
                <MaterialCommunityIcons name="handshake" size={22} color="#FFFFFF" />
                <Text style={styles.chatButtonText}>{label}</Text>
              </TouchableOpacity>
            </View>
          );
        })()}

        {/* Courier coordination — pickup&delivery orders with a live courier
            leg get a direct courier chat (customer is never part of it). */}
        {deliveryTask && isCourierChatOpen(deliveryTask.status) && (
          <View style={[styles.actionButtonRow, { marginBottom: SPACING.m }]}>
            <TouchableOpacity
              style={[styles.chatButton, { backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border, flex: 1 }]}
              onPress={() => router.push({
                pathname: '/courier-chat/[taskId]',
                params: { taskId: deliveryTask.id },
              } as any)}
              accessibilityRole="button"
            >
              <MaterialCommunityIcons name="moped" size={22} color={COLORS.primary} />
              <Text style={[styles.chatButtonText, { color: COLORS.text }]}>
                {isRTL ? 'مراسلة المندوب' : 'Chat courier'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.chatButton, { backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border, flex: 1 }]}
              onPress={() => router.push({
                pathname: '/track-courier/[taskId]',
                params: { taskId: deliveryTask.id },
              } as any)}
              accessibilityRole="button"
              accessibilityLabel={isRTL ? 'تتبع المندوب' : 'Track courier'}
            >
              <MaterialCommunityIcons name="map-marker-path" size={22} color={COLORS.primary} />
              <Text style={[styles.chatButtonText, { color: COLORS.text }]}>
                {isRTL ? 'تتبع المندوب' : 'Track courier'}
              </Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Action Buttons — hidden on terminal/rejected orders (Fix 4). */}
        {!claimedByOther && order.status !== 'pending' && order.status !== 'cancelled' && order.status !== 'rejected' && (
          <View style={styles.actionButtonRow}>
            <TouchableOpacity
              style={[styles.chatButton, { backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border, flex: 1 }]}
              onPress={() => router.push({
                pathname: `/chat/${order.id}`,
                params: { otherUserName: isRTL ? 'العميل' : 'Customer' }
              })}
            >
              <MaterialIcons name="chat" size={24} color={COLORS.primary} />
              <Text style={[styles.chatButtonText, { color: COLORS.text }]}>
                {isRTL ? 'مراسلة العميل' : 'Chat'}
              </Text>
            </TouchableOpacity>

            {!isTerminal && order.customer_phone && (
              <TouchableOpacity
                style={[styles.chatButton, { backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border, flex: 1 }]}
                onPress={() => Linking.openURL(`tel:${order.customer_phone}`)}
              >
                <MaterialIcons name="phone" size={24} color={COLORS.primary} />
                <Text style={[styles.chatButtonText, { color: COLORS.text }]}>
                  {isRTL ? 'اتصال' : 'Call'}
                </Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Estimated repair time — technician's repair-duration promise to the
            customer. Active repair states only, never on pending/terminal
            orders, and kept clearly distinct from courier/pickup timing. */}
        {!claimedByOther && order.status !== 'pending' && !isTerminal && (
          <View style={[styles.card, { backgroundColor: COLORS.card }, SHADOWS.medium]}>
            <Text style={[styles.cardTitle, { color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}>
              {isRTL ? 'المدة المتوقعة للإصلاح' : 'Estimated repair time'}
            </Text>
            <Text style={{ color: COLORS.textSecondary, fontSize: 12, marginBottom: 12, textAlign: isRTL ? 'right' : 'left' }}>
              {isRTL
                ? 'يراها العميل في تفاصيل طلبه. تخص الإصلاح فقط وليست وقت الاستلام أو التوصيل.'
                : 'Shown to the customer in their order. Repair time only — not pickup or delivery.'}
            </Text>
            {/* Clean dropdown selector (hour-based) */}
            <TouchableOpacity
              disabled={savingEta}
              onPress={() => setEtaPickerOpen(true)}
              style={{
                flexDirection: isRTL ? 'row-reverse' : 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderWidth: 1,
                borderColor: COLORS.border,
                borderRadius: BORDER_RADIUS.md,
                paddingVertical: 12,
                paddingHorizontal: 14,
                backgroundColor: COLORS.background,
              }}
              accessibilityRole="button"
              accessibilityLabel={isRTL ? 'اختر المدة المتوقعة' : 'Select estimated duration'}
            >
              <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 8 }}>
                <MaterialCommunityIcons name="timer-sand" size={18} color={COLORS.primary} />
                <Text style={{ color: order.estimated_repair ? COLORS.text : COLORS.textSecondary, fontWeight: '600', fontSize: 14 }}>
                  {estimatedRepairLabel(order.estimated_repair, isRTL) ?? (isRTL ? 'اختر المدة…' : 'Select a duration…')}
                </Text>
              </View>
              {savingEta ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <MaterialCommunityIcons name="chevron-down" size={20} color={COLORS.textSecondary} />
              )}
            </TouchableOpacity>
          </View>
        )}

        {/* Estimated-duration dropdown list */}
        <Modal visible={etaPickerOpen} transparent animationType="fade" onRequestClose={() => setEtaPickerOpen(false)}>
          <TouchableOpacity
            style={{ flex: 1, backgroundColor: '#00000066', justifyContent: 'center', padding: 28 }}
            activeOpacity={1}
            onPress={() => setEtaPickerOpen(false)}
          >
            <View style={{ backgroundColor: COLORS.card, borderRadius: BORDER_RADIUS.lg, overflow: 'hidden' }}>
              <Text style={{ color: COLORS.text, fontWeight: '700', fontSize: 15, padding: 16, textAlign: isRTL ? 'right' : 'left' }}>
                {isRTL ? 'المدة المتوقعة للإصلاح' : 'Estimated repair time'}
              </Text>
              {ESTIMATED_REPAIR_OPTIONS.map((opt) => {
                const selected = order.estimated_repair === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    onPress={() => void saveEta(selected ? null : opt.key)}
                    style={{
                      flexDirection: isRTL ? 'row-reverse' : 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingVertical: 14,
                      paddingHorizontal: 16,
                      borderTopWidth: StyleSheet.hairlineWidth,
                      borderTopColor: COLORS.border,
                    }}
                  >
                    <Text style={{ color: selected ? COLORS.primary : COLORS.text, fontWeight: selected ? '700' : '500', fontSize: 15 }}>
                      {isRTL ? opt.ar : opt.en}
                    </Text>
                    {selected && <MaterialCommunityIcons name="check" size={20} color={COLORS.primary} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          </TouchableOpacity>
        </Modal>

        {/* Customer Info — strictly from the customer's profile.
            Falls back to a clear "not available" label rather than the
            technician's identity or an ambiguous "Customer" placeholder. */}
        <View style={[styles.card, { backgroundColor: COLORS.card }, SHADOWS.medium]}>
          <Text style={[styles.cardTitle, { color: COLORS.text, textAlign: isRTL ? 'right' : 'left' }]}>
            {isRTL ? 'معلومات العميل' : 'Customer Information'}
          </Text>
          <View style={styles.infoRow}>
            <MaterialIcons name="person" size={20} color={COLORS.textSecondary} />
            <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
              {isRTL ? 'الاسم' : 'Name'}
            </Text>
            <Text style={[styles.infoValue, { color: COLORS.text }]}>
              {(customer?.name && customer.name.trim())
                || ((order as any).customer_name && String((order as any).customer_name).trim())
                || (order.status === 'pending'
                  ? isRTL ? 'يظهر بعد قبول عرضك' : 'Shown once your offer is accepted'
                  : isRTL ? 'غير متوفر' : 'Not available')}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <MaterialIcons name="phone" size={20} color={COLORS.textSecondary} />
            <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
              {isRTL ? 'الهاتف' : 'Phone'}
            </Text>
            <Text style={[styles.infoValue, { color: COLORS.text, writingDirection: 'ltr' }]}>
              {(customer?.phone && customer.phone.trim()) ||
                (order.customer_phone && String(order.customer_phone).trim()) ||
                (order.status === 'pending'
                  ? isRTL ? 'يظهر بعد قبول عرضك' : 'Shown once your offer is accepted'
                  : isRTL ? 'غير متوفر' : 'Not available')}
            </Text>
          </View>
        </View>

        {/* Device Info */}
        <View style={[styles.card, { backgroundColor: COLORS.card }, SHADOWS.medium]}>
          <Text style={[styles.cardTitle, { color: COLORS.text }]}>
            {isRTL ? 'معلومات الجهاز' : 'Device Information'}
          </Text>
          <View style={styles.infoRow}>
            <MaterialCommunityIcons name={deviceIcon(order?.service_id)} size={20} color={COLORS.textSecondary} />
            <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
              {isRTL ? 'الجهاز' : 'Device'}
            </Text>
            <Text style={[styles.infoValue, { color: COLORS.text }]}>
              {deviceName(order.device_brand, order.device_model)}
            </Text>
          </View>
          <View style={styles.infoRow}>
            <MaterialCommunityIcons name="wrench" size={20} color={COLORS.textSecondary} />
            <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
              {isRTL ? 'المشكلة' : 'Issue'}
            </Text>
            <Text style={[styles.infoValue, { color: COLORS.text }]}>
              {order.issue_description}
            </Text>
          </View>
          {/* Spare-part quality the customer chose — the technician must see
              this BEFORE accepting so they bring the right parts. */}
          {!!(order as any).spare_part_quality && SPARE_PART_LABELS[(order as any).spare_part_quality as SparePartQuality] && (
            <View style={styles.infoRow}>
              <MaterialCommunityIcons name="shield-check" size={20} color={COLORS.textSecondary} />
              <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                {isRTL ? 'جودة قطعة الغيار' : 'Spare-part quality'}
              </Text>
              <Text style={[styles.infoValue, { color: COLORS.text }]}>
                {SPARE_PART_LABELS[(order as any).spare_part_quality as SparePartQuality][isRTL ? 'ar' : 'en']}
              </Text>
            </View>
          )}
          {!!((order as any).fulfillment_type ?? order.service_type) && (
            <View style={styles.infoRow}>
              <MaterialCommunityIcons name="truck-fast-outline" size={20} color={COLORS.textSecondary} />
              <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                {isRTL ? 'طريقة الخدمة' : 'Service method'}
              </Text>
              <Text style={[styles.infoValue, { color: COLORS.text }]}>
                {fulfillmentLabel((order as any).fulfillment_type ?? order.service_type, isRTL)}
              </Text>
            </View>
          )}
          {Array.isArray((order as any).accessories) && (order as any).accessories.length > 0 && (
            <View style={styles.infoRow}>
              <MaterialCommunityIcons name="headphones" size={20} color={COLORS.textSecondary} />
              <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                {isRTL ? 'إكسسوارات' : 'Accessories'}
              </Text>
              <Text style={[styles.infoValue, { color: COLORS.text }]}>
                {((order as any).accessories as AddonItem[])
                  .map((a) => (isRTL ? a.name_ar : a.name_en))
                  .join(isRTL ? '، ' : ', ')}
              </Text>
            </View>
          )}
          {Array.isArray((order as any).protection_addons) && (order as any).protection_addons.length > 0 && (
            <View style={styles.infoRow}>
              <MaterialCommunityIcons name="shield-plus-outline" size={20} color={COLORS.textSecondary} />
              <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                {isRTL ? 'إضافات الحماية' : 'Protection add-ons'}
              </Text>
              <Text style={[styles.infoValue, { color: COLORS.text }]}>
                {((order as any).protection_addons as AddonItem[])
                  .map((a) => (isRTL ? a.name_ar : a.name_en))
                  .join(isRTL ? '، ' : ', ')}
              </Text>
            </View>
          )}
          {/* Customer notes — request.tsx folds them into issue_description
              ("Issue: notes"), so only show separately when they differ. */}
          {typeof (order as any).notes === 'string' && (order as any).notes.trim().length > 0 &&
            !(order.issue_description ?? '').includes((order as any).notes.trim()) && (
            <View style={styles.infoRow}>
              <MaterialCommunityIcons name="note-text-outline" size={20} color={COLORS.textSecondary} />
              <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                {isRTL ? 'ملاحظات العميل' : 'Customer notes'}
              </Text>
              <Text style={[styles.infoValue, { color: COLORS.text }]}>
                {(order as any).notes}
              </Text>
            </View>
          )}
          {/* Money block — the three price concepts stay visually distinct:
              the customer's initial estimate (context), the agreed accepted
              offer (the commercial basis), and the collection state. The
              internal spare-part cost is captured at closure and NEVER shown
              to the customer. */}
          {order.status !== 'pending' && !!order.estimated_price && (
            <View style={styles.infoRow}>
              <MaterialCommunityIcons name="calculator-variant-outline" size={20} color={COLORS.textSecondary} />
              <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                {isRTL ? 'التقدير المبدئي للعميل' : "Customer's initial estimate"}
              </Text>
              <Text style={[styles.infoValue, { color: COLORS.textSecondary }]}>
                {fmtSAR(Number(order.estimated_price), isRTL)}
              </Text>
            </View>
          )}
          {order.status !== 'pending' && hasAgreedPrice && totals ? (
            <>
              <View style={styles.infoRow}>
                <MaterialCommunityIcons name="cash-check" size={20} color={COLORS.textSecondary} />
                <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                  {isRTL ? 'السعر المتفق عليه (عرضك المقبول)' : 'Agreed price (your accepted offer)'}
                </Text>
                <Text style={[styles.infoValue, { color: COLORS.primary, fontWeight: '700' }]}>
                  {fmtSAR(totals.agreedAmount, isRTL)}
                </Text>
              </View>
              {totals.deliveryFee > 0 && (
                <View style={styles.infoRow}>
                  <MaterialCommunityIcons name="moped" size={20} color={COLORS.textSecondary} />
                  <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                    {isRTL ? 'رسوم التوصيل' : 'Delivery fee'}
                  </Text>
                  <Text style={[styles.infoValue, { color: COLORS.text }]}>
                    {fmtSAR(totals.deliveryFee, isRTL)}
                  </Text>
                </View>
              )}
              {totals.addonsTotal > 0 && (
                <View style={styles.infoRow}>
                  <MaterialCommunityIcons name="plus-circle-outline" size={20} color={COLORS.textSecondary} />
                  <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                    {isRTL ? 'الإضافات' : 'Add-ons'}
                  </Text>
                  <Text style={[styles.infoValue, { color: COLORS.text }]}>
                    {fmtSAR(totals.addonsTotal, isRTL)}
                  </Text>
                </View>
              )}
              {totals.discount > 0 && (
                <View style={styles.infoRow}>
                  <MaterialCommunityIcons name="tag-outline" size={20} color={COLORS.textSecondary} />
                  <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                    {isRTL ? 'الخصم' : 'Discount'}
                  </Text>
                  <Text style={[styles.infoValue, { color: COLORS.text }]}>
                    {`−${fmtSAR(totals.discount, isRTL)}`}
                  </Text>
                </View>
              )}
              {totals.paid > 0 && (
                <View style={styles.infoRow}>
                  <MaterialCommunityIcons name="check-circle-outline" size={20} color={COLORS.primary} />
                  <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                    {isRTL ? 'المدفوع' : 'Paid'}
                  </Text>
                  <Text style={[styles.infoValue, { color: COLORS.primary, fontWeight: '700' }]}>
                    {fmtSAR(totals.paid, isRTL)}
                  </Text>
                </View>
              )}
              {totals.remaining > 0 && order.status !== 'completed' && (
                <View style={styles.infoRow}>
                  <MaterialCommunityIcons name="cash-clock" size={20} color={COLORS.textSecondary} />
                  <Text style={[styles.infoLabel, { color: COLORS.textSecondary }]}>
                    {isRTL ? 'المتبقي للتحصيل' : 'Remaining to collect'}
                  </Text>
                  <Text style={[styles.infoValue, { color: COLORS.text, fontWeight: '700' }]}>
                    {fmtSAR(totals.remaining, isRTL)}
                  </Text>
                </View>
              )}
            </>
          ) : null}

          {/* §12 — request a spare part from a supplier (accepted/active
              orders). Kept at the end of the device-info block: it's a
              secondary utility action, so it shouldn't interrupt the
              read-through of the device/order facts above. */}
          {!isTerminal && order.status !== 'pending' && (
            <TouchableOpacity
              onPress={() => setSparePartSheet(true)}
              accessibilityRole="button"
              accessibilityLabel={isRTL ? 'طلب قطعة غيار' : 'Request a spare part'}
              style={{
                flexDirection: isRTL ? 'row-reverse' : 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                marginTop: 12,
                paddingVertical: 12,
                borderRadius: BORDER_RADIUS.md,
                borderWidth: 1.5,
                borderColor: COLORS.primary,
                backgroundColor: COLORS.primary + '12',
              }}
            >
              <MaterialCommunityIcons name="package-variant-closed" size={18} color={COLORS.primary} />
              <Text style={{ color: COLORS.primary, fontWeight: '700', fontSize: 14 }}>
                {isRTL ? 'طلب قطعة غيار' : 'Request a spare part'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Location & Map */}
        <View style={[styles.card, { backgroundColor: COLORS.card, padding: 0, overflow: 'hidden' }, SHADOWS.medium]}>
          <View style={{ padding: SPACING.m }}>
            <Text style={[styles.cardTitle, { color: COLORS.text, marginBottom: 4 }]}>
              {isRTL ? 'موقع العميل' : 'Customer Location'}
            </Text>
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 4, marginBottom: SPACING.m }}>
              <MaterialIcons name="place" size={16} color={COLORS.primary} />
              <Text style={[styles.locationText, { color: COLORS.textSecondary, marginBottom: 0, flex: 1 }]}>
                {(order as any).address || order.location || (isRTL ? 'لم يحدد العنوان' : 'No address given')}
              </Text>
            </View>
          </View>

          {order.latitude && order.longitude && (
            // A live map here would swallow the page scroll; the button below opens the real one.
            <View pointerEvents="none" style={{ height: 200, width: '100%' }}>
              <OsmMap
                latitude={Number(order.latitude)}
                longitude={Number(order.longitude)}
                zoom={15}
                markers={[{ lat: Number(order.latitude), lng: Number(order.longitude), color: COLORS.primary }]}
                onReady={() => setMapReady(true)}
                style={{ flex: 1 }}
              />
              
              {!mapReady && (
                <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#f3f4f6', justifyContent: 'center', alignItems: 'center' }}>
                  <ActivityIndicator size="small" color={COLORS.primary} />
                </View>
              )}
            </View>
          )}

          <View style={[styles.locationButtons, { padding: SPACING.m }]}>
            <TouchableOpacity
              style={[styles.locationButton, { backgroundColor: COLORS.primary, minHeight: 56, paddingVertical: SPACING.m }]}
              onPress={openNavigation}
            >
              <Ionicons name="navigate-circle" size={24} color="#FFFFFF" />
              <Text style={[styles.locationButtonText, { fontSize: 15, lineHeight: 22 }]}>
                {isRTL ? 'بدء التوجه للموقع' : 'Start Navigation'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Media — tap any photo to open the in-app full-screen viewer */}
        {resolvedMedia.length > 0 && (
          <View style={[styles.card, { backgroundColor: COLORS.card }, SHADOWS.medium]}>
            <Text style={[styles.cardTitle, { color: COLORS.text }]}>
              {isRTL ? 'الصور المرفقة' : 'Attached photos'}
            </Text>
            <HorizontalStrip isRTL={isRTL}>
              {resolvedMedia.map((url, index) => (
                <TouchableOpacity accessibilityLabel={isRTL ? 'عرض الصورة' : 'View photo'}
                  key={index}
                  onPress={() => openPhotoViewer(resolvedMedia, index)}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                >
                  <Image
                    source={{ uri: url }}
                    style={styles.mediaImage}
                    resizeMode="cover"
                  />
                </TouchableOpacity>
              ))}
            </HorizontalStrip>
          </View>
        )}
        {/* Internal notes — visible to the technician only */}
        <View style={[styles.card, { backgroundColor: COLORS.card }, SHADOWS.medium]}>
          <Text style={[styles.cardTitle, { color: COLORS.text }]}>
            {isRTL ? 'ملاحظات داخلية' : 'Internal notes'}
          </Text>
          <Text style={[styles.sectionSubtitle, { color: COLORS.textSecondary, marginBottom: SPACING.s }]}>
            {isRTL ? 'تظهر لك فقط — لا يراها العميل' : 'Visible to you only — the customer cannot see these'}
          </Text>
          <TextInput
            value={notesDraft}
            onChangeText={setNotesDraft}
            multiline
            placeholder={isRTL ? 'اكتب ملاحظاتك حول هذا الطلب...' : 'Write your notes about this job...'}
            placeholderTextColor={COLORS.textSecondary}
            style={{
              borderWidth: 1,
              borderColor: COLORS.border,
              borderRadius: BORDER_RADIUS.md,
              padding: 12,
              minHeight: 90,
              color: COLORS.text,
              backgroundColor: COLORS.background,
              textAlignVertical: 'top',
              textAlign: isRTL ? 'right' : 'left',
            }}
          />
          <TouchableOpacity
            onPress={saveNotes}
            disabled={savingNotes}
            style={{
              marginTop: 10,
              backgroundColor: COLORS.primary,
              borderRadius: BORDER_RADIUS.md,
              paddingVertical: 12,
              alignItems: 'center',
              opacity: savingNotes ? 0.6 : 1,
            }}
          >
            {savingNotes ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={{ color: '#fff', fontWeight: '700' }}>
                {isRTL ? 'حفظ الملاحظات' : 'Save notes'}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {/* Before / after repair photos */}
        <View style={[styles.card, { backgroundColor: COLORS.card }, SHADOWS.medium]}>
          <Text style={[styles.cardTitle, { color: COLORS.text }]}>
            {isRTL ? 'صور قبل / بعد الإصلاح' : 'Before / After photos'}
          </Text>
          {([
            { key: 'before' as const, label: isRTL ? 'قبل الإصلاح' : 'Before repair', photos: resolvedBefore, rawPhotos: beforePhotos },
            { key: 'after' as const, label: isRTL ? 'بعد الإصلاح' : 'After repair', photos: resolvedAfter, rawPhotos: afterPhotos },
          ]).map((group) => (
            <View key={group.key} style={{ marginTop: 12 }}>
              <Text style={{ color: COLORS.textSecondary, fontWeight: '700', fontSize: 13, marginBottom: 6, textAlign: isRTL ? 'right' : 'left' }}>
                {group.label}
              </Text>
              <HorizontalStrip isRTL={isRTL}>
                <TouchableOpacity accessibilityLabel={isRTL ? 'إضافة صورة' : 'Add photo'}
                  onPress={() => { setPhotoTarget(group.key); setPhotoSheetOpen(true); }}
                  disabled={uploadingPhotos}
                  style={{
                    width: 72,
                    height: 72,
                    borderRadius: BORDER_RADIUS.md,
                    borderWidth: 1,
                    borderStyle: 'dashed',
                    borderColor: COLORS.border,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {uploadingPhotos && photoTarget === group.key ? (
                    <ActivityIndicator color={COLORS.primary} />
                  ) : (
                    <Ionicons name="camera" size={22} color={COLORS.textSecondary} />
                  )}
                </TouchableOpacity>
                {group.photos.map((url, i) => (
                  <View key={i} style={{ position: 'relative' }}>
                    <TouchableOpacity accessibilityLabel={isRTL ? 'عرض الصورة' : 'View photo'}
                      activeOpacity={0.85}
                      onPress={() => openPhotoViewer(group.photos, i)}
                    >
                      <Image
                        source={{ uri: url }}
                        style={{ width: 72, height: 72, borderRadius: BORDER_RADIUS.md }}
                      />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => removePhoto(group.key, group.rawPhotos[i])}
                      style={{
                        position: 'absolute',
                        top: -7,
                        [isRTL ? 'left' : 'right']: -7,
                        backgroundColor: COLORS.card,
                        borderRadius: 11,
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={isRTL ? 'حذف الصورة' : 'Remove photo'}
                    >
                      <Ionicons name="close-circle" size={22} color="#EF4444" />
                    </TouchableOpacity>
                  </View>
                ))}
                {group.photos.length === 0 && (
                  <Text style={{ color: COLORS.textSecondary, fontSize: 12, alignSelf: 'center' }}>
                    {isRTL ? 'لا توجد صور بعد' : 'No photos yet'}
                  </Text>
                )}
              </HorizontalStrip>
            </View>
          ))}
        </View>
      </ScrollView>

      <ImageViewer
        visible={viewerOpen}
        images={viewerImages}
        initialIndex={viewerIndex}
        onClose={() => setViewerOpen(false)}
      />
      <ImagePickerSheet
        visible={photoSheetOpen}
        onClose={() => setPhotoSheetOpen(false)}
        onPick={pickPhotos}
        isRTL={isRTL}
      />

      {/* §12 — spare-part supplier sheet */}
      <SparePartRequestSheet
        visible={sparePartSheet}
        onClose={() => setSparePartSheet(false)}
        isRTL={isRTL}
        COLORS={COLORS}
        deviceBrand={order?.device_brand}
        deviceModel={order?.device_model}
        issueDescription={order?.issue_description}
      />

      {/* Order-closure sheet: internal spare-part cost (accounting only,
          never customer-facing) + remaining-balance collection confirmation. */}
      <Modal
        visible={closeSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => !closingOrder && setCloseSheetOpen(false)}
      >
        <View style={{ flex: 1, backgroundColor: '#00000066', justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: COLORS.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20, paddingBottom: 34 }}>
            <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
              <MaterialCommunityIcons name="check-decagram" size={24} color={COLORS.primary} />
              <Text style={{ flex: 1, color: COLORS.text, fontWeight: '700', fontSize: 18, textAlign: isRTL ? 'right' : 'left' }}>
                {isRTL ? 'إكمال الطلب' : 'Complete order'}
              </Text>
              <TouchableOpacity accessibilityLabel={isRTL ? 'إغلاق' : 'Close'} onPress={() => !closingOrder && setCloseSheetOpen(false)} accessibilityRole="button">
                <Ionicons name="close" size={22} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={{ color: COLORS.textSecondary, fontSize: 13, marginBottom: 6, marginTop: 8, textAlign: isRTL ? 'right' : 'left' }}>
              {isRTL
                ? 'تكلفة قطع الغيار (داخلية — لا تظهر للعميل ولا تضاف على فاتورته)'
                : 'Spare-part cost (internal — never shown or billed to the customer)'}
            </Text>
            <TextInput
              value={sparePartsCost}
              onChangeText={(v) => setSparePartsCost(v.replace(/[^0-9.]/g, ''))}
              keyboardType="numeric"
              placeholder={isRTL ? '0.00 ريال' : '0.00 SAR'}
              placeholderTextColor={COLORS.textSecondary}
              style={{
                borderWidth: 1,
                borderColor: COLORS.border,
                borderRadius: BORDER_RADIUS.md,
                padding: SPACING.m,
                fontSize: 15,
                color: COLORS.text,
                marginBottom: SPACING.m,
                textAlign: isRTL ? 'right' : 'left',
              }}
            />

            {totals && totals.remaining > 0 && (
              <TouchableOpacity
                onPress={() => setCollectedRemaining((v) => !v)}
                style={{
                  flexDirection: isRTL ? 'row-reverse' : 'row',
                  alignItems: 'center',
                  gap: 10,
                  backgroundColor: COLORS.primary + '10',
                  borderRadius: BORDER_RADIUS.md,
                  padding: 12,
                  marginBottom: SPACING.m,
                }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: collectedRemaining }}
              >
                <MaterialCommunityIcons
                  name={collectedRemaining ? 'checkbox-marked' : 'checkbox-blank-outline'}
                  size={22}
                  color={COLORS.primary}
                />
                <Text style={{ flex: 1, color: COLORS.text, fontSize: 14, fontWeight: '600', textAlign: isRTL ? 'right' : 'left' }}>
                  {isRTL
                    ? `حصّلت المبلغ المتبقي من العميل (${fmtSAR(totals.remaining, isRTL)})`
                    : `I collected the remaining ${fmtSAR(totals.remaining, isRTL)} from the customer`}
                </Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.actionButton, { backgroundColor: COLORS.primary, opacity: closingOrder ? 0.6 : 1 }]}
              onPress={handleCloseOrder}
              disabled={closingOrder}
              accessibilityRole="button"
            >
              {closingOrder ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <MaterialCommunityIcons name="check-all" size={20} color="#fff" />
                  <Text style={styles.actionButtonText}>
                    {isRTL ? 'تأكيد إكمال الطلب' : 'Confirm completion'}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

    </SafeAreaView>
  );
}

const makeStyles = (isRTL: boolean) => StyleSheet.create({
  container: {
    flex: 1,
  },
  chatButton: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.m,
    borderRadius: BORDER_RADIUS.m,
  },
  actionButtonRow: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.m,
    marginBottom: SPACING.l,
  },
  chatButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 16,
    marginHorizontal: SPACING.s,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: SPACING.xl,
  },
  errorText: {
    marginTop: SPACING.m,
    fontSize: 16,
    textAlign: 'center',
  },
  scrollView: {
    flex: 1,
    padding: SPACING.m,
  },
  card: {
    borderRadius: BORDER_RADIUS.xl,
    padding: SPACING.m,
    marginBottom: SPACING.m,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: SPACING.s,
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
  },
  sectionSubtitle: {
    fontSize: 14,
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
  },
  heroStatus: { color: '#fff', fontSize: 24, lineHeight: 36, fontWeight: '700', textAlign: isRTL ? 'right' : 'left' },
  heroDevice: { color: '#ffffffd9', fontSize: 14, lineHeight: 22, textAlign: isRTL ? 'right' : 'left' },
  heroBar: { flexDirection: isRTL ? 'row-reverse' : 'row', gap: 4, marginTop: 18 },
  heroBarStep: { flex: 1, height: 5, borderRadius: 3, backgroundColor: '#ffffff40' },
  heroBarStepDone: { backgroundColor: '#fff' },
  heroProgress: { color: '#ffffffe6', fontSize: 13, lineHeight: 20, marginTop: 8, textAlign: isRTL ? 'right' : 'left' },
  nextButton: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: SPACING.s,
    minHeight: 54,
    borderRadius: BORDER_RADIUS.md,
  },
  nextButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  otherToggle: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 44,
    marginTop: SPACING.s,
  },
  infoRow: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    gap: SPACING.s,
    marginBottom: SPACING.m,
  },
  infoLabel: {
    fontSize: 14,
    width: 130,
    textAlign: isRTL ? 'right' : 'left',
  },
  infoValue: {
    flex: 1,
    fontSize: 14,
    fontWeight: '500',
    // Push the value to the opposite side of the label (device & problem
    // rows read like "الجهاز … Apple Watch" / "المشكلة … إصلاح الأزرار").
    textAlign: isRTL ? 'left' : 'right',
  },
  locationText: {
    fontSize: 14,
    textAlign: isRTL ? 'right' : 'left',
    marginBottom: SPACING.m,
  },
  locationButtons: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    gap: SPACING.m,
  },
  locationButton: {
    flex: 1,
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.m,
    paddingVertical: SPACING.s,
    borderRadius: BORDER_RADIUS.m,
    gap: SPACING.s,
  },
  locationButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  mediaImage: {
    width: 120,
    height: 120,
    borderRadius: BORDER_RADIUS.m,
  },
  actionButton: {
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.m,
    borderRadius: BORDER_RADIUS.m,
    marginBottom: SPACING.s,
  },
  actionButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    marginHorizontal: SPACING.s,
    fontSize: 16,
  },
});
