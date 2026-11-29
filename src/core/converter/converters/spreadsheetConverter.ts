import { PdfToolkitError } from '../../errors';
import { detectFileFormatByMagicBytes } from '../magicBytes';
import { renderTableRowsToPdf } from '../pdfTextLayout';
import type { Converter } from '../types';

export const spreadsheetConverter: Converter = {
  id: 'spreadsheet-converter',
  label: 'Spreadsheets (XLSX / XLS / CSV / JSON → XLSX / CSV / JSON / PDF)',
  category: 'spreadsheet',
  from: ['xlsx', 'xls', 'csv', 'json'],
  to: ['xlsx', 'csv', 'json', 'pdf'],
  fidelityNotice:
    'XLSX to PDF renders the first sheet as a basic grid table; formulas/charts are not rendered.',
  async run(file, options, onProgress) {
    onProgress?.(10, 'Loading spreadsheet engine...');
    const XLSX = await import('xlsx');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const detected = detectFileFormatByMagicBytes(bytes, file instanceof File ? file.name : undefined);
    const sourceFmt = ['xlsx', 'xls', 'csv', 'json'].includes(detected.format)
      ? detected.format
      : 'xlsx';
    const targetFmt = options.targetFormat.toLowerCase();

    onProgress?.(40, `Parsing ${sourceFmt.toUpperCase()}...`);
    let workbook;
    if (sourceFmt === 'json') {
      const json = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
      const rows = Array.isArray(json) ? json : [json];
      const sheet = XLSX.utils.json_to_sheet(rows as Record<string, unknown>[]);
      workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, sheet, 'Sheet1');
    } else if (sourceFmt === 'csv') {
      const csvText = new TextDecoder().decode(bytes);
      workbook = XLSX.read(csvText, { type: 'string' });
    } else {
      workbook = XLSX.read(bytes, { type: 'array' });
    }

    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new PdfToolkitError('INVALID_INPUT', 'Spreadsheet has no sheets.');
    }
    const sheet = workbook.Sheets[firstSheetName];

    onProgress?.(75, `Writing ${targetFmt.toUpperCase()}...`);
    if (targetFmt === 'xlsx') {
      const out = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
      onProgress?.(100, 'Done');
      return new Blob([out], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      });
    }

    if (targetFmt === 'csv') {
      const csv = XLSX.utils.sheet_to_csv(sheet);
      onProgress?.(100, 'Done');
      return new Blob([csv], { type: 'text/csv;charset=utf-8' });
    }

    if (targetFmt === 'json') {
      const jsonRows = XLSX.utils.sheet_to_json(sheet);
      const text = JSON.stringify(jsonRows, null, options.prettyPrint === false ? 0 : 2);
      onProgress?.(100, 'Done');
      return new Blob([text], { type: 'application/json;charset=utf-8' });
    }

    if (targetFmt === 'pdf') {
      const rows = XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1 }).map((r) =>
        r.map((cell) => String(cell ?? '')),
      );
      const pdfBytes = await renderTableRowsToPdf(rows, {
        notoFontBytes: options.notoFontBytes,
      });
      onProgress?.(100, 'Done');
      return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
    }

    throw new PdfToolkitError(
      'INVALID_INPUT',
      `Unsupported spreadsheet conversion: ${sourceFmt} → ${targetFmt}`,
    );
  },
};
