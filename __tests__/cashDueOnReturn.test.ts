import { cashDueOnReturn } from '../utils/orderMoney';

const order = { accepted_offer_amount: 70, delivery_fee: 20, amount_paid: 0, payment_method: 'cod' };

describe('cashDueOnReturn', () => {
  test('returns the unpaid total for a cash order on the return leg', () => {
    expect(cashDueOnReturn(order, 'return')).toBe(90);
    expect(cashDueOnReturn({ ...order, amount_paid: 50 }, 'return')).toBe(40);
  });

  test('returns zero when there is nothing for the courier to collect', () => {
    expect(cashDueOnReturn(order, 'pickup')).toBe(0);
    expect(cashDueOnReturn({ ...order, payment_method: 'card' }, 'return')).toBe(0);
    expect(cashDueOnReturn({ ...order, amount_paid: 90 }, 'return')).toBe(0);
  });
});
