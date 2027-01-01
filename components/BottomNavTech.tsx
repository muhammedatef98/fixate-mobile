import React from 'react';
import { useRouter, useSegments } from 'expo-router';
import { useApp } from '../contexts/AppContext';
import { selection } from '../utils/haptics';
import FloatingTabBar, { TAB_BAR_BOTTOM_OFFSET, TAB_BAR_HEIGHT } from './ui/FloatingTabBar';

/**
 * Technician bottom navigation — 4 tabs, deliberately small.
 *
 * Why these four:
 *  - Home       → daily dashboard, status toggle, latest activity
 *  - Requests   → available-orders (jobs to pick up)
 *  - Jobs       → my-orders (jobs the technician has accepted/owns)
 *  - Profile    → identity, earnings/commission, ratings, settings
 *
 * Earnings is intentionally NOT a tab — it lives inside the profile under
 * the "Earnings & Commission" section so the bar stays focused on the
 * technician's daily action loop (find work → do work → me).
 */
type TabItem = {
  path: string;
  /** Segment used for active-state detection — matches what useSegments
   *  returns at index 1 (empty string = group root / index screen). */
  segment: string;
  icon: string;
  activeIcon: string;
  labelAr: string;
  labelEn: string;
};

// Four tabs, deliberately non-overlapping:
//   Home      → daily dashboard + status toggle and the Available/Mine jobs
//               toggle (so the technician's open vs. accepted work lives here).
//   Chats     → customer conversations across jobs.
//   Community → technicians-only forum (posts, threaded comments, likes).
//   Account   → identity, ratings, settings.
const NAV_ITEMS: TabItem[] = [
  { path: '/(technician)',           segment: '',          icon: 'grid-outline',        activeIcon: 'grid',        labelAr: 'الرئيسية', labelEn: 'Home' },
  { path: '/(technician)/chats',     segment: 'chats',     icon: 'chatbubbles-outline', activeIcon: 'chatbubbles', labelAr: 'محادثات',  labelEn: 'Chats' },
  { path: '/(technician)/community', segment: 'community', icon: 'people-outline',       activeIcon: 'people',      labelAr: 'المجتمع',  labelEn: 'Community' },
  { path: '/(technician)/profile',   segment: 'profile',   icon: 'person-outline',      activeIcon: 'person',      labelAr: 'حسابي',    labelEn: 'My Account' },
];

export default function BottomNavTech(_props: { currentRoute?: string } = {}) {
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
export const TECH_NAV_HEIGHT = TAB_BAR_BOTTOM_OFFSET + TAB_BAR_HEIGHT + 8;
