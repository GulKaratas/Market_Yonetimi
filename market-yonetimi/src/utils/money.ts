const tlFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const numberFormatter = new Intl.NumberFormat('tr-TR', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatTL(value: number): string {
  if (!Number.isFinite(value)) return '0,00 ₺';
  return `${tlFormatter.format(value)} ₺`;
}

export function formatAmount(value: number): string {
  return numberFormatter.format(value);
}

export function formatPercent(ratePercent: number | null): string {
  if (ratePercent === null || !Number.isFinite(ratePercent)) return '—';
  const formatted = ratePercent.toLocaleString('tr-TR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  return `%${formatted}`;
}

export function formatSignedTL(value: number, showPlus = true): string {
  const prefix = value > 0 && showPlus ? '+' : value < 0 ? '-' : '';
  return `${prefix}${formatTL(Math.abs(value))}`;
}

export interface ProfitInfo {
  amount: number;
  ratePercent: number | null;
}

export function calcProfit(purchasePrice: number, salePrice: number): ProfitInfo {
  const amount = round2(salePrice - purchasePrice);
  const ratePercent =
    purchasePrice > 0 ? round2((amount / purchasePrice) * 100) : null;
  return { amount, ratePercent };
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Türkçe fiyat girişini sayıya çevirir.
 * "45,90", "45.90" ve "1.234,56" formatlarının hepsini destekler.
 */
export function parsePriceInput(input: string): number {
  const cleaned = input.trim().replace(/\s/g, '');
  if (!cleaned) return Number.NaN;
  let normalized = cleaned;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (cleaned.includes(',')) {
    normalized = cleaned.replace(',', '.');
  }
  return Number(normalized);
}

export function toInputString(value: number): string {
  const formatted = Number.isInteger(value)
    ? String(value)
    : String(round2(value)).replace('.', ',');
  return formatted;
}