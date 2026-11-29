import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { organizePdf } from '../../src/core/organize';
import { PdfToolkitError } from '../../src/core/errors';
import { createSamplePdf } from '../helpers/pdfFixtures';

describe('organizePdf', () => {
  it('reorders, rotates, and deletes pages deterministically', async () => {
    const pdf = await createSamplePdf(['P1', 'P2', 'P3'], { width: 200, height: 300 });
    const result = await organizePdf(pdf, [
      { sourcePageNumber: 3, rotationDelta: 90 },
      { sourcePageNumber: 1, rotationDelta: 180 },
    ]);

    const loaded = await PDFDocument.load(result);
    expect(loaded.getPageCount()).toBe(2);
    expect(loaded.getPage(0).getRotation().angle).toBe(90);
    expect(loaded.getPage(1).getRotation().angle).toBe(180);
  });

  it('throws INVALID_INPUT if all pages are deleted', async () => {
    const pdf = await createSamplePdf(['P1']);
    await expect(organizePdf(pdf, [])).rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('throws INVALID_PAGE_RANGE if a source page is out of bounds', async () => {
    const pdf = await createSamplePdf(['P1', 'P2']);
    await expect(
      organizePdf(pdf, [{ sourcePageNumber: 5, rotationDelta: 0 }]),
    ).rejects.toBeInstanceOf(PdfToolkitError);
  });
});
