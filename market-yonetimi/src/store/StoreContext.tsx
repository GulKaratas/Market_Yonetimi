import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { DEFAULT_MARKET_NAME } from '../constants';
import {
  findByBarcode as findByBarcodeIn,
  getProductById,
  productService,
} from '../services/productService';
import {
  applyPriceImport,
  type PriceImportApplyResult,
  type PriceImportPreviewEntry,
} from '../services/priceImportService';
import { loadFavoriteIds, saveFavoriteIds } from '../services/favoritesService';
import {
  maybeAutoBackup,
  restoreValidatedBackup,
  type BackupRestoreResult,
  type ValidatedBackup,
} from '../services/storage/backupService';
import { loadCachedState, loadStoredState } from './persistence';
import type {
  CreateProductDto,
  PriceHistoryEntry,
  Product,
  StoredState,
  UpdateProductDto,
} from '../types';

/**
 * Merkezi uygulama durumu (önbellek).
 * Kalıcı kaynağa erişim productService üzerinden olur:
 * mock modda yerel SQLite, API modunda ASP.NET Core Web API.
 * Ekranlar bu hook’un senkron okuma alanlarını kullanır;
 * yazma işlemleri servis katmanına devreder.
 */
interface StoreValue {
  products: Product[];
  history: PriceHistoryEntry[];
  marketName: string;
  hydrated: boolean;
  /** Son yükleme/yenileme başarısız oldu; ekrandaki veri eski olabilir. */
  loadError: boolean;
  addProduct: (input: CreateProductDto) => Promise<string>;
  updateProduct: (id: string, patch: UpdateProductDto) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  getProduct: (id: string) => Product | undefined;
  findByBarcode: (code: string) => Product | undefined;
  getHistoryFor: (productId: string) => PriceHistoryEntry[];
  applyPriceImport: (
    entries: PriceImportPreviewEntry[],
    options: { createUnmatched: boolean; sourceName?: string },
  ) => Promise<PriceImportApplyResult>;
  favoriteIds: string[];
  isFavorite: (id: string) => boolean;
  toggleFavorite: (id: string) => Promise<boolean>;
  setMarketName: (name: string) => Promise<void>;
  resetDemoData: () => Promise<void>;
  /** Doğrulanmış JSON yedeğini SQLite’a geri yükler ve durumu yeniler. */
  restoreBackup: (backup: ValidatedBackup) => Promise<BackupRestoreResult>;
  /** Kaynağı yeniden okur; hata olursa mevcut durum korunur. */
  refresh: () => Promise<void>;
}

const StoreContext = createContext<StoreValue | null>(null);

const EMPTY_STATE: StoredState = {
  products: [],
  history: [],
  marketName: DEFAULT_MARKET_NAME,
};

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<StoredState>(EMPTY_STATE);
  const [hydrated, setHydrated] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    loadFavoriteIds()
      .then((ids) => {
        if (!cancelled) setFavoriteIds(ids);
      })
      .catch(() => undefined);
    (async () => {
      try {
        const initial = await productService.getStoreState();
        if (!cancelled) {
          setState(initial);
          setHydrated(true);
          // Günde bir kez otomatik yerel yedek (throttle backupService içinde).
          void maybeAutoBackup().catch(() => undefined);
        }
      } catch (error) {
        console.warn('Baslangic verisi yuklenemedi:', error);
        const cached = await loadCachedState().catch(() => null);
        if (!cancelled) {
          setState(cached ?? EMPTY_STATE);
          setLoadError(true);
          setHydrated(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await productService.getStoreState();
      setState(next);
      setLoadError(false);
      try {
        setFavoriteIds(await loadFavoriteIds());
      } catch {
        // Favoriler yenilenemezse mevcut liste korunur.
      }
    } catch (error) {
      // Yenileme başarısızsa ekrandaki veri silinmez; eski durumda kalınır
      // ancak hata bayrağı ile kullanıcıya gösterilir.
      console.warn('Veriler yenilenemedi:', error);
      setLoadError(true);
    }
  }, []);

  const addProduct = useCallback(
    async (input: CreateProductDto): Promise<string> => {
      const product = await productService.create(input);
      await refresh();
      // Yenileme başarısız/eski ise yeni ürünü yine de önbelleğe al;
      // yoksa formun gittiği detay ekranı ürünü bulamaz.
      setState((prev) =>
        prev.products.some((p) => p.id === product.id)
          ? prev
          : { ...prev, products: [product, ...prev.products] },
      );
      return product.id;
    },
    [refresh],
  );

  const updateProduct = useCallback(
    async (id: string, patch: UpdateProductDto) => {
      const updated = await productService.update(id, patch);
      await refresh();
      setState((prev) => ({
        ...prev,
        products: prev.products.map((p) => (p.id === id ? updated : p)),
      }));
    },
    [refresh],
  );

  const deleteProduct = useCallback(
    async (id: string) => {
      await productService.delete(id);
      await refresh();
      setState((prev) => ({
        ...prev,
        products: prev.products.filter((p) => p.id !== id),
        history: prev.history.filter((h) => h.productId !== id),
      }));
      setFavoriteIds((prev) => {
        const next = prev.filter((f) => f !== id);
        if (next.length !== prev.length) void saveFavoriteIds(next).catch(() => undefined);
        return next;
      });
    },
    [refresh],
  );

  const isFavorite = useCallback(
    (id: string) => favoriteIds.includes(id),
    [favoriteIds],
  );

  /** Favori durumunu anında değiştirir ve kalıcı olarak yazar. Yeni durumu döner. */
  const toggleFavorite = useCallback(
    async (id: string): Promise<boolean> => {
      const next = favoriteIds.includes(id)
        ? favoriteIds.filter((f) => f !== id)
        : [...favoriteIds, id];
      setFavoriteIds(next);
      try {
        await saveFavoriteIds(next);
      } catch (error) {
        console.warn('Favori kaydedilemedi:', error);
        setFavoriteIds(favoriteIds);
        throw error;
      }
      return next.includes(id);
    },
    [favoriteIds],
  );

  const getProduct = useCallback(
    (id: string) => getProductById(state.products, id),
    [state.products],
  );

  const findByBarcode = useCallback(
    (code: string) => findByBarcodeIn(state.products, code),
    [state.products],
  );

  const getHistoryFor = useCallback(
    (productId: string) =>
      state.history
        .filter((h) => h.productId === productId)
        .sort((a, b) => new Date(a.changedAt).getTime() - new Date(b.changedAt).getTime()),
    [state.history],
  );

  const importPrices = useCallback(
    async (
      entries: PriceImportPreviewEntry[],
      options: { createUnmatched: boolean; sourceName?: string },
    ): Promise<PriceImportApplyResult> => {
      const result = await applyPriceImport(entries, options);
      await refresh();
      return result;
    },
    [refresh],
  );

  const setMarketName = useCallback(
    async (name: string) => {
      if (!name.trim()) return;
      await productService.setMarketName(name);
      await refresh();
    },
    [refresh],
  );

  const restoreBackup = useCallback(async (backup: ValidatedBackup) => {
    const result = await restoreValidatedBackup(backup);
    setState(await loadStoredState());
    setLoadError(false);
    setFavoriteIds(await loadFavoriteIds().catch(() => []));
    return result;
  }, []);

  const resetDemoData = useCallback(async () => {
    const seed = await productService.resetToSeed();
    setState(seed);
    setLoadError(false);
    setFavoriteIds([]);
    await saveFavoriteIds([]).catch(() => undefined);
  }, []);

  const value = useMemo<StoreValue>(
    () => ({
      products: state.products,
      history: state.history,
      marketName: state.marketName,
      hydrated,
      loadError,
      addProduct,
      updateProduct,
      deleteProduct,
      getProduct,
      findByBarcode,
      getHistoryFor,
      favoriteIds,
      isFavorite,
      toggleFavorite,
      applyPriceImport: importPrices,
      setMarketName,
      resetDemoData,
      restoreBackup,
      refresh,
    }),
    [
      state,
      hydrated,
      loadError,
      addProduct,
      updateProduct,
      deleteProduct,
      getProduct,
      findByBarcode,
      getHistoryFor,
      favoriteIds,
      isFavorite,
      toggleFavorite,
      importPrices,
      setMarketName,
      resetDemoData,
      restoreBackup,
      refresh,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore yalnızca StoreProvider içinde kullanılabilir');
  return ctx;
}