/**
 * Search matching for brand and model names. Names are stored in English, but
 * customers often type them in Arabic ("سامسونج", "ايفون ١٥ برو").
 */
const ARABIC_SPELLINGS: Record<string, string[]> = {
  apple: ['ابل', 'ايفون', 'iphone'],
  iphone: ['ايفون'],
  ipad: ['ايباد'],
  macbook: ['ماك بوك'],
  samsung: ['سامسونج', 'سامسونق', 'جالكسي', 'galaxy'],
  galaxy: ['جالكسي', 'قالكسي'],
  huawei: ['هواوي'],
  xiaomi: ['شاومي', 'ريدمي', 'redmi'],
  redmi: ['ريدمي'],
  oppo: ['اوبو'],
  vivo: ['فيفو'],
  oneplus: ['ون بلس'],
  realme: ['ريلمي'],
  google: ['جوجل', 'قوقل'],
  pixel: ['بكسل'],
  honor: ['هونر', 'اونر'],
  nokia: ['نوكيا'],
  motorola: ['موتورولا'],
  sony: ['سوني'],
  nothing: ['نوثينج', 'نوثنق'],
  infinix: ['انفنكس', 'انفينكس'],
  tecno: ['تكنو'],
  lenovo: ['لينوفو'],
  dell: ['ديل'],
  hp: ['اتش بي'],
  asus: ['اسوس'],
  acer: ['ايسر'],
  microsoft: ['مايكروسوفت'],
  surface: ['سيرفس'],
  playstation: ['بلايستيشن', 'سوني'],
  xbox: ['اكس بوكس'],
  nintendo: ['نينتندو'],
  watch: ['ساعة', 'ووتش'],
  pro: ['برو'],
  max: ['ماكس'],
  plus: ['بلس'],
  '+': ['بلس', 'plus'],
  mini: ['ميني'],
  ultra: ['الترا'],
  air: ['اير'],
  note: ['نوت'],
  fold: ['فولد'],
  flip: ['فليب'],
};

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

const normalize = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[أإآ]/g, 'ا')
    .replace(/[\u064B-\u0652]/g, '')
    .trim();

/** True when every word of the query appears in the name, in either language. */
export const matchesDeviceName = (name: string, query: string): boolean => {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;

  const base = normalize(name);
  const spellings = Object.entries(ARABIC_SPELLINGS)
    .filter(([word]) => base.includes(word))
    .flatMap(([, arabic]) => arabic);
  const searchable = [base, base.replace(/\s+/g, ''), ...spellings].join(' ');

  return words.every((word) => searchable.includes(word));
};
