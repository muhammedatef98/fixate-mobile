import { Alert } from 'react-native';

/**
 * Asks before moving an order to a new status, since the customer sees it.
 * Resolves true only when the technician confirms.
 */
export function confirmStatusChange(statusLabel: string, isRTL: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      isRTL ? 'تغيير حالة الطلب' : 'Change order status',
      isRTL
        ? `هل تريد تغيير الحالة إلى «${statusLabel}»؟ ستظهر الحالة الجديدة للعميل.`
        : `Change the status to "${statusLabel}"? The customer will see the new status.`,
      [
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: isRTL ? 'تأكيد' : 'Confirm', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });
}
