import React from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useApp } from '../../contexts/AppContext';
import { getColors, BORDER_RADIUS } from '../../constants/theme';

interface OtpBoxesProps {
  value: string;
  onChange: (code: string) => void;
  length: number;
  /** Fires once when the last digit goes in, typed or auto-filled from the SMS. */
  onComplete?: (code: string) => void;
  hasError?: boolean;
  inputRef: React.RefObject<TextInput | null>;
}

/**
 * One box per digit, driven by a hidden input. Codes always read left to right,
 * in Arabic too, so the first digit typed lands in the left box.
 */
export default function OtpBoxes({ value, onChange, onComplete, length, hasError = false, inputRef }: OtpBoxesProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);

  const handleChange = (text: string) => {
    const next = text.replace(/\D/g, '').slice(0, length);
    if (next === value) return;
    onChange(next);
    if (next.length === length) onComplete?.(next);
  };

  const borderFor = (index: number) => {
    if (hasError) return COLORS.error;
    if (index === value.length) return COLORS.primary;
    return index < value.length ? `${COLORS.primary}55` : COLORS.border;
  };

  return (
    <View>
      <TouchableOpacity
        activeOpacity={1}
        onPress={() => inputRef.current?.focus()}
        style={styles.row}
        accessible={false}
      >
        {Array.from({ length }, (_, index) => (
          <View
            key={index}
            style={[
              styles.box,
              {
                borderColor: borderFor(index),
                backgroundColor: index < value.length ? COLORS.primarySoft : COLORS.card,
              },
            ]}
          >
            <Text style={[styles.digit, { color: COLORS.text }]}>{value[index] ?? ''}</Text>
          </View>
        ))}
      </TouchableOpacity>
      <TextInput
        ref={inputRef}
        value={value}
        onChangeText={handleChange}
        keyboardType="number-pad"
        style={styles.hidden}
        autoFocus
        maxLength={length}
        textContentType="oneTimeCode"
        autoComplete="sms-otp"
        caretHidden
        accessibilityLabel={language === 'ar' ? 'كود التحقق' : 'Verification code'}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 6 },
  box: {
    flex: 1,
    maxWidth: 52,
    height: 58,
    borderWidth: 1.5,
    borderRadius: BORDER_RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  digit: { fontSize: 24, fontWeight: '700' },
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0, textAlign: 'left', writingDirection: 'ltr' },
});
