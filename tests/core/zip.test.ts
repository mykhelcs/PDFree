import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { createZipArchive } from '../../src/core/zip';
import { PdfToolkitError } from '../../src/core/errors';

describe('createZipArchive', () => {
  it('packages entries deterministically into a valid ZIP archive', async () => {
    const entries = [
      { name: 'page_001.png', bytes: new Uint8Array([1, 2, 3]) },
      { name: 'page_002.png', bytes: new Uint8Array([4, 5, 6]) },
    ];

    const zip1 = await createZipArchive(entries);
    const zip2 = await createZipArchive(entries);

    expect(zip1).toEqual(zip2);
    const loaded = await JSZip.loadAsync(zip1);
    expect(Object.keys(loaded.files).sort()).toEqual(['page_001.png', 'page_002.png']);
  });

  it('throws INVALID_INPUT when entries are empty', async () => {
    await expect(createZipArchive([])).rejects.toBeInstanceOf(PdfToolkitError);
  });
});
