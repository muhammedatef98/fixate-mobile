import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors, getShadows, BORDER_RADIUS } from '../../constants/theme';

interface ListGroupProps {
  title?: string;
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Titled card holding related ListRows, with hairlines between them. */
export function ListGroup({ title, children, style }: ListGroupProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const rows = React.Children.toArray(children);

  return (
    <View style={style}>
      {!!title && (
        <Text style={[styles.title, { color: COLORS.textSecondary, textAlign: language === 'ar' ? 'right' : 'left' }]}>
          {title}
        </Text>
      )}
      <View style={[styles.card, { backgroundColor: COLORS.card, borderColor: COLORS.border }, getShadows(isDark).small]}>
        {rows.map((row, i) => (
          <React.Fragment key={i}>
            {i > 0 && <View style={[styles.divider, { backgroundColor: COLORS.border }]} />}
            {row}
          </React.Fragment>
        ))}
      </View>
    </View>
  );
}

interface ListRowProps {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  label: string;
  /** Secondary line under the label. */
  caption?: React.ReactNode;
  onPress?: () => void;
  /** Icon colour; brand green by default. */
  color?: string;
  danger?: boolean;
  /** Items waiting behind this row; hidden when 0. */
  badge?: number;
  /** Replaces the default chevron. */
  trailing?: React.ReactNode;
}

export function ListRow({ icon, label, caption, onPress, color, danger = false, badge = 0, trailing }: ListRowProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const textAlign = isRTL ? 'right' : 'left';
  const tint = danger ? COLORS.error : (color ?? COLORS.primary);
  const rowStyle = [styles.row, { flexDirection: isRTL ? ('row-reverse' as const) : ('row' as const) }];

  const content = (
    <>
      <View style={[styles.icon, { backgroundColor: tint + '18' }]}>
        <MaterialCommunityIcons name={icon} size={20} color={tint} />
      </View>
      <View style={styles.text}>
        <Text style={[styles.label, { color: danger ? COLORS.error : COLORS.text, textAlign }]}>{label}</Text>
        {!!caption && (
          <Text style={[styles.caption, { color: COLORS.textSecondary, textAlign }]} numberOfLines={2}>
            {caption}
          </Text>
        )}
      </View>
      {badge > 0 && (
        <View style={[styles.badge, { backgroundColor: COLORS.errorSolid }]}>
          <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      )}
      {trailing ??
        (!!onPress && !danger && (
          <MaterialCommunityIcons
            name={isRTL ? 'chevron-left' : 'chevron-right'}
            size={22}
            color={COLORS.textLight}
          />
        ))}
    </>
  );

  // A row that only holds a switch must not be a touchable: it would swallow the
  // switch and read as one disabled button to a screen reader.
  if (!onPress) return <View style={rowStyle}>{content}</View>;
  return (
    <TouchableOpacity style={rowStyle} onPress={onPress} activeOpacity={0.6} accessibilityRole="button">
      {content}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 14, fontWeight: '600', marginBottom: 10, marginHorizontal: 4 },
  card: { borderRadius: BORDER_RADIUS.xl, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 4 },
  divider: { height: StyleSheet.hairlineWidth },
  row: { alignItems: 'center', gap: 14, minHeight: 60, paddingVertical: 10 },
  icon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  label: { fontSize: 15, lineHeight: 24, fontWeight: '600' },
  caption: { fontSize: 13, lineHeight: 20 },
});
