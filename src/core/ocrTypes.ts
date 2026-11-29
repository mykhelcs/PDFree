export type OcrLanguageCode = 'eng' | 'tgl';

export interface OcrLanguageInfo {
  code: OcrLanguageCode;
  label: string;
  fileName: string;
}

export const SUPPORTED_OCR_LANGUAGES: OcrLanguageInfo[] = [
  { code: 'eng', label: 'English', fileName: 'eng.traineddata.gz' },
  { code: 'tgl', label: 'Filipino / Tagalog', fileName: 'tgl.traineddata.gz' },
];

export interface OcrBBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  id: string;
  text: string;
  /** Confidence 0..100 */
  confidence: number;
  bbox: OcrBBox;
}

export interface OcrPageResult {
  pageNumber: number;
  sourceName: string;
  imageWidthPx: number;
  imageHeightPx: number;
  dpi: number;
  words: OcrWord[];
  plainText: string;
  /** Preview data URL (downscaled) for side-by-side viewer */
  previewDataUrl: string;
  /** Encoded image bytes used when exporting Searchable PDF */
  exportImageBytes: Uint8Array;
  exportImageMime: 'image/png' | 'image/jpeg';
}

export interface OcrCropRect {
  /** Normalized 0..1 */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OcrPreprocessOptions {
  autoRotate: boolean;
  grayscale: boolean;
  contrast: number; // -50 to +100
  useThreshold: boolean;
  threshold: number; // 0 to 255
  crop?: OcrCropRect;
}

export interface OcrPdfTextPlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
}
