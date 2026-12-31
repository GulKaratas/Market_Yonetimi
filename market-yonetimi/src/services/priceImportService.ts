import type { Product } from '../types';
import { round2 } from '../utils/money';
import { foldText, normalizeBarcode } from '../utils/text';
import { inferBrandFromName, type ImportedPriceRow } from './priceListText';
import { productService } from './productService';

export type PriceImportMatchType = 'barcode' | 'name' | null;

/**
 * Tedarikçi listesinde yalnızca alış fiyatı geldiğinde satış fiyatının
 * nasıl hesaplanacağını belirler:
 * - 'keep_margin': ürünün eski kâr oranını korur (yoksa marginPercent uygular)
 * - 'fixed_margin': tümünde sabit % kâr marjı (marginPercent) uygular
 * - 'keep_sale': mevcut satış fiyatına dokunmaz
 */
export type SalePriceMarginMode = 'keep_margin' | 'fixed_margin' | 'keep_sale';

export interface PriceImportMarginOptions {
  mode: SalePriceMarginMode;
  /** Sabit marj (%) veya eski marjı olmayan ürünler için yedek marj. */
  marginPercent: number;
  /** Satış fiyatını 0,50 TL katına yukarı yuvarla (market etiketi dostu). */
  roundToHalfLira?: boolean;
}

export const DEFAULT_MARGIN_OPTIONS: PriceImportMarginOptions = {
  mode: 'keep_margin',
  marginPercent: 25,
  roundToHalfLira: true,
};

export interface PriceImportPreviewEntry {
  row: ImportedPriceRow;
  product: Product | null;
  matchType: PriceImportMatchType;
  oldPurchasePrice?: number;
  oldSalePrice?: number;
  newPurchasePrice?: number;
  newSalePrice?: number;
  /** Satış fiyatı otomatik kâr marjıyla hesaplandıysa true. */
  autoCalculatedSale?: boolean;
  /** Yeni alış fiyatı satış fiyatından yüksekse true (zarar uyarısı). */
  isLossRisk?: boolean;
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

function applyPriceRounding(value: number, roundToHalfLira?: boolean): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (roundToHalfLira) {
    return round2(Math.ceil(value * 2) / 2);
  }
  return round2(value);
}

function computeSaleFromPurchase(
  newPurchase: number,
  oldPurchase: number | undefined,
  oldSale: number | undefined,
  options: PriceImportMarginOptions,
): { salePrice: number; autoCalculated: boolean } {
  const safeMargin = Math.max(0, Number.isFinite(options.marginPercent) ? options.marginPercent : 0);

  if (options.mode === 'keep_sale' && oldSale !== undefined && oldSale > 0) {
    return { salePrice: round2(oldSale), autoCalculated: false };
  }

  if (
    options.mode === 'keep_margin' &&
    oldPurchase !== undefined &&
    oldPurchase > 0 &&
    oldSale !== undefined &&
    oldSale > 0
  ) {
    const ratio = oldSale / oldPurchase;
    return {
      salePrice: applyPriceRounding(newPurchase * ratio, options.roundToHalfLira),
      autoCalculated: true,
    };
  }

  if (options.mode === 'fixed_margin' || options.mode === 'keep_margin') {
    const raw = newPurchase * (1 + safeMargin / 100);
    return {
      salePrice: applyPriceRounding(raw, options.roundToHalfLira),
      autoCalculated: true,
    };
  }

  return { salePrice: round2(newPurchase), autoCalculated: false };
}

function matchProduct(
  row: ImportedPriceRow,
  products: Product[],
): { product: Product | null; matchType: PriceImportMatchType; skipReason?: string } {
  const foldedName = foldText(row.name);
  if (row.barcode) {
    const targetBc = normalizeBarcode(row.barcode);
    const sameBarcode = products.filter((p) => normalizeBarcode(p.barcode) === targetBc);
    if (sameBarcode.length === 1) {
      return { product: sameBarcode[0], matchType: 'barcode' };
    }
    if (sameBarcode.length > 1) {
      // Aynı barkodu paylaşan çeşitler (ör. LEAF / Kalın Kangal) varsa ada göre eşle.
      const exactName = foldedName
        ? sameBarcode.find((p) => foldText(p.name) === foldedName)
        : undefined;
      return { product: exactName ?? sameBarcode[0], matchType: 'barcode' };
    }
  }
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
  marginOptions: PriceImportMarginOptions = DEFAULT_MARGIN_OPTIONS,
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
      let newSalePrice = row.salePrice;
      let autoCalculatedSale = false;
      if (newSalePrice === undefined && row.purchasePrice !== undefined && row.purchasePrice > 0) {
        const computed = computeSaleFromPurchase(
          row.purchasePrice,
          undefined,
          undefined,
          marginOptions,
        );
        newSalePrice = computed.salePrice;
        autoCalculatedSale = computed.autoCalculated;
      }
      const isLossRisk =
        row.purchasePrice !== undefined &&
        newSalePrice !== undefined &&
        round2(row.purchasePrice) > round2(newSalePrice);

      return {
        row,
        product: null,
        matchType,
        newPurchasePrice: row.purchasePrice,
        newSalePrice,
        autoCalculatedSale,
        isLossRisk,
        willChange: false,
        skipReason: hasPrice ? skipReason : 'Fiyat bulunamadı.',
      };
    }

    const current = currentPrices(product);
    const newPurchasePrice = row.purchasePrice ?? current.purchasePrice;
    let newSalePrice = row.salePrice ?? current.salePrice;
    let autoCalculatedSale = false;

    if (
      row.salePrice === undefined &&
      row.purchasePrice !== undefined &&
      round2(row.purchasePrice) !== round2(current.purchasePrice) &&
      marginOptions.mode !== 'keep_sale'
    ) {
      const computed = computeSaleFromPurchase(
        newPurchasePrice,
        current.purchasePrice,
        current.salePrice,
        marginOptions,
      );
      newSalePrice = computed.salePrice;
      autoCalculatedSale = computed.autoCalculated;
    }

    const willChange =
      round2(newPurchasePrice) !== round2(current.purchasePrice) ||
      round2(newSalePrice) !== round2(current.salePrice);
    const isLossRisk = round2(newPurchasePrice) > round2(newSalePrice);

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
      autoCalculatedSale,
      isLossRisk,
      willChange,
      skipReason: hasPrice ? undefined : 'Fiyat bulunamadı.',
    };
  });
}

function creatableRow(entry: PriceImportPreviewEntry): boolean {
  return (
    !entry.product &&
    entry.row.name.trim().length > 0 &&
    (entry.newSalePrice !== undefined ||
      entry.row.salePrice !== undefined ||
      entry.row.purchasePrice !== undefined)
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
      const salePrice = entry.newSalePrice ?? entry.row.salePrice ?? entry.row.purchasePrice ?? 0;
      const inferredBrand = entry.row.brand?.trim() || inferBrandFromName(entry.row.name);
      try {
        await productService.create({
          name: entry.row.name.trim(),
          barcode: entry.row.barcode,
          brand: inferredBrand,
          category: entry.row.category?.trim() ? entry.row.category.trim() : 'Diğer',
          unit: 'Adet',
          purchasePrice: entry.row.purchasePrice ?? salePrice,
          salePrice,
          stockQuantity: 0,
        });
        created += 1;
      } catch (err) {
        // Mükerrer barkod vb. tek satır hatası tüm toplu içe aktarmayı kesmesin.
        console.warn('Satır eklenemedi, atlanıyor:', entry.row.name, err);
      }
    }
    skipped -= created;
  }

  return { updated: updated.length, created, skipped: Math.max(0, skipped) };
}
