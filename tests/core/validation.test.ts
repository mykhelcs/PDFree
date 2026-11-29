import { describe, expect, it } from 'vitest';
import {
  MAX_FILE_SIZE_BYTES,
  assertValidFileSize,
  chunkPagesEveryN,
  detectImageFormat,
  formatBytes,
  isPdfMagicBytes,
  parsePageRanges,
  sanitizeBaseName,
} from '../../src/core/validation';
import { PdfToolkitError } from '../../src/core/errors';

describe('validation helpers', () => {
  describe('isPdfMagicBytes', () => {
    it('returns true for standard %PDF- header', () => {
      const bytes = new TextEncoder().encode('%PDF-1.7\n...');
      expect(isPdfMagicBytes(bytes)).toBe(true);
    });

    it('returns true if %PDF- appears within leading 1024 bytes', () => {
      const prefix = new Uint8Array([0xef, 0xbb, 0xbf, 0x20]);
      const body = new TextEncoder().encode('%PDF-1.4\n');
      const combined = new Uint8Array(prefix.length + body.length);
      combined.set(prefix, 0);
      combined.set(body, prefix.length);
      expect(isPdfMagicBytes(combined)).toBe(true);
    });

    it('returns false for non-PDF bytes', () => {
      const bytes = new TextEncoder().encode('PNG\r\nnot a pdf');
      expect(isPdfMagicBytes(bytes)).toBe(false);
    });
  });

  describe('detectImageFormat', () => {
    it('detects PNG magic bytes', () => {
      const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
      expect(detectImageFormat(png)).toBe('png');
    });

    it('detects JPEG magic bytes', () => {
      const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
      expect(detectImageFormat(jpg)).toBe('jpeg');
    });

    it('returns null for unsupported bytes', () => {
      const other = new Uint8Array([0x47, 0x49, 0x46, 0x38]); // GIF
      expect(detectImageFormat(other)).toBeNull();
    });
  });

  describe('assertValidFileSize', () => {
    it('allows files up to 200MB', () => {
      expect(() => assertValidFileSize(MAX_FILE_SIZE_BYTES, 'big.pdf')).not.toThrow();
    });

    it('throws FILE_TOO_LARGE above 200MB', () => {
      expect(() => assertValidFileSize(MAX_FILE_SIZE_BYTES + 1, 'huge.pdf')).toThrowError(PdfToolkitError);
      try {
        assertValidFileSize(MAX_FILE_SIZE_BYTES + 1, 'huge.pdf');
      } catch (error) {
        expect((error as PdfToolkitError).code).toBe('FILE_TOO_LARGE');
      }
    });

    it('throws INVALID_INPUT for empty files', () => {
      expect(() => assertValidFileSize(0, 'empty.pdf')).toThrowError(PdfToolkitError);
    });
  });

  describe('parsePageRanges', () => {
    it('parses single pages and ranges into deterministic groups', () => {
      expect(parsePageRanges('1-3, 5, 7-8', 10)).toEqual([[1, 2, 3], [5], [7, 8]]);
    });

    it('throws INVALID_PAGE_RANGE when out of bounds', () => {
      expect(() => parsePageRanges('1-12', 10)).toThrowError(PdfToolkitError);
    });

    it('throws INVALID_PAGE_RANGE on reversed or malformed ranges', () => {
      expect(() => parsePageRanges('5-2', 10)).toThrowError(PdfToolkitError);
      expect(() => parsePageRanges('abc', 10)).toThrowError(PdfToolkitError);
      expect(() => parsePageRanges('   ', 10)).toThrowError(PdfToolkitError);
    });
  });

  describe('chunkPagesEveryN', () => {
    it('splits pages into chunks of N deterministically', () => {
      expect(chunkPagesEveryN(5, 2)).toEqual([[1, 2], [3, 4], [5]]);
      expect(chunkPagesEveryN(4, 4)).toEqual([[1, 2, 3, 4]]);
    });

    it('throws on invalid N or totalPages', () => {
      expect(() => chunkPagesEveryN(5, 0)).toThrowError(PdfToolkitError);
      expect(() => chunkPagesEveryN(0, 2)).toThrowError(PdfToolkitError);
    });
  });

  describe('formatBytes & sanitizeBaseName', () => {
    it('formats byte sizes consistently', () => {
      expect(formatBytes(0)).toBe('0 B');
      expect(formatBytes(1024)).toBe('1.00 KB');
      expect(formatBytes(1024 * 1024 * 2.5)).toBe('2.50 MB');
    });

    it('strips pdf extension safely', () => {
      expect(sanitizeBaseName('Report Final.PDF')).toBe('Report Final');
      expect(sanitizeBaseName('   ')).toBe('document');
    });
  });
});
