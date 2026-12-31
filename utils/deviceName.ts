/**
 * Brand and model as one name. Many models already carry the brand
 * ("Xiaomi 14 Ultra"), so it is not repeated in front of them.
 */
export const deviceName = (brand?: string | null, model?: string | null): string => {
  const cleanBrand = brand?.trim() ?? '';
  const cleanModel = model?.trim() ?? '';
  const isBrandInModel = `${cleanModel.toLowerCase()} `.startsWith(`${cleanBrand.toLowerCase()} `);
  return isBrandInModel ? cleanModel : [cleanBrand, cleanModel].filter(Boolean).join(' ');
};
