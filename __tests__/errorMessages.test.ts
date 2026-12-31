import { getFriendlyError } from '../utils/errorMessages';

const GENERIC = 'حدث خطأ غير متوقع. حاول مرة أخرى.';

test('hides database internals', () => {
  expect(getFriendlyError({ code: '22P02', message: 'invalid input syntax for type uuid: "x"' })).toBe(GENERIC);
  expect(getFriendlyError({ code: 'P0001', message: 'task_not_found' })).toBe(GENERIC);
});

test('keeps readable messages and known mappings', () => {
  expect(getFriendlyError(new Error('الرصيد غير كافٍ'))).toBe('الرصيد غير كافٍ');
  expect(getFriendlyError({ code: 'P0001', message: 'Order already paid' }, 'en')).toBe('Order already paid');
  expect(getFriendlyError({ code: '23505', message: 'duplicate key' }, 'en')).toBe('This record already exists');
});
