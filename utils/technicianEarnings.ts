/**
 * What a technician actually keeps from a job: the agreed price minus the
 * platform commission and their own spare-part cost. Every screen that shows
 * earnings uses this so the figures match the wallet.
 */
interface JobMoneyFields {
  accepted_offer_amount?: number | null;
  final_price?: number | null;
  estimated_price?: number | null;
  spare_parts_cost?: number | null;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

/** The offer amount left after commission (matches the server's rounding). */
export const amountAfterCommission = (amount: number, commissionRate: number): number =>
  round2(amount - round2(amount * commissionRate));

export const jobNetEarning = (job: JobMoneyFields, commissionRate: number): number => {
  const price = Number(job.accepted_offer_amount ?? job.final_price ?? job.estimated_price ?? 0);
  if (!Number.isFinite(price) || price <= 0) return 0;
  const net = amountAfterCommission(price, commissionRate) - Number(job.spare_parts_cost ?? 0);
  return Math.max(0, round2(net));
};
