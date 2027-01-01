import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors, getShadows } from '../../constants/theme';

const MUTED_GRADIENT = ['#5B6573', '#2C333D'] as const;

interface HeroCardProps {
  children: React.ReactNode;
  /** Oversized decorative icon behind the content. */
  watermark?: keyof typeof MaterialCommunityIcons.glyphMap;
  /** Slate instead of green, for an inactive or cancelled state. */
  muted?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * The one lead surface of a screen: green gradient, soft circles and a watermark.
 * White content goes inside. Use at most one per screen.
 */
export default function HeroCard({ children, watermark, muted = false, style }: HeroCardProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  const farSide = language === 'ar' ? 'left' : 'right';

  return (
    <View
      style={[
        styles.shadow,
        { backgroundColor: muted ? MUTED_GRADIENT[1] : COLORS.gradientEnd },
        muted ? SHADOWS.medium : SHADOWS.primaryGlow,
        style,
      ]}
    >
      <View style={styles.clip}>
        <LinearGradient
          colors={muted ? MUTED_GRADIENT : [COLORS.gradientStart, COLORS.gradientEnd]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="none" style={[styles.circleTop, { [farSide]: -35 }]} />
        <View pointerEvents="none" style={[styles.circleBottom, { [farSide]: 70 }]} />
        {!!watermark && (
          <MaterialCommunityIcons
            name={watermark}
            size={120}
            color="#ffffff14"
            style={[styles.watermark, { [farSide]: -10 }]}
          />
        )}
        {children}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: { borderRadius: 24 },
  clip: { borderRadius: 24, overflow: 'hidden', padding: 20 },
  circleTop: {
    position: 'absolute',
    width: 150,
    height: 150,
    borderRadius: 75,
    top: -60,
    backgroundColor: '#ffffff14',
  },
  circleBottom: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    bottom: -40,
    backgroundColor: '#ffffff10',
  },
  watermark: { position: 'absolute', bottom: -22 },
});
