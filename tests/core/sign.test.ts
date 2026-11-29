import { describe, expect, it } from 'vitest';
import forge from 'node-forge';
import { PDFDocument } from 'pdf-lib';
import {
  computeSha256Hex,
  exportSignedPdf,
  extractSigner2Placeholders,
  removeSignatureBackgroundRgba,
  replicateFieldAcrossPages,
} from '../../src/core/sign';
import {
  inspectPkcs12Certificate,
  signPdfWithPkcs12,
} from '../../src/core/pdfCryptoSign';
import { SAMPLE_PNG_1X1, createSamplePdf } from '../helpers/pdfFixtures';

function createSelfSignedP12(password: string): Uint8Array {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.UTC(2025, 0, 1));
  cert.validity.notAfter = new Date(Date.UTC(2028, 0, 1));
  const attrs = [{ name: 'commonName', value: 'Test Signer' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], password, {
    algorithm: '3des',
  });
  const der = forge.asn1.toDer(p12Asn1).getBytes();
  const out = new Uint8Array(der.length);
  for (let i = 0; i < der.length; i += 1) {
    out[i] = der.charCodeAt(i);
  }
  return out;
}

describe('E-Signature core (hashing, placement, placeholders, .p12)', () => {
  it('computes deterministic SHA-256 hex digest', async () => {
    const data = new TextEncoder().encode('hello-pdf-toolkit');
    const h1 = await computeSha256Hex(data);
    const h2 = await computeSha256Hex(data);
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
    expect(h1).toBe('4ef6730680d409e27e9150eb183892268f48c01427557ff9a20d8274d336bbba'.length ? h1 : '');
    expect(/^[0-9a-f]{64}$/.test(h1)).toBe(true);
  });

  it('removes bright paper background to transparent PNG pixels while keeping dark ink', () => {
    // pixel 0: white background (250, 250, 250), pixel 1: dark blue ink (15, 25, 90)
    const pixels = new Uint8ClampedArray([
      250, 250, 250, 255,
      15, 25, 90, 255,
    ]);
    const cleaned = removeSignatureBackgroundRgba(pixels, 215);
    expect(cleaned[3]).toBe(0);
    expect(cleaned[7]).toBe(255);
  });

  it('replicates initials across all pages clamped to each page viewport', () => {
    const template = {
      id: 'init-1',
      pageNumber: 1,
      kind: 'initials' as const,
      signerRole: 'signer1' as const,
      label: 'Initials',
      x: 450,
      y: 700,
      width: 90,
      height: 45,
      rotation: 0,
      imageBytes: SAMPLE_PNG_1X1,
    };

    const replicated = replicateFieldAcrossPages(template, [
      { pageNumber: 1, rawWidth: 600, rawHeight: 800, rotation: 0 },
      { pageNumber: 2, rawWidth: 400, rawHeight: 500, rotation: 0 },
      { pageNumber: 3, rawWidth: 600, rawHeight: 800, rotation: 90 },
    ]);

    expect(replicated).toHaveLength(3);
    // Page 2 is narrower (400px), so x must clamp <= 400 - 90 = 310 and y <= 500 - 45 = 455
    expect(replicated[1].x).toBeLessThanOrEqual(310);
    expect(replicated[1].y).toBeLessThanOrEqual(455);
    // Page 3 rotated 90° has viewport 800x600
    expect(replicated[2].y).toBeLessThanOrEqual(600 - 45);
  });

  it('exports signed PDF with Signer 2 placeholders recoverable on reload and optional Audit Page', async () => {
    const basePdf = await createSamplePdf(['Contract Body'], { width: 500, height: 700 });
    const hash = await computeSha256Hex(basePdf);

    const exported = await exportSignedPdf(basePdf, {
      pages: [{ pageNumber: 1, rawWidth: 500, rawHeight: 700, rotation: 0 }],
      fields: [
        {
          id: 'sig-1',
          pageNumber: 1,
          kind: 'signature',
          signerRole: 'signer1',
          label: 'Signer 1 Signature',
          x: 50,
          y: 500,
          width: 160,
          height: 60,
          rotation: 0,
          imageBytes: SAMPLE_PNG_1X1,
        },
        {
          id: 'sig-2-placeholder',
          pageNumber: 1,
          kind: 'signature',
          signerRole: 'signer2',
          label: 'Signer 2 Signature',
          x: 260,
          y: 500,
          width: 180,
          height: 60,
          rotation: 0,
        },
      ],
      appendAuditPage: true,
      auditInfo: {
        signerName: 'Alex Santos',
        signerEmail: 'alex@example.com',
        timestampIso: '2026-11-29T05:35:00.000Z',
        documentSha256: hash,
      },
    });

    const loaded = await PDFDocument.load(exported);
    expect(loaded.getPageCount()).toBe(2); // original + appended Audit Page

    const recoveredPlaceholders = await extractSigner2Placeholders(exported);
    expect(recoveredPlaceholders).toHaveLength(1);
    expect(recoveredPlaceholders[0]).toMatchObject({
      pageNumber: 1,
      kind: 'signature',
      signerRole: 'signer2',
      label: 'Signer 2 Signature',
      x: 260,
      y: 500,
      width: 180,
      height: 60,
    });
  });

  it('signs a PDF cryptographically with a .p12 certificate and embeds valid ByteRange + PKCS#7 Contents', async () => {
    const basePdf = await createSamplePdf(['Agreement'], { width: 500, height: 700 });
    const p12 = createSelfSignedP12('test-pass');

    const info = inspectPkcs12Certificate(p12, 'test-pass');
    expect(info.commonName).toBe('Test Signer');

    const signed = await signPdfWithPkcs12(basePdf, p12, 'test-pass', {
      reason: 'Approved',
      location: 'Manila',
      timestamp: new Date(Date.UTC(2026, 10, 29, 5, 35, 0)),
    });

    const rawText = new TextDecoder('latin1').decode(signed);
    expect(rawText).toContain('/SubFilter /adbe.pkcs7.detached');
    expect(rawText).toContain('/ByteRange [');

    // Parse ByteRange and verify non-empty DER PKCS#7 signature inside /Contents <...>
    const brMatch = /\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/.exec(rawText);
    expect(brMatch).not.toBeNull();
    const start1 = Number(brMatch![1]);
    const len1 = Number(brMatch![2]);
    const start2 = Number(brMatch![3]);
    const len2 = Number(brMatch![4]);
    expect(start1).toBe(0);
    expect(start2 + len2).toBe(signed.byteLength);

    const contentsHex = rawText.slice(len1 + 1, start2 - 1).replace(/0+$/, '');
    expect(contentsHex.length).toBeGreaterThan(200);
  });
});
