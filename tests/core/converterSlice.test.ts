import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import * as XLSX from 'xlsx';
import { ConverterRegistry } from '../../src/core/converter/registry';
import { detectFileFormatByMagicBytes } from '../../src/core/converter/magicBytes';
import { dataConverter } from '../../src/core/converter/converters/dataConverter';
import { documentConverter } from '../../src/core/converter/converters/documentConverter';
import { spreadsheetConverter } from '../../src/core/converter/converters/spreadsheetConverter';

describe('Converter vertical slice (Registry, Magic Bytes, Data, Document, Spreadsheet)', () => {
  it('detects file formats by magic bytes regardless of misleading extension', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(detectFileFormatByMagicBytes(pngBytes, 'photo.jpg').format).toBe('png');

    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n');
    expect(detectFileFormatByMagicBytes(pdfBytes, 'fake.txt').format).toBe('pdf');

    const jsonBytes = new TextEncoder().encode('{"hello":"world"}');
    expect(detectFileFormatByMagicBytes(jsonBytes, 'data.txt').format).toBe('json');
  });

  it('registers converters and maps (from, to) pairs', () => {
    const registry = new ConverterRegistry()
      .register(dataConverter)
      .register(documentConverter)
      .register(spreadsheetConverter);

    expect(registry.hasPair('json', 'yaml')).toBe(true);
    expect(registry.hasPair('md', 'pdf')).toBe(true);
    expect(registry.hasPair('xlsx', 'csv')).toBe(true);

    const targets = registry.getTargetFormats('json').map((t) => t.format);
    expect(targets).toContain('yaml');
    expect(targets).toContain('xml');
    expect(targets).toContain('csv');
    expect(targets).toContain('xlsx');
  });

  it('converts JSON <-> YAML <-> XML <-> CSV cleanly', async () => {
    const jsonBlob = new Blob([JSON.stringify([{ name: 'Ana', score: 95 }])], {
      type: 'application/json',
    });

    const yamlBlob = await dataConverter.run(jsonBlob, { targetFormat: 'yaml', prettyPrint: true });
    const yamlText = await yamlBlob.text();
    expect(yamlText).toContain('name: Ana');

    const csvBlob = await dataConverter.run(yamlBlob, { targetFormat: 'csv' });
    const csvText = await csvBlob.text();
    expect(csvText).toContain('name,score');
    expect(csvText).toContain('Ana,95');

    const xmlBlob = await dataConverter.run(jsonBlob, { targetFormat: 'xml', prettyPrint: true });
    expect(await xmlBlob.text()).toContain('<name>Ana</name>');
  });

  it('converts Markdown and TXT to PDF and HTML', async () => {
    const mdBlob = new Blob(['# Meeting Notes\n\n- Item one\n- Item two'], {
      type: 'text/markdown',
    });

    const htmlBlob = await documentConverter.run(mdBlob, { targetFormat: 'html' });
    expect(await htmlBlob.text()).toContain('<h1>Meeting Notes</h1>');

    const pdfBlob = await documentConverter.run(mdBlob, { targetFormat: 'pdf' });
    const pdfDoc = await PDFDocument.load(new Uint8Array(await pdfBlob.arrayBuffer()));
    expect(pdfDoc.getPageCount()).toBe(1);
  });

  it('converts XLSX -> CSV, JSON, and PDF table', async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['Item', 'Qty'],
      ['Notebook', 3],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
    const xlsxBytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const xlsxBlob = new Blob([xlsxBytes]);

    const csvBlob = await spreadsheetConverter.run(xlsxBlob, { targetFormat: 'csv' });
    expect(await csvBlob.text()).toContain('Notebook,3');

    const pdfBlob = await spreadsheetConverter.run(xlsxBlob, { targetFormat: 'pdf' });
    const pdfDoc = await PDFDocument.load(new Uint8Array(await pdfBlob.arrayBuffer()));
    expect(pdfDoc.getPageCount()).toBe(1);
  });
});
