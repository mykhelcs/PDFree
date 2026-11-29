import { PDFDocument } from 'pdf-lib';
import { PdfToolkitError, classifyPdfLoadError } from './errors';
import { assertValidFileSize, isPdfMagicBytes } from './validation';

const DETERMINISTIC_EPOCH = new Date(0);

export async function loadPdfDocument(bytes: Uint8Array, fileName = 'document.pdf'): Promise<PDFDocument> {
  assertValidFileSize(bytes.byteLength, fileName);

  if (!isPdfMagicBytes(bytes)) {
    throw new PdfToolkitError(
      'CORRUPT_PDF',
      `"${fileName}" does not start with a valid %PDF- header.`,
    );
  }

  try {
    return await PDFDocument.load(bytes, {
      ignoreEncryption: false,
      updateMetadata: false,
    });
  } catch (error) {
    throw classifyPdfLoadError(error, fileName);
  }
}

export function applyDeterministicMetadata(doc: PDFDocument, title?: string): void {
  doc.setProducer('PDF Toolkit');
  doc.setCreator('PDF Toolkit');
  doc.setCreationDate(DETERMINISTIC_EPOCH);
  doc.setModificationDate(DETERMINISTIC_EPOCH);
  if (title) {
    doc.setTitle(title);
  }
}
