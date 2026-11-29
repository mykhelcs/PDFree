export type ProgressCallback = (progress: ProgressEventData) => void;

export interface ProgressEventData {
  percent: number;
  current: number;
  total: number;
  stage: string;
}

export interface PdfInputFile {
  name: string;
  bytes: Uint8Array;
}

export type SplitMode = 'ranges' | 'everyN' | 'selected';

export interface SplitOptions {
  mode: SplitMode;
  rangesText?: string;
  everyN?: number;
  selectedPages?: number[];
  baseName?: string;
}

export interface SplitOutputFile {
  name: string;
  bytes: Uint8Array;
  pageNumbers: number[];
}

export type RotationDegrees = 0 | 90 | 180 | 270;

export interface PageOperation {
  /** 1-based original page index */
  sourcePageNumber: number;
  /** Clockwise rotation in degrees to add */
  rotationDelta: RotationDegrees;
}

export type CompressQuality = 'low' | 'medium' | 'high';

export interface CompressPreset {
  quality: CompressQuality;
  label: string;
  description: string;
  renderScale: number;
  jpegQuality: number;
  maxDimensionPx: number;
}

export interface CompressImagePage {
  jpegBytes: Uint8Array;
  widthPts: number;
  heightPts: number;
}

export interface ProtectOptions {
  userPassword: string;
  ownerPassword?: string;
  allowPrinting?: boolean;
  allowModifying?: boolean;
  allowCopying?: boolean;
}

export type ImageOutputFormat = 'png' | 'jpeg';

export type PageSizePreset = 'fit' | 'a4' | 'letter' | 'legal';

export type MarginPreset = 'none' | 'small' | 'medium' | 'large';

export interface ImageInputItem {
  name: string;
  bytes: Uint8Array;
  mimeType?: 'image/png' | 'image/jpeg';
}

export interface ImagesToPdfOptions {
  pageSize: PageSizePreset;
  margin: MarginPreset;
}

export interface PdfMetadataInfo {
  pageCount: number;
  isEncrypted: boolean;
  byteLength: number;
}
