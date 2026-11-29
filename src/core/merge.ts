import { PDFDocument } from 'pdf-lib';
import { PdfToolkitError } from './errors';
import { applyDeterministicMetadata, loadPdfDocument } from './pdfLoader';
import type { PdfInputFile, ProgressCallback } from './types';

export async function mergePdfs(
  files: PdfInputFile[],
  onProgress?: ProgressCallback,
): Promise<Uint8Array> {
  if (files.length < 2) {
    throw new PdfToolkitError('INVALID_INPUT', 'Select at least 2 PDF files to merge.');
  }

  const mergedDoc = await PDFDocument.create();
  applyDeterministicMetadata(mergedDoc, 'Merged PDF');

  const totalFiles = files.length;
  for (let i = 0; i < totalFiles; i += 1) {
    const file = files[i];
    onProgress?.({
      percent: Math.round((i / totalFiles) * 90),
      current: i,
      total: totalFiles,
      stage: `Loading ${file.name}...`,
    });

    const sourceDoc = await loadPdfDocument(file.bytes, file.name);
    const pageIndices = sourceDoc.getPageIndices();
    const copiedPages = await mergedDoc.copyPages(sourceDoc, pageIndices);
    for (const page of copiedPages) {
      mergedDoc.addPage(page);
    }
  }

  onProgress?.({
    percent: 95,
    current: totalFiles,
    total: totalFiles,
    stage: 'Saving merged PDF...',
  });

  const saved = await mergedDoc.save({ useObjectStreams: true });

  onProgress?.({
    percent: 100,
    current: totalFiles,
    total: totalFiles,
    stage: 'Done',
  });

  return saved;
}
