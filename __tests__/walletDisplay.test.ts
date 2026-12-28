import { describeWallet } from '../utils/walletDisplay';

describe('describeWallet', () => {
  test('shows a negative balance as commission owed, without a minus sign', () => {
    expect(describeWallet(-90, true)).toEqual({
      label: 'عمولة مستحقة للمنصة',
      amount: 90,
      owesPlatform: true,
    });
  });

  test.each([0, 80])('shows %s as a normal balance', (balance) => {
    expect(describeWallet(balance, false)).toEqual({
      label: 'Wallet balance',
      amount: balance,
      owesPlatform: false,
    });
  });
});
