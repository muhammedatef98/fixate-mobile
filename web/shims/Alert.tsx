import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type AlertButton, type AlertOptions } from 'react-native';
import RNWModal from 'react-native-web/dist/exports/Modal/index';
import { useApp } from '../../contexts/AppContext';
import { BORDER_RADIUS, getColors } from '../../constants/theme';

/**
 * react-native-web ships an Alert that does nothing, which would silently drop
 * every confirmation and error message of the admin screens. This one shows a
 * real dialog; <AlertHost/> draws it.
 */
interface Dialog {
  title: string;
  message?: string;
  buttons: AlertButton[];
  onDismiss?: () => void;
  isPrompt?: boolean;
}

let queue: Dialog[] = [];
let notify: () => void = () => undefined;

const push = (dialog: Dialog) => {
  queue = [...queue, dialog];
  notify();
};

const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    push({ title, message, buttons: buttons?.length ? buttons : [{}], onDismiss: options?.onDismiss });
  },
  prompt(title: string, message?: string, callbackOrButtons?: ((text: string) => void) | AlertButton[]) {
    const buttons: AlertButton[] = Array.isArray(callbackOrButtons)
      ? callbackOrButtons
      : [{ style: 'cancel' }, { onPress: (text?: string) => callbackOrButtons?.(text ?? '') }];
    push({ title, message, buttons, isPrompt: true });
  },
};

/** Drops open questions, so one person's dialog is not left for the next to answer. */
export const clearAlerts = () => {
  queue = [];
  notify();
};

export default Alert;

export function AlertHost() {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const [dialog, setDialog] = useState<Dialog | undefined>(queue[0]);
  const [text, setText] = useState('');

  useEffect(() => {
    notify = () => setDialog(queue[0]);
    notify();
    return () => {
      notify = () => undefined;
    };
  }, []);

  if (!dialog) return null;

  const textAlign = isRTL ? 'right' : 'left';

  const finish = (after?: () => void) => {
    queue = queue.slice(1);
    setText('');
    setDialog(queue[0]);
    after?.();
  };

  // Escape or a click outside only ever cancels; it never picks an action.
  const cancel = dialog.buttons.find((b) => b.style === 'cancel');
  const canDismiss = !!cancel || dialog.buttons.length === 1;
  const dismiss = () => {
    if (!canDismiss) return;
    finish(() => (cancel ?? dialog.buttons[0]).onPress?.() ?? dialog.onDismiss?.());
  };

  const labelOf = (b: AlertButton) =>
    b.text ?? (b.style === 'cancel' ? (isRTL ? 'إلغاء' : 'Cancel') : isRTL ? 'حسنًا' : 'OK');

  return (
    <RNWModal transparent visible animationType="fade" onRequestClose={dismiss}>
      <View style={styles.root}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: C.overlay, cursor: 'auto' } as object]}
          onPress={dismiss}
          aria-hidden
          tabIndex={-1}
        />
        <View role="alertdialog" aria-label={dialog.title} style={[styles.box, { backgroundColor: C.card }]}>
          <Text style={[styles.title, { color: C.text, textAlign }]}>{dialog.title}</Text>
          {!!dialog.message && (
            <Text style={[styles.message, { color: C.textSecondary, textAlign }]}>{dialog.message}</Text>
          )}
          {dialog.isPrompt && (
            <TextInput
              autoFocus
              multiline
              value={text}
              onChangeText={setText}
              accessibilityLabel={dialog.title}
              style={[styles.input, { color: C.text, borderColor: C.borderStrong, backgroundColor: C.background }]}
            />
          )}
          <View style={[styles.buttons, { flexDirection: isRTL ? 'row-reverse' : 'row' }]}>
            {dialog.buttons.map((b, i) => {
              const isQuiet = b.style === 'cancel';
              const fill = isQuiet ? C.cardAlt : b.style === 'destructive' ? C.errorSolid : C.primaryDark;
              const ink = isQuiet ? C.text : b.style !== 'destructive' && isDark ? '#06251B' : '#FFFFFF';
              return (
                <Pressable
                  key={i}
                  accessibilityRole="button"
                  onPress={() => finish(() => (b.onPress as ((t?: string) => void) | undefined)?.(dialog.isPrompt ? text : undefined))}
                  style={({ hovered }: any) => [styles.button, { backgroundColor: fill }, hovered && { opacity: 0.88 }]}
                >
                  <Text style={[styles.buttonText, { color: ink }]}>{labelOf(b)}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </RNWModal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  box: { width: '100%', maxWidth: 440, borderRadius: BORDER_RADIUS.xl, padding: 24 },
  title: { fontSize: 18, lineHeight: 28, fontWeight: '700' },
  message: { fontSize: 15, lineHeight: 24, marginTop: 6 },
  input: { minHeight: 88, borderWidth: 1, borderRadius: BORDER_RADIUS.md, padding: 12, marginTop: 14, fontSize: 15 },
  buttons: { flexWrap: 'wrap', gap: 10, marginTop: 20 },
  button: { flexGrow: 1, minWidth: 110, minHeight: 46, borderRadius: BORDER_RADIUS.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  buttonText: { fontSize: 15, lineHeight: 24, fontWeight: '700' },
});
