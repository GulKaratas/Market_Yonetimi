import type { CompetitorMarket } from '../types';
import { foldText, initialsOf } from '../utils/text';

export const OUR_MARKET_ID = 'bizim-market';

export const OUR_MARKET_VISUAL = {
  id: OUR_MARKET_ID,
  color: '#16A34A',
  softColor: '#E7F6EC',
  initials: 'BM',
} as const;

/**
 * Rakip marketler. `id`/`apiId`, marketfiyati.org.tr yanıtındaki
 * `marketAdi` değerleriyle bire bir aynıdır
 * ("bim", "a101", "tarim_kredi", "migros", "sok", "carrefour").
 * Sıralama öncelik sırasıdır: BİM, A101, Tarım Kredi, Migros, ŞOK, CarrefourSA.
 */
export const COMPETITOR_MARKETS: CompetitorMarket[] = [
  {
    id: 'bim',
    apiId: 'bim',
    name: 'BİM',
    shortName: 'BİM',
    color: '#0B6FA4',
    softColor: '#E3F0F7',
    initials: 'B',
  },
  {
    id: 'a101',
    apiId: 'a101',
    name: 'A101',
    shortName: 'A101',
    color: '#C8102E',
    softColor: '#FDECEF',
    initials: 'A',
  },
  {
    id: 'tarim_kredi',
    apiId: 'tarim_kredi',
    name: 'Tarım Kredi',
    shortName: 'TK',
    color: '#0B7A55',
    softColor: '#E1F3EB',
    initials: 'TK',
  },
  {
    id: 'migros',
    apiId: 'migros',
    name: 'Migros',
    shortName: 'Migros',
    color: '#E85D04',
    softColor: '#FDEEE3',
    initials: 'M',
  },
  {
    id: 'sok',
    apiId: 'sok',
    name: 'ŞOK',
    shortName: 'ŞOK',
    color: '#7C3AED',
    softColor: '#F0EAFB',
    initials: 'Ş',
  },
  {
    id: 'carrefour',
    apiId: 'carrefour',
    name: 'CarrefourSA',
    shortName: 'Carrefour',
    color: '#004B8D',
    softColor: '#E4EDF7',
    initials: 'C',
  },
  {
    id: 'hakmar',
    apiId: 'hakmar',
    name: 'Hakmar Express',
    shortName: 'Hakmar',
    color: '#0F766E',
    softColor: '#E0F2F1',
    initials: 'H',
  },
  {
    id: 'mopas',
    apiId: 'mopas',
    name: 'Mopaş',
    shortName: 'Mopaş',
    color: '#B45309',
    softColor: '#FEF3C7',
    initials: 'MP',
  },
];

/** Karşılaştırma rozetlerinde öncelikli gösterilen market kimlikleri. */
export const PRIORITY_MARKET_IDS: readonly string[] = [
  'bim',
  'a101',
  'tarim_kredi',
  'migros',
];

/** marketfiyati.org.tr `marketAdi` → uygulama marketi. */
export function marketByApiId(apiId: string): CompetitorMarket | undefined {
  const key = apiId.trim().toLocaleLowerCase('en-US');
  return COMPETITOR_MARKETS.find((m) => m.apiId === key || m.id === key);
}

/** Display adı (örn. "Tarım Kredi") ya da apiId ile market bulur. */
export function marketByNameOrApiId(nameOrApiId: string): CompetitorMarket | undefined {
  const folded = foldText(nameOrApiId);
  return COMPETITOR_MARKETS.find(
    (m) =>
      m.apiId === folded ||
      m.id === folded ||
      foldText(m.name) === folded ||
      foldText(m.shortName) === folded,
  );
}

/** Rozet etiketi: Tarım Kredi için "TK", diğerlerinde kısa ad. */
export function shortLabelForMarketName(marketName: string): string {
  return marketByNameOrApiId(marketName)?.shortName ?? marketName;
}

export function getMarketVisual(marketName: string) {
  const found =
    COMPETITOR_MARKETS.find((m) => m.name === marketName) ??
    marketByNameOrApiId(marketName);
  if (found) return found;
  return { ...OUR_MARKET_VISUAL, initials: initialsOf(marketName) };
}

/**
 * Kaydedilmiş bir rakip fiyatının hangi bilinen markete ait olduğunu döner.
 * Satırdaki marketId (varsa) önce, sonra market adı denenir.
 */
export function resolveMarketId(input: {
  marketId?: string | null;
  marketName: string;
}): string | null {
  if (input.marketId?.trim()) {
    const byId = marketByApiId(input.marketId);
    if (byId) return byId.id;
  }
  return marketByNameOrApiId(input.marketName)?.id ?? null;
}
