import type { ComponentProps } from 'react';
import type { MaterialCommunityIcons } from '@expo/vector-icons';
import type { PermissionKey } from '../constants/permissions';

export interface AdminNavItem {
  path: string;
  icon: ComponentProps<typeof MaterialCommunityIcons>['name'];
  ar: string;
  en: string;
  /**
   * What the database asks for on this page. Left out means full admin: the
   * server returns nothing there to anyone else, whatever their role is called.
   */
  permission?: PermissionKey;
  /** Screens opened from this one; they keep it highlighted. */
  children?: string[];
}

export interface AdminNavGroup {
  ar?: string;
  en?: string;
  items: AdminNavItem[];
}

export const ADMIN_NAV: AdminNavGroup[] = [
  {
    items: [
      { path: '/admin', icon: 'view-dashboard-outline', ar: 'الرئيسية', en: 'Dashboard', children: ['/admin-activity'] },
      { path: '/admin-orders', icon: 'clipboard-list-outline', ar: 'الطلبات', en: 'Orders', children: ['/admin-order-detail'] },
      { path: '/admin-support', icon: 'forum-outline', ar: 'صندوق الدعم', en: 'Support inbox', permission: 'support_management' },
    ],
  },
  {
    ar: 'الحسابات',
    en: 'Accounts',
    items: [
      { path: '/admin-users', icon: 'account-group-outline', ar: 'المستخدمون', en: 'Users' },
      { path: '/admin-verifications', icon: 'account-check-outline', ar: 'الفنيون', en: 'Technicians' },
      { path: '/admin-couriers', icon: 'moped-outline', ar: 'المناديب والتوصيل', en: 'Couriers' },
      { path: '/admin-user-verifications', icon: 'card-account-details-outline', ar: 'توثيق الهوية', en: 'ID verification' },
      { path: '/admin-ratings', icon: 'star-outline', ar: 'التقييمات', en: 'Ratings' },
    ],
  },
  {
    ar: 'المالية',
    en: 'Finance',
    items: [
      { path: '/admin-reports', icon: 'chart-box-outline', ar: 'التقارير', en: 'Reports' },
      { path: '/admin-accounting', icon: 'calculator-variant-outline', ar: 'المحاسبة', en: 'Accounting' },
      { path: '/admin-payouts', icon: 'bank-transfer-out', ar: 'أرصدة وسحوبات الفنيين', en: 'Technician payouts' },
      { path: '/admin-billing', icon: 'file-document-outline', ar: 'الفواتير', en: 'Invoices', permission: 'billing_management' },
      { path: '/admin-warranties', icon: 'shield-check-outline', ar: 'الضمانات', en: 'Warranties' },
    ],
  },
  {
    ar: 'السوق والأسعار',
    en: 'Market and pricing',
    items: [
      { path: '/admin-market', icon: 'storefront-outline', ar: 'إعلانات السوق', en: 'Market listings', children: ['/market-detail'] },
      { path: '/admin-pricing-rules', icon: 'tune-variant', ar: 'تسعير الإصلاح', en: 'Repair pricing' },
      { path: '/admin-pricing-addons', icon: 'tag-multiple-outline', ar: 'الإكسسوارات والحماية', en: 'Accessories' },
      { path: '/admin-offers', icon: 'sale', ar: 'العروض', en: 'Offers' },
      { path: '/admin-discount-codes', icon: 'ticket-percent-outline', ar: 'أكواد الخصم', en: 'Discount codes' },
      { path: '/admin-suppliers', icon: 'truck-outline', ar: 'موردو القطع', en: 'Suppliers' },
      { path: '/admin-service-areas', icon: 'map-marker-radius-outline', ar: 'مناطق الخدمة', en: 'Service areas' },
    ],
  },
  {
    ar: 'التواصل',
    en: 'Communication',
    items: [
      {
        path: '/admin-broadcasts', icon: 'bullhorn-outline', ar: 'الإشعارات العامة', en: 'Broadcasts',
        children: ['/admin-broadcast-history', '/admin-scheduled-notifications', '/admin-automations'],
      },
      { path: '/admin-community', icon: 'account-multiple-outline', ar: 'مجتمع الفنيين', en: 'Community' },
    ],
  },
  {
    ar: 'الإعدادات',
    en: 'Settings',
    items: [
      { path: '/admin-team', icon: 'account-key-outline', ar: 'الفريق والصلاحيات', en: 'Team and roles', permission: 'staff_management' },
      { path: '/admin-content', icon: 'text-box-edit-outline', ar: 'محتوى التطبيق', en: 'App content' },
      { path: '/admin-platform-settings', icon: 'tune-vertical', ar: 'إعدادات المنصة', en: 'Platform settings' },
    ],
  },
];

export const isActivePath = (item: AdminNavItem, pathname: string): boolean =>
  item.path === pathname || !!item.children?.includes(pathname);

/** The menu for one person: entries they have no permission for are left out. */
export const visibleNav = (can: (p: PermissionKey) => boolean): AdminNavGroup[] =>
  ADMIN_NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(i.permission ?? 'full_admin_access')) })).filter(
    (g) => g.items.length > 0,
  );

/** Whether this person may open an address, also when it is typed by hand. */
export const mayOpen = (pathname: string, can: (p: PermissionKey) => boolean): boolean => {
  const item = ADMIN_NAV.flatMap((g) => g.items).find((i) => isActivePath(i, pathname));
  return can(item?.permission ?? 'full_admin_access');
};
