import type { Product } from './product';

export interface MarketPrice {
  id: string;
  productId: string;
  barcode: string;
  marketName: string;
  /** Bilinen market kimliği (marketfiyati.org.tr `marketAdi`); yoksa undefined. */
  marketId?: string;
  price: number;
  /** Bir önceki bilinen fiyat (fiyat düşüşü / indirim tespiti için). */
  previousPrice?: number;
  /** marketfiyati.org.tr üzerinde indirimli olarak işaretliyse true. */
  discount?: boolean;
  /** Varsa kampanya/indirim açıklaması (örn. "Sepette İndirim"). */
  promotionText?: string;
  currency: 'TRY';
  lastUpdated: string;
  source: 'local' | 'mock' | 'api';
}

export type MarketPriceResponse = MarketPrice;

export interface CompetitorMarket {
  /** Uygulama içi kimlik; marketfiyati.org.tr `marketAdi` değeriyle aynıdır. */
  id: string;
  /** Canlı API'deki `marketAdi` değeri (örn. "tarim_kredi"). */
  apiId: string;
  name: string;
  /** Rozetlerde kullanılan kısa etiket (örn. Tarım Kredi için "TK"). */
  shortName: string;
  color: string;
  softColor: string;
  initials: string;
}

export interface Category {
  id: string;
  name: string;
}

/** Karşılaştırma satırı: kendi marketimiz dahil tek liste. */
export interface ComparisonRow extends MarketPrice {
  isOurs: boolean;
}

export interface PriceComparison {
  product: Product;
  rows: ComparisonRow[];
  cheapest: ComparisonRow;
  mostExpensive: ComparisonRow;
  averagePrice: number;
  spread: number;
  ourPrice: number;
  ourIsCheapest: boolean;
  diffToCheapest: number;
}