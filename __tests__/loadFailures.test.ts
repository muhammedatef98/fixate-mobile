import { validateDiscountCode } from '../services/discountService';
import { fetchNotifications } from '../utils/notifications';
import { myListings } from '../services/marketService';

const mockResult = { data: null as unknown, error: null as unknown };

jest.mock('../utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

jest.mock('../services/supabaseClient', () => {
  const builder: any = new Proxy(
    {},
    {
      get: (_target, key) =>
        key === 'then'
          ? (resolve: (value: unknown) => void) => resolve(mockResult)
          : () => builder,
    }
  );
  return { supabase: { from: () => builder } };
});

beforeEach(() => {
  mockResult.data = null;
  mockResult.error = null;
});

test('a failed lookup is not reported as an invalid discount code', async () => {
  mockResult.error = new Error('Network request failed');
  await expect(validateDiscountCode('SAVE10', 200, 'u1')).rejects.toThrow('Network');
});

test('an unknown discount code is reported as invalid', async () => {
  const result = await validateDiscountCode('NOPE', 200, 'u1', 'en');
  expect(result).toEqual({ valid: false, reason: 'Invalid code' });
});

test('lists throw on failure instead of looking empty', async () => {
  mockResult.error = new Error('DB error');
  await expect(fetchNotifications('u1')).rejects.toThrow('DB error');
  await expect(myListings('u1')).rejects.toThrow('DB error');
});
