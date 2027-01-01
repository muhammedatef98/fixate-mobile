import React from 'react';
import { Pressable, StyleSheet, View, type ModalProps } from 'react-native';
import RNWModal from 'react-native-web/dist/exports/Modal/index';
import { useApp } from '../../contexts/AppContext';
import { getColors } from '../../constants/theme';

/**
 * Phone pop-ups fill the screen. On a computer they open as a centred window
 * over one dimmed backdrop; a click outside or Escape closes them.
 */
export default function Modal({ children, transparent, onRequestClose, visible = true }: ModalProps) {
  const C = getColors(useApp().isDark);
  const close = () => onRequestClose?.({} as never);
  return (
    <RNWModal transparent visible={visible} animationType="fade" onRequestClose={onRequestClose}>
      <View style={styles.root}>
        <Pressable
          style={[StyleSheet.absoluteFill, { backgroundColor: C.overlay, cursor: 'auto' } as object]}
          onPress={close}
          aria-hidden
          tabIndex={-1}
        />
        {transparent ? (
          <View style={styles.sheet} pointerEvents="box-none" {...({ dataSet: { sheet: '1' } } as object)}>
            {children}
          </View>
        ) : (
          <View style={[styles.window, { backgroundColor: C.background }]}>{children}</View>
        )}
      </View>
    </RNWModal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  sheet: { width: '100%', maxWidth: 640, height: '100%' },
  window: { width: '92%', maxWidth: 760, height: '90%', borderRadius: 20, overflow: 'hidden' },
});
