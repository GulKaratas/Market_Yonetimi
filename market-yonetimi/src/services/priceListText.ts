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

const KNOWN_BRAND_PREFIXES: [string, string][] = [
  ['İÇİMİNO', 'İçimino'],
  ['ICIMINO', 'İçimino'],
  ['İÇİM', 'İçim'],
  ['ICIM', 'İçim'],
  ['ICE BREAK', 'Ice Break'],
  ['PRESIDENT', 'President'],
  ['ALPİMİLK', 'Alpimilk'],
  ['ALPIMILK', 'Alpimilk'],
  ['DOLCİA', 'Dolcia'],
  ['DOLCIA', 'Dolcia'],
  ['MASTERINI', 'Masterini'],
  ['MASTERİNİ', 'Masterini'],
  ['NAMET', 'Namet'],
  ['SOFRAM', 'Sofram'],
  ['SÜTAŞ', 'Sütaş'],
  ['SUTAS', 'Sütaş'],
  ['PINAR', 'Pınar'],
  ['ÜLKER', 'Ülker'],
  ['ULKER', 'Ülker'],
  ['TORKU', 'Torku'],
  ['YÖRSAN', 'Yörsan'],
  ['YORSAN', 'Yörsan'],
  ['MARET', 'Maret'],
  ['POLONEZ', 'Polonez'],
  ['DANONE', 'Danone'],
  ['ACTİVİA', 'Activia'],
  ['COCA COLA', 'Coca-Cola'],
  ['COCA-COLA', 'Coca-Cola'],
  ['PEPSİ', 'Pepsi'],
  ['FANTA', 'Fanta'],
  ['SPRİTE', 'Sprite'],
  ['ERİKLİ', 'Erikli'],
  ['NESTLE', 'Nestle'],
  ['ETİ', 'Eti'],
  ['SEK', 'Sek'],
  ['TAT', 'Tat'],
  ['HEINZ', 'Heinz'],
  ['CALVE', 'Calve'],
  ['BANVİT', 'Banvit'],
  ['ŞENPİLİÇ', 'Şenpiliç'],
  ['CP', 'CP'],
  ['EKER', 'Eker'],
  ['YAYLA', 'Yayla'],
  ['DOĞADAN', 'Doğadan'],
  ['ÇAYKUR', 'Çaykur'],
  ['LİPTON', 'Lipton'],
  ['DOST', 'Dost'],
  ['BİRŞAH', 'Birşah'],
  ['TARIM KREDİ', 'Tarım Kredi'],
];

/** Marka sütunu yoksa ürün adından markayı tahmin eder. */
export function inferBrandFromName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '';
  const folded = foldText(trimmed);
  for (const [prefix, label] of KNOWN_BRAND_PREFIXES) {
    const fPrefix = foldText(prefix);
    if (folded === fPrefix || folded.startsWith(`${fPrefix} `) || folded.startsWith(`${fPrefix}-`)) {
      return label;
    }
  }
  const first = trimmed.split(/\s+/)[0] ?? '';
  if (first.length < 2 || /^\d/.test(first)) return '';
  return first.charAt(0).toLocaleUpperCase('tr-TR') + first.slice(1).toLocaleLowerCase('tr-TR');
}

function isExcludedHeader(key: string): boolean {
  return (
    key.includes('oran') ||
    key === 'kdv' ||
    key === 'kdvorani' ||
    key.includes('gramaj') ||
    key.includes('agirlik') ||
    key.includes('koli') ||
    key === 'birim' ||
    key === 'kar' ||
    key === 'kartl' ||
    key.startsWith('kar') && key.length <= 5 ||
    key.includes('marj') ||
    key.includes('iskonto') ||
    key.includes('isk') ||
    key.includes('destek') ||
    key.includes('fark') ||
    key.includes('butce') ||
    key.includes('ciro') ||
    key.includes('siparis') ||
    key.includes('calismasart') ||
    key.includes('stok') ||
    key.includes('toplam')
  );
}

/**
 * Başlık hücresini (TableField, öncelik puanı) olarak puanlar.
 * Yüksek puanlı sütun her zaman düşük puanlıyı geçer:
 * ör. "KDV Dahil (Adet)" alış sütunu, "KDV Hariç"i geçer;
 * "Azami Satış Fiyatı", genel "Fiyat" sütununu geçer.
 */
function headerFieldScore(cell: string): { field: TableField; score: number } | null {
  const key = foldText(cell).replace(/[^a-z0-9]/g, '');
  if (!key) return null;
  if (isExplicitBarcodeHeader(cell)) return { field: 'barcode', score: 100 };
  if (isExcludedHeader(key)) return null;

  const isSatis =
    key.includes('satis') ||
    key.includes('azami') ||
    key.includes('tavsiye') ||
    key.includes('raf') ||
    (key.includes('perakende') && !key.includes('alis') && !key.includes('maliyet'));
  const isAlis =
    key.includes('alis') ||
    key.includes('maliyet') ||
    key.includes('toptan') ||
    key.includes('tedarik') ||
    key.includes('gelis');
  const isKdvDahil = key.includes('kdvdahil') || key.includes('dahil');
  const isKdvHaric = key.includes('kdvharic') || key.includes('haric');

  if (isSatis) {
    let score = 70;
    if (key.includes('azami') || key.includes('tavsiye')) score += 20;
    if (key.includes('satis')) score += 15;
    if (isKdvDahil) score += 10;
    if (isKdvHaric) score -= 15;
    return { field: 'salePrice', score };
  }
  if (isAlis || isKdvDahil || isKdvHaric) {
    let score = 50;
    if (isAlis) score += 15;
    if (key.includes('net')) score += 10;
    if (isKdvDahil) score += 30;
    if (isKdvHaric) score -= 20;
    if (key.includes('maliyet') && !isKdvDahil && !key.includes('alis')) score -= 10;
    return { field: 'purchasePrice', score };
  }
  if (key.includes('fiyat') || key.includes('tutar')) {
    return { field: 'salePrice', score: 25 };
  }
  if (key.includes('kategori') || key.includes('grup')) return { field: 'category', score: 60 };
  if (key.includes('marka') || key === 'brand' || key === 'uretici') return { field: 'brand', score: 60 };
  if (key.endsWith('kodu') || key === 'kod' || key === 'stokkodu') return { field: 'barcode', score: 20 };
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
    return { field: 'name', score: key.includes('urunadi') || key === 'name' ? 90 : 60 };
  }
  return null;
}

function headerField(cell: string): TableField | null {
  return headerFieldScore(cell)?.field ?? null;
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
    // Her alan türü (name, barcode, purchasePrice, salePrice, brand, category)
    // için en yüksek öncelikli sütunu seç (ilk gelen değil en doğru sütun kazanır).
    const bestIndexByField = new Map<TableField, { index: number; score: number }>();
    headerCells.forEach((cell, index) => {
      const scored = headerFieldScore(cell);
      if (!scored) return;
      const existing = bestIndexByField.get(scored.field);
      if (!existing || scored.score > existing.score) {
        bestIndexByField.set(scored.field, { index, score: scored.score });
      }
    });
    columnFor = Array<TableField | null>(maxCols).fill(null);
    for (const [field, winner] of bestIndexByField.entries()) {
      columnFor[winner.index] = field;
    }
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

    const rawBrand = cellAt('brand').trim();
    const brand = rawBrand || inferBrandFromName(name) || undefined;

    rows.push({
      line: r + 1,
      name,
      barcode,
      brand,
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

const PRICE_TOKEN = /\d{1,3}(?:\.\d{3})+,\d{1,2}|\d+,\d{1,2}|\d+\.\d{1,2}|\d{1,3}(?:\.\d{3})+|\d+/g;
const BARCODE_TOKEN = /\b\d{8,14}\b/;

/**
 * Satır sonundaki fiyatları bulur. Fiyat sonrası metin (birim/TL hariç)
 * harf içeriyorsa o sayı fiyat sayılmaz; ayrıca harfe bitişik sayılar
 * (ör. "500GRx18" içindeki "18") fiyat sayılmaz.
 */
function trailingPrices(line: string): PriceMatch[] {
  const matches: PriceMatch[] = [];
  for (const match of line.matchAll(PRICE_TOKEN)) {
    const text = match[0];
    if (match.index === undefined) continue;
    const prevChar = match.index > 0 ? line[match.index - 1] : '';
    if (prevChar && /[A-Za-zÇĞİÖŞÜçğıöşü×*]/.test(prevChar)) continue;
    const value = parsePriceValue(text);
    if (value === undefined) continue;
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
  // PDF satırları tab (\t) ile sütun ayrımı içeriyorsa önce tablo ayrıştırıcısını dene.
  if (lines.some((l) => l.includes('\t'))) {
    const grid = lines.map((l) => l.split('\t'));
    const maxCols = Math.max(0, ...grid.map((r) => r.length));
    if (maxCols >= 3) {
      const fromTable = rowsFromTable(grid, { fillCategoryDown: true });
      if (fromTable.rows.length > 0) return fromTable;
    }
  }

  const rows: ImportedPriceRow[] = [];
  let skipped = 0;

  lines.forEach((rawLine, index) => {
    const line = rawLine.replace(/\t+/g, ' ').trim();
    if (!line) return;

    // Satır sonundaki yüzde (ör. %20, 20%), negatif kâr (-14,25), #DIV/0! ve tek başına 0/-
    // tedarikçi bülteni ek sütunlarını temizle ki satış fiyatı sanılmasın.
    const cleanedLine = line
      .replace(/#DIV\/0!/gi, ' ')
      .replace(/(?:%\s*\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?%)/g, ' ')
      .replace(/(?:^|\s)-\s*\d+(?:[.,]\d+)?(?=\s|$)/g, ' ')
      .replace(/(?:^|\s)0(?:[.,]0+)?(?=\s|$)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const barcodeMatch = BARCODE_TOKEN.exec(cleanedLine);
    const barcode = barcodeMatch ? barcodeMatch[0] : '';
    const withoutBarcode = barcodeMatch
      ? `${cleanedLine.slice(0, barcodeMatch.index)} ${cleanedLine.slice(barcodeMatch.index + barcodeMatch[0].length)}`
      : cleanedLine;

    let prices = trailingPrices(withoutBarcode);
    if (prices.length === 0) {
      skipped += 1;
      return;
    }

    // Bülten PDF'lerinde satır sonunda KAR TL / MARJ (ör. 0,21) kalabilir:
    // son sayı < 1 (oran) ve öncesinde 2+ fiyat varsa sondaki oranı at.
    while (prices.length >= 3 && prices[prices.length - 1].value <= 1) {
      prices = prices.slice(0, -1);
    }
    // Son sayı ≈ (önceki - ondan önceki) ise bu "KAR TL" sütunudur; at.
    if (prices.length >= 3) {
      const pLast = prices[prices.length - 1].value;
      const pPrev = prices[prices.length - 2].value;
      const pPrev2 = prices[prices.length - 3].value;
      if (pPrev > pPrev2 && Math.abs(pPrev - pPrev2 - pLast) <= 0.15) {
        prices = prices.slice(0, -1);
      }
    }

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
      brand: inferBrandFromName(name) || undefined,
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
