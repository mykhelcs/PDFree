import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import {
  buildDocxDocument,
  buildPlainTextDocument,
  buildSearchablePdf,
  computePdfPageSizeFromPixels,
  ocrWordBoxToPdfPlacement,
  preprocessRgbaPixels,
} from '../../src/core/ocr';
import { SAMPLE_PNG_1X1 } from '../helpers/pdfFixtures';

describe('OCR core & text-layer positioning math', () => {
  describe('computePdfPageSizeFromPixels', () => {
    it('converts 300 DPI pixel dimensions to PDF points (72 pt/in)', () => {
      // Standard US Letter at 300 DPI = 2550 x 3300 px -> 612 x 792 pt
      const size = computePdfPageSizeFromPixels(2550, 3300, 300);
      expect(size.widthPts).toBeCloseTo(612, 4);
      expect(size.heightPts).toBeCloseTo(792, 4);
    });
  });

  describe('ocrWordBoxToPdfPlacement', () => {
    it('maps top-left image pixel bounding box to bottom-left PDF user space', () => {
      // Image 1000x2000 -> PDF 500x1000 (scale = 0.5)
      const placement = ocrWordBoxToPdfPlacement(
        { x0: 100, y0: 200, x1: 300, y1: 240 },
        1000,
        2000,
        500,
        1000,
      );

      // x0 = 100 * 0.5 = 50
      // width = 200 * 0.5 = 100
      // height = 40 * 0.5 = 20
      // y1 in PDF = 1000 - (240 * 0.5) = 880, plus slight baseline pad (20 * 0.15 = 3)
      expect(placement.x).toBeCloseTo(50, 5);
      expect(placement.width).toBeCloseTo(100, 5);
      expect(placement.height).toBeCloseTo(20, 5);
      expect(placement.y).toBeCloseTo(883, 5);
      expect(placement.fontSize).toBeCloseTo(17, 5);
    });

    it('clamps tiny boxes to a safe minimum fontSize of 4pt', () => {
      const placement = ocrWordBoxToPdfPlacement(
        { x0: 10, y0: 10, x1: 20, y1: 12 },
        1000,
        1000,
        500,
        500,
      );
      expect(placement.fontSize).toBe(4);
    });
  });

  describe('preprocessRgbaPixels', () => {
    it('applies grayscale and binary thresholding deterministically', () => {
      // 2 pixels: dark reddish (40, 20, 20) and bright greenish (220, 230, 210)
      const pixels = new Uint8ClampedArray([
        40, 20, 20, 255,
        220, 230, 210, 255,
      ]);

      const out = preprocessRgbaPixels(pixels, {
        grayscale: true,
        contrast: 0,
        useThreshold: true,
        threshold: 128,
      });

      expect(Array.from(out.slice(0, 4))).toEqual([0, 0, 0, 255]);
      expect(Array.from(out.slice(4, 8))).toEqual([255, 255, 255, 255]);
    });
  });

  describe('buildPlainTextDocument & buildDocxDocument', () => {
    it('builds deterministic plain text and valid OOXML .docx archive', async () => {
      const pages = [
        { pageNumber: 1, text: 'Hello & Mabuhay <2026>' },
        { pageNumber: 2, text: 'Page two line' },
      ];

      const txt = buildPlainTextDocument(pages);
      expect(txt).toContain('Hello & Mabuhay <2026>');
      expect(txt).toContain('Page two line');

      const docx1 = await buildDocxDocument(pages);
      const docx2 = await buildDocxDocument(pages);
      expect(docx1).toEqual(docx2);

      const zip = await JSZip.loadAsync(docx1);
      const docXml = await zip.file('word/document.xml')?.async('string');
      expect(docXml).toContain('Hello &amp; Mabuhay &lt;2026&gt;');
      expect(docXml).toContain('Page two line');
    });
  });

  describe('buildSearchablePdf', () => {
    it('creates a deterministic searchable PDF with invisible text over page image', async () => {
      const pageInput = [
        {
          pageNumber: 1,
          imageBytes: SAMPLE_PNG_1X1,
          imageMime: 'image/png' as const,
          imageWidthPx: 1200,
          imageHeightPx: 1600,
          dpi: 300,
          words: [
            {
              id: 'w1',
              text: 'Invoice',
              confidence: 96,
              bbox: { x0: 100, y0: 120, x1: 260, y1: 160 },
            },
          ],
        },
      ];

      const pdf1 = await buildSearchablePdf(pageInput);
      const pdf2 = await buildSearchablePdf(pageInput);
      expect(pdf1).toEqual(pdf2);

      const loaded = await PDFDocument.load(pdf1);
      expect(loaded.getPageCount()).toBe(1);
    });
  });
});
