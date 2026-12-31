import React, { useState } from 'react';
import { TouchableOpacity, type TextInputProps } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { getColors } from '../../constants/theme';
import { Input } from '../ui/Input';

interface PasswordFieldProps extends Omit<TextInputProps, 'secureTextEntry' | 'placeholder'> {
  /** Turns the border green once every password rule is met. */
  isValid?: boolean;
  showIcon?: boolean;
}

/** Password input with a show / hide button on the far side of the text. */
export default function PasswordField({ isValid = false, showIcon = false, ...props }: PasswordFieldProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const [isVisible, setIsVisible] = useState(false);
  const toggleLabel = isVisible
    ? (isRTL ? 'إخفاء كلمة المرور' : 'Hide password')
    : (isRTL ? 'إظهار كلمة المرور' : 'Show password');

  return (
    <Input
      label={isRTL ? 'كلمة المرور' : 'Password'}
      placeholder="••••••••"
      autoCapitalize="none"
      autoCorrect={false}
      {...props}
      secureTextEntry={!isVisible}
      accentColor={isValid ? COLORS.success : undefined}
      icon={showIcon ? <MaterialCommunityIcons name="lock-outline" size={20} color={COLORS.textSecondary} /> : undefined}
      trailing={
        <TouchableOpacity
          onPress={() => setIsVisible((visible) => !visible)}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel={toggleLabel}
        >
          <MaterialCommunityIcons
            name={isVisible ? 'eye-off-outline' : 'eye-outline'}
            size={22}
            color={COLORS.textSecondary}
          />
        </TouchableOpacity>
      }
    />
  );
}
