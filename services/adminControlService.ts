/**
 * Everything an admin can change on a live order, delivery, balance or account.
 * The rules live in the database functions; nothing here decides who may act.
 */
import { supabase } from './supabaseClient';
import { notifyUsers } from './notifyService';
import type { DeliveryTask } from './courierService';

const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
};

const rows = async <T>(query: PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> => {
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as T[];
};

export interface ControlledOrder {
  id: string;
  user_id: string;
  technician_id: string | null;
  status: string;
}

/** The database writes the in-app notice; this adds the phone alert. */
const alertParties = (order: ControlledOrder, title: string, body: string) => {
  const ids = [order.user_id, order.technician_id].filter((id): id is string => !!id);
  void notifyUsers(ids, { title, body, data: { screen: 'order-details', orderId: order.id } });
};

// ── Orders ───────────────────────────────────────────────────────────────────
export const setOrderStatus = async (orderId: string, status: string, statusLabel: string, reason?: string) => {
  const order = await call<ControlledOrder>('admin_set_order_status', {
    p_order_id: orderId, p_status: status, p_reason: reason?.trim() || null,
  });
  alertParties(order, 'تحديث على الطلب', `حالة الطلب الآن: ${statusLabel}`);
};

export const assignTechnician = async (orderId: string, technicianId: string, price: number | null) => {
  const order = await call<ControlledOrder>('admin_assign_technician', {
    p_order_id: orderId, p_technician_id: technicianId, p_price: price,
  });
  alertParties(order, 'تم إسناد الطلب', 'أسندت الإدارة الطلب إلى فني. افتحه لمعرفة التفاصيل.');
};

export const updateOrder = (orderId: string, changes: Record<string, unknown>) =>
  call('admin_update_order', { p_order_id: orderId, p_changes: changes });

export const recordPayment = (orderId: string, amount: number, method: string, note: string) =>
  call('record_order_payment', { p_order_id: orderId, p_amount: amount, p_method: method, p_note: note.trim() || null });

export const markRefunded = (orderId: string) => call('admin_mark_order_refunded', { p_order_id: orderId });

export interface OrderPayment {
  id: string;
  provider: string;
  amount: number;
  status: string;
  created_at: string;
  metadata: { note?: string | null } | null;
}

export const listOrderPayments = (orderId: string) =>
  rows<OrderPayment>(
    supabase.from('payments').select('id, provider, amount, status, created_at, metadata').eq('order_id', orderId).order('created_at')
  );

export interface OrderMessage {
  id: string;
  sender_id: string;
  content: string | null;
  attachment_type: string | null;
  created_at: string;
}

/** Newest messages of the order chat, oldest first. */
export const listOrderMessages = async (orderId: string, limit = 200): Promise<OrderMessage[]> =>
  (
    await rows<OrderMessage>(
      supabase
        .from('messages')
        .select('id, sender_id, content, attachment_type, created_at')
        .eq('order_id', orderId)
        .order('created_at', { ascending: false })
        .limit(limit)
    )
  ).reverse();

export interface OrderNote {
  id: string;
  author_id: string | null;
  body: string;
  created_at: string;
}

export const listOrderNotes = (orderId: string) =>
  rows<OrderNote>(supabase.from('order_admin_notes').select('*').eq('order_id', orderId).order('created_at'));

export const addOrderNote = async (orderId: string, body: string) => {
  const { error } = await supabase.from('order_admin_notes').insert({ order_id: orderId, body: body.trim() });
  if (error) throw error;
};

// ── Deliveries ───────────────────────────────────────────────────────────────
export type TaskAction = 'assign' | 'release' | 'cancel' | 'complete';

export const listOrderTasks = (orderId: string) =>
  rows<DeliveryTask>(supabase.from('delivery_tasks').select('*').eq('order_id', orderId).order('created_at'));

export const createDeliveryTask = (orderId: string, type: 'pickup' | 'return') =>
  call('admin_create_delivery_task', { p_order_id: orderId, p_type: type });

export const manageDeliveryTask = async (taskId: string, action: TaskAction, courierId?: string) => {
  await call('admin_manage_delivery_task', { p_task_id: taskId, p_action: action, p_courier_id: courierId ?? null });
  if (action === 'assign' && courierId) {
    void notifyUsers(courierId, {
      title: 'مهمة توصيل مُسندة إليك',
      body: 'أسندت إليك الإدارة مهمة توصيل. افتح التطبيق لمعرفة التفاصيل.',
    });
  }
};

export interface PersonOption {
  value: string;
  label: string;
  caption?: string;
}

const person = (id: string, name: string | null, parts: (string | null | undefined)[]): PersonOption => ({
  value: id,
  label: name || '—',
  caption: parts.filter(Boolean).join(' · ') || undefined,
});

export const listTechnicianOptions = async (isRTL: boolean): Promise<PersonOption[]> =>
  (
    await rows<any>(
      supabase
        .from('technicians')
        .select('user_id, full_name, city, phone, available')
        .eq('verification_status', 'approved')
        .eq('technician_status', 'active')
        .is('deleted_at', null)
        .order('full_name')
    )
  ).map((t) => person(t.user_id, t.full_name, [t.city, t.phone, t.available ? null : isRTL ? 'غير متاح الآن' : 'Offline now']));

export const listCourierOptions = async (isRTL: boolean): Promise<PersonOption[]> => {
  const couriers = await rows<any>(
    supabase.from('couriers').select('user_id, city, available').eq('verification_status', 'approved').eq('courier_status', 'active')
  );
  if (couriers.length === 0) return [];
  const users = await rows<any>(supabase.from('users').select('id, name, phone').in('id', couriers.map((c) => c.user_id)));
  const byId = new Map(users.map((u) => [u.id, u]));
  return couriers.map((c) => {
    const u = byId.get(c.user_id);
    return person(c.user_id, u?.name ?? null, [c.city, u?.phone, c.available ? null : isRTL ? 'غير متاح الآن' : 'Offline now']);
  });
};

// ── People ───────────────────────────────────────────────────────────────────
/** In-app notice plus a phone alert. Returns once the notice is stored. */
export const messageUser = async (userId: string, title: string, body: string) => {
  await call('admin_notify_user', { p_user_id: userId, p_title: title, p_body: body });
  void notifyUsers(userId, { title: title.trim(), body: body.trim() });
};

export const updateProfile = async (
  table: 'users' | 'technicians' | 'couriers',
  rowId: string,
  changes: Record<string, unknown>
) => {
  const { error, count } = await supabase.from(table).update(changes, { count: 'exact' }).eq('id', rowId);
  if (error) throw error;
  if (!count) throw new Error('user_not_found');
};

export const getPoints = async (userId: string): Promise<number> =>
  (await rows<{ type: string; points: number }>(
    supabase.from('loyalty_transactions').select('type, points').eq('user_id', userId)
  )).reduce((sum, t) => sum + (t.type === 'earn' ? t.points : -t.points), 0);

export const adjustPoints = (userId: string, points: number, reason: string) =>
  call<number>('admin_adjust_points', { p_user_id: userId, p_points: points, p_reason: reason });

// ── Technician balances ──────────────────────────────────────────────────────
export const adjustWallet = (technicianId: string, amount: number, reason: string) =>
  call<number>('admin_adjust_technician_wallet', { p_technician_id: technicianId, p_amount: amount, p_reason: reason });

export interface Withdrawal {
  id: string;
  technician_id: string;
  amount: number;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  method: string | null;
  destination: string | null;
  notes: string | null;
  created_at: string;
}

export interface TechnicianBalance {
  technicianId: string;
  name: string;
  phone: string | null;
  iban: string | null;
  balance: number;
}

export const loadPayouts = async (): Promise<{ withdrawals: Withdrawal[]; balances: TechnicianBalance[] }> => {
  const [withdrawals, balances, technicians] = await Promise.all([
    rows<Withdrawal>(
      supabase.from('technician_withdrawals').select('*').order('created_at', { ascending: false }).limit(200)
    ),
    rows<{ technician_id: string; balance: number }>(supabase.from('technician_wallet_balance').select('*')),
    rows<any>(supabase.from('technicians').select('user_id, full_name, phone, iban, verification_status')),
  ]);
  const byId = new Map(balances.map((b) => [b.technician_id, Number(b.balance)]));
  return {
    withdrawals,
    balances: technicians
      .filter((t) => byId.has(t.user_id) || t.verification_status === 'approved')
      .map((t) => ({
        technicianId: t.user_id,
        name: t.full_name || '—',
        phone: t.phone,
        iban: t.iban,
        balance: byId.get(t.user_id) ?? 0,
      }))
      .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)),
  };
};

export const decideWithdrawal = async (w: Withdrawal, status: 'approved' | 'paid' | 'rejected', note: string) => {
  await call('admin_decide_withdrawal', { p_id: w.id, p_status: status, p_note: note.trim() || null });
  void notifyUsers(w.technician_id, {
    title: 'تحديث على طلب السحب',
    body: 'افتح التطبيق لمعرفة آخر حالة لطلب السحب.',
  });
};
