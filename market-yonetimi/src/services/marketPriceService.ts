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
  updateCloudProductImageIfEmpty,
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

/**
 * Ürün adındaki veya API gramaj bilgisindeki toplam gramajı (gr / ml) çıkarır.
 * - Türkçe binlik noktalı gramajları ("2.750 GR" -> 2750) doğru çözer.
 * - Çoklu tüketici paketlerini ("200ML 6x4" -> 1200, "1LT 4x3" -> 4000,
 *   "3X180GRX4" -> 540, "60GR 4x6" -> 240, "4'lü 100 Gr" -> 400) çarpar.
 * - Tekil koli eklerini ("500GRx18", "200ML x27") tek birim olarak bırakır.
 */
export function extractWeightBase(name: string): number | null {
  const normalized = name
    // "2.750 GR" / "1.500 ML" gibi binlik noktalı gramajları düzelt (kg/lt hariç).
    .replace(/(\d)\.(\d{3})\s*(gr|g|ml)\b/gi, '$1$2 $3');

  // 1) Önek çoklu paket: "3X180GR", "4x1 Lt", "6 x 200 ml"
  const prefixPack = normalized.match(
    /(?:^|[^0-9a-zA-Z])(\d{1,2})\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(kg|gr|g|ml|lt|l|cl)(?:\b|(?=[x×*]))/i,
  );
  if (prefixPack) {
    const count = Number(prefixPack[1]);
    const amount = Number(prefixPack[2].replace(',', '.'));
    if (Number.isFinite(count) && count >= 2 && count <= 24 && Number.isFinite(amount) && amount > 0) {
      const unit = prefixPack[3].toLocaleLowerCase('tr-TR');
      const base =
        unit === 'kg' || unit === 'l' || unit === 'lt'
          ? amount * 1000
          : unit === 'cl'
            ? amount * 10
            : amount;
      return Math.round(count * base);
    }
  }

  // 2) Standart gramaj + opsiyonel tüketici çoklu paketi ("200ML 6x4", "1LT 4x3", "40 GR 6X8")
  const match = normalized.match(
    /(\d+(?:[.,]\d+)?)\s*(kg|gr|g|ml|lt|l|cl)(?:\b|(?=[x×*\d]))(?:\s*(\d{1,2})\s*[x×*]\s*\d+)?/i,
  );
  if (!match) return null;
  const amount = Number(match[1].replace(',', '.'));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = match[2].toLocaleLowerCase('tr-TR');
  let base =
    unit === 'kg' || unit === 'l' || unit === 'lt'
      ? amount * 1000
      : unit === 'cl'
        ? amount * 10
        : amount;

  const packCountRaw = match[3] ? Number(match[3]) : NaN;
  if (Number.isFinite(packCountRaw) && packCountRaw >= 2 && packCountRaw <= 12) {
    base *= packCountRaw;
  } else {
    // Perakende çoklu ekler: "4'lü", "6'lı", "3'lü"
    const liMatch = normalized.match(/\b(\d{1,2})\s*['’]\s*(?:li|lu|lü|lı)\b/i);
    const liCount = liMatch ? Number(liMatch[1]) : NaN;
    if (Number.isFinite(liCount) && liCount >= 2 && liCount <= 12) {
      base *= liCount;
    }
  }

  return Math.round(base);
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
const LIVE_RETRY_DELAY_MS = 1_800;
const LIVE_RATE_LIMIT_DELAY_MS = 3_500;
const LIVE_QUERY_CACHE_TTL_MS = 20 * 60 * 1000;
/** Aday eşleşmesi için gereken en düşük benzerlik puanı. */
const LIVE_MATCH_MIN_SCORE = 0.42;

const liveSearchCache = new Map<string, { at: number; items: LiveSearchCandidate[] }>();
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

/** Adayın gramajı: başlık/refined alanından birimli ağırlık/hacim. */
function candidateWeightBase(candidate: LiveSearchCandidate): number | null {
  const title = typeof candidate.title === 'string' ? candidate.title : '';
  const refined =
    typeof candidate.refinedVolumeOrWeight === 'string'
      ? candidate.refinedVolumeOrWeight
      : '';
  // Önce başlıkta çoklu paket + birim ara ("4x1 Lt", "6x200 Ml", "500 Gr").
  const fromTitle = extractWeightBase(title);
  if (fromTitle !== null) return fromTitle;
  const fromRefined = extractWeightBase(refined);
  if (fromRefined !== null) return fromRefined;
  // "1 Adet" gibi gramaj içermeyen metinler asla ağırlık sayılmaz.
  return null;
}

/**
 * Alt tür uyumluluk denetimi: farklı et/süt/peynir/aroma alt türlerinin
 * birbirine karışmasını engeller (ör. Süzme Yoğurt ≠ Doğal Yoğurt,
 * Dana Sucuk ≠ Piliç Sucuk, Hindi Salam ≠ Dana Salam, Çilekli ≠ Sade).
 */
function hasConflictingSubtype(productText: string, candidateText: string): boolean {
  const p = foldText(productText);
  const c = foldText(candidateText);

  // Et türü kesinlikle karışmamalı.
  const meats = [
    ['dana', 'sigir'],
    ['pilic', 'tavuk'],
    ['hindi'],
  ];
  const pMeat = meats.findIndex((group) => group.some((w) => p.includes(w)));
  const cMeat = meats.findIndex((group) => group.some((w) => c.includes(w)));
  if (pMeat >= 0 && cMeat >= 0 && pMeat !== cMeat) return true;

  // Süzme yoğurt vs normal yoğurt.
  if (p.includes('yogurt') && c.includes('yogurt')) {
    if (p.includes('suzme') !== c.includes('suzme')) return true;
    if (p.includes('kaymakli') && !c.includes('kaymakli') && !c.includes('tava')) return true;
    if (!p.includes('kaymakli') && (c.includes('kaymakli') || c.includes('comlek'))) return true;
    if (p.includes('meyveli') !== c.includes('meyveli')) return true;
  }

  // Laktozsuz / organik / protein.
  if (p.includes('laktozsuz') !== c.includes('laktozsuz')) return true;
  if (p.includes('organik') !== c.includes('organik')) return true;
  if (p.includes('protein') !== c.includes('protein')) return true;

  // Şarküteri ürün tipleri birbirine karışmamalı.
  const deliTypes = ['sucuk', 'salam', 'sosis', 'jambon', 'fume', 'kavurma', 'pastirma', 'doner', 'kofte'];
  const pDeli = deliTypes.find((w) => p.includes(w));
  if (pDeli && !c.includes(pDeli)) return true;

  // Peynir tipleri birbirine karışmamalı.
  const isSpreadOrTriangle = p.includes('ucgen') || p.includes('krem peynir');
  const cheeseStrict = ['labne', 'mozzarella', 'cheddar', 'gouda', 'ucgen', 'kasar', 'tost', 'burger'];
  for (const ch of cheeseStrict) {
    if (p.includes(ch) && !c.includes(ch)) {
      // Cheddarlı üçgen/krem peynirde cheddar yalnızca aromadır; blok cheddar şartı aranmaz.
      if (ch === 'cheddar' && isSpreadOrTriangle) continue;
      // Burger peyniri cheddar ile eşleşebilir, tost peyniri kaşarla eşleşebilir.
      if (ch === 'burger' && c.includes('cheddar')) continue;
      if (ch === 'tost' && c.includes('kasar')) continue;
      return true;
    }
  }
  if (!p.includes('krem') && c.includes('krem peynir')) return true;
  if (p.includes('beyaz peynir') && (c.includes('kasar') || c.includes('labne') || c.includes('tost'))) {
    return true;
  }

  // Aromalı vs sade içecekler/sütler/kefirler.
  const flavors = [
    'cilek',
    'muz',
    'cikolata',
    'kakao',
    'vanilya',
    'orman',
    'seftali',
    'mango',
    'aronya',
    'karadut',
    'visne',
    'ahududu',
    'kahve',
    'kayisi',
    'elma',
    'biskuvi',
    'murver',
    'mersin',
    'hibiskus',
    'meyveli',
    'aromali',
  ];
  const pFlavored = flavors.some((f) => p.includes(f));
  const cFlavored = flavors.some((f) => c.includes(f));
  if (pFlavored !== cFlavored) return true;

  // Soslar/kahvaltılıklar birbirine karışmamalı.
  if (p.includes('ketcap') && !c.includes('ketcap')) return true;
  if (p.includes('mayonez') && !c.includes('mayonez')) return true;
  if (p.includes('santi') && !c.includes('santi')) return true;
  if (!p.includes('santi') && c.includes('santi')) return true;
  if (p.includes('recel') && !c.includes('recel')) return true;
  if (p.includes('puding') && !c.includes('puding')) return true;

  return false;
}

/**
 * Aday puanı: başlık token kapsama + marka + gramaj + alt tür uyumu.
 * Gramajlar biliniyor ve farklıysa (veya adayda gramaj yoksa) reddedilir (-1).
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
  if (productWeight !== null) {
    if (candidateWeight === null || productWeight !== candidateWeight) return -1;
  }

  if (hasConflictingSubtype(`${product.name} ${product.category}`, `${title} ${brand}`)) {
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
    if (response.status === 429) {
      if (attempt < 2) {
        await sleep(LIVE_RATE_LIMIT_DELAY_MS * (attempt + 1));
        return postMarketFiyati(url, body, attempt + 1);
      }
      throw new Error('Canlı fiyat API hız sınırına ulaştı (429).');
    }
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
  const key = `bc:${barcode}:${location.latitude.toFixed(2)},${location.longitude.toFixed(2)}`;
  const cached = liveSearchCache.get(key);
  if (cached && Date.now() - cached.at < LIVE_QUERY_CACHE_TTL_MS) {
    return cached.items;
  }
  const items = await postMarketFiyati(LIVE_IDENTITY_API_URL, {
    identity: barcode,
    identityType: 'barcode',
    latitude: location.latitude,
    longitude: location.longitude,
    distance: location.distance,
  });
  liveSearchCache.set(key, { at: Date.now(), items });
  return items;
}

async function queryMarketFiyatiApi(
  keywords: string,
  location: LivePriceLocation,
  size: number,
): Promise<LiveSearchCandidate[]> {
  const key = `kw:${foldText(keywords)}:${size}:${location.latitude.toFixed(2)},${location.longitude.toFixed(2)}`;
  const cached = liveSearchCache.get(key);
  if (cached && Date.now() - cached.at < LIVE_QUERY_CACHE_TTL_MS) {
    return cached.items;
  }
  const items = await postMarketFiyati(LIVE_PRICE_API_URL, {
    keywords,
    pages: 0,
    size,
    latitude: location.latitude,
    longitude: location.longitude,
    distance: location.distance,
  });
  liveSearchCache.set(key, { at: Date.now(), items });
  return items;
}

interface EquivalentPlan {
  /** Tam gramajla sorgu (örn. "dana sucuk 200 gr"). */
  exactQuery: string;
  /** Geniş sorgu (örn. "dana sucuk") — eksik zincirler için yakın gramaj (±25%) araması. */
  broadQuery: string;
  /** Aday başlığında geçmesi gereken çekirdek kelimelerden en az biri. */
  requiredAny: string[];
  /** Yakın gramaj toleransı (ör. 0.25 = ±%25). */
  weightTolerance: number;
}

function formatWeightLabel(weight: number, isLiquid: boolean): string {
  if (weight >= 1000 && weight % 1000 === 0) {
    return `${weight / 1000} ${isLiquid ? 'Lt' : 'Kg'}`;
  }
  if (weight === 1500) {
    return isLiquid ? '1.5 Lt' : '1500 Gr';
  }
  return `${weight} ${isLiquid ? 'Ml' : 'Gr'}`;
}

/**
 * Tüm markalar (İçim, İçimino, President, Namet, Sofram, Masterini,
 * Dolcia, Alpimilk, Ice Break ve yeni eklenecek tedarikçi ürünleri) için
 * temiz Türkçe ürün tipi ve muadil arama planı üretir.
 */
function buildEquivalentPlan(
  product: Pick<Product, 'name' | 'brand' | 'category'>,
): EquivalentPlan | null {
  const full = foldText(`${product.name} ${product.category}`);
  const weight = extractWeightBase(product.name);
  const isLiquid = /(sut|ayran|kefir|kahve|icecek|milkshake|krema|kremsos|santi|su|soda|kola|gazoz|yag|salgam)/.test(
    full,
  );

  const meatPrefix = full.includes('pilic') || full.includes('tavuk')
    ? 'piliç '
    : full.includes('hindi')
      ? 'hindi '
      : full.includes('dana')
        ? 'dana '
        : '';

  let baseType = '';
  let requiredAny: string[] = [];
  let weightTolerance = 0.25;

  if (full.includes('sucuk')) {
    baseType = `${meatPrefix}sucuk`;
    requiredAny = ['sucuk'];
  } else if (full.includes('salam')) {
    baseType = `${meatPrefix}salam`;
    requiredAny = ['salam'];
  } else if (full.includes('sosis')) {
    baseType = `${meatPrefix}sosis`;
    requiredAny = ['sosis'];
  } else if (full.includes('jambon')) {
    baseType = `${meatPrefix}jambon`;
    requiredAny = ['jambon'];
  } else if (full.includes('fume')) {
    baseType = `${meatPrefix}füme`;
    requiredAny = ['fume'];
  } else if (full.includes('kavurma')) {
    baseType = `${meatPrefix}kavurma`;
    requiredAny = ['kavurma'];
  } else if (full.includes('pastirma')) {
    baseType = 'pastırma';
    requiredAny = ['pastirma'];
  } else if (full.includes('doner')) {
    baseType = 'döner';
    requiredAny = ['doner'];
  } else if (full.includes('kofte')) {
    baseType = 'köfte';
    requiredAny = ['kofte'];
  } else if (full.includes('ketcap')) {
    baseType = 'ketçap';
    requiredAny = ['ketcap'];
  } else if (full.includes('mayonez')) {
    baseType = 'mayonez';
    requiredAny = ['mayonez'];
  } else if (full.includes('santi')) {
    baseType = 'krem şanti';
    requiredAny = ['santi'];
  } else if (full.includes('recel')) {
    baseType = full.includes('visne') ? 'vişne reçeli' : full.includes('cilek') ? 'çilek reçeli' : 'reçel';
    requiredAny = ['recel'];
  } else if (/\bbal\b/.test(full)) {
    baseType = 'çiçek balı';
    requiredAny = ['bal'];
  } else if (full.includes('ice break') || full.includes('kahve icecegi') || full.includes('latte') || full.includes('mocha')) {
    baseType = full.includes('mocha') ? 'soğuk kahve mocha' : 'soğuk kahve';
    requiredAny = ['kahve', 'latte', 'mocha'];
    weightTolerance = 0.35;
  } else if (full.includes('puding')) {
    baseType = full.includes('cikolata') || full.includes('kakao')
      ? 'çikolatalı puding'
      : full.includes('cilek')
        ? 'çilekli puding'
        : full.includes('muz')
          ? 'muzlu puding'
          : 'puding';
    requiredAny = ['puding'];
    weightTolerance = 0.3;
  } else if (full.includes('buyume kupu') || full.includes('buy. kupu')) {
    baseType = 'meyveli yoğurt';
    requiredAny = ['yogurt', 'danino', 'icimino', 'kupu'];
    weightTolerance = 0.35;
  } else if (full.includes('milkshake')) {
    baseType = 'milkshake';
    requiredAny = ['milkshake', 'sut'];
    weightTolerance = 0.3;
  } else if (full.includes('probiyotik') || full.includes('prob.ic') || full.includes('prob. ic')) {
    baseType = 'probiyotik içecek';
    requiredAny = ['probiyotik', 'activia', 'kefir'];
    weightTolerance = 0.3;
  } else if (full.includes('kefir')) {
    baseType = full.includes('laktozsuz') ? 'laktozsuz kefir' : 'kefir';
    requiredAny = ['kefir'];
  } else if (full.includes('ayran')) {
    baseType = 'ayran';
    requiredAny = ['ayran'];
  } else if (full.includes('yogurt')) {
    if (full.includes('suzme')) baseType = 'süzme yoğurt';
    else if (full.includes('kaymakli')) baseType = 'kaymaklı yoğurt';
    else if (full.includes('laktozsuz')) baseType = 'laktozsuz yoğurt';
    else if (full.includes('organik')) baseType = 'organik yoğurt';
    else baseType = 'yoğurt';
    requiredAny = ['yogurt'];
  } else if (full.includes('tereyag')) {
    baseType = 'tereyağı';
    requiredAny = ['tereyag'];
  } else if (full.includes('kaymak')) {
    baseType = 'kaymak';
    requiredAny = ['kaymak'];
  } else if (full.includes('krema') || full.includes('kremsos')) {
    baseType = full.includes('eksi') ? 'ekşi krema' : 'krema';
    requiredAny = ['krema'];
  } else if (full.includes('labne')) {
    baseType = 'labne';
    requiredAny = ['labne'];
  } else if (full.includes('ucgen')) {
    baseType = 'üçgen peynir';
    requiredAny = ['ucgen'];
  } else if (full.includes('krem peynir')) {
    baseType = 'krem peynir';
    requiredAny = ['krem'];
  } else if (full.includes('mozzarella')) {
    baseType = 'mozzarella';
    requiredAny = ['mozzarella'];
  } else if (full.includes('cheddar')) {
    baseType = 'cheddar peynir';
    requiredAny = ['cheddar'];
  } else if (full.includes('gouda')) {
    baseType = 'gouda peynir';
    requiredAny = ['gouda'];
  } else if (full.includes('saganaki')) {
    baseType = 'hellim peynir';
    requiredAny = ['saganaki', 'hellim', 'peynir'];
  } else if (full.includes('burger')) {
    baseType = 'burger peyniri';
    requiredAny = ['burger', 'cheddar'];
  } else if (full.includes('tost')) {
    baseType = 'tost peyniri';
    requiredAny = ['tost', 'kasar'];
  } else if (full.includes('kasar')) {
    baseType = 'kaşar peyniri';
    requiredAny = ['kasar'];
  } else if (full.includes('suzme') && full.includes('peynir')) {
    baseType = 'süzme peynir';
    requiredAny = ['suzme'];
  } else if (full.includes('taze') && full.includes('peynir')) {
    baseType = 'taze peynir';
    requiredAny = ['taze', 'beyaz'];
  } else if (full.includes('peynir')) {
    baseType = 'beyaz peynir';
    requiredAny = ['peynir'];
  } else if (full.includes('sut') || full.includes('icim fit')) {
    if (full.includes('protein') || full.includes('fit')) baseType = 'protein süt';
    else if (full.includes('laktozsuz')) baseType = 'laktozsuz süt';
    else if (full.includes('organik')) baseType = 'organik süt';
    else if (full.includes('cikolata') || full.includes('kakao')) baseType = 'çikolatalı süt';
    else if (full.includes('cilek')) baseType = 'çilekli süt';
    else if (full.includes('muz')) baseType = 'muzlu süt';
    else baseType = 'süt';
    requiredAny = ['sut'];
  } else {
    // Genel yedek: marka kelimelerini ve sayısal gürültüyü çıkar.
    const brandWords = new Set(tokenizeForMatch(product.brand));
    const cleanedWords = cleanSearchKeywords(product)
      .split(/\s+/)
      .filter((w) => w.length > 2 && !/^\d/.test(w) && !brandWords.has(foldText(w)));
    baseType = cleanedWords.slice(0, 2).join(' ') || product.category.trim();
    const core = foldText(cleanedWords[0] ?? baseType.split(/\s+/)[0] ?? '');
    if (core.length < 2) return null;
    requiredAny = [core];
  }

  const broadQuery = baseType.trim();
  if (!broadQuery) return null;
  const weightLabel = weight !== null ? formatWeightLabel(weight, isLiquid) : '';
  const exactQuery = weightLabel ? `${broadQuery} ${weightLabel}` : broadQuery;
  return { exactQuery, broadQuery, requiredAny, weightTolerance };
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
  priceBounds?: { min: number; max: number },
): void {
  for (const depot of depots) {
    const apiId = typeof depot.marketAdi === 'string' ? depot.marketAdi : '';
    const market = marketByApiId(apiId);
    if (!market) continue;
    if (onlyMissing && targetMap.has(market.id)) continue;
    const price = Number(depot.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    if (priceBounds && (price < priceBounds.min || price > priceBounds.max)) continue;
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
 * 1) Önce barkodla birebir (/api/v2/searchByIdentity) — dönen TÜM kayıtları birleştirir.
 * 2) Yoksa ürün adıyla (/api/v2/search) kesin gramaj + alt tür uyumuyla eşleştirir.
 * 3) BİM, A101, Tarım Kredi, Migros, ŞOK veya CarrefourSA eksik kaldıysa aynı ürün
 *    tipinde önce tam gramaj, ardından ±%25 yakın gramaj muadil aramasıyla tamamlar.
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

  let best: LiveSearchCandidate | null = null;
  let bestScore = LIVE_MATCH_MIN_SCORE;
  let usedKeywords = keywords;

  try {
    // 1. Öncelik: Barkod ile %100 birebir eşleşme — dönen TÜM adayların zincirlerini birleştir.
    if (cleanBarcode.length >= 8) {
      const byBarcode = await queryMarketFiyatiByBarcode(cleanBarcode, location).catch(
        () => [] as LiveSearchCandidate[],
      );
      for (const candidate of byBarcode) {
        const depots = Array.isArray(candidate.productDepotInfoList)
          ? (candidate.productDepotInfoList as LiveDepotInfo[])
          : [];
        if (depots.length > 0) {
          if (!best) best = candidate;
          usedKeywords = cleanBarcode;
          collectDepotsIntoMap(depots, lowestByMarket, false);
        }
      }
    }

    // 2. Yedek: Barkodla bulunamazsa ürün adı + kesin gramaj araması (en fazla 1 sorgu;
    // hız sınırını zorlamamak için kalan zincirler 3. aşamadaki önbellekli muadil aramasından gelir).
    if (!best && queries.length > 0) {
      const q = queries[0];
      const candidates = await queryMarketFiyatiApi(q, location, 15);
      for (const candidate of candidates) {
        const score = scoreLiveCandidate(product, keywords, candidate);
        if (score > bestScore) {
          bestScore = score;
          best = candidate;
          usedKeywords = q;
        }
      }
      if (best) {
        const depots = Array.isArray(best.productDepotInfoList)
          ? (best.productDepotInfoList as LiveDepotInfo[])
          : [];
        collectDepotsIntoMap(depots, lowestByMarket, false);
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

  // 3. Aşama: Eksik zincirleri (BİM, A101, Tarım Kredi, Migros, ŞOK, CarrefourSA)
  // aynı ürün tipi + aynı/yakın gramajdaki muadil ürünlerden tamamla.
  const productWeight = extractWeightBase(product.name);
  const priceBounds =
    product.salePrice > 0
      ? { min: round2(product.salePrice * 0.45), max: round2(product.salePrice * 2.15) }
      : undefined;

  const isMissingChains = () => TARGET_CHAIN_IDS.some((id) => !lowestByMarket.has(id));

  if (isMissingChains()) {
    const plan = buildEquivalentPlan(product);
    if (plan) {
      const acceptEquiv = (c: LiveSearchCandidate, tolerance: number): boolean => {
        const title = typeof c.title === 'string' ? c.title : '';
        const brand = typeof c.brand === 'string' ? c.brand : '';
        const foldedTitle = foldText(title);
        if (!plan.requiredAny.some((word) => foldedTitle.includes(word))) return false;
        if (hasConflictingSubtype(`${product.name} ${product.category}`, `${title} ${brand}`)) {
          return false;
        }
        if (productWeight !== null) {
          const cw = candidateWeightBase(c);
          if (cw === null) return false;
          if (tolerance === 0) {
            if (cw !== productWeight) return false;
          } else {
            const diffRatio = Math.abs(cw - productWeight) / productWeight;
            if (diffRatio > tolerance) return false;
          }
        }
        return true;
      };

      const collectEquivPass = async (query: string, tolerance: number) => {
        const candidates = await queryMarketFiyatiApi(query, location, 25);
        // Aynı geçitte aynı marketin en düşük geçerli fiyatını seç (önceki birebirleri ezme).
        const passMap = new Map<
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
        for (const candidate of candidates) {
          if (!acceptEquiv(candidate, tolerance)) continue;
          const depots = Array.isArray(candidate.productDepotInfoList)
            ? (candidate.productDepotInfoList as LiveDepotInfo[])
            : [];
          if (depots.length === 0) continue;
          collectDepotsIntoMap(depots, passMap, false, priceBounds);
          if (!best) best = candidate;
        }
        for (const [marketId, entry] of passMap.entries()) {
          if (!lowestByMarket.has(marketId)) {
            lowestByMarket.set(marketId, entry);
          }
        }
      };

      try {
        // 3a: Önce tam gramaj muadil araması.
        await collectEquivPass(plan.exactQuery, 0);

        // 3b: Hâlâ eksik zincir varsa ve ürün büyük EDT/toptan ambalaj (< 2500g) değilse
        // yakın gramaj (±%25) muadil aramasıyla eksik zincirleri tamamla.
        if (isMissingChains() && (productWeight === null || productWeight < 2500)) {
          await collectEquivPass(plan.broadQuery, plan.weightTolerance);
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
    if (updated) {
      savedImageUrl = candidateImage;
      void updateCloudProductImageIfEmpty(product.id, candidateImage).catch(() => undefined);
    }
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

  let consecutiveErrors = 0;

  async function worker(): Promise<void> {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= total) return;
      if (consecutiveErrors >= 3) {
        // API hız sınırı/bağlantı kopması algılandı; kalanları zorlayıp IP engelini büyütme.
        const product = products[index];
        results[index] = {
          product,
          result: {
            productId: product.id,
            prices: await loadCachedPrices(product.id),
            fromApi: false,
            keywords: cleanSearchKeywords(product),
            error: 'rate-limit',
          },
        };
        done += 1;
        options?.onProgress?.(done, total);
        continue;
      }
      if (index > 0) await sleep(420);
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
      if (!result.fromApi && result.error && result.error !== 'no-match') {
        consecutiveErrors += 1;
      } else {
        consecutiveErrors = 0;
      }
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

const META_LAST_AUTO_LIVE_SYNC = 'last_auto_live_sync_v3_at';
const AUTO_SYNC_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 saatte bir otomatik tazeleme
const AUTO_SYNC_BACKFILL_INTERVAL_MS = 10 * 60 * 1000; // Eksik perakende markalar varken 10 dk arayla tamamla
const AUTO_SYNC_BATCH_SIZE = 45;

let activeAutoSync: Promise<BulkLivePricesSummary | null> | null = null;

/** Ürünleri markalar arasında dönüşümlü sıralar ki tek bir marka diğerlerini bekletmesin. */
function interleaveByBrand(items: Product[]): Product[] {
  const buckets = new Map<string, Product[]>();
  for (const item of items) {
    const key = foldText(item.brand) || '_diger';
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }
  const queues = Array.from(buckets.values());
  const out: Product[] = [];
  let added = true;
  while (added) {
    added = false;
    for (const q of queues) {
      const next = q.shift();
      if (next) {
        out.push(next);
        added = true;
      }
    }
  }
  return out;
}

/**
 * Arka planda buton gerektirmeden rakip fiyatları otomatik günceller.
 * Önbellekte hiç fiyatı olmayan ürünlere ve favorilere öncelik verir;
 * tüm markalar (İçim, Namet, President, Masterini, Dolcia, Ice Break…) arasında
 * dengeli dönüşümlü tarama yapar.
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
      const isRetailPack = (p: Product) => {
        const w = extractWeightBase(p.name);
        return w === null || w < 2500;
      };
      const uncachedRetail = products.filter((p) => !cachedProductIds.has(p.id) && isRetailPack(p));

      if (!options?.force && cachedProductIds.size >= 20) {
        const lastRaw = await sqliteGetMeta(META_LAST_AUTO_LIVE_SYNC).catch(() => null);
        const lastTime = lastRaw ? new Date(lastRaw).getTime() : 0;
        const interval =
          uncachedRetail.length > 0 ? AUTO_SYNC_BACKFILL_INTERVAL_MS : AUTO_SYNC_INTERVAL_MS;
        if (Number.isFinite(lastTime) && Date.now() - lastTime < interval) {
          return null;
        }
      }

      const favSet = new Set(options?.favoriteIds ?? []);
      const prioritized = [
        ...interleaveByBrand(uncachedRetail.filter((p) => favSet.has(p.id))),
        ...interleaveByBrand(uncachedRetail.filter((p) => !favSet.has(p.id))),
        ...interleaveByBrand(products.filter((p) => cachedProductIds.has(p.id) && favSet.has(p.id))),
        ...interleaveByBrand(products.filter((p) => cachedProductIds.has(p.id) && !favSet.has(p.id))),
      ].slice(0, AUTO_SYNC_BATCH_SIZE);

      const summary = await fetchLiveMarketPricesForProducts(prioritized, {
        concurrency: 1,
      });
      // Hız sınırı/bağlantı hatası nedeniyle hiç güncelleme yapılamadıysa zaman damgasını kilitleme.
      if (summary.updatedCount > 0) {
        await sqliteSetMeta(META_LAST_AUTO_LIVE_SYNC, new Date().toISOString()).catch(
          () => undefined,
        );
      }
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
              previousPrice: r.previousPrice,
              discount: r.discount,
              promotionText: r.promotionText,
              updatedAt: r.updatedAt,
            })),
          ).catch(() => undefined);
        }
      } catch (error) {
        console.warn('Bulut rakip fiyatları okunamadı:', error);
      }
    }
    const rows = await sqliteLoadCompetitorPricesForProduct(product.id);
    // Aynı market için mükerrer kayıt oluşursa en güncel/en düşük geçerli kaydı tekilleştir.
    const deduped = new Map<string, CompetitorPriceRecord>();
    for (const row of rows) {
      const key =
        resolveMarketId({ marketId: row.marketId, marketName: row.marketName }) ??
        foldText(row.marketName);
      const prev = deduped.get(key);
      if (
        !prev ||
        (row.source === 'local' && prev.source !== 'local') ||
        (row.source === prev.source && row.price < prev.price)
      ) {
        deduped.set(key, row);
      }
    }
    return Array.from(deduped.values())
      .map(competitorRecordToMarketPrice)
      .sort((a, b) => a.price - b.price);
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