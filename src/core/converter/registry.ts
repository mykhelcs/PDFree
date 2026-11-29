import { PdfToolkitError } from '../errors';
import type { Converter } from './types';

export class ConverterRegistry {
  private readonly converters = new Map<string, Converter>();
  private readonly pairMap = new Map<string, Converter>();

  private static makeKey(from: string, to: string): string {
    return `${from.toLowerCase()}->${to.toLowerCase()}`;
  }

  register(converter: Converter): this {
    this.converters.set(converter.id, converter);
    for (const fromFmt of converter.from) {
      for (const toFmt of converter.to) {
        if (fromFmt.toLowerCase() === toFmt.toLowerCase()) continue;
        this.pairMap.set(ConverterRegistry.makeKey(fromFmt, toFmt), converter);
      }
    }
    return this;
  }

  getConverter(from: string, to: string): Converter {
    const found = this.pairMap.get(ConverterRegistry.makeKey(from, to));
    if (!found) {
      throw new PdfToolkitError(
        'INVALID_INPUT',
        `No converter registered for "${from.toUpperCase()}" → "${to.toUpperCase()}".`,
      );
    }
    return found;
  }

  hasPair(from: string, to: string): boolean {
    return this.pairMap.has(ConverterRegistry.makeKey(from, to));
  }

  getTargetFormats(from: string): Array<{ format: string; converter: Converter }> {
    const normalized = from.toLowerCase();
    const results: Array<{ format: string; converter: Converter }> = [];
    const seen = new Set<string>();

    for (const [key, converter] of this.pairMap.entries()) {
      const [src, dst] = key.split('->');
      if (src === normalized && !seen.has(dst)) {
        seen.add(dst);
        results.push({ format: dst, converter });
      }
    }

    return results;
  }

  listConverters(): Converter[] {
    return Array.from(this.converters.values());
  }
}
