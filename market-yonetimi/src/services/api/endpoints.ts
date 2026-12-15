import { apiConfig } from './apiConfig';

/**
 * REST uç noktaları (ASP.NET Core Web API sözleşmesi).
 * Base URL tek yerden değişir: apiConfig.baseUrl.
 */
const base = () => apiConfig.baseUrl;

export const endpoints = {
  products: () => `${base()}/products`,
  productById: (id: string) => `${base()}/products/${encodeURIComponent(id)}`,
  productByBarcode: (barcode: string) =>
    `${base()}/products/barcode/${encodeURIComponent(barcode)}`,
  productPriceHistory: (id: string) =>
    `${base()}/products/${encodeURIComponent(id)}/price-history`,
  marketPrices: (productId: string) =>
    `${base()}/products/${encodeURIComponent(productId)}/market-prices`,
  marketPricesByBarcode: (barcode: string) =>
    `${base()}/market-prices?barcode=${encodeURIComponent(barcode)}`,
  categories: () => `${base()}/categories`,
  storeSettings: () => `${base()}/store/settings`,
  authLogin: () => `${base()}/auth/login`,
  authRegister: () => `${base()}/auth/register`,
} as const;