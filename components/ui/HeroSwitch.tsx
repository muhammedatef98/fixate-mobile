import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet } from 'react-native';
import { tapLight } from '../../utils/haptics';

const TRAVEL = 24;

interface HeroSwitchProps {
  value: boolean;
  onValueChange: (next: boolean) => void;
  disabled?: boolean;
  accessibilityLabel: string;
}

/** White on/off switch for coloured surfaces, where the system one gets lost. */
export default function HeroSwitch({ value, onValueChange, disabled, accessibilityLabel }: HeroSwitchProps) {
  const position = useRef(new Animated.Value(value ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(position, {
      toValue: value ? 1 : 0,
      useNativeDriver: true,
      friction: 8,
      tension: 90,
    }).start();
  }, [value, position]);

  return (
    <Pressable
      onPress={() => {
        tapLight();
        onValueChange(!value);
      }}
      disabled={disabled}
      hitSlop={10}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={accessibilityLabel}
      style={[styles.track, value ? styles.trackOn : styles.trackOff]}
    >
      <Animated.View
        style={[
          styles.thumb,
          { backgroundColor: value ? '#059669' : '#fff' },
          { transform: [{ translateX: position.interpolate({ inputRange: [0, 1], outputRange: [0, TRAVEL] }) }] },
        ]}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { width: 58, height: 34, borderRadius: 17, padding: 4, borderWidth: 1 },
  trackOn: { backgroundColor: '#fff', borderColor: '#fff' },
  trackOff: { backgroundColor: '#ffffff33', borderColor: '#ffffff66' },
  thumb: { width: 24, height: 24, borderRadius: 12 },
});
