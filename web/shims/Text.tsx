import React from 'react';
import { StyleSheet, type TextProps } from 'react-native';
import RNWText from 'react-native-web/dist/exports/Text/index';
import { containsArabic, getAppFontFamily, getCurrentIsRTL } from '../../utils/applyFont';

/** Same brand-font rule as utils/applyFont, which cannot patch the browser build. */
export default function Text(props: TextProps) {
  const flat = StyleSheet.flatten(props.style) ?? {};
  // No family of its own inside another Text means it inherits; a weight still needs its cut.
  const fontFamily = flat.fontFamily ?? getAppFontFamily(flat.fontWeight);
  // Browsers align by the text's own language, so a Latin name in an Arabic row would jump left.
  const textAlign = getCurrentIsRTL() ? 'right' : 'left';
  const noSpacing = !!flat.letterSpacing && containsArabic(props.children);
  return <RNWText {...props} style={[{ fontFamily, textAlign }, props.style, noSpacing && { letterSpacing: 0 }]} />;
}
