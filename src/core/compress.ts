import { PDFDocument } from 'pdf-lib';
import { PdfToolkitError } from './errors';
import { applyDeterministicMetadata } from './pdfLoader';
import type {
  CompressImagePage,
  CompressPreset,
  CompressQuality,
  ProgressCallback,
} from './types';

export const COMPRESS_PRESETS: Record<CompressQuality, CompressPreset> = {
  low: {
    quality: 'low',
    label: 'Low (Smallest File)',
    description: 'Aggressive downscale + 0.45 JPEG quality',
    renderScale: 1.0,
    jpegQuality: 0.45,
    maxDimensionPx: 1200,
  },
  medium: {
    quality: 'medium',
    label: 'Medium (Balanced)',
    description: 'Balanced 1.25x scale + 0.68 JPEG quality',
    renderScale: 1.25,
    jpegQuality: 0.68,
    maxDimensionPx: 1650,
  },
  high: {
    quality: 'high',
    label: 'High (Best Clarity)',
    description: 'Crisp 1.5x scale + 0.85 JPEG quality',
    renderScale: 1.5,
    jpegQuality: 0.85,
    maxDimensionPx: 2200,
  },
};

export function getCompressPreset(quality: CompressQuality): CompressPreset {
  return COMPRESS_PRESETS[quality];
}

export function computeCompressedDimensions(
  pageWidthPts: number,
  pageHeightPts: number,
  renderScale: number,
  maxDimensionPx: number,
): { widthPx: number; heightPx: number } {
  const scaledWidth = Math.max(1, Math.round(pageWidthPts * renderScale));
  const scaledHeight = Math.max(1, Math.round(pageHeightPts * renderScale));
  const maxSide = Math.max(scaledWidth, scaledHeight);

  if (maxSide <= maxDimensionPx) {
    return { widthPx: scaledWidth, heightPx: scaledHeight };
  }

  const ratio = maxDimensionPx / maxSide;
  return {
    widthPx: Math.max(1, Math.round(scaledWidth * ratio)),
    heightPx: Math.max(1, Math.round(scaledHeight * ratio)),
  };
}

export async function buildCompressedPdfFromJpegs(
  pages: CompressImagePage[],
  onProgress?: ProgressCallback,
  title = 'Compressed PDF',
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new PdfToolkitError('INVALID_INPUT', 'No pages available to assemble compressed PDF.');
  }

  const doc = await PDFDocument.create();
  applyDeterministicMetadata(doc, title);

  const total = pages.length;
  for (let i = 0; i < total; i += 1) {
    const item = pages[i];
    onProgress?.({
      percent: Math.round((i / total) * 90),
      current: i,
      total,
      stage: `Packing compressed page ${i + 1} of ${total}...`,
    });

    const embedded = await doc.embedJpg(item.jpegBytes);
    const page = doc.addPage([item.widthPts, item.heightPts]);
    page.drawImage(embedded, {
      x: 0,
      y: 0,
      width: item.widthPts,
      height: item.heightPts,
    });
  }

  onProgress?.({
    percent: 95,
    current: total,
    total,
    stage: 'Finalizing compressed PDF...',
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
