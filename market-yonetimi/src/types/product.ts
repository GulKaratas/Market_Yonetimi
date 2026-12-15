/**
 * Ürün sözleşmesi (backend DTO uyumlu).
 * category: UI’da gösterilen kategori adı.
 * categoryId: backend ilişki anahtarı (varsa) — mock modda
 * kategori adından türetilir (bkz. categoryService.idForName).
 */
export interface Product {
  id: string;
  name: string;
  barcode: string;
  brand: string;
  category: string;
  categoryId?: string;
  unit: string;
  purchasePrice: number;
  salePrice: number;
  stockQuantity: number;
  imageUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export type ProductResponse = Product;

export type CreateProductDto = Omit<Product, 'id' | 'createdAt' | 'updatedAt'>;

export type UpdateProductDto = Partial<CreateProductDto>;

/** Geriye dönük uyumluluk takma adı (eski kodlar ProductInput kullanır). */
export type ProductInput = CreateProductDto;

export type ProductSort =
  | 'newest'
  | 'priceAsc'
  | 'priceDesc'
  | 'marginDesc'
  | 'nameAsc';

export interface PriceHistoryEntry {
  id: string;
  productId: string;
  purchasePrice: number;
  salePrice: number;
  changedAt: string;
  note?: string;
}

/** Cihazda saklanan birleşik durum (mock mod + API önbelleği). */
export interface StoredState {
  products: Product[];
  history: PriceHistoryEntry[];
  marketName: string;
}