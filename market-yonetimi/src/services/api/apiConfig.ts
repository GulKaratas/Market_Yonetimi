import { dataMode, environment } from '../../config/environment';

/** API istemcisinin tek yapılandırma kaynağı. */
export const apiConfig = {
  baseUrl: environment.apiBaseUrl,
  timeoutMs: environment.apiTimeoutMs,
  mode: dataMode,
} as const;

export function assertApiConfigured(): void {
  if (dataMode !== 'api') {
    throw new Error(
      'API baglantisi yapilandirilmadi. .env icine EXPO_PUBLIC_API_URL girip EXPO_PUBLIC_USE_MOCK_API=false yapin.',
    );
  }
}