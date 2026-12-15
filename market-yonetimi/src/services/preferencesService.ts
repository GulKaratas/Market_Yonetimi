import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  sqliteGetMeta,
  sqliteGetPreferencesJson,
  sqliteSavePreferencesJson,
  sqliteSetMeta,
} from './storage/sqliteStorage';

/**
 * Cihazda saklanan kullanıcı tercihleri (bildirim, tema, dil, profil).
 * Tercihler SQLite preferences tablosunda tek kayıt olarak tutulur.
 * Eski AsyncStorage kaydı ilk açılışta bir kez taşınır.
 * Mock/API ayrımı yapılmaz; tercihler her iki modda da yereldir.
 */
const LEGACY_PREFERENCES_KEY = 'marketim.preferences.v1';
const META_MIGRATED_PREFERENCES = 'migrated_preferences_v1';

export type ThemePreference = 'system' | 'light' | 'dark';
export type LanguagePreference = 'tr' | 'en';

export interface NotificationPreferences {
  enabled: boolean;
  stockAlerts: boolean;
  priceAlerts: boolean;
}

export interface ProfilePreferences {
  displayName: string;
  phone: string;
}

export interface AppPreferences {
  notifications: NotificationPreferences;
  theme: ThemePreference;
  language: LanguagePreference;
  profile: ProfilePreferences;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  notifications: { enabled: true, stockAlerts: true, priceAlerts: true },
  theme: 'system',
  language: 'tr',
  profile: { displayName: '', phone: '' },
};

function asTheme(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system'
    ? value
    : DEFAULT_PREFERENCES.theme;
}

function asLanguage(value: unknown): LanguagePreference {
  return value === 'en' ? 'en' : 'tr';
}

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Ham veriyi doğrulanmış tercihlere çevirir (taşıma/yedek için de kullanılır). */
export function sanitizePreferences(raw: unknown): AppPreferences {
  const parsed = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<AppPreferences>;
  const notifications = (parsed.notifications ?? {}) as Partial<NotificationPreferences>;
  const profile = (parsed.profile ?? {}) as Partial<ProfilePreferences>;
  return {
    notifications: {
      enabled: asBool(notifications.enabled, DEFAULT_PREFERENCES.notifications.enabled),
      stockAlerts: asBool(
        notifications.stockAlerts,
        DEFAULT_PREFERENCES.notifications.stockAlerts,
      ),
      priceAlerts: asBool(notifications.priceAlerts, DEFAULT_PREFERENCES.notifications.priceAlerts),
    },
    theme: asTheme(parsed.theme),
    language: asLanguage(parsed.language),
    profile: {
      displayName: asText(profile.displayName),
      phone: asText(profile.phone),
    },
  };
}

let migrationPromise: Promise<void> | null = null;

function ensurePreferencesMigrated(): Promise<void> {
  if (!migrationPromise) {
    migrationPromise = (async () => {
      if ((await sqliteGetMeta(META_MIGRATED_PREFERENCES)) === '1') return;
      const raw = await AsyncStorage.getItem(LEGACY_PREFERENCES_KEY);
      if (raw) {
        try {
          const parsed = JSON.parse(raw) as unknown;
          await sqliteSavePreferencesJson(JSON.stringify(sanitizePreferences(parsed)));
        } catch {
          // Bozuk eski kayıt yok sayılır.
        }
      }
      await sqliteSetMeta(META_MIGRATED_PREFERENCES, '1');
    })().catch((error: unknown) => {
      migrationPromise = null;
      throw error;
    });
  }
  return migrationPromise;
}

export async function loadPreferences(): Promise<AppPreferences> {
  try {
    await ensurePreferencesMigrated();
    const raw = await sqliteGetPreferencesJson();
    if (!raw) return DEFAULT_PREFERENCES;
    return sanitizePreferences(JSON.parse(raw) as unknown);
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export async function savePreferences(patch: Partial<AppPreferences>): Promise<AppPreferences> {
  const current = await loadPreferences();
  const next: AppPreferences = {
    ...current,
    ...patch,
    notifications: { ...current.notifications, ...(patch.notifications ?? {}) },
    profile: { ...current.profile, ...(patch.profile ?? {}) },
  };
  await sqliteSavePreferencesJson(JSON.stringify(next));
  return next;
}
