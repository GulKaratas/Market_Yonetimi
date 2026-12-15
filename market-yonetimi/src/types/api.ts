/**
 * Backend zarf (envelope) ve hata sözleşmesi.
 * ASP.NET Core API ham DTO da dönebilir; apiClient her iki
 * biçimi de destekler (bkz. services/api/apiClient.ts).
 */
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;

  constructor(status: number, message: string, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}