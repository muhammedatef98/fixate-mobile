jest.mock('../services/supabaseClient', () => ({ supabase: {} }));
jest.mock('../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn() } }));

import { canConfirmWithoutCharge } from '../services/paymentMethodsService';

describe('canConfirmWithoutCharge', () => {
  test('allows cash on delivery', () => {
    expect(canConfirmWithoutCharge('cod')).toBe(true);
  });

  test.each(['card', 'apple_pay', 'tamara', 'tabby', 'paypal', '', 'COD'])(
    'refuses "%s", which nothing charges yet',
    (code) => {
      expect(canConfirmWithoutCharge(code)).toBe(false);
    }
  );
});
