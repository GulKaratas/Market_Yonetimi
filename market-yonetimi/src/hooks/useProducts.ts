import { useStore } from '../store/StoreContext';
import type { Product } from '../types';

/**
 * Ürün listesi ve işlemleri için hazır hook.
 * Veriler merkezi store önbelleğinden gelir; yazmalar
 * productService üzerinden gerçekleştirilir.
 */
export function useProducts() {
  const {
    products,
    hydrated,
    addProduct,
    updateProduct,
    deleteProduct,
    findByBarcode,
  } = useStore();

  return {
    products,
    isLoading: !hydrated,
    createProduct: addProduct,
    updateProduct,
    deleteProduct,
    findByBarcode,
  };
}

export function useProduct(id?: string) {
  const { getProduct, hydrated } = useStore();
  const product: Product | undefined = id ? getProduct(id) : undefined;
  return { product, isLoading: !hydrated };
}