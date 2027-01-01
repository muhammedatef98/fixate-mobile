import type { PushAudience } from '../services/notifyService';

/** Who an announcement can go to. The database decides who is in each group. */
export const AUDIENCES: { key: PushAudience; ar: string; en: string }[] = [
  { key: 'all', ar: 'الجميع', en: 'All users' },
  { key: 'customers', ar: 'العملاء', en: 'Customers' },
  { key: 'technicians', ar: 'الفنيون', en: 'Technicians' },
  { key: 'couriers', ar: 'المناديب', en: 'Couriers' },
];

export const audienceLabel = (key: string, isRTL: boolean): string =>
  AUDIENCES.find((a) => a.key === key)?.[isRTL ? 'ar' : 'en'] ?? key;
