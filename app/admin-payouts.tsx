import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshControl, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { useApp } from '../contexts/AppContext';
import { useIsAdmin } from '../hooks/useAdminGuard';
import { BORDER_RADIUS, getColors } from '../constants/theme';
import {
  ADMIN_GUTTER, AdminEmptyState, AdminScreenHeader, AdminSearchBar, AdminStatusPill, type StatusTone,
} from '../components/admin/AdminUI';
import AdminActionRow, { type AdminAction } from '../components/admin/AdminActionRow';
import AdminFormDialog, { type AdminForm } from '../components/admin/AdminFormDialog';
import SegmentedTabs from '../components/ui/SegmentedTabs';
import {
  adjustWallet, decideWithdrawal, loadPayouts, type TechnicianBalance, type Withdrawal,
} from '../services/adminControlService';
import { toNumber } from '../utils/adminForm';
import { fmtAdminDateTime } from '../utils/dateFormat';
import { getFriendlyError } from '../utils/errorMessages';
import { fmtSAR } from '../utils/orderMoney';
import { logger } from '../utils/logger';
import GearLoader from '../components/GearLoader';
import ErrorState from '../components/ErrorState';

type Tab = 'withdrawals' | 'balances';

const STATUS: Record<Withdrawal['status'], { ar: string; en: string; tone: StatusTone }> = {
  pending: { ar: 'بانتظار المراجعة', en: 'Waiting', tone: 'warning' },
  approved: { ar: 'موافق عليه، لم يُحوَّل', en: 'Approved, not sent', tone: 'info' },
  paid: { ar: 'تم التحويل', en: 'Paid', tone: 'success' },
  rejected: { ar: 'مرفوض', en: 'Rejected', tone: 'danger' },
};
const isOpen = (w: Withdrawal) => w.status === 'pending' || w.status === 'approved';

export default function AdminPayoutsScreen() {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const t = (ar: string, en: string) => (isRTL ? ar : en);
  const align = { textAlign: isRTL ? ('right' as const) : ('left' as const) };
  const row = { flexDirection: isRTL ? ('row-reverse' as const) : ('row' as const) };
  const { isAdmin, checking } = useIsAdmin();
  const [tab, setTab] = useState<Tab>('withdrawals');
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [balances, setBalances] = useState<TechnicianBalance[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<AdminForm | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await loadPayouts();
      setWithdrawals(data.withdrawals);
      setBalances(data.balances);
      setError(null);
    } catch (e) {
      logger.warn('payouts failed to load', e);
      setError(getFriendlyError(e, language));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [language]);

  useEffect(() => {
    if (isAdmin) void load();
    else if (!checking) setIsLoading(false);
  }, [isAdmin, checking, load]);

  const people = useMemo(() => new Map(balances.map((b) => [b.technicianId, b])), [balances]);
  const query = search.trim().toLowerCase();
  const matches = (b?: TechnicianBalance) => !query || `${b?.name ?? ''} ${b?.phone ?? ''}`.toLowerCase().includes(query);
  const shownWithdrawals = withdrawals
    .filter((w) => matches(people.get(w.technician_id)))
    .sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)));
  const shownBalances = balances.filter(matches);
  const openCount = withdrawals.filter(isOpen).length;

  const decide = (w: Withdrawal, status: 'approved' | 'paid' | 'rejected', name: string) => {
    const amount = fmtSAR(Number(w.amount), isRTL);
    const texts = {
      approved: {
        title: t('الموافقة على السحب', 'Approve the withdrawal'),
        hint: t(`${amount} إلى ${name}. الموافقة لا تحوّل أي مبلغ، والتحويل تعمله أنت من البنك.`, `${amount} to ${name}. Approving sends no money; you make the transfer at your bank.`),
        submit: t('موافقة', 'Approve'),
      },
      paid: {
        title: t('تأكيد التحويل', 'Confirm the transfer'),
        hint: t(`أكّد بعد أن تحوّل ${amount} إلى ${name} من البنك. سيُخصم المبلغ من رصيده، ولا يمكن التراجع.`, `Confirm after you transferred ${amount} to ${name} at your bank. It is taken off his balance and cannot be undone.`),
        submit: t('تم التحويل', 'Transfer made'),
      },
      rejected: {
        title: t('رفض السحب', 'Reject the withdrawal'),
        hint: t('يبقى المبلغ في رصيد الفني، ويرى السبب.', 'The amount stays in his balance, and he sees the reason.'),
        submit: t('رفض', 'Reject'),
      },
    }[status];
    setForm({
      title: texts.title,
      hint: texts.hint,
      fields: [{
        key: 'note', kind: 'text', isRequired: status === 'rejected',
        label: status === 'rejected' ? t('سبب الرفض', 'Reason') : t('ملاحظة (اختياري)', 'Note (optional)'),
      }],
      submitLabel: texts.submit,
      isDanger: status === 'rejected',
      onSubmit: async (v) => { await decideWithdrawal(w, status, v.note); await load(); },
    });
  };

  const adjust = (b: TechnicianBalance) => setForm({
    title: `${t('تعديل الرصيد', 'Change balance')} · ${b.name}`,
    hint: t(
      `الرصيد الحالي ${fmtSAR(b.balance, true)}. اكتب رقماً للإضافة، أو رقماً بالسالب للخصم.`,
      `Current balance ${fmtSAR(b.balance, false)}. Enter a number to add, or a negative number to deduct.`
    ),
    fields: [
      { key: 'amount', label: t('التعديل (ريال)', 'Change (SAR)'), kind: 'number', isRequired: true, placeholder: '-50' },
      { key: 'reason', label: t('السبب (يظهر للفني)', 'Reason (the technician sees it)'), kind: 'text', isRequired: true },
    ],
    submitLabel: t('تعديل الرصيد', 'Change balance'),
    onSubmit: async (v) => { await adjustWallet(b.technicianId, toNumber(v.amount), v.reason); await load(); },
  });

  const title = t('أرصدة وسحوبات الفنيين', 'Technician payouts');
  if (!isAdmin) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.background }}>
        <AdminScreenHeader title={title} />
        {checking ? (
          <GearLoader size={48} style={{ marginTop: 40 }} />
        ) : (
          <AdminEmptyState variant="error" icon="shield-alert-outline" title={t('غير مصرّح', 'Unauthorized')} body={t('للأدمن فقط', 'Admins only')} />
        )}
      </SafeAreaView>
    );
  }

  const card = [styles.card, { backgroundColor: C.card, borderColor: C.border }];
  const name = { color: C.text, fontWeight: '700' as const, fontSize: 15 };
  const small = { color: C.textSecondary, fontSize: 13, lineHeight: 20 };

  const renderWithdrawal = (w: Withdrawal) => {
    const who = people.get(w.technician_id);
    const label = who?.name ?? t('فني', 'Technician');
    const isShort = isOpen(w) && !!who && who.balance < Number(w.amount);
    const actions: AdminAction[] = !isOpen(w) ? [] : [
      ...(w.status === 'pending'
        ? [{ key: 'approve', icon: 'check' as const, label: t('موافقة', 'Approve'), onPress: () => decide(w, 'approved', label) }]
        : [{ key: 'paid', icon: 'bank-transfer-out' as const, label: t('تم التحويل', 'Transfer made'), onPress: () => decide(w, 'paid', label) }]),
      { key: 'reject', icon: 'close' as const, label: t('رفض', 'Reject'), isDanger: true, onPress: () => decide(w, 'rejected', label) },
    ];
    return (
      <View key={w.id} style={card}>
        <View style={[styles.head, row]}>
          <View style={{ flex: 1 }}>
            <Text style={[name, align]}>{label}</Text>
            <Text style={[small, align]}>{fmtAdminDateTime(w.created_at, isRTL)}</Text>
          </View>
          <Text style={{ color: C.text, fontWeight: '800', fontSize: 17 }}>{fmtSAR(Number(w.amount), isRTL)}</Text>
        </View>
        <View style={row}>
          <AdminStatusPill label={STATUS[w.status][isRTL ? 'ar' : 'en']} tone={STATUS[w.status].tone} />
        </View>
        <Text style={[small, align]} selectable>
          {t('الحساب', 'Account')}: {w.destination || who?.iban || t('غير مسجل', 'Not provided')}
        </Text>
        {!!who && <Text style={[small, align]}>{t('رصيده الآن', 'Balance now')}: {fmtSAR(who.balance, isRTL)}</Text>}
        {!!w.notes && <Text style={[small, align]}>{w.notes}</Text>}
        {isShort && (
          <Text style={[small, align, { color: C.error, fontWeight: '700' }]}>
            {t('المبلغ أكبر من رصيده، فلن تُقبل الموافقة عليه.', 'This is more than his balance, so it can\'t be approved.')}
          </Text>
        )}
        <AdminActionRow actions={actions} />
      </View>
    );
  };

  const renderBalance = (b: TechnicianBalance) => (
    <View key={b.technicianId} style={card}>
      <View style={[styles.head, row]}>
        <View style={{ flex: 1 }}>
          <Text style={[name, align]}>{b.name}</Text>
          {!!b.phone && <Text style={[small, align]}>{`\u2066${b.phone}\u2069`}</Text>}
        </View>
        <View>
          <Text style={{ color: b.balance < 0 ? C.error : C.text, fontWeight: '800', fontSize: 17 }}>{fmtSAR(b.balance, isRTL)}</Text>
          {b.balance < 0 && <Text style={{ color: C.error, fontSize: 12 }}>{t('عليه للمنصة', 'Owes the platform')}</Text>}
        </View>
      </View>
      <AdminActionRow actions={[{ key: 'adjust', icon: 'cash-edit', label: t('تعديل الرصيد', 'Change balance'), onPress: () => adjust(b) }]} />
    </View>
  );

  const shownCount = tab === 'withdrawals' ? shownWithdrawals.length : shownBalances.length;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.background }}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <AdminScreenHeader
        title={title}
        rightIcon="refresh"
        rightLabel={t('تحديث', 'Refresh')}
        onRightPress={() => { setIsRefreshing(true); void load(); }}
      />
      <View style={{ paddingHorizontal: ADMIN_GUTTER, paddingTop: 8 }}>
        <SegmentedTabs
          tabs={[
            { key: 'withdrawals', label: t('طلبات السحب', 'Withdrawals'), count: openCount },
            { key: 'balances', label: t('أرصدة الفنيين', 'Balances') },
          ]}
          value={tab}
          onChange={(k) => setTab(k as Tab)}
        />
      </View>
      <AdminSearchBar value={search} onChangeText={setSearch} placeholder={t('ابحث باسم الفني أو هاتفه', 'Search by name or phone')} resultCount={query ? shownCount : undefined} />
      <ScrollView
        contentContainerStyle={{ padding: ADMIN_GUTTER, paddingBottom: 40, gap: 12 }}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); void load(); }} tintColor={C.primary} />}
      >
        {!!error && !isLoading && balances.length > 0 && <Text style={[align, { color: C.error }]}>{error}</Text>}
        {isLoading ? (
          <GearLoader size={48} style={{ marginTop: 40 }} />
        ) : error && balances.length === 0 ? (
          <ErrorState onRetry={() => { setIsLoading(true); void load(); }} />
        ) : shownCount === 0 ? (
          <AdminEmptyState
            icon={tab === 'withdrawals' ? 'bank-transfer-out' : 'wallet-outline'}
            title={query ? t('لا توجد نتائج مطابقة', 'No matching results') : tab === 'withdrawals' ? t('لا توجد طلبات سحب', 'No withdrawal requests') : t('لا توجد أرصدة بعد', 'No balances yet')}
          />
        ) : tab === 'withdrawals' ? (
          shownWithdrawals.map(renderWithdrawal)
        ) : (
          shownBalances.map(renderBalance)
        )}
      </ScrollView>
      <AdminFormDialog form={form} onClose={() => setForm(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: BORDER_RADIUS.lg, padding: 16, gap: 10 },
  head: { alignItems: 'center', gap: 12 },
});
