import AsyncStorage from '@react-native-async-storage/async-storage';
import { isApiMode } from '../config/environment';
import { DEFAULT_MARKET_NAME } from '../constants';
import { seedAllHistory, seedProducts } from '../services/mock/products';
import {
  sqliteClearApiCompetitorPrices,
  sqliteClearState,
  sqliteDeleteMeta,
  sqliteGetMeta,
  sqliteHasStoredState,
  sqliteLoadState,
  sqliteReplaceState,
  sqliteSetMeta,
} from '../services/storage/sqliteStorage';
import type { PriceHistoryEntry, Product, StoredState } from '../types';

/**
 * Kalıcı yerel depolama (SQLite).
 * Ana kaynak expo-sqlite veritabanıdır; AsyncStorage yalnızca
 * eski sürüm verisini bir kez taşımak için okunur.
 * API modunda da son çekilen durum burada önbelleklenir.
 */
const LEGACY_KEY_API = 'marketim.store.api.v1';
const LEGACY_KEY_MOCK = 'marketim.store.v1';
const LEGACY_STORAGE_KEY = isApiMode ? LEGACY_KEY_API : LEGACY_KEY_MOCK;
const META_MIGRATED_STORE = 'migrated_store_v1';
const META_MIGRATED_STORE_AT = 'migrated_store_at';
const META_SEED_VERSION = 'catalog_seed_version';

/**
 * Başlangıç kataloğu sürümü. Sürüm yükselince, cihazda yalnızca eski
 * sahte demo ürünleri kaldıysa katalog gerçek SEHER GIDA listesiyle
 * değiştirilir; kullanıcının kendi ürünleri varsa veri korunur ve
 * katalog Ayarlar’daki "Kataloğu Yenile" ile yenilenebilir.
 */
export const CATALOG_SEED_VERSION = 'seher-gida-bakkal-2026-12-v2';

const LEGACY_DEMO_PRODUCT_IDS = new Set([
  'p-coke-1l',
  'p-sut-1l',
  'p-kasar-400',
  'p-yumurta-15',
  'p-ekmek-400',
  'p-yag-1l',
  'p-bal-460',
  'p-kahve-250',
  'p-pirinc-1kg',
  'p-makarna-500',
  'p-cikolata-80',
  'p-domates-1kg',
  'p-muz-1kg',
  'p-sampuan-500',
  'p-cay-500',
  'p-su-15l',
]);

export function buildSeedState(): StoredState {
  const products = seedProducts();
  return {
    products,
    history: seedAllHistory(products),
    marketName: DEFAULT_MARKET_NAME,
  };
}

function toFiniteNumber(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function toText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Bozuk/eksik alanları varsayılanla düzeltir; id’siz kayıtları eler. */
function sanitizeProduct(raw: unknown): Product | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const p = raw as Partial<Product>;
  if (!p.id || !p.name) return null;
  return {
    id: p.id,
    name: p.name,
    barcode: toText(p.barcode),
    brand: toText(p.brand),
    category: toText(p.category),
    categoryId: typeof p.categoryId === 'string' ? p.categoryId : undefined,
    unit: toText(p.unit) || 'Adet',
    purchasePrice: toFiniteNumber(p.purchasePrice),
    salePrice: toFiniteNumber(p.salePrice),
    stockQuantity: toFiniteNumber(p.stockQuantity),
    imageUrl: typeof p.imageUrl === 'string' && p.imageUrl.trim() ? p.imageUrl : undefined,
    createdAt: toText(p.createdAt),
    updatedAt: toText(p.updatedAt),
  };
}

function sanitizeHistory(raw: unknown): PriceHistoryEntry | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const h = raw as Partial<PriceHistoryEntry>;
  if (!h.id || !h.productId) return null;
  return {
    id: h.id,
    productId: h.productId,
    purchasePrice: toFiniteNumber(h.purchasePrice),
    salePrice: toFiniteNumber(h.salePrice),
    changedAt: toText(h.changedAt),
    note: typeof h.note === 'string' ? h.note : undefined,
  };
}

function validate(parsed: unknown): StoredState | null {
  if (typeof parsed !== 'object' || parsed === null) return null;
  const candidate = parsed as Partial<StoredState>;
  if (!Array.isArray(candidate.products) || !Array.isArray(candidate.history)) {
    return null;
  }
  return {
    products: candidate.products
      .map(sanitizeProduct)
      .filter((p): p is Product => p !== null),
    history: candidate.history
      .map(sanitizeHistory)
      .filter((h): h is PriceHistoryEntry => h !== null),
    marketName: candidate.marketName?.trim() || DEFAULT_MARKET_NAME,
  };
}

/** Ham veriyi (taşıma/yedek) doğrulanmış duruma çevirir; bozuksa null. */
export function parseStoredState(parsed: unknown): StoredState | null {
  return validate(parsed);
}

async function readLegacyState(): Promise<StoredState | null> {
  const keys = [LEGACY_STORAGE_KEY, isApiMode ? LEGACY_KEY_MOCK : LEGACY_KEY_API];
  for (const key of keys) {
    const raw = await AsyncStorage.getItem(key);
    if (!raw) continue;
    try {
      const parsed = validate(JSON.parse(raw) as unknown);
      if (parsed) return parsed;
    } catch {
      // Bozuk eski kayıt yok sayılır; taşıma bayrağı yine de işaretlenir.
    }
  }
  return null;
}

let migrationPromise: Promise<void> | null = null;

/**
 * Eski AsyncStorage kaydını SQLite'a tek seferlik taşır.
 * Taşıma bayrağı app_meta içinde tutulur; bayrak varken eski
 * kayıtlar SQLite’taki yeni verinin üstüne yazmaz.
 */
export function ensureStoreMigrated(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = (async () => {
      if ((await sqliteGetMeta(META_MIGRATED_STORE)) === '1') return;
      if (await sqliteHasStoredState()) {
        await sqliteSetMeta(META_MIGRATED_STORE, '1');
        return;
      }
      const legacy = await readLegacyState();
      if (legacy) {
        await sqliteReplaceState(legacy);
        await sqliteSetMeta(META_MIGRATED_STORE_AT, new Date().toISOString());
      }
      await sqliteSetMeta(META_MIGRATED_STORE, '1');
    })().catch((error: unknown) => {
      migrationPromise = null;
      throw error;
    });
  }
  return migrationPromise;
}

/** Seed kataloğun güncel olduğunu işaretler. */
export async function markCatalogSeedCurrent(): Promise<void> {
  await sqliteSetMeta(META_SEED_VERSION, CATALOG_SEED_VERSION);
}

function isLegacyDemoOnly(products: Product[]): boolean {
  return (
    products.length > 0 &&
    products.every((p) => LEGACY_DEMO_PRODUCT_IDS.has(p.id))
  );
}

/**
 * Katalog sürümünü denetler: eski sürümde yalnızca sahte demo ürünleri
 * kaldıysa gerçek SEHER GIDA kataloğuyla değiştirir (market adı korunur).
 * Kullanıcı ürünü içeren durumda veri silinmez; sürüm güncel işaretlenir.
 */
async function ensureCatalogSeedCurrent(): Promise<void> {
  try {
    if ((await sqliteGetMeta(META_SEED_VERSION)) === CATALOG_SEED_VERSION) return;
    const current = await sqliteLoadState();
    if (current && isLegacyDemoOnly(current.products)) {
      const seed = buildSeedState();
      seed.marketName = current.marketName;
      await sqliteReplaceState(seed);
    }
    // Eski sürümde hatalı gramajla önbelleklenmiş rakip fiyatlarını bir kez temizle.
    await sqliteClearApiCompetitorPrices().catch(() => undefined);
    await sqliteSetMeta(META_SEED_VERSION, CATALOG_SEED_VERSION);
  } catch {
    // Sürüm denetimi açılışı engellemesin; katalog yine de seed’den gelir.
  }
}

/** Kayıt yoksa seed oluşturup döndürür (yalnızca mock modda kullanılır). */
export async function loadStoredState(): Promise<StoredState> {
  const cached = await loadCachedState();
  if (cached) return cached;
  const seed = buildSeedState();
  await saveStoredState(seed).catch(() => undefined);
  await markCatalogSeedCurrent().catch(() => undefined);
  return seed;
}

/** Taşıma + hazır olma denetimi; ürün işlemleri öncesi çağrılır. */
export function ensureLocalStoreReady(): Promise<StoredState> {
  return loadStoredState();
}

/** Kayıt yoksa null (API önbelleği için). */
export async function loadCachedState(): Promise<StoredState | null> {
  try {
    await ensureStoreMigrated();
    await ensureCatalogSeedCurrent();
    return await sqliteLoadState();
  } catch {
    return null;
  }
}

export async function saveStoredState(state: StoredState): Promise<void> {
  await sqliteReplaceState(state);
}

export async function clearStoredState(): Promise<void> {
  await sqliteClearState();
  await sqliteDeleteMeta(META_SEED_VERSION).catch(() => undefined);
}
