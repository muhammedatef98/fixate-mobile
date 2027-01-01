/**
 * Brand and model as one name. Many models already carry the brand
 * ("Xiaomi 14 Ultra"), so it is not repeated in front of them.
 */
export const deviceName = (brand?: string | null, model?: string | null): string => {
  const cleanBrand = brand?.trim() ?? '';
  const cleanModel = model?.trim() ?? '';
  if (`${cleanModel.toLowerCase()} `.startsWith(`${cleanBrand.toLowerCase()} `)) return cleanModel;
  // "Apple iPad" + "iPad Pro": the shared word is said once.
  const brandWords = cleanBrand.split(/\s+/);
  const lastWord = brandWords[brandWords.length - 1];
  const isLastWordRepeated =
    brandWords.length > 1 && `${cleanModel.toLowerCase()} `.startsWith(`${lastWord.toLowerCase()} `);
  const spokenBrand = isLastWordRepeated ? brandWords.slice(0, -1).join(' ') : cleanBrand;
  return [spokenBrand, cleanModel].filter(Boolean).join(' ');
};
