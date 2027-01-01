import React, { useCallback, useEffect, useState } from 'react';
import { SafeAreaView, ScrollView, StatusBar, View } from 'react-native';
import { useApp } from '../contexts/AppContext';
import { useIsAdmin } from '../hooks/useAdminGuard';
import { getColors } from '../constants/theme';
import { PRIVACY } from '../constants/privacyText';
import { TERMS } from '../constants/termsText';
import { ADMIN_GUTTER, AdminEmptyState, AdminFilterChips, AdminScreenHeader } from '../components/admin/AdminUI';
import ContactEditor from '../components/admin/content/ContactEditor';
import DeviceTypesEditor from '../components/admin/content/DeviceTypesEditor';
import FaqEditor from '../components/admin/content/FaqEditor';
import LegalEditor from '../components/admin/content/LegalEditor';
import { CONTENT_KEYS, listDeviceTypes, readContent } from '../services/appContentService';
import type { DeviceTypeRow } from '../utils/appContent';
import { logger } from '../utils/logger';
import GearLoader from '../components/GearLoader';
import ErrorState from '../components/ErrorState';

type Section = 'contact' | 'faqs' | 'devices' | 'terms' | 'privacy';
const SECTIONS: { key: Section; ar: string; en: string }[] = [
  { key: 'contact', ar: 'بيانات التواصل', en: 'Contact details' },
  { key: 'faqs', ar: 'الأسئلة الشائعة', en: 'Help questions' },
  { key: 'devices', ar: 'أنواع الأجهزة', en: 'Device types' },
  { key: 'terms', ar: 'الشروط والأحكام', en: 'Terms' },
  { key: 'privacy', ar: 'سياسة الخصوصية', en: 'Privacy policy' },
];

interface Loaded {
  section: Section;
  value: unknown;
}

/** Texts and choices inside the customer app that change without an app update. */
export default function AdminContentScreen() {
  const { language, isDark } = useApp();
  const C = getColors(isDark);
  const isRTL = language === 'ar';
  const { isAdmin, checking } = useIsAdmin();
  const [section, setSection] = useState<Section>('contact');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  // An editor never opens on a failed read: saving would overwrite what is there.
  const load = useCallback(async (target: Section): Promise<Loaded> => {
    if (target === 'contact') return { section: target, value: await readContent(CONTENT_KEYS.contact) };
    if (target === 'faqs') return { section: target, value: await readContent(CONTENT_KEYS.faqs) };
    if (target === 'devices') return { section: target, value: await listDeviceTypes() };
    return { section: target, value: null };
  }, []);

  const open = useCallback((target: Section, isOn: () => boolean) => {
    setHasFailed(false);
    setLoaded(null);
    load(target)
      .then((next) => isOn() && setLoaded(next))
      .catch((e) => {
        logger.warn('admin content failed to load', e);
        if (isOn()) setHasFailed(true);
      });
  }, [load]);

  useEffect(() => {
    if (!isAdmin) return;
    let isCurrent = true;
    open(section, () => isCurrent);
    return () => { isCurrent = false; };
  }, [isAdmin, section, open]);

  const renderEditor = () => {
    if (hasFailed) return <ErrorState onRetry={() => open(section, () => true)} />;
    if (!loaded || loaded.section !== section) return <GearLoader size={48} style={{ marginTop: 40 }} />;
    if (section === 'contact') return <ContactEditor saved={loaded.value} />;
    if (section === 'faqs') return <FaqEditor saved={loaded.value} />;
    if (section === 'devices') return <DeviceTypesEditor saved={loaded.value as DeviceTypeRow[]} />;
    return <LegalEditor key={section} doc={section} builtIn={section === 'terms' ? TERMS : PRIVACY} />;
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.background }}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
      <AdminScreenHeader
        title={isRTL ? 'محتوى التطبيق' : 'App content'}
        subtitle={isRTL ? 'يظهر التعديل للمستخدمين خلال دقائق' : 'Changes reach users within minutes'}
      />
      {!isAdmin ? (
        checking ? (
          <GearLoader size={48} style={{ marginTop: 40 }} />
        ) : (
          <AdminEmptyState variant="error" icon="shield-alert-outline" title={isRTL ? 'غير مصرّح' : 'Unauthorized'} body={isRTL ? 'للأدمن فقط' : 'Admins only'} />
        )
      ) : (
        <>
          <AdminFilterChips<Section> filters={SECTIONS} value={section} onChange={setSection} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: ADMIN_GUTTER, paddingBottom: 48 }}>
            <View style={{ width: '100%', maxWidth: 860, alignSelf: 'center' }}>{renderEditor()}</View>
          </ScrollView>
        </>
      )}
    </SafeAreaView>
  );
}
