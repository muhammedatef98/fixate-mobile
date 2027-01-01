import React from 'react';
import { View, StyleSheet, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { getColors, SPACING } from '../constants/theme';
import { useApp } from '../contexts/AppContext';
import { safeBack } from '../utils/navigation';
import PolicyDocument from '../components/PolicyDocument';
import IntlogyCredit from '../components/IntlogyCredit';
import { TERMS } from '../constants/termsText';
import { useLegalText } from '../hooks/useAppContent';
import ScreenHeader from '../components/ui/ScreenHeader';

export default function TermsScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  const styles = makeStyles(isRTL);
  const text = useLegalText('terms', TERMS, language);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]}>
      {/* Header */}
      <ScreenHeader title={isRTL ? 'الشروط والأحكام' : 'Terms & Conditions'} onBack={() => safeBack()} />

      <ScrollView style={styles.scrollView} showsVerticalScrollIndicator={false}>
        <View style={styles.content}>
          <PolicyDocument content={text} isRTL={isRTL} COLORS={COLORS} />
          <IntlogyCredit isDark={isDark} style={{ marginTop: SPACING.lg }} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (isRTL: boolean) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    scrollView: {
      flex: 1,
    },
    content: {
      padding: SPACING.lg,
    },
  });
