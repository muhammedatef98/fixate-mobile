import React, { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { usePathname, useRouter } from 'expo-router';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { usePermissions } from '../hooks/usePermissions';
import { BORDER_RADIUS, getColors } from '../constants/theme';
import { isActivePath, visibleNav } from './adminNav';
import type { PendingCounts } from './usePendingCounts';

const WIDTH = 264;
const RAIL_WIDTH = 72;

interface RowProps {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  active?: boolean;
  isRail: boolean;
  onPress: () => void;
  link?: boolean;
  count?: number;
}

function Row({ icon, label, active, isRail, onPress, link, count = 0 }: RowProps) {
  const ref = useRef<View>(null);
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const tint = active ? C.primaryDark : C.textSecondary;
  // A page opened from elsewhere must not leave its menu entry out of sight.
  useEffect(() => {
    if (active) (ref.current as unknown as HTMLElement | null)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <Pressable
      ref={ref}
      onPress={onPress}
      accessibilityRole={link ? 'link' : 'button'}
      accessibilityLabel={count > 0 ? `${label} (${count})` : label}
      aria-current={active ? 'page' : undefined}
      {...({ title: isRail ? label : undefined } as object)}
      style={({ hovered }: any) => [
        styles.row,
        { flexDirection: isRTL ? 'row-reverse' : 'row', justifyContent: isRail ? 'center' : 'flex-start' },
        hovered && !active && { backgroundColor: C.cardAlt },
        active && { backgroundColor: C.primarySoft },
      ]}
    >
      <MaterialCommunityIcons name={icon} size={20} color={tint} />
      {!isRail && (
        <Text
          numberOfLines={1}
          style={[
            styles.label,
            { color: active ? C.primaryDark : C.text, fontWeight: active ? '700' : '500', textAlign: isRTL ? 'right' : 'left' },
          ]}
        >
          {label}
        </Text>
      )}
      {count > 0 && (
        <View style={[styles.count, { backgroundColor: C.errorSolid }, isRail && styles.countOnIcon]}>
          <Text style={styles.countText}>{count > 99 ? '99+' : count}</Text>
        </View>
      )}
    </Pressable>
  );
}

interface SidebarProps {
  isRail: boolean;
  counts: PendingCounts;
  onRefresh: () => void;
}

export default function AdminSidebar({ isRail, counts, onRefresh }: SidebarProps) {
  const { language, setLanguage, isDark, toggleTheme } = useApp();
  const { signOut, userProfile } = useAuth();
  const { can } = usePermissions();
  const router = useRouter();
  const pathname = usePathname();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const textAlign = isRTL ? 'right' : 'left';

  return (
    <View
      role="navigation"
      style={[
        styles.bar,
        { width: isRail ? RAIL_WIDTH : WIDTH, backgroundColor: C.card, borderColor: C.border },
        isRTL ? { borderLeftWidth: 1 } : { borderRightWidth: 1 },
      ]}
    >
      <View style={styles.brand}>
        <Text numberOfLines={1} style={[styles.brandName, { color: C.primaryDark, textAlign: isRail ? 'center' : textAlign }]}>
          {isRail ? 'F' : 'Fixate'}
        </Text>
        {!isRail && (
          <Text numberOfLines={1} style={[styles.person, { color: C.textSecondary, textAlign }]}>
            {userProfile?.name || (isRTL ? 'لوحة الإدارة' : 'Admin')}
          </Text>
        )}
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {visibleNav(can).map((group, i) => (
          <View key={group.en ?? 'main'} style={i > 0 && styles.group}>
            {!!group.en && !isRail && (
              <Text style={[styles.groupTitle, { color: C.textSecondary, textAlign }]}>{isRTL ? group.ar : group.en}</Text>
            )}
            {group.items.map((item) => (
              <Row
                key={item.path}
                link
                icon={item.icon}
                label={isRTL ? item.ar : item.en}
                active={isActivePath(item, pathname)}
                isRail={isRail}
                count={counts[item.path]}
                onPress={() => pathname !== item.path && router.push(item.path as any)}
              />
            ))}
          </View>
        ))}
      </ScrollView>

      <View
        style={[
          styles.footer,
          { borderTopColor: C.border, flexDirection: isRail ? 'column' : isRTL ? 'row-reverse' : 'row' },
        ]}
      >
        <Row icon="refresh" label={isRTL ? 'تحديث الصفحة' : 'Refresh'} isRail onPress={onRefresh} />
        <Row
          icon={isDark ? 'weather-sunny' : 'weather-night'}
          label={isDark ? (isRTL ? 'الوضع الفاتح' : 'Light mode') : isRTL ? 'الوضع الداكن' : 'Dark mode'}
          isRail
          onPress={toggleTheme}
        />
        <Row icon="translate" label={isRTL ? 'English' : 'العربية'} isRail onPress={() => setLanguage(isRTL ? 'en' : 'ar')} />
        <Row icon="logout" label={isRTL ? 'تسجيل الخروج' : 'Sign out'} isRail onPress={() => void signOut()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: '100%' },
  brand: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12 },
  brandName: { fontSize: 24, lineHeight: 34, fontWeight: '700' },
  person: { fontSize: 13, lineHeight: 20 },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: 12, paddingBottom: 16 },
  group: { marginTop: 18 },
  groupTitle: { fontSize: 12, lineHeight: 18, fontWeight: '600', paddingHorizontal: 12, marginBottom: 4 },
  row: { alignItems: 'center', gap: 12, minHeight: 40, paddingHorizontal: 12, borderRadius: BORDER_RADIUS.md },
  label: { flex: 1, fontSize: 14, lineHeight: 22 },
  count: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  countOnIcon: { position: 'absolute', top: 2, right: 4, minWidth: 18, height: 18, paddingHorizontal: 4 },
  countText: { color: '#FFFFFF', fontSize: 12, lineHeight: 16, fontWeight: '700' },
  footer: { borderTopWidth: 1, paddingHorizontal: 12, paddingVertical: 10, justifyContent: 'space-between' },
});
