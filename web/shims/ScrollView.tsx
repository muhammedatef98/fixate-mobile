import React from 'react';
import { StyleSheet, type ScrollView as ScrollViewType, type ScrollViewProps } from 'react-native';
import RNWScrollView from 'react-native-web/dist/exports/ScrollView/index';

/**
 * Sideways strips (filters, figures) need a swipe, which a mouse doesn't have:
 * on a computer they wrap onto a second line so nothing is cut off. Photo
 * galleries (paging) stay on one line.
 */
const ScrollView = React.forwardRef<ScrollViewType, ScrollViewProps>(function ScrollView(props, ref) {
  if (!props.horizontal) return <RNWScrollView ref={ref} {...props} />;
  return (
    <RNWScrollView
      ref={ref}
      {...props}
      style={[styles.strip, props.style]}
      contentContainerStyle={[props.contentContainerStyle, !props.pagingEnabled && styles.wrap]}
    />
  );
});

const styles = StyleSheet.create({
  strip: { flexGrow: 0, flexShrink: 0 },
  wrap: { flexWrap: 'wrap', width: '100%' },
});

export default ScrollView;
