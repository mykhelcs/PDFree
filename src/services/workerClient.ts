import { PdfToolkitError } from '../core';
import type {
  CompressImagePage,
  EditorExportOptions,
  ImageInputItem,
  ImagesToPdfOptions,
  PageOperation,
  PdfInputFile,
  ProgressCallback,
  ProtectOptions,
  SearchablePdfPageInput,
  SignExportOptions,
  SplitOptions,
  SplitOutputFile,
} from '../core';
import type { ZipEntryInput } from '../core/zip';
import type { WorkerRequest, WorkerResponse } from '../workers/pdf.worker';

let sharedWorker: Worker | null = null;
let requestCounter = 0;

interface PendingJob {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
  onProgress?: ProgressCallback;
}

const pendingJobs = new Map<string, PendingJob>();

function getPdfWorker(): Worker {
  if (!sharedWorker) {
    sharedWorker = new Worker(new URL('../workers/pdf.worker.ts', import.meta.url), {
      type: 'module',
    });

    sharedWorker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      const job = pendingJobs.get(msg.id);
      if (!job) {
        return;
      }

      if (msg.kind === 'progress') {
        job.onProgress?.(msg.progress);
        return;
      }

      pendingJobs.delete(msg.id);
      if (msg.kind === 'result') {
        job.resolve(msg.result);
      } else {
        job.reject(new PdfToolkitError(msg.error.code, msg.error.message, msg.error.causeDetail));
      }
    };

    sharedWorker.onerror = (err) => {
      for (const [, job] of pendingJobs) {
        job.reject(new PdfToolkitError('INVALID_INPUT', err.message || 'Worker crashed.'));
      }
      pendingJobs.clear();
      sharedWorker?.terminate();
      sharedWorker = null;
    };
  }
  return sharedWorker;
}

function runWorkerTask<T>(
  requestFactory: (id: string) => WorkerRequest,
  onProgress?: ProgressCallback,
): Promise<T> {
  requestCounter += 1;
  const id = `job-${requestCounter}`;
  const worker = getPdfWorker();

  return new Promise<T>((resolve, reject) => {
    pendingJobs.set(id, {
      resolve: (val) => resolve(val as T),
      reject,
      onProgress,
    });
    worker.postMessage(requestFactory(id));
  });
}

export const pdfWorkerClient = {
  mergePdfs(files: PdfInputFile[], onProgress?: ProgressCallback): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'merge', payload: { files } }),
      onProgress,
    );
  },

  splitPdf(
    bytes: Uint8Array,
    options: SplitOptions,
    onProgress?: ProgressCallback,
  ): Promise<SplitOutputFile[]> {
    return runWorkerTask<SplitOutputFile[]>(
      (id) => ({ id, type: 'split', payload: { bytes, options } }),
      onProgress,
    );
  },

  organizePdf(
    bytes: Uint8Array,
    operations: PageOperation[],
    fileName: string,
    onProgress?: ProgressCallback,
  ): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'organize', payload: { bytes, operations, fileName } }),
      onProgress,
    );
  },

  protectPdf(
    bytes: Uint8Array,
    options: ProtectOptions,
    fileName: string,
    onProgress?: ProgressCallback,
  ): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'protect', payload: { bytes, options, fileName } }),
      onProgress,
    );
  },

  unlockPdf(
    bytes: Uint8Array,
    password: string,
    fileName: string,
    onProgress?: ProgressCallback,
  ): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'unlock', payload: { bytes, password, fileName } }),
      onProgress,
    );
  },

  imagesToPdf(
    images: ImageInputItem[],
    options: ImagesToPdfOptions,
    onProgress?: ProgressCallback,
  ): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'imagesToPdf', payload: { images, options } }),
      onProgress,
    );
  },

  packCompressedPdf(
    pages: CompressImagePage[],
    title: string,
    onProgress?: ProgressCallback,
  ): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'packCompressedPdf', payload: { pages, title } }),
      onProgress,
    );
  },

  createZip(entries: ZipEntryInput[], onProgress?: ProgressCallback): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'createZip', payload: { entries } }),
      onProgress,
    );
  },

  exportEditedPdf(
    bytes: Uint8Array,
    options: EditorExportOptions,
    fileName: string,
    onProgress?: ProgressCallback,
  ): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'exportEditedPdf', payload: { bytes, options, fileName } }),
      onProgress,
    );
  },

  buildSearchablePdf(
    pages: SearchablePdfPageInput[],
    notoFontBytes?: Uint8Array,
    onProgress?: ProgressCallback,
  ): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'buildSearchablePdf', payload: { pages, notoFontBytes } }),
      onProgress,
    );
  },

  buildDocx(pages: Array<{ pageNumber: number; text: string }>): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'buildDocx', payload: { pages } }),
    );
  },

  exportSignedPdf(
    bytes: Uint8Array,
    options: SignExportOptions,
    fileName: string,
    onProgress?: ProgressCallback,
  ): Promise<Uint8Array> {
    return runWorkerTask<Uint8Array>(
      (id) => ({ id, type: 'exportSignedPdf', payload: { bytes, options, fileName } }),
      onProgress,
    );
  },
};
