import { OEM, createScheduler, createWorker } from 'tesseract.js';
import type { Scheduler } from 'tesseract.js';
import {
  estimateSkewAngleDeg,
  preprocessRgbaPixels,
} from '../core';
import type {
  OcrLanguageCode,
  OcrPageResult,
  OcrPreprocessOptions,
  OcrWord,
} from '../core';
import { ensureLanguageCached } from './ocrLangCache';
import { openPdfJsDocument } from './pdfRenderer';

export const OCR_PDF_DPI = 300;
const PDF_SCALE_AT_300_DPI = OCR_PDF_DPI / 72;

export interface OcrQueueItem {
  id: string;
  sourceName: string;
  kind: 'image' | 'pdf-page';
  pageNumber: number;
  file?: File;
  pdfBytes?: Uint8Array;
  status: 'queued' | 'preprocessing' | 'recognizing' | 'done' | 'error' | 'cancelled';
  errorMessage?: string;
  result?: OcrPageResult;
}

function isHeicFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    file.type === 'image/heic' ||
    file.type === 'image/heif' ||
    lower.endsWith('.heic') ||
    lower.endsWith('.heif')
  );
}

async function decodeImageFileToBitmap(file: File): Promise<ImageBitmap> {
  let blob: Blob = file;
  if (isHeicFile(file)) {
    const heic2anyModule = await import('heic2any');
    const convertFn = heic2anyModule.default;
    const converted = await convertFn({ blob: file, toType: 'image/png' });
    blob = Array.isArray(converted) ? converted[0] : converted;
  }
  return createImageBitmap(blob);
}

function applyPreprocessOnCanvas(
  sourceCanvas: HTMLCanvasElement,
  options: OcrPreprocessOptions,
): {
  processedCanvas: HTMLCanvasElement;
  previewDataUrl: string;
} {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;

  // 1. Crop
  const crop = options.crop ?? { x: 0, y: 0, width: 1, height: 1 };
  const cropX = Math.max(0, Math.min(srcW - 1, Math.round(crop.x * srcW)));
  const cropY = Math.max(0, Math.min(srcH - 1, Math.round(crop.y * srcH)));
  const cropW = Math.max(1, Math.min(srcW - cropX, Math.round(crop.width * srcW)));
  const cropH = Math.max(1, Math.min(srcH - cropY, Math.round(crop.height * srcH)));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = cropW;
  workCanvas.height = cropH;
  const workCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!workCtx) {
    return { processedCanvas: workCanvas, previewDataUrl: '' };
  }
  workCtx.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  // 2. Auto-rotate / deskew
  if (options.autoRotate) {
    const imgData = workCtx.getImageData(0, 0, cropW, cropH);
    const angleDeg = estimateSkewAngleDeg(imgData.data, cropW, cropH);
    if (angleDeg !== 0) {
      const rotCanvas = document.createElement('canvas');
      rotCanvas.width = cropW;
      rotCanvas.height = cropH;
      const rotCtx = rotCanvas.getContext('2d');
      if (rotCtx) {
        rotCtx.fillStyle = '#ffffff';
        rotCtx.fillRect(0, 0, cropW, cropH);
        rotCtx.translate(cropW / 2, cropH / 2);
        rotCtx.rotate((-angleDeg * Math.PI) / 180);
        rotCtx.drawImage(workCanvas, -cropW / 2, -cropH / 2);
        workCtx.clearRect(0, 0, cropW, cropH);
        workCtx.drawImage(rotCanvas, 0, 0);
      }
      rotCanvas.width = 0;
      rotCanvas.height = 0;
    }
  }

  // 3. Grayscale / Contrast / Threshold
  if (options.grayscale || options.contrast !== 0 || options.useThreshold) {
    const imgData = workCtx.getImageData(0, 0, cropW, cropH);
    const nextPixels = preprocessRgbaPixels(imgData.data, options);
    imgData.data.set(nextPixels);
    workCtx.putImageData(imgData, 0, 0);
  }

  // 4. Downscaled preview data URL (keeps memory tiny even for 300 DPI pages)
  const previewCanvas = document.createElement('canvas');
  const maxPreviewW = 900;
  const scale = cropW > maxPreviewW ? maxPreviewW / cropW : 1;
  previewCanvas.width = Math.max(1, Math.round(cropW * scale));
  previewCanvas.height = Math.max(1, Math.round(cropH * scale));
  const pCtx = previewCanvas.getContext('2d');
  if (pCtx) {
    pCtx.drawImage(workCanvas, 0, 0, previewCanvas.width, previewCanvas.height);
  }
  const previewDataUrl = previewCanvas.toDataURL('image/jpeg', 0.82);
  previewCanvas.width = 0;
  previewCanvas.height = 0;

  return { processedCanvas: workCanvas, previewDataUrl };
}

export async function generatePreprocessPreview(
  item: OcrQueueItem,
  options: OcrPreprocessOptions,
): Promise<{ beforeUrl: string; afterUrl: string }> {
  const srcCanvas = document.createElement('canvas');
  try {
    if (item.kind === 'image' && item.file) {
      const bitmap = await decodeImageFileToBitmap(item.file);
      const maxDim = 900;
      const scale = Math.max(bitmap.width, bitmap.height) > maxDim
        ? maxDim / Math.max(bitmap.width, bitmap.height)
        : 1;
      srcCanvas.width = Math.max(1, Math.round(bitmap.width * scale));
      srcCanvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = srcCanvas.getContext('2d');
      ctx?.drawImage(bitmap, 0, 0, srcCanvas.width, srcCanvas.height);
      bitmap.close();
    } else if (item.kind === 'pdf-page' && item.pdfBytes) {
      const { doc, dispose } = await openPdfJsDocument(item.pdfBytes, item.sourceName);
      try {
        const page = await doc.getPage(item.pageNumber);
        const baseVp = page.getViewport({ scale: 1 });
        const scale = baseVp.width > 900 ? 900 / baseVp.width : 1.25;
        const vp = page.getViewport({ scale });
        srcCanvas.width = Math.max(1, Math.round(vp.width));
        srcCanvas.height = Math.max(1, Math.round(vp.height));
        await page.render({ canvas: srcCanvas, viewport: vp }).promise;
        page.cleanup();
      } finally {
        await dispose();
      }
    }

    const beforeUrl = srcCanvas.toDataURL('image/jpeg', 0.8);
    const { processedCanvas, previewDataUrl } = applyPreprocessOnCanvas(srcCanvas, options);
    processedCanvas.width = 0;
    processedCanvas.height = 0;

    return { beforeUrl, afterUrl: previewDataUrl };
  } finally {
    srcCanvas.width = 0;
    srcCanvas.height = 0;
  }
}

async function rasterizeQueueItemForOcr(
  item: OcrQueueItem,
  options: OcrPreprocessOptions,
): Promise<{
  imageBytes: Uint8Array;
  imageWidthPx: number;
  imageHeightPx: number;
  previewDataUrl: string;
}> {
  const srcCanvas = document.createElement('canvas');

  try {
    if (item.kind === 'image' && item.file) {
      const bitmap = await decodeImageFileToBitmap(item.file);
      srcCanvas.width = bitmap.width;
      srcCanvas.height = bitmap.height;
      const ctx = srcCanvas.getContext('2d');
      ctx?.drawImage(bitmap, 0, 0);
      bitmap.close();
    } else if (item.kind === 'pdf-page' && item.pdfBytes) {
      const { doc, dispose } = await openPdfJsDocument(item.pdfBytes, item.sourceName);
      try {
        const page = await doc.getPage(item.pageNumber);
        const viewport = page.getViewport({ scale: PDF_SCALE_AT_300_DPI });
        srcCanvas.width = Math.max(1, Math.round(viewport.width));
        srcCanvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = srcCanvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, srcCanvas.width, srcCanvas.height);
        }
        await page.render({ canvas: srcCanvas, viewport }).promise;
        page.cleanup();
      } finally {
        await dispose();
      }
    }

    const { processedCanvas, previewDataUrl } = applyPreprocessOnCanvas(srcCanvas, options);
    const imageWidthPx = processedCanvas.width;
    const imageHeightPx = processedCanvas.height;

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      processedCanvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Failed to encode OCR raster page.'))),
        'image/png',
      );
    });
    const imageBytes = new Uint8Array(await pngBlob.arrayBuffer());
    processedCanvas.width = 0;
    processedCanvas.height = 0;

    return { imageBytes, imageWidthPx, imageHeightPx, previewDataUrl };
  } finally {
    srcCanvas.width = 0;
    srcCanvas.height = 0;
  }
}

export async function runOcrBatch(params: {
  items: OcrQueueItem[];
  languages: OcrLanguageCode[];
  preprocess: OcrPreprocessOptions;
  signal: AbortSignal;
  onItemUpdate: (id: string, patch: Partial<OcrQueueItem>) => void;
}): Promise<void> {
  const { items, languages, preprocess, signal, onItemUpdate } = params;
  if (items.length === 0 || languages.length === 0) return;

  // Lazy-download / load selected language packs from IndexedDB or /tesseract/lang/
  const langPayloads = await Promise.all(
    languages.map(async (code) => ({
      code,
      data: await ensureLanguageCached(code),
    })),
  );

  if (signal.aborted) return;

  const hardwareConcurrency =
    typeof navigator !== 'undefined' && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 2;
  const poolSize = Math.max(1, Math.min(hardwareConcurrency, items.length));

  const scheduler: Scheduler = createScheduler();
  let terminated = false;

  const abortHandler = () => {
    if (!terminated) {
      terminated = true;
      void scheduler.terminate();
    }
  };
  signal.addEventListener('abort', abortHandler, { once: true });

  try {
    const workerPromises = Array.from({ length: poolSize }, async () => {
      const worker = await createWorker(langPayloads, OEM.LSTM_ONLY, {
        workerPath: '/tesseract/worker.min.js',
        corePath: '/tesseract/core',
        workerBlobURL: false,
        gzip: true,
      });
      scheduler.addWorker(worker);
    });
    await Promise.all(workerPromises);

    if (signal.aborted) return;

    // Bound in-flight rasterized pages to poolSize so 100-page PDFs never exhaust RAM
    let cursor = 0;
    const workerLoop = async () => {
      while (!signal.aborted) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) break;

        const item = items[index];
        try {
          onItemUpdate(item.id, { status: 'preprocessing', errorMessage: undefined });
          const raster = await rasterizeQueueItemForOcr(item, preprocess);

          if (signal.aborted) {
            onItemUpdate(item.id, { status: 'cancelled' });
            break;
          }

          onItemUpdate(item.id, { status: 'recognizing' });
          const blob = new Blob([new Uint8Array(raster.imageBytes)], { type: 'image/png' });
          const recognizeResult = await scheduler.addJob(
            'recognize',
            blob,
            { rotateAuto: false },
            { blocks: true, text: true },
          );

          const words: OcrWord[] = [];
          const blocks = recognizeResult.data.blocks ?? [];
          let wordIdx = 0;
          for (const block of blocks) {
            for (const para of block.paragraphs) {
              for (const line of para.lines) {
                for (const w of line.words) {
                  if (!w.text.trim()) continue;
                  wordIdx += 1;
                  words.push({
                    id: `${item.id}-w-${wordIdx}`,
                    text: w.text,
                    confidence: Math.round(w.confidence),
                    bbox: {
                      x0: w.bbox.x0,
                      y0: w.bbox.y0,
                      x1: w.bbox.x1,
                      y1: w.bbox.y1,
                    },
                  });
                }
              }
            }
          }

          const result: OcrPageResult = {
            pageNumber: item.pageNumber,
            sourceName: item.sourceName,
            imageWidthPx: raster.imageWidthPx,
            imageHeightPx: raster.imageHeightPx,
            dpi: OCR_PDF_DPI,
            words,
            plainText: recognizeResult.data.text.trim(),
            previewDataUrl: raster.previewDataUrl,
            exportImageBytes: raster.imageBytes,
            exportImageMime: 'image/png',
          };

          onItemUpdate(item.id, { status: 'done', result });
        } catch (err) {
          if (signal.aborted) {
            onItemUpdate(item.id, { status: 'cancelled' });
          } else {
            onItemUpdate(item.id, {
              status: 'error',
              errorMessage: err instanceof Error ? err.message : 'OCR failed for this page.',
            });
          }
        }
      }
    };

    await Promise.all(Array.from({ length: poolSize }, () => workerLoop()));
  } finally {
    signal.removeEventListener('abort', abortHandler);
    if (!terminated) {
      terminated = true;
      await scheduler.terminate().catch(() => undefined);
    }
  }
}
