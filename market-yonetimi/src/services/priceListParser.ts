import { extractDocxPriceList } from './priceListDocx';
import {
  extractExcelWorkbook,
  isOleFile,
  isXlsxZip,
  type ExcelSheet,
} from './priceListExcel';
import { extractPdfTextLines } from './priceListPdf';
import {
  decodeTextBytes,
  parseTextPriceList,
  rowsFromLines,
  rowsFromTable,
  type ImportedPriceRow,
  type PriceListKind,
  type PriceListParseResult,
} from './priceListText';
import { foldText, normalizeBarcode } from '../utils/text';

export type { PriceListKind, PriceListParseResult } from './priceListText';
export type { ImportedPriceRow } from './priceListText';

function hasMagic(bytes: Uint8Array, magic: string): boolean {
  return magic.split('').every((ch, i) => bytes[i] === ch.charCodeAt(0));
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}

function dedupeKey(row: ImportedPriceRow): string {
  const barcode = normalizeBarcode(row.barcode);
  const foldedName = foldText(row.name);
  if (barcode && foldedName) return `bn:${barcode}|${foldedName}`;
  return barcode ? `b:${barcode}` : `n:${foldedName}`;
}

function sheetPriority(name: string): number {
  const key = foldText(name);
  if (key === 'bakkal') return 0;
  if (key.includes('bakkal') || key.includes('market') || key.includes('perakende')) return 1;
  if (key.includes('edt') || key.includes('toptan') || key.includes('horeca')) return 3;
  return 2;
}

/**
 * Excel sayfalarını okur: BAKKAL / perakende sayfası varsa önce o, sonra diğer
 * sayfalar; aynı ürün (barkod + ad) diğer sayfada tekrarlanıyorsa atlanır.
 * Aynı sayfada aynı barkodlu farklı ambalaj çeşitleri (ör. LEAF) korunur.
 */
function rowsFromExcelSheets(
  sheets: ExcelSheet[],
): { rows: ImportedPriceRow[]; skipped: number } {
  const ordered = [...sheets].sort((a, b) => sheetPriority(a.name) - sheetPriority(b.name));
  const seenExact = new Set<string>();
  const seenBarcodesPrevSheets = new Set<string>();
  const rows: ImportedPriceRow[] = [];
  let skipped = 0;
  for (const sheet of ordered) {
    const { rows: sheetRows, skipped: sheetSkipped } = rowsFromTable(sheet.grid, {
      deriveSaleWhenMissing: true,
      fillCategoryDown: true,
    });
    skipped += sheetSkipped;
    const thisSheetBarcodes = new Set<string>();
    for (const row of sheetRows) {
      const barcode = normalizeBarcode(row.barcode);
      const exactKey = dedupeKey(row);
      if (seenExact.has(exactKey) || (barcode && seenBarcodesPrevSheets.has(barcode))) {
        skipped += 1;
        continue;
      }
      seenExact.add(exactKey);
      if (barcode) thisSheetBarcodes.add(barcode);
      rows.push(row);
    }
    for (const bc of thisSheetBarcodes) seenBarcodesPrevSheets.add(bc);
  }
  return { rows, skipped };
}

/**
 * PDF/DOCX/Excel/CSV/TXT fiyat listesi baytlarını içe aktarma satırlarına
 * çevirir. Biçim önce dosya imzasından (magic), bulunamazsa uzantıdan
 * anlaşılır.
 */
export function parsePriceListFile(
  bytes: Uint8Array,
  fileName: string,
): PriceListParseResult {
  const warnings: string[] = [];
  const ext = extensionOf(fileName);

  if (hasMagic(bytes, '%PDF-') || ext === 'pdf') {
    const lines = extractPdfTextLines(bytes);
    const { rows, skipped } = rowsFromLines(lines);
    if (rows.length === 0) {
      warnings.push(
        'PDF metni okunamadı. Dosya taranmış (görüntü) bir PDF olabilir; metin içeren bir PDF ya da CSV deneyin.',
      );
    }
    return { kind: 'pdf', rows, skippedLines: skipped, warnings };
  }

  const isOle = isOleFile(bytes);
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const excelKind: PriceListKind | null =
    isOle || ext === 'xls'
      ? 'xls'
      : ext === 'xlsx' || (isZip && ext !== 'docx' && isXlsxZip(bytes))
        ? 'xlsx'
        : null;
  if (excelKind) {
    try {
      const workbook = extractExcelWorkbook(bytes);
      const { rows, skipped } = rowsFromExcelSheets(workbook.sheets);
      if (rows.length === 0) {
        warnings.push(
          'Excel içinde fiyat satırı bulunamadı. Ürün adı/barkodu ile alış ve satış fiyatı sütunlarının olduğu sayfayı kontrol edin.',
        );
      }
      return { kind: excelKind, rows, skippedLines: skipped, warnings };
    } catch (error) {
      warnings.push(
        error instanceof Error
          ? error.message
          : 'Excel dosyası okunamadı (bozuk veya desteklenmeyen dosya).',
      );
      return { kind: excelKind, rows: [], skippedLines: 0, warnings };
    }
  }

  if ((bytes[0] === 0x50 && bytes[1] === 0x4b) || ext === 'docx') {
    const { tables, lines } = extractDocxPriceList(bytes);
    let rows: PriceListParseResult['rows'] = [];
    let skipped = 0;
    if (tables.length > 0) {
      const fromTable = rowsFromTable(tables);
      rows = fromTable.rows;
      skipped = fromTable.skipped;
    }
    if (rows.length === 0) {
      const fromLines = rowsFromLines(lines);
      rows = fromLines.rows;
      skipped += fromLines.skipped;
    }
    if (rows.length === 0) {
      warnings.push('DOCX içinde fiyat satırı bulunamadı.');
    }
    return { kind: 'docx', rows, skippedLines: skipped, warnings };
  }

  const text = decodeTextBytes(bytes);
  const { rows, skipped } = parseTextPriceList(text);
  if (rows.length === 0) {
    warnings.push(
      'Dosyada fiyat satırı bulunamadı. Beklenen biçim: ürün adı/barkod ve alış/satış fiyatı sütunları.',
    );
  }
  return {
    kind: ext === 'txt' ? 'txt' : 'csv',
    rows,
    skippedLines: skipped,
    warnings,
  };
}
