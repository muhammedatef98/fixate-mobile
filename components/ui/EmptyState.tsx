import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getColors, SPACING } from '../../constants/theme';
import { useApp } from '../../contexts/AppContext';
import { Button } from './Button';

interface Props {
  icon?: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Brand green by default; `error` and `warning` for states to act on. */
  tone?: 'default' | 'error' | 'warning';
}

/** Standard empty state: icon in two soft rings, title, description, action. */
export const EmptyState: React.FC<Props> = ({
  icon = 'inbox-outline',
  title,
  description,
  actionLabel,
  onAction,
  tone = 'default',
}) => {
  const { isDark } = useApp();
  const C = getColors(isDark);
  const tint = tone === 'error' ? C.error : tone === 'warning' ? C.warning : C.primary;

  return (
    <View style={styles.wrap}>
      <View style={[styles.outerRing, { backgroundColor: tint + '0D' }]}>
        <View style={[styles.innerRing, { backgroundColor: tint + '1A' }]}>
          <MaterialCommunityIcons name={icon} size={34} color={tint} />
        </View>
      </View>
      <Text style={[styles.title, { color: C.text }]}>{title}</Text>
      {!!description && <Text style={[styles.description, { color: C.textSecondary }]}>{description}</Text>}
      {!!actionLabel && !!onAction && (
        <View style={styles.action}>
          <Button title={actionLabel} onPress={onAction} />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xxl,
    paddingHorizontal: SPACING.l,
  },
  outerRing: {
    width: 112,
    height: 112,
    borderRadius: 56,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.m,
  },
  innerRing: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 18, lineHeight: 28, fontWeight: '700', textAlign: 'center' },
  description: { fontSize: 14, lineHeight: 22, textAlign: 'center', marginTop: 4, maxWidth: 300 },
  action: { marginTop: SPACING.l },
});

export default EmptyState;
