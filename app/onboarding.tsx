import React, { useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { getColors, SPACING } from '../constants/theme';
import { MaterialIcons } from '@expo/vector-icons';
import { Button } from '../components/ui/Button';
import LanguageToggle from '../components/ui/LanguageToggle';
import { useApp } from '../contexts/AppContext';
import { markOnboardingSeen } from '../utils/onboardingPreference';
import { offsetToPage, pageToOffset } from '../utils/pagerOffset';
import { LinearGradient } from 'expo-linear-gradient';

interface Slide {
  id: string;
  icon: React.ComponentProps<typeof MaterialIcons>['name'];
  title: string;
  titleEn: string;
  subtitle?: string;
  subtitleEn?: string;
  steps?: string[];
  stepsEn?: string[];
}

const SLIDES: Slide[] = [
  {
    id: 'welcome',
    icon: 'home-repair-service',
    title: 'صيانة أجهزتك\nأسهل مع Fixate',
    titleEn: 'Device repair,\nmade easy',
    subtitle: 'فني محترف لجوالك أو لابتوبك أو أي جهاز إلكتروني،\nيصلك أينما كنت.',
    subtitleEn: 'A professional technician for your phone, laptop or any device, wherever you are.',
  },
  {
    id: 'how',
    icon: 'checklist-rtl',
    title: 'كيف يعمل التطبيق؟',
    titleEn: 'How does it work?',
    steps: ['اختر جهازك واشرح المشكلة', 'تصلك عروض أسعار من الفنيين القريبين', 'اقبل العرض الأنسب ليبدأ الإصلاح'],
    stepsEn: ['Pick your device and describe the issue', 'Nearby technicians send you offers', 'Accept the best one and the repair begins'],
  },
  {
    id: 'track',
    icon: 'location-on',
    title: 'تابع طلبك\nخطوة بخطوة',
    titleEn: 'Follow your order\nstep by step',
    subtitle: 'شاهد المندوب على الخريطة،\nويصلك إشعار عند كل تحديث.',
    subtitleEn: 'See the courier on the map and get a notification at every update.',
  },
  {
    id: 'price',
    icon: 'verified',
    title: 'سعر واضح وضمان',
    titleEn: 'Clear price, real warranty',
    subtitle: 'تتفق على السعر قبل الإصلاح،\nومعك ضمان بعد التسليم.',
    subtitleEn: 'You agree the price before the repair, and get a warranty after it.',
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { width, height } = useWindowDimensions();
  const { language, isDark } = useApp();
  const isRTL = language === 'ar';
  const COLORS = getColors(isDark);
  const styles = makeStyles(COLORS, isRTL);
  const [currentIndex, setCurrentIndex] = useState(0);
  const pagerRef = useRef<ScrollView>(null);
  const isLast = currentIndex === SLIDES.length - 1;

  // Pages are laid out left to right in both languages, so Arabic renders them
  // in reverse. See utils/pagerOffset.
  const pages = isRTL ? [...SLIDES].reverse() : SLIDES;
  const offsetFor = (page: number) => pageToOffset(page, SLIDES.length, width, isRTL);

  // Where the pager opens. Fixed until it is remounted: letting it follow
  // currentIndex would move the pager a second time on every "Next".
  const startOffset = useMemo(
    () => ({ x: pageToOffset(currentIndex, SLIDES.length, width, isRTL), y: 0 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isRTL, width],
  );

  // Persist the "seen" flag before leaving so onboarding never shows again,
  // then hand off to role-selection. markOnboardingSeen never throws; we
  // proceed regardless (worst case the intro reappears next cold launch).
  const finishOnboarding = async () => {
    await markOnboardingSeen();
    router.replace('/role-selection');
  };

  const handleNext = () => {
    if (isLast) {
      void finishOnboarding();
      return;
    }
    const next = currentIndex + 1;
    setCurrentIndex(next);
    pagerRef.current?.scrollTo({ x: offsetFor(next), animated: true });
  };

  const handleSkip = () => {
    void finishOnboarding();
  };

  const renderSlide = (slide: Slide) => {
    const steps = isRTL ? slide.steps : slide.stepsEn;
    const subtitle = isRTL ? slide.subtitle : slide.subtitleEn;
    return (
      <View key={slide.id} style={[styles.slide, { width }]}>
        <View style={[styles.imageContainer, { height: height * 0.36 }]}>
          <View style={styles.iconRing}>
            <LinearGradient
              colors={[COLORS.gradientStart, COLORS.gradientEnd]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.iconCircle}
            >
              <MaterialIcons name={slide.icon} size={68} color={COLORS.primaryForeground} />
            </LinearGradient>
          </View>
        </View>
        <Text style={styles.title} accessibilityRole="header">{isRTL ? slide.title : slide.titleEn}</Text>
        {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
        {!!steps && (
          <View style={styles.steps}>
            {steps.map((step, index) => (
              <View key={step} style={styles.step}>
                <View style={styles.stepNumber}>
                  <Text style={styles.stepNumberText}>{index + 1}</Text>
                </View>
                <Text style={styles.stepText}>{step}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={handleSkip} hitSlop={12} accessibilityRole="button">
          <Text style={styles.skipText}>{isRTL ? 'تخطي' : 'Skip'}</Text>
        </TouchableOpacity>
        <LanguageToggle />
      </View>

      <ScrollView
        // Remounted when the language flips, because the page order flips too.
        key={`${language}-${width}`}
        ref={pagerRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        contentOffset={startOffset}
        onMomentumScrollEnd={(e) =>
          setCurrentIndex(offsetToPage(e.nativeEvent.contentOffset.x, SLIDES.length, width, isRTL))
        }
        style={styles.pager}
      >
        {pages.map(renderSlide)}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.pagination}>
          {SLIDES.map((slide, index) => (
            <View key={slide.id} style={[styles.dot, currentIndex === index && styles.activeDot]} />
          ))}
        </View>
        <Button
          title={isLast ? (isRTL ? 'ابدأ الآن' : 'Get started') : (isRTL ? 'التالي' : 'Next')}
          onPress={handleNext}
          size="large"
          fullWidth
        />
      </View>
    </SafeAreaView>
  );
}

const makeStyles = (COLORS: ReturnType<typeof getColors>, isRTL: boolean) => StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.background },
  header: {
    flexDirection: isRTL ? 'row' : 'row-reverse',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    minHeight: 56,
  },
  skipText: { fontSize: 16, color: COLORS.textSecondary, fontWeight: '600' },
  pager: { direction: 'ltr' },
  slide: { alignItems: 'center', paddingHorizontal: SPACING.lg },
  imageContainer: { justifyContent: 'center', alignItems: 'center' },
  iconRing: {
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: COLORS.primarySoft,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconCircle: { width: 152, height: 152, borderRadius: 48, justifyContent: 'center', alignItems: 'center' },
  title: { fontSize: 30, lineHeight: 46, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  subtitle: {
    fontSize: 16,
    lineHeight: 28,
    color: COLORS.textSecondary,
    textAlign: 'center',
    writingDirection: isRTL ? 'rtl' : 'ltr',
    marginTop: SPACING.sm,
    maxWidth: 340,
  },
  steps: { alignSelf: 'stretch', gap: 12, marginTop: SPACING.md },
  step: { flexDirection: isRTL ? 'row-reverse' : 'row', alignItems: 'center', gap: 12 },
  stepNumber: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumberText: { fontSize: 14, fontWeight: '700', color: COLORS.primary },
  stepText: {
    flex: 1,
    fontSize: 16,
    lineHeight: 26,
    color: COLORS.text,
    textAlign: isRTL ? 'right' : 'left',
    writingDirection: isRTL ? 'rtl' : 'ltr',
  },
  footer: { paddingHorizontal: SPACING.md, paddingTop: SPACING.md, paddingBottom: SPACING.lg },
  pagination: { flexDirection: isRTL ? 'row-reverse' : 'row', justifyContent: 'center', gap: 8, marginBottom: SPACING.lg },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.border },
  activeDot: { width: 24, backgroundColor: COLORS.primary },
});
