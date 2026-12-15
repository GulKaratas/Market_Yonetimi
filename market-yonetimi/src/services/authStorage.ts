import AsyncStorage from '@react-native-async-storage/async-storage';
import { isApiMode } from '../config/environment';

export interface AuthSession {
  token: string;
  email: string;
  displayName?: string | null;
  expiresAt?: string;
}

// Mock ve API oturumları ayrı anahtarlarda tutulur; böylece mock token’ı
// gerçek API’ye Bearer olarak sızmaz (bkz. persistence anahtar ayrımı).
const AUTH_KEY = isApiMode ? 'marketim.auth.api.v1' : 'marketim.auth.v1';

export async function getAuthSession(): Promise<AuthSession | null> {
  try {
    const raw = await AsyncStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthSession>;
    if (!parsed.token || !parsed.email) return null;
    const session: AuthSession = {
      token: parsed.token,
      email: parsed.email,
      displayName: parsed.displayName ?? null,
      expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : undefined,
    };
    if (session.expiresAt) {
      const expiry = new Date(session.expiresAt).getTime();
      if (Number.isFinite(expiry) && Date.now() >= expiry) {
        await clearAuthSession().catch(() => undefined);
        return null;
      }
    }
    return session;
  } catch {
    return null;
  }
}

export async function getAuthToken(): Promise<string | null> {
  const session = await getAuthSession();
  return session?.token ?? null;
}

export async function saveAuthSession(session: AuthSession): Promise<void> {
  await AsyncStorage.setItem(AUTH_KEY, JSON.stringify(session));
}

export async function clearAuthSession(): Promise<void> {
  await AsyncStorage.removeItem(AUTH_KEY);
}