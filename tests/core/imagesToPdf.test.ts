import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { imagesToPdf, resolvePageDimensions } from '../../src/core/imagesToPdf';
import { PdfToolkitError } from '../../src/core/errors';
import { SAMPLE_PNG_1X1 } from '../helpers/pdfFixtures';

describe('imagesToPdf', () => {
  it('resolves deterministic page dimensions and margins', () => {
    expect(resolvePageDimensions('a4', 'none', 100, 100)).toEqual({
      width: 595.28,
      height: 841.89,
      marginPts: 0,
    });
    expect(resolvePageDimensions('fit', 'small', 400, 300)).toEqual({
      width: 400 + 36,
      height: 300 + 36,
      marginPts: 18,
    });
  });

  it('creates a multi-page PDF from PNG images with A4 and medium margins', async () => {
    const pdfBytes = await imagesToPdf(
      [
        { name: 'img1.png', bytes: SAMPLE_PNG_1X1 },
        { name: 'img2.png', bytes: SAMPLE_PNG_1X1 },
      ],
      { pageSize: 'a4', margin: 'medium' },
    );

    const doc = await PDFDocument.load(pdfBytes);
    expect(doc.getPageCount()).toBe(2);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);
  });

  it('throws UNSUPPORTED_IMAGE for invalid image bytes', async () => {
    await expect(
      imagesToPdf(
        [{ name: 'bad.webp', bytes: new TextEncoder().encode('RIFF....WEBP') }],
        { pageSize: 'fit', margin: 'none' },
      ),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_IMAGE' });
  });

  it('throws INVALID_INPUT when no images are passed', async () => {
    await expect(
      imagesToPdf([], { pageSize: 'a4', margin: 'none' }),
    ).rejects.toBeInstanceOf(PdfToolkitError);
  });
});
