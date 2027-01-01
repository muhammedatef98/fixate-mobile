import { completionDate } from '../utils/completionDate';

const order = { created_at: '2026-07-10T00:00:00Z', updated_at: '2026-12-27T14:12:54Z' };

test('uses the recorded completion, not a later edit', () => {
  const order_timeline = [
    { status: 'completed', created_at: '2026-07-19T10:00:00Z' },
    { status: 'accepted', created_at: '2026-07-11T10:00:00Z' },
  ];
  expect(completionDate({ ...order, order_timeline })).toBe('2026-07-19T10:00:00Z');
});

test('falls back to the last update, then to creation', () => {
  expect(completionDate(order)).toBe(order.updated_at);
  expect(completionDate({ created_at: order.created_at })).toBe(order.created_at);
});
