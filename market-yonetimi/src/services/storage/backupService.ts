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
import { sqliteRestoreAll, sqliteSetMeta } from './sqliteStorage';

/**
 * JSON yedekleme / geri yükleme.
 * Yedek şeması v1: marketim uygulaması, ürünler, fiyat geçmişi,
 * favoriler ve tercihler tek JSON dosyasında toplanır.
 * Geri yükleme SQLite’a tek transaction ile yazılır.
 */
export const BACKUP_APP = 'marketim';
export const BACKUP_VERSION = 1;
const MAX_BACKUP_BYTES = 10 * 1024 * 1024;
const META_MIGRATED_FAVORITES = 'migrated_favorites_v1';
const META_MIGRATED_PREFERENCES = 'migrated_preferences_v1';

export interface MarketimBackupV1 {
  app: typeof BACKUP_APP;
  backupVersion: typeof BACKUP_VERSION;
  exportedAt: string;
  state: StoredState;
  favorites: string[];
  preferences: AppPreferences;
}

export interface ValidatedBackup {
  fileName: string;
  exportedAt?: string;
  state: StoredState;
  favoriteIds: string[];
  preferences: AppPreferences;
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
  const [state, favorites, preferences] = await Promise.all([
    loadStoredState(),
    loadFavoriteIds(),
    loadPreferences(),
  ]);
  return {
    app: BACKUP_APP,
    backupVersion: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    state,
    favorites,
    preferences,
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
  return { fileName, uri: file.uri, shared };
}

function sanitizeFavoriteIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.filter((v): v is string => typeof v === 'string' && v.length > 0)));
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
