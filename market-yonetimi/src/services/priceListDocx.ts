import { unzipSync } from 'fflate';
import { decodeCp1254Bytes } from './priceListText';

/**
 * DOCX (Word) dosyalarından tablo ve paragrafları çıkarır.
 * DOCX bir ZIP arşividir; tablolar word/document.xml içindedir.
 */

export interface DocxPriceList {
  tables: string[][];
  lines: string[];
}

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCharCode(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** Bir XML parçasındaki Word metin düğümlerini (<w:t>) birleştirir. */
function xmlText(fragment: string): string {
  let text = '';
  const tokenPattern = /<w:t[^>]*>([^<]*)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b[^>]*\/>/g;
  for (const match of fragment.matchAll(tokenPattern)) {
    if (match[1] !== undefined) text += match[1];
    else text += ' ';
  }
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

function allMatches(pattern: RegExp, text: string): string[] {
  return [...text.matchAll(pattern)].map((match) => match[0]);
}

export function extractDocxPriceList(bytes: Uint8Array): DocxPriceList {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('DOCX dosyası okunamadı (bozuk veya desteklenmeyen arşiv).');
  }
  const documentXmlBytes = files['word/document.xml'];
  if (!documentXmlBytes) {
    throw new Error('DOCX içinde word/document.xml bulunamadı.');
  }
  let xml: string;
  try {
    xml = new TextDecoder('utf-8', { fatal: true }).decode(documentXmlBytes);
  } catch {
    xml = decodeCp1254Bytes(documentXmlBytes);
  }

  const tables: string[][] = [];
  const tablePattern = /<w:tbl\b[\s\S]*?<\/w:tbl>/g;
  for (const tableXml of allMatches(tablePattern, xml)) {
    const rowPattern = /<w:tr\b[\s\S]*?<\/w:tr>/g;
    for (const rowXml of allMatches(rowPattern, tableXml)) {
      const cellPattern = /<w:tc\b[\s\S]*?<\/w:tc>/g;
      const cells = allMatches(cellPattern, rowXml).map(xmlText);
      if (cells.some((cell) => cell.length > 0)) tables.push(cells);
    }
  }

  const lines = allMatches(/<w:p\b[\s\S]*?<\/w:p>/g, xml)
    .map(xmlText)
    .filter(Boolean);

  return { tables, lines };
}
