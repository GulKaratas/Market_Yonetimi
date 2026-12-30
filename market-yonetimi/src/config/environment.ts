/**
 * Merkezi ortam yapılandırması.
 * Tüm EXPO_PUBLIC_* değişkenleri yalnızca buradan okunur;
 * ekran/servis dosyaları process.env’e doğrudan dokunmaz.
 *
 * Örnek (.env):
 *   EXPO_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
 *   EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...
 *   EXPO_PUBLIC_API_URL=http://localhost:5000/api
 *   EXPO_PUBLIC_USE_MOCK_API=true
 */
const apiUrlRaw = process.env.EXPO_PUBLIC_API_URL?.trim() ?? '';
const useMockRaw = process.env.EXPO_PUBLIC_USE_MOCK_API?.trim().toLowerCase();
const supabaseUrlRaw = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim() ?? '';
const supabaseAnonKeyRaw = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';

export const environment = {
  appEnv: process.env.EXPO_PUBLIC_APP_ENV?.trim() || 'development',
  apiBaseUrl: apiUrlRaw.replace(/\/+$/, ''),
  useMockApiRequested: useMockRaw === 'true',
  apiTimeoutMs: 15000,
  supabaseUrl: supabaseUrlRaw.replace(/\/+$/, ''),
  supabaseAnonKey: supabaseAnonKeyRaw,
} as const;

export type DataMode = 'mock' | 'api' | 'supabase';

export const hasEnvSupabase =
  environment.supabaseUrl.length > 0 && environment.supabaseAnonKey.length > 0;

/**
 * Supabase yapılandırılmışsa aile içi ortak bulut modu;
 * değilse ASP.NET Core API veya yerel SQLite (mock) modu.
 */
export const dataMode: DataMode = hasEnvSupabase
  ? 'supabase'
  : environment.apiBaseUrl.length > 0 && !environment.useMockApiRequested
    ? 'api'
    : 'mock';

export const isSupabaseMode = dataMode === 'supabase';
export const isMockMode = dataMode === 'mock';
export const isApiMode = dataMode === 'api';
