/**
 * Accounts created with a phone number carry an internal address on this domain
 * (see the signup and verify-phone-otp functions). It reaches nobody and must
 * never be shown, printed or mailed.
 */
const PLACEHOLDER_EMAIL_DOMAIN = '@phone.fixate.local';

/** The address a person really owns, or '' when the account has none. */
export const realEmail = (email: string | null | undefined): string => {
  const trimmed = (email ?? '').trim();
  return trimmed.toLowerCase().endsWith(PLACEHOLDER_EMAIL_DOMAIN) ? '' : trimmed;
};
