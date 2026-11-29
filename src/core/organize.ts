import { PDFDocument, degrees } from 'pdf-lib';
import { PdfToolkitError } from './errors';
import { applyDeterministicMetadata, loadPdfDocument } from './pdfLoader';
import type { PageOperation, ProgressCallback } from './types';

export async function organizePdf(
  bytes: Uint8Array,
  operations: PageOperation[],
  onProgress?: ProgressCallback,
  fileName = 'document.pdf',
): Promise<Uint8Array> {
  if (operations.length === 0) {
    throw new PdfToolkitError('INVALID_INPUT', 'At least 1 page must remain in the output PDF.');
  }

  const sourceDoc = await loadPdfDocument(bytes, fileName);
  const totalSourcePages = sourceDoc.getPageCount();

  for (const op of operations) {
    if (!Number.isInteger(op.sourcePageNumber) || op.sourcePageNumber < 1 || op.sourcePageNumber > totalSourcePages) {
      throw new PdfToolkitError(
        'INVALID_PAGE_RANGE',
        `Page ${op.sourcePageNumber} is out of range (1–${totalSourcePages}).`,
      );
    }
  }

  const outDoc = await PDFDocument.create();
  applyDeterministicMetadata(outDoc, fileName);

  const totalOps = operations.length;
  for (let i = 0; i < totalOps; i += 1) {
    const op = operations[i];
    onProgress?.({
      percent: Math.round((i / totalOps) * 90),
      current: i,
      total: totalOps,
      stage: `Applying page ${i + 1} of ${totalOps}...`,
    });

    const [copiedPage] = await outDoc.copyPages(sourceDoc, [op.sourcePageNumber - 1]);
    const currentRotation = copiedPage.getRotation().angle;
    const normalizedAngle = (((currentRotation + op.rotationDelta) % 360) + 360) % 360;
    copiedPage.setRotation(degrees(normalizedAngle));
    outDoc.addPage(copiedPage);
  }

  onProgress?.({
    percent: 95,
    current: totalOps,
    total: totalOps,
    stage: 'Saving organized PDF...',
  });

  const saved = await outDoc.save({ useObjectStreams: true });

  onProgress?.({
    percent: 100,
    current: totalOps,
    total: totalOps,
    stage: 'Done',
  });

  return saved;
}
