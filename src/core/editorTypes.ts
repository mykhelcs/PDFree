import type { RotationDegrees } from './types';

export interface PdfPageGeometry {
  pageNumber: number;
  rawWidth: number;
  rawHeight: number;
  rotation: RotationDegrees;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Rect2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type EditorTool =
  | 'select'
  | 'text'
  | 'editText'
  | 'highlight'
  | 'underline'
  | 'strikethrough'
  | 'draw'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'image'
  | 'redact';

export type EditorFontFamily = 'Helvetica' | 'TimesRoman' | 'Courier' | 'NotoSans';

export type TextAlignment = 'left' | 'center' | 'right';

export interface BaseEditorObject {
  id: string;
  pageNumber: number;
  rotation: number;
  opacity: number;
}

export interface TextBoxObject extends BaseEditorObject {
  kind: 'text';
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontFamily: EditorFontFamily;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  align: TextAlignment;
  backgroundColor?: string;
}

export type ShapeKind =
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'highlight'
  | 'underline'
  | 'strikethrough';

export interface ShapeObject extends BaseEditorObject {
  kind: 'shape';
  shapeType: ShapeKind;
  x: number;
  y: number;
  width: number;
  height: number;
  /** For line/arrow: relative [x1, y1, x2, y2] in unzoomed viewport points */
  points?: [number, number, number, number];
  stroke: string;
  fill?: string;
  strokeWidth: number;
}

export interface FreehandPathObject extends BaseEditorObject {
  kind: 'path';
  /** Flat [x0, y0, x1, y1, ...] in unzoomed viewport points */
  points: number[];
  stroke: string;
  strokeWidth: number;
}

export interface ImageOverlayObject extends BaseEditorObject {
  kind: 'image';
  x: number;
  y: number;
  width: number;
  height: number;
  imageBytes: Uint8Array;
  mimeType: 'image/png' | 'image/jpeg';
}

export interface RedactionObject extends BaseEditorObject {
  kind: 'redact';
  x: number;
  y: number;
  width: number;
  height: number;
}

export type EditorObject =
  | TextBoxObject
  | ShapeObject
  | FreehandPathObject
  | ImageOverlayObject
  | RedactionObject;

export type AcroFormFieldType = 'text' | 'checkbox' | 'dropdown' | 'radio';

export interface AcroFormFieldDescriptor {
  name: string;
  type: AcroFormFieldType;
  pageNumber: number;
  /** Unzoomed top-left viewport rectangle */
  rect: Rect2D;
  options?: string[];
  value: string | boolean;
}

export interface EditorFontAssets {
  notoRegular?: Uint8Array;
  notoBold?: Uint8Array;
  notoItalic?: Uint8Array;
  notoBoldItalic?: Uint8Array;
}

export interface RedactedPageRaster {
  pageNumber: number;
  pngBytes: Uint8Array;
  rawWidth: number;
  rawHeight: number;
  rotation: RotationDegrees;
}

export interface EditorExportOptions {
  objects: EditorObject[];
  formValues: Record<string, string | boolean>;
  flattenForm: boolean;
  fontAssets?: EditorFontAssets;
  redactedPages?: RedactedPageRaster[];
}
