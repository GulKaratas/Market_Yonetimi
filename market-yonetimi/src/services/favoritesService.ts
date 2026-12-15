import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  sqliteGetMeta,
  sqliteLoadFavoriteIds,
  sqliteSaveFavoriteIds,
  sqliteSetMeta,
} from './storage/sqliteStorage';

/**
 * Favori ürün kimlikleri SQLite’ta saklanır (ürün şemasından bağımsız).
 * Eski AsyncStorage kaydı ilk açılışta bir kez taşınır ve tekrar
 * üstüne yazılmaz; taşıma bayrağı app_meta içinde tutulur.
 */
const LEGACY_FAVORITES_KEY = 'marketim.favorites.v1';
const META_MIGRATED_FAVORITES = 'migrated_favorites_v1';

let migrationPromise: Promise<void> | null = null;

function ensureFavoritesMigrated(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = (async () => {
      if ((await sqliteGetMeta(META_MIGRATED_FAVORITES)) === '1') return;
      const raw = await AsyncStorage.getItem(LEGACY_FAVORITES_KEY);
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) {
            const ids = parsed.filter((v): v is string => typeof v === 'string');
            await sqliteSaveFavoriteIds(ids);
          }
        } catch {
          // Bozuk eski kayıt yok sayılır.
        }
      }
      await sqliteSetMeta(META_MIGRATED_FAVORITES, '1');
    })().catch((error: unknown) => {
      migrationPromise = null;
      throw error;
    });
  }
  return migrationPromise;
}

export async function loadFavoriteIds(): Promise<string[]> {
  try {
    await ensureFavoritesMigrated();
    return await sqliteLoadFavoriteIds();
  } catch {
    return [];
  }
}

export async function saveFavoriteIds(ids: string[]): Promise<void> {
  await sqliteSaveFavoriteIds(ids);
}
