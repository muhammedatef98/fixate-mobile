import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useApp } from '../contexts/AppContext';
import { EmptyState } from './ui/EmptyState';

interface Props {
  /** Defaults to a check-your-connection hint. */
  message?: string;
  onRetry: () => void;
  retryLabel?: string;
}

/** Full-screen "could not load" state with a retry button. */
export default function ErrorState({ message, onRetry, retryLabel }: Props) {
  const isRTL = useApp().language === 'ar';
  return (
    <View style={styles.container}>
      <EmptyState
        tone="error"
        icon="cloud-off-outline"
        title={isRTL ? 'تعذّر التحميل' : "Couldn't load this"}
        description={
          message ??
          (isRTL ? 'تحقّق من اتصالك بالإنترنت وحاول مرة أخرى.' : 'Check your connection and try again.')
        }
        actionLabel={retryLabel ?? (isRTL ? 'إعادة المحاولة' : 'Retry')}
        onAction={onRetry}
      />
    </View>
  );
}

const styles = StyleSheet.create({ container: { flex: 1, justifyContent: 'center' } });
