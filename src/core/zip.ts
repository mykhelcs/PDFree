import JSZip from 'jszip';
import { PdfToolkitError } from './errors';
import type { ProgressCallback } from './types';

export interface ZipEntryInput {
  name: string;
  bytes: Uint8Array;
}

const DETERMINISTIC_ZIP_DATE = new Date(Date.UTC(2025, 0, 1, 0, 0, 0));

export async function createZipArchive(
  entries: ZipEntryInput[],
  onProgress?: ProgressCallback,
): Promise<Uint8Array> {
  if (entries.length === 0) {
    throw new PdfToolkitError('INVALID_INPUT', 'No files available to package into ZIP.');
  }

  const zip = new JSZip();
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    zip.file(entry.name, entry.bytes, { date: DETERMINISTIC_ZIP_DATE });
    onProgress?.({
      percent: Math.round(((i + 1) / entries.length) * 50),
      current: i + 1,
      total: entries.length,
      stage: `Adding ${entry.name}...`,
    });
  }

  const output = await zip.generateAsync(
    {
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    },
    (meta) => {
      onProgress?.({
        percent: Math.round(50 + meta.percent * 0.5),
        current: entries.length,
        total: entries.length,
        stage: 'Compressing ZIP archive...',
      });
    },
  );

  onProgress?.({
    percent: 100,
    current: entries.length,
    total: entries.length,
    stage: 'Done',
  });

  return output;
}
