import { dataMode, isApiMode } from '../config/environment';
import { DEFAULT_MARKET_NAME } from '../constants';
import {
  buildSeedState,
  ensureLocalStoreReady,
  loadCachedState,
  markCatalogSeedCurrent,
  saveStoredState,
} from '../store/persistence';
import {
  sqliteBarcodeExists,
  sqliteBulkUpdatePrices,
  sqliteDeleteProduct,
  sqliteFindByBarcode,
  sqliteGetPriceHistory,
  sqliteGetProductById,
  sqliteInsertProduct,
  sqliteLoadProducts,
  sqliteSaveMarketName,
  sqliteSyncCloudCompetitorPrices,
  sqliteUpdateProduct,
} from './storage/sqliteStorage';
import { ApiError } from '../types/api';
import type {
  CreateProductDto,
  PriceHistoryEntry,
  Product,
  ProductResponse,
  ProductSort,
  StoredState,
  UpdateProductDto,
} from '../types';
import { makeId } from '../utils/id';
import { calcProfit, round2 } from '../utils/money';
import { foldText, normalizeBarcode } from '../utils/text';
import { apiClient } from './api/apiClient';
import { endpoints } from './api/endpoints';
import { categoryService } from './categoryService';
import {
  bulkUpsertCloudProducts,
  deleteCloudProduct,
  fetchCloudCompetitorPrices,
  fetchCloudState,
  isCloudEnabled,
  saveCloudMarketName,
  upsertCloudProduct,
} from './cloud/supabaseService';

interface StoreSettingsDto {
  marketName: string;
}

function withCategoryId(dto: CreateProductDto): CreateProductDto {
  return {
    ...dto,
    categoryId: dto.categoryId ?? categoryService.idForName(dto.category),
  };
}

function isNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}

/**
 * Ürün servisi — ekranlar veriye yalnızca buradan erişir.
 * Yerel SQLite üzerinden çalışır; giriş kilidi yoktur,
 * tüm işlemler oturum olmadan doğrudan çalışır.
 */
export const productService = {
  mode: dataMode,

  /** Açılış durumu: mock’ta yerel kayıt, API’de sunucu (+ önbellek). */
  async getStoreState(): Promise<StoredState> {
    if (isApiMode) {
      try {
        const products = await apiClient.get<ProductResponse[]>(endpoints.products());
        const histories = await Promise.all(
          products.map(async (product) => {
            try {
              return await apiClient.get<PriceHistoryEntry[]>(
                endpoints.productPriceHistory(product.id),
              );
            } catch {
              return [] as PriceHistoryEntry[];
            }
          }),
        );
        let marketName = DEFAULT_MARKET_NAME;
        try {
          const settings = await apiClient.get<StoreSettingsDto>(
            endpoints.storeSettings(),
          );
          if (settings.marketName?.trim()) marketName = settings.marketName;
        } catch {
          // ayarlar uç noktası yoksa varsayılan ad kullanılır
        }
        const state: StoredState = {
          products,
          history: histories.flat(),
          marketName,
        };
        await saveStoredState(state).catch(() => undefined);
        return state;
      } catch (error) {
        const cached = await loadCachedState();
        if (cached) return cached;
        // Önbellek de yoksa hata yukarı taşınır: sahte demo ürünleri
        // gerçek veriymiş gibi göstermemek için seed uydurulmaz.
        throw error;
      }
    }
    if (await isCloudEnabled()) {
      try {
        const cloud = await fetchCloudState();
        if (cloud) {
          // Buluttaki rakip market fiyatlarını da yerel SQLite'a eşitle (eski bayat API kayıtlarını temizleyerek).
          void fetchCloudCompetitorPrices()
            .then((cloudComp) => {
              if (cloudComp && cloudComp.length > 0) {
                return sqliteSyncCloudCompetitorPrices(
                  cloudComp.map((r) => ({
                    productId: r.productId,
                    barcode: r.barcode,
                    marketName: r.marketName,
                    marketId: r.marketId,
                    source: r.source,
                    price: r.price,
                    previousPrice: r.previousPrice,
                    discount: r.discount,
                    promotionText: r.promotionText,
                    updatedAt: r.updatedAt,
                  })),
                );
              }
            })
            .catch(() => undefined);
          if (cloud.products.length > 0) {
            await saveStoredState(cloud).catch(() => undefined);
            return cloud;
          }
          const local = await ensureLocalStoreReady();
          if (local.products.length === 0) {
            return cloud;
          }
          return local;
        }
      } catch (error) {
        console.warn('Buluttan veri okunamadı, yerel önbellek kullanılıyor:', error);
      }
    }
    return ensureLocalStoreReady();
  },

  async getAll(): Promise<Product[]> {
    if (isApiMode) {
      return apiClient.get<ProductResponse[]>(endpoints.products());
    }
    await ensureLocalStoreReady();
    return sqliteLoadProducts();
  },

  async getById(id: string): Promise<Product | null> {
    if (isApiMode) {
      try {
        return await apiClient.get<ProductResponse>(endpoints.productById(id));
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    }
    await ensureLocalStoreReady();
    return sqliteGetProductById(id);
  },

  async getByBarcode(barcode: string): Promise<Product | null> {
    const code = normalizeBarcode(barcode);
    if (!code) return null;
    if (isApiMode) {
      try {
        return await apiClient.get<ProductResponse>(
          endpoints.productByBarcode(code),
        );
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    }
    await ensureLocalStoreReady();
    return sqliteFindByBarcode(code);
  },

  async create(input: CreateProductDto): Promise<Product> {
    const dto = withCategoryId(input);
    if (isApiMode) {
      return apiClient.post<ProductResponse>(endpoints.products(), dto);
    }
    await ensureLocalStoreReady();
    if (await sqliteBarcodeExists(dto.barcode)) {
      throw new Error('Bu barkodla kayıtlı bir ürün zaten var.');
    }
    const now = new Date().toISOString();
    const product: Product = {
      ...dto,
      id: makeId('p'),
      barcode: dto.barcode.trim(),
      purchasePrice: round2(dto.purchasePrice),
      salePrice: round2(dto.salePrice),
      createdAt: now,
      updatedAt: now,
    };
    const entry: PriceHistoryEntry = {
      id: makeId('h'),
      productId: product.id,
      purchasePrice: product.purchasePrice,
      salePrice: product.salePrice,
      changedAt: now,
      note: 'Ürün eklendi',
    };
    await sqliteInsertProduct(product, entry);
    void upsertCloudProduct(product, entry).catch((err) =>
      console.warn('Ürün buluta eşitlenemedi:', err),
    );
    return product;
  },

  async update(id: string, patch: UpdateProductDto): Promise<Product> {
    if (isApiMode) {
      const dto: UpdateProductDto = {
        ...patch,
        categoryId:
          patch.categoryId ??
          (patch.category ? categoryService.idForName(patch.category) : undefined),
      };
      return apiClient.put<ProductResponse>(endpoints.productById(id), dto);
    }
    await ensureLocalStoreReady();
    const current = await sqliteGetProductById(id);
    if (!current) {
      throw new Error(`Ürün bulunamadı: ${id}`);
    }
    if (patch.barcode && (await sqliteBarcodeExists(patch.barcode, id))) {
      throw new Error('Bu barkodla kayıtlı bir ürün zaten var.');
    }
    const updated: Product = {
      ...current,
      ...patch,
      barcode: patch.barcode ? patch.barcode.trim() : current.barcode,
      categoryId:
        patch.categoryId ??
        (patch.category ? categoryService.idForName(patch.category) : current.categoryId),
      purchasePrice:
        patch.purchasePrice !== undefined
          ? round2(patch.purchasePrice)
          : current.purchasePrice,
      salePrice:
        patch.salePrice !== undefined ? round2(patch.salePrice) : current.salePrice,
      updatedAt: new Date().toISOString(),
    };
    const priceChanged =
      updated.salePrice !== current.salePrice ||
      updated.purchasePrice !== current.purchasePrice;
    const historyEntry = priceChanged
      ? {
          id: makeId('h'),
          productId: id,
          purchasePrice: updated.purchasePrice,
          salePrice: updated.salePrice,
          changedAt: updated.updatedAt,
          note: 'Fiyat güncellendi',
        }
      : null;
    await sqliteUpdateProduct(updated, historyEntry);
    void upsertCloudProduct(updated, historyEntry).catch((err) =>
      console.warn('Güncelleme buluta eşitlenemedi:', err),
    );
    return updated;
  },

  /**
   * Birden çok ürünün fiyatını tek seferde günceller (fiyat listesi içe aktarma).
   * Fiyatı değişen her ürün için geçmişe notla kayıt eklenir (mock modda).
   */
  async bulkUpdatePrices(
    updates: { id: string; purchasePrice?: number; salePrice?: number }[],
    note = 'Fiyat listesi içe aktarıldı',
  ): Promise<Product[]> {
    if (updates.length === 0) return [];
    if (isApiMode) {
      const updated: Product[] = [];
      for (const update of updates) {
        updated.push(
          await apiClient.put<ProductResponse>(endpoints.productById(update.id), {
            purchasePrice: update.purchasePrice,
            salePrice: update.salePrice,
          }),
        );
      }
      return updated;
    }
    await ensureLocalStoreReady();
    const updatedProducts = await sqliteBulkUpdatePrices(updates, note);
    if (updatedProducts.length > 0 && (await isCloudEnabled())) {
      const historyEntries: PriceHistoryEntry[] = [];
      for (const product of updatedProducts) {
        const hist = await sqliteGetPriceHistory(product.id).catch(() => []);
        const latest = hist[hist.length - 1];
        if (latest) historyEntries.push(latest);
      }
      void bulkUpsertCloudProducts(updatedProducts, historyEntries).catch((err) =>
        console.warn('Toplu güncelleme buluta eşitlenemedi:', err),
      );
    }
    return updatedProducts;
  },

  async delete(id: string): Promise<void> {
    if (isApiMode) {
      await apiClient.delete(endpoints.productById(id));
      return;
    }
    await ensureLocalStoreReady();
    await sqliteDeleteProduct(id);
    void deleteCloudProduct(id).catch((err) =>
      console.warn('Silme işlemi buluta eşitlenemedi:', err),
    );
  },

  async getPriceHistory(productId: string): Promise<PriceHistoryEntry[]> {
    if (isApiMode) {
      const entries = await apiClient.get<PriceHistoryEntry[]>(
        endpoints.productPriceHistory(productId),
      );
      return [...entries].sort(
        (a, b) => new Date(a.changedAt).getTime() - new Date(b.changedAt).getTime(),
      );
    }
    await ensureLocalStoreReady();
    return sqliteGetPriceHistory(productId);
  },

  async setMarketName(name: string): Promise<void> {
    const trimmed = name.trim();
    if (!trimmed) return;
    if (isApiMode) {
      await apiClient.put<StoreSettingsDto>(endpoints.storeSettings(), {
        marketName: trimmed,
      });
      return;
    }
    await ensureLocalStoreReady();
    await sqliteSaveMarketName(trimmed);
    void saveCloudMarketName(trimmed).catch((err) =>
      console.warn('Market adı buluta eşitlenemedi:', err),
    );
  },

  /** Kataloğu SEHER GIDA başlangıç listesine sıfırlar (yalnızca mock mod). */
  async resetToSeed(): Promise<StoredState> {
    if (isApiMode) {
      throw new Error('Sifirlama yalnizca yerel (mock) modda kullanilabilir.');
    }
    const seed = buildSeedState();
    await saveStoredState(seed);
    await markCatalogSeedCurrent().catch(() => undefined);
    return seed;
  },
};

/* ------------------------------------------------------------------ */
/* Saf yardımcılar (senkron; önbellek üzerinde çalışan ekran mantığı)  */
/* ------------------------------------------------------------------ */

export interface ProductFilter {
  query: string;
  category: string;
  brand: string;
}

export function filterProducts(products: Product[], filter: ProductFilter): Product[] {
  const query = foldText(filter.query);
  return products.filter((product) => {
    if (filter.category !== 'Tümü' && product.category !== filter.category) {
      return false;
    }
    if (filter.brand !== 'Tümü' && product.brand !== filter.brand) {
      return false;
    }
    if (!query) return true;
    const haystack = foldText(
      `${product.name} ${product.brand} ${product.category} ${product.barcode}`,
    );
    const barcodeQuery = normalizeBarcode(filter.query);
    return (
      haystack.includes(query) ||
      (barcodeQuery.length > 0 &&
        normalizeBarcode(product.barcode).includes(barcodeQuery))
    );
  });
}

export function sortProducts(products: Product[], sort: ProductSort): Product[] {
  const list = [...products];
  switch (sort) {
    case 'priceAsc':
      return list.sort((a, b) => a.salePrice - b.salePrice);
    case 'priceDesc':
      return list.sort((a, b) => b.salePrice - a.salePrice);
    case 'marginDesc':
      return list.sort((a, b) => {
        const ra = calcProfit(a.purchasePrice, a.salePrice).ratePercent ?? -Infinity;
        const rb = calcProfit(b.purchasePrice, b.salePrice).ratePercent ?? -Infinity;
        return rb - ra;
      });
    case 'nameAsc':
      return list.sort((a, b) => a.name.localeCompare(b.name, 'tr-TR'));
    case 'newest':
    default:
      return list.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
  }
}

export function findByBarcode(products: Product[], code: string): Product | undefined {
  const target = normalizeBarcode(code);
  if (!target) return undefined;
  return products.find((p) => normalizeBarcode(p.barcode) === target);
}

export function barcodeExists(
  products: Product[],
  code: string,
  excludeId?: string,
): boolean {
  const target = normalizeBarcode(code);
  if (!target) return false;
  return products.some(
    (p) => p.id !== excludeId && normalizeBarcode(p.barcode) === target,
  );
}

export function getBrands(products: Product[]): string[] {
  const brands = Array.from(
    new Set(products.map((p) => p.brand).filter((b) => b.trim().length > 0)),
  );
  return brands.sort((a, b) => a.localeCompare(b, 'tr-TR'));
}

export function getProductById(
  products: Product[],
  id: string,
): Product | undefined {
  return products.find((p) => p.id === id);
}