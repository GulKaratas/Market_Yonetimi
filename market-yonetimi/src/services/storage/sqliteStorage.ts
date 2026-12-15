import * as SQLite from 'expo-sqlite';
import { DEFAULT_MARKET_NAME } from '../../constants';
import type { PriceHistoryEntry, Product, StoredState } from '../../types';
import { makeId } from '../../utils/id';
import { round2 } from '../../utils/money';
import { normalizeBarcode } from '../../utils/text';

/**
 * Yerel SQLite katmanı (expo-sqlite, Expo Go uyumlu).
 * Uygulamanın kalıcı kaynağıdır: ürünler, fiyat geçmişi, favoriler,
 * tercihler ve uygulama metadatası burada saklanır.
 * Eski AsyncStorage verisinin tek seferlik taşıması bu katmanın
 * üstünde, ilgili servislerde yapılır (bkz. store/persistence,
 * favoritesService, preferencesService).
 *
 * Not: price_history/favorites üzerinde FK kısıtı yoktur; silme
 * işlemleri aynı transaction içinde ilgili satırları da temizler.
 * Böylece taşınan eski verideki yetim kayıtlar kaybolmaz.
 */
const DATABASE_NAME = 'marketim.db';
const META_STATE_INITIALIZED = 'state_initialized';
const META_MARKET_NAME = 'market_name';
const PREF_KEY_APP = 'app_preferences';

type BindValue = string | number | null;

interface ProductRow {
  id: string;
  name: string;
  barcode: string;
  brand: string;
  category: string;
  categoryId: string | null;
  unit: string;
  purchasePrice: number;
  salePrice: number;
  stockQuantity: number;
  imageUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

interface HistoryRow {
  id: string;
  productId: string;
  purchasePrice: number;
  salePrice: number;
  changedAt: string;
  note: string | null;
}

const PRODUCT_COLUMNS =
  'id, name, barcode, brand, category, category_id AS categoryId, unit, ' +
  'purchase_price AS purchasePrice, sale_price AS salePrice, ' +
  'stock_quantity AS stockQuantity, image_url AS imageUrl, ' +
  'created_at AS createdAt, updated_at AS updatedAt';

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  barcode TEXT NOT NULL DEFAULT '',
  brand TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  category_id TEXT,
  unit TEXT NOT NULL DEFAULT 'Adet',
  purchase_price REAL NOT NULL DEFAULT 0,
  sale_price REAL NOT NULL DEFAULT 0,
  stock_quantity REAL NOT NULL DEFAULT 0,
  image_url TEXT,
  created_at TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS price_history (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  purchase_price REAL NOT NULL DEFAULT 0,
  sale_price REAL NOT NULL DEFAULT 0,
  changed_at TEXT NOT NULL DEFAULT '',
  note TEXT
);
CREATE TABLE IF NOT EXISTS favorites (
  product_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS preferences (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products (barcode);
CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);
CREATE INDEX IF NOT EXISTS idx_products_category_id ON products (category_id);
CREATE INDEX IF NOT EXISTS idx_price_history_product_changed
  ON price_history (product_id, changed_at);
CREATE INDEX IF NOT EXISTS idx_favorites_created ON favorites (created_at);
`;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/** Veritabanını tek seferlik açar; şema yoksa oluşturur. */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
      await db.execAsync(SCHEMA_SQL);
      return db;
    })().catch((error: unknown) => {
      dbPromise = null;
      throw error;
    });
  }
  return dbPromise;
}

function productFromRow(row: ProductRow): Product {
  return {
    id: row.id,
    name: row.name,
    barcode: row.barcode,
    brand: row.brand,
    category: row.category,
    categoryId: row.categoryId ?? undefined,
    unit: row.unit,
    purchasePrice: row.purchasePrice,
    salePrice: row.salePrice,
    stockQuantity: row.stockQuantity,
    imageUrl: row.imageUrl ? row.imageUrl : undefined,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function historyFromRow(row: HistoryRow): PriceHistoryEntry {
  return {
    id: row.id,
    productId: row.productId,
    purchasePrice: row.purchasePrice,
    salePrice: row.salePrice,
    changedAt: row.changedAt,
    note: row.note ?? undefined,
  };
}

function productBinds(p: Product, sortOrder: number): BindValue[] {
  return [
    p.id,
    p.name,
    p.barcode,
    p.brand,
    p.category,
    p.categoryId ?? null,
    p.unit,
    p.purchasePrice,
    p.salePrice,
    p.stockQuantity,
    p.imageUrl ?? null,
    p.createdAt,
    p.updatedAt,
    sortOrder,
  ];
}

const PRODUCT_INSERT_SQL =
  'INSERT INTO products (id, name, barcode, brand, category, category_id, unit, ' +
  'purchase_price, sale_price, stock_quantity, image_url, created_at, updated_at, sort_order) ' +
  'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';

const HISTORY_INSERT_SQL =
  'INSERT INTO price_history (id, product_id, purchase_price, sale_price, changed_at, note) ' +
  'VALUES (?, ?, ?, ?, ?, ?)';

async function insertHistoryRow(
  db: SQLite.SQLiteDatabase,
  entry: PriceHistoryEntry,
): Promise<void> {
  await db.runAsync(HISTORY_INSERT_SQL, entry.id, entry.productId, entry.purchasePrice, entry.salePrice, entry.changedAt, entry.note ?? null);
}

async function setMetaRow(db: SQLite.SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync(
    'INSERT INTO app_meta (key, value) VALUES (?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value,
  );
}

/* ------------------------------------------------------------------ */
/* Meta ve birleşik durum                                              */
/* ------------------------------------------------------------------ */

export async function sqliteGetMeta(key: string): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM app_meta WHERE key = ?',
    key,
  );
  return row?.value ?? null;
}

export async function sqliteSetMeta(key: string, value: string): Promise<void> {
  const db = await getDatabase();
  await setMetaRow(db, key, value);
}

export async function sqliteDeleteMeta(key: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM app_meta WHERE key = ?', key);
}

/** Ürün durumu (seed/taşıma/yedek) en az bir kez yazıldı mı? */
export async function sqliteHasStoredState(): Promise<boolean> {
  return (await sqliteGetMeta(META_STATE_INITIALIZED)) === '1';
}

async function replaceStateRows(db: SQLite.SQLiteDatabase, state: StoredState): Promise<void> {
  await db.runAsync('DELETE FROM price_history');
  await db.runAsync('DELETE FROM products');
  for (const [index, product] of state.products.entries()) {
    await db.runAsync(PRODUCT_INSERT_SQL, ...productBinds(product, index));
  }
  for (const entry of state.history) {
    await insertHistoryRow(db, entry);
  }
  await setMetaRow(db, META_MARKET_NAME, state.marketName);
  await setMetaRow(db, META_STATE_INITIALIZED, '1');
}

/** Birleşik durumu tek transaction içinde yazar (favoriler korunur). */
export async function sqliteReplaceState(state: StoredState): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await replaceStateRows(db, state);
  });
}

/** Ürün ve geçmişi siler; bir sonraki açılışta seed oluşur. */
export async function sqliteClearState(): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM price_history');
    await db.runAsync('DELETE FROM products');
    await db.runAsync('DELETE FROM app_meta WHERE key = ?', META_MARKET_NAME);
    await db.runAsync('DELETE FROM app_meta WHERE key = ?', META_STATE_INITIALIZED);
  });
}

export async function sqliteLoadProducts(): Promise<Product[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<ProductRow>(
    `SELECT ${PRODUCT_COLUMNS} FROM products ORDER BY sort_order ASC, created_at DESC, id ASC`,
  );
  return rows.map(productFromRow);
}

export async function sqliteLoadHistory(): Promise<PriceHistoryEntry[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<HistoryRow>(
    'SELECT id, product_id AS productId, purchase_price AS purchasePrice, ' +
      'sale_price AS salePrice, changed_at AS changedAt, note FROM price_history ' +
      'ORDER BY changed_at ASC, rowid ASC',
  );
  return rows.map(historyFromRow);
}

/** Kayıtlı durum yoksa null; varsa ürünler, geçmiş ve market adı. */
export async function sqliteLoadState(): Promise<StoredState | null> {
  if (!(await sqliteHasStoredState())) return null;
  const [products, history, marketName] = await Promise.all([
    sqliteLoadProducts(),
    sqliteLoadHistory(),
    sqliteGetMeta(META_MARKET_NAME),
  ]);
  return {
    products,
    history,
    marketName: marketName?.trim() ? marketName : DEFAULT_MARKET_NAME,
  };
}

export async function sqliteSaveMarketName(name: string): Promise<void> {
  await sqliteSetMeta(META_MARKET_NAME, name);
}

/* ------------------------------------------------------------------ */
/* Ürün işlemleri                                                      */
/* ------------------------------------------------------------------ */

export async function sqliteGetProductById(id: string): Promise<Product | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<ProductRow>(
    `SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = ?`,
    id,
  );
  return row ? productFromRow(row) : null;
}

/** Önce barkod indeksinden, bulunamazsa normalize eşleşmeyle arar. */
export async function sqliteFindByBarcode(code: string): Promise<Product | null> {
  const target = normalizeBarcode(code);
  if (!target) return null;
  const db = await getDatabase();
  const exact = await db.getFirstAsync<ProductRow>(
    `SELECT ${PRODUCT_COLUMNS} FROM products WHERE barcode = ? LIMIT 1`,
    target,
  );
  if (exact) return productFromRow(exact);
  const rows = await db.getAllAsync<ProductRow>(
    `SELECT ${PRODUCT_COLUMNS} FROM products WHERE barcode <> ''`,
  );
  const found = rows.find((row) => normalizeBarcode(row.barcode) === target);
  return found ? productFromRow(found) : null;
}

export async function sqliteBarcodeExists(code: string, excludeId?: string): Promise<boolean> {
  const found = await sqliteFindByBarcode(code);
  return found !== null && found.id !== excludeId;
}

/** Ürünü (ve varsa ilk fiyat geçmişini) tek transaction içinde ekler. */
export async function sqliteInsertProduct(
  product: Product,
  historyEntry?: PriceHistoryEntry,
): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const binds = productBinds(product, 0);
    await db.runAsync(
      'INSERT INTO products (id, name, barcode, brand, category, category_id, unit, ' +
        'purchase_price, sale_price, stock_quantity, image_url, created_at, updated_at, sort_order) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ' +
        'COALESCE((SELECT MIN(sort_order) FROM products), 0) - 1)',
      ...binds.slice(0, -1),
    );
    if (historyEntry) await insertHistoryRow(db, historyEntry);
    await setMetaRow(db, META_STATE_INITIALIZED, '1');
  });
}

/** Ürünü günceller; fiyat değiştiyse geçmiş kaydı aynı transaction'a ekler. */
export async function sqliteUpdateProduct(
  product: Product,
  historyEntry?: PriceHistoryEntry | null,
): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      'UPDATE products SET name = ?, barcode = ?, brand = ?, category = ?, ' +
        'category_id = ?, unit = ?, purchase_price = ?, sale_price = ?, ' +
        'stock_quantity = ?, image_url = ?, updated_at = ? WHERE id = ?',
      product.name,
      product.barcode,
      product.brand,
      product.category,
      product.categoryId ?? null,
      product.unit,
      product.purchasePrice,
      product.salePrice,
      product.stockQuantity,
      product.imageUrl ?? null,
      product.updatedAt,
      product.id,
    );
    if (result.changes === 0) {
      throw new Error(`Ürün bulunamadı: ${product.id}`);
    }
    if (historyEntry) await insertHistoryRow(db, historyEntry);
  });
}

/** Ürünü, fiyat geçmişini ve favori kaydını tek transaction içinde siler. */
export async function sqliteDeleteProduct(id: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM price_history WHERE product_id = ?', id);
    await db.runAsync('DELETE FROM favorites WHERE product_id = ?', id);
    await db.runAsync('DELETE FROM products WHERE id = ?', id);
  });
}

export interface BulkPriceUpdate {
  id: string;
  purchasePrice?: number;
  salePrice?: number;
}

/**
 * Toplu fiyat güncellemesi: tüm değişiklikler ve oluşan fiyat geçmişi
 * kayıtları tek transaction içinde yazılır. Güncellenen ürünleri,
 * giriş sırasına göre döner.
 */
export async function sqliteBulkUpdatePrices(
  updates: BulkPriceUpdate[],
  note = 'Fiyat listesi içe aktarıldı',
): Promise<Product[]> {
  if (updates.length === 0) return [];
  const db = await getDatabase();
  const now = new Date().toISOString();
  const updatedById = new Map<string, Product>();
  await db.withTransactionAsync(async () => {
    for (const update of updates) {
      const row = await db.getFirstAsync<ProductRow>(
        `SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = ?`,
        update.id,
      );
      if (!row) continue;
      const current = productFromRow(row);
      const next: Product = {
        ...current,
        purchasePrice:
          update.purchasePrice !== undefined ? round2(update.purchasePrice) : current.purchasePrice,
        salePrice: update.salePrice !== undefined ? round2(update.salePrice) : current.salePrice,
        updatedAt: now,
      };
      const priceChanged =
        next.purchasePrice !== current.purchasePrice || next.salePrice !== current.salePrice;
      await db.runAsync(
        'UPDATE products SET purchase_price = ?, sale_price = ?, updated_at = ? WHERE id = ?',
        next.purchasePrice,
        next.salePrice,
        next.updatedAt,
        next.id,
      );
      if (priceChanged) {
        await insertHistoryRow(db, {
          id: makeId('h'),
          productId: next.id,
          purchasePrice: next.purchasePrice,
          salePrice: next.salePrice,
          changedAt: now,
          note,
        });
      }
      updatedById.set(next.id, next);
    }
  });
  return updates
    .map((u) => updatedById.get(u.id))
    .filter((p): p is Product => p !== undefined);
}

export async function sqliteGetPriceHistory(productId: string): Promise<PriceHistoryEntry[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<HistoryRow>(
    'SELECT id, product_id AS productId, purchase_price AS purchasePrice, ' +
      'sale_price AS salePrice, changed_at AS changedAt, note FROM price_history ' +
      'WHERE product_id = ? ORDER BY changed_at ASC, rowid ASC',
    productId,
  );
  return rows.map(historyFromRow);
}

/* ------------------------------------------------------------------ */
/* Favoriler ve tercihler                                              */
/* ------------------------------------------------------------------ */

export async function sqliteLoadFavoriteIds(): Promise<string[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{ productId: string }>(
    'SELECT product_id AS productId FROM favorites ORDER BY rowid ASC',
  );
  return rows.map((row) => row.productId);
}

/** Favori kümesini tek transaction içinde yenisiyle değiştirir. */
export async function sqliteSaveFavoriteIds(ids: string[]): Promise<void> {
  const db = await getDatabase();
  const unique = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.length > 0)));
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM favorites');
    for (const id of unique) {
      await db.runAsync('INSERT INTO favorites (product_id, created_at) VALUES (?, ?)', id, now);
    }
  });
}

/** Tercih değerini (JSON metni) okur; yoksa null. */
export async function sqliteGetPreferencesJson(): Promise<string | null> {
  const db = await getDatabase();
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM preferences WHERE key = ?',
    PREF_KEY_APP,
  );
  return row?.value ?? null;
}

export async function sqliteSavePreferencesJson(json: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync(
    'INSERT INTO preferences (key, value) VALUES (?, ?) ' +
      'ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    PREF_KEY_APP,
    json,
  );
}

/* ------------------------------------------------------------------ */
/* Yedekten tam geri yükleme                                           */
/* ------------------------------------------------------------------ */

export interface SqliteRestorePayload {
  state: StoredState;
  favoriteIds: string[];
  /** Tercihler JSON metni; null ise mevcut tercihler silinir. */
  preferencesJson: string | null;
}

/**
 * Ürünler, geçmiş, favoriler, tercihler ve market adı tek
 * transaction içinde geri yüklenir (yarım kalan geri yükleme olmaz).
 */
export async function sqliteRestoreAll(payload: SqliteRestorePayload): Promise<void> {
  const db = await getDatabase();
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    await replaceStateRows(db, payload.state);
    await db.runAsync('DELETE FROM favorites');
    for (const id of Array.from(new Set(payload.favoriteIds))) {
      if (id) await db.runAsync('INSERT INTO favorites (product_id, created_at) VALUES (?, ?)', id, now);
    }
    await db.runAsync('DELETE FROM preferences WHERE key = ?', PREF_KEY_APP);
    if (payload.preferencesJson !== null) {
      await db.runAsync(
        'INSERT INTO preferences (key, value) VALUES (?, ?)',
        PREF_KEY_APP,
        payload.preferencesJson,
      );
    }
  });
}



