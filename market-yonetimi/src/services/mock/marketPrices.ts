import { COMPETITOR_MARKETS } from '../../data/markets';
import type { MarketPrice, Product } from '../../types';
import { round2 } from '../../utils/money';

/**
 * Demo market fiyatları (barkoda göre deterministik üretilir).
 * API modunda kullanılmaz; servis katmanı gerçek veriyi çeker.
 */
function hashString(input: string): number {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash + input.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function snapPrice(value: number): number {
  const snapped = Math.round(value * 10) / 10;
  return Math.max(0.5, round2(snapped));
}

export function getMockCompetitorPrices(product: Product): MarketPrice[] {
  return COMPETITOR_MARKETS.map((market) => {
    const rand = mulberry32(hashString(`${product.barcode}|${market.id}`));
    const factor = 0.86 + rand() * 0.26;
    const minutesAgo = 20 + Math.floor(rand() * 1400);
    return {
      id: `${product.id}-${market.id}`,
      productId: product.id,
      barcode: product.barcode,
      marketName: market.name,
      price: snapPrice(product.salePrice * factor),
      currency: 'TRY' as const,
      lastUpdated: new Date(Date.now() - minutesAgo * 60000).toISOString(),
      source: 'mock' as const,
    };
  });
}