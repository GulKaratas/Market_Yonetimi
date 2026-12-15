/**
 * Türkçe duyarlı, aksan duyarsız arama için metni katlar.
 * "sut" yazan kullanıcı "Süt" ürününü de bulur.
 */
export function foldText(value: string): string {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeBarcode(value: string): string {
  return value.replace(/[\s-]/g, '').trim();
}

export function initialsOf(name: string): string {
  const clean = name.trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toLocaleUpperCase('tr-TR');
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toLocaleUpperCase('tr-TR');
}