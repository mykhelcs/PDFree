import { PdfToolkitError } from '../../errors';
import { detectFileFormatByMagicBytes } from '../magicBytes';
import type { Converter } from '../types';

export function computeResizedDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth?: number,
  maxHeight?: number,
): { width: number; height: number } {
  const safeW = Math.max(1, srcWidth);
  const safeH = Math.max(1, srcHeight);
  let scale = 1;

  if (maxWidth && maxWidth > 0 && safeW > maxWidth) {
    scale = Math.min(scale, maxWidth / safeW);
  }
  if (maxHeight && maxHeight > 0 && safeH > maxHeight) {
    scale = Math.min(scale, maxHeight / safeH);
  }

  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

/**
 * Pure 24-bit uncompressed BMP encoder so BMP output works even in browsers
 * whose canvas.toBlob('image/bmp') falls back to PNG.
 */
export function encodeRgbaToBmpBytes(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
): Uint8Array {
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelArraySize = rowStride * height;
  const fileSize = 54 + pixelArraySize;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  // BITMAPFILEHEADER
  view.setUint8(0, 0x42); // 'B'
  view.setUint8(1, 0x4d); // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true);

  // BITMAPINFOHEADER
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive = bottom-up
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(34, pixelArraySize, true);

  for (let y = 0; y < height; y += 1) {
    const srcRow = height - 1 - y;
    const dstRowOffset = 54 + y * rowStride;
    for (let x = 0; x < width; x += 1) {
      const srcIdx = (srcRow * width + x) * 4;
      const dstIdx = dstRowOffset + x * 3;
      const alpha = rgba[srcIdx + 3] / 255;
      // Composite over white for 24-bit BMP
      out[dstIdx] = Math.round(rgba[srcIdx + 2] * alpha + 255 * (1 - alpha));
      out[dstIdx + 1] = Math.round(rgba[srcIdx + 1] * alpha + 255 * (1 - alpha));
      out[dstIdx + 2] = Math.round(rgba[srcIdx] * alpha + 255 * (1 - alpha));
    }
  }

  return out;
}

async function loadSvgAsImageElement(svgBlob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(svgBlob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not render SVG image.'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const imageConverter: Converter = {
  id: 'image-converter',
  label: 'Images (HEIC / WebP / AVIF / PNG / JPG / BMP / GIF / SVG)',
  category: 'image',
  from: ['heic', 'webp', 'avif', 'png', 'jpg', 'bmp', 'gif', 'svg'],
  to: ['png', 'jpg', 'webp', 'avif', 'bmp'],
  fidelityNotice:
    'Canvas re-encoding strips EXIF metadata automatically and flattens animated GIFs to their first frame.',
  async run(file, options, onProgress) {
    onProgress?.(10, 'Inspecting image...');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const detected = detectFileFormatByMagicBytes(bytes, file instanceof File ? file.name : undefined);
    const targetFmt = options.targetFormat.toLowerCase();

    let sourceBlob: Blob = file;
    if (detected.format === 'heic') {
      onProgress?.(25, 'Decoding HEIC/HEIF...');
      const heic2any = (await import('heic2any')).default;
      const converted = await heic2any({
        blob: file,
        toType: targetFmt === 'jpg' ? 'image/jpeg' : 'image/png',
        quality: options.quality ?? 0.9,
      });
      sourceBlob = Array.isArray(converted) ? converted[0] : converted;
    }

    onProgress?.(55, 'Drawing to canvas...');
    const canvas = document.createElement('canvas');
    let srcW = 1;
    let srcH = 1;

    try {
      if (detected.format === 'svg') {
        const img = await loadSvgAsImageElement(
          new Blob([bytes], { type: 'image/svg+xml' }),
        );
        srcW = img.naturalWidth || 800;
        srcH = img.naturalHeight || 600;
        const dims = computeResizedDimensions(srcW, srcH, options.maxWidth, options.maxHeight);
        canvas.width = dims.width;
        canvas.height = dims.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          if (targetFmt === 'jpg' || targetFmt === 'bmp') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
          }
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        }
      } else {
        const bitmap = await createImageBitmap(sourceBlob);
        try {
          srcW = bitmap.width;
          srcH = bitmap.height;
          const dims = computeResizedDimensions(srcW, srcH, options.maxWidth, options.maxHeight);
          canvas.width = dims.width;
          canvas.height = dims.height;
          const ctx = canvas.getContext('2d', { willReadFrequently: targetFmt === 'bmp' });
          if (ctx) {
            if (targetFmt === 'jpg' || targetFmt === 'bmp') {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
            }
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          }
        } finally {
          bitmap.close();
        }
      }

      onProgress?.(85, `Encoding ${targetFmt.toUpperCase()}...`);

      if (targetFmt === 'bmp') {
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) throw new PdfToolkitError('INVALID_INPUT', 'Canvas context unavailable.');
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const bmpBytes = encodeRgbaToBmpBytes(imgData.data, canvas.width, canvas.height);
        onProgress?.(100, 'Done');
        return new Blob([new Uint8Array(bmpBytes)], { type: 'image/bmp' });
      }

      const mime =
        targetFmt === 'jpg'
          ? 'image/jpeg'
          : targetFmt === 'webp'
            ? 'image/webp'
            : targetFmt === 'avif'
              ? 'image/avif'
              : 'image/png';

      const outBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error(`Browser cannot encode ${targetFmt.toUpperCase()}.`))),
          mime,
          options.quality ?? 0.9,
        );
      });

      if (targetFmt === 'avif' && outBlob.type !== 'image/avif') {
        throw new PdfToolkitError(
          'UNSUPPORTED_IMAGE',
          'This browser does not support encoding AVIF via Canvas. Try WebP, PNG, or JPG.',
        );
      }

      onProgress?.(100, 'Done');
      return outBlob;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  },
};
