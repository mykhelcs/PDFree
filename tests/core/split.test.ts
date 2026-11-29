import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { splitPdf } from '../../src/core/split';
import { PdfToolkitError } from '../../src/core/errors';
import { createSamplePdf } from '../helpers/pdfFixtures';

describe('splitPdf', () => {
  it('splits by page ranges deterministically', async () => {
    const pdf = await createSamplePdf(['P1', 'P2', 'P3', 'P4', 'P5']);
    const outputs = await splitPdf(pdf, {
      mode: 'ranges',
      rangesText: '1-2, 4-5',
      baseName: 'manual',
    });

    expect(outputs).toHaveLength(2);
    expect(outputs[0].name).toBe('manual_pages_1-2.pdf');
    expect(outputs[0].pageNumbers).toEqual([1, 2]);
    expect((await PDFDocument.load(outputs[0].bytes)).getPageCount()).toBe(2);

    expect(outputs[1].name).toBe('manual_pages_4-5.pdf');
    expect(outputs[1].pageNumbers).toEqual([4, 5]);
    expect((await PDFDocument.load(outputs[1].bytes)).getPageCount()).toBe(2);
  });

  it('splits every N pages', async () => {
    const pdf = await createSamplePdf(['P1', 'P2', 'P3', 'P4', 'P5']);
    const outputs = await splitPdf(pdf, {
      mode: 'everyN',
      everyN: 2,
      baseName: 'book',
    });

    expect(outputs).toHaveLength(3);
    expect(outputs.map((o) => o.pageNumbers)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it('extracts visually selected pages into one PDF', async () => {
    const pdf = await createSamplePdf(['P1', 'P2', 'P3', 'P4']);
    const outputs = await splitPdf(pdf, {
      mode: 'selected',
      selectedPages: [3, 1],
      baseName: 'extract',
    });

    expect(outputs).toHaveLength(1);
    expect(outputs[0].pageNumbers).toEqual([1, 3]);
    expect((await PDFDocument.load(outputs[0].bytes)).getPageCount()).toBe(2);
  });

  it('throws INVALID_PAGE_RANGE on empty selection', async () => {
    const pdf = await createSamplePdf(['P1', 'P2']);
    await expect(
      splitPdf(pdf, { mode: 'selected', selectedPages: [] }),
    ).rejects.toBeInstanceOf(PdfToolkitError);
  });
});
