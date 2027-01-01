import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApp } from '../../contexts/AppContext';
import { getColors } from '../../constants/theme';
import { validateDiscountCode, type DiscountCode } from '../../services/discountService';
import { getFriendlyError } from '../../utils/errorMessages';
import { AnimatedTouchable } from '../ui/PressableScale';

interface DiscountCodeFieldProps {
  value: string;
  onChangeValue: (value: string) => void;
  applied: DiscountCode | null;
  onApply: (code: DiscountCode | null) => void;
  /** Saving in SAR at the current estimate. */
  amount: number;
  orderTotal: number;
  userId?: string;
  /** The typed text is the free-delivery code, which works without Apply. */
  isFreeDeliveryCode?: boolean;
}

/** Discount code input with its apply / remove button and result line. */
export default function DiscountCodeField({
  value, onChangeValue, applied, onApply, amount, orderTotal, userId, isFreeDeliveryCode = false,
}: DiscountCodeFieldProps) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const textAlign = isRTL ? 'right' : 'left';
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const code = value.trim();
  const isDisabled = isChecking || (!applied && (!code || isFreeDeliveryCode));

  const handlePress = async () => {
    setError(null);
    if (applied) {
      onApply(null);
      onChangeValue('');
      return;
    }
    if (!userId) {
      setError(isRTL ? 'الرجاء تسجيل الدخول أولاً' : 'Please sign in first');
      return;
    }
    setIsChecking(true);
    try {
      const result = await validateDiscountCode(code, orderTotal, userId, language);
      if (result.valid && result.code) onApply(result.code);
      else setError(result.reason ?? (isRTL ? 'كود غير صالح' : 'Invalid code'));
    } catch (e) {
      setError(getFriendlyError(e, language));
    } finally {
      setIsChecking(false);
    }
  };

  const buttonColor = applied ? COLORS.error : COLORS.primary;

  return (
    <View>
      <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', gap: 8 }}>
        <TextInput
          style={[styles.input, { backgroundColor: COLORS.card, borderColor: COLORS.border, color: COLORS.text, textAlign }]}
          placeholder={isRTL ? 'كود الخصم (إن وجد)' : 'Discount code (if any)'}
          placeholderTextColor={COLORS.textSecondary}
          value={value}
          autoCapitalize="characters"
          autoCorrect={false}
          editable={!applied}
          onChangeText={(text) => { onChangeValue(text.toUpperCase()); setError(null); }}
        />
        <AnimatedTouchable
          disabled={isDisabled}
          onPress={handlePress}
          accessibilityRole="button"
          accessibilityLabel={
            applied
              ? (isRTL ? 'إزالة كود الخصم' : 'Remove discount code')
              : (isRTL ? 'تطبيق كود الخصم' : 'Apply discount code')
          }
          accessibilityState={{ disabled: isDisabled, busy: isChecking }}
          style={[styles.button, { backgroundColor: isDisabled ? COLORS.cardAlt : buttonColor }] as any}
        >
          {isChecking ? (
            <ActivityIndicator color={COLORS.primary} />
          ) : (
            <Text style={[styles.buttonText, { color: isDisabled ? COLORS.textSecondary : '#fff' }]}>
              {applied ? (isRTL ? 'إزالة' : 'Remove') : (isRTL ? 'تطبيق' : 'Apply')}
            </Text>
          )}
        </AnimatedTouchable>
      </View>
      {applied && (
        <Text style={[styles.note, { color: amount > 0 ? COLORS.primary : COLORS.textSecondary, textAlign }]}>
          {amount > 0
            ? (isRTL ? `خصم ${amount} ريال على السعر التقديري` : `${amount} SAR off the estimated price`)
            : (isRTL ? 'الكود لا ينطبق على قيمة هذا الطلب' : 'The code does not apply to this order value')}
        </Text>
      )}
      {isFreeDeliveryCode && !applied && (
        <Text style={[styles.note, { color: COLORS.primary, textAlign }]}>
          {isRTL ? 'تم تفعيل التوصيل المجاني' : 'Free delivery applied'}
        </Text>
      )}
      {error && <Text style={[styles.note, { color: COLORS.error, textAlign }]}>{error}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  input: { flex: 1, height: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, fontSize: 15 },
  button: { height: 48, minWidth: 88, paddingHorizontal: 18, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  buttonText: { fontWeight: '700', fontSize: 15 },
  note: { marginTop: 8, fontSize: 13, lineHeight: 20, fontWeight: '600' },
});
