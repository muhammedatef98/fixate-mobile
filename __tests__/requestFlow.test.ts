jest.mock('../services/supabaseClient', () => ({ supabase: {} }));
jest.mock('../utils/logger', () => ({ logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() } }));

import { ISSUES, searchBrands, searchModels } from '../constants/repairData';
import { discountAmount, type DiscountCode } from '../services/discountService';
import { matchesDeviceName } from '../utils/deviceSearch';
import { computeEstimate, sumEstimates } from '../utils/estimate';
import { REQUEST_STEP, nextRequestStep } from '../utils/requestSteps';

const ALL_DONE = Array(8).fill(true);
const without = (...steps: number[]) => ALL_DONE.map((done, i) => done && !steps.includes(i));

describe('nextRequestStep', () => {
  test('moves one step at a time', () => {
    expect(nextRequestStep({ current: 2, completed: without(3, 4), isEditing: false, isDevicePreset: false })).toBe(3);
  });
  test('skips the device step when it was picked on the home screen', () => {
    expect(nextRequestStep({ current: 0, completed: without(2, 3), isEditing: false, isDevicePreset: true })).toBe(REQUEST_STEP.brand);
  });
  test('returns to the review after an edit', () => {
    expect(nextRequestStep({ current: 4, completed: ALL_DONE, isEditing: true, isDevicePreset: false })).toBe(REQUEST_STEP.review);
  });
  test('asks for the model again when an edit changed the brand', () => {
    expect(nextRequestStep({ current: 2, completed: without(3), isEditing: true, isDevicePreset: false })).toBe(REQUEST_STEP.model);
  });
  test('editing the device walks through brand and model', () => {
    const edit = (current: number) => nextRequestStep({ current, completed: ALL_DONE, isEditing: true, isDevicePreset: false });
    expect([edit(1), edit(2), edit(3)]).toEqual([2, 3, REQUEST_STEP.review]);
  });
  test('never goes past the review', () => {
    expect(nextRequestStep({ current: 7, completed: ALL_DONE, isEditing: false, isDevicePreset: false })).toBe(7);
  });
});

describe('device search', () => {
  test.each([
    ['سامسونج', 'Samsung'], ['آبل', 'Apple'], ['ايفون', 'Apple'], ['iphone', 'Apple'], ['هواوي', 'Huawei'], [' samsung ', 'Samsung'],
  ])('finds the brand for %s', (query, brand) => {
    expect(searchBrands(query, 'phone').map((b) => b.name)).toContain(brand);
  });
  test.each(['ايفون ١٥ برو ماكس', 'iphone15 pro max', '15 max'])('finds the model for %s', (query) => {
    expect(searchModels('apple', query)).toContain('iPhone 15 Pro Max');
  });
  test('does not match other names', () => {
    expect(matchesDeviceName('Samsung', 'هواوي')).toBe(false);
    expect(searchModels('apple', 'زززز')).toEqual([]);
  });
  test('an empty search lists everything', () => {
    expect(searchBrands('  ', 'phone')).toHaveLength(searchBrands('', 'phone').length);
  });
});

test('several faults are priced together, ignoring those without a price', () => {
  const screen = computeEstimate({ baseTypical: 280, baseMin: 200, baseMax: 900 });
  const battery = computeEstimate({ baseTypical: 160 });
  const other = computeEstimate({ baseTypical: 0 });
  expect(sumEstimates([screen, battery, other])).toMatchObject({ typical: 440, min: 360, max: 1060, hasEstimate: true });
  expect(sumEstimates([other]).hasEstimate).toBe(false);
});

test('the discount follows the order value', () => {
  const code = { discount_type: 'percent', discount_value: 10, max_discount: 30, min_order_total: 100 } as DiscountCode;
  expect(discountAmount(code, 200)).toBe(20);
  expect(discountAmount(code, 900)).toBe(30);
  expect(discountAmount(code, 90)).toBe(0);
});

test('every issue icon exists', () => {
  const glyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/MaterialCommunityIcons.json');
  expect(ISSUES.filter((issue) => !(issue.icon in glyphs)).map((issue) => issue.icon)).toEqual([]);
});
