import { inflateSync } from 'fflate';
import { decodeCp1254Bytes } from './priceListText';

/**
 * Metin içeren PDF’lerden içerik akışlarındaki (Tj/TJ) metinleri çıkarır.
 * Yalnızca FlateDecode sıkıştırması çözülür; taranmış (görüntü) PDF’ler
 * ve özel gömülü yazı tipi eşlemesi (ToUnicode) gerektiren PDF’ler
 * desteklenmez — bu durumda boş satır listesi döner.
 */

function bytesToLatin1(bytes: ArrayLike<number>, start = 0, end = bytes.length): string {
  let out = '';
  const CHUNK = 8192;
  for (let i = start; i < end; i += CHUNK) {
    const sliceEnd = Math.min(i + CHUNK, end);
    const codes: number[] = [];
    for (let j = i; j < sliceEnd; j += 1) codes.push(bytes[j]);
    out += String.fromCharCode(...codes);
  }
  return out;
}

/** PDF metin baytlarını çözer: UTF-16BE (FEFF) ya da Windows-1254. */
function decodePdfTextBytes(codes: number[]): string {
  if (codes.length >= 2 && codes[0] === 0xfe && codes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < codes.length; i += 2) {
      out += String.fromCharCode((codes[i] << 8) | codes[i + 1]);
    }
    return out;
  }
  return decodeCp1254Bytes(codes);
}

interface ContentStream {
  text: string;
}

/** PDF içindeki stream/endstream bloklarını bulup metin akışlarını döndürür. */
function contentStreams(bytes: Uint8Array): ContentStream[] {
  const whole = bytesToLatin1(bytes);
  const streams: ContentStream[] = [];
  let searchFrom = 0;

  while (searchFrom < whole.length) {
    const keywordIndex = whole.indexOf('stream', searchFrom);
    if (keywordIndex < 0) break;
    // "endstream" içindeki "stream" parçasını atla.
    if (whole.slice(Math.max(0, keywordIndex - 3), keywordIndex) === 'end') {
      searchFrom = keywordIndex + 6;
      continue;
    }
    let dataStart = keywordIndex + 6;
    if (whole[dataStart] === '\r') dataStart += 1;
    if (whole[dataStart] === '\n') dataStart += 1;
    const endIndex = whole.indexOf('endstream', dataStart);
    if (endIndex < 0) break;

    let dataEnd = endIndex;
    while (dataEnd > dataStart && (bytes[dataEnd - 1] === 10 || bytes[dataEnd - 1] === 13)) {
      dataEnd -= 1;
    }

    // Sözlük bölgesi: bir önceki stream/endstream sonrasından başlar;
    // böylece yanlışlıkla önceki nesnenin FlateDecode bilgisi alınmaz.
    const dictStart = Math.max(searchFrom, keywordIndex - 2048);
    const dict = whole.slice(dictStart, keywordIndex);
    let data = bytes.subarray(dataStart, dataEnd);
    if (dict.includes('FlateDecode')) {
      try {
        data = inflateSync(data);
      } catch {
        searchFrom = endIndex + 9;
        continue;
      }
    }
    const text = bytesToLatin1(data);
    if (/\b(Tj|TJ|'|")/.test(text)) streams.push({ text });
    searchFrom = endIndex + 9;
  }
  return streams;
}

type Operand =
  | { type: 'text'; value: string }
  | { type: 'number'; value: number }
  | { type: 'other' };

function parseLiteralString(content: string, start: number): { text: string; next: number } {
  const codes: number[] = [];
  let depth = 1;
  let i = start + 1;
  while (i < content.length && depth > 0) {
    const ch = content[i];
    if (ch === '\\') {
      const nextCh = content[i + 1];
      if (nextCh === undefined) break;
      if (nextCh >= '0' && nextCh <= '7') {
        let octal = nextCh;
        let j = i + 2;
        while (j < content.length && octal.length < 3 && content[j] >= '0' && content[j] <= '7') {
          octal += content[j];
          j += 1;
        }
        codes.push(parseInt(octal, 8) & 0xff);
        i = j;
        continue;
      }
      const escapes: Record<string, number> = {
        n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92,
      };
      codes.push(escapes[nextCh] ?? nextCh.charCodeAt(0));
      i += 2;
      continue;
    }
    if (ch === '(') depth += 1;
    if (ch === ')') {
      depth -= 1;
      if (depth === 0) {
        i += 1;
        break;
      }
    }
    codes.push(ch.charCodeAt(0) & 0xff);
    i += 1;
  }
  return { text: decodePdfTextBytes(codes), next: i };
}

function parseHexString(content: string, start: number): { text: string; next: number } {
  const close = content.indexOf('>', start);
  const end = close < 0 ? content.length : close;
  const hex = content.slice(start + 1, end).replace(/\s/g, '');
  const codes: number[] = [];
  for (let i = 0; i + 1 < hex.length; i += 2) {
    codes.push(parseInt(hex.slice(i, i + 2), 16) || 0);
  }
  if (hex.length % 2 === 1) codes.push((parseInt(hex.slice(-1), 16) || 0) << 4);
  return { text: decodePdfTextBytes(codes), next: close < 0 ? end : close + 1 };
}

/**
 * TJ dizisini çözer: metin parçalarını birleştirir; geniş harf aralığı
 * (büyük negatif sayı) kelime boşluğu sayılır.
 */
function parseTextArray(content: string, start: number): { text: string; next: number } {
  let text = '';
  let i = start + 1;
  while (i < content.length && content[i] !== ']') {
    const ch = content[i];
    if (ch === '(') {
      const parsed = parseLiteralString(content, i);
      text += parsed.text;
      i = parsed.next;
    } else if (ch === '<' && content[i + 1] !== '<') {
      const parsed = parseHexString(content, i);
      text += parsed.text;
      i = parsed.next;
    } else if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const match = /^-?\d+(?:\.\d+)?/.exec(content.slice(i));
      if (match) {
        if (Number(match[0]) < -200) text += ' ';
        i += match[0].length;
      } else {
        i += 1;
      }
    } else {
      i += 1;
    }
  }
  return { text, next: i + 1 };
}

const NUMBER_TOKEN = /^[+-]?(?:\d+\.?\d*|\.\d+)/;
const OPERATOR_TOKEN = /^[A-Za-z'"*]+/;

/** Bir içerik akışındaki metni satırlara böler (Td, Tm, T* veya ' ile). */
function streamTextLines(content: string): string[] {
  const lines: string[] = [];
  let current = '';
  let operands: Operand[] = [];
  // Son metin konumunun yaklaşık (x, y) değeri; aynı satırdaki hücreleri
  // ayırmak, yeni satırdakileri bölmek için kullanılır.
  let posX = 0;
  let posY: number | null = null;

  const newline = () => {
    if (current.trim().length > 0) lines.push(current);
    current = '';
  };
  const appendText = (value: string) => {
    current += value;
  };
  const lastText = (): string => {
    for (let i = operands.length - 1; i >= 0; i -= 1) {
      if (operands[i].type === 'text') return (operands[i] as { value: string }).value;
    }
    return '';
  };
  const lastNumbers = (): number[] =>
    operands
      .filter((op): op is { type: 'number'; value: number } => op.type === 'number')
      .map((op) => op.value);

  let i = 0;
  while (i < content.length) {
    const ch = content[i];
    if (ch === '(') {
      const parsed = parseLiteralString(content, i);
      operands.push({ type: 'text', value: parsed.text });
      i = parsed.next;
    } else if (ch === '<' && content[i + 1] !== '<') {
      const parsed = parseHexString(content, i);
      operands.push({ type: 'text', value: parsed.text });
      i = parsed.next;
    } else if (ch === '[') {
      const parsed = parseTextArray(content, i);
      operands.push({ type: 'text', value: parsed.text });
      i = parsed.next;
    } else if (ch === '%' ) {
      const commentEnd = content.indexOf('\n', i);
      i = commentEnd < 0 ? content.length : commentEnd;
    } else if (ch === "'" || ch === '"') {
      newline();
      appendText(lastText());
      operands = [];
      i += 1;
    } else if ((ch >= '0' && ch <= '9') || ch === '-' || ch === '+' || ch === '.') {
      const match = NUMBER_TOKEN.exec(content.slice(i));
      if (match) {
        operands.push({ type: 'number', value: Number(match[0]) });
        i += match[0].length;
      } else {
        i += 1;
      }
    } else if (ch === '/') {
      const nameMatch = /^\S+/.exec(content.slice(i));
      operands.push({ type: 'other' });
      i += nameMatch ? nameMatch[0].length : 1;
    } else if (/[A-Za-z*]/.test(ch)) {
      const match = OPERATOR_TOKEN.exec(content.slice(i));
      const operator = match ? match[0] : ch;
      i += operator.length;
      if (operator === 'Tj' || operator === 'TJ') {
        appendText(lastText());
      } else if (operator === 'T*') {
        newline();
      } else if (operator === 'Td' || operator === 'TD') {
        const [tx = 0, ty = 0] = lastNumbers().slice(-2);
        if (Math.abs(ty) > 1.5) {
          newline();
          posX = tx;
          posY = (posY ?? 0) + ty;
        } else {
          if (tx > 25 && current.length > 0 && !current.endsWith('\t')) {
            current += '\t';
          } else if (tx > 0 && current.length > 0 && !current.endsWith(' ') && !current.endsWith('\t')) {
            current += ' ';
          }
          posX += tx;
        }
      } else if (operator === 'Tm') {
        const parts = lastNumbers().slice(-6);
        if (parts.length >= 6 && current.trim().length > 0) {
          const [e, f] = [parts[4], parts[5]];
          if (posY !== null && Math.abs(f - posY) > 1.5) {
            newline();
          } else if (e > posX + 25 && !current.endsWith('\t')) {
            current += '\t';
          } else if (e > posX + 2 && !current.endsWith(' ') && !current.endsWith('\t')) {
            current += ' ';
          }
          posX = e;
          posY = f;
        }
      }
      operands = [];
    } else {
      i += 1;
    }
  }
  if (current.trim().length > 0) lines.push(current);
  return lines;
}

/** PDF baytlarından metin satırlarını çıkarır (bkz. dosya üstü notlar). */
export function extractPdfTextLines(bytes: Uint8Array): string[] {
  const lines: string[] = [];
  for (const stream of contentStreams(bytes)) {
    lines.push(...streamTextLines(stream.text));
  }
  return lines.map((line) => line.replace(/[ ]+/g, ' ').trim()).filter(Boolean);
}
