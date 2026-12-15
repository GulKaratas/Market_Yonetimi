import type { Product } from './product';

export interface MarketPrice {
  id: string;
  productId: string;
  barcode: string;
  marketName: string;
  price: number;
  currency: 'TRY';
  lastUpdated: string;
  source: 'local' | 'mock' | 'api';
}

export type MarketPriceResponse = MarketPrice;

export interface CompetitorMarket {
  id: string;
  name: string;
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