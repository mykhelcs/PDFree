import { PDFDocument } from 'pdf-lib';
import { PdfToolkitError } from './errors';
import { applyDeterministicMetadata } from './pdfLoader';
import type {
  ImageInputItem,
  ImagesToPdfOptions,
  MarginPreset,
  PageSizePreset,
  ProgressCallback,
} from './types';
import { assertValidFileSize, detectImageFormat } from './validation';

const PAGE_SIZES_PTS: Record<Exclude<PageSizePreset, 'fit'>, { width: number; height: number }> = {
  a4: { width: 595.28, height: 841.89 },
  letter: { width: 612, height: 792 },
  legal: { width: 612, height: 1008 },
};

const MARGINS_PTS: Record<MarginPreset, number> = {
  none: 0,
  small: 18,
  medium: 36,
  large: 72,
};

export function resolvePageDimensions(
  pageSize: PageSizePreset,
  margin: MarginPreset,
  imageWidthPts: number,
  imageHeightPts: number,
): { width: number; height: number; marginPts: number } {
  const marginPts = MARGINS_PTS[margin];
  if (pageSize === 'fit') {
    return {
      width: imageWidthPts + marginPts * 2,
      height: imageHeightPts + marginPts * 2,
      marginPts,
    };
  }
  const base = PAGE_SIZES_PTS[pageSize];
  return {
    width: base.width,
    height: base.height,
    marginPts,
  };
}

export async function imagesToPdf(
  images: ImageInputItem[],
  options: ImagesToPdfOptions,
  onProgress?: ProgressCallback,
): Promise<Uint8Array> {
  if (images.length === 0) {
    throw new PdfToolkitError('INVALID_INPUT', 'Add at least one PNG or JPEG image.');
  }

  const doc = await PDFDocument.create();
  applyDeterministicMetadata(doc, 'Images to PDF');

  const total = images.length;
  for (let i = 0; i < total; i += 1) {
    const item = images[i];
    assertValidFileSize(item.bytes.byteLength, item.name);

    const detectedFormat = detectImageFormat(item.bytes);
    if (!detectedFormat) {
      throw new PdfToolkitError(
        'UNSUPPORTED_IMAGE',
        `"${item.name}" is not a valid PNG or JPEG image.`,
      );
    }

    onProgress?.({
      percent: Math.round((i / total) * 90),
      current: i,
      total,
      stage: `Embedding ${item.name}...`,
    });

    const embedded =
      detectedFormat === 'png'
        ? await doc.embedPng(item.bytes)
        : await doc.embedJpg(item.bytes);

    const dims = resolvePageDimensions(
      options.pageSize,
      options.margin,
      embedded.width,
      embedded.height,
    );

    const page = doc.addPage([dims.width, dims.height]);
    const availWidth = Math.max(1, dims.width - dims.marginPts * 2);
    const availHeight = Math.max(1, dims.height - dims.marginPts * 2);

    const scale = Math.min(availWidth / embedded.width, availHeight / embedded.height);
    const drawWidth = embedded.width * scale;
    const drawHeight = embedded.height * scale;
    const x = (dims.width - drawWidth) / 2;
    const y = (dims.height - drawHeight) / 2;

    page.drawImage(embedded, {
      x,
      y,
      width: drawWidth,
      height: drawHeight,
    });
  }

  onProgress?.({
    percent: 95,
    current: total,
    total,
    stage: 'Saving PDF...',
  });

  const saved = await doc.save({ useObjectStreams: true });

  onProgress?.({
    percent: 100,
    current: total,
    total,
    stage: 'Done',
  });

  return saved;
}
