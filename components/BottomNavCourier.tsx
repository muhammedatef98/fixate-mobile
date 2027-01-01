import React from 'react';
import { useRouter, useSegments } from 'expo-router';
import { useApp } from '../contexts/AppContext';
import { selection } from '../utils/haptics';
import FloatingTabBar, { TAB_BAR_BOTTOM_OFFSET, TAB_BAR_HEIGHT } from './ui/FloatingTabBar';

/**
 * Courier bottom navigation — 3 tabs mirroring BottomNavTech's floating bar
 * so the courier portal feels first-class, not secondary:
 *  - Available → the open delivery-task pool (realtime)
 *  - My Tasks  → accepted / in-progress / completed tasks
 *  - Account   → courier identity, vehicle, verification status, sign out
 */
type TabItem = {
  path: string;
  /** Segment matched against useSegments()[1] ('' = group root / index). */
  segment: string;
  icon: string;
  activeIcon: string;
  labelAr: string;
  labelEn: string;
};

const NAV_ITEMS: TabItem[] = [
  { path: '/(courier)',          segment: '',         icon: 'flash-outline',   activeIcon: 'flash',   labelAr: 'المتاحة',  labelEn: 'Available' },
  { path: '/(courier)/my-tasks', segment: 'my-tasks', icon: 'list-outline',    activeIcon: 'list',    labelAr: 'مهماتي',   labelEn: 'My Tasks' },
  { path: '/(courier)/profile',  segment: 'profile',  icon: 'person-outline',  activeIcon: 'person',  labelAr: 'حسابي',    labelEn: 'My Account' },
];

export default function BottomNavCourier() {
  const router = useRouter();
  const segments = useSegments();
  // segments[1] is the child route inside the group, undefined on its index.
  // Pathnames can't be compared: expo-router strips group prefixes from URLs.
  const currentSegment = (segments as string[])[1] ?? '';
  const { language } = useApp();
  const isRTL = language === 'ar';

  return (
    <FloatingTabBar
      items={NAV_ITEMS.map((item) => {
        const isActive =
          currentSegment === item.segment || (item.segment === '' && currentSegment === 'index');
        return {
          key: item.path,
          icon: item.icon,
          activeIcon: item.activeIcon,
          label: isRTL ? item.labelAr : item.labelEn,
          isActive,
          onPress: () => {
            if (isActive) return;
            selection();
            router.replace(item.path as never);
          },
        };
      })}
    />
  );
}

/** Vertical space the floating bar occupies — for paddingBottom calculations. */
export const COURIER_NAV_HEIGHT = TAB_BAR_BOTTOM_OFFSET + TAB_BAR_HEIGHT + 8;
