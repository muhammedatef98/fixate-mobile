import React from 'react';
import { Platform } from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { useApp } from '../contexts/AppContext';
import { selection } from '../utils/haptics';
import FloatingTabBar from './ui/FloatingTabBar';

export const MARKET_TABS_HEIGHT = Platform.OS === 'ios' ? 100 : 90;

interface MarketTab {
  path: string;
  icon: string;
  activeIcon: string;
  labelAr: string;
  labelEn: string;
}

const MARKET_TABS: MarketTab[] = [
  { path: '/(customer)',      icon: 'home-outline',                activeIcon: 'home',               labelAr: 'الرئيسية',  labelEn: 'Home' },
  { path: '/market',          icon: 'storefront-outline',         activeIcon: 'storefront',         labelAr: 'السوق',     labelEn: 'Market' },
  { path: '/market-messages', icon: 'chatbubble-ellipses-outline', activeIcon: 'chatbubble-ellipses', labelAr: 'الرسائل',   labelEn: 'Messages' },
  { path: '/my-listings',     icon: 'list-outline',               activeIcon: 'list',               labelAr: 'إعلاناتي', labelEn: 'My Listings' },
];

export default function MarketBottomTabs() {
  const router = useRouter();
  const pathname = usePathname();
  const { language } = useApp();
  const isRTL = language === 'ar';

  return (
    <FloatingTabBar
      items={MARKET_TABS.map((item) => {
        const isActive = pathname === item.path;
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
