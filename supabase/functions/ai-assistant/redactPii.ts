/**
 * Masks personal identifiers before text leaves for an AI provider. The
 * repair assistant never needs them, and customers do paste them by habit.
 * Serial/IMEI numbers go too: they identify the owner's device.
 */
const toLatinDigits = (s: string): string =>
  s.replace(/[٠-٩۰-۹]/g, (d) => String(d.charCodeAt(0) & 0xf));

const RULES: readonly (readonly [RegExp, string])[] = [
  [/[^\s@<>()]+@[^\s@<>()]+\.[A-Za-z]{2,}/g, '[email]'],
  [/\bSA\d{2}(?:[ -]?[0-9A-Z]{4}){5}\b/gi, '[iban]'],
  [/(?<!\d)(?:\+|00)?966[ -]?0?5(?:[ -]?\d){8}(?!\d)/g, '[phone]'],
  [/(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g, '[number]'],
  [/(?<!\d)05(?:[ -]?\d){8}(?!\d)/g, '[phone]'],
  [/(?<!\d)[12]\d{9}(?!\d)/g, '[id]'],
];

export const redactPii = (text: string): string => {
  const masked = RULES.reduce((out, [pattern, label]) => out.replace(pattern, label), toLatinDigits(text));
  // Nothing found: keep the message exactly as typed.
  return masked === toLatinDigits(text) ? text : masked;
};
