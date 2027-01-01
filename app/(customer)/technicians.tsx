import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  RefreshControl,
} from 'react-native';
import { useRouter } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { getColors, getShadows, SPACING, BORDER_RADIUS } from '../../constants/theme';
import { useApp } from '../../contexts/AppContext';
import { translations } from '../../constants/translations';
import { getAvailableTechnicians } from '../../services/technicianService';
import NeuCard from '../../components/NeuCard';
import BottomNav from '../../components/BottomNav';
import { logger } from '../../utils/logger';
import Avatar from '../../components/Avatar';
import GearLoader from '../../components/GearLoader';
import ScreenHeader from '../../components/ui/ScreenHeader';
import { specialtyLabel } from '../../utils/specialtyLabel';
import { EmptyState } from '../../components/ui/EmptyState';
import ErrorState from '../../components/ErrorState';

export default function TechniciansScreen() {
  const router = useRouter();
  const { language, isDark } = useApp();
  const COLORS = getColors(isDark);
  const SHADOWS = getShadows(isDark);
  const t = translations[language];
  const isRTL = language === 'ar';

  const [techniciansList, setTechniciansList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    loadTechnicians();
  }, []);

  const loadTechnicians = async () => {
    try {
      setLoading(true);
      const data = await getAvailableTechnicians();
      setTechniciansList(data || []);
      setLoadFailed(false);
    } catch (error) {
      logger.warn('Error loading technicians:', error);
      setLoadFailed(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadTechnicians();
  };

  const styles = createStyles(COLORS, SHADOWS, isRTL);

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={COLORS.background} />
      
      {/* Header */}
      <ScreenHeader
        title={language === 'ar' ? 'الفنيون المتاحون' : 'Available Technicians'}
        onBack={() => router.back()}
      />

      {loading ? (
        <View style={styles.loadingContainer}>
          <GearLoader size={48} />
        </View>
      ) : loadFailed && techniciansList.length === 0 ? (
        <ErrorState onRetry={loadTechnicians} />
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[COLORS.primary]} />
          }
        >
          {techniciansList.length === 0 ? (
            <EmptyState
              icon="account-hard-hat-outline"
              title={isRTL ? 'لا يوجد فنيون متاحون حالياً' : 'No technicians available'}
              description={isRTL ? 'يرجى المحاولة لاحقاً' : 'Please try again later'}
            />
          ) : (
            techniciansList.map((tech) => (
              <NeuCard key={tech.user_id} style={styles.techCard}>
                <View style={styles.techHeader}>
                  <View style={styles.avatarContainer}>
                    <Avatar
                      name={tech.full_name}
                      uri={tech.avatar_url}
                      size={60}
                    />
                    {tech.available && <View style={styles.availableBadge} />}
                  </View>
                  
                  <View style={styles.techInfo}>
                    <Text style={styles.techName}>{tech.full_name || (isRTL ? 'فني' : 'Technician')}</Text>
                    <View style={styles.ratingContainer}>
                      <MaterialIcons name="star" size={16} color="#F59E0B" />
                      <Text style={styles.rating}>
                        {tech.rating ? tech.rating.toFixed(1) : isRTL ? 'جديد' : 'New'}
                      </Text>
                      {!!tech.total_jobs && (
                        <Text style={styles.jobsCount}>
                          ({tech.total_jobs} {isRTL ? 'عمل' : 'jobs'})
                        </Text>
                      )}
                    </View>
                    {tech.city && (
                      <View style={styles.locationRow}>
                        <MaterialIcons name="location-on" size={14} color={COLORS.textSecondary} />
                        <Text style={styles.location}>{tech.city}</Text>
                      </View>
                    )}
                  </View>
                </View>

                {tech.specialization && tech.specialization.length > 0 && (
                  <View style={styles.specializationContainer}>
                    <Text style={styles.specializationTitle}>
                      {language === 'ar' ? 'التخصصات:' : 'Specializations:'}
                    </Text>
                    <View style={styles.specializationTags}>
                      {tech.specialization.map((spec: string, index: number) => (
                        <View key={index} style={styles.tag}>
                          <Text style={styles.tagText}>{specialtyLabel(spec, isRTL)}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                )}

                <TouchableOpacity 
                  style={[styles.contactButton, SHADOWS.neuInset]}
                  accessibilityRole="button"
                  onPress={() => router.push('/request')}
                >
                  <MaterialIcons name="build" size={20} color="#FFFFFF" />
                  <Text style={styles.contactButtonText}>
                    {isRTL ? 'اطلب صيانة' : 'Request a repair'}
                  </Text>
                </TouchableOpacity>
              </NeuCard>
            ))
          )}

          <View style={{ height: 100 }} />
        </ScrollView>
      )}

      <BottomNav currentRoute="/(customer)/technicians" />
    </SafeAreaView>
  );
}

function createStyles(COLORS: any, SHADOWS: any, isRTL: boolean) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: COLORS.background,
    },
    loadingContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    scrollContent: {
      paddingHorizontal: SPACING.lg,
    },
    techCard: {
      marginBottom: SPACING.md,
      padding: SPACING.lg,
    },
    techHeader: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      marginBottom: SPACING.md,
      gap: SPACING.md,
    },
    avatarContainer: {
      position: 'relative',
    },
    availableBadge: {
      position: 'absolute',
      bottom: 0,
      right: 0,
      width: 16,
      height: 16,
      borderRadius: 8,
      backgroundColor: '#10B981',
      borderWidth: 2,
      borderColor: COLORS.background,
    },
    techInfo: {
      flex: 1,
      justifyContent: 'center',
    },
    techName: {
      fontSize: 18,
      fontWeight: '700',
      color: COLORS.text,
      marginBottom: 4,
      textAlign: isRTL ? 'right' : 'left',
    },
    ratingContainer: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      marginBottom: 4,
      gap: 4,
    },
    rating: {
      fontSize: 14,
      fontWeight: '600',
      color: COLORS.text,
    },
    jobsCount: {
      fontSize: 12,
      color: COLORS.textSecondary,
    },
    locationRow: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      gap: 3,
    },
    location: {
      fontSize: 12,
      color: COLORS.textSecondary,
    },
    specializationContainer: {
      marginBottom: SPACING.md,
    },
    specializationTitle: {
      fontSize: 12,
      fontWeight: '600',
      color: COLORS.textSecondary,
      marginBottom: SPACING.sm,
      textAlign: isRTL ? 'right' : 'left',
    },
    specializationTags: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      flexWrap: 'wrap',
      gap: SPACING.sm,
    },
    tag: {
      paddingHorizontal: SPACING.md,
      paddingVertical: SPACING.xs,
      backgroundColor: COLORS.primaryLight,
      borderRadius: BORDER_RADIUS.md,
    },
    tagText: {
      fontSize: 12,
      fontWeight: '600',
      color: COLORS.primary,
    },
    contactButton: {
      flexDirection: isRTL ? 'row-reverse' : 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: SPACING.md,
      backgroundColor: COLORS.primary,
      borderRadius: BORDER_RADIUS.lg,
      gap: SPACING.sm,
    },
    contactButtonText: {
      fontSize: 16,
      fontWeight: '600',
      color: '#FFFFFF',
    },
  });
}
