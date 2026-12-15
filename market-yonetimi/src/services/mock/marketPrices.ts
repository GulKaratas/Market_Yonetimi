import type { MarketPrice, Product } from '../../types';

/**
 * Sahte rakip fiyatı üretilmez.
 * Rakip fiyatları kullanıcının girdiği gerçek kayıtlardan gelir
 * (bkz. sqliteStorage competitor_prices). Bu dosya geriye dönük
 * uyumluluk için boş liste döner; üretim kodu bunu kullanmaz.
 */
export function getMockCompetitorPrices(_product: Product): MarketPrice[] {
  return [];
}
