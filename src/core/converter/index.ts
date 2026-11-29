export * from './types';
export * from './registry';
export * from './magicBytes';
export { dataConverter } from './converters/dataConverter';
export { documentConverter } from './converters/documentConverter';
export { spreadsheetConverter } from './converters/spreadsheetConverter';
export { imageConverter, computeResizedDimensions, encodeRgbaToBmpBytes } from './converters/imageConverter';
export { mediaConverter, selectFfmpegCoreConfig, buildFfmpegArgs } from './converters/mediaConverter';
export { pdfToImagesBridgeConverter, imagesToPdfBridgeConverter } from './converters/pdfBridgeConverter';

import { ConverterRegistry } from './registry';
import { dataConverter } from './converters/dataConverter';
import { documentConverter } from './converters/documentConverter';
import { imageConverter } from './converters/imageConverter';
import { mediaConverter } from './converters/mediaConverter';
import {
  imagesToPdfBridgeConverter,
  pdfToImagesBridgeConverter,
} from './converters/pdfBridgeConverter';
import { spreadsheetConverter } from './converters/spreadsheetConverter';

export function createDefaultConverterRegistry(): ConverterRegistry {
  return new ConverterRegistry()
    .register(imageConverter)
    .register(documentConverter)
    .register(spreadsheetConverter)
    .register(dataConverter)
    .register(mediaConverter)
    .register(pdfToImagesBridgeConverter)
    .register(imagesToPdfBridgeConverter);
}
