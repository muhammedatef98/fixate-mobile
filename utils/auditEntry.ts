/** Wording of the rows that the database writes when an admin changes data. */
const TABLES: Record<string, [ar: string, en: string]> = {
  platform_settings: ['إعدادات المنصة', 'Platform settings'],
  commission_settings: ['نسبة العمولة', 'Commission'],
  pricing_rules: ['تسعير الإصلاح', 'Repair pricing'],
  pricing_addons: ['الإكسسوارات والحماية', 'Accessories'],
  discount_codes: ['أكواد الخصم', 'Discount codes'],
  payment_methods: ['طرق الدفع', 'Payment methods'],
  offers: ['العروض', 'Offers'],
  invoices: ['الفواتير', 'Invoices'],
  technician_withdrawals: ['سحوبات الفنيين', 'Withdrawals'],
  technician_wallet_entries: ['محافظ الفنيين', 'Technician wallets'],
  users: ['المستخدمون', 'Users'],
  technicians: ['الفنيون', 'Technicians'],
  couriers: ['المناديب', 'Couriers'],
  user_verifications: ['توثيق الهوية', 'ID verification'],
};

interface Entry {
  target_type: string | null;
  details: any;
}

export const auditTarget = (entry: Entry, isRTL: boolean): string => {
  const names = TABLES[entry.target_type ?? ''];
  if (!names) return '';
  const label = entry.details?.label;
  return (isRTL ? names[0] : names[1]) + (label ? ` (${label})` : '');
};

const FIELDS: Record<string, [ar: string, en: string]> = {
  value: ['القيمة', 'Value'],
  technician_pct: ['نصيب الفني %', 'Technician %'],
  price: ['السعر', 'Price'],
  amount: ['المبلغ', 'Amount'],
  kind: ['النوع', 'Kind'],
  repair_type: ['نوع الإصلاح', 'Repair type'],
  active: ['مفعّل', 'Active'],
  is_active: ['مفعّل', 'Active'],
  enabled: ['مفعّل', 'Enabled'],
  is_coming_soon: ['قريبًا', 'Coming soon'],
  show_in_request_step: ['يظهر في الطلب', 'Shown in request'],
  show_in_payment_page: ['يظهر في الدفع', 'Shown at payment'],
  discount_type: ['نوع الخصم', 'Discount type'],
  discount_value: ['قيمة الخصم', 'Discount value'],
  discount_pct: ['نسبة الخصم %', 'Discount %'],
  max_discount: ['أقصى خصم', 'Max discount'],
  usage_limit: ['حد الاستخدام', 'Usage limit'],
  per_user_limit: ['حد العميل', 'Per user limit'],
  expires_at: ['ينتهي في', 'Expires'],
  valid_until: ['ينتهي في', 'Valid until'],
  status: ['الحالة', 'Status'],
  account_status: ['حالة الحساب', 'Account status'],
  technician_status: ['حالة الفني', 'Technician status'],
  courier_status: ['حالة المندوب', 'Courier status'],
  verification_status: ['حالة التوثيق', 'Verification'],
  is_verified: ['موثّق', 'Verified'],
  is_admin: ['مدير', 'Admin'],
};

const show = (v: unknown, isRTL: boolean): string => {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return isRTL ? (v ? 'نعم' : 'لا') : v ? 'yes' : 'no';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
};

/** "Price: 100 → 120", one line for each changed field. */
export const auditChanges = (details: any, isRTL: boolean): string[] =>
  Object.entries((details?.changed ?? {}) as Record<string, [unknown, unknown]>).map(([field, [before, after]]) => {
    const name = FIELDS[field]?.[isRTL ? 0 : 1] ?? field;
    // The values are isolated, so text around them cannot swap old and new.
    return isRTL
      ? `${name}: من \u2068${show(before, true)}\u2069 إلى \u2068${show(after, true)}\u2069`
      : `${name}: ${show(before, false)} → ${show(after, false)}`;
  });
