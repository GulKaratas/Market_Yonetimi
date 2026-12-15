import { isApiMode } from '../config/environment';
import { OUR_MARKET_ID } from '../data/markets';
import type {
  MarketPrice,
  MarketPriceResponse,
  PriceComparison,
  Product,
} from '../types';
import { ApiError } from '../types/api';
import { round2 } from '../utils/money';
import { foldText } from '../utils/text';
import { apiClient } from './api/apiClient';
import { endpoints } from './api/endpoints';
import { getMockCompetitorPrices } from './mock/marketPrices';

/**
 * Market fiyat karşılaştırma servisi.
 *
 * API modunda ASP.NET Core uç noktasından okur
 * (GET /market-prices?barcode=…). Mock modda deterministik
 * demo fiyatları üretir; ekranlar demo olduğunu etiketten görür.
 *
 * Ürün eşleştirme kuralı: öncelik barkod numarasıdır. Barkodu olmayan
 * ürünlerde marka + normalize ürün adı + gramaj anahtarı kullanılır
 * (bkz. matchKey). Farklı gramajlar asla aynı ürün sayılmaz.
 */

export function extractWeightBase(name: string): number | null {
  const match = name.match(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|cl)\b/i);
  if (!match) return null;
  const amount = Number(match[1].replace(',', '.'));
  const unit = match[2].toLocaleLowerCase('tr-TR');
  if (unit === 'kg') return Math.round(amount * 1000);
  if (unit === 'l') return Math.round(amount * 1000);
  if (unit === 'cl') return Math.round(amount * 10);
  return Math.round(amount);
}

export function matchKey(product: Pick<Product, 'name' | 'brand' | 'barcode'>): string {
  if (product.barcode.trim()) return `bc:${product.barcode.trim()}`;
  const nameWithoutWeight = foldText(
    product.name.replace(/\d+(?:[.,]\d+)?\s*(kg|g|ml|l|cl)\b/gi, ''),
  );
  const weight = extractWeightBase(product.name);
  return `fb:${foldText(product.brand)}|${nameWithoutWeight}|${weight ?? '?'}`;
}

/**
 * Senkron karşılaştırma kurucusu (önbellekteki ürün + verilen
 * rakip fiyatları). Verilmezse mock rakip fiyatları kullanır.
 * Dashboard/detay özetleri bu saf fonksiyonu kullanır.
 */
export function buildComparison(
  product: Product,
  ourMarketName: string,
  competitorPrices?: MarketPrice[],
): PriceComparison {
  const ours: PriceComparison['rows'][number] = {
    id: `${product.id}-ours`,
    productId: product.id,
    barcode: product.barcode,
    marketName: ourMarketName,
    price: product.salePrice,
    currency: 'TRY',
    lastUpdated: product.updatedAt,
    source: 'local',
    isOurs: true,
  };
  const source = competitorPrices ?? getMockCompetitorPrices(product);
  const competitors: PriceComparison['rows'] = source
    .filter((price) => foldText(price.marketName) !== foldText(ourMarketName))
    .map((price) => ({ ...price, isOurs: false }));
  const rows = [ours, ...competitors].sort((a, b) => a.price - b.price);
  const cheapest = rows[0];
  const mostExpensive = rows[rows.length - 1];
  const averagePrice = round2(
    rows.reduce((sum, row) => sum + row.price, 0) / rows.length,
  );
  return {
    product,
    rows,
    cheapest,
    mostExpensive,
    averagePrice,
    spread: round2(mostExpensive.price - cheapest.price),
    ourPrice: product.salePrice,
    ourIsCheapest: cheapest.isOurs,
    diffToCheapest: round2(product.salePrice - cheapest.price),
  };
}

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function normalizeResponse(row: MarketPriceResponse): MarketPrice {
  const price = Number(row.price);
  return {
    id: row.id,
    productId: row.productId ?? '',
    barcode: row.barcode,
    marketName: row.marketName,
    price: Number.isFinite(price) ? price : 0,
    currency: 'TRY',
    lastUpdated: row.lastUpdated,
    source: 'api',
  };
}

export const marketPriceService = {
  /** Ürünün rakip market fiyatları (API veya mock). */
  async getCompetitorPrices(product: Product): Promise<MarketPrice[]> {
    if (isApiMode) {
      if (!product.barcode.trim()) {
        // Barkodsuz ürün: eşleştirme sunucuda ürün kimliği üzerinden yapılır.
        try {
          const rows = await apiClient.get<MarketPriceResponse[]>(
            endpoints.marketPrices(product.id),
          );
          return rows.map(normalizeResponse);
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) return [];
          throw error;
        }
      }
      try {
        const rows = await apiClient.get<MarketPriceResponse[]>(
          endpoints.marketPricesByBarcode(product.barcode),
        );
        return rows.map(normalizeResponse);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return [];
        throw error;
      }
    }
    return getMockCompetitorPrices(product);
  },

  /** Karşılaştırma ekranı için tam sonuç. */
  async fetchComparison(
    product: Product,
    ourMarketName: string,
  ): Promise<PriceComparison> {
    if (isApiMode) {
      try {
        const remote = await this.getCompetitorPrices(product);
        return buildComparison(product, ourMarketName, remote);
      } catch (error) {
        console.warn('Market fiyatlari APIden okunamadi:', error);
        return buildComparison(product, ourMarketName, []);
      }
    }
    await delay(450);
    return buildComparison(product, ourMarketName);
  },

  buildComparison,
};

export async function fetchComparison(
  product: Product,
  ourMarketName: string,
): Promise<PriceComparison> {
  return marketPriceService.fetchComparison(product, ourMarketName);
}

export { OUR_MARKET_ID };