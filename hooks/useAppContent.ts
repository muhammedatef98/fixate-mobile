import { useEffect, useMemo, useState } from 'react';
import { FAQS, type Faq } from '../constants/faqs';
import { CONTENT_KEYS, getContent, listDeviceTypes, type LegalDoc } from '../services/appContentService';
import {
  mergeContact, mergeDeviceTypes, mergeFaqs, parseFaqOverrides, type ContactDetails, type DeviceTypeOption,
} from '../utils/appContent';
import { logger } from '../utils/logger';

/** Null until the admin's version arrives, so screens start on the built-in text. */
const useContent = (key: string): unknown => {
  const [value, setValue] = useState<unknown>(null);
  useEffect(() => {
    let isOn = true;
    setValue(null);
    void getContent(key).then((v) => isOn && setValue(v));
    return () => { isOn = false; };
  }, [key]);
  return value;
};

export const useContactDetails = (): ContactDetails => {
  const saved = useContent(CONTENT_KEYS.contact);
  return useMemo(() => mergeContact(saved), [saved]);
};

export const useLegalText = (doc: LegalDoc, builtIn: { ar: string; en: string }, language: 'ar' | 'en'): string => {
  const saved = useContent(CONTENT_KEYS.legal(doc, language));
  return typeof saved === 'string' && saved.trim() ? saved : builtIn[language];
};

export const useFaqs = (): Faq[] => {
  const saved = useContent(CONTENT_KEYS.faqs);
  return useMemo(() => mergeFaqs(FAQS, parseFaqOverrides(saved)).filter((f) => !f.isHidden), [saved]);
};

export const useDeviceTypes = (builtIn: readonly DeviceTypeOption[]): DeviceTypeOption[] => {
  const [types, setTypes] = useState<DeviceTypeOption[]>([...builtIn]);
  useEffect(() => {
    let isOn = true;
    listDeviceTypes()
      .then((rows) => isOn && setTypes(mergeDeviceTypes(builtIn, rows)))
      .catch((e) => logger.warn('device types unavailable, using the built-in list', e));
    return () => { isOn = false; };
  }, [builtIn]);
  return types;
};
