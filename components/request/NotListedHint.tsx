import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useApp } from '../../contexts/AppContext';
import { getColors } from '../../constants/theme';
import { Button } from '../ui/Button';

interface NotListedHintProps {
  /** What the customer typed in the search box. */
  query: string;
  /** Results are showing, so the button stays quiet. */
  hasMatches: boolean;
  onUse: (name: string) => void;
}

/** Lets a customer continue with a brand or model that is not in our lists. */
export default function NotListedHint({ query, hasMatches, onUse }: NotListedHintProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const name = query.trim();

  return (
    <View style={styles.wrap}>
      <Text style={[styles.text, { color: COLORS.textSecondary }]}>
        {name
          ? (isRTL ? 'ليس في القائمة؟ أكمل بالاسم الذي كتبته.' : 'Not in the list? Continue with the name you typed.')
          : (isRTL ? 'لم تجده في القائمة؟ اكتب اسمه في خانة البحث.' : "Can't find it? Type its name in the search box.")}
      </Text>
      {!!name && (
        <Button
          variant={hasMatches ? 'ghost' : 'outline'}
          title={isRTL ? `متابعة بـ «${name}»` : `Continue with “${name}”`}
          onPress={() => onUse(name)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: 20, gap: 14 },
  text: { fontSize: 14, lineHeight: 22, textAlign: 'center' },
});
