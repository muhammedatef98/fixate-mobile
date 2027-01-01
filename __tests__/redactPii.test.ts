import { readFileSync } from 'fs';
import { join } from 'path';
import { redactPii } from '../utils/redactPii';

describe('redactPii', () => {
  test.each([
    ['my mail is a.b@mail.com ok', 'my mail is [email] ok'],
    ['call 0501234567 now', 'call [phone] now'],
    ['رقمي ٠٥٠١٢٣٤٥٦٧', 'رقمي [phone]'],
    ['+966 50 123 4567', '[phone]'],
    ['00966501234567', '[phone]'],
    ['هويتي 1012345678', 'هويتي [id]'],
    ['SA03 8000 0000 6080 1016 7519', '[iban]'],
    ['card 4111 1111 1111 1111', 'card [number]'],
    ['IMEI 356938035643809', 'IMEI [number]'],
  ])('masks %s', (input, expected) => {
    expect(redactPii(input)).toBe(expected);
  });

  test.each([
    'iPhone 15 Pro Max 256GB, battery 79%',
    'Galaxy S24 iOS 18.1.1 error 4013',
    'الشاشة ٦٫٧ بوصة انكسرت من ٣ أيام',
    'SM-S928B since 2026-12-30',
  ])('leaves device details alone: %s', (input) => {
    expect(redactPii(input)).toBe(input);
  });

  test('the Edge Function ships the same rules', () => {
    const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
    expect(read('supabase/functions/ai-assistant/redactPii.ts')).toBe(read('utils/redactPii.ts'));
  });
});
