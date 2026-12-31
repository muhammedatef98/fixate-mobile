import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Linking,
  ScrollView,
  SafeAreaView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { getColors, SPACING } from '../constants/theme';
import { useApp } from '../contexts/AppContext';
import { translations } from '../constants/translations';
import { safeBack } from '../utils/navigation';
import ScreenHeader from '../components/ui/ScreenHeader';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import HeroCard from '../components/ui/HeroCard';
import { ListGroup, ListRow } from '../components/ui/ListGroup';

const CONTACT_INFO = {
  phone: '0548940042',
  email: 'support@fixate.site',
  whatsapp: '966548940042', // Saudi format
};

export default function ContactScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const t = translations[language];
  const isRTL = language === 'ar';
  const styles = makeStyles(isRTL);

  const handleCall = () => {
    Linking.openURL(`tel:${CONTACT_INFO.phone}`);
  };

  const handleEmail = () => {
    Linking.openURL(`mailto:${CONTACT_INFO.email}`);
  };

  const handleWhatsApp = async () => {
    // Use the universal wa.me link (digits-only international number) — it
    // opens the app when installed and falls back to the web client
    // otherwise, unlike the whatsapp:// scheme which fails on some devices.
    const digits = CONTACT_INFO.whatsapp.replace(/[^\d]/g, '');
    try {
      await Linking.openURL(`https://wa.me/${digits}`);
    } catch {
      // no-op: nothing else we can do if WhatsApp isn't available
    }
  };

  const handleChatBot = () => {
    router.push('/chatbot');
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: COLORS.background }]}>
      {/* Header */}
      <ScreenHeader title={t.contact.title} onBack={() => safeBack()} />

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Live chat with the team — the main way to reach support. */}
        <TouchableOpacity
          onPress={() => router.push('/support-chat')}
          activeOpacity={0.9}
          accessibilityRole="button"
        >
          <HeroCard watermark="chat-outline">
            <Text style={styles.heroTitle}>
              {isRTL ? 'محادثة مباشرة مع الدعم' : 'Live chat with support'}
            </Text>
            <Text style={styles.heroSub}>
              {isRTL ? 'فريقنا يرد عليك داخل التطبيق' : 'Our team replies right here in the app'}
            </Text>
            <View style={styles.heroPill}>
              <MaterialCommunityIcons name="chat-processing-outline" size={18} color="#047857" />
              <Text style={styles.heroPillText}>{isRTL ? 'ابدأ المحادثة' : 'Start chatting'}</Text>
            </View>
          </HeroCard>
        </TouchableOpacity>

        <ListGroup title={isRTL ? 'طرق التواصل' : 'Ways to reach us'}>
          <ListRow icon="phone-outline" label={t.contact.phone} caption={`\u2066${CONTACT_INFO.phone}\u2069`} onPress={handleCall} />
          <ListRow icon="whatsapp" label={isRTL ? 'واتساب' : 'WhatsApp'} caption={`\u2066${CONTACT_INFO.phone}\u2069`} color="#16A34A" onPress={handleWhatsApp} />
          <ListRow icon="email-outline" label={t.contact.email} caption={CONTACT_INFO.email} onPress={handleEmail} />
          <ListRow
            icon="robot-happy-outline"
            label={t.contact.chatBot}
            caption={isRTL ? 'إجابات فورية على الأسئلة الشائعة' : 'Instant answers to common questions'}
            onPress={handleChatBot}
          />
        </ListGroup>

        <ListGroup title={isRTL ? 'معلومات' : 'Information'}>
          <ListRow icon="clock-outline" label={t.contact.workingHours} caption={t.contact.workingHoursValue} />
          <ListRow icon="map-marker-outline" label={t.contact.location} caption={t.contact.locationValue} />
        </ListGroup>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (isRTL: boolean) =>
  StyleSheet.create({
    container: { flex: 1 },
    content: { padding: SPACING.md, paddingBottom: SPACING.xl, gap: SPACING.lg },
    heroTitle: { color: '#fff', fontSize: 20, lineHeight: 30, fontWeight: '700', textAlign: isRTL ? 'right' : 'left' },
    heroSub: { color: '#ffffffd9', fontSize: 14, lineHeight: 22, textAlign: isRTL ? 'right' : 'left' },
    heroPill: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      alignSelf: isRTL ? 'flex-end' : 'flex-start',
      gap: 8,
      marginTop: SPACING.md,
      paddingHorizontal: 16,
      minHeight: 40,
      borderRadius: 22,
      backgroundColor: '#fff',
    },
    heroPillText: { color: '#047857', fontSize: 14, fontWeight: '700' },
  });
