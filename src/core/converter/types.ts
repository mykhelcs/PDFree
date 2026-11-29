export interface ConverterOptions {
  targetFormat: string;
  quality?: number;
  maxWidth?: number;
  maxHeight?: number;
  stripExif?: boolean;
  prettyPrint?: boolean;
  mediaPreset?: 'default' | 'whatsapp' | 'high' | 'audio';
  notoFontBytes?: Uint8Array;
}

export type ConverterProgressCallback = (percent: number, stage?: string) => void;

export interface Converter {
  id: string;
  label?: string;
  from: string[];
  to: string[];
  fidelityNotice?: string;
  category?: 'image' | 'document' | 'spreadsheet' | 'data' | 'media' | 'pdf-tool';
  /** Present when this target hands off to an existing tool route */
  toolRoute?: string;
  run(
    file: File | Blob,
    options: ConverterOptions,
    onProgress?: ConverterProgressCallback,
  ): Promise<Blob>;
}

export interface DetectedFileInfo {
  format: string;
  confidence: 'magic' | 'heuristic' | 'extension';
  mimeType: string;
}
