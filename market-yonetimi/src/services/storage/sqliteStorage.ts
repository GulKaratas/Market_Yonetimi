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
CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  total_amount REAL NOT NULL DEFAULT 0,
  total_cost REAL NOT NULL DEFAULT 0,
  total_profit REAL NOT NULL DEFAULT 0,
  item_count REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS sale_items (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL DEFAULT '',
  barcode TEXT NOT NULL DEFAULT '',
  quantity REAL NOT NULL DEFAULT 0,
  unit_price REAL NOT NULL DEFAULT 0,
  unit_cost REAL NOT NULL DEFAULT 0,
  line_total REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS competitor_prices (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  barcode TEXT NOT NULL DEFAULT '',
  market_name TEXT NOT NULL DEFAULT '',
  market_id TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'local',
  price REAL NOT NULL DEFAULT 0,
  previous_price REAL,
  discount INTEGER NOT NULL DEFAULT 0,
  promotion_text TEXT,
  updated_at TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_products_barcode ON products (barcode);
CREATE INDEX IF NOT EXISTS idx_products_category ON products (category);
CREATE INDEX IF NOT EXISTS idx_products_category_id ON products (category_id);
CREATE INDEX IF NOT EXISTS idx_price_history_product_changed
  ON price_history (product_id, changed_at);
CREATE INDEX IF NOT EXISTS idx_favorites_created ON favorites (created_at);
CREATE INDEX IF NOT EXISTS idx_sales_created ON sales (created_at);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items (sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items (product_id);
CREATE INDEX IF NOT EXISTS idx_competitor_product ON competitor_prices (product_id);
CREATE INDEX IF NOT EXISTS idx_competitor_barcode ON competitor_prices (barcode);
`;

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Eski competitor_prices tablosuna yeni sütunları ekler.
 * CREATE TABLE IF NOT EXISTS mevcut tabloyu değiştirmediği için
 * market_id/source sütunları ayrıca taşınır.
 */
async function migrateCompetitorPricesTable(db: SQLite.SQLiteDatabase): Promise<void> {
  const columns = await db.getAllAsync<{ name: string }>(
    'PRAGMA table_info(competitor_prices)',
  );
  const names = new Set(columns.map((c) => c.name));
  if (!names.has('market_id')) {
    await db.runAsync(
      "ALTER TABLE competitor_prices ADD COLUMN market_id TEXT NOT NULL DEFAULT ''",
    );
  }
  if (!names.has('source')) {
    await db.runAsync(
      "ALTER TABLE competitor_prices ADD COLUMN source TEXT NOT NULL DEFAULT 'local'",
    );
  }
  if (!names.has('previous_price')) {
    await db.runAsync('ALTER TABLE competitor_prices ADD COLUMN previous_price REAL');
  }
  if (!names.has('discount')) {
    await db.runAsync(
      'ALTER TABLE competitor_prices ADD COLUMN discount INTEGER NOT NULL DEFAULT 0',
    );
  }
  if (!names.has('promotion_text')) {
    await db.runAsync('ALTER TABLE competitor_prices ADD COLUMN promotion_text TEXT');
  }
}

/** Veritabanını tek seferlik açar; şema yoksa oluşturur. */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
      await db.execAsync(SCHEMA_SQL);
      await migrateCompetitorPricesTable(db);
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

/** Ürünün fotoğrafı yoksa arka planda bulunan URL'yi kaydeder. */
export async function sqliteUpdateProductImageIfEmpty(
  productId: string,
  imageUrl: string,
): Promise<boolean> {
  const cleanUrl = imageUrl.trim();
  if (!cleanUrl) return false;
  const db = await getDatabase();
  const now = new Date().toISOString();
  const result = await db.runAsync(
    `UPDATE products
     SET image_url = ?, updated_at = ?
     WHERE id = ? AND (image_url IS NULL OR TRIM(image_url) = '')`,
    cleanUrl,
    now,
    productId,
  );
  return result.changes > 0;
}

/** Ürünü, fiyat geçmişini ve favori kaydını tek transaction içinde siler. */
export async function sqliteDeleteProduct(id: string): Promise<void> {
  const db = await getDatabase();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM price_history WHERE product_id = ?', id);
    await db.runAsync('DELETE FROM favorites WHERE product_id = ?', id);
    await db.runAsync('DELETE FROM competitor_prices WHERE product_id = ?', id);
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

export interface SaleRecord {
  id: string;
  totalAmount: number;
  totalCost: number;
  totalProfit: number;
  itemCount: number;
  createdAt: string;
}

export interface SaleItemRecord {
  id: string;
  saleId: string;
  productId: string;
  productName: string;
  barcode: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  lineTotal: number;
}

export type CompetitorPriceSource = 'local' | 'api' | 'mock';

export interface CompetitorPriceRecord {
  id: string;
  productId: string;
  barcode: string;
  marketName: string;
  /** Bilinen market kimliği (apiId ile aynı); bilinmiyorsa ''. */
  marketId: string;
  /** 'api': canlı marketfiyati.org.tr önbelleği, 'local': elle girilmiş. */
  source: CompetitorPriceSource;
  price: number;
  previousPrice?: number;
  discount?: boolean;
  promotionText?: string;
  updatedAt: string;
}

export interface SqliteRestorePayload {
  state: StoredState;
  favoriteIds: string[];
  /** Tercihler JSON metni; null ise mevcut tercihler silinir. */
  preferencesJson: string | null;
  sales?: SaleRecord[];
  saleItems?: SaleItemRecord[];
  competitorPrices?: CompetitorPriceRecord[];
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
    if (payload.sales !== undefined) {
      await db.runAsync('DELETE FROM sale_items');
      await db.runAsync('DELETE FROM sales');
      for (const sale of payload.sales) {
        await db.runAsync(
          'INSERT INTO sales (id, total_amount, total_cost, total_profit, item_count, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          sale.id,
          sale.totalAmount,
          sale.totalCost,
          sale.totalProfit,
          sale.itemCount,
          sale.createdAt,
        );
      }
      for (const item of payload.saleItems ?? []) {
        await db.runAsync(
          'INSERT INTO sale_items (id, sale_id, product_id, product_name, barcode, quantity, unit_price, unit_cost, line_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
          item.id,
          item.saleId,
          item.productId,
          item.productName,
          item.barcode,
          item.quantity,
          item.unitPrice,
          item.unitCost,
          item.lineTotal,
        );
      }
    }
    if (payload.competitorPrices !== undefined) {
      await db.runAsync('DELETE FROM competitor_prices');
      for (const row of payload.competitorPrices) {
        await db.runAsync(
          'INSERT INTO competitor_prices (id, product_id, barcode, market_name, market_id, source, price, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          row.id,
          row.productId,
          row.barcode,
          row.marketName,
          row.marketId ?? '',
          row.source ?? 'local',
          row.price,
          row.updatedAt,
        );
      }
    }
  });
}

/* ------------------------------------------------------------------ */
/* Hızlı satış / kasa                                                  */
/* ------------------------------------------------------------------ */

export interface RecordSaleLineInput {
  productId: string;
  quantity: number;
}

export interface TodaySalesStats {
  revenue: number;
  profit: number;
  saleCount: number;
  itemCount: number;
}

/**
 * Kasadan tek satış kaydeder: satış + satırları eklenir, her ürünün
 * stoğu aynı transaction içinde düşülür. Stok 0 altına inmez;
 * yetersiz stok varsa 0'a çekilir ve uyarı listesi döner.
 */
export async function sqliteRecordSale(lines: RecordSaleLineInput[]): Promise<{
  sale: SaleRecord;
  warnings: string[];
}> {
  if (lines.length === 0) throw new Error('Satılacak ürün yok.');
  const db = await getDatabase();
  const now = new Date().toISOString();
  const saleId = makeId('sale');
  const warnings: string[] = [];
  let totalAmount = 0;
  let totalCost = 0;
  let itemCount = 0;
  const prepared: {
    productId: string;
    name: string;
    barcode: string;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    lineTotal: number;
    newStock: number;
  }[] = [];

  await db.withTransactionAsync(async () => {
    for (const line of lines) {
      const qty = Number(line.quantity);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const row = await db.getFirstAsync<ProductRow>(
        `SELECT ${PRODUCT_COLUMNS} FROM products WHERE id = ?`,
        line.productId,
      );
      if (!row) {
        warnings.push('Sepetteki bir ürün bulunamadı ve atlandı.');
        continue;
      }
      const product = productFromRow(row);
      const newStock = Math.max(0, product.stockQuantity - qty);
      if (qty > product.stockQuantity) {
        warnings.push(`${product.name}: stok yetersiz, stok 0'a çekildi.`);
      }
      const lineTotal = round2(qty * product.salePrice);
      prepared.push({
        productId: product.id,
        name: product.name,
        barcode: product.barcode,
        quantity: qty,
        unitPrice: product.salePrice,
        unitCost: product.purchasePrice,
        lineTotal,
        newStock,
      });
      totalAmount += lineTotal;
      totalCost += qty * product.purchasePrice;
      itemCount += qty;
      await db.runAsync(
        'UPDATE products SET stock_quantity = ?, updated_at = ? WHERE id = ?',
        newStock,
        now,
        product.id,
      );
    }
    if (prepared.length === 0) {
      throw new Error('Satılacak geçerli ürün bulunamadı.');
    }
    totalAmount = round2(totalAmount);
    totalCost = round2(totalCost);
    const totalProfit = round2(totalAmount - totalCost);
    await db.runAsync(
      'INSERT INTO sales (id, total_amount, total_cost, total_profit, item_count, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      saleId,
      totalAmount,
      totalCost,
      totalProfit,
      itemCount,
      now,
    );
    for (const item of prepared) {
      await db.runAsync(
        'INSERT INTO sale_items (id, sale_id, product_id, product_name, barcode, quantity, unit_price, unit_cost, line_total) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        makeId('si'),
        saleId,
        item.productId,
        item.name,
        item.barcode,
        item.quantity,
        item.unitPrice,
        item.unitCost,
        item.lineTotal,
      );
    }
  });

  return {
    sale: {
      id: saleId,
      totalAmount: round2(totalAmount),
      totalCost: round2(totalCost),
      totalProfit: round2(totalAmount - totalCost),
      itemCount,
      createdAt: now,
    },
    warnings,
  };
}

/** Bugünün (yerel takvim günü) ciro, kâr ve satış adedini döner. */
export async function sqliteGetTodaySalesStats(): Promise<TodaySalesStats> {
  const db = await getDatabase();
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const rows = await db.getAllAsync<{
    totalAmount: number;
    totalProfit: number;
    itemCount: number;
    createdAt: string;
  }>(
    'SELECT total_amount AS totalAmount, total_profit AS totalProfit, item_count AS itemCount, created_at AS createdAt FROM sales',
  );
  let revenue = 0;
  let profit = 0;
  let itemCount = 0;
  let saleCount = 0;
  for (const row of rows) {
    const t = new Date(row.createdAt).getTime();
    if (Number.isNaN(t) || t < start.getTime() || t >= end.getTime()) continue;
    revenue += row.totalAmount ?? 0;
    profit += row.totalProfit ?? 0;
    itemCount += row.itemCount ?? 0;
    saleCount += 1;
  }
  return {
    revenue: round2(revenue),
    profit: round2(profit),
    saleCount,
    itemCount,
  };
}

export async function sqliteLoadSales(): Promise<SaleRecord[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    totalAmount: number;
    totalCost: number;
    totalProfit: number;
    itemCount: number;
    createdAt: string;
  }>(
    'SELECT id, total_amount AS totalAmount, total_cost AS totalCost, total_profit AS totalProfit, item_count AS itemCount, created_at AS createdAt FROM sales ORDER BY created_at ASC',
  );
  return rows;
}

export async function sqliteLoadSaleItems(): Promise<SaleItemRecord[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<{
    id: string;
    saleId: string;
    productId: string;
    productName: string;
    barcode: string;
    quantity: number;
    unitPrice: number;
    unitCost: number;
    lineTotal: number;
  }>(
    'SELECT id, sale_id AS saleId, product_id AS productId, product_name AS productName, barcode, quantity, unit_price AS unitPrice, unit_cost AS unitCost, line_total AS lineTotal FROM sale_items ORDER BY rowid ASC',
  );
  return rows;
}

/* ------------------------------------------------------------------ */
/* Rakip fiyatları (kullanıcının girdiği gerçek fiyatlar)              */
/* ------------------------------------------------------------------ */

const COMPETITOR_PRICE_COLUMNS =
  'id, product_id AS productId, barcode, market_name AS marketName, ' +
  'market_id AS marketId, source, price, previous_price AS previousPrice, ' +
  'discount, promotion_text AS promotionText, updated_at AS updatedAt';

interface CompetitorPriceRow {
  id: string;
  productId: string;
  barcode: string;
  marketName: string;
  marketId: string | null;
  source: string | null;
  price: number;
  previousPrice: number | null;
  discount: number | null;
  promotionText: string | null;
  updatedAt: string;
}

function competitorPriceFromRow(row: CompetitorPriceRow): CompetitorPriceRecord {
  return {
    id: row.id,
    productId: row.productId,
    barcode: row.barcode,
    marketName: row.marketName,
    marketId: row.marketId ?? '',
    source:
      row.source === 'api' || row.source === 'mock' ? row.source : 'local',
    price: row.price,
    previousPrice:
      row.previousPrice !== null && Number.isFinite(row.previousPrice)
        ? row.previousPrice
        : undefined,
    discount: Boolean(row.discount),
    promotionText: row.promotionText?.trim() ? row.promotionText.trim() : undefined,
    updatedAt: row.updatedAt,
  };
}

export async function sqliteLoadCompetitorPrices(): Promise<CompetitorPriceRecord[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<CompetitorPriceRow>(
    `SELECT ${COMPETITOR_PRICE_COLUMNS} FROM competitor_prices ORDER BY market_name ASC, rowid ASC`,
  );
  return rows.map(competitorPriceFromRow);
}

export async function sqliteLoadCompetitorPricesForProduct(
  productId: string,
): Promise<CompetitorPriceRecord[]> {
  const db = await getDatabase();
  const rows = await db.getAllAsync<CompetitorPriceRow>(
    `SELECT ${COMPETITOR_PRICE_COLUMNS} FROM competitor_prices WHERE product_id = ? ORDER BY price ASC, market_name ASC`,
    productId,
  );
  return rows.map(competitorPriceFromRow);
}

export interface UpsertCompetitorPriceInput {
  id?: string;
  productId: string;
  barcode: string;
  marketName: string;
  /** Bilinen market kimliği (apiId); verilirse market_id sütununa yazılır. */
  marketId?: string;
  /** Verilmezse 'local' (elle girilen fiyat) varsayılır. */
  source?: CompetitorPriceSource;
  price: number;
  previousPrice?: number;
  discount?: boolean;
  promotionText?: string;
  /** Verilirse updated_at olarak kullanılır (canlı API'nin indexTime'ı). */
  updatedAt?: string;
}

function buildCompetitorId(productId: string, marketId: string, marketName: string): string {
  const key = (marketId.trim() || marketName.trim())
    .toLocaleLowerCase('tr-TR')
    .replace(/ç/g, 'c')
    .replace(/ğ/g, 'g')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ş/g, 's')
    .replace(/ü/g, 'u')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return `cp-${productId}-${key || 'market'}`;
}

async function upsertCompetitorPriceRow(
  db: SQLite.SQLiteDatabase,
  input: UpsertCompetitorPriceInput,
): Promise<CompetitorPriceRecord> {
  const marketName = input.marketName.trim();
  if (!marketName) throw new Error('Market adı boş olamaz.');
  if (!Number.isFinite(input.price) || input.price <= 0) {
    throw new Error('Geçerli bir fiyat gir.');
  }
  const now = input.updatedAt?.trim() ? input.updatedAt : new Date().toISOString();
  const source = input.source ?? 'local';
  const marketId = input.marketId?.trim() ?? '';
  const price = round2(input.price);
  const discountInt = input.discount ? 1 : 0;
  const promotionText = input.promotionText?.trim() ? input.promotionText.trim() : null;
  const existing = await db.getFirstAsync<{
    id: string;
    market_name: string;
    marketId: string | null;
    price: number;
    previousPrice: number | null;
  }>(
    'SELECT id, market_name, market_id AS marketId, price, previous_price AS previousPrice FROM competitor_prices ' +
      'WHERE product_id = ? AND (lower(market_name) = lower(?) OR (market_id <> \'\' AND lower(market_id) = lower(?))) LIMIT 1',
    input.productId,
    marketName,
    marketId,
  );
  if (input.id) {
    const prevRow = await db.getFirstAsync<{ price: number; previousPrice: number | null }>(
      'SELECT price, previous_price AS previousPrice FROM competitor_prices WHERE id = ?',
      input.id,
    );
    const nextPrev =
      prevRow && round2(prevRow.price) !== price
        ? round2(prevRow.price)
        : prevRow?.previousPrice ?? null;
    const result = await db.runAsync(
      'UPDATE competitor_prices SET market_name = ?, market_id = ?, source = ?, price = ?, previous_price = ?, discount = ?, promotion_text = ?, barcode = ?, updated_at = ? WHERE id = ?',
      marketName,
      marketId,
      source,
      price,
      nextPrev,
      discountInt,
      promotionText,
      input.barcode,
      now,
      input.id,
    );
    if (result.changes === 0) throw new Error('Rakip fiyatı bulunamadı.');
    return {
      id: input.id,
      productId: input.productId,
      barcode: input.barcode,
      marketName,
      marketId,
      source,
      price,
      previousPrice: nextPrev ?? undefined,
      discount: Boolean(discountInt),
      promotionText: promotionText ?? undefined,
      updatedAt: now,
    };
  }
  if (existing) {
    const nextPrev =
      input.previousPrice !== undefined
        ? round2(input.previousPrice)
        : round2(existing.price) !== price
          ? round2(existing.price)
          : existing.previousPrice ?? null;
    await db.runAsync(
      'UPDATE competitor_prices SET market_name = ?, market_id = ?, source = ?, price = ?, previous_price = ?, discount = ?, promotion_text = ?, barcode = ?, updated_at = ? WHERE id = ?',
      marketName,
      marketId || existing.marketId || '',
      source,
      price,
      nextPrev,
      discountInt,
      promotionText,
      input.barcode,
      now,
      existing.id,
    );
    return {
      id: existing.id,
      productId: input.productId,
      barcode: input.barcode,
      marketName,
      marketId: marketId || existing.marketId || '',
      source,
      price,
      previousPrice: nextPrev ?? undefined,
      discount: Boolean(discountInt),
      promotionText: promotionText ?? undefined,
      updatedAt: now,
    };
  }
  const id = buildCompetitorId(input.productId, marketId, marketName);
  const prevVal = input.previousPrice !== undefined ? round2(input.previousPrice) : null;
  await db.runAsync(
    'INSERT OR REPLACE INTO competitor_prices (id, product_id, barcode, market_name, market_id, source, price, previous_price, discount, promotion_text, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id,
    input.productId,
    input.barcode,
    marketName,
    marketId,
    source,
    price,
    prevVal,
    discountInt,
    promotionText,
    now,
  );
  return {
    id,
    productId: input.productId,
    barcode: input.barcode,
    marketName,
    marketId,
    source,
    price,
    previousPrice: prevVal ?? undefined,
    discount: Boolean(discountInt),
    promotionText: promotionText ?? undefined,
    updatedAt: now,
  };
}

let competitorWriteChain: Promise<unknown> = Promise.resolve();

function serializeCompetitorWrite<T>(task: () => Promise<T>): Promise<T> {
  const next = competitorWriteChain.then(task, task);
  competitorWriteChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export async function sqliteUpsertCompetitorPrice(
  input: UpsertCompetitorPriceInput,
): Promise<CompetitorPriceRecord> {
  return serializeCompetitorWrite(async () => {
    const db = await getDatabase();
    return upsertCompetitorPriceRow(db, input);
  });
}

/** Birden çok rakip fiyatını tek transaction içinde yazar (canlı önbellek). */
export async function sqliteUpsertCompetitorPricesBatch(
  inputs: UpsertCompetitorPriceInput[],
): Promise<CompetitorPriceRecord[]> {
  if (inputs.length === 0) return [];
  return serializeCompetitorWrite(async () => {
    const db = await getDatabase();
    const saved: CompetitorPriceRecord[] = [];
    await db.withTransactionAsync(async () => {
      for (const input of inputs) {
        saved.push(await upsertCompetitorPriceRow(db, input));
      }
    });
    return saved;
  });
}

/**
 * Buluttan gelen güncel rakip fiyatlarını yerel SQLite ile birebir eşitler:
 * eski/bayat API fiyatlarını temizler, elle girilen yerel ('local') kayıtları korur.
 */
export async function sqliteSyncCloudCompetitorPrices(
  inputs: UpsertCompetitorPriceInput[],
): Promise<void> {
  return serializeCompetitorWrite(async () => {
    const db = await getDatabase();
    await db.withTransactionAsync(async () => {
      await db.runAsync("DELETE FROM competitor_prices WHERE source <> 'local'");
      for (const input of inputs) {
        await upsertCompetitorPriceRow(db, input);
      }
    });
  });
}

export async function sqliteClearApiCompetitorPrices(): Promise<void> {
  return serializeCompetitorWrite(async () => {
    const db = await getDatabase();
    await db.runAsync("DELETE FROM competitor_prices WHERE source <> 'local'");
  });
}

export async function sqliteDeleteCompetitorPrice(id: string): Promise<void> {
  const db = await getDatabase();
  await db.runAsync('DELETE FROM competitor_prices WHERE id = ?', id);
}



