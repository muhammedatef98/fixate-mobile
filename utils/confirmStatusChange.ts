import { Alert } from 'react-native';

/** Asks one yes/no question. Resolves true only on the confirm button. */
export const confirmAction = (
  title: string,
  message: string,
  isRTL: boolean,
  isDestructive = false
): Promise<boolean> =>
  new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: isRTL ? 'إلغاء' : 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        {
          text: isRTL ? 'تأكيد' : 'Confirm',
          style: isDestructive ? 'destructive' : 'default',
          onPress: () => resolve(true),
        },
      ],
      { cancelable: true, onDismiss: () => resolve(false) }
    );
  });

/**
 * Asks before moving an order to a new status, since the customer sees it.
 * Resolves true only when the technician confirms.
 */
export const confirmStatusChange = (statusLabel: string, isRTL: boolean): Promise<boolean> =>
  confirmAction(
    isRTL ? 'تغيير حالة الطلب' : 'Change order status',
    isRTL
      ? `هل تريد تغيير الحالة إلى «${statusLabel}»؟ ستظهر الحالة الجديدة للعميل.`
      : `Change the status to "${statusLabel}"? The customer will see the new status.`,
    isRTL
  );

/** Asks before a courier moves a delivery to its next step. */
export const confirmDeliveryStep = (stepLabel: string, isRTL: boolean): Promise<boolean> =>
  confirmAction(
    isRTL ? 'تأكيد خطوة التوصيل' : 'Confirm delivery step',
    isRTL
      ? `ستصبح حالة المهمة «${stepLabel}»، وسيصل إشعار للعميل والفني. هل تريد المتابعة؟`
      : `The task will change to "${stepLabel}" and the customer and technician will be notified. Continue?`,
    isRTL
  );

/** Asks before a courier claims a task: it leaves the pool and notifies both parties. */
export const confirmAcceptTask = (isRTL: boolean): Promise<boolean> =>
  confirmAction(
    isRTL ? 'قبول المهمة' : 'Accept task',
    isRTL
      ? 'ستُسند المهمة إليك، وسيصل إشعار للعميل والفني. هل تريد قبولها؟'
      : 'The task will be assigned to you and the customer and technician will be notified. Accept it?',
    isRTL
  );
