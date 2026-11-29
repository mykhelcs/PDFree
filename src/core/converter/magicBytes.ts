import type { DetectedFileInfo } from './types';

function startsWithBytes(bytes: Uint8Array, sig: number[], offset = 0): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) {
    if (bytes[offset + i] !== sig[i]) return false;
  }
  return true;
}

function asciiSlice(bytes: Uint8Array, start: number, end: number): string {
  const safeEnd = Math.min(bytes.length, end);
  let out = '';
  for (let i = start; i < safeEnd; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function getExtension(fileName?: string): string {
  if (!fileName) return '';
  const idx = fileName.lastIndexOf('.');
  return idx >= 0 ? fileName.slice(idx + 1).toLowerCase() : '';
}

function containsAscii(bytes: Uint8Array, needle: string, scanLimit = 4096): boolean {
  const text = asciiSlice(bytes, 0, scanLimit);
  return text.includes(needle);
}

export function detectFileFormatByMagicBytes(
  bytes: Uint8Array,
  fileName?: string,
): DetectedFileInfo {
  const ext = getExtension(fileName);

  // 1. PDF (%PDF-)
  if (startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { format: 'pdf', confidence: 'magic', mimeType: 'application/pdf' };
  }

  // 2. PNG
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { format: 'png', confidence: 'magic', mimeType: 'image/png' };
  }

  // 3. JPEG
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return { format: 'jpg', confidence: 'magic', mimeType: 'image/jpeg' };
  }

  // 4. GIF
  if (startsWithBytes(bytes, [0x47, 0x49, 0x46, 0x38])) {
    return { format: 'gif', confidence: 'magic', mimeType: 'image/gif' };
  }

  // 5. BMP
  if (startsWithBytes(bytes, [0x42, 0x4d])) {
    return { format: 'bmp', confidence: 'magic', mimeType: 'image/bmp' };
  }

  // 6. RIFF containers (WEBP, WAV)
  if (startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) && bytes.length >= 12) {
    const fourcc = asciiSlice(bytes, 8, 12);
    if (fourcc === 'WEBP') {
      return { format: 'webp', confidence: 'magic', mimeType: 'image/webp' };
    }
    if (fourcc === 'WAVE') {
      return { format: 'wav', confidence: 'magic', mimeType: 'audio/wav' };
    }
  }

  // 7. ISO Base Media File Format (ftyp box: HEIC, AVIF, MOV, M4A, MP4)
  if (bytes.length >= 12 && asciiSlice(bytes, 4, 8) === 'ftyp') {
    const brand = asciiSlice(bytes, 8, 12).toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return { format: 'heic', confidence: 'magic', mimeType: 'image/heic' };
    }
    if (['avif', 'avis'].includes(brand)) {
      return { format: 'avif', confidence: 'magic', mimeType: 'image/avif' };
    }
    if (brand === 'qt  ') {
      return { format: 'mov', confidence: 'magic', mimeType: 'video/quicktime' };
    }
    if (['m4a ', 'm4b '].includes(brand)) {
      return { format: 'm4a', confidence: 'magic', mimeType: 'audio/mp4' };
    }
    return { format: 'mp4', confidence: 'magic', mimeType: 'video/mp4' };
  }

  // 8. EBML (WebM / MKV)
  if (startsWithBytes(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
    const header = asciiSlice(bytes, 0, 64).toLowerCase();
    if (header.includes('webm') || ext === 'webm') {
      return { format: 'webm', confidence: 'magic', mimeType: 'video/webm' };
    }
    return { format: 'mkv', confidence: 'magic', mimeType: 'video/x-matroska' };
  }

  // 9. OGG
  if (startsWithBytes(bytes, [0x4f, 0x67, 0x67, 0x53])) {
    return { format: 'ogg', confidence: 'magic', mimeType: 'audio/ogg' };
  }

  // 10. MP3 (ID3 or MPEG frame sync)
  if (
    startsWithBytes(bytes, [0x49, 0x44, 0x33]) ||
    (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return { format: 'mp3', confidence: 'magic', mimeType: 'audio/mpeg' };
  }

  // 11. Legacy XLS (OLE2 Compound Document)
  if (startsWithBytes(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    return { format: 'xls', confidence: 'magic', mimeType: 'application/vnd.ms-excel' };
  }

  // 12. ZIP-based OOXML containers (DOCX vs XLSX)
  if (startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    if (containsAscii(bytes, 'word/') || ext === 'docx') {
      return {
        format: 'docx',
        confidence: 'magic',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      };
    }
    if (containsAscii(bytes, 'xl/') || ext === 'xlsx') {
      return {
        format: 'xlsx',
        confidence: 'magic',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
    }
  }

  // 13. Text / Markup / Structured formats (inspect UTF-8 prefix)
  const sampleText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 4096)))
    .trim();
  const lower = sampleText.toLowerCase();

  if (lower.startsWith('<svg') || (lower.startsWith('<?xml') && lower.includes('<svg'))) {
    return { format: 'svg', confidence: 'heuristic', mimeType: 'image/svg+xml' };
  }

  if (lower.startsWith('<!doctype html') || lower.startsWith('<html')) {
    return { format: 'html', confidence: 'heuristic', mimeType: 'text/html' };
  }

  if (lower.startsWith('<?xml') || (lower.startsWith('<') && /<\/[a-z0-9_:-]+>/i.test(sampleText))) {
    return { format: 'xml', confidence: 'heuristic', mimeType: 'application/xml' };
  }

  if ((sampleText.startsWith('{') || sampleText.startsWith('[')) && ext !== 'csv') {
    try {
      const fullText =
        bytes.length <= 1024 * 1024 ? new TextDecoder().decode(bytes) : sampleText;
      JSON.parse(fullText);
      return { format: 'json', confidence: 'heuristic', mimeType: 'application/json' };
    } catch {
      // fall through
    }
  }

  if (ext === 'csv' || (sampleText.includes('\n') && sampleText.split('\n')[0].includes(',') && ext !== 'md' && ext !== 'txt')) {
    return { format: 'csv', confidence: ext === 'csv' ? 'extension' : 'heuristic', mimeType: 'text/csv' };
  }

  if (
    ext === 'yaml' ||
    ext === 'yml' ||
    ((sampleText.startsWith('---') || /^(?:-\s+)?[a-zA-Z0-9_-]+:\s+/m.test(sampleText)) &&
      !sampleText.includes('{') &&
      ext !== 'txt' &&
      ext !== 'md')
  ) {
    return { format: 'yaml', confidence: ext === 'yaml' || ext === 'yml' ? 'extension' : 'heuristic', mimeType: 'text/yaml' };
  }

  if (ext === 'md' || ext === 'markdown' || /^#{1,6}\s+\S/m.test(sampleText)) {
    return { format: 'md', confidence: ext === 'md' ? 'extension' : 'heuristic', mimeType: 'text/markdown' };
  }

  if (ext === 'html' || ext === 'htm') {
    return { format: 'html', confidence: 'extension', mimeType: 'text/html' };
  }

  return { format: 'txt', confidence: 'heuristic', mimeType: 'text/plain' };
}
