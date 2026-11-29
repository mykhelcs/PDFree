import { PdfToolkitError } from './errors';

/** 200 MB maximum supported client-side file size */
export const MAX_FILE_SIZE_BYTES = 200 * 1024 * 1024;

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-

export function assertValidFileSize(byteLength: number, fileName = 'file'): void {
  if (!Number.isFinite(byteLength) || byteLength <= 0) {
    throw new PdfToolkitError('INVALID_INPUT', `"${fileName}" is empty or unreadable.`);
  }
  if (byteLength > MAX_FILE_SIZE_BYTES) {
    throw new PdfToolkitError(
      'FILE_TOO_LARGE',
      `"${fileName}" (${formatBytes(byteLength)}) exceeds the ${formatBytes(MAX_FILE_SIZE_BYTES)} browser processing limit.`,
    );
  }
}

export function isPdfMagicBytes(bytes: Uint8Array): boolean {
  const searchLimit = Math.min(bytes.length, 1024);
  if (searchLimit < PDF_MAGIC.length) {
    return false;
  }

  for (let i = 0; i <= searchLimit - PDF_MAGIC.length; i += 1) {
    let matched = true;
    for (let j = 0; j < PDF_MAGIC.length; j += 1) {
      if (bytes[i + j] !== PDF_MAGIC[j]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      return true;
    }
  }
  return false;
}

export function detectImageFormat(bytes: Uint8Array): 'png' | 'jpeg' | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }

  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }

  return null;
}

export function parsePageRanges(rangesText: string, totalPages: number): number[][] {
  if (totalPages < 1) {
    throw new PdfToolkitError('INVALID_INPUT', 'Document has no pages.');
  }

  const trimmed = rangesText.trim();
  if (!trimmed) {
    throw new PdfToolkitError('INVALID_PAGE_RANGE', 'Enter at least one page number or range (e.g. "1-3, 5").');
  }

  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new PdfToolkitError('INVALID_PAGE_RANGE', 'Enter at least one valid page number or range.');
  }

  const groups: number[][] = [];

  for (const part of parts) {
    const singleMatch = /^(\d+)$/.exec(part);
    if (singleMatch) {
      const page = Number(singleMatch[1]);
      if (page < 1 || page > totalPages) {
        throw new PdfToolkitError(
          'INVALID_PAGE_RANGE',
          `Page ${page} is out of range (1–${totalPages}).`,
        );
      }
      groups.push([page]);
      continue;
    }

    const rangeMatch = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start < 1 || end > totalPages || start > end) {
        throw new PdfToolkitError(
          'INVALID_PAGE_RANGE',
          `Invalid range "${part}" for a ${totalPages}-page document.`,
        );
      }
      const pages: number[] = [];
      for (let p = start; p <= end; p += 1) {
        pages.push(p);
      }
      groups.push(pages);
      continue;
    }

    throw new PdfToolkitError(
      'INVALID_PAGE_RANGE',
      `Could not parse "${part}". Use numbers and ranges like "1-3, 5, 7-9".`,
    );
  }

  return groups;
}

export function chunkPagesEveryN(totalPages: number, everyN: number): number[][] {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new PdfToolkitError('INVALID_INPUT', 'Document has no pages.');
  }
  if (!Number.isInteger(everyN) || everyN < 1) {
    throw new PdfToolkitError('INVALID_PAGE_RANGE', 'Pages per split must be a positive integer.');
  }

  const chunks: number[][] = [];
  for (let start = 1; start <= totalPages; start += everyN) {
    const chunk: number[] = [];
    const end = Math.min(totalPages, start + everyN - 1);
    for (let p = start; p <= end; p += 1) {
      chunk.push(p);
    }
    chunks.push(chunk);
  }
  return chunks;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exponent);
  return exponent === 0 ? `${Math.round(value)} B` : `${value.toFixed(2)} ${units[exponent]}`;
}

export function sanitizeBaseName(fileName: string): string {
  const cleaned = fileName.replace(/\.pdf$/i, '').trim();
  return cleaned.length > 0 ? cleaned : 'document';
}
