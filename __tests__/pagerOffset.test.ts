import { offsetToPage, pageToOffset } from '../utils/pagerOffset';

const COUNT = 4;
const WIDTH = 390;

describe('pagerOffset', () => {
  test.each([true, false])('every page survives a round trip (isRTL: %s)', (isRTL) => {
    for (let page = 0; page < COUNT; page += 1) {
      expect(offsetToPage(pageToOffset(page, COUNT, WIDTH, isRTL), COUNT, WIDTH, isRTL)).toBe(page);
    }
  });

  test('Arabic starts at the far right and moves left', () => {
    expect(pageToOffset(0, COUNT, WIDTH, true)).toBe(3 * WIDTH);
    expect(pageToOffset(3, COUNT, WIDTH, true)).toBe(0);
  });

  test('English starts at the left', () => {
    expect(pageToOffset(0, COUNT, WIDTH, false)).toBe(0);
  });

  test('overscroll stays on the first or last page', () => {
    expect(offsetToPage(-80, COUNT, WIDTH, false)).toBe(0);
    expect(offsetToPage(COUNT * WIDTH, COUNT, WIDTH, false)).toBe(COUNT - 1);
    expect(offsetToPage(-80, COUNT, WIDTH, true)).toBe(COUNT - 1);
  });

  test('an unmeasured width falls back to the first page', () => {
    expect(offsetToPage(100, COUNT, 0, true)).toBe(0);
  });
});
