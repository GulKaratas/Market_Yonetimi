/**
 * Merkezi ortam yapılandırması.
 * Tüm EXPO_PUBLIC_* değişkenleri yalnızca buradan okunur;
 * ekran/servis dosyaları process.env’e doğrudan dokunmaz.
 *
 * Örnek (.env):
 *   EXPO_PUBLIC_API_URL=http://localhost:5000/api
 *   EXPO_PUBLIC_USE_MOCK_API=true
 */
const apiUrlRaw = process.env.EXPO_PUBLIC_API_URL?.trim() ?? '';
const useMockRaw = process.env.EXPO_PUBLIC_USE_MOCK_API?.trim().toLowerCase();

export const environment = {
  appEnv: process.env.EXPO_PUBLIC_APP_ENV?.trim() || 'development',
  apiBaseUrl: apiUrlRaw.replace(/\/+$/, ''),
  useMockApiRequested: useMockRaw === 'true',
  apiTimeoutMs: 15000,
} as const;

export type DataMode = 'mock' | 'api';

/**
 * URL tanımlı değilse zorunlu olarak mock modu.
 * Backend hazır olduğunda yalnızca .env değiştirilir.
 */
export const dataMode: DataMode =
  environment.apiBaseUrl.length > 0 && !environment.useMockApiRequested
    ? 'api'
    : 'mock';

export const isMockMode = dataMode === 'mock';
export const isApiMode = dataMode === 'api';