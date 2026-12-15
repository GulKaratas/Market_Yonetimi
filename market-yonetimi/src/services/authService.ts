import { isApiMode } from '../config/environment';
import { ApiError } from '../types/api';
import { apiClient } from './api/apiClient';
import { endpoints } from './api/endpoints';
import {
  clearAuthSession,
  getAuthSession,
  saveAuthSession,
  type AuthSession,
} from './authStorage';

export type { AuthSession };

interface AuthResponseDto {
  token: string;
  email: string;
  displayName?: string | null;
  expiresAt?: string;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export const DEMO_EMAIL = 'demo@market.local';
export const DEMO_PASSWORD = 'Demo123!';

function assertDemoPassword(email: string, password: string): void {
  if (email === DEMO_EMAIL && password !== DEMO_PASSWORD) {
    throw new ApiError(401, 'Demo hesabı şifresi hatalı. Demo şifresi: Demo123!');
  }
}

/**
 * Kimlik doğrulama servisi.
 * API modunda JWT alır; mock modda yerel sahte oturum açar
 * (ekran akışlarının çevrimdışı test edilebilmesi için).
 */
export const authService = {
  async login(email: string, password: string): Promise<AuthSession> {
    const cleanEmail = normalizeEmail(email);
    if (!isApiMode) {
      assertDemoPassword(cleanEmail, password);
      const session: AuthSession = { token: 'mock-token', email: cleanEmail };
      await saveAuthSession(session);
      return session;
    }
    const response = await apiClient.post<AuthResponseDto>(endpoints.authLogin(), {
      email: cleanEmail,
      password,
    });
    const session: AuthSession = {
      token: response.token,
      email: response.email,
      displayName: response.displayName ?? null,
      expiresAt: response.expiresAt,
    };
    await saveAuthSession(session);
    return session;
  },

  async register(
    email: string,
    password: string,
    displayName?: string,
  ): Promise<AuthSession> {
    const cleanEmail = normalizeEmail(email);
    if (!isApiMode) {
      const session: AuthSession = {
        token: 'mock-token',
        email: cleanEmail,
        displayName: displayName?.trim() || null,
      };
      await saveAuthSession(session);
      return session;
    }
    const response = await apiClient.post<AuthResponseDto>(endpoints.authRegister(), {
      email: cleanEmail,
      password,
      displayName: displayName?.trim() || undefined,
    });
    const session: AuthSession = {
      token: response.token,
      email: response.email,
      displayName: response.displayName ?? null,
      expiresAt: response.expiresAt,
    };
    await saveAuthSession(session);
    return session;
  },

  async logout(): Promise<void> {
    await clearAuthSession();
  },

  async getSession(): Promise<AuthSession | null> {
    return getAuthSession();
  },
};