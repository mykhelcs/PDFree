import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import {
  buildFfmpegArgs,
  computeResizedDimensions,
  createDefaultConverterRegistry,
  detectFileFormatByMagicBytes,
  encodeRgbaToBmpBytes,
  imagesToPdfBridgeConverter,
  selectFfmpegCoreConfig,
} from '../../src/core/converter';
import { SAMPLE_PNG_1X1 } from '../helpers/pdfFixtures';

describe('Converter Hub full coverage', () => {
  it('detects magic bytes across image, media, and OOXML containers', () => {
    const ftyp = (brand: string) =>
      new Uint8Array([
        0x00, 0x00, 0x00, 0x18,
        0x66, 0x74, 0x79, 0x70,
        ...new TextEncoder().encode(brand),
      ]);

    expect(detectFileFormatByMagicBytes(ftyp('heic')).format).toBe('heic');
    expect(detectFileFormatByMagicBytes(ftyp('avif')).format).toBe('avif');
    expect(detectFileFormatByMagicBytes(ftyp('qt  ')).format).toBe('mov');
    expect(detectFileFormatByMagicBytes(ftyp('isom')).format).toBe('mp4');

    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    expect(detectFileFormatByMagicBytes(webp).format).toBe('webp');

    const docxZip = new Uint8Array([
      0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0,
      ...new TextEncoder().encode('word/document.xml'),
    ]);
    expect(detectFileFormatByMagicBytes(docxZip, 'mystery.bin').format).toBe('docx');

    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(detectFileFormatByMagicBytes(svg, 'icon.txt').format).toBe('svg');
  });

  it('computes resized image dimensions and encodes valid 24-bit BMP bytes', () => {
    expect(computeResizedDimensions(2000, 1000, 1000, 1000)).toEqual({
      width: 1000,
      height: 500,
    });

    const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255]);
    const bmp = encodeRgbaToBmpBytes(rgba, 2, 1);
    expect(bmp[0]).toBe(0x42); // 'B'
    expect(bmp[1]).toBe(0x4d); // 'M'
    expect(bmp.byteLength).toBe(54 + 8); // 4-byte padded row
  });

  it('selects multi-thread ffmpeg core when crossOriginIsolated and falls back to single-thread otherwise', () => {
    const st = selectFfmpegCoreConfig(false);
    expect(st.mode).toBe('single-thread');
    expect(st.coreURL).toBe('/ffmpeg/st/ffmpeg-core.js');

    const mt = selectFfmpegCoreConfig(true);
    if (typeof SharedArrayBuffer !== 'undefined') {
      expect(mt.mode).toBe('multi-thread');
      expect(mt.workerURL).toBe('/ffmpeg/mt/ffmpeg-core.worker.js');
    }

    const whatsappArgs = buildFfmpegArgs('in.mov', 'out.mp4', 'mp4', 'whatsapp');
    expect(whatsappArgs).toContain("scale='min(720,iw)':-2");
    expect(whatsappArgs).toContain('28');

    const mp3Args = buildFfmpegArgs('in.mp4', 'out.mp3', 'mp3', 'audio');
    expect(mp3Args).toContain('-vn');
    expect(mp3Args).toContain('libmp3lame');
  });

  it('converts PNG to PDF via imagesToPdfBridgeConverter and populates default registry', async () => {
    const registry = createDefaultConverterRegistry();
    expect(registry.hasPair('heic', 'jpg')).toBe(true);
    expect(registry.hasPair('docx', 'pdf')).toBe(true);
    expect(registry.hasPair('mp4', 'mp3')).toBe(true);
    expect(registry.hasPair('pdf', 'png')).toBe(true);

    const pngBlob = new Blob([SAMPLE_PNG_1X1], { type: 'image/png' });
    const pdfBlob = await imagesToPdfBridgeConverter.run(pngBlob, { targetFormat: 'pdf' });
    const loaded = await PDFDocument.load(new Uint8Array(await pdfBlob.arrayBuffer()));
    expect(loaded.getPageCount()).toBe(1);
  });
});
