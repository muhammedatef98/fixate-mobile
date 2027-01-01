import { changedValues, missingField, toNumber, type AdminFormField } from '../utils/adminForm';
import {
  DEFAULT_CONTACT, mergeContact, mergeDeviceTypes, mergeFaqs, parseFaqOverrides, type DeviceTypeOption,
} from '../utils/appContent';
import { auditChanges } from '../utils/auditEntry';
import { audienceLabel } from '../utils/audiences';
import { getFriendlyError } from '../utils/errorMessages';
import { isoToKsaInput, ksaInputToIso } from '../utils/ksaTime';
import { FAQS, type Faq } from '../constants/faqs';
import { TERMS } from '../constants/termsText';
import { PRIVACY } from '../constants/privacyText';

describe('admin form values', () => {
  const fields: AdminFormField[] = [
    { key: 'price', label: 'السعر', kind: 'number', isRequired: true, initial: '100' },
    { key: 'note', label: 'ملاحظة', kind: 'text', initial: 'قديم' },
  ];

  test('reads Arabic digits, separators and minus signs', () => {
    expect(toNumber('١٬٢٥٠٫٥')).toBe(1250.5);
    expect(toNumber('-50')).toBe(-50);
    expect(toNumber('')).toBeNaN();
    expect(toNumber('12x')).toBeNaN();
  });

  test('names the first problem and accepts a correct form', () => {
    expect(missingField(fields, { price: ' ' }, true)).toContain('السعر');
    expect(missingField(fields, { price: 'abc' }, false)).toContain('number');
    expect(missingField(fields, { price: '٩٠' }, true)).toBeNull();
  });

  test('sends only what changed', () => {
    expect(changedValues(fields, { price: '100', note: 'قديم' })).toEqual({});
    expect(changedValues(fields, { price: '٩٠', note: '' })).toEqual({ price: 90, note: null });
  });
});

describe('appointment typed in Saudi time', () => {
  test('goes to the server in UTC and back unchanged', () => {
    expect(ksaInputToIso('2027-01-31 01:30')).toBe('2027-01-30T22:30:00.000Z');
    expect(isoToKsaInput('2027-01-30T22:30:00.000Z')).toBe('2027-01-31 01:30');
    expect(isoToKsaInput(null)).toBe('');
  });
  test('refuses anything unclear', () => {
    expect(() => ksaInputToIso('31/1/2027')).toThrow('invalid_date');
    expect(() => ksaInputToIso('2027-01-31')).toThrow('invalid_date');
  });
});

describe('app content', () => {
  const builtIn: Faq[] = [
    { id: 'a', cat: 'general', q_ar: 'س', q_en: 'Q', a_ar: 'ج', a_en: 'A', keywords: ['k'] },
    { id: 'b', cat: 'orders', q_ar: 'س٢', q_en: 'Q2', a_ar: 'ج٢', a_en: 'A2', keywords: [] },
  ];

  test('falls back to the built-in contact details', () => {
    expect(mergeContact(null)).toEqual(DEFAULT_CONTACT);
    expect(mergeContact({ phone: ' ', email: 'x@y.sa' })).toEqual({ ...DEFAULT_CONTACT, email: 'x@y.sa' });
  });

  test('edits, hides and adds questions without losing the rest', () => {
    const merged = mergeFaqs(builtIn, parseFaqOverrides({
      a: { a_ar: 'جديد' }, b: { isHidden: true }, mine: { q_ar: 'سؤالي', a_ar: 'جوابي' }, broken: 'x', empty: { q_ar: '' },
    }));
    expect(merged.map((f) => f.id)).toEqual(['a', 'b', 'mine']);
    expect(merged[0]).toMatchObject({ q_ar: 'س', a_ar: 'جديد', keywords: ['k'], isHidden: false });
    expect(merged[1].isHidden).toBe(true);
    expect(merged[2]).toMatchObject({ q_en: 'سؤالي', keywords: [], isCustom: true });
    expect(mergeFaqs(builtIn, parseFaqOverrides('bad'))).toHaveLength(2);
  });

  test('device types take name, order and availability, and ignore unknown codes', () => {
    const types: DeviceTypeOption[] = [
      { id: 'phone', name: 'جوال', nameEn: 'Phone', icon: 'p', available: true },
      { id: 'tv', name: 'تلفاز', nameEn: 'TV', icon: 't', available: false },
    ];
    const merged = mergeDeviceTypes(types, [
      { id: '1', code: 'tv', name_ar: 'شاشة', name_en: 'TV', enabled: true, sort_order: 1 },
      { id: '2', code: 'phone', name_ar: 'جوال', name_en: 'Phone', enabled: false, sort_order: 2 },
      { id: '3', code: 'drone', name_ar: 'درون', name_en: 'Drone', enabled: true, sort_order: 0 },
    ]);
    expect(merged.map((d) => [d.id, d.name, d.available])).toEqual([['tv', 'شاشة', true], ['phone', 'جوال', false]]);
  });

  test('the moved texts are all there', () => {
    expect(new Set(FAQS.map((f) => f.id)).size).toBe(FAQS.length);
    expect(FAQS.length).toBeGreaterThan(50);
    [TERMS.ar, TERMS.en, PRIVACY.ar, PRIVACY.en].forEach((text) => expect(text.length).toBeGreaterThan(500));
  });
});

test('audiences have names, couriers included', () => {
  expect(audienceLabel('couriers', true)).toBe('المناديب');
  expect(audienceLabel('other', true)).toBe('other');
});

test('server refusals are explained, also before the update is live', () => {
  expect(getFriendlyError(new Error('technician_holds_cash'), 'ar')).toContain('نقدي');
  expect(getFriendlyError({ code: 'PGRST202', message: 'Could not find the function public.admin_set_order_status' }, 'ar')).toContain('آخر تحديث');
});

test('a long text is cut in the change log', () => {
  const [line] = auditChanges({ changed: { value: ['قصير', 'ن'.repeat(5000)] } } as any, true);
  expect(line).toContain('قصير');
  expect(line).toContain('…');
  expect(line.length).toBeLessThan(200);
});
