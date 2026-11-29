import { PdfToolkitError } from '../../errors';
import { detectFileFormatByMagicBytes } from '../magicBytes';
import { renderPlainLinesToPdf } from '../pdfTextLayout';
import type { Converter } from '../types';

function stripHtmlToLines(html: string): string[] {
  const withBreaks = html
    .replace(/<(br|\/p|\/div|\/h[1-6]|\/li|\/tr)[^>]*>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, '');

  return withBreaks
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .split(/\r?\n/);
}

export const documentConverter: Converter = {
  id: 'document-converter',
  label: 'Documents (DOCX / Markdown / TXT / HTML → PDF / HTML / TXT)',
  category: 'document',
  from: ['docx', 'md', 'txt', 'html'],
  to: ['pdf', 'html', 'txt'],
  fidelityNotice:
    'DOCX/HTML/Markdown to PDF conversion is best-effort text layout; complex tables, columns, or embedded styles may differ.',
  async run(file, options, onProgress) {
    onProgress?.(10, 'Reading document...');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const detected = detectFileFormatByMagicBytes(bytes, file instanceof File ? file.name : undefined);
    const sourceFmt = ['docx', 'md', 'txt', 'html'].includes(detected.format)
      ? detected.format
      : 'txt';
    const targetFmt = options.targetFormat.toLowerCase();

    if (sourceFmt === 'docx') {
      const mammoth = await import('mammoth');
      onProgress?.(45, 'Parsing DOCX...');
      const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

      if (targetFmt === 'html') {
        const res = await mammoth.convertToHtml({ arrayBuffer });
        onProgress?.(100, 'Done');
        const htmlDoc = `<!doctype html><html><head><meta charset="utf-8"></head><body>${res.value}</body></html>`;
        return new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
      }

      const raw = await mammoth.extractRawText({ arrayBuffer });
      if (targetFmt === 'txt') {
        onProgress?.(100, 'Done');
        return new Blob([raw.value], { type: 'text/plain;charset=utf-8' });
      }

      if (targetFmt === 'pdf') {
        onProgress?.(75, 'Rendering PDF...');
        const pdfBytes = await renderPlainLinesToPdf(raw.value.split(/\r?\n/), {
          notoFontBytes: options.notoFontBytes,
        });
        onProgress?.(100, 'Done');
        return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      }
    }

    const text = new TextDecoder().decode(bytes);

    if (sourceFmt === 'md') {
      const { marked } = await import('marked');
      const renderedHtml = await marked.parse(text);
      if (targetFmt === 'html') {
        onProgress?.(100, 'Done');
        const htmlDoc = `<!doctype html><html><head><meta charset="utf-8"></head><body>${renderedHtml}</body></html>`;
        return new Blob([htmlDoc], { type: 'text/html;charset=utf-8' });
      }
      if (targetFmt === 'txt') {
        onProgress?.(100, 'Done');
        return new Blob([stripHtmlToLines(renderedHtml).join('\n')], {
          type: 'text/plain;charset=utf-8',
        });
      }
      if (targetFmt === 'pdf') {
        onProgress?.(70, 'Rendering Markdown to PDF...');
        const pdfBytes = await renderPlainLinesToPdf(stripHtmlToLines(renderedHtml), {
          notoFontBytes: options.notoFontBytes,
        });
        onProgress?.(100, 'Done');
        return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      }
    }

    if (sourceFmt === 'html') {
      if (targetFmt === 'txt') {
        onProgress?.(100, 'Done');
        return new Blob([stripHtmlToLines(text).join('\n')], {
          type: 'text/plain;charset=utf-8',
        });
      }
      if (targetFmt === 'pdf') {
        onProgress?.(70, 'Rendering HTML to PDF...');
        const pdfBytes = await renderPlainLinesToPdf(stripHtmlToLines(text), {
          notoFontBytes: options.notoFontBytes,
        });
        onProgress?.(100, 'Done');
        return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      }
    }

    if (sourceFmt === 'txt') {
      if (targetFmt === 'html') {
        onProgress?.(100, 'Done');
        const escaped = text
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
        return new Blob([`<!doctype html><html><body><pre>${escaped}</pre></body></html>`], {
          type: 'text/html;charset=utf-8',
        });
      }
      if (targetFmt === 'pdf') {
        onProgress?.(70, 'Rendering TXT to PDF...');
        const pdfBytes = await renderPlainLinesToPdf(text.split(/\r?\n/), {
          notoFontBytes: options.notoFontBytes,
        });
        onProgress?.(100, 'Done');
        return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      }
    }

    throw new PdfToolkitError(
      'INVALID_INPUT',
      `Unsupported document conversion: ${sourceFmt.toUpperCase()} → ${targetFmt.toUpperCase()}`,
    );
  },
};
