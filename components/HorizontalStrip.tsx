import React, { useRef, type ReactNode } from 'react';
import { ScrollView, type StyleProp, type ViewStyle } from 'react-native';

interface HorizontalStripProps {
  isRTL: boolean;
  children: ReactNode;
  gap?: number;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
}

/** Horizontal scroller whose first item sits, and opens, on the reading side. */
export default function HorizontalStrip({ isRTL, children, gap = 8, style, contentStyle }: HorizontalStripProps) {
  const ref = useRef<ScrollView>(null);
  return (
    <ScrollView
      ref={ref}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={style}
      contentContainerStyle={[
        { flexGrow: 1, flexDirection: isRTL ? 'row-reverse' : 'row', gap },
        contentStyle,
      ]}
      onContentSizeChange={() => {
        if (isRTL) ref.current?.scrollToEnd({ animated: false });
      }}
    >
      {children}
    </ScrollView>
  );
}
