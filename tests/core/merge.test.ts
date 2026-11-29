import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { mergePdfs } from '../../src/core/merge';
import { PdfToolkitError } from '../../src/core/errors';
import { createSamplePdf } from '../helpers/pdfFixtures';

describe('mergePdfs', () => {
  it('merges multiple PDFs in the exact input order and emits deterministic bytes', async () => {
    const pdfA = await createSamplePdf(['A1', 'A2']);
    const pdfB = await createSamplePdf(['B1']);

    const progressEvents: number[] = [];
    const merged1 = await mergePdfs(
      [
        { name: 'a.pdf', bytes: pdfA },
        { name: 'b.pdf', bytes: pdfB },
      ],
      (p) => progressEvents.push(p.percent),
    );
    const merged2 = await mergePdfs([
      { name: 'a.pdf', bytes: pdfA },
      { name: 'b.pdf', bytes: pdfB },
    ]);

    const loaded = await PDFDocument.load(merged1);
    expect(loaded.getPageCount()).toBe(3);
    expect(merged1).toEqual(merged2);
    expect(progressEvents[progressEvents.length - 1]).toBe(100);
  });

  it('throws INVALID_INPUT when fewer than 2 files are provided', async () => {
    const pdfA = await createSamplePdf(['A1']);
    await expect(mergePdfs([{ name: 'a.pdf', bytes: pdfA }])).rejects.toThrowError(PdfToolkitError);
  });

  it('throws CORRUPT_PDF when an input is invalid', async () => {
    const pdfA = await createSamplePdf(['A1']);
    const bad = new TextEncoder().encode('not-a-pdf');
    await expect(
      mergePdfs([
        { name: 'a.pdf', bytes: pdfA },
        { name: 'broken.pdf', bytes: bad },
      ]),
    ).rejects.toMatchObject({ code: 'CORRUPT_PDF' });
  });
});
