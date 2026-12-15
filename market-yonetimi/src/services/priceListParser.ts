import { extractDocxPriceList } from './priceListDocx';
import { extractPdfTextLines } from './priceListPdf';
import {
  decodeTextBytes,
  parseTextPriceList,
  rowsFromLines,
  rowsFromTable,
  type PriceListKind,
  type PriceListParseResult,
} from './priceListText';

export type { PriceListKind, PriceListParseResult } from './priceListText';
export type { ImportedPriceRow } from './priceListText';

function hasMagic(bytes: Uint8Array, magic: string): boolean {
  return magic.split('').every((ch, i) => bytes[i] === ch.charCodeAt(0));
}

function extensionOf(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
}

/**
 * PDF/DOCX/CSV/TXT fiyat listesi baytlarını içe aktarma satırlarına çevirir.
 * Biçim önce dosya imzasından (magic), bulunamazsa uzantıdan anlaşılır.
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
