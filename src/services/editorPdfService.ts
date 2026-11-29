import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  PDFCheckBox,
  PDFDropdown,
  PDFRadioGroup,
  PDFTextField,
} from 'pdf-lib';
import {
  loadPdfDocument,
  normalizeRotation,
  pdfRectToViewportRect,
} from '../core';
import type {
  AcroFormFieldDescriptor,
  EditorFontAssets,
  EditorObject,
  PdfPageGeometry,
  ProgressCallback,
  Rect2D,
  RedactedPageRaster,
  RedactionObject,
} from '../core';
import { openPdfJsDocument } from './pdfRenderer';

export interface DetectedTextSpan {
  id: string;
  text: string;
  rect: Rect2D;
  fontSize: number;
}

let cachedFontAssets: EditorFontAssets | null = null;

async function fetchFontBytes(url: string): Promise<Uint8Array | undefined> {
  try {
    const res = await fetch(url);
    if (!res.ok) return undefined;
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    return undefined;
  }
}

export async function loadLocalNotoFontAssets(): Promise<EditorFontAssets> {
  if (cachedFontAssets) {
    return cachedFontAssets;
  }

  const [notoRegular, notoBold, notoItalic, notoBoldItalic] = await Promise.all([
    fetchFontBytes('/fonts/noto-sans/NotoSans_400Regular.ttf'),
    fetchFontBytes('/fonts/noto-sans/NotoSans_700Bold.ttf'),
    fetchFontBytes('/fonts/noto-sans/NotoSans_400Regular_Italic.ttf'),
    fetchFontBytes('/fonts/noto-sans/NotoSans_700Bold_Italic.ttf'),
  ]);

  cachedFontAssets = {
    notoRegular,
    notoBold,
    notoItalic,
    notoBoldItalic,
  };
  return cachedFontAssets;
}

export async function inspectPdfForEditor(
  bytes: Uint8Array,
  fileName: string,
): Promise<{
  pages: PdfPageGeometry[];
  formFields: AcroFormFieldDescriptor[];
}> {
  const { doc: pdfJsDoc, dispose } = await openPdfJsDocument(bytes, fileName);
  const pages: PdfPageGeometry[] = [];

  try {
    for (let pageNumber = 1; pageNumber <= pdfJsDoc.numPages; pageNumber += 1) {
      const page = await pdfJsDoc.getPage(pageNumber);
      const unrotated = page.getViewport({ scale: 1, rotation: 0 });
      pages.push({
        pageNumber,
        rawWidth: unrotated.width,
        rawHeight: unrotated.height,
        rotation: normalizeRotation(page.rotate),
      });
      page.cleanup();
    }
  } finally {
    await dispose();
  }

  const formFields: AcroFormFieldDescriptor[] = [];
  try {
    const pdfLibDoc = await loadPdfDocument(bytes, fileName);
    const pdfPages = pdfLibDoc.getPages();
    const pageRefToNumber = new Map<string, number>();
    pdfPages.forEach((p, idx) => {
      pageRefToNumber.set(p.ref.toString(), idx + 1);
    });

    const form = pdfLibDoc.getForm();
    for (const field of form.getFields()) {
      const name = field.getName();
      const widgets = field.acroField.getWidgets();
      const firstWidget = widgets[0];
      if (!firstWidget) continue;

      const pRef = firstWidget.P()?.toString();
      const pageNumber = (pRef ? pageRefToNumber.get(pRef) : undefined) ?? 1;
      const geom = pages[pageNumber - 1];
      if (!geom) continue;

      const rawRect = firstWidget.getRectangle();
      const viewportRect = pdfRectToViewportRect(
        {
          x: rawRect.x,
          y: rawRect.y,
          width: rawRect.width,
          height: rawRect.height,
        },
        geom,
      );

      if (field instanceof PDFTextField) {
        formFields.push({
          name,
          type: 'text',
          pageNumber,
          rect: viewportRect,
          value: field.getText() ?? '',
        });
      } else if (field instanceof PDFCheckBox) {
        formFields.push({
          name,
          type: 'checkbox',
          pageNumber,
          rect: viewportRect,
          value: field.isChecked(),
        });
      } else if (field instanceof PDFDropdown) {
        formFields.push({
          name,
          type: 'dropdown',
          pageNumber,
          rect: viewportRect,
          options: field.getOptions(),
          value: field.getSelected()[0] ?? '',
        });
      } else if (field instanceof PDFRadioGroup) {
        formFields.push({
          name,
          type: 'radio',
          pageNumber,
          rect: viewportRect,
          options: field.getOptions(),
          value: field.getSelected() ?? '',
        });
      }
    }
  } catch {
    // Document may not contain an AcroForm; ignore safely
  }

  return { pages, formFields };
}

export async function extractPageTextSpans(
  pdfJsDoc: PDFDocumentProxy,
  pageNumber: number,
): Promise<DetectedTextSpan[]> {
  const page = await pdfJsDoc.getPage(pageNumber);
  const viewport = page.getViewport({ scale: 1 });
  const textContent = await page.getTextContent();
  const spans: DetectedTextSpan[] = [];

  for (let idx = 0; idx < textContent.items.length; idx += 1) {
    const item = textContent.items[idx];
    if (!('str' in item) || !item.str.trim()) continue;

    const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
    const fontHeight = Math.max(8, Math.hypot(tx[2], tx[3]) || item.height || 12);
    const width = Math.max(12, item.width);
    const x = tx[4];
    const y = tx[5] - fontHeight * 0.85;

    spans.push({
      id: `span-${pageNumber}-${idx}`,
      text: item.str,
      fontSize: Math.round(fontHeight * 10) / 10,
      rect: {
        x,
        y,
        width,
        height: fontHeight * 1.15,
      },
    });
  }

  page.cleanup();
  return spans;
}

export function sampleCanvasBackgroundHex(
  canvas: HTMLCanvasElement | null,
  rect: Rect2D,
  zoom: number,
): string {
  if (!canvas || canvas.width === 0 || canvas.height === 0) {
    return '#ffffff';
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return '#ffffff';

  const sx = Math.max(0, Math.min(canvas.width - 1, Math.round(rect.x * zoom) - 2));
  const sy = Math.max(0, Math.min(canvas.height - 1, Math.round(rect.y * zoom) - 2));

  try {
    const pixel = ctx.getImageData(sx, sy, 1, 1).data;
    const toHex = (n: number) => n.toString(16).padStart(2, '0');
    return `#${toHex(pixel[0])}${toHex(pixel[1])}${toHex(pixel[2])}`;
  } catch {
    return '#ffffff';
  }
}

export async function renderRedactedPagesForExport(
  bytes: Uint8Array,
  fileName: string,
  objects: EditorObject[],
  pages: PdfPageGeometry[],
  onProgress?: ProgressCallback,
): Promise<RedactedPageRaster[]> {
  const redactionsByPage = new Map<number, RedactionObject[]>();
  for (const obj of objects) {
    if (obj.kind !== 'redact') continue;
    const list = redactionsByPage.get(obj.pageNumber) ?? [];
    list.push(obj);
    redactionsByPage.set(obj.pageNumber, list);
  }

  if (redactionsByPage.size === 0) {
    return [];
  }

  const { doc, dispose } = await openPdfJsDocument(bytes, fileName);
  const rasters: RedactedPageRaster[] = [];
  const canvas = document.createElement('canvas');
  const scale = 2; // 144 DPI crisp rasterization for permanently redacted pages

  try {
    const pageNumbers = Array.from(redactionsByPage.keys()).sort((a, b) => a - b);
    for (let i = 0; i < pageNumbers.length; i += 1) {
      const pageNumber = pageNumbers[i];
      const geom = pages.find((p) => p.pageNumber === pageNumber);
      const boxes = redactionsByPage.get(pageNumber) ?? [];
      if (!geom || boxes.length === 0) continue;

      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale });
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));

      await page.render({ canvas, viewport }).promise;
      page.cleanup();

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#000000';
        for (const box of boxes) {
          ctx.fillRect(
            box.x * scale,
            box.y * scale,
            box.width * scale,
            box.height * scale,
          );
        }
      }

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error('Failed to encode redacted page.'))),
          'image/png',
        );
      });
      const pngBytes = new Uint8Array(await blob.arrayBuffer());

      rasters.push({
        pageNumber,
        pngBytes,
        rawWidth: geom.rawWidth,
        rawHeight: geom.rawHeight,
        rotation: geom.rotation,
      });

      onProgress?.({
        percent: Math.round(((i + 1) / pageNumbers.length) * 30),
        current: i + 1,
        total: pageNumbers.length,
        stage: `Rasterizing redacted page ${pageNumber}...`,
      });
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    await dispose();
  }

  return rasters;
}
