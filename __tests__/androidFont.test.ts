import { androidWeightFix, getAppFontFamily } from '../utils/applyFont';

describe('androidWeightFix', () => {
  test('lets the bold family carry the weight on Android', () => {
    expect(androidWeightFix('android', getAppFontFamily('800'))).toEqual({ fontWeight: 'normal' });
  });
  test('leaves iOS and other fonts alone', () => {
    expect(androidWeightFix('ios', getAppFontFamily('800'))).toBeNull();
    expect(androidWeightFix('android', 'monospace')).toBeNull();
  });
});
