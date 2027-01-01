import { buildInvoiceHtml, formatInvoiceDate } from '../services/invoicePdf';

jest.mock('../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));
jest.mock('expo-print', () => ({}));
jest.mock('expo-sharing', () => ({}));
jest.mock('../services/invoiceService', () => ({ getInvoiceSettings: jest.fn() }));

describe('formatInvoiceDate', () => {
  // 22:30 UTC is already the next day in Riyadh.
  const LATE_EVENING_UTC = '2026-07-16T22:30:00Z';

  test('uses Arabic months and the Riyadh day on Arabic documents', () => {
    expect(formatInvoiceDate(LATE_EVENING_UTC, true)).toBe('17 يوليو، 2026');
  });
  test('keeps the English format on English documents', () => {
    expect(formatInvoiceDate(LATE_EVENING_UTC)).toBe('17 Jul 2026');
  });
  test('returns the input when it is not a date', () => {
    expect(formatInvoiceDate('not-a-date', true)).toBe('not-a-date');
  });
});

describe('buildInvoiceHtml', () => {
  const invoice = {
    line_items: [], issued_at: '2026-07-19T12:00:00Z', vat_rate: 0.15, currency: 'SAR',
    customer_name: 'Test', customer_phone: '+966500000000', zatca_tlv: null,
  };
  const build = (customer_email: string | null) =>
    buildInvoiceHtml({ ...invoice, customer_email } as any, {} as any, true);

  test('hides the internal address of phone sign-ups', async () => {
    expect(await build('966500000000@phone.fixate.local')).not.toContain('fixate.local');
  });
  test('prints a real email', async () => {
    expect(await build('a@example.com')).toContain('a@example.com');
  });
});
