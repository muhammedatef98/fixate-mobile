import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { BORDER_RADIUS, getColors } from '../../constants/theme';

interface Props {
  title: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  children: React.ReactNode;
}

/** A titled block of a detail page. */
export default function AdminSection({ title, icon, children }: Props) {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  return (
    <View style={{ marginTop: 18 }}>
      <View style={[styles.head, { flexDirection: language === 'ar' ? 'row-reverse' : 'row' }]}>
        <MaterialCommunityIcons name={icon} size={17} color={C.textSecondary} />
        <Text style={[styles.title, { color: C.textSecondary }]}>{title}</Text>
      </View>
      <View style={[styles.card, { backgroundColor: C.card, borderColor: C.border }]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  head: { alignItems: 'center', gap: 8, marginBottom: 8 },
  title: { fontSize: 12, fontWeight: '700' },
  card: { borderRadius: BORDER_RADIUS.md, borderWidth: 1, padding: 14 },
});
