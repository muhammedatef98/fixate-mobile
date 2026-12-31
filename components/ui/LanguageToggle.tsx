import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useApp } from '../../contexts/AppContext';
import { getColors, getShadows } from '../../constants/theme';

const OPTIONS = [
  { key: 'en', label: 'EN', a11y: 'English' },
  { key: 'ar', label: 'عربي', a11y: 'العربية' },
] as const;

/** Compact Arabic / English switch for settings rows. */
export default function LanguageToggle() {
  const { language, isDark, setLanguage } = useApp();
  const COLORS = getColors(isDark);
  return (
    <View style={[styles.track, { backgroundColor: isDark ? COLORS.background : COLORS.cardAlt }]}>
      {OPTIONS.map((option) => {
        const isActive = language === option.key;
        return (
          <TouchableOpacity
            key={option.key}
            onPress={() => setLanguage(option.key)}
            hitSlop={{ top: 6, bottom: 6 }}
            accessibilityRole="button"
            accessibilityLabel={option.a11y}
            accessibilityState={{ selected: isActive }}
            style={[
              styles.option,
              isActive && [{ backgroundColor: isDark ? COLORS.border : COLORS.card }, getShadows(isDark).small],
            ]}
          >
            <Text style={[styles.label, { color: isActive ? COLORS.primary : COLORS.textSecondary }]}>
              {option.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 14, padding: 3 },
  option: { minWidth: 48, minHeight: 34, paddingHorizontal: 10, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 13, fontWeight: '700' },
});
