import fontkit from '@pdf-lib/fontkit';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { PdfToolkitError } from './errors';
import type {
  OcrBBox,
  OcrPdfTextPlacement,
  OcrPreprocessOptions,
  OcrWord,
} from './ocrTypes';
import { applyDeterministicMetadata } from './pdfLoader';
import type { ProgressCallback } from './types';

const DETERMINISTIC_ZIP_DATE = new Date(Date.UTC(2025, 0, 1, 0, 0, 0));

export function computePdfPageSizeFromPixels(
  widthPx: number,
  heightPx: number,
  dpi = 300,
): { widthPts: number; heightPts: number } {
  const safeDpi = dpi > 0 ? dpi : 300;
  const scale = 72 / safeDpi;
  return {
    widthPts: Math.max(1, widthPx * scale),
    heightPts: Math.max(1, heightPx * scale),
  };
}

export function ocrWordBoxToPdfPlacement(
  bbox: OcrBBox,
  imageWidthPx: number,
  imageHeightPx: number,
  pageWidthPts: number,
  pageHeightPts: number,
): OcrPdfTextPlacement {
  const safeImgW = Math.max(1, imageWidthPx);
  const safeImgH = Math.max(1, imageHeightPx);
  const scaleX = pageWidthPts / safeImgW;
  const scaleY = pageHeightPts / safeImgH;

  const boxWidthPts = Math.max(1, (bbox.x1 - bbox.x0) * scaleX);
  const boxHeightPts = Math.max(1, (bbox.y1 - bbox.y0) * scaleY);
  const x = bbox.x0 * scaleX;
  const bottomY = pageHeightPts - bbox.y1 * scaleY;
  const y = bottomY + boxHeightPts * 0.15;
  const fontSize = Math.max(4, boxHeightPts * 0.85);

  return {
    x,
    y,
    width: boxWidthPts,
    height: boxHeightPts,
    fontSize,
  };
}

export function preprocessRgbaPixels(
  source: Uint8ClampedArray,
  options: Pick<OcrPreprocessOptions, 'grayscale' | 'contrast' | 'useThreshold' | 'threshold'>,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(source.length);
  const contrastClamped = Math.max(-100, Math.min(100, options.contrast));
  const factor =
    (259 * (contrastClamped + 255)) / (255 * (259 - contrastClamped));

  const applyContrast = (val: number): number => {
    if (contrastClamped === 0) return val;
    return Math.max(0, Math.min(255, Math.round(factor * (val - 128) + 128)));
  };

  for (let i = 0; i < source.length; i += 4) {
    let r = source[i];
    let g = source[i + 1];
    let b = source[i + 2];
    const a = source[i + 3];

    if (options.grayscale || options.useThreshold) {
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      const contrasted = applyContrast(lum);
      const finalVal = options.useThreshold
        ? contrasted >= options.threshold
          ? 255
          : 0
        : contrasted;
      r = finalVal;
      g = finalVal;
      b = finalVal;
    } else if (contrastClamped !== 0) {
      r = applyContrast(r);
      g = applyContrast(g);
      b = applyContrast(b);
    }

    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = a;
  }

  return out;
}

/**
 * Estimates dominant skew angle (degrees in [-10, +10]) via horizontal
 * projection-profile variance on a downscaled grayscale bitmap.
 */
export function estimateSkewAngleDeg(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): number {
  if (width < 16 || height < 16) return 0;

  const step = Math.max(1, Math.floor(Math.max(width, height) / 240));
  const sampleW = Math.floor(width / step);
  const sampleH = Math.floor(height / step);
  if (sampleW < 8 || sampleH < 8) return 0;

  const darkMask = new Uint8Array(sampleW * sampleH);
  for (let sy = 0; sy < sampleH; sy += 1) {
    for (let sx = 0; sx < sampleW; sx += 1) {
      const idx = (sy * step * width + sx * step) * 4;
      const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
      darkMask[sy * sampleW + sx] = lum < 170 ? 1 : 0;
    }
  }

  let bestAngle = 0;
  let bestScore = -1;
  const cx = sampleW / 2;
  const cy = sampleH / 2;

  for (let angle = -10; angle <= 10; angle += 1) {
    const rad = (angle * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const rowCounts = new Int32Array(sampleH);

    for (let y = 0; y < sampleH; y += 1) {
      for (let x = 0; x < sampleW; x += 1) {
        if (!darkMask[y * sampleW + x]) continue;
        const ry = Math.round(-(x - cx) * sin + (y - cy) * cos + cy);
        if (ry >= 0 && ry < sampleH) {
          rowCounts[ry] += 1;
        }
      }
    }

    let score = 0;
    for (let r = 0; r < sampleH; r += 1) {
      score += rowCounts[r] * rowCounts[r];
    }

    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }

  return bestAngle;
}

export function buildPlainTextDocument(
  pages: Array<{ pageNumber: number; text: string }>,
): string {
  if (pages.length === 0) return '';
  if (pages.length === 1) return pages[0].text.trim();
  return pages
    .map((p) => `--- Page ${p.pageNumber} ---\n${p.text.trim()}`)
    .join('\n\n');
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function buildDocxDocument(
  pages: Array<{ pageNumber: number; text: string }>,
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new PdfToolkitError('INVALID_INPUT', 'No OCR text available to export as DOCX.');
  }

  const paragraphsXml: string[] = [];
  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    if (i > 0) {
      paragraphsXml.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
    }
    const lines = page.text.split(/\r?\n/);
    for (const line of lines) {
      paragraphsXml.push(
        `<w:p><w:r><w:t xml:space="preserve">${escapeXml(line)}</w:t></w:r></w:p>`,
      );
    }
  }

  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${paragraphsXml.join('')}<w:sectPr/></w:body>` +
    '</w:document>';

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '</Types>';

  const relsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';

  const zip = new JSZip();
  zip.file('[Content_Types].xml', contentTypesXml, { date: DETERMINISTIC_ZIP_DATE });
  zip.file('_rels/.rels', relsXml, { date: DETERMINISTIC_ZIP_DATE });
  zip.file('word/document.xml', documentXml, { date: DETERMINISTIC_ZIP_DATE });

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export interface SearchablePdfPageInput {
  pageNumber: number;
  imageBytes: Uint8Array;
  imageMime: 'image/png' | 'image/jpeg';
  imageWidthPx: number;
  imageHeightPx: number;
  dpi: number;
  words: OcrWord[];
}

export async function buildSearchablePdf(
  pages: SearchablePdfPageInput[],
  notoFontBytes?: Uint8Array,
  onProgress?: ProgressCallback,
): Promise<Uint8Array> {
  if (pages.length === 0) {
    throw new PdfToolkitError('INVALID_INPUT', 'No OCR pages available to build searchable PDF.');
  }

  const doc = await PDFDocument.create();
  applyDeterministicMetadata(doc, 'Searchable OCR PDF');

  let font;
  if (notoFontBytes && notoFontBytes.byteLength > 0) {
    doc.registerFontkit(fontkit);
    font = await doc.embedFont(notoFontBytes, { subset: true });
  } else {
    font = await doc.embedFont(StandardFonts.Helvetica);
  }

  for (let i = 0; i < pages.length; i += 1) {
    const p = pages[i];
    onProgress?.({
      percent: Math.round(((i + 0.5) / pages.length) * 90),
      current: i + 1,
      total: pages.length,
      stage: `Embedding searchable text on page ${i + 1} of ${pages.length}...`,
    });

    const { widthPts, heightPts } = computePdfPageSizeFromPixels(
      p.imageWidthPx,
      p.imageHeightPx,
      p.dpi,
    );

    const embeddedImg =
      p.imageMime === 'image/png'
        ? await doc.embedPng(p.imageBytes)
        : await doc.embedJpg(p.imageBytes);

    const page = doc.addPage([widthPts, heightPts]);
    page.drawImage(embeddedImg, {
      x: 0,
      y: 0,
      width: widthPts,
      height: heightPts,
    });

    for (const word of p.words) {
      const text = word.text.trim();
      if (!text) continue;

      const placement = ocrWordBoxToPdfPlacement(
        word.bbox,
        p.imageWidthPx,
        p.imageHeightPx,
        widthPts,
        heightPts,
      );

      let fitFontSize = placement.fontSize;
      try {
        const measured = font.widthOfTextAtSize(text, fitFontSize);
        if (measured > placement.width && measured > 0) {
          fitFontSize = Math.max(4, fitFontSize * (placement.width / measured));
        }
        page.drawText(text, {
          x: placement.x,
          y: placement.y,
          size: fitFontSize,
          font,
          color: rgb(0, 0, 0),
          opacity: 0,
        });
      } catch {
        const asciiSafe = text.replace(/[^\x20-\x7E]/g, '?');
        page.drawText(asciiSafe, {
          x: placement.x,
          y: placement.y,
          size: fitFontSize,
          font,
          color: rgb(0, 0, 0),
          opacity: 0,
        });
      }
    }
  }

  onProgress?.({
    percent: 96,
    current: pages.length,
    total: pages.length,
    stage: 'Saving searchable PDF...',
  });

  const saved = await doc.save({ useObjectStreams: true });
  onProgress?.({
    percent: 100,
    current: pages.length,
    total: pages.length,
    stage: 'Done',
  });
  return saved;
}
