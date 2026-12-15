import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { loadStoredState, parseStoredState } from '../../store/persistence';
import type { StoredState } from '../../types';
import { loadFavoriteIds } from '../favoritesService';
import {
  loadPreferences,
  sanitizePreferences,
  type AppPreferences,
} from '../preferencesService';
import {
  sqliteGetMeta,
  sqliteLoadCompetitorPrices,
  sqliteLoadSaleItems,
  sqliteLoadSales,
  sqliteRestoreAll,
  sqliteSetMeta,
  type CompetitorPriceRecord,
  type SaleItemRecord,
  type SaleRecord,
} from './sqliteStorage';

/**
 * JSON yedekleme / geri yükleme.
 * Yedek: ürünler, fiyat geçmişi, favoriler, tercihler, satışlar
 * ve rakip fiyatları tek JSON dosyasında toplanır.
 * Geri yükleme SQLite’a tek transaction ile yazılır.
 * Ayrıca günde en fazla bir kez otomatik yerel yedek alınır.
 */
export const BACKUP_APP = 'marketim';
export const BACKUP_VERSION = 1;
const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
const META_MIGRATED_FAVORITES = 'migrated_favorites_v1';
const META_MIGRATED_PREFERENCES = 'migrated_preferences_v1';
export const META_LAST_AUTO_BACKUP_AT = 'last_auto_backup_at';
export const META_LAST_MANUAL_BACKUP_AT = 'last_manual_backup_at';
export const AUTO_BACKUP_FILE_NAME = 'marketim-auto-backup.json';
const REMINDER_DAYS = 7;

export interface MarketimBackupV1 {
  app: typeof BACKUP_APP;
  backupVersion: typeof BACKUP_VERSION;
  exportedAt: string;
  state: StoredState;
  favorites: string[];
  preferences: AppPreferences;
  sales: SaleRecord[];
  saleItems: SaleItemRecord[];
  competitorPrices: CompetitorPriceRecord[];
}

export interface ValidatedBackup {
  fileName: string;
  exportedAt?: string;
  state: StoredState;
  favoriteIds: string[];
  preferences: AppPreferences;
  sales?: SaleRecord[];
  saleItems?: SaleItemRecord[];
  competitorPrices?: CompetitorPriceRecord[];
}

export interface BackupReminderState {
  needsReminder: boolean;
  lastManualBackupAt: string | null;
  lastAutoBackupAt: string | null;
}

function isOlderThanDays(iso: string | null, days: number): boolean {
  if (!iso) return true;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return true;
  return Date.now() - t > days * 24 * 60 * 60 * 1000;
}

function isSameLocalDay(aIso: string, b: Date): boolean {
  const a = new Date(aIso);
  if (Number.isNaN(a.getTime())) return false;
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export async function getBackupReminderState(): Promise<BackupReminderState> {
  const [lastManualBackupAt, lastAutoBackupAt] = await Promise.all([
    sqliteGetMeta(META_LAST_MANUAL_BACKUP_AT).catch(() => null),
    sqliteGetMeta(META_LAST_AUTO_BACKUP_AT).catch(() => null),
  ]);
  return {
    needsReminder: isOlderThanDays(lastManualBackupAt, REMINDER_DAYS),
    lastManualBackupAt,
    lastAutoBackupAt,
  };
}

/** Manuel (kullanıcı) yedeğinin zamanını işaretler. */
export async function markManualBackupNow(at: string = new Date().toISOString()): Promise<void> {
  await sqliteSetMeta(META_LAST_MANUAL_BACKUP_AT, at);
}

let autoBackupInFlight: Promise<boolean> | null = null;

/**
 * Günde en fazla bir kez otomatik yerel yedek yazar.
 * Dosya: documentDirectory/marketim-auto-backup.json.
 * Aynı gün içinde tekrar çağrılırsa throttle nedeniyle atlar.
 * Yedek alındıysa true döner.
 */
export function maybeAutoBackup(): Promise<boolean> {
  if (autoBackupInFlight) return autoBackupInFlight;
  autoBackupInFlight = (async () => {
    try {
      const lastAuto = await sqliteGetMeta(META_LAST_AUTO_BACKUP_AT).catch(() => null);
      if (lastAuto && isSameLocalDay(lastAuto, new Date())) return false;
      const backup = await buildBackup();
      const docDir = Paths.document;
      if (!docDir) return false;
      const file = new File(docDir, AUTO_BACKUP_FILE_NAME);
      if (!file.exists) {
        file.create({ overwrite: true, intermediates: true });
      }
      await file.write(JSON.stringify(backup, null, 2));
      await sqliteSetMeta(META_LAST_AUTO_BACKUP_AT, backup.exportedAt);
      return true;
    } catch (error) {
      console.warn('Otomatik yedek alınamadı:', error);
      return false;
    } finally {
      autoBackupInFlight = null;
    }
  })();
  return autoBackupInFlight;
}

/** Uygulama açılışında çağrılır; throttle ile günde bir kez alır. */
export async function maybeAutoBackupOnLaunch(): Promise<boolean> {
  return maybeAutoBackup();
}

export interface BackupRestoreResult {
  products: number;
  history: number;
  favorites: number;
}

export interface BackupExportResult {
  fileName: string;
  uri: string;
  /** Cihaz paylaşım menüsü açıldı mı? (web/bazı cihazlarda false olabilir) */
  shared: boolean;
}

/** Mevcut SQLite içeriğinden yedek nesnesi kurar (taşıma dahil). */
export async function buildBackup(): Promise<MarketimBackupV1> {
  const [state, favorites, preferences, sales, saleItems, competitorPrices] =
    await Promise.all([
      loadStoredState(),
      loadFavoriteIds(),
      loadPreferences(),
      sqliteLoadSales().catch(() => [] as SaleRecord[]),
      sqliteLoadSaleItems().catch(() => [] as SaleItemRecord[]),
      sqliteLoadCompetitorPrices().catch(() => [] as CompetitorPriceRecord[]),
    ]);
  return {
    app: BACKUP_APP,
    backupVersion: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    state,
    favorites,
    preferences,
    sales,
    saleItems,
    competitorPrices,
  };
}

/** Yedeği cache klasörüne JSON olarak yazar ve paylaşım menüsünü açar. */
export async function exportBackupToJson(): Promise<BackupExportResult> {
  const backup = await buildBackup();
  const stamp = backup.exportedAt.slice(0, 19).replace(/[:T]/g, '-');
  const fileName = `marketim-yedek-${stamp}.json`;
  const file = new File(Paths.cache, fileName);
  if (!file.exists) {
    file.create({ overwrite: true, intermediates: true });
  }
  await file.write(JSON.stringify(backup, null, 2));

  let shared = false;
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      dialogTitle: 'Marketim Yedeği',
      UTI: 'public.json',
    });
    shared = true;
  }
  await markManualBackupNow(backup.exportedAt).catch(() => undefined);
  return { fileName, uri: file.uri, shared };
}

function sanitizeFavoriteIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.filter((v): v is string => typeof v === 'string' && v.length > 0)));
}

function toNum(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function toStr(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function sanitizeSales(raw: unknown): SaleRecord[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const r = item as Record<string, unknown>;
    const id = toStr(r.id);
    if (!id) return [];
    return [
      {
        id,
        totalAmount: toNum(r.totalAmount ?? r.total_amount),
        totalCost: toNum(r.totalCost ?? r.total_cost),
        totalProfit: toNum(r.totalProfit ?? r.total_profit),
        itemCount: toNum(r.itemCount ?? r.item_count),
        createdAt: toStr(r.createdAt ?? r.created_at),
      },
    ];
  });
}

function sanitizeSaleItems(raw: unknown): SaleItemRecord[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const r = item as Record<string, unknown>;
    const id = toStr(r.id);
    const saleId = toStr(r.saleId ?? r.sale_id);
    if (!id || !saleId) return [];
    return [
      {
        id,
        saleId,
        productId: toStr(r.productId ?? r.product_id),
        productName: toStr(r.productName ?? r.product_name),
        barcode: toStr(r.barcode),
        quantity: toNum(r.quantity),
        unitPrice: toNum(r.unitPrice ?? r.unit_price),
        unitCost: toNum(r.unitCost ?? r.unit_cost),
        lineTotal: toNum(r.lineTotal ?? r.line_total),
      },
    ];
  });
}

function sanitizeCompetitorPrices(raw: unknown): CompetitorPriceRecord[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const r = item as Record<string, unknown>;
    const id = toStr(r.id);
    const productId = toStr(r.productId ?? r.product_id);
    if (!id || !productId) return [];
    const rawSource = toStr(r.source);
    return [
      {
        id,
        productId,
        barcode: toStr(r.barcode),
        marketName: toStr(r.marketName ?? r.market_name),
        marketId: toStr(r.marketId ?? r.market_id),
        source: rawSource === 'api' || rawSource === 'mock' ? rawSource : 'local',
        price: toNum(r.price),
        updatedAt: toStr(r.updatedAt ?? r.updated_at),
      },
    ];
  });
}

/** Ham yedek verisini doğrular; uymayan dosyada açıklayıcı hata fırlatır. */
export function validateBackupData(raw: unknown, fileName: string): ValidatedBackup {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Yedek dosyası okunamadı.');
  }
  const candidate = raw as Record<string, unknown>;
  if (candidate.app !== undefined && candidate.app !== BACKUP_APP) {
    throw new Error('Bu dosya Marketim yedeği değil.');
  }
  if (candidate.backupVersion !== undefined && candidate.backupVersion !== BACKUP_VERSION) {
    throw new Error('Desteklenmeyen yedek sürümü.');
  }
  const state = parseStoredState(candidate.state ?? candidate);
  if (!state) {
    throw new Error('Yedek dosyası geçersiz: ürün verisi bulunamadı.');
  }
  return {
    fileName,
    exportedAt: typeof candidate.exportedAt === 'string' ? candidate.exportedAt : undefined,
    state,
    favoriteIds: sanitizeFavoriteIds(candidate.favorites),
    preferences: sanitizePreferences(candidate.preferences),
    sales: sanitizeSales(candidate.sales),
    saleItems: sanitizeSaleItems(candidate.saleItems),
    competitorPrices: sanitizeCompetitorPrices(candidate.competitorPrices),
  };
}

async function readAssetText(asset: DocumentPicker.DocumentPickerAsset): Promise<string> {
  if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    return response.text();
  }
  return new File(asset.uri).text();
}

/**
 * Kullanıcıdan .json yedek dosyası seçtirir, okur ve doğrular.
 * Kullanıcı vazgeçerse null döner; geçersiz dosyada hata fırlatır.
 */
export async function pickBackupFile(): Promise<ValidatedBackup | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset) return null;
  if (!asset.name.toLowerCase().endsWith('.json')) {
    throw new Error('Lütfen .json uzantılı bir yedek dosyası seç.');
  }
  if (asset.size && asset.size > MAX_BACKUP_BYTES) {
    throw new Error('Yedek dosyası 10 MB sınırını aşıyor.');
  }
  const text = await readAssetText(asset);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error('Yedek dosyası okunamadı: geçersiz JSON.');
  }
  return validateBackupData(parsed, asset.name);
}

/** Doğrulanmış yedeği SQLite’a tek seferde geri yükler. */
export async function restoreValidatedBackup(
  backup: ValidatedBackup,
): Promise<BackupRestoreResult> {
  await sqliteRestoreAll({
    state: backup.state,
    favoriteIds: backup.favoriteIds,
    preferencesJson: JSON.stringify(backup.preferences),
    sales: backup.sales,
    saleItems: backup.saleItems,
    competitorPrices: backup.competitorPrices,
  });
  // Geri yüklenen veri eski AsyncStorage kaydıyla tekrar ezilmesin.
  await sqliteSetMeta(META_MIGRATED_FAVORITES, '1');
  await sqliteSetMeta(META_MIGRATED_PREFERENCES, '1');
  return {
    products: backup.state.products.length,
    history: backup.state.history.length,
    favorites: backup.favoriteIds.length,
  };
}
