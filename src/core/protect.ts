import { PDFDocument as CantooPDFDocument } from '@cantoo/pdf-lib';
import { PdfToolkitError, classifyPdfLoadError } from './errors';
import type { ProgressCallback, ProtectOptions } from './types';
import { assertValidFileSize, isPdfMagicBytes } from './validation';

const DETERMINISTIC_EPOCH = new Date(0);

function validatePdfBytes(bytes: Uint8Array, fileName: string): void {
  assertValidFileSize(bytes.byteLength, fileName);
  if (!isPdfMagicBytes(bytes)) {
    throw new PdfToolkitError('CORRUPT_PDF', `"${fileName}" does not start with a valid %PDF- header.`);
  }
}

export async function protectPdf(
  bytes: Uint8Array,
  options: ProtectOptions,
  onProgress?: ProgressCallback,
  fileName = 'document.pdf',
): Promise<Uint8Array> {
  const userPassword = options.userPassword.trim();
  if (!userPassword) {
    throw new PdfToolkitError('PASSWORD_REQUIRED', 'Enter a non-empty password to protect the PDF.');
  }

  validatePdfBytes(bytes, fileName);

  onProgress?.({ percent: 15, current: 0, total: 3, stage: 'Loading PDF...' });

  let doc: CantooPDFDocument;
  try {
    doc = await CantooPDFDocument.load(bytes, {
      ignoreEncryption: false,
      updateMetadata: false,
    });
  } catch (error) {
    throw classifyPdfLoadError(error, fileName);
  }

  onProgress?.({ percent: 55, current: 1, total: 3, stage: 'Encrypting with AES-256...' });

  doc.encrypt({
    userPassword,
    ownerPassword: options.ownerPassword?.trim() || userPassword,
    algorithm: 'AES-256',
    permissions: {
      printing: options.allowPrinting === false ? false : 'highResolution',
      modifying: options.allowModifying ?? false,
      copying: options.allowCopying ?? false,
      annotating: options.allowModifying ?? false,
      fillingForms: options.allowModifying ?? false,
      contentAccessibility: true,
      documentAssembly: options.allowModifying ?? false,
    },
  });

  onProgress?.({ percent: 85, current: 2, total: 3, stage: 'Saving protected PDF...' });
  const encryptedBytes = await doc.save({ useObjectStreams: false });

  onProgress?.({ percent: 100, current: 3, total: 3, stage: 'Done' });
  return encryptedBytes;
}

export async function unlockPdf(
  bytes: Uint8Array,
  password: string,
  onProgress?: ProgressCallback,
  fileName = 'document.pdf',
): Promise<Uint8Array> {
  if (!password) {
    throw new PdfToolkitError('PASSWORD_REQUIRED', 'Enter the PDF password to unlock it.');
  }

  validatePdfBytes(bytes, fileName);

  onProgress?.({ percent: 20, current: 0, total: 3, stage: 'Decrypting PDF...' });

  let sourceDoc: CantooPDFDocument;
  try {
    sourceDoc = await CantooPDFDocument.load(bytes, {
      password,
      ignoreEncryption: false,
      updateMetadata: false,
    });
  } catch (error) {
    const classified = classifyPdfLoadError(error, fileName);
    if (classified.code === 'ENCRYPTED_PDF') {
      throw new PdfToolkitError(
        'WRONG_PASSWORD',
        `Could not unlock "${fileName}". Check that the password is correct.`,
        classified.causeDetail,
      );
    }
    throw classified;
  }

  onProgress?.({ percent: 60, current: 1, total: 3, stage: 'Rebuilding unlocked PDF...' });

  const unlockedDoc = await CantooPDFDocument.create({ updateMetadata: false });
  unlockedDoc.setProducer('PDF Toolkit');
  unlockedDoc.setCreator('PDF Toolkit');
  unlockedDoc.setCreationDate(DETERMINISTIC_EPOCH);
  unlockedDoc.setModificationDate(DETERMINISTIC_EPOCH);

  const copiedPages = await unlockedDoc.copyPages(sourceDoc, sourceDoc.getPageIndices());
  for (const page of copiedPages) {
    unlockedDoc.addPage(page);
  }

  onProgress?.({ percent: 90, current: 2, total: 3, stage: 'Saving unlocked PDF...' });
  const unlockedBytes = await unlockedDoc.save({ useObjectStreams: true });

  onProgress?.({ percent: 100, current: 3, total: 3, stage: 'Done' });
  return unlockedBytes;
}
