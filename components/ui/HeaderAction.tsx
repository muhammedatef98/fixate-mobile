import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors, getShadows } from '../../constants/theme';

interface HeaderActionProps {
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  accessibilityLabel: string;
  /** Brand-coloured icon, for the screen's main action. */
  isPrimary?: boolean;
}

/** Round icon button for the trailing side of ScreenHeader. */
export default function HeaderAction({ icon, onPress, accessibilityLabel, isPrimary }: HeaderActionProps) {
  const { isDark } = useApp();
  const COLORS = getColors(isDark);
  return (
    <TouchableOpacity
      onPress={onPress}
      hitSlop={6}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      style={[styles.button, { backgroundColor: COLORS.card }, getShadows(isDark).neuInset]}
    >
      <Ionicons name={icon} size={21} color={isPrimary ? COLORS.primary : COLORS.text} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
