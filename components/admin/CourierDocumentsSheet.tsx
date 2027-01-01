import React from 'react';
import { ActivityIndicator, Image, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useApp } from '../../contexts/AppContext';
import { BORDER_RADIUS, getColors, SPACING } from '../../constants/theme';

interface Props {
  isOpen: boolean;
  isLoading: boolean;
  challengeText?: string | null;
  documents: { label: string; url: string }[];
  onClose: () => void;
}

/** The pictures a courier sent for verification. */
export default function CourierDocumentsSheet({ isOpen, isLoading, challengeText, documents, onClose }: Props) {
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const isRTL = language === 'ar';
  return (
    <Modal visible={isOpen} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#00000066' }}>
        <View style={{ backgroundColor: COLORS.background, borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '88%', paddingBottom: 24 }}>
          <View style={{ flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', justifyContent: 'space-between', padding: SPACING.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: COLORS.border }}>
            <Text style={{ color: COLORS.text, fontSize: 16, fontWeight: '700' }}>
              {isRTL ? 'مستندات التحقق' : 'Verification documents'}
            </Text>
            <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel={isRTL ? 'إغلاق' : 'Close'} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <MaterialCommunityIcons name="close" size={24} color={COLORS.text} />
            </TouchableOpacity>
          </View>
          {challengeText ? (
            <View style={{ paddingHorizontal: SPACING.md, paddingTop: 12 }}>
              <Text style={{ color: COLORS.textSecondary, fontSize: 12 }}>{isRTL ? 'نص التحدي المطلوب في الصورة الشخصية:' : 'Challenge the selfie must show:'}</Text>
              <Text style={{ color: COLORS.text, fontSize: 14, fontWeight: '700', marginTop: 2, textAlign: isRTL ? 'right' : 'left' }}>{challengeText}</Text>
            </View>
          ) : null}
          {isLoading ? (
            <ActivityIndicator color={COLORS.primary} style={{ marginVertical: 40 }} />
          ) : (
            <ScrollView contentContainerStyle={{ padding: SPACING.md, gap: 16 }}>
              {documents.length === 0 ? (
                <Text style={{ color: COLORS.textSecondary, textAlign: 'center', paddingVertical: 30 }}>
                  {isRTL ? 'لا توجد صور متاحة' : 'No images available'}
                </Text>
              ) : (
                documents.map((d) => (
                  <View key={d.label}>
                    <Text style={{ color: COLORS.text, fontWeight: '700', fontSize: 13, marginBottom: 6, textAlign: isRTL ? 'right' : 'left' }}>{d.label}</Text>
                    <Image source={{ uri: d.url }} style={{ width: '100%', height: 220, borderRadius: BORDER_RADIUS.md, backgroundColor: COLORS.card }} resizeMode="contain" />
                  </View>
                ))
              )}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}
