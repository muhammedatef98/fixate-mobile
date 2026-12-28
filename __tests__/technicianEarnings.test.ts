import { amountAfterCommission, jobNetEarning } from '../utils/technicianEarnings';

describe('technician earnings', () => {
  test('takes the commission off the offer amount', () => {
    expect(amountAfterCommission(70, 0.2)).toBe(56);
    expect(amountAfterCommission(99.99, 0.2)).toBe(79.99);
  });

  test('uses the accepted offer, not the estimate, and subtracts spare parts', () => {
    const job = { accepted_offer_amount: 100, estimated_price: 350, spare_parts_cost: 30 };
    expect(jobNetEarning(job, 0.2)).toBe(50);
  });

  test('never goes below zero or breaks on a missing price', () => {
    expect(jobNetEarning({ accepted_offer_amount: 50, spare_parts_cost: 90 }, 0.2)).toBe(0);
    expect(jobNetEarning({}, 0.2)).toBe(0);
  });
});
