import { resolveGreetingName } from '../utils/greeting';
import { realEmail } from '../utils/realEmail';

describe('realEmail', () => {
  test('keeps an address the person owns', () => {
    expect(realEmail(' a@example.com ')).toBe('a@example.com');
  });
  test('drops the internal address of phone sign-ups', () => {
    expect(realEmail('966500000000@phone.fixate.local')).toBe('');
    expect(realEmail('966500000000@PHONE.fixate.local')).toBe('');
  });
  test('handles a missing address', () => {
    expect(realEmail(null)).toBe('');
    expect(realEmail(undefined)).toBe('');
  });
});

test('a phone sign-up without a name is not greeted by its number', () => {
  expect(resolveGreetingName(null, '966500000000@phone.fixate.local')).toBe('');
});
