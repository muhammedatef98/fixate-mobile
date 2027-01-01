import { formatInvoiceDate } from '../services/invoicePdf';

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
