import type { Product } from '../types';
import { round2 } from '../utils/money';
import { foldText, normalizeBarcode } from '../utils/text';
import type { ImportedPriceRow } from './priceListText';
import { findByBarcode, productService } from './productService';

export type PriceImportMatchType = 'barcode' | 'name' | null;

export interface PriceImportPreviewEntry {
  row: ImportedPriceRow;
  product: Product | null;
  matchType: PriceImportMatchType;
  oldPurchasePrice?: number;
  oldSalePrice?: number;
  newPurchasePrice?: number;
  newSalePrice?: number;
  /** Fiyatlar gerçekten değişiyorsa true. */
  willChange: boolean;
  /** Eşleşmeme/atlanma nedeni (varsa). */
  skipReason?: string;
}

export interface PriceImportApplyResult {
  updated: number;
  created: number;
  skipped: number;
}

function matchProduct(
  row: ImportedPriceRow,
  products: Product[],
): { product: Product | null; matchType: PriceImportMatchType; skipReason?: string } {
  if (row.barcode) {
    const byBarcode = findByBarcode(products, row.barcode);
    if (byBarcode) return { product: byBarcode, matchType: 'barcode' };
  }
  const foldedName = foldText(row.name);
  if (foldedName) {
    const byName = products.filter((p) => foldText(p.name) === foldedName);
    if (byName.length === 1) return { product: byName[0], matchType: 'name' };
    if (byName.length > 1) {
      return {
        product: null,
        matchType: null,
        skipReason: 'Aynı isimden birden fazla ürün var; barkod gerekli.',
      };
    }
  }
  return { product: null, matchType: null, skipReason: 'Kayıtlı ürün bulunamadı.' };
}

/**
 * Ayrıştırılan satırları kayıtlı ürünlerle eşleştirir ve önizleme çıkarır.
 * Aynı ürün dosyada birden çok kez geçiyorsa eski fiyat, bir önceki
 * satırın yeni fiyatı üzerinden ilerletilir.
 */
export function buildPriceImportPreview(
  rows: ImportedPriceRow[],
  products: Product[],
): PriceImportPreviewEntry[] {
  const currentByProductId = new Map<string, { purchasePrice: number; salePrice: number }>();
  const currentPrices = (product: Product) =>
    currentByProductId.get(product.id) ?? {
      purchasePrice: product.purchasePrice,
      salePrice: product.salePrice,
    };

  return rows.map((row) => {
    const hasPrice = row.purchasePrice !== undefined || row.salePrice !== undefined;
    const { product, matchType, skipReason } = matchProduct(row, products);

    if (!product) {
      return {
        row,
        product: null,
        matchType,
        newPurchasePrice: row.purchasePrice,
        newSalePrice: row.salePrice,
        willChange: false,
        skipReason: hasPrice ? skipReason : 'Fiyat bulunamadı.',
      };
    }

    const current = currentPrices(product);
    const newPurchasePrice = row.purchasePrice ?? current.purchasePrice;
    const newSalePrice = row.salePrice ?? current.salePrice;
    const willChange =
      round2(newPurchasePrice) !== round2(current.purchasePrice) ||
      round2(newSalePrice) !== round2(current.salePrice);
    currentByProductId.set(product.id, {
      purchasePrice: newPurchasePrice,
      salePrice: newSalePrice,
    });

    return {
      row,
      product,
      matchType,
      oldPurchasePrice: current.purchasePrice,
      oldSalePrice: current.salePrice,
      newPurchasePrice,
      newSalePrice,
      willChange,
      skipReason: hasPrice ? undefined : 'Fiyat bulunamadı.',
    };
  });
}

function creatableRow(entry: PriceImportPreviewEntry): boolean {
  return (
    !entry.product &&
    entry.row.name.trim().length > 0 &&
    (entry.row.salePrice !== undefined || entry.row.purchasePrice !== undefined)
  );
}

function creatableKey(entry: PriceImportPreviewEntry): string {
  return entry.row.barcode
    ? `b:${normalizeBarcode(entry.row.barcode)}`
    : `n:${foldText(entry.row.name)}`;
}

export function countCreatable(entries: PriceImportPreviewEntry[]): number {
  const keys = new Set<string>();
  for (const entry of entries) {
    if (creatableRow(entry)) keys.add(creatableKey(entry));
  }
  return keys.size;
}

/**
 * Önizlemeyi uygular: fiyatı değişen eşleşmiş ürünleri toplu günceller;
 * istenirse eşleşmeyen satırlardan yeni ürünler oluşturur
 * (marka/kategori satırdan gelir; kategori yoksa "Diğer", birim "Adet").
 */
export async function applyPriceImport(
  entries: PriceImportPreviewEntry[],
  options: { createUnmatched: boolean; sourceName?: string },
): Promise<PriceImportApplyResult> {
  const note = options.sourceName
    ? `Fiyat listesi içe aktarıldı (${options.sourceName})`
    : 'Fiyat listesi içe aktarıldı';

  // Aynı ürünün dosyadaki son satırı geçerli olsun diye ürün başına tek güncelleme.
  const updatesById = new Map<string, { id: string; purchasePrice?: number; salePrice?: number }>();
  for (const entry of entries) {
    if (!entry.product || !entry.willChange) continue;
    updatesById.set(entry.product.id, {
      id: entry.product.id,
      purchasePrice: entry.newPurchasePrice,
      salePrice: entry.newSalePrice,
    });
  }
  const updated = await productService.bulkUpdatePrices([...updatesById.values()], note);

  let created = 0;
  let skipped = entries.length - updatesById.size;
  if (options.createUnmatched) {
    const seenKeys = new Set<string>();
    for (const entry of entries) {
      if (!creatableRow(entry)) continue;
      const key = creatableKey(entry);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      const salePrice = entry.row.salePrice ?? entry.row.purchasePrice ?? 0;
      await productService.create({
        name: entry.row.name.trim(),
        barcode: entry.row.barcode,
        brand: entry.row.brand ?? '',
        category: entry.row.category?.trim() ? entry.row.category.trim() : 'Diğer',
        unit: 'Adet',
        purchasePrice: entry.row.purchasePrice ?? salePrice,
        salePrice,
        stockQuantity: 0,
      });
      created += 1;
    }
    skipped -= created;
  }

  return { updated: updated.length, created, skipped: Math.max(0, skipped) };
}
