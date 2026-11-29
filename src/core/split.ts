import { PDFDocument } from 'pdf-lib';
import { PdfToolkitError } from './errors';
import { applyDeterministicMetadata, loadPdfDocument } from './pdfLoader';
import type { ProgressCallback, SplitOptions, SplitOutputFile } from './types';
import { chunkPagesEveryN, parsePageRanges, sanitizeBaseName } from './validation';

function formatGroupSuffix(pages: number[]): string {
  if (pages.length === 1) {
    return `page_${pages[0]}`;
  }
  const isContiguous = pages.every((p, idx) => idx === 0 || p === pages[idx - 1] + 1);
  if (isContiguous) {
    return `pages_${pages[0]}-${pages[pages.length - 1]}`;
  }
  return `pages_${pages.join('_')}`;
}

export async function splitPdf(
  bytes: Uint8Array,
  options: SplitOptions,
  onProgress?: ProgressCallback,
): Promise<SplitOutputFile[]> {
  const sourceDoc = await loadPdfDocument(bytes, options.baseName ?? 'document.pdf');
  const totalPages = sourceDoc.getPageCount();
  const baseName = sanitizeBaseName(options.baseName ?? 'document');

  let pageGroups: number[][];
  switch (options.mode) {
    case 'ranges': {
      pageGroups = parsePageRanges(options.rangesText ?? '', totalPages);
      break;
    }
    case 'everyN': {
      pageGroups = chunkPagesEveryN(totalPages, options.everyN ?? 1);
      break;
    }
    case 'selected': {
      const uniqueSorted = Array.from(new Set(options.selectedPages ?? []))
        .filter((p) => Number.isInteger(p))
        .sort((a, b) => a - b);

      if (uniqueSorted.length === 0) {
        throw new PdfToolkitError('INVALID_PAGE_RANGE', 'Select at least one page to extract.');
      }
      for (const pageNum of uniqueSorted) {
        if (pageNum < 1 || pageNum > totalPages) {
          throw new PdfToolkitError(
            'INVALID_PAGE_RANGE',
            `Selected page ${pageNum} is out of range (1–${totalPages}).`,
          );
        }
      }
      pageGroups = [uniqueSorted];
      break;
    }
  }

  const outputs: SplitOutputFile[] = [];
  const totalGroups = pageGroups.length;

  for (let i = 0; i < totalGroups; i += 1) {
    const group = pageGroups[i];
    onProgress?.({
      percent: Math.round((i / totalGroups) * 95),
      current: i,
      total: totalGroups,
      stage: `Building split file ${i + 1} of ${totalGroups}...`,
    });

    const outDoc = await PDFDocument.create();
    applyDeterministicMetadata(outDoc, `${baseName} (${formatGroupSuffix(group)})`);

    const copiedPages = await outDoc.copyPages(
      sourceDoc,
      group.map((pageNumber) => pageNumber - 1),
    );
    for (const page of copiedPages) {
      outDoc.addPage(page);
    }

    const outBytes = await outDoc.save({ useObjectStreams: true });
    outputs.push({
      name: `${baseName}_${formatGroupSuffix(group)}.pdf`,
      bytes: outBytes,
      pageNumbers: group,
    });
  }

  onProgress?.({
    percent: 100,
    current: totalGroups,
    total: totalGroups,
    stage: 'Done',
  });

  return outputs;
}
