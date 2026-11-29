import fontkit from '@pdf-lib/fontkit';
import { StandardFonts, degrees, rgb } from 'pdf-lib';
import { getEffectiveViewportSize, normalizeRotation, viewportPointToPdfPoint } from './coords';
import type { PdfPageGeometry } from './editorTypes';
import { applyDeterministicMetadata, loadPdfDocument } from './pdfLoader';
import type { PlacedSignField, SignExportOptions } from './signTypes';
import type { ProgressCallback } from './types';

const PLACEHOLDER_MARKER_PREFIX = 'PDF_TOOLKIT_SIGN2_PLACEHOLDERS:';

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const safeCopy = new Uint8Array(bytes);
  const digestBuffer = await crypto.subtle.digest('SHA-256', safeCopy);
  const view = new Uint8Array(digestBuffer);
  return Array.from(view)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function removeSignatureBackgroundRgba(
  source: Uint8ClampedArray,
  luminanceThreshold = 215,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(source.length);
  const featherRange = 25;
  const lowCut = Math.max(0, luminanceThreshold - featherRange);

  for (let i = 0; i < source.length; i += 4) {
    const r = source[i];
    const g = source[i + 1];
    const b = source[i + 2];
    const a = source[i + 3];

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);

    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;

    if (a === 0 || (lum >= luminanceThreshold && chroma < 45)) {
      out[i + 3] = 0;
    } else if (lum > lowCut && chroma < 45) {
      const ratio = 1 - (lum - lowCut) / Math.max(1, luminanceThreshold - lowCut);
      out[i + 3] = Math.round(a * Math.max(0, Math.min(1, ratio)));
    } else {
      out[i + 3] = a;
    }
  }

  return out;
}

export function replicateFieldAcrossPages(
  template: PlacedSignField,
  pages: PdfPageGeometry[],
): PlacedSignField[] {
  return pages.map((page) => {
    const vp = getEffectiveViewportSize(page);
    const clampedW = Math.min(template.width, vp.width);
    const clampedH = Math.min(template.height, vp.height);
    const x = Math.max(0, Math.min(vp.width - clampedW, template.x));
    const y = Math.max(0, Math.min(vp.height - clampedH, template.y));
    return {
      ...template,
      id: page.pageNumber === template.pageNumber ? template.id : `${template.id}-p${page.pageNumber}`,
      pageNumber: page.pageNumber,
      x,
      y,
      width: clampedW,
      height: clampedH,
    };
  });
}

function getEffectiveFieldAngle(pageRotation: number, fieldRotation: number): number {
  return (((pageRotation - fieldRotation) % 360) + 360) % 360;
}

export async function exportSignedPdf(
  sourceBytes: Uint8Array,
  options: SignExportOptions,
  onProgress?: ProgressCallback,
  fileName = 'signed.pdf',
): Promise<Uint8Array> {
  onProgress?.({ percent: 10, current: 0, total: 100, stage: 'Loading PDF...' });
  const doc = await loadPdfDocument(sourceBytes, fileName);
  applyDeterministicMetadata(doc);

  let font;
  if (options.notoFontBytes && options.notoFontBytes.byteLength > 0) {
    doc.registerFontkit(fontkit);
    font = await doc.embedFont(options.notoFontBytes, { subset: true });
  } else {
    font = await doc.embedFont(StandardFonts.Helvetica);
  }
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  const pendingPlaceholders: PlacedSignField[] = [];
  const totalFields = options.fields.length;

  for (let i = 0; i < totalFields; i += 1) {
    const field = options.fields[i];
    onProgress?.({
      percent: 15 + Math.round(((i + 1) / Math.max(1, totalFields)) * 65),
      current: i + 1,
      total: totalFields,
      stage: `Applying field ${i + 1} of ${totalFields}...`,
    });

    const pageIndex = field.pageNumber - 1;
    if (pageIndex < 0 || pageIndex >= doc.getPageCount()) continue;
    const page = doc.getPage(pageIndex);
    const { width: rawWidth, height: rawHeight } = page.getSize();
    const geom: PdfPageGeometry = {
      pageNumber: field.pageNumber,
      rawWidth,
      rawHeight,
      rotation: normalizeRotation(page.getRotation().angle),
    };
    const angle = getEffectiveFieldAngle(geom.rotation, field.rotation);

    if (field.signerRole === 'signer2' && !field.completed) {
      // Draw clean dashed placeholder box for Signer 2 and persist descriptor for round-trip
      const origin = viewportPointToPdfPoint({ x: field.x, y: field.y + field.height }, geom);
      page.drawRectangle({
        x: origin.x,
        y: origin.y,
        width: field.width,
        height: field.height,
        borderColor: rgb(0.15, 0.39, 0.92),
        borderWidth: 1.25,
        borderDashArray: [4, 3],
        color: rgb(0.94, 0.96, 1),
        opacity: 0.55,
        rotate: degrees(angle),
      });

      const labelPos = viewportPointToPdfPoint({ x: field.x + 6, y: field.y + 15 }, geom);
      page.drawText(`${field.label} (${field.kind})`, {
        x: labelPos.x,
        y: labelPos.y,
        size: 9,
        font: boldFont,
        color: rgb(0.15, 0.39, 0.92),
        rotate: degrees(angle),
      });

      pendingPlaceholders.push({
        id: field.id,
        pageNumber: field.pageNumber,
        kind: field.kind,
        signerRole: 'signer2',
        label: field.label,
        x: field.x,
        y: field.y,
        width: field.width,
        height: field.height,
        rotation: field.rotation,
      });
      continue;
    }

    if ((field.kind === 'signature' || field.kind === 'initials') && field.imageBytes) {
      const embedded = await doc.embedPng(field.imageBytes);
      const origin = viewportPointToPdfPoint({ x: field.x, y: field.y + field.height }, geom);
      page.drawImage(embedded, {
        x: origin.x,
        y: origin.y,
        width: field.width,
        height: field.height,
        rotate: degrees(angle),
      });
    } else if (field.kind === 'checkbox') {
      const origin = viewportPointToPdfPoint({ x: field.x, y: field.y + field.height }, geom);
      page.drawRectangle({
        x: origin.x,
        y: origin.y,
        width: field.width,
        height: field.height,
        borderColor: rgb(0.1, 0.1, 0.1),
        borderWidth: 1.5,
        rotate: degrees(angle),
      });
      if (field.checked) {
        const markPos = viewportPointToPdfPoint(
          { x: field.x + field.width * 0.2, y: field.y + field.height * 0.78 },
          geom,
        );
        page.drawText('X', {
          x: markPos.x,
          y: markPos.y,
          size: Math.max(10, field.height * 0.72),
          font: boldFont,
          color: rgb(0.08, 0.45, 0.25),
          rotate: degrees(angle),
        });
      }
    } else if (field.textValue) {
      const textPos = viewportPointToPdfPoint(
        { x: field.x + 2, y: field.y + Math.min(field.height * 0.75, 16) },
        geom,
      );
      const size = Math.max(9, Math.min(20, field.height * 0.6));
      try {
        page.drawText(field.textValue, {
          x: textPos.x,
          y: textPos.y,
          size,
          font,
          color: rgb(0.08, 0.08, 0.12),
          rotate: degrees(angle),
        });
      } catch {
        page.drawText(field.textValue.replace(/[^\x20-\x7E]/g, '?'), {
          x: textPos.x,
          y: textPos.y,
          size,
          font,
          color: rgb(0.08, 0.08, 0.12),
          rotate: degrees(angle),
        });
      }
    }
  }

  // Persist pending Signer 2 placeholders in PDF Keywords metadata for zero-server round-trip
  if (pendingPlaceholders.length > 0) {
    doc.setKeywords([`${PLACEHOLDER_MARKER_PREFIX}${JSON.stringify(pendingPlaceholders)}`]);
  } else {
    doc.setKeywords([]);
  }

  // Optional Audit Page
  if (options.appendAuditPage && options.auditInfo) {
    onProgress?.({ percent: 88, current: totalFields, total: totalFields, stage: 'Appending audit page...' });
    const auditPage = doc.addPage([595.28, 841.89]);
    let y = 780;
    const drawLine = (text: string, size = 11, bold = false, color = rgb(0.15, 0.18, 0.22)) => {
      auditPage.drawText(text, {
        x: 54,
        y,
        size,
        font: bold ? boldFont : font,
        color,
      });
      y -= size * 1.7;
    };

    drawLine('Electronic Signature Audit Record', 18, true, rgb(0.07, 0.16, 0.38));
    y -= 6;
    drawLine(
      'Notice: Simple Electronic Signature — not a certified cryptographic digital signature.',
      10,
      true,
      rgb(0.65, 0.25, 0.05),
    );
    y -= 10;
    drawLine(`Signer Name: ${options.auditInfo.signerName || 'Unspecified'}`, 11);
    if (options.auditInfo.signerEmail) {
      drawLine(`Signer Email: ${options.auditInfo.signerEmail}`, 11);
    }
    drawLine(`Timestamp (UTC): ${options.auditInfo.timestampIso}`, 11);
    drawLine(`Source Document SHA-256:`, 11, true);
    drawLine(options.auditInfo.documentSha256, 9);
    y -= 6;
    drawLine(
      `Placed Fields: ${options.fields.filter((f) => f.signerRole === 'signer1' || f.completed).length} signed, ${pendingPlaceholders.length} awaiting Signer 2`,
      11,
    );
  }

  onProgress?.({ percent: 96, current: totalFields, total: totalFields, stage: 'Saving signed PDF...' });
  const saved = await doc.save({ useObjectStreams: true });
  onProgress?.({ percent: 100, current: totalFields, total: totalFields, stage: 'Done' });
  return saved;
}

export async function extractSigner2Placeholders(bytes: Uint8Array): Promise<PlacedSignField[]> {
  try {
    const doc = await loadPdfDocument(bytes, 'signed.pdf');
    const keywords = doc.getKeywords() ?? '';
    const idx = keywords.indexOf(PLACEHOLDER_MARKER_PREFIX);
    if (idx === -1) return [];
    const jsonStr = keywords.slice(idx + PLACEHOLDER_MARKER_PREFIX.length).trim();
    const parsed = JSON.parse(jsonStr) as PlacedSignField[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
