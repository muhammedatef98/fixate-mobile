import type { Faq } from '../constants/faqs';

export interface ContactDetails {
  phone: string;
  whatsapp: string;
  email: string;
  hoursAr: string;
  hoursEn: string;
  locationAr: string;
  locationEn: string;
}

/** Built-in details; the admin area can replace any of them. */
export const DEFAULT_CONTACT: ContactDetails = {
  phone: '0548940042',
  whatsapp: '966548940042',
  email: 'support@fixate.site',
  hoursAr: 'السبت - الخميس: 9 صباحاً - 9 مساءً',
  hoursEn: 'Saturday - Thursday: 9 AM - 9 PM',
  locationAr: 'القطيف، المنطقة الشرقية، المملكة العربية السعودية',
  locationEn: 'Al-Qatif, Eastern Province, Saudi Arabia',
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** Saved details over the built-in ones; an empty field keeps the built-in text. */
export const mergeContact = (saved: unknown): ContactDetails =>
  isObject(saved)
    ? (Object.fromEntries(
        Object.entries(DEFAULT_CONTACT).map(([k, v]) => [k, filled(saved[k]) ? (saved[k] as string).trim() : v])
      ) as unknown as ContactDetails)
    : DEFAULT_CONTACT;

/** What the admin area stores for one question: changed fields, or a new question. */
export type FaqOverride = Partial<Omit<Faq, 'id'>> & { isHidden?: boolean };
export type FaqOverrides = Record<string, FaqOverride>;
export type ManagedFaq = Faq & { isHidden: boolean; isCustom: boolean };

export const parseFaqOverrides = (saved: unknown): FaqOverrides =>
  isObject(saved) ? (Object.fromEntries(Object.entries(saved).filter(([, v]) => isObject(v))) as FaqOverrides) : {};

/** Built-in questions with the admin's changes, then the questions they added. */
export const mergeFaqs = (builtIn: readonly Faq[], overrides: FaqOverrides): ManagedFaq[] => {
  const ids = new Set(builtIn.map((f) => f.id));
  const added = Object.entries(overrides).flatMap(([id, o]): ManagedFaq[] =>
    ids.has(id) || !filled(o.q_ar) || !filled(o.a_ar)
      ? []
      : [{
          id,
          cat: o.cat ?? 'general',
          q_ar: o.q_ar,
          a_ar: o.a_ar,
          // A question written in Arabic only still shows in the English app.
          q_en: filled(o.q_en) ? o.q_en : o.q_ar,
          a_en: filled(o.a_en) ? o.a_en : o.a_ar,
          keywords: Array.isArray(o.keywords) ? o.keywords : [],
          isHidden: o.isHidden === true,
          isCustom: true,
        }]
  );
  return [
    ...builtIn.map((f) => ({ ...f, ...overrides[f.id], id: f.id, isHidden: overrides[f.id]?.isHidden === true, isCustom: false })),
    ...added,
  ];
};

export interface DeviceTypeOption {
  id: string;
  name: string;
  nameEn: string;
  icon: string;
  available: boolean;
}

export interface DeviceTypeRow {
  id: string;
  code: string;
  name_ar: string;
  name_en: string;
  enabled: boolean;
  sort_order: number;
}

/** Names, order and availability from the admin area; unknown codes are ignored. */
export const mergeDeviceTypes = (builtIn: readonly DeviceTypeOption[], saved: readonly DeviceTypeRow[]): DeviceTypeOption[] => {
  const byCode = new Map(saved.map((r) => [r.code, r]));
  const rank = (d: DeviceTypeOption, i: number) => byCode.get(d.id)?.sort_order ?? 1000 + i;
  return builtIn
    .map((d, i) => ({ d, rank: rank(d, i) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ d }) => {
      const r = byCode.get(d.id);
      return r ? { ...d, name: r.name_ar || d.name, nameEn: r.name_en || d.nameEn, available: r.enabled } : d;
    });
};
