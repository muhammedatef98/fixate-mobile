import { getFriendlyError } from '../utils/errorMessages';

const GENERIC = 'حدث خطأ غير متوقع. حاول مرة أخرى.';

test('hides database internals', () => {
  expect(getFriendlyError({ code: '22P02', message: 'invalid input syntax for type uuid: "x"' })).toBe(GENERIC);
  expect(getFriendlyError({ code: 'P0001', message: 'some_new_code' })).toBe(GENERIC);
  expect(getFriendlyError(new Error('Edge Function returned a non-2xx status code'), 'en')).not.toMatch(/2xx/);
});

test('keeps readable messages and known mappings', () => {
  expect(getFriendlyError(new Error('الرصيد غير كافٍ'))).toBe('الرصيد غير كافٍ');
  expect(getFriendlyError({ code: 'P0001', message: 'Order already paid' }, 'en')).toBe('Order already paid');
  expect(getFriendlyError({ code: '23505', message: 'duplicate key' }, 'en')).toBe('This record already exists');
});

test('translates server codes in both languages', () => {
  const rows: [string, string, string][] = [
    ['task_not_found', 'لم يتم العثور على المهمة.', 'Task not found.'],
    ['order_not_found', 'لم يتم العثور على الطلب.', 'Order not found.'],
    ['order_not_pickup', 'هذا الطلب ليس من طلبات الاستلام والتوصيل.', "This isn't a pickup and delivery order."],
    ['insufficient wallet balance', 'الرصيد غير كافٍ.', "Your balance isn't enough."],
    ['insufficient_balance', 'الرصيد غير كافٍ.', "Your balance isn't enough."],
    ['forbidden: payment method is locked', 'لا يمكن تغيير طريقة الدفع في هذه المرحلة.', "The payment method can't be changed at this stage."],
    ['forbidden: anything else', 'ليس لديك صلاحية لهذا الإجراء', 'You are not authorized for this action'],
    ['invalid_discount_code', 'كود الخصم غير صحيح أو منتهي.', 'This discount code is invalid or expired.'],
    ['JWT expired', 'انتهت جلستك. سجّل الدخول مرة أخرى.', 'Your session has ended. Sign in again.'],
  ];
  for (const [message, ar, en] of rows) {
    expect(getFriendlyError({ code: 'P0001', message })).toBe(ar);
    expect(getFriendlyError({ code: 'P0001', message }, 'en')).toBe(en);
  }
});

test('never shows English developer text on an Arabic screen', () => {
  expect(getFriendlyError(new Error('Unexpected token < in JSON'))).toBe(GENERIC);
  expect(getFriendlyError({ message: 'TypeError: Network request failed' })).toMatch(/الإنترنت/);
});
