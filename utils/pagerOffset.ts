/**
 * Scroll maths for a horizontal pager that lays its pages out left to right in
 * both languages. Arabic pages are rendered in reverse, so page 0 sits at the
 * far right. Relying on the native RTL scroll offset instead is what made the
 * intro skip a page and loop: iOS measures it from the opposite edge.
 */
export function pageToOffset(page: number, count: number, width: number, isRTL: boolean): number {
  return (isRTL ? count - 1 - page : page) * width;
}

export function offsetToPage(offset: number, count: number, width: number, isRTL: boolean): number {
  if (width <= 0) return 0;
  const slot = Math.min(count - 1, Math.max(0, Math.round(offset / width)));
  return isRTL ? count - 1 - slot : slot;
}
