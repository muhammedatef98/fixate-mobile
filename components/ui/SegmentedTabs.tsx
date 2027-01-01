import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { useApp } from '../../contexts/AppContext';
import { getColors, getShadows } from '../../constants/theme';
import { selection } from '../../utils/haptics';

export interface SegmentedTab<T extends string> {
  key: T;
  label: string;
  /** Shown as a small pill after the label; hidden when 0 or undefined. */
  count?: number;
}

interface SegmentedTabsProps<T extends string> {
  tabs: SegmentedTab<T>[];
  value: T;
  onChange: (key: T) => void;
  style?: StyleProp<ViewStyle>;
}

/** Two to four mutually exclusive views, in one inset track. */
export default function SegmentedTabs<T extends string>({ tabs, value, onChange, style }: SegmentedTabsProps<T>) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const flexDirection = language === 'ar' ? 'row-reverse' : 'row';

  return (
    <View
      accessibilityRole="tablist"
      style={[styles.track, { flexDirection, backgroundColor: isDark ? COLORS.card : COLORS.border }, style]}
    >
      {tabs.map((tab) => {
        const isActive = tab.key === value;
        return (
          <TouchableOpacity
            key={tab.key}
            activeOpacity={0.8}
            onPress={() => {
              if (isActive) return;
              selection();
              onChange(tab.key);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
            style={[
              styles.tab,
              { flexDirection },
              isActive && [{ backgroundColor: isDark ? COLORS.border : COLORS.card }, getShadows(isDark).small],
            ]}
          >
            <Text
              numberOfLines={1}
              style={[styles.label, { color: isActive ? COLORS.text : COLORS.textSecondary, fontWeight: isActive ? '700' : '500' }]}
            >
              {tab.label}
            </Text>
            {!!tab.count && (
              <View style={[styles.count, { backgroundColor: isActive ? COLORS.primarySoft : 'transparent' }]}>
                <Text style={[styles.countText, { color: isActive ? COLORS.primary : COLORS.textSecondary }]}>
                  {tab.count}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { borderRadius: 18, padding: 4, gap: 4 },
  tab: {
    flex: 1,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 8,
    borderRadius: 14,
  },
  label: { fontSize: 14, lineHeight: 22, flexShrink: 1 },
  count: { minWidth: 22, paddingHorizontal: 6, borderRadius: 11, alignItems: 'center' },
  countText: { fontSize: 12, lineHeight: 20, fontWeight: '700' },
});
