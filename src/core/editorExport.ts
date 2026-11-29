import fontkit from '@pdf-lib/fontkit';
import {
  LineCapStyle,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFFont,
  PDFPage,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';
import type { RGB } from 'pdf-lib';
import {
  normalizeRotation,
  viewportPointToPdfPoint,
} from './coords';
import type {
  EditorExportOptions,
  EditorFontAssets,
  EditorFontFamily,
  EditorObject,
  PdfPageGeometry,
  ShapeObject,
  TextBoxObject,
} from './editorTypes';
import { applyDeterministicMetadata, loadPdfDocument } from './pdfLoader';
import type { ProgressCallback } from './types';

export function hexToRgb(hex: string, fallback = '#000000'): RGB {
  const raw = (hex || fallback).trim().replace(/^#/, '');
  const normalized =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw.padEnd(6, '0').slice(0, 6);

  const num = Number.parseInt(normalized, 16);
  if (Number.isNaN(num)) {
    return rgb(0, 0, 0);
  }
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return rgb(r, g, b);
}

class FontCache {
  private readonly cache = new Map<string, PDFFont>();
  private readonly doc: PDFDocument;
  private readonly assets?: EditorFontAssets;
  private fontkitRegistered = false;

  constructor(doc: PDFDocument, assets?: EditorFontAssets) {
    this.doc = doc;
    this.assets = assets;
  }

  async getFont(family: EditorFontFamily, bold: boolean, italic: boolean): Promise<PDFFont> {
    const key = `${family}:${bold ? 'b' : 'n'}:${italic ? 'i' : 'n'}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    let font: PDFFont;

    if (family === 'NotoSans') {
      const bytes =
        bold && italic
          ? this.assets?.notoBoldItalic ?? this.assets?.notoBold ?? this.assets?.notoRegular
          : bold
            ? this.assets?.notoBold ?? this.assets?.notoRegular
            : italic
              ? this.assets?.notoItalic ?? this.assets?.notoRegular
              : this.assets?.notoRegular;

      if (bytes && bytes.byteLength > 0) {
        if (!this.fontkitRegistered) {
          this.doc.registerFontkit(fontkit);
          this.fontkitRegistered = true;
        }
        font = await this.doc.embedFont(bytes, { subset: true });
        this.cache.set(key, font);
        return font;
      }
    }

    const stdName = this.resolveStandardFont(family === 'NotoSans' ? 'Helvetica' : family, bold, italic);
    font = await this.doc.embedFont(stdName);
    this.cache.set(key, font);
    return font;
  }

  private resolveStandardFont(
    family: Exclude<EditorFontFamily, 'NotoSans'>,
    bold: boolean,
    italic: boolean,
  ): StandardFonts {
    if (family === 'TimesRoman') {
      if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
      if (bold) return StandardFonts.TimesRomanBold;
      if (italic) return StandardFonts.TimesRomanItalic;
      return StandardFonts.TimesRoman;
    }
    if (family === 'Courier') {
      if (bold && italic) return StandardFonts.CourierBoldOblique;
      if (bold) return StandardFonts.CourierBold;
      if (italic) return StandardFonts.CourierOblique;
      return StandardFonts.Courier;
    }
    if (bold && italic) return StandardFonts.HelveticaBoldOblique;
    if (bold) return StandardFonts.HelveticaBold;
    if (italic) return StandardFonts.HelveticaOblique;
    return StandardFonts.Helvetica;
  }
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  const safeMaxWidth = Math.max(12, maxWidth);

  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      let width = 0;
      try {
        width = font.widthOfTextAtSize(candidate, fontSize);
      } catch {
        width = candidate.length * fontSize * 0.55;
      }
      if (width <= safeMaxWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) {
      lines.push(current);
    }
  }

  return lines;
}

function rotateVectorForPage(
  dx: number,
  dy: number,
  pageRotation: number,
): { rx: number; ry: number } {
  const rot = normalizeRotation(pageRotation);
  switch (rot) {
    case 0:
      return { rx: dx, ry: -dy };
    case 90:
      return { rx: dy, ry: dx };
    case 180:
      return { rx: -dx, ry: dy };
    case 270:
      return { rx: -dy, ry: -dx };
  }
}

function getEffectiveTextAngle(pageRotation: number, objectRotation: number): number {
  return (((pageRotation - objectRotation) % 360) + 360) % 360;
}

async function drawTextBox(
  page: PDFPage,
  obj: TextBoxObject,
  geom: PdfPageGeometry,
  fonts: FontCache,
): Promise<void> {
  const angle = getEffectiveTextAngle(geom.rotation, obj.rotation);

  if (obj.backgroundColor) {
    const origin = viewportPointToPdfPoint({ x: obj.x, y: obj.y + obj.height }, geom);
    page.drawRectangle({
      x: origin.x,
      y: origin.y,
      width: obj.width,
      height: obj.height,
      color: hexToRgb(obj.backgroundColor, '#ffffff'),
      opacity: obj.opacity,
      rotate: degrees(angle),
    });
  }

  if (!obj.text.trim()) return;

  const font = await fonts.getFont(obj.fontFamily, obj.bold, obj.italic);
  const lines = wrapTextLines(obj.text, font, obj.fontSize, obj.width - 4);
  const lineHeight = obj.fontSize * 1.25;
  const color = hexToRgb(obj.color, '#000000');

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;

    let textWidth = 0;
    try {
      textWidth = font.widthOfTextAtSize(line, obj.fontSize);
    } catch {
      textWidth = line.length * obj.fontSize * 0.5;
    }

    let offsetX = 2;
    if (obj.align === 'center') {
      offsetX = Math.max(0, (obj.width - textWidth) / 2);
    } else if (obj.align === 'right') {
      offsetX = Math.max(0, obj.width - textWidth - 2);
    }

    const baselineVy = obj.y + obj.fontSize + i * lineHeight;
    const anchor = viewportPointToPdfPoint({ x: obj.x + offsetX, y: baselineVy }, geom);

    try {
      page.drawText(line, {
        x: anchor.x,
        y: anchor.y,
        size: obj.fontSize,
        font,
        color,
        opacity: obj.opacity,
        rotate: degrees(angle),
      });
    } catch {
      // Fallback to ASCII-safe replacement if a standard PDF font received non-WinAnsi characters
      const asciiSafe = line.replace(/[^\x20-\x7E]/g, '?');
      page.drawText(asciiSafe, {
        x: anchor.x,
        y: anchor.y,
        size: obj.fontSize,
        font,
        color,
        opacity: obj.opacity,
        rotate: degrees(angle),
      });
    }
  }
}

function drawShape(page: PDFPage, obj: ShapeObject, geom: PdfPageGeometry): void {
  const angle = getEffectiveTextAngle(geom.rotation, obj.rotation);
  const strokeColor = hexToRgb(obj.stroke, '#2563eb');
  const fillColor = obj.fill ? hexToRgb(obj.fill) : undefined;

  if (obj.shapeType === 'line' || obj.shapeType === 'arrow') {
    const [x1, y1, x2, y2] = obj.points ?? [0, 0, obj.width, obj.height];
    const p1 = viewportPointToPdfPoint({ x: obj.x + x1, y: obj.y + y1 }, geom);
    const p2 = viewportPointToPdfPoint({ x: obj.x + x2, y: obj.y + y2 }, geom);

    page.drawLine({
      start: p1,
      end: p2,
      thickness: obj.strokeWidth,
      color: strokeColor,
      opacity: obj.opacity,
      lineCap: LineCapStyle.Round,
    });

    if (obj.shapeType === 'arrow') {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len > 2) {
        const ux = dx / len;
        const uy = dy / len;
        const headLen = Math.max(8, obj.strokeWidth * 4);
        const wing = headLen * 0.55;

        const leftPt = viewportPointToPdfPoint(
          {
            x: obj.x + x2 - ux * headLen + uy * wing,
            y: obj.y + y2 - uy * headLen - ux * wing,
          },
          geom,
        );
        const rightPt = viewportPointToPdfPoint(
          {
            x: obj.x + x2 - ux * headLen - uy * wing,
            y: obj.y + y2 - uy * headLen + ux * wing,
          },
          geom,
        );

        page.drawLine({
          start: p2,
          end: leftPt,
          thickness: obj.strokeWidth,
          color: strokeColor,
          opacity: obj.opacity,
          lineCap: LineCapStyle.Round,
        });
        page.drawLine({
          start: p2,
          end: rightPt,
          thickness: obj.strokeWidth,
          color: strokeColor,
          opacity: obj.opacity,
          lineCap: LineCapStyle.Round,
        });
      }
    }
    return;
  }

  if (obj.shapeType === 'underline' || obj.shapeType === 'strikethrough') {
    const vy = obj.shapeType === 'underline' ? obj.y + obj.height : obj.y + obj.height / 2;
    const p1 = viewportPointToPdfPoint({ x: obj.x, y: vy }, geom);
    const p2 = viewportPointToPdfPoint({ x: obj.x + obj.width, y: vy }, geom);
    page.drawLine({
      start: p1,
      end: p2,
      thickness: Math.max(1.5, obj.strokeWidth),
      color: strokeColor,
      opacity: obj.opacity,
      lineCap: LineCapStyle.Round,
    });
    return;
  }

  if (obj.shapeType === 'highlight') {
    const origin = viewportPointToPdfPoint({ x: obj.x, y: obj.y + obj.height }, geom);
    page.drawRectangle({
      x: origin.x,
      y: origin.y,
      width: obj.width,
      height: obj.height,
      color: fillColor ?? strokeColor,
      opacity: obj.opacity,
      rotate: degrees(angle),
    });
    return;
  }

  if (obj.shapeType === 'ellipse') {
    const center = viewportPointToPdfPoint(
      { x: obj.x + obj.width / 2, y: obj.y + obj.height / 2 },
      geom,
    );
    const { rx, ry } = rotateVectorForPage(obj.width / 2, obj.height / 2, geom.rotation);
    page.drawEllipse({
      x: center.x,
      y: center.y,
      xScale: Math.abs(rx),
      yScale: Math.abs(ry),
      borderColor: strokeColor,
      borderWidth: obj.strokeWidth,
      color: fillColor,
      opacity: fillColor ? obj.opacity : undefined,
      borderOpacity: obj.opacity,
    });
    return;
  }

  // Default rect
  const origin = viewportPointToPdfPoint({ x: obj.x, y: obj.y + obj.height }, geom);
  page.drawRectangle({
    x: origin.x,
    y: origin.y,
    width: obj.width,
    height: obj.height,
    borderColor: strokeColor,
    borderWidth: obj.strokeWidth,
    color: fillColor,
    opacity: fillColor ? obj.opacity : undefined,
    borderOpacity: obj.opacity,
    rotate: degrees(angle),
  });
}

function drawFreehandPath(
  page: PDFPage,
  points: number[],
  strokeHex: string,
  strokeWidth: number,
  opacity: number,
  geom: PdfPageGeometry,
): void {
  if (points.length < 4) return;
  const color = hexToRgb(strokeHex, '#111827');

  for (let i = 0; i <= points.length - 4; i += 2) {
    const start = viewportPointToPdfPoint({ x: points[i], y: points[i + 1] }, geom);
    const end = viewportPointToPdfPoint({ x: points[i + 2], y: points[i + 3] }, geom);
    page.drawLine({
      start,
      end,
      thickness: strokeWidth,
      color,
      opacity,
      lineCap: LineCapStyle.Round,
    });
  }
}

function applyAcroFormValues(
  doc: PDFDocument,
  formValues: Record<string, string | boolean>,
  flattenForm: boolean,
): void {
  let form;
  try {
    form = doc.getForm();
  } catch {
    return;
  }

  const fields = form.getFields();
  if (fields.length === 0) return;

  for (const field of fields) {
    const name = field.getName();
    if (!(name in formValues)) continue;
    const value = formValues[name];

    if (field instanceof PDFTextField) {
      field.setText(String(value ?? ''));
    } else if (field instanceof PDFCheckBox) {
      if (Boolean(value)) {
        field.check();
      } else {
        field.uncheck();
      }
    } else if (field instanceof PDFDropdown) {
      const str = String(value ?? '');
      if (str) field.select(str);
    } else if (field instanceof PDFRadioGroup) {
      const str = String(value ?? '');
      if (str) field.select(str);
    }
  }

  if (flattenForm) {
    form.flatten();
  }
}

export async function exportEditedPdf(
  sourceBytes: Uint8Array,
  options: EditorExportOptions,
  onProgress?: ProgressCallback,
  fileName = 'edited.pdf',
): Promise<Uint8Array> {
  onProgress?.({ percent: 5, current: 0, total: 100, stage: 'Loading PDF...' });
  const doc = await loadPdfDocument(sourceBytes, fileName);
  applyDeterministicMetadata(doc);

  // 1. Apply AcroForm values & optional flatten before page replacement
  applyAcroFormValues(doc, options.formValues, options.flattenForm);

  // 2. Replace any pages with permanent redactions using rasterized PNG images
  const redactedPages = options.redactedPages ?? [];
  for (let i = 0; i < redactedPages.length; i += 1) {
    const redacted = redactedPages[i];
    const pageIndex = redacted.pageNumber - 1;
    if (pageIndex < 0 || pageIndex >= doc.getPageCount()) continue;

    onProgress?.({
      percent: 15 + Math.round(((i + 1) / Math.max(1, redactedPages.length)) * 25),
      current: i + 1,
      total: redactedPages.length,
      stage: `Applying permanent redactions on page ${redacted.pageNumber}...`,
    });

    const embeddedPng = await doc.embedPng(redacted.pngBytes);
    doc.removePage(pageIndex);
    const replacement = doc.insertPage(pageIndex, [redacted.rawWidth, redacted.rawHeight]);
    replacement.setRotation(degrees(redacted.rotation));
    replacement.drawImage(embeddedPng, {
      x: 0,
      y: 0,
      width: redacted.rawWidth,
      height: redacted.rawHeight,
    });
  }

  // 3. Burn non-redaction overlay objects onto pages
  const fonts = new FontCache(doc, options.fontAssets);
  const objectsByPage = new Map<number, EditorObject[]>();
  for (const obj of options.objects) {
    if (obj.kind === 'redact') continue; // already permanently burned via rasterized replacement
    const list = objectsByPage.get(obj.pageNumber) ?? [];
    list.push(obj);
    objectsByPage.set(obj.pageNumber, list);
  }

  const pageCount = doc.getPageCount();
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    const pageObjects = objectsByPage.get(pageNumber);
    if (!pageObjects || pageObjects.length === 0) continue;

    onProgress?.({
      percent: 45 + Math.round((pageNumber / pageCount) * 45),
      current: pageNumber,
      total: pageCount,
      stage: `Burning edits onto page ${pageNumber} of ${pageCount}...`,
    });

    const page = doc.getPage(pageNumber - 1);
    const { width: rawWidth, height: rawHeight } = page.getSize();
    const geom: PdfPageGeometry = {
      pageNumber,
      rawWidth,
      rawHeight,
      rotation: normalizeRotation(page.getRotation().angle),
    };

    for (const obj of pageObjects) {
      if (obj.kind === 'text') {
        await drawTextBox(page, obj, geom, fonts);
      } else if (obj.kind === 'shape') {
        drawShape(page, obj, geom);
      } else if (obj.kind === 'path') {
        drawFreehandPath(page, obj.points, obj.stroke, obj.strokeWidth, obj.opacity, geom);
      } else if (obj.kind === 'image') {
        const embeddedImg =
          obj.mimeType === 'image/png'
            ? await doc.embedPng(obj.imageBytes)
            : await doc.embedJpg(obj.imageBytes);
        const angle = getEffectiveTextAngle(geom.rotation, obj.rotation);
        const origin = viewportPointToPdfPoint({ x: obj.x, y: obj.y + obj.height }, geom);
        page.drawImage(embeddedImg, {
          x: origin.x,
          y: origin.y,
          width: obj.width,
          height: obj.height,
          opacity: obj.opacity,
          rotate: degrees(angle),
        });
      }
    }
  }

  onProgress?.({ percent: 95, current: pageCount, total: pageCount, stage: 'Saving edited PDF...' });
  const saved = await doc.save({ useObjectStreams: true });
  onProgress?.({ percent: 100, current: pageCount, total: pageCount, stage: 'Done' });
  return saved;
}
