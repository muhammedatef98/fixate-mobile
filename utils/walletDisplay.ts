/**
 * How to show a technician's wallet balance.
 *
 * Technicians keep the cash customers pay them, so the wallet usually holds
 * what they owe the platform (commission, delivery, add-ons) as a negative
 * balance, not money to withdraw.
 */
export const describeWallet = (
  balance: number | null,
  isRTL: boolean
): { label: string; amount: number | null; owesPlatform: boolean } => {
  const owesPlatform = balance !== null && balance < 0;
  const label = owesPlatform
    ? isRTL ? 'مستحق للمنصة' : 'Owed to Fixate'
    : isRTL ? 'رصيد المحفظة' : 'Wallet balance';
  return { label, amount: balance === null ? null : Math.abs(balance), owesPlatform };
};
