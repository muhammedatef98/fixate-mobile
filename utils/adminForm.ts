export type FormValues = Record<string, string>;

export interface AdminFormField {
  key: string;
  label: string;
  kind: 'text' | 'number' | 'phone' | 'multiline' | 'choice';
  options?: { value: string; label: string; caption?: string }[];
  initial?: string;
  placeholder?: string;
  isRequired?: boolean;
}

/** Arabic digits and separators, as an Arabic keyboard types them. */
export const toNumber = (raw: string): number => {
  const text = raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/٫/g, '.')
    .replace(/[٬,\s]/g, '');
  return text === '' ? NaN : Number(text);
};

/** The first thing wrong with the form, or null when it can be sent. */
export const missingField = (fields: AdminFormField[], values: FormValues, isRTL: boolean): string | null => {
  for (const f of fields) {
    const value = (values[f.key] ?? '').trim();
    if (f.isRequired && !value) return isRTL ? `«${f.label}» مطلوب.` : `"${f.label}" is required.`;
    if (f.kind === 'number' && value && !Number.isFinite(toNumber(value))) {
      return isRTL ? `«${f.label}» يجب أن يكون رقماً.` : `"${f.label}" must be a number.`;
    }
  }
  return null;
};

/** Only what differs from the starting values, with numbers as numbers. */
export const changedValues = (fields: AdminFormField[], values: FormValues): Record<string, string | number | null> =>
  Object.fromEntries(
    fields
      .filter((f) => (values[f.key] ?? '').trim() !== (f.initial ?? '').trim())
      .map((f) => {
        const value = (values[f.key] ?? '').trim();
        return [f.key, f.kind === 'number' ? (value ? toNumber(value) : 0) : value || null];
      })
  );
