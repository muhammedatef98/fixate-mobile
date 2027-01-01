import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors } from '../../constants/theme';
import { AnimatedTouchable } from './PressableScale';

export const TAB_BAR_HEIGHT = 70;
export const TAB_BAR_BOTTOM_OFFSET = Platform.OS === 'ios' ? 30 : 20;
export const TAB_BAR_SIDE_INSET = 16;

export interface TabBarItem {
  key: string;
  icon: string;
  activeIcon: string;
  label: string;
  isActive: boolean;
  onPress: () => void;
  badge?: number;
}

interface FloatingTabBarProps {
  /** In logical order: the first one sits on the reading side. */
  items: TabBarItem[];
  /** Element parked directly above the bar, on its trailing edge. */
  above?: React.ReactNode;
}

/**
 * The bottom bar of every portal. The root ScreenFrame applies the Android
 * bottom inset, so a fixed offset is enough here.
 */
export default function FloatingTabBar({ items, above }: FloatingTabBarProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';

  return (
    <View style={styles.container} pointerEvents="box-none">
      {!!above && (
        <View style={[styles.above, { alignSelf: isRTL ? 'flex-start' : 'flex-end' }]}>{above}</View>
      )}
      <View
        style={[
          styles.bar,
          {
            flexDirection: isRTL ? 'row-reverse' : 'row',
            backgroundColor: COLORS.card,
            borderColor: COLORS.border,
            shadowOpacity: isDark ? 0.45 : 0.12,
          },
        ]}
      >
        {items.map((item) => {
          const tint = item.isActive ? COLORS.primary : COLORS.textSecondary;
          return (
            <AnimatedTouchable
              key={item.key}
              style={styles.item}
              onPress={item.onPress}
              activeOpacity={0.75}
              accessibilityRole="tab"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: item.isActive }}
            >
              <View style={[styles.pill, item.isActive && { backgroundColor: COLORS.primarySoft }]}>
                <Ionicons name={(item.isActive ? item.activeIcon : item.icon) as never} size={22} color={tint} />
                {!!item.badge && (
                  <View style={[styles.badge, { backgroundColor: COLORS.errorSolid, borderColor: COLORS.card }]}>
                    <Text style={styles.badgeText}>{item.badge > 99 ? '99+' : item.badge}</Text>
                  </View>
                )}
              </View>
              <Text
                numberOfLines={1}
                style={[styles.label, { color: tint, fontWeight: item.isActive ? '700' : '500' }]}
              >
                {item.label}
              </Text>
            </AnimatedTouchable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: TAB_BAR_BOTTOM_OFFSET,
    left: 0,
    right: 0,
    paddingHorizontal: TAB_BAR_SIDE_INSET,
  },
  above: { marginBottom: 12 },
  bar: {
    height: TAB_BAR_HEIGHT,
    borderRadius: 26,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    paddingHorizontal: 6,
    shadowColor: '#0C1220',
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 24,
    elevation: 10,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pill: { width: 56, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 12, lineHeight: 18, marginTop: 2 },
  badge: {
    position: 'absolute',
    top: -3,
    right: 8,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    paddingHorizontal: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 10, lineHeight: 13, fontWeight: '700' },
});
