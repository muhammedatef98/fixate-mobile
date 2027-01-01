import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { BORDER_RADIUS, getColors } from '../../constants/theme';

export interface AdminAction {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  onPress: () => void;
  isDanger?: boolean;
}

/** Small buttons that wrap, for the actions of one order, task or person. */
export default function AdminActionRow({ actions }: { actions: AdminAction[] }) {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const flexDirection = language === 'ar' ? 'row-reverse' : 'row';
  if (actions.length === 0) return null;
  return (
    <View style={[styles.wrap, { flexDirection }]}>
      {actions.map((a) => {
        const tint = a.isDanger ? C.error : C.primary;
        return (
          <TouchableOpacity
            key={a.key}
            onPress={a.onPress}
            accessibilityRole="button"
            accessibilityLabel={a.label}
            style={[styles.button, { flexDirection, borderColor: tint + '55', backgroundColor: tint + '12' }]}
          >
            <MaterialCommunityIcons name={a.icon} size={18} color={tint} />
            <Text style={{ color: tint, fontWeight: '700', fontSize: 13 }}>{a.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexWrap: 'wrap', gap: 8 },
  button: { alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 14, borderWidth: 1, borderRadius: BORDER_RADIUS.md },
});
