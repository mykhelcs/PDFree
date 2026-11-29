import { PdfToolkitError } from '../../errors';
import type { Converter } from '../types';

export const pdfToImagesBridgeConverter: Converter = {
  id: 'pdf-to-images-bridge',
  label: 'PDF → Images (PNG / JPG ZIP)',
  category: 'pdf-tool',
  toolRoute: '/pdf-to-images',
  from: ['pdf'],
  to: ['png', 'jpg'],
  async run(file, options, onProgress) {
    const targetFmt = options.targetFormat.toLowerCase();
    const format = targetFmt === 'jpg' ? 'jpeg' : 'png';
    const bytes = new Uint8Array(await file.arrayBuffer());
    const name = file instanceof File ? file.name : 'document.pdf';

    const [{ rasterizePdfToImages }, { createZipArchive }] = await Promise.all([
      import('../../../services/pdfRenderer'),
      import('../../zip'),
    ]);

    const entries = await rasterizePdfToImages(
      bytes,
      name,
      format,
      2,
      options.quality ?? 0.9,
      (p) => onProgress?.(p.percent, p.stage),
    );

    if (entries.length === 1) {
      onProgress?.(100, 'Done');
      return new Blob([new Uint8Array(entries[0].bytes)], {
        type: format === 'png' ? 'image/png' : 'image/jpeg',
      });
    }

    const zipBytes = await createZipArchive(entries, (p) => onProgress?.(p.percent, p.stage));
    onProgress?.(100, 'Done');
    return new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' });
  },
};

export const imagesToPdfBridgeConverter: Converter = {
  id: 'images-to-pdf-bridge',
  label: 'Images → PDF',
  category: 'pdf-tool',
  toolRoute: '/images-to-pdf',
  from: ['png', 'jpg'],
  to: ['pdf'],
  async run(file, options, onProgress) {
    if (options.targetFormat.toLowerCase() !== 'pdf') {
      throw new PdfToolkitError('INVALID_INPUT', 'Target must be PDF.');
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const name = file instanceof File ? file.name : 'image.png';
    const { imagesToPdf } = await import('../../imagesToPdf');
    const pdfBytes = await imagesToPdf(
      [{ name, bytes }],
      { pageSize: 'a4', margin: 'small' },
      (p) => onProgress?.(p.percent, p.stage),
    );
    onProgress?.(100, 'Done');
    return new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
  },
};
