import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { exportEditedPdf } from '../../src/core/editorExport';
import { SAMPLE_PNG_1X1, createSamplePdf } from '../helpers/pdfFixtures';

async function createFormPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 400]);
  const form = doc.getForm();
  const textField = form.createTextField('full_name');
  textField.setText('Initial');
  textField.addToPage(page, { x: 40, y: 300, width: 180, height: 28 });

  const checkBox = form.createCheckBox('agree');
  checkBox.addToPage(page, { x: 40, y: 250, width: 20, height: 20 });
  return doc.save();
}

describe('exportEditedPdf', () => {
  it('burns text, shapes, freehand path, and image overlays deterministically', async () => {
    const basePdf = await createSamplePdf(['Page 1'], { width: 400, height: 600 });

    const out1 = await exportEditedPdf(basePdf, {
      flattenForm: false,
      formValues: {},
      objects: [
        {
          id: 't1',
          kind: 'text',
          pageNumber: 1,
          x: 50,
          y: 80,
          width: 180,
          height: 36,
          text: 'Hello Editor',
          fontFamily: 'Helvetica',
          fontSize: 16,
          color: '#1e40af',
          bold: true,
          italic: false,
          align: 'left',
          rotation: 0,
          opacity: 1,
          backgroundColor: '#ffffff',
        },
        {
          id: 's1',
          kind: 'shape',
          shapeType: 'rect',
          pageNumber: 1,
          x: 40,
          y: 140,
          width: 120,
          height: 60,
          stroke: '#dc2626',
          fill: '#fecaca',
          strokeWidth: 2,
          rotation: 0,
          opacity: 0.7,
        },
        {
          id: 'p1',
          kind: 'path',
          pageNumber: 1,
          points: [20, 20, 40, 50, 80, 60],
          stroke: '#16a34a',
          strokeWidth: 3,
          rotation: 0,
          opacity: 1,
        },
        {
          id: 'i1',
          kind: 'image',
          pageNumber: 1,
          x: 200,
          y: 200,
          width: 64,
          height: 64,
          imageBytes: SAMPLE_PNG_1X1,
          mimeType: 'image/png',
          rotation: 0,
          opacity: 1,
        },
      ],
    });

    const out2 = await exportEditedPdf(basePdf, {
      flattenForm: false,
      formValues: {},
      objects: [
        {
          id: 't1',
          kind: 'text',
          pageNumber: 1,
          x: 50,
          y: 80,
          width: 180,
          height: 36,
          text: 'Hello Editor',
          fontFamily: 'Helvetica',
          fontSize: 16,
          color: '#1e40af',
          bold: true,
          italic: false,
          align: 'left',
          rotation: 0,
          opacity: 1,
          backgroundColor: '#ffffff',
        },
        {
          id: 's1',
          kind: 'shape',
          shapeType: 'rect',
          pageNumber: 1,
          x: 40,
          y: 140,
          width: 120,
          height: 60,
          stroke: '#dc2626',
          fill: '#fecaca',
          strokeWidth: 2,
          rotation: 0,
          opacity: 0.7,
        },
        {
          id: 'p1',
          kind: 'path',
          pageNumber: 1,
          points: [20, 20, 40, 50, 80, 60],
          stroke: '#16a34a',
          strokeWidth: 3,
          rotation: 0,
          opacity: 1,
        },
        {
          id: 'i1',
          kind: 'image',
          pageNumber: 1,
          x: 200,
          y: 200,
          width: 64,
          height: 64,
          imageBytes: SAMPLE_PNG_1X1,
          mimeType: 'image/png',
          rotation: 0,
          opacity: 1,
        },
      ],
    });

    expect(out1).toEqual(out2);
    const loaded = await PDFDocument.load(out1);
    expect(loaded.getPageCount()).toBe(1);
  });

  it('fills AcroForm fields and optionally flattens them on export', async () => {
    const formPdf = await createFormPdf();

    const editableOut = await exportEditedPdf(formPdf, {
      objects: [],
      formValues: { full_name: 'Alice Rivera', agree: true },
      flattenForm: false,
    });
    const editableDoc = await PDFDocument.load(editableOut);
    const editableForm = editableDoc.getForm();
    expect(editableForm.getTextField('full_name').getText()).toBe('Alice Rivera');
    expect(editableForm.getCheckBox('agree').isChecked()).toBe(true);

    const flattenedOut = await exportEditedPdf(formPdf, {
      objects: [],
      formValues: { full_name: 'Alice Rivera', agree: true },
      flattenForm: true,
    });
    const flattenedDoc = await PDFDocument.load(flattenedOut);
    expect(flattenedDoc.getForm().getFields()).toHaveLength(0);
  });

  it('replaces redacted pages with rasterized images so underlying text streams are removed', async () => {
    const basePdf = await createSamplePdf(['Confidential SSN 123-45-6789'], {
      width: 300,
      height: 400,
    });

    const redactedOut = await exportEditedPdf(basePdf, {
      objects: [
        {
          id: 'r1',
          kind: 'redact',
          pageNumber: 1,
          x: 20,
          y: 20,
          width: 220,
          height: 60,
          rotation: 0,
          opacity: 1,
        },
      ],
      formValues: {},
      flattenForm: false,
      redactedPages: [
        {
          pageNumber: 1,
          pngBytes: SAMPLE_PNG_1X1,
          rawWidth: 300,
          rawHeight: 400,
          rotation: 0,
        },
      ],
    });

    const rawPdfText = new TextDecoder('latin1').decode(redactedOut);
    expect(rawPdfText).not.toContain('Confidential');
    const loaded = await PDFDocument.load(redactedOut);
    expect(loaded.getPageCount()).toBe(1);
  });

  it('embeds self-hosted Noto Sans TTF via fontkit for Unicode text', async () => {
    const basePdf = await createSamplePdf(['Unicode test'], { width: 400, height: 400 });
    const notoRegular = new Uint8Array(
      readFileSync(resolve(process.cwd(), 'public/fonts/noto-sans/NotoSans_400Regular.ttf')),
    );

    const out = await exportEditedPdf(basePdf, {
      objects: [
        {
          id: 'u1',
          kind: 'text',
          pageNumber: 1,
          x: 40,
          y: 120,
          width: 260,
          height: 40,
          text: '₱1,500 — Mabuhay! café',
          fontFamily: 'NotoSans',
          fontSize: 16,
          color: '#111827',
          bold: false,
          italic: false,
          align: 'left',
          rotation: 0,
          opacity: 1,
        },
      ],
      formValues: {},
      flattenForm: false,
      fontAssets: { notoRegular },
    });

    const loaded = await PDFDocument.load(out);
    expect(loaded.getPageCount()).toBe(1);
  });
});
