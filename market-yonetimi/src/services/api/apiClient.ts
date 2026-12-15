import { ApiError, type ApiResponse } from '../../types/api';
import { apiConfig, assertApiConfigured } from './apiConfig';
import { clearAuthSession, getAuthToken } from '../authStorage';

interface RequestOptions {
  headers?: Record<string, string>;
  timeoutMs?: number;
}

type ErrorBody = {
  message?: string;
  title?: string;
  code?: string;
  errors?: Record<string, string[]>;
} | null;

function validationMessage(body: ErrorBody): string | undefined {
  if (!body?.errors) return undefined;
  const messages = Object.values(body.errors).flat().filter(Boolean);
  return messages.length > 0 ? messages.join(' ') : undefined;
}

async function parseBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

function isEnvelope(body: unknown): body is ApiResponse<unknown> {
  return (
    typeof body === 'object' &&
    body !== null &&
    'success' in body &&
    'data' in body
  );
}

function unwrap<T>(body: unknown, status: number): T {
  if (isEnvelope(body)) {
    if (!body.success) {
      throw new ApiError(
        status,
        body.message ?? 'Sunucu istegi reddetti.',
        undefined,
        body,
      );
    }
    return body.data as T;
  }
  return body as T;
}

/**
 * Merkezi HTTP istemcisi.
 * Tüm istekler buraya gelir: base URL, zaman aşımı, JSON,
 * durum kodu ve ApiError yönetimi tek katmandadır.
 * Yalnızca API modunda çalışır; mock modda servisler bu
 * istemciyi hiç çağırmaz.
 */
class ApiClient {
  async get<T>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('GET', path, undefined, options);
  }

  async post<T>(
    path: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    return this.request<T>('POST', path, body, options);
  }

  async put<T>(
    path: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    return this.request<T>('PUT', path, body, options);
  }

  async patch<T>(
    path: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    return this.request<T>('PATCH', path, body, options);
  }

  async delete<T = void>(
    path: string,
    options?: RequestOptions,
  ): Promise<T> {
    return this.request<T>('DELETE', path, undefined, options);
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    options?: RequestOptions,
  ): Promise<T> {
    assertApiConfigured();
    const token = await getAuthToken().catch(() => null);
    const timeoutMs = options?.timeoutMs ?? apiConfig.timeoutMs;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetch(path, {
        method,
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...options?.headers,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch (error) {
      const aborted =
        error instanceof Error && error.name === 'AbortError';
      throw new ApiError(
        0,
        aborted
          ? 'Istek zaman asimina ugradi.'
          : 'Ag baglantisi kurulamadi.',
        aborted ? 'TIMEOUT' : 'NETWORK_ERROR',
        error,
      );
    } finally {
      clearTimeout(timer);
    }

    const parsed = await parseBody(response).catch(() => null);
    if (!response.ok) {
      if (response.status === 401) {
        await clearAuthSession().catch(() => undefined);
      }
      const errorBody = parsed as ErrorBody;
      const textBody =
        typeof parsed === 'string' && parsed.trim() ? parsed.trim().slice(0, 200) : undefined;
      throw new ApiError(
        response.status,
        errorBody?.message ??
          validationMessage(errorBody) ??
          errorBody?.title ??
          textBody ??
          `HTTP ${response.status}`,
        errorBody?.code,
        parsed,
      );
    }
    return unwrap<T>(parsed, response.status);
  }
}

export const apiClient = new ApiClient();