import { round2, suggestedSalePrice } from '../utils/money';
import { foldText, normalizeBarcode } from '../utils/text';

/**
 * Fiyat listesi dosyalarından (CSV/TXT/PDF/DOCX/Excel) çıkarılan satırlar.
 * `barcode` yalnızca rakamlardan oluşur; eşleşme önce barkodla,
 * bulunamazsa ürün adıyla yapılır (bkz. priceImportService).
 */
export interface ImportedPriceRow {
  /** Kaynak dosyadaki satır numarası (1 tabanlı). */
  line: number;
  name: string;
  barcode: string;
  brand?: string;
  category?: string;
  purchasePrice?: number;
  salePrice?: number;
  raw: string;
}

export type PriceListKind = 'csv' | 'txt' | 'pdf' | 'docx' | 'xlsx' | 'xls';

export interface PriceListParseResult {
  kind: PriceListKind;
  rows: ImportedPriceRow[];
  skippedLines: number;
  warnings: string[];
}

const MAX_PRICE = 999_999_999;

/* ------------------------------------------------------------------ */
/* Metin kodlama: UTF-8 denenir, olmazsa Windows-1254 (Türkçe Excel)   */
/* ------------------------------------------------------------------ */

const CP1254_BY_BYTE: Record<number, string> = {
  0x8a: 'Š', 0x8c: 'Œ', 0x9a: 'š', 0x9c: 'œ', 0x9f: 'Ÿ',
  0xa0: ' ', 0xa1: '¡', 0xa2: '¢', 0xa3: '£', 0xa4: '¤', 0xa5: '¥',
  0xa6: '¦', 0xa7: '§', 0xa8: '¨', 0xa9: '©', 0xaa: 'ª', 0xab: '«',
  0xac: '¬', 0xad: '­', 0xae: '®', 0xaf: '¯', 0xb0: '°', 0xb1: '±',
  0xb2: '²', 0xb3: '³', 0xb4: '´', 0xb5: 'µ', 0xb6: '¶', 0xb7: '·',
  0xb8: '¸', 0xb9: '¹', 0xba: 'º', 0xbb: '»', 0xbc: '¼', 0xbd: '½',
  0xbe: '¾', 0xbf: '¿',
  0xd0: 'Ğ', 0xdd: 'İ', 0xde: 'Ş', 0xf0: 'ğ', 0xfd: 'ı', 0xfe: 'ş',
};

/** Baytları Windows-1254 varsayarak tek bayt/karakter eşlemesiyle çözer. */
export function decodeCp1254Bytes(bytes: ArrayLike<number>): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    out += CP1254_BY_BYTE[b] ?? String.fromCharCode(b);
  }
  return out;
}

/** CSV/TXT içeriğini çözer: BOM’lu/geçerli UTF-8, değilse Windows-1254. */
export function decodeTextBytes(bytes: Uint8Array): string {
  try {
    const hasBom =
      bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
    return new TextDecoder('utf-8', { fatal: true }).decode(
      hasBom ? bytes.subarray(3) : bytes,
    );
  } catch {
    return decodeCp1254Bytes(bytes);
  }
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64.replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/* ------------------------------------------------------------------ */
/* Fiyat ve barkod değerleri                                           */
/* ------------------------------------------------------------------ */

/**
 * Liste hücresindeki fiyatı sayıya çevirir.
 * "45,90", "45.90", "1.234,56" ve "1.234" (binlik) biçimlerini destekler.
 * Geçersizse veya 0 ise undefined döner.
 */
export function parsePriceValue(raw: string): number | undefined {
  const cleaned = raw
    .trim()
    .replace(/[₺]/g, '')
    .replace(/TL/gi, '')
    .replace(/[\s ]/g, '');
  if (!cleaned || !/^[\d.,]+$/.test(cleaned)) return undefined;

  let normalized = cleaned;
  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');
  if (hasDot && hasComma) {
    normalized =
      cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')
        ? cleaned.replace(/\./g, '').replace(',', '.')
        : cleaned.replace(/,/g, '');
  } else if (hasComma) {
    normalized = cleaned.replace(/,/g, '.');
  } else if (hasDot && /^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '');
  }
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0 || value > MAX_PRICE) return undefined;
  return round2(value);
}

export function isBarcodeLike(value: string): boolean {
  const digits = normalizeBarcode(value.trim());
  return /^\d+$/.test(digits) && digits.length >= 8 && digits.length <= 14;
}

function cleanBarcodeCell(value: string): string {
  const trimmed = value.trim();
  if (!/^[\d\s-]+$/.test(trimmed)) return '';
  const digits = normalizeBarcode(trimmed);
  return /^\d+$/.test(digits) && digits.length >= 5 ? digits : '';
}

/* ------------------------------------------------------------------ */
/* Sınırlayıcılı metin (CSV) ayrıştırma                                */
/* ------------------------------------------------------------------ */

const DELIMITERS = [';', '\t', ','] as const;

export function detectDelimiter(text: string): (typeof DELIMITERS)[number] {
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim().length > 0).slice(0, 5);
  let best: (typeof DELIMITERS)[number] = ';';
  let bestCount = -1;
  for (const delimiter of DELIMITERS) {
    const count = lines.reduce((sum, line) => sum + line.split(delimiter).length - 1, 0);
    if (count > bestCount) {
      best = delimiter;
      bestCount = count;
    }
  }
  return best;
}

/** Tırnak kaçışlı (“”””) CSV’yi satır/sütunlara böler. */
export function splitDelimitedText(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const pushCell = () => {
    row.push(cell);
    cell = '';
  };
  const pushRow = () => {
    pushCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      pushCell();
    } else if (ch === '\n') {
      pushRow();
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) pushRow();
  return rows;
}

/* ------------------------------------------------------------------ */
/* Tablo satırları (CSV/DOCX tablosu) -> içe aktarma satırları         */
/* ------------------------------------------------------------------ */

type TableField =
  | 'name'
  | 'barcode'
  | 'brand'
  | 'category'
  | 'purchasePrice'
  | 'salePrice';

/** Açık barkod başlığı mı? ("Ürün Barkodu", "Barkod No", "EAN"…) */
function isExplicitBarcodeHeader(cell: string): boolean {
  const key = foldText(cell).replace(/[^a-z0-9]/g, '');
  return (
    key.includes('barkod') ||
    key.includes('barcode') ||
    key === 'ean' ||
    key === 'gtin'
  );
}

function headerField(cell: string): TableField | null {
  const key = foldText(cell).replace(/[^a-z0-9]/g, '');
  if (!key) return null;
  if (isExplicitBarcodeHeader(cell)) return 'barcode';
  // KDV Oranı, kar, marj, gramaj, koli içi gibi sütunlar fiyat/ad sanılmamalı.
  if (
    key.includes('oran') ||
    key === 'kdv' ||
    key === 'kdvorani' ||
    key.includes('gramaj') ||
    key.includes('agirlik') ||
    key.includes('koli') ||
    key === 'birim' ||
    key === 'kar' ||
    key === 'kartl' ||
    key === 'marj'
  ) {
    return null;
  }
  // Satış önce: "KDV Dahil Satış Fiyatı" / "Azami Satış Fiyatı" alış sanılmamalı.
  if (key.includes('satis') || key.includes('perakende') && !key.includes('alis') || key.includes('azami')) {
    return 'salePrice';
  }
  if (key.includes('alis') || key.includes('maliyet') || key.includes('kdvdahil')) {
    return 'purchasePrice';
  }
  if (key.includes('kdvharic')) return 'purchasePrice';
  if (key.includes('fiyat')) return 'salePrice';
  if (key.includes('kategori')) return 'category';
  if (key.includes('marka') || key === 'brand' || key === 'uretici') return 'brand';
  // Düz "Kod" / "Ürün Kodu" zayıf bir barkod işaretidir; açık barkod sütunu
  // varsa rowsFromTable bunu eler (bkz. explicit barkod üstünlüğü).
  if (key.endsWith('kodu') || key === 'kod' || key === 'stokkodu') return 'barcode';
  if (
    key === 'urunadi' ||
    key === 'urunismi' ||
    key === 'productname' ||
    key === 'name' ||
    key === 'product' ||
    key === 'isim' ||
    key === 'aciklama' ||
    key === 'kalem' ||
    key.includes('malzeme') ||
    (key.includes('urun') && !key.includes('gram') && !key.includes('kod'))
  ) {
    return 'name';
  }
  return null;
}

interface TableRowsResult {
  rows: ImportedPriceRow[];
  skipped: number;
}

export interface RowsFromTableOptions {
  /**
   * Satış sütunu var ama hücre boş/`- TL` ise satış fiyatı alışın
   * %20 fazlası olarak türetilir (toptancı bültenleri / Excel).
   */
  deriveSaleWhenMissing?: boolean;
  /**
   * Kategori sütunundaki boş hücreler bir önceki dolu kategoriden
   * doldurulur (birleşik dikey kategori hücreleri).
   */
  fillCategoryDown?: boolean;
}

/** Çok satırlı başlıklı tablolarda başlık satırını bulur (ilk ~20 satır). */
function findHeaderRow(cleaned: string[][]): number {
  const limit = Math.min(cleaned.length, 20);
  let bestRow = -1;
  let bestScore = 0;
  for (let i = 0; i < limit; i += 1) {
    const row = cleaned[i];
    const fields = row.map(headerField);
    const distinctFields = new Set(fields.filter((f): f is TableField => Boolean(f)));
    // Birleşik başlık bandı (aynı metnin 10+ sütuna yayılması) tek sütun sayılır.
    const distinctTexts = new Set(
      row
        .map((c, idx) => (fields[idx] ? foldText(c) : ''))
        .filter(Boolean),
    );
    const hasName = distinctFields.has('name');
    const hasBarcode = distinctFields.has('barcode');
    const hasPrice = distinctFields.has('purchasePrice') || distinctFields.has('salePrice');
    if (distinctFields.size >= 2 && distinctTexts.size >= 2 && (hasName || hasBarcode)) {
      const score =
        distinctFields.size * 10 +
        (hasName ? 5 : 0) +
        (hasBarcode ? 4 : 0) +
        (hasPrice ? 4 : 0);
      if (score > bestScore) {
        bestScore = score;
        bestRow = i;
      }
    }
    if (
      bestRow < 0 &&
      distinctFields.size >= 1 &&
      i === 0 &&
      (fields[0] === 'salePrice' || fields[0] === 'purchasePrice')
    ) {
      bestRow = i;
    }
  }
  return bestRow;
}

function isSubHeaderRow(row: string[]): boolean {
  const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return true;
  // Veri satırında barkod veya pozitif fiyat varsa alt başlık değildir.
  const hasBarcode = nonEmpty.some(isBarcodeLike);
  if (hasBarcode) return false;
  return nonEmpty.some((cell) => {
    const key = foldText(cell).replace(/[^a-z0-9]/g, '');
    return (
      key.includes('kdv') ||
      key.includes('adet') ||
      key.includes('birim') ||
      key.includes('tl') ||
      key.includes('isk') ||
      key.includes('destek')
    );
  });
}

export function rowsFromTable(
  grid: string[][],
  options: RowsFromTableOptions = {},
): TableRowsResult {
  const cleaned = grid.map((row) => row.map((cell) => cell.trim()));
  const firstDataRow = cleaned.findIndex((row) => row.some((cell) => cell.length > 0));
  if (firstDataRow < 0) return { rows: [], skipped: 0 };

  // Başlık satırı: çok satırlı unvan/tarih başlıklarının altındaki satır
  // da olabilir; ilk 12 satırda tanınan başlığı ara.
  let columnFor: (TableField | null)[] | null = null;
  let dataStart = firstDataRow;
  const headerRowIndex = findHeaderRow(cleaned);
  if (headerRowIndex >= 0) {
    // Çok satırlı başlıkları (ör. "Perakendeci Net Alış Fiyatı" + altında
    // "KDV Dahil (Adet)") birleştir; alt satırda "KDV Dahil" varsa onu seç.
    let lastHeaderRow = headerRowIndex;
    while (
      lastHeaderRow + 1 < Math.min(cleaned.length, headerRowIndex + 4) &&
      isSubHeaderRow(cleaned[lastHeaderRow + 1])
    ) {
      lastHeaderRow += 1;
    }
    const maxCols = Math.max(
      ...cleaned.slice(headerRowIndex, lastHeaderRow + 1).map((r) => r.length),
      0,
    );
    const headerCells = Array.from({ length: maxCols }, (_, col) =>
      cleaned
        .slice(headerRowIndex, lastHeaderRow + 1)
        .map((r) => r[col] ?? '')
        .filter(Boolean)
        .join(' '),
    );
    const fields = headerCells.map(headerField);
    // Açık "Barkod" başlığı varsa düz "Kod" sütunu barkod sayılmaz
    // (SEHER GIDA’daki iç ürün kodu gibi).
    const explicitBarcodeIndex = headerCells.findIndex(isExplicitBarcodeHeader);
    const kdvDahilPurchaseIndex = headerCells.findIndex((cell) => {
      const k = foldText(cell).replace(/[^a-z0-9]/g, '');
      return k.includes('kdvdahil') && !k.includes('satis') && !k.includes('azami');
    });
    const used = new Set<TableField>();
    columnFor = fields.map((field, index) => {
      if (!field || used.has(field)) return null;
      if (
        field === 'barcode' &&
        explicitBarcodeIndex >= 0 &&
        index !== explicitBarcodeIndex
      ) {
        return null;
      }
      if (
        field === 'purchasePrice' &&
        kdvDahilPurchaseIndex >= 0 &&
        index !== kdvDahilPurchaseIndex
      ) {
        return null;
      }
      used.add(field);
      return field;
    });
    dataStart = lastHeaderRow + 1;
  }

  if (!columnFor) {
    columnFor = detectColumnsHeuristically(cleaned.slice(firstDataRow));
    dataStart = firstDataRow;
  }

  const indexOf = (field: TableField) => columnFor?.indexOf(field) ?? -1;
  const hasSaleColumn = indexOf('salePrice') >= 0;
  const rows: ImportedPriceRow[] = [];
  let skipped = 0;
  let lastCategory = '';

  for (let r = dataStart; r < cleaned.length; r += 1) {
    const cells = cleaned[r];
    if (!cells.some((cell) => cell.length > 0)) continue;
    const cellAt = (field: TableField) => {
      const index = indexOf(field);
      return index >= 0 ? (cells[index] ?? '') : '';
    };
    const barcode = cleanBarcodeCell(cellAt('barcode'));
    const name = cellAt('name').replace(/\s+/g, ' ').trim();
    const purchasePrice = parsePriceValue(cellAt('purchasePrice'));
    let salePrice = parsePriceValue(cellAt('salePrice'));

    const categoryCell = cellAt('category').replace(/\s+/g, ' ').trim();
    if (categoryCell) lastCategory = categoryCell;
    const category =
      categoryCell || (options.fillCategoryDown ? lastCategory : '');

    if ((!name && !barcode) || (purchasePrice === undefined && salePrice === undefined)) {
      skipped += 1;
      continue;
    }

    if (
      salePrice === undefined &&
      purchasePrice !== undefined &&
      hasSaleColumn &&
      options.deriveSaleWhenMissing
    ) {
      salePrice = suggestedSalePrice(purchasePrice);
    }

    rows.push({
      line: r + 1,
      name,
      barcode,
      brand: cellAt('brand').trim() || undefined,
      category: category || undefined,
      purchasePrice,
      salePrice,
      raw: cells.join(' | '),
    });
  }
  return { rows, skipped };
}

/** Başlık yoksa sütun türlerini değerlerden tahmin eder: barkod/fiyat/metin. */
function detectColumnsHeuristically(body: string[][]): (TableField | null)[] {
  const columnCount = Math.max(...body.map((row) => row.length), 0);
  const sample = body.slice(0, 50);
  const barcodeRatio: number[] = [];
  const priceRatio: number[] = [];
  const avgLength: number[] = [];

  for (let c = 0; c < columnCount; c += 1) {
    const values = sample
      .map((row) => (row[c] ?? '').trim())
      .filter((value) => value.length > 0);
    if (values.length === 0) {
      barcodeRatio.push(0); priceRatio.push(0); avgLength.push(0);
      continue;
    }
    barcodeRatio.push(values.filter(isBarcodeLike).length / values.length);
    priceRatio.push(values.filter((v) => parsePriceValue(v) !== undefined).length / values.length);
    avgLength.push(values.reduce((sum, v) => sum + v.length, 0) / values.length);
  }

  const columns: (TableField | null)[] = Array(columnCount).fill(null);
  let barcodeCol = -1;
  let barcodeBest = 0.45;
  for (let c = 0; c < columnCount; c += 1) {
    if (barcodeRatio[c] >= barcodeBest) { barcodeBest = barcodeRatio[c]; barcodeCol = c; }
  }
  if (barcodeCol >= 0) columns[barcodeCol] = 'barcode';

  const priceCols = Array.from({ length: columnCount }, (_, c) => c)
    .filter((c) => c !== barcodeCol && priceRatio[c] >= 0.45);
  if (priceCols.length >= 2) {
    columns[priceCols[0]] = 'purchasePrice';
    columns[priceCols[1]] = 'salePrice';
  } else if (priceCols.length === 1) {
    columns[priceCols[0]] = 'salePrice';
  }

  let nameCol = -1;
  let nameBest = -1;
  for (let c = 0; c < columnCount; c += 1) {
    if (columns[c] === null && avgLength[c] > nameBest) {
      nameBest = avgLength[c];
      nameCol = c;
    }
  }
  if (nameCol >= 0) columns[nameCol] = 'name';
  return columns;
}

/* ------------------------------------------------------------------ */
/* Serbest metin satırları (TXT/PDF): "Ürün adı  12,40  15,90"         */
/* ------------------------------------------------------------------ */

interface PriceMatch {
  start: number;
  end: number;
  text: string;
  value: number;
}

const PRICE_TOKEN = /\d[\d.\s]*,\d{1,2}|\d+\.\d{1,2}|\d{1,3}(?:\.\d{3})+|\d+/g;
const BARCODE_TOKEN = /\b\d{8,14}\b/;

/**
 * Satır sonundaki fiyatları bulur. Fiyat sonrası metin (birim/TL hariç)
 * harf içeriyorsa o sayı fiyat sayılmaz; böylece "Süt 1 L 24,75"
 * satırındaki "1" alış fiyatı sanılmaz.
 */
function trailingPrices(line: string): PriceMatch[] {
  const matches: PriceMatch[] = [];
  for (const match of line.matchAll(PRICE_TOKEN)) {
    const text = match[0];
    const value = parsePriceValue(text);
    if (value === undefined || match.index === undefined) continue;
    matches.push({ start: match.index, end: match.index + text.length, text, value });
  }
  const trailing: PriceMatch[] = [];
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const after = matches[i];
    const rest = line.slice(after.end);
    // Sonraki fiyatın başlangıcına kadar olan ara (ya da satırın sonu)
    // yalnızca ayırıcı ve kalan fiyatlardan oluşmalıdır.
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : line.length;
    const gap = line.slice(after.end, nextStart);
    const gapIsSeparatorOnly = /^[\s,;|\t/\-]*((TL|₺)\s*)?(\/\s*(kg|g|L|ml|adet))?\s*$/i.test(gap);
    const tailIsCleanEnd =
      i === matches.length - 1 &&
      /^[\s,;|\t/\-]*((TL|₺)\s*)?(\/\s*(kg|g|L|ml|adet))?\s*$/i.test(rest);
    if (i === matches.length - 1 ? tailIsCleanEnd : gapIsSeparatorOnly) {
      trailing.unshift(after);
    } else {
      break;
    }
  }
  return trailing;
}

function cleanRowName(raw: string): string {
  return raw
    .replace(/^\s*\d{1,4}[.)]\s+/, '')
    .replace(/[;|\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[\s,;|\-–—]+$/g, '')
    .trim();
}

export function rowsFromLines(lines: string[]): TableRowsResult {
  const rows: ImportedPriceRow[] = [];
  let skipped = 0;

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) return;

    const barcodeMatch = BARCODE_TOKEN.exec(line);
    const barcode = barcodeMatch ? barcodeMatch[0] : '';
    const withoutBarcode = barcodeMatch
      ? `${line.slice(0, barcodeMatch.index)} ${line.slice(barcodeMatch.index + barcodeMatch[0].length)}`
      : line;

    const prices = trailingPrices(withoutBarcode);
    if (prices.length === 0) {
      skipped += 1;
      return;
    }

    // Delimited satırlarda ("ad;barkod;fiyat") barkod zaten çıkarıldı.
    const name = cleanRowName(withoutBarcode.slice(0, prices[0].start));

    if (!name && !barcode) {
      skipped += 1;
      return;
    }

    const salePrice = prices[prices.length - 1].value;
    const purchasePrice = prices.length >= 2 ? prices[prices.length - 2].value : undefined;
    rows.push({
      line: index + 1,
      name,
      barcode,
      purchasePrice,
      salePrice,
      raw: line,
    });
  });

  return { rows, skipped };
}

/** CSV/TXT metnini tablo ya da serbest satırlar olarak çözer. */
export function parseTextPriceList(text: string): { rows: ImportedPriceRow[]; skipped: number } {
  const delimiter = detectDelimiter(text);
  const grid = splitDelimitedText(text, delimiter);
  const maxColumns = Math.max(0, ...grid.map((row) => row.length));
  if (maxColumns >= 2) {
    const fromTable = rowsFromTable(grid);
    if (fromTable.rows.length > 0) return fromTable;
  }
  return rowsFromLines(text.split(/\r\n|\r|\n/));
}
