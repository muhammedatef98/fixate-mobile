import React from 'react';
import { useRouter, usePathname } from 'expo-router';
import { useApp } from '../contexts/AppContext';
import { selection } from '../utils/haptics';
import FloatingTabBar, { TAB_BAR_BOTTOM_OFFSET, TAB_BAR_HEIGHT } from './ui/FloatingTabBar';

/**
 * Geometry of the floating nav bar, exported so anything that has to sit
 * relative to it (e.g. the home smart-assistant FAB) anchors off the real
 * numbers instead of re-deriving them by hand and silently drifting.
 *
 *   BOTTOM_NAV_TOP = distance from the parent's bottom padding edge to the
 *   TOP of the bar. Park a floating element at BOTTOM_NAV_TOP + gap to sit
 *   just above the bar without overlapping it.
 */
export const BOTTOM_NAV_TOP = TAB_BAR_BOTTOM_OFFSET + TAB_BAR_HEIGHT;

const NAV_ITEMS = [
  { path: '/(customer)', icon: 'home-outline', activeIcon: 'home', labelAr: 'الرئيسية', labelEn: 'Home' },
  { path: '/orders', icon: 'receipt-outline', activeIcon: 'receipt', labelAr: 'طلباتي', labelEn: 'My Orders' },
  { path: '/market', icon: 'storefront-outline', activeIcon: 'storefront', labelAr: 'السوق', labelEn: 'Market' },
  { path: '/profile', icon: 'person-outline', activeIcon: 'person', labelAr: 'حسابي', labelEn: 'Profile' },
];

interface BottomNavProps {
  currentRoute?: string;
  /**
   * Floating element parked directly above the bar, on its trailing edge (the
   * home screen's smart-assistant puck). It renders INSIDE this component's
   * container — the same box the bar itself lives in — so the two are laid out
   * against one shared origin. A caller positioning it from the outside has to
   * re-derive the bar's offset against its own parent, and any padding that
   * parent applies (a SafeAreaView inset, a screen frame) silently pushes the
   * two apart. Passing it in makes that impossible.
   */
  above?: React.ReactNode;
}

/** Air between the `above` accessory and the bar's top edge. */
export const BOTTOM_NAV_ACCESSORY_GAP = 12;

export default function BottomNav({ above }: BottomNavProps = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const { language } = useApp();
  const isRTL = language === 'ar';

  return (
    <FloatingTabBar
      above={above}
      items={NAV_ITEMS.map((item) => {
        const isActive = pathname === item.path || (item.path === '/(customer)' && pathname === '/');
        return {
          key: item.path,
          icon: item.icon,
          activeIcon: item.activeIcon,
          label: isRTL ? item.labelAr : item.labelEn,
          isActive,
          onPress: () => {
            if (isActive) return;
            selection();
            router.push(item.path as never);
          },
        };
      })}
    />
  );
}
