import { formatAppDate, formatAppDateOnly, formatAppTimeOnly } from '../lib/formatDate';

const DATE = new Date(2026, 5, 18, 11, 20);

test('formats date and time in both languages', () => {
  expect(formatAppDate(DATE, false)).toBe('18 June, 2026 - 11:20 AM');
  expect(formatAppDate(DATE, true)).toBe('18 يونيو، 2026 - 11:20 ص');
});

// Hermes on iOS loses the time parts when date and time are requested together,
// which Node does not reproduce, so pin the split itself.
test('never asks Intl for date and time in one call', () => {
  const spy = jest.spyOn(Intl, 'DateTimeFormat');
  formatAppDate(DATE, false);
  const mixed = spy.mock.calls.filter(([, o]) => o?.day && o?.hour);
  spy.mockRestore();
  expect(mixed).toHaveLength(0);
});

test('returns an empty string for missing or invalid input', () => {
  expect(formatAppDate(null)).toBe('');
  expect(formatAppDateOnly('nope')).toBe('');
  expect(formatAppTimeOnly(undefined)).toBe('');
});
