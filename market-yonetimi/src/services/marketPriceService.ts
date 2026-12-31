import { isApiMode } from '../config/environment';
import { marketByApiId, OUR_MARKET_ID, resolveMarketId } from '../data/markets';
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
import {
  deleteCloudCompetitorPrice,
  fetchCloudCompetitorPrices,
  isCloudEnabled,
  upsertCloudCompetitorPrices,
} from './cloud/supabaseService';
import {
  loadPreferences,
  sanitizeLiveLocation,
  type LivePriceLocation,
} from './preferencesService';
import {
  sqliteDeleteCompetitorPrice,
  sqliteGetMeta,
  sqliteLoadCompetitorPrices,
  sqliteLoadCompetitorPricesForProduct,
  sqliteSetMeta,
  sqliteUpdateProductImageIfEmpty,
  sqliteUpsertCompetitorPrice,
  sqliteUpsertCompetitorPricesBatch,
  type CompetitorPriceRecord,
} from './storage/sqliteStorage';

export type { LivePriceLocation };

/**
 * Market fiyat karşılaştırma servisi.
 *
 * Yerel modda kullanıcının girdiği gerçek rakip fiyatlarını ve
 * marketfiyati.org.tr'den çekilen canlı fiyatların SQLite önbelleğini
 * competitor_prices tablosundan okur; sahte fiyat üretilmez.
 * API modunda ASP.NET Core uç noktasından okur
 * (GET /market-prices?barcode=…); sonuç boşsa SQLite önbelleğine düşer.
 *
 * Ürün eşleştirme kuralı: öncelik barkod numarasıdır. Barkodu olmayan
 * ürünlerde marka + normalize ürün adı + gramaj anahtarı kullanılır
 * (bkz. matchKey). Farklı gramajlar asla aynı ürün sayılmaz.
 *
 * Canlı fiyatlar: POST https://api.marketfiyati.org.tr/api/v2/search
 * (bkz. fetchLiveMarketPrices). Barkod değil temizlenmiş ürün adı
 * gönderilir; gelen adaylar başlık/gramaj benzerliğiyle puanlanır.
 */

export function competitorRecordToMarketPrice(row: CompetitorPriceRecord): MarketPrice {
  return {
    id: row.id,
    productId: row.productId,
    barcode: row.barcode,
    marketName: row.marketName,
    marketId: row.marketId || undefined,
    price: row.price,
    previousPrice: row.previousPrice,
    discount: row.discount,
    promotionText: row.promotionText,
    currency: 'TRY',
    lastUpdated: row.updatedAt,
    source: row.source ?? 'local',
  };
}

export function extractWeightBase(name: string): number | null {
  const match = name.match(/(\d+(?:[.,]\d+)?)\s*(kg|gr|g|ml|lt|l|cl)(?:\b|(?=[x×*]))/i);
  if (!match) return null;
  const amount = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2].toLocaleLowerCase('tr-TR');
  if (unit === 'kg' || unit === 'l' || unit === 'lt') return Math.round(amount * 1000);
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
 * Senkron karşılaştırma kurucusu (ürün + verilen rakip fiyatları).
 * Verilmezse rakip yok sayılır; sahte fiyat üretilmez.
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
  const source = competitorPrices ?? [];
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

/* ------------------------------------------------------------------ */
/* Canlı fiyatlar: marketfiyati.org.tr                                */
/* ------------------------------------------------------------------ */

export const LIVE_PRICE_API_URL = 'https://api.marketfiyati.org.tr/api/v2/search';
export const LIVE_IDENTITY_API_URL = 'https://api.marketfiyati.org.tr/api/v2/searchByIdentity';
const LIVE_FETCH_TIMEOUT_MS = 15_000;
const LIVE_RETRY_DELAY_MS = 600;
/** Aday eşleşmesi için gereken en düşük benzerlik puanı. */
const LIVE_MATCH_MIN_SCORE = 0.42;
const LIVE_REQUEST_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  Accept: 'application/json',
  Origin: 'https://marketfiyati.org.tr',
  Referer: 'https://marketfiyati.org.tr/',
  'User-Agent':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
} as const;

interface LiveDepotInfo {
  depotName?: unknown;
  price?: unknown;
  unitPrice?: unknown;
  marketAdi?: unknown;
  indexTime?: unknown;
  discount?: unknown;
  discountRatio?: unknown;
  promotionText?: unknown;
}

interface LiveSearchCandidate {
  id?: unknown;
  title?: unknown;
  brand?: unknown;
  imageUrl?: unknown;
  refinedVolumeOrWeight?: unknown;
  productDepotInfoList?: unknown;
}

export interface LivePriceFetchResult {
  productId: string;
  /** API'den güncel gelenler (kaynak 'api') + önbellekteki diğerleri. */
  prices: MarketPrice[];
  /** true: bu çağrıda API'den eşleşen ürün bulundu ve önbellek güncellendi. */
  fromApi: boolean;
  keywords: string;
  matchedTitle?: string;
  matchedBrand?: string;
  imageUrl?: string;
  /** fromApi false ise nedeni ('no-match' | hata metni). */
  error?: string;
}

/**
 * API'ye gönderilecek temiz ürün adı üretir.
 * Koli/paket ekleri (x12, 4x3, 6x4, 24'lü, *12, DO&CO) ve gramaj birimi
 * kaldırılır: "İÇİM SÜT YAĞLI 500ML x12" -> "İÇİM SÜT YAĞLI 500".
 * Barkod asla kullanılmaz.
 */
export function cleanSearchKeywords(product: Pick<Product, 'name' | 'brand'>): string {
  let cleaned = product.name;
  // Parantez içindeki paket bilgileri (örn. "(4x3)").
  cleaned = cleaned.replace(/\([^)]*\d+\s*[x×]\s*\d+[^)]*\)/gi, ' ');
  // Bilinen koli ekleri.
  cleaned = cleaned.replace(/\bdo\s*&\s*co\b/gi, ' ');
  // Bitişik veya boşluklu koli/paket ekleri: 500GRx18, 1KGx8, 2 KGx4, x12, *12, 4x3.
  cleaned = cleaned.replace(/(\d+(?:[.,]\d+)?\s*(?:kg|gr|g|ml|lt|l|cl))\s*[x×*]\s*\d+/gi, '$1');
  cleaned = cleaned.replace(/\b\d+\s*[x×]\s*\d+\b/gi, ' ');
  cleaned = cleaned.replace(/\b[x×]\s*\d+\b/gi, ' ');
  cleaned = cleaned.replace(/\*\s*\d+/g, ' ');
  cleaned = cleaned.replace(/\d+\s*['’]\s*(li|lu|lü|lı)\b/gi, ' ');
  // Gramaj birimini at, sayıyı bırak: 500GR -> 500, 1LT -> 1, 1KG -> 1.
  cleaned = cleaned.replace(/(\d+(?:[.,]\d+)?)\s*(kg|gr|ml|lt|cl|g|l)\b/gi, '$1');
  cleaned = cleaned.replace(/\s+/g, ' ').trim().replace(/^[\s•·\-–—*,;]+|[\s•·\-–—*,;]+$/g, '');

  const brand = product.brand.trim();
  if (brand && cleaned && !foldText(cleaned).includes(foldText(brand))) {
    cleaned = `${brand} ${cleaned}`;
  }
  const fallback = `${brand} ${product.name}`.replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}

/**
 * marketfiyati.org.tr AND-tabanlı arama yaptığı için tam ad 0 sonuç
 * döndürebilir (örn. "İÇİM YOĞURT TAM YAĞLI 750" -> 0, "İÇİM YOĞURT" -> 13).
 * Sırasıyla dar → geniş sorgular üretir.
 */
function buildSearchQueries(product: Pick<Product, 'name' | 'brand'>): string[] {
  const full = cleanSearchKeywords(product);
  const queries: string[] = [];
  const pushUnique = (q: string) => {
    const trimmed = q.replace(/\s+/g, ' ').trim();
    if (trimmed.length >= 2 && !queries.some((x) => foldText(x) === foldText(trimmed))) {
      queries.push(trimmed);
    }
  };
  pushUnique(full);

  const words = full.split(/\s+/).filter(Boolean);
  const nonNumeric = words.filter((w) => !/^\d+(?:[.,]\d+)?$/.test(w));
  const numeric = words.find((w) => /^\d+(?:[.,]\d+)?$/.test(w));

  // 2. aşama: ilk 2 kelime (marka + ana ürün) + gramaj sayısı (varsa)
  if (nonNumeric.length >= 2 && numeric) {
    pushUnique(`${nonNumeric.slice(0, 2).join(' ')} ${numeric}`);
  }
  // 3. aşama: marka + ana ürün (en fazla 2 kelime) — geniş aday havuzu,
  // gramaj filtresi scoreLiveCandidate içinde kesin eşleştirilir.
  if (nonNumeric.length >= 2) {
    pushUnique(nonNumeric.slice(0, 2).join(' '));
  } else if (nonNumeric.length === 1 && product.brand.trim()) {
    pushUnique(`${product.brand.trim()} ${nonNumeric[0]}`);
  }

  return queries;
}

function tokenizeForMatch(value: string): string[] {
  return foldText(value)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1);
}

/** Adayın gramajı: başlık/refined alanından birimli ya da çıplak sayı. */
function candidateWeightBase(candidate: LiveSearchCandidate): number | null {
  const title = typeof candidate.title === 'string' ? candidate.title : '';
  const refined =
    typeof candidate.refinedVolumeOrWeight === 'string'
      ? candidate.refinedVolumeOrWeight
      : '';
  const withUnit = extractWeightBase(`${title} ${refined}`);
  if (withUnit !== null) return withUnit;
  const bare = refined.match(/\d+(?:[.,]\d+)?/);
  if (!bare) return null;
  const amount = Number(bare[0].replace(',', '.'));
  return Number.isFinite(amount) ? Math.round(amount) : null;
}

/**
 * Aday puanı: başlık token kapsama + marka + gramaj.
 * Gramajlar biliniyor ve farklıysa aday reddedilir (-1); farklı gramaj
 * asla aynı ürün sayılmaz. Marka biliniyor ama adayda yoksa ceza verilir.
 */
export function scoreLiveCandidate(
  product: Product,
  keywords: string,
  candidate: LiveSearchCandidate,
): number {
  const title = typeof candidate.title === 'string' ? candidate.title : '';
  const brand = typeof candidate.brand === 'string' ? candidate.brand : '';
  const refined =
    typeof candidate.refinedVolumeOrWeight === 'string' ? candidate.refinedVolumeOrWeight : '';

  const productTokens = Array.from(new Set(tokenizeForMatch(`${keywords} ${product.brand}`)));
  if (productTokens.length === 0) return -1;
  const candidateTokens = new Set(tokenizeForMatch(`${title} ${brand} ${refined}`));
  const matched = productTokens.filter((token) => candidateTokens.has(token)).length;
  const productWeight = extractWeightBase(product.name);
  const candidateWeight = candidateWeightBase(candidate);
  if (productWeight !== null && candidateWeight !== null && productWeight !== candidateWeight) {
    return -1;
  }

  const exactWeightMatch = productWeight !== null && candidateWeight === productWeight;
  if (matched < 2 && !(exactWeightMatch && matched >= 1)) return -1;
  const coverage = matched / productTokens.length;

  let score = coverage * 0.55;
  if (exactWeightMatch) score += 0.35;

  const foldedBrand = foldText(product.brand);
  if (foldedBrand) {
    const inCandidate = foldText(`${brand} ${title}`).includes(foldedBrand);
    score += inCandidate ? 0.25 : -0.25;
  }
  return score;
}

function normalizeIndexTime(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    const date = new Date(value > 1e11 ? value : value * 1000);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? undefined : new Date(time).toISOString();
  }
  return undefined;
}

async function loadCachedPrices(productId: string): Promise<MarketPrice[]> {
  try {
    const rows = await sqliteLoadCompetitorPricesForProduct(productId);
    return rows.map(competitorRecordToMarketPrice);
  } catch {
    return [];
  }
}

async function resolveLiveLocation(
  location?: LivePriceLocation,
): Promise<LivePriceLocation> {
  if (location) return sanitizeLiveLocation(location);
  const prefs = await loadPreferences();
  return sanitizeLiveLocation(prefs.livePrices);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function postMarketFiyati(
  url: string,
  body: Record<string, unknown>,
  attempt = 0,
): Promise<LiveSearchCandidate[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LIVE_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: LIVE_REQUEST_HEADERS,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`Canlı fiyat API ${response.status} döndü.`);
    const payload = (await response.json()) as { content?: unknown } | null;
    return Array.isArray(payload?.content) ? (payload.content as LiveSearchCandidate[]) : [];
  } catch (error) {
    if (attempt < 1) {
      await sleep(LIVE_RETRY_DELAY_MS);
      return postMarketFiyati(url, body, attempt + 1);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function queryMarketFiyatiByBarcode(
  barcode: string,
  location: LivePriceLocation,
): Promise<LiveSearchCandidate[]> {
  return postMarketFiyati(LIVE_IDENTITY_API_URL, {
    identity: barcode,
    identityType: 'barcode',
    latitude: location.latitude,
    longitude: location.longitude,
    distance: location.distance,
  });
}

async function queryMarketFiyatiApi(
  keywords: string,
  location: LivePriceLocation,
  size: number,
): Promise<LiveSearchCandidate[]> {
  return postMarketFiyati(LIVE_PRICE_API_URL, {
    keywords,
    pages: 0,
    size,
    latitude: location.latitude,
    longitude: location.longitude,
    distance: location.distance,
  });
}

/**
 * BİM, A101, Tarım Kredi gibi zincirler kendi özel markalarını (Dost, Birşah, Tarsüt vb.)
 * sattığı için aynı marka bulunamadığında "ürün tipi + aynı gramaj" ile muadil sorgusu üretir.
 * Örn: "İÇİM YOĞURT TAM YAĞLI 1KGx8" -> { query: "yoğurt 1 kg", coreWord: "yogurt" }
 */
function buildGenericEquivalentQuery(
  product: Pick<Product, 'name' | 'brand' | 'category'>,
): { query: string; coreWord: string } | null {
  const weight = extractWeightBase(product.name);
  let cleaned = cleanSearchKeywords(product);
  const foldedBrand = foldText(product.brand);
  if (foldedBrand) {
    cleaned = cleaned
      .split(/\s+/)
      .filter((w) => foldText(w) !== foldedBrand)
      .join(' ');
  }
  const nonNumeric = cleaned
    .split(/\s+/)
    .filter((w) => w.length > 1 && !/^\d+(?:[.,]\d+)?$/.test(w));
  const coreRaw = nonNumeric[0] ?? product.category.split(/\s+/)[0] ?? '';
  const coreWord = foldText(coreRaw);
  if (coreWord.length < 2) return null;

  let weightLabel = '';
  if (weight !== null) {
    const isLiquid = /(sut|ayran|kefir|su|soda|kola|gazoz|icecek|yag|salgam)/.test(
      foldText(`${product.name} ${product.category}`),
    );
    if (weight >= 1000 && weight % 1000 === 0) {
      weightLabel = `${weight / 1000} ${isLiquid ? 'Lt' : 'Kg'}`;
    } else {
      weightLabel = `${weight} ${isLiquid ? 'Ml' : 'Gr'}`;
    }
  }
  const query = `${coreRaw} ${weightLabel}`.trim();
  return { query, coreWord };
}

const TARGET_CHAIN_IDS = ['bim', 'a101', 'tarim_kredi', 'migros', 'sok', 'carrefour'] as const;

function collectDepotsIntoMap(
  depots: LiveDepotInfo[],
  targetMap: Map<
    string,
    {
      marketId: string;
      marketName: string;
      price: number;
      discount: boolean;
      promotionText?: string;
      updatedAt?: string;
    }
  >,
  onlyMissing: boolean,
): void {
  for (const depot of depots) {
    const apiId = typeof depot.marketAdi === 'string' ? depot.marketAdi : '';
    const market = marketByApiId(apiId);
    if (!market) continue;
    if (onlyMissing && targetMap.has(market.id)) continue;
    const price = Number(depot.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const hasDiscount = depot.discount === true;
    const promo =
      typeof depot.promotionText === 'string' && depot.promotionText.trim()
        ? depot.promotionText.trim()
        : undefined;
    const current = targetMap.get(market.id);
    if (!current || price < current.price) {
      targetMap.set(market.id, {
        marketId: market.id,
        marketName: market.name,
        price: round2(price),
        discount: hasDiscount || Boolean(promo),
        promotionText: promo,
        updatedAt: normalizeIndexTime(depot.indexTime),
      });
    }
  }
}
/**
 * Tek ürün için marketfiyati.org.tr'den canlı fiyat çeker.
 * 1) Önce barkodla birebir (/api/v2/searchByIdentity), yoksa ürün adıyla (/api/v2/search) arar.
 * 2) BİM, A101, Tarım Kredi, Migros veya ŞOK eksik kaldıysa aynı ürün tipi + aynı gramajla
 *    muadil canlı fiyatları (ör. Dost / Birşah / Tarım Kredi) tamamlar.
 */
export async function fetchLiveMarketPrices(
  product: Product,
  options?: { location?: LivePriceLocation },
): Promise<LivePriceFetchResult> {
  const cleanBarcode = product.barcode.replace(/\D/g, '');
  const queries = buildSearchQueries(product);
  const keywords = queries[0] ?? cleanBarcode;
  const cached = () => loadCachedPrices(product.id);
  if (!cleanBarcode && queries.length === 0) {
    return { productId: product.id, prices: await cached(), fromApi: false, keywords, error: 'no-match' };
  }

  let location: LivePriceLocation;
  try {
    location = await resolveLiveLocation(options?.location);
  } catch {
    location = sanitizeLiveLocation(undefined);
  }

  let best: LiveSearchCandidate | null = null;
  let bestScore = LIVE_MATCH_MIN_SCORE;
  let usedKeywords = keywords;

  try {
    // 1. Öncelik: Barkod ile %100 birebir eşleşme (/api/v2/searchByIdentity)
    if (cleanBarcode.length >= 8) {
      const byBarcode = await queryMarketFiyatiByBarcode(cleanBarcode, location).catch(
        () => [] as LiveSearchCandidate[],
      );
      const withDepots = byBarcode.find(
        (c) => Array.isArray(c.productDepotInfoList) && c.productDepotInfoList.length > 0,
      );
      if (withDepots) {
        best = withDepots;
        usedKeywords = cleanBarcode;
      }
    }

    // 2. Yedek: Barkodla bulunamazsa ürün adı + gramaj araması (/api/v2/search)
    if (!best) {
      for (let i = 0; i < queries.length; i += 1) {
        const q = queries[i];
        const size = i === 0 ? 12 : 25;
        const candidates = await queryMarketFiyatiApi(q, location, size);
        for (const candidate of candidates) {
          const score = scoreLiveCandidate(product, keywords, candidate);
          if (score >= bestScore) {
            bestScore = score;
            best = candidate;
            usedKeywords = q;
          }
        }
        if (best) break;
      }
    }
  } catch (error) {
    console.warn('Canlı market fiyatları çekilemedi:', error);
    return {
      productId: product.id,
      prices: await cached(),
      fromApi: false,
      keywords: usedKeywords,
      error: error instanceof Error ? error.message : 'network',
    };
  }
  const lowestByMarket = new Map<
    string,
    {
      marketId: string;
      marketName: string;
      price: number;
      discount: boolean;
      promotionText?: string;
      updatedAt?: string;
    }
  >();

  if (best) {
    const depots = Array.isArray(best.productDepotInfoList)
      ? (best.productDepotInfoList as LiveDepotInfo[])
      : [];
    collectDepotsIntoMap(depots, lowestByMarket, false);
  }

  // BİM, A101, Tarım Kredi, Migros, ŞOK eksikse aynı gramajdaki muadil ürünlerden tamamla.
  const hasMissingChains = TARGET_CHAIN_IDS.some((id) => !lowestByMarket.has(id));
  if (hasMissingChains) {
    const generic = buildGenericEquivalentQuery(product);
    if (generic) {
      try {
        const productWeight = extractWeightBase(product.name);
        const equivCandidates = await queryMarketFiyatiApi(generic.query, location, 25);
        const matchingEquiv = equivCandidates.filter((c) => {
          const title = typeof c.title === 'string' ? c.title : '';
          if (!foldText(title).includes(generic.coreWord)) return false;
          if (productWeight !== null) {
            const cw = candidateWeightBase(c);
            if (cw !== null && cw !== productWeight) return false;
          }
          return true;
        });
        for (const candidate of matchingEquiv) {
          const depots = Array.isArray(candidate.productDepotInfoList)
            ? (candidate.productDepotInfoList as LiveDepotInfo[])
            : [];
          collectDepotsIntoMap(depots, lowestByMarket, true);
          if (!best && depots.length > 0) best = candidate;
        }
      } catch {
        // Muadil araması başarısız olursa mevcut birebir sonuçlarla devam edilir.
      }
    }
  }

  if (lowestByMarket.size === 0) {
    return { productId: product.id, prices: await cached(), fromApi: false, keywords: usedKeywords, error: 'no-match' };
  }

  try {
    await sqliteUpsertCompetitorPricesBatch(
      Array.from(lowestByMarket.values()).map((entry) => ({
        productId: product.id,
        barcode: product.barcode,
        marketName: entry.marketName,
        marketId: entry.marketId,
        source: 'api' as const,
        price: entry.price,
        discount: entry.discount,
        promotionText: entry.promotionText,
        updatedAt: entry.updatedAt,
      })),
    );
    const savedRows = await sqliteLoadCompetitorPricesForProduct(product.id);
    if (savedRows.length > 0) {
      void upsertCloudCompetitorPrices(savedRows).catch((err) =>
        console.warn('Canlı fiyatlar buluta eşitlenemedi:', err),
      );
    }
  } catch (error) {
    console.warn('Canlı fiyatlar önbelleğe yazılamadı:', error);
    return {
      productId: product.id,
      prices: await cached(),
      fromApi: false,
      keywords,
      error: error instanceof Error ? error.message : 'cache',
    };
  }

  let savedImageUrl: string | undefined;
  const candidateImage =
    typeof best?.imageUrl === 'string' && /^https?:\/\//i.test(best.imageUrl.trim())
      ? best.imageUrl.trim()
      : undefined;
  if (candidateImage && (!product.imageUrl || !product.imageUrl.trim())) {
    const updated = await sqliteUpdateProductImageIfEmpty(product.id, candidateImage).catch(
      () => false,
    );
    if (updated) savedImageUrl = candidateImage;
  }

  return {
    productId: product.id,
    prices: await cached(),
    fromApi: true,
    keywords: usedKeywords,
    matchedTitle: typeof best?.title === 'string' ? best.title : undefined,
    matchedBrand: typeof best?.brand === 'string' ? best.brand : undefined,
    imageUrl: savedImageUrl,
  };
}

export interface BulkLivePricesSummary {
  results: { product: Product; result: LivePriceFetchResult }[];
  /** API'den eşleşip güncellenen ürün sayısı. */
  updatedCount: number;
  total: number;
}

/**
 * Çoklu ürün için canlı fiyatları kuyrukla çeker: en fazla `concurrency`
 * (varsayılan 3, en çok 4) eşzamanlı istek gider; rate-limit dostudur.
 * Bir ürünün hatası diğerlerini durdurmaz.
 */
export async function fetchLiveMarketPricesForProducts(
  products: Product[],
  options?: {
    location?: LivePriceLocation;
    concurrency?: number;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<BulkLivePricesSummary> {
  const total = products.length;
  const results: { product: Product; result: LivePriceFetchResult }[] = new Array(total);
  if (total === 0) return { results: [], updatedCount: 0, total: 0 };

  const location = await resolveLiveLocation(options?.location).catch(() =>
    sanitizeLiveLocation(undefined),
  );
  const concurrency = Math.min(2, Math.max(1, Math.round(options?.concurrency ?? 1)));
  let nextIndex = 0;
  let done = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= total) return;
      if (index > 0) await sleep(220);
      const product = products[index];
      const result = await fetchLiveMarketPrices(product, { location }).catch(
        async (): Promise<LivePriceFetchResult> => ({
          productId: product.id,
          prices: await loadCachedPrices(product.id),
          fromApi: false,
          keywords: cleanSearchKeywords(product),
          error: 'network',
        }),
      );
      results[index] = { product, result };
      done += 1;
      options?.onProgress?.(done, total);
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));
  return {
    results,
    updatedCount: results.filter((entry) => entry.result.fromApi).length,
    total,
  };
}

const META_LAST_AUTO_LIVE_SYNC = 'last_auto_live_sync_v2_at';
const AUTO_SYNC_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 saatte bir otomatik tazeleme
const AUTO_SYNC_BATCH_SIZE = 60;

let activeAutoSync: Promise<BulkLivePricesSummary | null> | null = null;

/**
 * Arka planda buton gerektirmeden rakip fiyatları otomatik günceller.
 * Önbellekte hiç fiyatı olmayan ürünlere ve favorilere öncelik verir;
 * son güncellemeden bu yana 4 saat geçmediyse (ve force:true değilse) atlar.
 */
export function maybeAutoRefreshCompetitorPrices(
  products: Product[],
  options?: { favoriteIds?: string[]; force?: boolean },
): Promise<BulkLivePricesSummary | null> {
  if (products.length === 0) return Promise.resolve(null);
  if (activeAutoSync) return activeAutoSync;

  activeAutoSync = (async () => {
    try {
      const existing = await sqliteLoadCompetitorPrices().catch(() => [] as CompetitorPriceRecord[]);
      const cachedProductIds = new Set(existing.map((r) => r.productId));
      const uncached = products.filter((p) => !cachedProductIds.has(p.id));

      if (!options?.force && uncached.length === 0) {
        const lastRaw = await sqliteGetMeta(META_LAST_AUTO_LIVE_SYNC).catch(() => null);
        const lastTime = lastRaw ? new Date(lastRaw).getTime() : 0;
        if (Number.isFinite(lastTime) && Date.now() - lastTime < AUTO_SYNC_INTERVAL_MS) {
          return null;
        }
      }

      const favSet = new Set(options?.favoriteIds ?? []);
      const prioritized = [
        ...uncached.filter((p) => favSet.has(p.id)),
        ...uncached.filter((p) => !favSet.has(p.id)),
        ...products.filter((p) => cachedProductIds.has(p.id) && favSet.has(p.id)),
        ...products.filter((p) => cachedProductIds.has(p.id) && !favSet.has(p.id)),
      ].slice(0, AUTO_SYNC_BATCH_SIZE);

      const summary = await fetchLiveMarketPricesForProducts(prioritized, {
        concurrency: 1,
      });
      await sqliteSetMeta(META_LAST_AUTO_LIVE_SYNC, new Date().toISOString()).catch(
        () => undefined,
      );
      return summary;
    } catch (error) {
      console.warn('Otomatik canlı fiyat güncellemesi başarısız:', error);
      return null;
    } finally {
      activeAutoSync = null;
    }
  })();

  return activeAutoSync;
}

export interface DiscountDeal {
  id: string;
  product: Product;
  marketName: string;
  price: number;
  previousPrice?: number;
  ourPrice: number;
  reason: 'discount' | 'drop' | 'cheaper';
  promotionText?: string;
  dropPercent?: number;
  updatedAt: string;
}

/**
 * İndirim günü / ani fiyat düşüşü tespiti:
 * 1) marketfiyati.org.tr'de indirimli (discount:true veya promotionText)
 * 2) Önceki fiyata göre fiyatı düşenler (previousPrice > price)
 * 3) Bizim satış fiyatımızdan en az %10 daha ucuz olan kampanyalı/düşük fiyatlar
 */
export function findDiscountDeals(
  products: Product[],
  records: CompetitorPriceRecord[],
): DiscountDeal[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const bestPerProduct = new Map<string, DiscountDeal>();

  const priorityOf = (reason: DiscountDeal['reason']) =>
    reason === 'discount' ? 3 : reason === 'drop' ? 2 : 1;

  for (const row of records) {
    const product = byId.get(row.productId);
    if (!product) continue;

    let reason: DiscountDeal['reason'] | null = null;
    let dropPercent: number | undefined;

    if (row.discount || row.promotionText) {
      reason = 'discount';
      if (row.previousPrice && row.previousPrice > row.price) {
        dropPercent = Math.round(((row.previousPrice - row.price) / row.previousPrice) * 100);
      }
    } else if (row.previousPrice && row.previousPrice > row.price) {
      reason = 'drop';
      dropPercent = Math.round(((row.previousPrice - row.price) / row.previousPrice) * 100);
    } else if (product.salePrice > 0 && row.price <= product.salePrice * 0.9) {
      reason = 'cheaper';
      dropPercent = Math.round(((product.salePrice - row.price) / product.salePrice) * 100);
    }

    if (!reason) continue;

    const deal: DiscountDeal = {
      id: row.id,
      product,
      marketName: row.marketName,
      price: row.price,
      previousPrice: row.previousPrice,
      ourPrice: product.salePrice,
      reason,
      promotionText: row.promotionText,
      dropPercent,
      updatedAt: row.updatedAt,
    };

    const existing = bestPerProduct.get(product.id);
    if (
      !existing ||
      priorityOf(deal.reason) > priorityOf(existing.reason) ||
      (priorityOf(deal.reason) === priorityOf(existing.reason) && deal.price < existing.price)
    ) {
      bestPerProduct.set(product.id, deal);
    }
  }

  return Array.from(bestPerProduct.values()).sort((a, b) => {
    const pDiff = priorityOf(b.reason) - priorityOf(a.reason);
    if (pDiff !== 0) return pDiff;
    return (b.dropPercent ?? 0) - (a.dropPercent ?? 0);
  });
}

export const marketPriceService = {
  /** Ürünün rakip market fiyatları (yerel kayıtlar veya API). */
  async getCompetitorPrices(product: Product): Promise<MarketPrice[]> {
    if (isApiMode) {
      try {
        const rows = !product.barcode.trim()
          ? // Barkodsuz ürün: eşleştirme sunucuda ürün kimliği üzerinden yapılır.
            await apiClient.get<MarketPriceResponse[]>(endpoints.marketPrices(product.id))
          : await apiClient.get<MarketPriceResponse[]>(
              endpoints.marketPricesByBarcode(product.barcode),
            );
        const remote = rows.map(normalizeResponse);
        if (remote.length > 0) return remote;
        // Uzakta kayıt yoksa canlı API önbelleğine / elle girilenlere düşülür.
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    }
    if (await isCloudEnabled()) {
      try {
        const cloudRows = await fetchCloudCompetitorPrices(product.id);
        if (cloudRows && cloudRows.length > 0) {
          await sqliteUpsertCompetitorPricesBatch(
            cloudRows.map((r) => ({
              productId: r.productId,
              barcode: r.barcode,
              marketName: r.marketName,
              marketId: r.marketId,
              source: r.source,
              price: r.price,
              updatedAt: r.updatedAt,
            })),
          ).catch(() => undefined);
          return cloudRows.map(competitorRecordToMarketPrice);
        }
      } catch (error) {
        console.warn('Bulut rakip fiyatları okunamadı:', error);
      }
    }
    const rows = await sqliteLoadCompetitorPricesForProduct(product.id);
    return rows.map(competitorRecordToMarketPrice);
  },

  async addCompetitorPrice(input: {
    id?: string;
    product: Product;
    marketName: string;
    price: number;
  }): Promise<MarketPrice> {
    const record = await sqliteUpsertCompetitorPrice({
      id: input.id,
      productId: input.product.id,
      barcode: input.product.barcode,
      marketName: input.marketName,
      marketId: resolveMarketId({ marketName: input.marketName }) ?? '',
      source: 'local',
      price: input.price,
    });
    void upsertCloudCompetitorPrices([record]).catch((err) =>
      console.warn('Rakip fiyatı buluta eşitlenemedi:', err),
    );
    return competitorRecordToMarketPrice(record);
  },

  async deleteCompetitorPrice(id: string): Promise<void> {
    await sqliteDeleteCompetitorPrice(id);
    void deleteCloudCompetitorPrice(id).catch((err) =>
      console.warn('Rakip fiyatı silme buluta eşitlenemedi:', err),
    );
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
        const cached = await loadCachedPrices(product.id);
        return buildComparison(product, ourMarketName, cached);
      }
    }
    const local = await this.getCompetitorPrices(product).catch(() => [] as MarketPrice[]);
    return buildComparison(product, ourMarketName, local);
  },

  /** marketfiyati.org.tr'den tek ürünün canlı fiyatlarını çekip önbellekler. */
  fetchLiveMarketPrices(product: Product, options?: { location?: LivePriceLocation }) {
    return fetchLiveMarketPrices(product, options);
  },

  /** Çoklu ürün için kuyruklu toplu canlı fiyat çekimi. */
  fetchLiveMarketPricesForProducts(
    products: Product[],
    options?: {
      location?: LivePriceLocation;
      concurrency?: number;
      onProgress?: (done: number, total: number) => void;
    },
  ) {
    return fetchLiveMarketPricesForProducts(products, options);
  },

  buildComparison,
};

export async function fetchComparison(
  product: Product,
  ourMarketName: string,
): Promise<PriceComparison> {
  return marketPriceService.fetchComparison(product, ourMarketName);
}

/** Toplu canlı çekim için kısa takma ad. */
export const fetchLivePricesForProducts = fetchLiveMarketPricesForProducts;

export { OUR_MARKET_ID };