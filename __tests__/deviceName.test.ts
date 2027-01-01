import { deviceName } from '../utils/deviceName';

describe('deviceName', () => {
  test('joins brand and model', () => {
    expect(deviceName('Apple', 'iPhone 15')).toBe('Apple iPhone 15');
  });
  test('does not repeat a brand the model already starts with', () => {
    expect(deviceName('Xiaomi', 'Xiaomi 14 Ultra')).toBe('Xiaomi 14 Ultra');
    expect(deviceName('xbox', 'Xbox One')).toBe('Xbox One');
  });
  test('keeps the brand when the model only shares its first letters', () => {
    expect(deviceName('One', 'OnePlus 12')).toBe('One OnePlus 12');
  });
  test('handles missing parts', () => {
    expect(deviceName(null, 'Aspire 3')).toBe('Aspire 3');
    expect(deviceName('Acer', undefined)).toBe('Acer');
    expect(deviceName(null, null)).toBe('');
  });

  test('says a word shared by brand and model once', () => {
    expect(deviceName('Apple iPad', 'iPad Pro 11" (M4)')).toBe('Apple iPad Pro 11" (M4)');
    expect(deviceName('Apple iPad', '')).toBe('Apple iPad');
  });
});
