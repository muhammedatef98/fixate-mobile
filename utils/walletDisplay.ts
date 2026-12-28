/**
 * How to show a technician's wallet balance.
 *
 * Technicians keep the cash customers pay them, so the wallet usually holds
 * the commission they owe — a negative balance — not money to withdraw.
 */
export const describeWallet = (
  balance: number,
  isRTL: boolean
): { label: string; amount: number; owesPlatform: boolean } => {
  const owesPlatform = balance < 0;
  const label = owesPlatform
    ? isRTL ? 'عمولة مستحقة للمنصة' : 'Commission owed to Fixate'
    : isRTL ? 'رصيد المحفظة' : 'Wallet balance';
  return { label, amount: Math.abs(balance), owesPlatform };
};
