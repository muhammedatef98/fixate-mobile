import { describeWallet } from '../utils/walletDisplay';

describe('describeWallet', () => {
  test('shows a negative balance as owed to the platform, without a minus sign', () => {
    expect(describeWallet(-90, true)).toEqual({
      label: 'مستحق للمنصة',
      amount: 90,
      owesPlatform: true,
    });
  });

  test('keeps an unreadable balance unknown instead of showing zero', () => {
    expect(describeWallet(null, false)).toEqual({
      label: 'Wallet balance',
      amount: null,
      owesPlatform: false,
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
