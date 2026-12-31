import React, { useState } from 'react';
import { View, TextInput, Text, StyleSheet, TextInputProps } from 'react-native';
import { getColors, SPACING, BORDER_RADIUS } from '../../constants/theme';
import { useApp } from '../../contexts/AppContext';
import { getInputDirection, getTextAlign } from '../../utils/rtl';

interface InputProps extends TextInputProps {
  label?: string;
  error?: string;
  icon?: React.ReactNode;
  /** Sits after the text, e.g. a show-password button. */
  trailing?: React.ReactNode;
  /** Overrides the border, e.g. green once a password meets every rule. */
  accentColor?: string;
}

export const Input: React.FC<InputProps> = ({ label, error, icon, trailing, accentColor, style, onFocus, onBlur, ...props }) => {
  const { isDark, language } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const [focused, setFocused] = useState(false);

  const borderColor = error ? C.error : accentColor ?? (focused ? C.primary : C.border);

  return (
    <View>
      {label && (
        <Text
          style={{
            fontSize: 14,
            fontWeight: '600',
            color: C.textSecondary,
            marginBottom: 6,
            textAlign: isRTL ? 'right' : 'left',
          }}
        >
          {label}
        </Text>
      )}
      <View
        style={[
          styles.inputContainer,
          {
            borderColor,
            backgroundColor: C.card,
            flexDirection: isRTL ? 'row-reverse' : 'row',
          },
          style,
        ]}
      >
        {icon}
        <TextInput
          // Direction follows app language, but numeric/email/phone/url fields
          // are forced LTR so digits and handles never visually reverse — even
          // on an Arabic device. They still sit on the reading side, next to the icon.
          style={[
            styles.input,
            { color: C.text },
            getInputDirection(isRTL, props.keyboardType),
            { textAlign: getTextAlign(isRTL) },
            // Passwords are Latin too: a shown "abc!" must not read "!abc".
            props.secureTextEntry !== undefined && { writingDirection: 'ltr' },
          ]}
          placeholderTextColor={C.textSecondary}
          accessibilityLabel={label}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          {...props}
        />
        {trailing}
      </View>
      {error && (
        <Text style={{ color: C.error, fontSize: 12, marginTop: 4, textAlign: isRTL ? 'right' : 'left' }}>
          {error}
        </Text>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  inputContainer: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 1,
    minHeight: 56,
    paddingHorizontal: SPACING.md,
    gap: 12,
  },
  input: {
    flex: 1,
    fontSize: 16,
    alignSelf: 'stretch',
    paddingVertical: 10,
  },
});
