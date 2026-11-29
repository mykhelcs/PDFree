export type PdfToolkitErrorCode =
  | 'CORRUPT_PDF'
  | 'ENCRYPTED_PDF'
  | 'WRONG_PASSWORD'
  | 'PASSWORD_REQUIRED'
  | 'INVALID_PAGE_RANGE'
  | 'INVALID_INPUT'
  | 'UNSUPPORTED_IMAGE'
  | 'FILE_TOO_LARGE';

export class PdfToolkitError extends Error {
  public readonly code: PdfToolkitErrorCode;
  public readonly causeDetail?: string;

  constructor(code: PdfToolkitErrorCode, message: string, causeDetail?: string) {
    super(message);
    this.name = 'PdfToolkitError';
    this.code = code;
    this.causeDetail = causeDetail;
  }
}

export function classifyPdfLoadError(error: unknown, fileName = 'the PDF'): PdfToolkitError {
  if (error instanceof PdfToolkitError) {
    return error;
  }

  const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const lower = raw.toLowerCase();

  if (lower.includes('incorrect password') || lower.includes('invalid password') || lower.includes('wrong password')) {
    return new PdfToolkitError(
      'WRONG_PASSWORD',
      `The password entered for "${fileName}" is incorrect.`,
      raw,
    );
  }

  if (lower.includes('encrypted') || lower.includes('password')) {
    return new PdfToolkitError(
      'ENCRYPTED_PDF',
      `"${fileName}" is password-protected. Unlock it first in Protect / Unlock before processing.`,
      raw,
    );
  }

  return new PdfToolkitError(
    'CORRUPT_PDF',
    `"${fileName}" appears to be corrupted or is not a valid PDF document.`,
    raw,
  );
}
