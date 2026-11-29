import {
  PdfToolkitError,
  buildCompressedPdfFromJpegs,
  buildDocxDocument,
  buildSearchablePdf,
  createZipArchive,
  exportEditedPdf,
  exportSignedPdf,
  imagesToPdf,
  mergePdfs,
  organizePdf,
  protectPdf,
  splitPdf,
  unlockPdf,
} from '../core';
import type {
  CompressImagePage,
  EditorExportOptions,
  ImageInputItem,
  ImagesToPdfOptions,
  PageOperation,
  PdfInputFile,
  PdfToolkitErrorCode,
  ProgressEventData,
  ProtectOptions,
  SearchablePdfPageInput,
  SignExportOptions,
  SplitOptions,
} from '../core';
import type { ZipEntryInput } from '../core/zip';

export type WorkerRequest =
  | { id: string; type: 'merge'; payload: { files: PdfInputFile[] } }
  | { id: string; type: 'split'; payload: { bytes: Uint8Array; options: SplitOptions } }
  | {
      id: string;
      type: 'organize';
      payload: { bytes: Uint8Array; operations: PageOperation[]; fileName: string };
    }
  | {
      id: string;
      type: 'protect';
      payload: { bytes: Uint8Array; options: ProtectOptions; fileName: string };
    }
  | {
      id: string;
      type: 'unlock';
      payload: { bytes: Uint8Array; password: string; fileName: string };
    }
  | {
      id: string;
      type: 'imagesToPdf';
      payload: { images: ImageInputItem[]; options: ImagesToPdfOptions };
    }
  | {
      id: string;
      type: 'packCompressedPdf';
      payload: { pages: CompressImagePage[]; title: string };
    }
  | {
      id: string;
      type: 'createZip';
      payload: { entries: ZipEntryInput[] };
    }
  | {
      id: string;
      type: 'exportEditedPdf';
      payload: { bytes: Uint8Array; options: EditorExportOptions; fileName: string };
    }
  | {
      id: string;
      type: 'buildSearchablePdf';
      payload: { pages: SearchablePdfPageInput[]; notoFontBytes?: Uint8Array };
    }
  | {
      id: string;
      type: 'buildDocx';
      payload: { pages: Array<{ pageNumber: number; text: string }> };
    }
  | {
      id: string;
      type: 'exportSignedPdf';
      payload: { bytes: Uint8Array; options: SignExportOptions; fileName: string };
    };

export type WorkerResponse =
  | { id: string; kind: 'progress'; progress: ProgressEventData }
  | { id: string; kind: 'result'; result: unknown }
  | {
      id: string;
      kind: 'error';
      error: { code: PdfToolkitErrorCode; message: string; causeDetail?: string };
    };

function postProgress(id: string, progress: ProgressEventData): void {
  const msg: WorkerResponse = { id, kind: 'progress', progress };
  self.postMessage(msg);
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  const onProgress = (progress: ProgressEventData) => postProgress(req.id, progress);

  try {
    let result: unknown;
    const transferables: Transferable[] = [];

    switch (req.type) {
      case 'merge': {
        const bytes = await mergePdfs(req.payload.files, onProgress);
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
      case 'split': {
        const files = await splitPdf(req.payload.bytes, req.payload.options, onProgress);
        for (const f of files) {
          transferables.push(f.bytes.buffer);
        }
        result = files;
        break;
      }
      case 'organize': {
        const bytes = await organizePdf(
          req.payload.bytes,
          req.payload.operations,
          onProgress,
          req.payload.fileName,
        );
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
      case 'protect': {
        const bytes = await protectPdf(
          req.payload.bytes,
          req.payload.options,
          onProgress,
          req.payload.fileName,
        );
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
      case 'unlock': {
        const bytes = await unlockPdf(
          req.payload.bytes,
          req.payload.password,
          onProgress,
          req.payload.fileName,
        );
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
      case 'imagesToPdf': {
        const bytes = await imagesToPdf(req.payload.images, req.payload.options, onProgress);
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
      case 'packCompressedPdf': {
        const bytes = await buildCompressedPdfFromJpegs(
          req.payload.pages,
          onProgress,
          req.payload.title,
        );
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
      case 'createZip': {
        const bytes = await createZipArchive(req.payload.entries, onProgress);
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
      case 'exportEditedPdf': {
        const bytes = await exportEditedPdf(
          req.payload.bytes,
          req.payload.options,
          onProgress,
          req.payload.fileName,
        );
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
      case 'buildSearchablePdf': {
        const bytes = await buildSearchablePdf(
          req.payload.pages,
          req.payload.notoFontBytes,
          onProgress,
        );
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
      case 'buildDocx': {
        const bytes = await buildDocxDocument(req.payload.pages);
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
      case 'exportSignedPdf': {
        const bytes = await exportSignedPdf(
          req.payload.bytes,
          req.payload.options,
          onProgress,
          req.payload.fileName,
        );
        transferables.push(bytes.buffer);
        result = bytes;
        break;
      }
    }

    const msg: WorkerResponse = { id: req.id, kind: 'result', result };
    self.postMessage(msg, transferables);
  } catch (error) {
    const mapped =
      error instanceof PdfToolkitError
        ? error
        : new PdfToolkitError(
            'INVALID_INPUT',
            error instanceof Error ? error.message : 'Unexpected worker error.',
          );

    const msg: WorkerResponse = {
      id: req.id,
      kind: 'error',
      error: {
        code: mapped.code,
        message: mapped.message,
        causeDetail: mapped.causeDetail,
      },
    };
    self.postMessage(msg);
  }
};
