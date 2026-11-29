import forge from 'node-forge';
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFNumber,
  PDFString,
} from 'pdf-lib';
import { PdfToolkitError } from './errors';
import { loadPdfDocument } from './pdfLoader';
import type { Pkcs12CertificateSummary } from './signTypes';

const SIGNATURE_HEX_CAPACITY = 16384; // 8192 bytes DER capacity
const BYTERANGE_PLACEHOLDER_NUM = 1000000001;

function extractPkcs12Credentials(p12Bytes: Uint8Array, password: string) {
  try {
    let binary = '';
    for (let i = 0; i < p12Bytes.length; i += 1) {
      binary += String.fromCharCode(p12Bytes[i]);
    }
    const p12Asn1 = forge.asn1.fromDer(binary);
    const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password);

    const keyBags = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] ?? p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag];

    const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag];

    const privateKey = keyBags?.[0]?.key as forge.pki.rsa.PrivateKey | undefined;
    const certs = (certBags ?? [])
      .map((b) => b.cert)
      .filter((c): c is forge.pki.Certificate => Boolean(c));

    if (!privateKey || certs.length === 0) {
      throw new PdfToolkitError(
        'INVALID_INPUT',
        'The .p12/.pfx file does not contain both a private key and an X.509 certificate.',
      );
    }

    return { privateKey, cert: certs[0], chain: certs };
  } catch (error) {
    if (error instanceof PdfToolkitError) throw error;
    throw new PdfToolkitError(
      'WRONG_PASSWORD',
      'Could not unlock the .p12/.pfx certificate. Check the passphrase and file format.',
      error instanceof Error ? error.message : String(error),
    );
  }
}

export function inspectPkcs12Certificate(
  p12Bytes: Uint8Array,
  password: string,
): Pkcs12CertificateSummary {
  const { cert } = extractPkcs12Credentials(p12Bytes, password);
  const cnAttr = cert.subject.getField('CN');
  const issuerAttr = cert.issuer.getField('CN') ?? cert.issuer.getField('O');

  return {
    commonName: typeof cnAttr?.value === 'string' ? cnAttr.value : 'Unknown Subject',
    issuer: typeof issuerAttr?.value === 'string' ? issuerAttr.value : 'Self-Signed / Unknown Issuer',
    validFrom: cert.validity.notBefore.toISOString(),
    validTo: cert.validity.notAfter.toISOString(),
  };
}

function findAsciiSequence(haystack: Uint8Array, needle: string): number {
  const needleBytes = new TextEncoder().encode(needle);
  outer: for (let i = 0; i <= haystack.length - needleBytes.length; i += 1) {
    for (let j = 0; j < needleBytes.length; j += 1) {
      if (haystack[i + j] !== needleBytes[j]) continue outer;
    }
    return i;
  }
  return -1;
}

export async function signPdfWithPkcs12(
  pdfBytes: Uint8Array,
  p12Bytes: Uint8Array,
  password: string,
  options?: { reason?: string; location?: string; timestamp?: Date },
): Promise<Uint8Array> {
  const { privateKey, cert, chain } = extractPkcs12Credentials(p12Bytes, password);
  const doc: PDFDocument = await loadPdfDocument(pdfBytes, 'document.pdf');
  const page0 = doc.getPage(0);
  const context = doc.context;
  const signingTime = options?.timestamp ?? new Date();

  const byteRangeArray = PDFArray.withContext(context);
  byteRangeArray.push(PDFNumber.of(0));
  byteRangeArray.push(PDFNumber.of(BYTERANGE_PLACEHOLDER_NUM));
  byteRangeArray.push(PDFNumber.of(BYTERANGE_PLACEHOLDER_NUM + 1));
  byteRangeArray.push(PDFNumber.of(BYTERANGE_PLACEHOLDER_NUM + 2));

  const sigDict = context.obj({
    Type: PDFName.of('Sig'),
    Filter: PDFName.of('Adobe.PPKLite'),
    SubFilter: PDFName.of('adbe.pkcs7.detached'),
    ByteRange: byteRangeArray,
    Contents: PDFHexString.of('0'.repeat(SIGNATURE_HEX_CAPACITY)),
    Reason: PDFString.of(options?.reason || 'Cryptographically signed via PDF Toolkit'),
    Location: PDFString.of(options?.location || 'Client Browser'),
    M: PDFString.fromDate(signingTime),
  });
  const sigRef = context.register(sigDict);

  const widgetDict = context.obj({
    Type: PDFName.of('Annot'),
    Subtype: PDFName.of('Widget'),
    FT: PDFName.of('Sig'),
    Rect: [0, 0, 0, 0],
    V: sigRef,
    T: PDFString.of('PdfToolkitCryptoSig1'),
    F: 4,
    P: page0.ref,
  });
  const widgetRef = context.register(widgetDict);

  const existingAnnots = page0.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (existingAnnots) {
    existingAnnots.push(widgetRef);
  } else {
    page0.node.set(PDFName.of('Annots'), context.obj([widgetRef]));
  }

  let acroForm = doc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (!acroForm) {
    acroForm = context.obj({ Fields: [] });
    doc.catalog.set(PDFName.of('AcroForm'), acroForm);
  }
  const fields = acroForm.lookupMaybe(PDFName.of('Fields'), PDFArray) ?? context.obj([]);
  fields.push(widgetRef);
  acroForm.set(PDFName.of('Fields'), fields);
  acroForm.set(PDFName.of('SigFlags'), PDFNumber.of(3));

  const pdfWithPlaceholder = await doc.save({ useObjectStreams: false });

  // Locate /Contents <0000...> and /ByteRange [ 0 1000000001 1000000002 1000000003 ]
  const contentsNeedle = `<${'0'.repeat(SIGNATURE_HEX_CAPACITY)}>`;
  const contentsStart = findAsciiSequence(pdfWithPlaceholder, contentsNeedle);
  if (contentsStart === -1) {
    throw new PdfToolkitError('INVALID_INPUT', 'Could not locate signature placeholder in PDF.');
  }
  const contentsEnd = contentsStart + contentsNeedle.length;

  const placeholderBrPattern = `0 ${BYTERANGE_PLACEHOLDER_NUM} ${BYTERANGE_PLACEHOLDER_NUM + 1} ${BYTERANGE_PLACEHOLDER_NUM + 2}`;
  const brInnerStart = findAsciiSequence(pdfWithPlaceholder, placeholderBrPattern);
  if (brInnerStart === -1) {
    throw new PdfToolkitError('INVALID_INPUT', 'Could not locate ByteRange placeholder in PDF.');
  }

  const finalBrText = `0 ${contentsStart} ${contentsEnd} ${pdfWithPlaceholder.length - contentsEnd}`;
  if (finalBrText.length > placeholderBrPattern.length) {
    throw new PdfToolkitError('INVALID_INPUT', 'ByteRange string exceeded placeholder capacity.');
  }
  const paddedBrText = finalBrText.padEnd(placeholderBrPattern.length, ' ');
  const brBytes = new TextEncoder().encode(paddedBrText);
  pdfWithPlaceholder.set(brBytes, brInnerStart);

  // Build signed byte slices [0..contentsStart) + [contentsEnd..end)
  const slice1 = pdfWithPlaceholder.subarray(0, contentsStart);
  const slice2 = pdfWithPlaceholder.subarray(contentsEnd);
  const buffer = forge.util.createBuffer();
  for (let i = 0; i < slice1.length; i += 1) {
    buffer.putByte(slice1[i]);
  }
  for (let i = 0; i < slice2.length; i += 1) {
    buffer.putByte(slice2[i]);
  }

  const p7 = forge.pkcs7.createSignedData();
  p7.content = buffer;
  for (const c of chain) {
    p7.addCertificate(c);
  }
  p7.addSigner({
    key: privateKey,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: signingTime as unknown as string },
    ],
  });
  p7.sign({ detached: true });

  const derBytes = forge.asn1.toDer(p7.toAsn1()).getBytes();
  let hexSig = '';
  for (let i = 0; i < derBytes.length; i += 1) {
    hexSig += derBytes.charCodeAt(i).toString(16).padStart(2, '0');
  }

  if (hexSig.length > SIGNATURE_HEX_CAPACITY) {
    throw new PdfToolkitError('INVALID_INPUT', 'PKCS#7 signature exceeds allocated placeholder size.');
  }

  const paddedHex = hexSig.padEnd(SIGNATURE_HEX_CAPACITY, '0');
  const hexAscii = new TextEncoder().encode(paddedHex);
  // Write inside `<` and `>`
  pdfWithPlaceholder.set(hexAscii, contentsStart + 1);

  return pdfWithPlaceholder;
}
