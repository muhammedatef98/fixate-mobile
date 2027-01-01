import { shouldUseLinkSession } from '../utils/authLink';

const link = { currentUserId: null, linkUserId: 'a', isSignInPending: false };

describe('shouldUseLinkSession', () => {
  test('refreshes the account already signed in', () => {
    expect(shouldUseLinkSession({ ...link, currentUserId: 'a' })).toBe(true);
  });
  test('never swaps to another account, even mid sign-in', () => {
    expect(shouldUseLinkSession({ ...link, currentUserId: 'b', isSignInPending: true })).toBe(false);
  });
  test('signed out: only a sign-in started here counts', () => {
    expect(shouldUseLinkSession(link)).toBe(false);
    expect(shouldUseLinkSession({ ...link, isSignInPending: true })).toBe(true);
  });
  test('rejects a token the server does not recognise', () => {
    expect(shouldUseLinkSession({ ...link, linkUserId: null, isSignInPending: true })).toBe(false);
  });
});
