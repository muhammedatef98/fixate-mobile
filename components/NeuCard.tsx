import React from 'react';
import { View, StyleSheet, ViewStyle, TouchableOpacity } from 'react-native';
import { getColors, getShadows, SPACING, BORDER_RADIUS } from '../constants/theme';
import { useApp } from '../contexts/AppContext';

interface NeuCardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  onPress?: () => void;
  variant?: 'flat' | 'pressed' | 'elevated';
}

export default function NeuCard({ 
  children, 
  style, 
  onPress,
  variant = 'flat' 
}: NeuCardProps) {
  const { isDark } = useApp();
  const C = getColors(isDark);
  const shadows = getShadows(isDark);
  const cardStyles = [
    styles.base,
    { backgroundColor: C.card, borderColor: C.border },
    variant === 'flat' && shadows.small,
    variant === 'elevated' && shadows.medium,
    style,
  ];

  if (onPress) {
    return (
      <TouchableOpacity
        style={cardStyles}
        onPress={onPress}
        activeOpacity={0.92}
        accessibilityRole="button"
      >
        {children}
      </TouchableOpacity>
    );
  }

  return <View style={cardStyles}>{children}</View>;
}

const styles = StyleSheet.create({
  base: {
    borderRadius: BORDER_RADIUS.xxl,
    borderWidth: 1,
    padding: SPACING.md,
  },
});
