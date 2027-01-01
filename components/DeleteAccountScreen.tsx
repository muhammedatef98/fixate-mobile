import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  TextInput,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MaterialIcons } from '@expo/vector-icons';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { logger } from '../utils/logger';
import { useContactDetails } from '../hooks/useAppContent';
import ScreenHeader from './ui/ScreenHeader';
import { getColors } from '../constants/theme';

type Colors = ReturnType<typeof getColors>;

interface DeleteAccountScreenProps {
  /** Which portal opened it: a technician also loses jobs and earnings. */
  isTechnician?: boolean;
}

export default function DeleteAccountScreen({ isTechnician = false }: DeleteAccountScreenProps) {
  const router = useRouter();
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const { deleteAccount } = useAuth();
  const isRTL = language === 'ar';
  const styles = makeStyles(COLORS, isRTL);
  const contact = useContactDetails();

  const [confirmText, setConfirmText] = useState('');
  const [loading, setLoading] = useState(false);

  const handleDeleteAccount = async () => {
    // Validate confirmation text
    const expectedText = isRTL ? 'حذف حسابي' : 'DELETE MY ACCOUNT';
    if (confirmText !== expectedText) {
      Alert.alert(
        isRTL ? 'خطأ' : 'Error',
        isRTL
          ? `الرجاء كتابة "${expectedText}" للتأكيد`
          : `Please type "${expectedText}" to confirm`
      );
      return;
    }

    // Show final confirmation
    Alert.alert(
      isRTL ? 'تأكيد نهائي' : 'Final Confirmation',
      isRTL
        ? 'هل أنت متأكد تماماً من حذف حسابك؟ هذا الإجراء لا يمكن التراجع عنه.'
        : 'Are you absolutely sure you want to delete your account? This action cannot be undone.',
      [
        {
          text: isRTL ? 'إلغاء' : 'Cancel',
          style: 'cancel',
        },
        {
          text: isRTL ? 'نعم، احذف حسابي' : 'Yes, Delete My Account',
          style: 'destructive',
          onPress: async () => {
            setLoading(true);
            try {
              await deleteAccount();

              Alert.alert(
                isRTL ? 'تم حذف الحساب' : 'Account Deleted',
                isRTL
                  ? `تم حذف حسابك بنجاح. سيتم حذف جميع بياناتك نهائياً بعد 30 يوماً. يمكنك التواصل معنا على ${contact.email} خلال هذه الفترة لاسترجاع حسابك.`
                  : `Your account has been successfully deleted. All your data will be permanently deleted after 30 days. You can contact us at ${contact.email} during this period to restore your account.`,
                [
                  {
                    text: isRTL ? 'حسناً' : 'OK',
                    onPress: () => {
                      router.replace('/');
                    },
                  },
                ]
              );
            } catch (error) {
              logger.error('Error deleting account:', error);
              Alert.alert(
                isRTL ? 'خطأ' : 'Error',
                isRTL
                  ? 'حدث خطأ أثناء حذف الحساب. يرجى المحاولة مرة أخرى أو التواصل مع الدعم.'
                  : 'An error occurred while deleting your account. Please try again or contact support.'
              );
            } finally {
              setLoading(false);
            }
          },
        },
      ]
    );
  };

  const title = isTechnician
    ? isRTL ? 'حذف حساب الفني' : 'Delete Technician Account'
    : isRTL ? 'حذف الحساب' : 'Delete Account';

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={title} onBack={() => router.back()} style={styles.header} />
      <ScrollView keyboardShouldPersistTaps="handled">
        <View style={styles.content}>
          <View style={styles.iconContainer}>
            <MaterialIcons name="warning" size={40} color={COLORS.error} />
          </View>

          {/* Warning Message */}
          <View style={styles.warningBox}>
            <Text style={styles.warningTitle}>
              {isRTL ? 'تحذير مهم' : 'Important warning'}
            </Text>
            <Text style={styles.warningText}>
              {isRTL
                ? 'حذف حسابك سيؤدي إلى:'
                : 'Deleting your account will result in:'}
            </Text>
            <View style={styles.warningList}>
              <Text style={styles.warningItem}>
                • {isRTL ? 'حذف جميع بياناتك الشخصية' : 'Deletion of all your personal data'}
              </Text>
              <Text style={styles.warningItem}>
                • {isTechnician
                  ? isRTL ? 'حذف سجل أعمالك وتقييماتك' : 'Deletion of your work history and ratings'
                  : isRTL ? 'حذف سجل طلباتك' : 'Deletion of your order history'}
              </Text>
              {isTechnician && (
                <Text style={styles.warningItem}>
                  • {isRTL ? 'حذف معلومات الأرباح' : 'Deletion of earnings information'}
                </Text>
              )}
              <Text style={styles.warningItem}>
                • {isRTL ? 'فقدان الوصول إلى التطبيق' : 'Loss of access to the app'}
              </Text>
              <Text style={styles.warningItem}>
                • {isRTL ? 'لا يمكن التراجع عن هذا الإجراء' : 'This action cannot be undone'}
              </Text>
            </View>
          </View>

          {/* Data Retention Notice */}
          <View style={styles.infoBox}>
            <Text style={styles.infoTitle}>
              {isRTL ? 'سياسة الاحتفاظ بالبيانات' : 'Data Retention Policy'}
            </Text>
            <Text style={styles.infoText}>
              {isRTL
                ? 'قد نحتفظ ببعض البيانات لمدة تصل إلى 30 يوماً لأغراض قانونية ومحاسبية. بعد ذلك، سيتم حذف جميع بياناتك نهائياً.'
                : 'We may retain some data for up to 30 days for legal and accounting purposes. After that, all your data will be permanently deleted.'}
            </Text>
          </View>

          {/* Confirmation Input */}
          <View style={styles.confirmSection}>
            <Text style={styles.confirmLabel}>
              {isRTL
                ? 'للتأكيد، اكتب النص التالي:'
                : 'To confirm, type the following text:'}
            </Text>
            <Text style={styles.confirmTextExample}>
              {isRTL ? 'حذف حسابي' : 'DELETE MY ACCOUNT'}
            </Text>
            <TextInput
              style={styles.input}
              value={confirmText}
              onChangeText={setConfirmText}
              placeholder={isRTL ? 'اكتب هنا...' : 'Type here...'}
              placeholderTextColor={COLORS.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          {/* Delete Button */}
          <TouchableOpacity
            style={[
              styles.deleteButton,
              loading && styles.deleteButtonDisabled,
            ]}
            onPress={handleDeleteAccount}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <MaterialIcons name="delete-forever" size={24} color="#FFFFFF" />
                <Text style={styles.deleteButtonText}>
                  {isRTL ? 'حذف حسابي نهائياً' : 'Delete My Account Permanently'}
                </Text>
              </>
            )}
          </TouchableOpacity>

          {/* Cancel Button */}
          <TouchableOpacity
            style={styles.cancelButton}
            onPress={() => router.back()}
            disabled={loading}
          >
            <Text style={styles.cancelButtonText}>
              {isRTL ? 'إلغاء' : 'Cancel'}
            </Text>
          </TouchableOpacity>

          {/* Contact Support */}
          <View style={styles.supportSection}>
            <Text style={styles.supportText}>
              {isRTL
                ? 'هل تواجه مشكلة؟ تواصل معنا:'
                : 'Having issues? Contact us:'}
            </Text>
            <Text style={styles.supportEmail}>{contact.email}</Text>
            <Text style={styles.supportPhone}>{contact.phone}</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const makeStyles = (COLORS: Colors, isRTL: boolean) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    padding: 20,
    paddingBottom: 40,
  },
  iconContainer: {
    alignSelf: 'center',
    alignItems: 'center',
    justifyContent: 'center',
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: COLORS.errorSoft,
    marginBottom: 20,
  },
  header: {
    paddingHorizontal: 20,
  },
  warningBox: {
    backgroundColor: COLORS.errorSoft,
    borderRadius: 14,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.error,
  },
  warningTitle: {
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.error,
    marginBottom: 8,
  },
  warningText: {
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
    fontSize: 16,
    color: COLORS.text,
    marginBottom: 8,
    fontWeight: '600',
  },
  warningList: {
    marginTop: 8,
  },
  warningItem: {
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
    fontSize: 14,
    color: COLORS.text,
    marginBottom: 4,
    lineHeight: 20,
  },
  infoBox: {
    backgroundColor: COLORS.infoSoft,
    borderRadius: 14,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: COLORS.info,
  },
  infoTitle: {
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.text,
    marginBottom: 8,
  },
  infoText: {
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
    fontSize: 14,
    color: COLORS.text,
    lineHeight: 20,
  },
  confirmSection: {
    marginBottom: 20,
  },
  confirmLabel: {
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
    fontSize: 16,
    color: COLORS.text,
    marginBottom: 8,
    fontWeight: '600',
  },
  confirmTextExample: {
    fontSize: 18,
    fontWeight: '700',
    color: COLORS.error,
    textAlign: 'center',
    marginBottom: 12,
    padding: 12,
    backgroundColor: COLORS.errorSoft,
    borderRadius: 8,
  },
  input: {
    textAlign: isRTL ? 'right' : 'left',
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    fontSize: 16,
    color: COLORS.text,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  deleteButton: {
    backgroundColor: COLORS.errorSolid,
    borderRadius: 14,
    padding: 16,
    flexDirection: isRTL ? 'row-reverse' : 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  deleteButtonDisabled: {
    opacity: 0.6,
  },
  deleteButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginLeft: 8,
  },
  cancelButton: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 16,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 20,
  },
  cancelButtonText: {
    color: COLORS.text,
    fontSize: 16,
    fontWeight: '600',
  },
  supportSection: {
    alignItems: 'center',
    marginTop: 20,
    padding: 16,
    backgroundColor: COLORS.card,
    borderRadius: 14,
  },
  supportText: {
    fontSize: 14,
    color: COLORS.textSecondary,
    marginBottom: 8,
  },
  supportEmail: {
    fontSize: 16,
    color: COLORS.primary,
    fontWeight: '600',
    marginBottom: 4,
  },
  supportPhone: {
    fontSize: 16,
    color: COLORS.primary,
    fontWeight: '600',
  },
});
