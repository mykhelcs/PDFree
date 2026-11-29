import { PdfToolkitError } from '../../errors';
import { detectFileFormatByMagicBytes } from '../magicBytes';
import type { Converter } from '../types';

function ensureArrayOfRecords(data: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(data)) {
    return data.map((item) =>
      typeof item === 'object' && item !== null && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : { value: item },
    );
  }
  if (typeof data === 'object' && data !== null) {
    return [data as Record<string, unknown>];
  }
  return [{ value: data }];
}

export const dataConverter: Converter = {
  id: 'data-interconvert',
  label: 'Data Formats (JSON / YAML / XML / CSV)',
  category: 'data',
  from: ['json', 'yaml', 'xml', 'csv'],
  to: ['json', 'yaml', 'xml', 'csv'],
  async run(file, options, onProgress) {
    onProgress?.(10, 'Reading structured data...');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const text = new TextDecoder().decode(bytes);
    const detected = detectFileFormatByMagicBytes(bytes, file instanceof File ? file.name : undefined);
    const sourceFmt = ['json', 'yaml', 'xml', 'csv'].includes(detected.format)
      ? detected.format
      : 'json';
    const targetFmt = options.targetFormat.toLowerCase();
    const pretty = options.prettyPrint ?? true;

    const yaml = await import('js-yaml');
    const { XMLBuilder, XMLParser } = await import('fast-xml-parser');
    const Papa = (await import('papaparse')).default;

    onProgress?.(45, `Parsing ${sourceFmt.toUpperCase()}...`);
    let parsed: unknown;
    try {
      if (sourceFmt === 'json') {
        parsed = JSON.parse(text);
      } else if (sourceFmt === 'yaml') {
        parsed = yaml.load(text);
      } else if (sourceFmt === 'xml') {
        const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: true });
        parsed = parser.parse(text);
      } else {
        const res = Papa.parse<Record<string, unknown>>(text, {
          header: true,
          skipEmptyLines: true,
        });
        if (res.errors.length > 0 && res.data.length === 0) {
          throw new Error(res.errors[0].message);
        }
        parsed = res.data;
      }
    } catch (err) {
      throw new PdfToolkitError(
        'INVALID_INPUT',
        `Invalid ${sourceFmt.toUpperCase()} input: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    onProgress?.(80, `Serializing to ${targetFmt.toUpperCase()}...`);
    let outputStr = '';
    let mime = 'text/plain;charset=utf-8';

    if (targetFmt === 'json') {
      outputStr = JSON.stringify(parsed, null, pretty ? 2 : 0);
      mime = 'application/json;charset=utf-8';
    } else if (targetFmt === 'yaml') {
      outputStr = yaml.dump(parsed, { indent: pretty ? 2 : 1, noRefs: true });
      mime = 'text/yaml;charset=utf-8';
    } else if (targetFmt === 'xml') {
      const builder = new XMLBuilder({
        ignoreAttributes: false,
        format: pretty,
        indentBy: '  ',
      });
      const rootPayload =
        typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
          ? parsed
          : { root: { item: parsed } };
      outputStr = `<?xml version="1.0" encoding="UTF-8"?>\n${builder.build(rootPayload)}`;
      mime = 'application/xml;charset=utf-8';
    } else if (targetFmt === 'csv') {
      outputStr = Papa.unparse(ensureArrayOfRecords(parsed));
      mime = 'text/csv;charset=utf-8';
    } else {
      throw new PdfToolkitError('INVALID_INPUT', `Unsupported target format: ${targetFmt}`);
    }

    onProgress?.(100, 'Done');
    return new Blob([outputStr], { type: mime });
  },
};
