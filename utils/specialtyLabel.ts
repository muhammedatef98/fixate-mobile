const LABELS: Record<string, { ar: string; en: string }> = {
  mobile: { ar: 'جوالات', en: 'Phones' },
  phone: { ar: 'جوالات', en: 'Phones' },
  laptop: { ar: 'لابتوب', en: 'Laptops' },
  tablet: { ar: 'تابلت', en: 'Tablets' },
  watch: { ar: 'ساعات ذكية', en: 'Smart watches' },
  gaming: { ar: 'أجهزة ألعاب', en: 'Gaming' },
};

/** Display name of a stored specialty; free text typed by the technician is kept as is. */
export const specialtyLabel = (value: string, isRTL: boolean): string => {
  const label = LABELS[value.trim().toLowerCase()];
  return label ? (isRTL ? label.ar : label.en) : value;
};
