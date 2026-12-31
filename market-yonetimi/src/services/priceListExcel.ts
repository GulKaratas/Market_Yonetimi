import { unzipSync } from 'fflate';
import { decodeCp1254Bytes } from './priceListText';

/**
 * Excel (.xlsx / .xls) fiyat listelerinden sayfa tablolarını çıkarır.
 *
 * .xlsx, ZIP içindeki XML’dir (xl/workbook.xml + worksheets/*.xml +
 * sharedStrings.xml) — `fflate` ile açılır, Hermes’te DOM olmadan
 * düzenli ifadeyle ayrıştırılır (DOCX ayrıştırıcısıyla aynı yaklaşım).
 *
 * .xls (BIFF8), OLE bileşik belgesidir; FAT/MiniFAT dizinleriyle
 * Workbook akışı bulunup BOUNDSHEET/SST ve hücre kayıtları
 * (LABELSST, LABEL, NUMBER, RK/MULRK, FORMULA/STRING) okunur.
 *
 * Hücreler metne çevrilir; sayısal ayrıştırma priceListText içindedir.
 * Birleşik hücre aralıklarındaki değer sol üst hücreden doldurulur.
 */

export interface ExcelSheet {
  name: string;
  grid: string[][];
}

export interface ExcelWorkbook {
  sheets: ExcelSheet[];
}

const OLE_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREE_SECTOR = 0xffffffff;

export function isOleFile(bytes: Uint8Array): boolean {
  return OLE_MAGIC.every((b, i) => bytes[i] === b);
}

function decodeXmlBytes(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return decodeCp1254Bytes(bytes);
  }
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

function attr(tag: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag);
  return match ? decodeEntities(match[1] ?? match[2] ?? '') : '';
}

/** XML (<t> veya <x:t>…) içindeki metin düğümlerini birleştirir. */
function xmlText(fragment: string): string {
  let text = '';
  for (const match of fragment.matchAll(/<(?:[a-zA-Z0-9_]+:)?t\b[^>]*>([^<]*)<\/(?:[a-zA-Z0-9_]+:)?t>/g)) {
    text += match[1];
  }
  return decodeEntities(text).replace(/\s+/g, ' ').trim();
}

/** "B6" hücre başvurusunu sütun dizinine (0 tabanlı) çevirir. */
function colIndexFromRef(ref: string): number {
  let col = 0;
  for (const ch of ref) {
    if (ch < 'A' || ch > 'Z') break;
    col = col * 26 + (ch.charCodeAt(0) - 64);
  }
  return col - 1;
}

function numberToCellString(raw: string): string {
  const trimmed = raw.trim();
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return trimmed;
  if (Number.isInteger(value) && Math.abs(value) < 1e15) return String(value);
  // Excel XML'deki ham ondalık sayılar (ör. 40.804 -> 40.8, 159.07499999999999 -> 159.08)
  // 3 basamaklı olduğu için Türkçe binlik ayırıcı sanılmasın diye 2 haneye yuvarla.
  const adjusted = value + Math.sign(value) * Math.abs(value) * 1e-12;
  return String(Math.round(adjusted * 100) / 100);
}

type SparseGrid = Map<number, Map<number, string>>;

function sparseToGrid(cells: SparseGrid): string[][] {
  let maxRow = -1;
  let maxCol = -1;
  for (const [row, cols] of cells) {
    if (row > maxRow) maxRow = row;
    for (const col of cols.keys()) {
      if (col > maxCol) maxCol = col;
    }
  }
  if (maxRow < 0 || maxCol < 0) return [];
  const grid: string[][] = [];
  for (let r = 0; r <= maxRow; r += 1) {
    const rowCells = cells.get(r);
    const row: string[] = [];
    for (let c = 0; c <= maxCol; c += 1) {
      row.push(rowCells?.get(c) ?? '');
    }
    grid.push(row);
  }
  return grid;
}

function setCell(cells: SparseGrid, row: number, col: number, value: string): void {
  let rowCells = cells.get(row);
  if (!rowCells) {
    rowCells = new Map();
    cells.set(row, rowCells);
  }
  rowCells.set(col, value);
}

/* ------------------------------------------------------------------ */
/* .xlsx (ZIP/XML)                                                     */
/* ------------------------------------------------------------------ */

/** ZIP baytları .xlsx mi? (xl/workbook.xml girdisi var mı) */
export function isXlsxZip(bytes: Uint8Array): boolean {
  try {
    const files = unzipSync(bytes);
    return Boolean(files['xl/workbook.xml']);
  } catch {
    return false;
  }
}

function parseSharedStrings(files: Record<string, Uint8Array>): string[] {
  const bytes = files['xl/sharedStrings.xml'];
  if (!bytes) return [];
  const xml = decodeXmlBytes(bytes);
  const strings: string[] = [];
  for (const match of xml.matchAll(/<(?:[a-zA-Z0-9_]+:)?si\b[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?si>/g)) {
    strings.push(xmlText(match[1]));
  }
  return strings;
}

interface SheetRef {
  name: string;
  path: string;
}

function resolveSheetRefs(files: Record<string, Uint8Array>): SheetRef[] {
  const workbookBytes = files['xl/workbook.xml'];
  const refs: SheetRef[] = [];
  if (workbookBytes) {
    const rels = new Map<string, string>();
    const relsBytes = files['xl/_rels/workbook.xml.rels'];
    if (relsBytes) {
      const relsXml = decodeXmlBytes(relsBytes);
      for (const match of relsXml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
        const id = attr(match[1], 'Id');
        const target = attr(match[1], 'Target');
        if (id && target) rels.set(id, target);
      }
    }
    const workbookXml = decodeXmlBytes(workbookBytes);
    for (const match of workbookXml.matchAll(/<(?:[a-zA-Z0-9_]+:)?sheet\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:[a-zA-Z0-9_]+:)?sheet>)/g)) {
      const rid = attr(match[1], 'r:id') || attr(match[1], 'id');
      const target = rels.get(rid) ?? '';
      if (!target) continue;
      let path = target.replace(/^\/+/, '').replace(/^(\.\.\/)+/, '');
      if (!path.startsWith('xl/')) path = `xl/${path}`;
      if (files[path]) {
        refs.push({ name: attr(match[1], 'name') || path, path });
      }
    }
  }
  if (refs.length === 0) {
    const paths = Object.keys(files)
      .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name))
      .sort();
    paths.forEach((path, index) => {
      refs.push({ name: `Sayfa${index + 1}`, path });
    });
  }
  return refs;
}

function parseWorksheetXml(xml: string, sharedStrings: string[]): string[][] {
  const cells: SparseGrid = new Map();
  const cellPattern =
    /<(?:[a-zA-Z0-9_]+:)?c\b([^>]*)\/>|<(?:[a-zA-Z0-9_]+:)?c\b([^>]*)>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?c>/g;

  for (const rowMatch of xml.matchAll(
    /<(?:[a-zA-Z0-9_]+:)?row\b([^>]*)>([\s\S]*?)<\/(?:[a-zA-Z0-9_]+:)?row>/g,
  )) {
    const rowAttr = Number(attr(rowMatch[1], 'r'));
    let fallbackRow = cells.size;
    let nextCol = 0;
    for (const cellMatch of rowMatch[2].matchAll(cellPattern)) {
      const attrs = cellMatch[1] ?? cellMatch[2] ?? '';
      const inner = cellMatch[3] ?? '';
      const ref = attr(attrs, 'r');
      const col = ref ? colIndexFromRef(ref) : nextCol;
      nextCol = col + 1;
      const refRow = ref ? Number(/\d+$/.exec(ref)?.[0] ?? '') : NaN;
      const row =
        Number.isFinite(rowAttr) && rowAttr > 0
          ? rowAttr - 1
          : Number.isFinite(refRow) && refRow > 0
            ? refRow - 1
            : fallbackRow;
      fallbackRow = row + 1;

      const type = attr(attrs, 't');
      const valueMatch = /<(?:[a-zA-Z0-9_]+:)?v\b[^>]*>([^<]*)<\/(?:[a-zA-Z0-9_]+:)?v>/.exec(inner);
      const rawValue = valueMatch ? decodeEntities(valueMatch[1]).trim() : '';
      let text = '';
      if (type === 's') {
        const index = Number(rawValue);
        text = sharedStrings[Number.isFinite(index) ? index : -1] ?? '';
      } else if (type === 'inlineStr') {
        text = xmlText(inner);
      } else if (type === 'str' || type === 'e') {
        text = rawValue;
      } else if (rawValue !== '') {
        text = type === 'b' ? rawValue : numberToCellString(rawValue);
      }
      if (text !== '') setCell(cells, row, col, text);
    }
  }

  // Birleşik hücreler: sol üst hücrenin değeri aralığın tamamına yayılır.
  for (const mergeMatch of xml.matchAll(/<(?:[a-zA-Z0-9_]+:)?mergeCell\b[^>]*\bref="([^"]+)"/g)) {
    const bounds = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/.exec(mergeMatch[1].trim());
    if (!bounds) continue;
    const c1 = colIndexFromRef(bounds[1]);
    const r1 = Number(bounds[2]) - 1;
    const c2 = colIndexFromRef(bounds[3]);
    const r2 = Number(bounds[4]) - 1;
    const topLeft = cells.get(r1)?.get(c1) ?? '';
    if (!topLeft) continue;
    for (let r = r1; r <= r2; r += 1) {
      for (let c = c1; c <= c2; c += 1) {
        if (!(cells.get(r)?.has(c) ?? false)) setCell(cells, r, c, topLeft);
      }
    }
  }

  return sparseToGrid(cells);
}

function parseXlsxWorkbook(bytes: Uint8Array): ExcelWorkbook {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('Excel (.xlsx) dosyası okunamadı (bozuk veya desteklenmeyen arşiv).');
  }
  if (!files['xl/workbook.xml'] && !Object.keys(files).some((n) => n.includes('worksheets/'))) {
    throw new Error('Excel dosyası içinde çalışma sayfası bulunamadı.');
  }
  const sharedStrings = parseSharedStrings(files);
  const sheets: ExcelSheet[] = [];
  for (const ref of resolveSheetRefs(files)) {
    const sheetBytes = files[ref.path];
    if (!sheetBytes) continue;
    sheets.push({
      name: ref.name,
      grid: parseWorksheetXml(decodeXmlBytes(sheetBytes), sharedStrings),
    });
  }
  return { sheets };
}

/* ------------------------------------------------------------------ */
/* .xls (OLE + BIFF8)                                                  */
/* ------------------------------------------------------------------ */

function u16le(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8);
}

function u32le(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] ?? 0) |
    ((bytes[offset + 1] ?? 0) << 8) |
    ((bytes[offset + 2] ?? 0) << 16) |
    ((bytes[offset + 3] ?? 0) << 24)
  ) >>> 0;
}

function decodeUtf16Le(bytes: Uint8Array, start: number, byteLength: number): string {
  let text = '';
  const end = Math.min(start + byteLength, bytes.length);
  for (let i = start; i + 1 < end; i += 2) {
    text += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
  }
  return text;
}

interface OleEntry {
  name: string;
  type: number;
  startSector: number;
  size: number;
}

function readOleStream(bytes: Uint8Array, entryName: string): Uint8Array {
  const sectorSize = 1 << u16le(bytes, 30);
  const miniSectorSize = 1 << u16le(bytes, 32);
  const miniCutoff = u32le(bytes, 56);
  const sectorOffset = (sector: number) => (sector + 1) * sectorSize;

  const readSector = (sector: number) =>
    bytes.subarray(sectorOffset(sector), sectorOffset(sector) + sectorSize);

  // FAT: başlıktaki DIFAT dizisi + zincirlenmiş ek DIFAT sektörleri.
  const fat: number[] = [];
  const difatSectors: number[] = [];
  for (let i = 0; i < 109; i += 1) {
    const sector = u32le(bytes, 76 + i * 4);
    if (sector !== FREE_SECTOR && sector !== ENDOFCHAIN) difatSectors.push(sector);
  }
  let difat = u32le(bytes, 68);
  const seenDifat = new Set<number>();
  while (difat !== ENDOFCHAIN && difat !== FREE_SECTOR && !seenDifat.has(difat)) {
    seenDifat.add(difat);
    const sectorBytes = readSector(difat);
    const entriesPerSector = sectorSize / 4 - 1;
    for (let i = 0; i < entriesPerSector; i += 1) {
      const s = u32le(sectorBytes, i * 4);
      if (s !== FREE_SECTOR && s !== ENDOFCHAIN) difatSectors.push(s);
    }
    difat = u32le(sectorBytes, sectorSize - 4);
  }
  for (const difatSector of difatSectors) {
    const sectorBytes = readSector(difatSector);
    for (let i = 0; i < sectorSize / 4; i += 1) fat.push(u32le(sectorBytes, i * 4));
  }

  const readChain = (start: number, size?: number): Uint8Array => {
    const parts: Uint8Array[] = [];
    let sector = start;
    const seen = new Set<number>();
    while (
      sector !== ENDOFCHAIN &&
      sector !== FREE_SECTOR &&
      sector < fat.length &&
      !seen.has(sector)
    ) {
      seen.add(sector);
      parts.push(readSector(sector));
      sector = fat[sector] ?? ENDOFCHAIN;
    }
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return size === undefined ? out : out.subarray(0, Math.min(size, total));
  };

  // Dizin girdileri (128 bayt).
  const directory = readChain(u32le(bytes, 48));
  const entries: OleEntry[] = [];
  for (let offset = 0; offset + 128 <= directory.length; offset += 128) {
    const nameLength = u16le(directory, offset + 64);
    const name =
      nameLength >= 2
        ? decodeUtf16Le(directory, offset, nameLength - 2)
        : '';
    entries.push({
      name,
      type: directory[offset + 66] ?? 0,
      startSector: u32le(directory, offset + 116),
      size: u32le(directory, offset + 120) + u32le(directory, offset + 124) * 4294967296,
    });
  }

  const root = entries.find((e) => e.type === 5);
  const miniFat: number[] = [];
  {
    const miniFatBytes = readChain(u32le(bytes, 60));
    for (let i = 0; i + 4 <= miniFatBytes.length; i += 4) {
      miniFat.push(u32le(miniFatBytes, i));
    }
  }
  const miniStream = root ? readChain(root.startSector, root.size) : new Uint8Array(0);
  const readMiniChain = (start: number, size: number): Uint8Array => {
    const parts: Uint8Array[] = [];
    let sector = start;
    const seen = new Set<number>();
    while (
      sector !== ENDOFCHAIN &&
      sector !== FREE_SECTOR &&
      !seen.has(sector)
    ) {
      seen.add(sector);
      const at = sector * miniSectorSize;
      parts.push(miniStream.subarray(at, at + miniSectorSize));
      sector = miniFat[sector] ?? ENDOFCHAIN;
    }
    const total = parts.reduce((sum, part) => sum + part.length, 0);
    const out = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      out.set(part, offset);
      offset += part.length;
    }
    return out.subarray(0, Math.min(size, total));
  };

  const entry = entries.find(
    (e) => e.type === 2 && e.name.toLowerCase() === entryName.toLowerCase(),
  );
  if (!entry) {
    throw new Error(`Excel (.xls) dosyası içinde "${entryName}" akışı bulunamadı.`);
  }
  if (entry.size < miniCutoff) return readMiniChain(entry.startSector, entry.size);
  return readChain(entry.startSector, entry.size);
}

/* BIFF8 kayıt tipleri */
const REC_EOF = 0x000a;
const REC_LABELSST = 0x00fd;
const REC_LABEL = 0x0204;
const REC_NUMBER = 0x0203;
const REC_RK = 0x027e;
const REC_MULRK = 0x00bd;
const REC_FORMULA = 0x0006;
const REC_STRING = 0x0207;
const REC_BOOLERR = 0x0205;
const REC_RSTRING = 0x00d6;
const REC_SST = 0x00fc;
const REC_CONTINUE = 0x003c;
const REC_BOUNDSHEET = 0x0085;

interface BiffRecord {
  id: number;
  data: Uint8Array;
  /**
   * SST devamında ipucu: önceki kayıt SST ise, bu CONTINUE’un ilk baytı
   * karakter bayrağı sayılır (yalnızca metin ortasında bölündüyse).
   */
}

function readBiffRecord(stream: Uint8Array, offset: number): (BiffRecord & { next: number }) | null {
  if (offset + 4 > stream.length) return null;
  const id = u16le(stream, offset);
  const length = u16le(stream, offset + 2);
  const data = stream.subarray(offset + 4, offset + 4 + length);
  return { id, data, next: offset + 4 + length };
}

/**
 * SST’yi (CONTINUE kayıtlarıyla) segment bilerek okur: metin karakterleri
 * bir CONTINUE sınırını aşarsa yeni segmentin ilk baytı bayrak baytıdır
 * ve kalan karakterlerin kodlamasını belirler.
 */
function parseSst(segments: Uint8Array[]): string[] {
  let seg = 0;
  let pos = 0;

  const byteAt = (): number => {
    while (seg < segments.length && pos >= segments[seg].length) {
      seg += 1;
      pos = 0;
    }
    return seg < segments.length ? (segments[seg][pos] ?? 0) : 0;
  };
  const readByte = (): number => {
    const value = byteAt();
    pos += 1;
    return value;
  };
  const readU16 = (): number => readByte() | (readByte() << 8);
  const readU32 = (): number =>
    ((readByte() | (readByte() << 8) | (readByte() << 16) | (readByte() << 24)) >>> 0);

  // Karakter dizisini okur; segment aşımında bayrak baytını atlar.
  const readChars = (count: number, unicode: boolean): string => {
    let text = '';
    let remaining = count;
    let isUnicode = unicode;
    while (remaining > 0) {
      const segment = segments[seg];
      if (!segment || pos >= segment.length) {
        seg += 1;
        if (seg >= segments.length) break;
        pos = 0;
        const flag = segments[seg][0] ?? 0;
        pos = 1;
        isUnicode = (flag & 1) !== 0;
        continue;
      }
      const available = segment.length - pos;
      const take = Math.min(remaining, isUnicode ? Math.floor(available / 2) : available);
      if (take <= 0) {
        // Tek baytlık artık (UTF-16 ortası) — bayrak baytı varsayımı.
        seg += 1;
        if (seg >= segments.length) break;
        pos = 1;
        const flag = segments[seg][0] ?? 0;
        isUnicode = (flag & 1) !== 0;
        continue;
      }
      if (isUnicode) {
        text += decodeUtf16Le(segment, pos, take * 2);
      } else {
        text += decodeCp1254Bytes(segment.subarray(pos, pos + take));
      }
      pos += take * (isUnicode ? 2 : 1);
      remaining -= take;
    }
    return text.replace(/\s+/g, ' ').trim();
  };

  readU32(); // toplam (kullanılmayan) metin sayısı
  const uniqueCount = readU32();
  const strings: string[] = [];
  for (let i = 0; i < uniqueCount; i += 1) {
    const length = readU16();
    const flags = readByte();
    const isUnicode = (flags & 1) !== 0;
    const hasRichRuns = (flags & 4) !== 0;
    const hasExtRst = (flags & 8) !== 0;
    const text = readChars(length, isUnicode);
    strings.push(text);
    if (hasRichRuns) {
      const runCount = readU16();
      for (let k = 0; k < runCount * 4; k += 1) readByte();
    }
    if (hasExtRst) {
      const extSize = readU32();
      for (let k = 0; k < extSize; k += 1) readByte();
    }
  }
  return strings;
}

function rkToNumber(raw: number): number {
  const multiplyBy100 = (raw & 1) !== 0;
  const isInteger = (raw & 2) !== 0;
  let value: number;
  if (isInteger) {
    value = raw >> 2;
  } else {
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    view.setUint32(4, (raw & 0xfffffffc) >>> 0, true);
    view.setUint32(0, 0, true);
    value = view.getFloat64(0, true);
  }
  return multiplyBy100 ? value / 100 : value;
}

function biffNumberToString(value: number): string {
  if (!Number.isFinite(value)) return '';
  return numberToCellString(String(value));
}

function parseBiffString(data: Uint8Array, offset: number): string {
  const length = u16le(data, offset);
  const flags = data[offset + 2] ?? 0;
  if ((flags & 1) !== 0) {
    return decodeUtf16Le(data, offset + 3, length * 2).replace(/\s+/g, ' ').trim();
  }
  return decodeCp1254Bytes(data.subarray(offset + 3, offset + 3 + length))
    .replace(/\s+/g, ' ')
    .trim();
}

function parseXlsWorkbook(bytes: Uint8Array): ExcelWorkbook {
  let stream: Uint8Array;
  try {
    try {
      stream = readOleStream(bytes, 'Workbook');
    } catch {
      stream = readOleStream(bytes, 'Book');
    }
  } catch {
    throw new Error('Excel (.xls) dosyası okunamadı (bozuk veya desteklenmeyen OLE/BIFF).');
  }

  interface BoundSheet {
    name: string;
    offset: number;
  }
  const boundSheets: BoundSheet[] = [];
  let sharedStrings: string[] = [];

  // Küresel bölüm: BOUNDSHEET ve SST (CONTINUE’larıyla).
  let offset = 0;
  let pendingSst: Uint8Array[] | null = null;
  const flushSst = () => {
    if (pendingSst && pendingSst.length > 0) {
      sharedStrings = parseSst(pendingSst);
      pendingSst = null;
    }
  };
  while (offset < stream.length) {
    const record = readBiffRecord(stream, offset);
    if (!record) break;
    offset = record.next;
    if (record.id === REC_BOUNDSHEET) {
      const sheetOffset = u32le(record.data, 0);
      const nameLength = record.data[4] ?? 0;
      const flags = record.data[5] ?? 0;
      const name =
        (flags & 1) !== 0
          ? decodeUtf16Le(record.data, 6, nameLength * 2)
          : decodeCp1254Bytes(record.data.subarray(6, 6 + nameLength));
      boundSheets.push({ name: name.trim() || `Sayfa${boundSheets.length + 1}`, offset: sheetOffset });
    } else if (record.id === REC_SST) {
      flushSst();
      pendingSst = [record.data];
    } else if (record.id === REC_CONTINUE && pendingSst) {
      pendingSst.push(record.data);
    } else if (record.id === REC_EOF) {
      break;
    }
  }
  flushSst();

  const sheets: ExcelSheet[] = boundSheets.map((sheet) => {
    const cells: SparseGrid = new Map();
    let pos = sheet.offset;
    while (pos < stream.length) {
      const record = readBiffRecord(stream, pos);
      if (!record) break;
      pos = record.next;
      const data = record.data;
      if (record.id === REC_EOF) break;
      switch (record.id) {
        case REC_LABELSST: {
          const row = u16le(data, 0);
          const col = u16le(data, 2);
          const index = u32le(data, 6);
          const text = sharedStrings[index] ?? '';
          if (text) setCell(cells, row, col, text);
          break;
        }
        case REC_LABEL:
        case REC_RSTRING: {
          const row = u16le(data, 0);
          const col = u16le(data, 2);
          const text = parseBiffString(data, 6);
          if (text) setCell(cells, row, col, text);
          break;
        }
        case REC_NUMBER: {
          const row = u16le(data, 0);
          const col = u16le(data, 2);
          const view = new DataView(data.buffer, data.byteOffset + 6, 8);
          const text = biffNumberToString(view.getFloat64(0, true));
          if (text) setCell(cells, row, col, text);
          break;
        }
        case REC_RK: {
          const row = u16le(data, 0);
          const col = u16le(data, 2);
          const text = biffNumberToString(rkToNumber(u32le(data, 6)));
          if (text) setCell(cells, row, col, text);
          break;
        }
        case REC_MULRK: {
          const row = u16le(data, 0);
          const firstCol = u16le(data, 2);
          const lastCol = u16le(data, data.length - 2);
          for (let col = firstCol; col <= lastCol; col += 1) {
            const at = 4 + (col - firstCol) * 6;
            if (at + 6 > data.length - 2) break;
            const text = biffNumberToString(rkToNumber(u32le(data, at + 2)));
            if (text) setCell(cells, row, col, text);
          }
          break;
        }
        case REC_BOOLERR: {
          const row = u16le(data, 0);
          const col = u16le(data, 2);
          const isError = (data[7] ?? 0) !== 0;
          if (!isError) {
            setCell(cells, row, col, (data[6] ?? 0) !== 0 ? 'TRUE' : 'FALSE');
          }
          break;
        }
        case REC_FORMULA: {
          const row = u16le(data, 0);
          const col = u16le(data, 2);
          const isStringResult = data[12] === 0xff && data[13] === 0xff;
          if (!isStringResult) {
            const view = new DataView(data.buffer, data.byteOffset + 6, 8);
            const text = biffNumberToString(view.getFloat64(0, true));
            if (text) setCell(cells, row, col, text);
          } else if ((data[6] ?? 0) === 0) {
            // Metin sonuçlu formül: STRING kaydı hemen ardından gelir.
            pos = readFormulaString(stream, pos, cells, row, col);
          }
          break;
        }
        default:
          break;
      }
    }
    return { name: sheet.name, grid: sparseToGrid(cells) };
  });

  return { sheets };
}

/** FORMULA’nın STRING sonucunu okur; bir sonraki kaydın başlangıcını döner. */
function readFormulaString(
  stream: Uint8Array,
  offset: number,
  cells: SparseGrid,
  row: number,
  col: number,
): number {
  const record = readBiffRecord(stream, offset);
  if (!record) return offset;
  if (record.id === REC_STRING) {
    const text = parseBiffString(record.data, 0);
    if (text) setCell(cells, row, col, text);
  }
  return record.next;
}

/** Excel baytlarını (.xlsx ZIP/XML ya da .xls OLE/BIFF) sayfalara böler. */
export function extractExcelWorkbook(bytes: Uint8Array): ExcelWorkbook {
  if (isOleFile(bytes)) return parseXlsWorkbook(bytes);
  return parseXlsxWorkbook(bytes);
}
