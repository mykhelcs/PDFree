import { describe, expect, it } from 'vitest';
import { PDFDocument as CantooPDFDocument } from '@cantoo/pdf-lib';
import { protectPdf, unlockPdf } from '../../src/core/protect';
import { PdfToolkitError } from '../../src/core/errors';
import { createSamplePdf } from '../helpers/pdfFixtures';

describe('protectPdf & unlockPdf', () => {
  it('encrypts a PDF with a password and unlocks it with the same password', async () => {
    const pdf = await createSamplePdf(['Secret Page 1', 'Secret Page 2']);
    const protectedBytes = await protectPdf(pdf, {
      userPassword: 'my-secret-password',
      allowPrinting: true,
    });

    // Loading without password must fail or reject encrypted content
    await expect(CantooPDFDocument.load(protectedBytes)).rejects.toBeTruthy();

    const unlockedBytes = await unlockPdf(protectedBytes, 'my-secret-password');
    const unlockedDoc = await CantooPDFDocument.load(unlockedBytes);
    expect(unlockedDoc.getPageCount()).toBe(2);
  });

  it('throws WRONG_PASSWORD when unlocking with an incorrect password', async () => {
    const pdf = await createSamplePdf(['Secret']);
    const protectedBytes = await protectPdf(pdf, { userPassword: 'correct-password' });

    await expect(unlockPdf(protectedBytes, 'wrong-password')).rejects.toMatchObject({
      code: 'WRONG_PASSWORD',
    });
  });

  it('throws PASSWORD_REQUIRED when password is empty', async () => {
    const pdf = await createSamplePdf(['Page']);
    await expect(protectPdf(pdf, { userPassword: '   ' })).rejects.toBeInstanceOf(PdfToolkitError);
    await expect(unlockPdf(pdf, '')).rejects.toBeInstanceOf(PdfToolkitError);
  });
});
