import { describe, expect, it } from 'vitest';
import {
  COMPRESS_PRESETS,
  computeCompressedDimensions,
  getCompressPreset,
} from '../../src/core/compress';

describe('compress presets & geometry', () => {
  it('exposes deterministic low/medium/high compression presets', () => {
    expect(Object.keys(COMPRESS_PRESETS)).toEqual(['low', 'medium', 'high']);
    expect(getCompressPreset('low').jpegQuality).toBeLessThan(getCompressPreset('medium').jpegQuality);
    expect(getCompressPreset('medium').jpegQuality).toBeLessThan(getCompressPreset('high').jpegQuality);
  });

  it('caps large page dimensions proportionally without upscaling small pages', () => {
    const small = computeCompressedDimensions(400, 600, 1.5, 1600);
    expect(small).toEqual({ widthPx: 600, heightPx: 900 });

    const huge = computeCompressedDimensions(2000, 3000, 1.0, 1500);
    expect(huge).toEqual({ widthPx: 1000, heightPx: 1500 });
  });
});
