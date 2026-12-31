import { DEFAULT_MARKET_NAME } from '../../constants';
import { environment } from '../../config/environment';
import type { PriceHistoryEntry, Product, StoredState } from '../../types';
import {
  sqliteGetMeta,
  sqliteLoadCompetitorPrices,
  sqliteLoadState,
  sqliteSetMeta,
  type CompetitorPriceRecord,
  type SaleItemRecord,
  type SaleRecord,
} from '../storage/sqliteStorage';

/**
 * Aile içi ortak bulut senkronizasyonu (Supabase PostgREST).
 * Ekstra SDK gerektirmez; doğrudan fetch ile çalışır.
 *
 * Yapılandırma sırası:
 * 1. .env (EXPO_PUBLIC_SUPABASE_URL + EXPO_PUBLIC_SUPABASE_ANON_KEY)
 * 2. Ayarlar ekranından kaydedilen cihaz içi yapılandırma (app_meta)
 */

const META_CLOUD_URL = 'cloud_supabase_url';
const META_CLOUD_KEY = 'cloud_supabase_anon_key';
const META_LAST_SYNC = 'cloud_last_sync_at';
const CLOUD_TIMEOUT_MS = 12000;
const UPSERT_BATCH_SIZE = 100;

export interface CloudConfig {
  url: string;
  anonKey: string;
  source: 'env' | 'settings';
}

export interface CloudPushSummary {
  products: number;
  history: number;
  competitorPrices: number;
}

let cachedRuntimeConfig: CloudConfig | null | undefined;

function normalizeUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export async function getCloudConfig(): Promise<CloudConfig | null> {
  if (environment.supabaseUrl && environment.supabaseAnonKey) {
    return {
      url: environment.supabaseUrl,
      anonKey: environment.supabaseAnonKey,
      source: 'env',
    };
  }
  if (cachedRuntimeConfig !== undefined) {
    return cachedRuntimeConfig;
  }
  try {
    const [urlRaw, keyRaw] = await Promise.all([
      sqliteGetMeta(META_CLOUD_URL),
      sqliteGetMeta(META_CLOUD_KEY),
    ]);
    const url = urlRaw ? normalizeUrl(urlRaw) : '';
    const anonKey = keyRaw?.trim() ?? '';
    cachedRuntimeConfig =
      url && anonKey ? { url, anonKey, source: 'settings' } : null;
    return cachedRuntimeConfig;
  } catch {
    return null;
  }
}

export async function isCloudEnabled(): Promise<boolean> {
  return (await getCloudConfig()) !== null;
}

export async function saveRuntimeCloudConfig(
  url: string,
  anonKey: string,
): Promise<CloudConfig> {
  const cleanUrl = normalizeUrl(url);
  const cleanKey = anonKey.trim();
  if (!/^https?:\/\/.+/i.test(cleanUrl)) {
    throw new Error('Geçerli bir Supabase URL gir (https://....supabase.co).');
  }
  if (cleanKey.length < 20) {
    throw new Error('Geçerli bir Supabase Anon Key gir.');
  }
  await sqliteSetMeta(META_CLOUD_URL, cleanUrl);
  await sqliteSetMeta(META_CLOUD_KEY, cleanKey);
  cachedRuntimeConfig = { url: cleanUrl, anonKey: cleanKey, source: 'settings' };
  return cachedRuntimeConfig;
}

export async function clearRuntimeCloudConfig(): Promise<void> {
  await sqliteSetMeta(META_CLOUD_URL, '');
  await sqliteSetMeta(META_CLOUD_KEY, '');
  cachedRuntimeConfig = null;
}

export async function getLastCloudSyncAt(): Promise<string | null> {
  try {
    const value = await sqliteGetMeta(META_LAST_SYNC);
    return value?.trim() ? value : null;
  } catch {
    return null;
  }
}

async function markSynced(): Promise<void> {
  await sqliteSetMeta(META_LAST_SYNC, new Date().toISOString()).catch(() => undefined);
}

async function supabaseRequest<T>(
  config: CloudConfig,
  path: string,
  init: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    prefer?: string;
  } = {},
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLOUD_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      apikey: config.anonKey,
      Accept: 'application/json',
    };
    if (config.anonKey.startsWith('eyJ')) {
      headers.Authorization = `Bearer ${config.anonKey}`;
    }
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (init.prefer) {
      headers.Prefer = init.prefer;
    }
    const response = await fetch(`${config.url}/rest/v1/${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: controller.signal,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(
        `Bulut hatası (${response.status})${text ? `: ${text.slice(0, 140)}` : ''}`,
      );
    }
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    if (!text) return undefined as T;
    return JSON.parse(text) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface CloudProductRow {
  id: string;
  name: string;
  barcode: string;
  brand: string;
  category: string;
  category_id: string | null;
  unit: string;
  purchase_price: number;
  sale_price: number;
  stock_quantity: number;
  image_url: string | null;
  created_at: string;
  updated_at: string;
}

interface CloudHistoryRow {
  id: string;
  product_id: string;
  purchase_price: number;
  sale_price: number;
  changed_at: string;
  note: string | null;
}

interface CloudCompetitorRow {
  id: string;
  product_id: string;
  barcode: string;
  market_name: string;
  market_id: string;
  source: string;
  price: number;
  previous_price?: number | null;
  discount?: boolean | null;
  promotion_text?: string | null;
  currency: string;
  updated_at: string;
}

interface CloudSettingsRow {
  id: string;
  market_name: string;
  updated_at: string;
}

function toCloudProduct(p: Product): CloudProductRow {
  return {
    id: p.id,
    name: p.name,
    barcode: p.barcode,
    brand: p.brand,
    category: p.category,
    category_id: p.categoryId ?? null,
    unit: p.unit,
    purchase_price: p.purchasePrice,
    sale_price: p.salePrice,
    stock_quantity: p.stockQuantity,
    image_url: p.imageUrl ?? null,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
  };
}

function fromCloudProduct(row: CloudProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    barcode: row.barcode ?? '',
    brand: row.brand ?? '',
    category: row.category ?? 'Diğer',
    categoryId: row.category_id ?? undefined,
    unit: row.unit || 'Adet',
    purchasePrice: Number(row.purchase_price) || 0,
    salePrice: Number(row.sale_price) || 0,
    stockQuantity: Number(row.stock_quantity) || 0,
    imageUrl: row.image_url ?? undefined,
    createdAt: row.created_at || new Date().toISOString(),
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

function toCloudHistory(h: PriceHistoryEntry): CloudHistoryRow {
  return {
    id: h.id,
    product_id: h.productId,
    purchase_price: h.purchasePrice,
    sale_price: h.salePrice,
    changed_at: h.changedAt,
    note: h.note ?? null,
  };
}

function fromCloudHistory(row: CloudHistoryRow): PriceHistoryEntry {
  return {
    id: row.id,
    productId: row.product_id,
    purchasePrice: Number(row.purchase_price) || 0,
    salePrice: Number(row.sale_price) || 0,
    changedAt: row.changed_at || new Date().toISOString(),
    note: row.note ?? undefined,
  };
}

function toCloudCompetitor(c: CompetitorPriceRecord): CloudCompetitorRow {
  return {
    id: c.id,
    product_id: c.productId,
    barcode: c.barcode,
    market_name: c.marketName,
    market_id: c.marketId,
    source: c.source,
    price: c.price,
    previous_price: c.previousPrice ?? null,
    discount: Boolean(c.discount),
    promotion_text: c.promotionText ?? null,
    currency: 'TRY',
    updated_at: c.updatedAt,
  };
}

function fromCloudCompetitor(row: CloudCompetitorRow): CompetitorPriceRecord {
  return {
    id: row.id,
    productId: row.product_id,
    barcode: row.barcode ?? '',
    marketName: row.market_name,
    marketId: row.market_id ?? '',
    source: row.source === 'api' ? 'api' : 'local',
    price: Number(row.price) || 0,
    previousPrice:
      row.previous_price !== null && row.previous_price !== undefined
        ? Number(row.previous_price)
        : undefined,
    discount: Boolean(row.discount),
    promotionText: row.promotion_text?.trim() ? row.promotion_text.trim() : undefined,
    updatedAt: row.updated_at || new Date().toISOString(),
  };
}

async function upsertInBatches<T>(
  config: CloudConfig,
  table: string,
  rows: T[],
): Promise<void> {
  for (let i = 0; i < rows.length; i += UPSERT_BATCH_SIZE) {
    const chunk = rows.slice(i, i + UPSERT_BATCH_SIZE);
    await supabaseRequest(config, table, {
      method: 'POST',
      body: chunk,
      prefer: 'resolution=merge-duplicates,return=minimal',
    });
  }
}

/** Bağlantı ve şema doğrulaması (Ayarlar ekranı için). */
export async function testCloudConnection(
  override?: { url: string; anonKey: string },
): Promise<{ ok: boolean; productCount: number; marketName: string }> {
  const config: CloudConfig | null = override
    ? { url: normalizeUrl(override.url), anonKey: override.anonKey.trim(), source: 'settings' }
    : await getCloudConfig();
  if (!config) {
    throw new Error('Bulut yapılandırması tanımlı değil.');
  }
  const [settingsRows, products] = await Promise.all([
    supabaseRequest<CloudSettingsRow[]>(config, 'store_settings?id=eq.default&select=*'),
    supabaseRequest<{ id: string }[]>(config, 'products?select=id'),
  ]);
  const marketName = settingsRows?.[0]?.market_name?.trim() || DEFAULT_MARKET_NAME;
  return { ok: true, productCount: products?.length ?? 0, marketName };
}

/** PostgREST'in 1000 satırlık varsayılan sayfa sınırını aşmak için tüm sayfaları okur. */
async function supabaseSelectAll<T>(
  config: CloudConfig,
  basePath: string,
  pageSize = 1000,
): Promise<T[]> {
  const sep = basePath.includes('?') ? '&' : '?';
  const all: T[] = [];
  for (let offset = 0; offset < 20_000; offset += pageSize) {
    const page = await supabaseRequest<T[]>(
      config,
      `${basePath}${sep}limit=${pageSize}&offset=${offset}`,
    );
    if (!Array.isArray(page) || page.length === 0) break;
    all.push(...page);
    if (page.length < pageSize) break;
  }
  return all;
}

/** Tüm ortak veriyi tek seferde (3 paralel istek) buluttan çeker. */
export async function fetchCloudState(): Promise<StoredState | null> {
  const config = await getCloudConfig();
  if (!config) return null;

  const [productRows, historyRows, settingsRows] = await Promise.all([
    supabaseSelectAll<CloudProductRow>(config, 'products?select=*&order=created_at.desc'),
    supabaseSelectAll<CloudHistoryRow>(config, 'price_history?select=*&order=changed_at.asc'),
    supabaseRequest<CloudSettingsRow[]>(config, 'store_settings?id=eq.default&select=*'),
  ]);

  await markSynced();
  return {
    products: (productRows ?? []).map(fromCloudProduct),
    history: (historyRows ?? []).map(fromCloudHistory),
    marketName: settingsRows?.[0]?.market_name?.trim() || DEFAULT_MARKET_NAME,
  };
}

export async function upsertCloudProduct(
  product: Product,
  historyEntry?: PriceHistoryEntry | null,
): Promise<void> {
  const config = await getCloudConfig();
  if (!config) return;
  await supabaseRequest(config, 'products', {
    method: 'POST',
    body: [toCloudProduct(product)],
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  if (historyEntry) {
    await supabaseRequest(config, 'price_history', {
      method: 'POST',
      body: [toCloudHistory(historyEntry)],
      prefer: 'resolution=merge-duplicates,return=minimal',
    });
  }
  await markSynced();
}

export async function updateCloudProductImageIfEmpty(
  productId: string,
  imageUrl: string,
): Promise<void> {
  const config = await getCloudConfig();
  const cleanUrl = imageUrl.trim();
  if (!config || !cleanUrl) return;
  await supabaseRequest(
    config,
    `products?id=eq.${encodeURIComponent(productId)}&image_url=is.null`,
    {
      method: 'PATCH',
      body: { image_url: cleanUrl, updated_at: new Date().toISOString() },
      prefer: 'return=minimal',
    },
  );
}

export async function bulkUpsertCloudProducts(
  products: Product[],
  historyEntries: PriceHistoryEntry[],
): Promise<void> {
  const config = await getCloudConfig();
  if (!config) return;
  if (products.length > 0) {
    await upsertInBatches(config, 'products', products.map(toCloudProduct));
  }
  if (historyEntries.length > 0) {
    await upsertInBatches(config, 'price_history', historyEntries.map(toCloudHistory));
  }
  await markSynced();
}

export async function deleteCloudProduct(id: string): Promise<void> {
  const config = await getCloudConfig();
  if (!config) return;
  const encoded = encodeURIComponent(id);
  await Promise.all([
    supabaseRequest(config, `products?id=eq.${encoded}`, {
      method: 'DELETE',
      prefer: 'return=minimal',
    }),
    supabaseRequest(config, `price_history?product_id=eq.${encoded}`, {
      method: 'DELETE',
      prefer: 'return=minimal',
    }),
    supabaseRequest(config, `competitor_prices?product_id=eq.${encoded}`, {
      method: 'DELETE',
      prefer: 'return=minimal',
    }),
  ]);
  await markSynced();
}

export async function saveCloudMarketName(marketName: string): Promise<void> {
  const config = await getCloudConfig();
  if (!config) return;
  await supabaseRequest(config, 'store_settings', {
    method: 'POST',
    body: [{ id: 'default', market_name: marketName.trim(), updated_at: new Date().toISOString() }],
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  await markSynced();
}

export async function fetchCloudCompetitorPrices(
  productId?: string,
): Promise<CompetitorPriceRecord[] | null> {
  const config = await getCloudConfig();
  if (!config) return null;
  const query = productId
    ? `competitor_prices?product_id=eq.${encodeURIComponent(productId)}&select=*&order=price.asc`
    : 'competitor_prices?select=*&order=product_id.asc,price.asc';
  const rows = productId
    ? await supabaseRequest<CloudCompetitorRow[]>(config, query)
    : await supabaseSelectAll<CloudCompetitorRow>(config, query);
  return (rows ?? []).map(fromCloudCompetitor);
}

export async function upsertCloudCompetitorPrices(
  records: CompetitorPriceRecord[],
): Promise<void> {
  const config = await getCloudConfig();
  if (!config || records.length === 0) return;
  await upsertInBatches(config, 'competitor_prices', records.map(toCloudCompetitor));
  await markSynced();
}

export async function deleteCloudCompetitorPrice(id: string): Promise<void> {
  const config = await getCloudConfig();
  if (!config) return;
  await supabaseRequest(config, `competitor_prices?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    prefer: 'return=minimal',
  });
  await markSynced();
}

export async function recordCloudSale(
  sale: SaleRecord,
  items: SaleItemRecord[],
  updatedProducts: Product[],
): Promise<void> {
  const config = await getCloudConfig();
  if (!config) return;
  await supabaseRequest(config, 'sales', {
    method: 'POST',
    body: [
      {
        id: sale.id,
        total_amount: sale.totalAmount,
        total_cost: sale.totalCost,
        total_profit: sale.totalProfit,
        item_count: sale.itemCount,
        created_at: sale.createdAt,
      },
    ],
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  if (items.length > 0) {
    await upsertInBatches(
      config,
      'sale_items',
      items.map((item) => ({
        id: item.id,
        sale_id: item.saleId,
        product_id: item.productId,
        product_name: item.productName,
        barcode: item.barcode,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        unit_cost: item.unitCost,
        line_total: item.lineTotal,
      })),
    );
  }
  if (updatedProducts.length > 0) {
    await upsertInBatches(config, 'products', updatedProducts.map(toCloudProduct));
  }
  await markSynced();
}

/**
 * Yerel SQLite'taki tüm ürün, fiyat geçmişi, rakip fiyatı ve market adını
 * tek seferde buluta aktarır (ilk kurulum veya çevrimdışı çalışma sonrası).
 */
export async function pushLocalStateToCloud(): Promise<CloudPushSummary> {
  const config = await getCloudConfig();
  if (!config) {
    throw new Error('Önce Supabase bağlantı bilgilerini kaydet.');
  }
  const [localState, competitorPrices] = await Promise.all([
    sqliteLoadState(),
    sqliteLoadCompetitorPrices(),
  ]);
  const products = localState?.products ?? [];
  const history = localState?.history ?? [];
  const marketName = localState?.marketName?.trim() || DEFAULT_MARKET_NAME;

  await saveCloudMarketName(marketName);
  if (products.length > 0) {
    await upsertInBatches(config, 'products', products.map(toCloudProduct));
  }
  if (history.length > 0) {
    await upsertInBatches(config, 'price_history', history.map(toCloudHistory));
  }
  if (competitorPrices.length > 0) {
    await upsertInBatches(
      config,
      'competitor_prices',
      competitorPrices.map(toCloudCompetitor),
    );
  }
  await markSynced();
  return {
    products: products.length,
    history: history.length,
    competitorPrices: competitorPrices.length,
  };
}
