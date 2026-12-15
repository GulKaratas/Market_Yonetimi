import AsyncStorage from '@react-native-async-storage/async-storage';
import { isApiMode } from '../config/environment';
import { DEFAULT_MARKET_NAME } from '../constants';
import { seedAllHistory, seedProducts } from '../services/mock/products';
import {
  sqliteClearState,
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

/** Kayıt yoksa seed oluşturup döndürür (yalnızca mock modda kullanılır). */
export async function loadStoredState(): Promise<StoredState> {
  const cached = await loadCachedState();
  if (cached) return cached;
  const seed = buildSeedState();
  await saveStoredState(seed).catch(() => undefined);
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
}
