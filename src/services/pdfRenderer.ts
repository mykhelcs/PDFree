import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  PdfToolkitError,
  assertValidFileSize,
  classifyPdfLoadError,
  computeCompressedDimensions,
  getCompressPreset,
  isPdfMagicBytes,
} from '../core';
import type {
  CompressImagePage,
  CompressQuality,
  ImageOutputFormat,
  ProgressCallback,
} from '../core';
import type { ZipEntryInput } from '../core/zip';

// Self-hosted worker & font/cmap assets (required for COEP + offline operation)
pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';

export interface RenderedThumbnail {
  pageNumber: number;
  dataUrl: string;
  width: number;
  height: number;
}

export interface OpenedPdfJsHandle {
  doc: PDFDocumentProxy;
  dispose: () => Promise<void>;
}

export async function openPdfJsDocument(
  bytes: Uint8Array,
  fileName = 'document.pdf',
  password?: string,
): Promise<OpenedPdfJsHandle> {
  assertValidFileSize(bytes.byteLength, fileName);
  if (!isPdfMagicBytes(bytes)) {
    throw new PdfToolkitError('CORRUPT_PDF', `"${fileName}" is not a valid PDF document.`);
  }

  // Pass a copy of bytes so pdfjs transferring its worker buffer never detaches the caller's Uint8Array
  const dataCopy = bytes.slice();

  const loadingTask = pdfjsLib.getDocument({
    data: dataCopy,
    password,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
  });

  try {
    const doc = await loadingTask.promise;
    return {
      doc,
      dispose: async () => {
        await doc.cleanup();
        await loadingTask.destroy();
      },
    };
  } catch (error) {
    await loadingTask.destroy().catch(() => undefined);
    if (error instanceof pdfjsLib.PasswordException) {
      const code = error.code === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD
        ? 'WRONG_PASSWORD'
        : 'ENCRYPTED_PDF';
      throw new PdfToolkitError(
        code,
        code === 'WRONG_PASSWORD'
          ? `Incorrect password for "${fileName}".`
          : `"${fileName}" is password-protected. Unlock it in Protect / Unlock first.`,
      );
    }
    throw classifyPdfLoadError(error, fileName);
  }
}

export async function inspectPdfPageCount(bytes: Uint8Array, fileName = 'document.pdf'): Promise<number> {
  const { doc, dispose } = await openPdfJsDocument(bytes, fileName);
  try {
    return doc.numPages;
  } finally {
    await dispose();
  }
}

async function canvasToUint8Array(
  canvas: HTMLCanvasElement,
  mimeType: 'image/jpeg' | 'image/png',
  quality?: number,
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) {
          resolve(result);
        } else {
          reject(new Error('Canvas encoding returned null blob.'));
        }
      },
      mimeType,
      quality,
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

function yieldToBrowserFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

export async function renderPdfThumbnails(
  bytes: Uint8Array,
  fileName: string,
  options?: {
    targetWidthPx?: number;
    maxPages?: number;
    onProgress?: ProgressCallback;
    signal?: AbortSignal;
  },
): Promise<{ totalPages: number; thumbnails: RenderedThumbnail[] }> {
  const targetWidthPx = options?.targetWidthPx ?? 240;
  const { doc, dispose } = await openPdfJsDocument(bytes, fileName);
  const totalPages = doc.numPages;
  const renderCount = options?.maxPages ? Math.min(totalPages, options.maxPages) : totalPages;
  const thumbnails: RenderedThumbnail[] = [];

  const canvas = document.createElement('canvas');

  try {
    for (let pageNumber = 1; pageNumber <= renderCount; pageNumber += 1) {
      if (options?.signal?.aborted) {
        break;
      }

      const page = await doc.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const scale = Math.max(0.15, Math.min(2, targetWidthPx / Math.max(1, baseViewport.width)));
      const viewport = page.getViewport({ scale });

      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));

      await page.render({ canvas, viewport }).promise;
      const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
      page.cleanup();

      thumbnails.push({
        pageNumber,
        dataUrl,
        width: canvas.width,
        height: canvas.height,
      });

      options?.onProgress?.({
        percent: Math.round((pageNumber / renderCount) * 100),
        current: pageNumber,
        total: renderCount,
        stage: `Rendering thumbnail ${pageNumber} of ${renderCount}...`,
      });

      await yieldToBrowserFrame();
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    await dispose();
  }

  return { totalPages, thumbnails };
}

export async function rasterizePdfPagesForCompression(
  bytes: Uint8Array,
  fileName: string,
  quality: CompressQuality,
  onProgress?: ProgressCallback,
): Promise<CompressImagePage[]> {
  const preset = getCompressPreset(quality);
  const { doc, dispose } = await openPdfJsDocument(bytes, fileName);
  const totalPages = doc.numPages;
  const compressedPages: CompressImagePage[] = [];
  const canvas = document.createElement('canvas');

  try {
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const baseViewport = page.getViewport({ scale: 1 });
      const { widthPx, heightPx } = computeCompressedDimensions(
        baseViewport.width,
        baseViewport.height,
        preset.renderScale,
        preset.maxDimensionPx,
      );

      const effectiveScale = widthPx / Math.max(1, baseViewport.width);
      const viewport = page.getViewport({ scale: effectiveScale });

      canvas.width = widthPx;
      canvas.height = heightPx;

      // Paint white background so transparent PDFs don't turn black in JPEG
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      await page.render({ canvas, viewport }).promise;
      const jpegBytes = await canvasToUint8Array(canvas, 'image/jpeg', preset.jpegQuality);
      page.cleanup();

      compressedPages.push({
        jpegBytes,
        widthPts: baseViewport.width,
        heightPts: baseViewport.height,
      });

      onProgress?.({
        percent: Math.round((pageNumber / totalPages) * 75),
        current: pageNumber,
        total: totalPages,
        stage: `Compressing page ${pageNumber} of ${totalPages}...`,
      });

      await yieldToBrowserFrame();
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    await dispose();
  }

  return compressedPages;
}

export async function rasterizePdfToImages(
  bytes: Uint8Array,
  fileName: string,
  format: ImageOutputFormat,
  scale = 2,
  jpegQuality = 0.9,
  onProgress?: ProgressCallback,
): Promise<ZipEntryInput[]> {
  const { doc, dispose } = await openPdfJsDocument(bytes, fileName);
  const totalPages = doc.numPages;
  const entries: ZipEntryInput[] = [];
  const canvas = document.createElement('canvas');
  const ext = format === 'png' ? 'png' : 'jpg';
  const mimeType = format === 'png' ? 'image/png' : 'image/jpeg';
  const padWidth = String(totalPages).length;

  try {
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale });

      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));

      if (format === 'jpeg') {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      }

      await page.render({ canvas, viewport }).promise;
      const imageBytes = await canvasToUint8Array(
        canvas,
        mimeType,
        format === 'jpeg' ? jpegQuality : undefined,
      );
      page.cleanup();

      const pageLabel = String(pageNumber).padStart(Math.max(3, padWidth), '0');
      entries.push({
        name: `page_${pageLabel}.${ext}`,
        bytes: imageBytes,
      });

      onProgress?.({
        percent: Math.round((pageNumber / totalPages) * 80),
        current: pageNumber,
        total: totalPages,
        stage: `Rendering page ${pageNumber} of ${totalPages}...`,
      });

      await yieldToBrowserFrame();
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    await dispose();
  }

  return entries;
}
