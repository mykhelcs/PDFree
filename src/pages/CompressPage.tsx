import { useState } from 'react';
import { COMPRESS_PRESETS, formatBytes, sanitizeBaseName } from '../core';
import type { CompressQuality, ProgressEventData } from '../core';
import {
  inspectPdfPageCount,
  rasterizePdfPagesForCompression,
} from '../services/pdfRenderer';
import { pdfWorkerClient } from '../services/workerClient';
import { DownloadButton } from '../components/DownloadButton';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';

export function CompressPage() {
  const [fileName, setFileName] = useState('');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [quality, setQuality] = useState<CompressQuality>('medium');
  const [progress, setProgress] = useState<ProgressEventData | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultBytes, setResultBytes] = useState<Uint8Array | null>(null);

  const handleFileSelected = async (files: File[]) => {
    const file = files[0];
    setError(null);
    setResultBytes(null);
    setIsWorking(true);

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const count = await inspectPdfPageCount(bytes, file.name);
      setFileName(file.name);
      setPdfBytes(bytes);
      setPageCount(count);
    } catch (err) {
      setPdfBytes(null);
      setError(err instanceof Error ? err.message : 'Could not inspect PDF.');
    } finally {
      setIsWorking(false);
    }
  };

  const handleCompress = async () => {
    if (!pdfBytes) return;
    setError(null);
    setResultBytes(null);
    setIsWorking(true);

    try {
      const compressedPages = await rasterizePdfPagesForCompression(
        pdfBytes,
        fileName,
        quality,
        setProgress,
      );

      const packed = await pdfWorkerClient.packCompressedPdf(
        compressedPages,
        sanitizeBaseName(fileName),
        (workerProg) => {
          setProgress({
            percent: Math.round(75 + workerProg.percent * 0.25),
            current: workerProg.current,
            total: workerProg.total,
            stage: workerProg.stage,
          });
        },
      );

      setResultBytes(packed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Compression failed.');
    } finally {
      setIsWorking(false);
    }
  };

  const originalSize = pdfBytes?.byteLength ?? 0;
  const compressedSize = resultBytes?.byteLength ?? 0;
  const savedPercent =
    originalSize > 0 && compressedSize > 0
      ? Math.round(((originalSize - compressedSize) / originalSize) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Compress PDF</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Re-renders pages as downscaled JPEG images to shrink scanned or image-heavy PDFs.
        </p>
      </div>

      <ErrorAlert message={error} onDismiss={() => setError(null)} />

      <FileDropzone
        accept=".pdf,application/pdf"
        disabled={isWorking}
        label={
          pdfBytes
            ? `Loaded: ${fileName} (${pageCount} pages • ${formatBytes(originalSize)})`
            : 'Choose a PDF to compress'
        }
        onFilesSelected={handleFileSelected}
        onError={setError}
      />

      {pdfBytes && (
        <div className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <fieldset className="space-y-2">
            <legend className="text-sm font-semibold">Compression Level</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {(Object.keys(COMPRESS_PRESETS) as CompressQuality[]).map((key) => {
                const preset = COMPRESS_PRESETS[key];
                const active = quality === key;
                return (
                  <label
                    key={key}
                    className={`flex flex-col rounded-xl border p-3.5 cursor-pointer transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/40'
                        : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="compress-quality"
                      value={key}
                      checked={active}
                      onChange={() => {
                        setQuality(key);
                        setResultBytes(null);
                      }}
                      className="sr-only"
                    />
                    <span className="text-sm font-semibold">{preset.label}</span>
                    <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {preset.description}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 rounded-xl px-3.5 py-2.5">
            Note: Re-rendering flattens selectable text into JPEG page images. For text-only PDFs,
            output size may occasionally be larger than the original.
          </p>

          <button
            type="button"
            disabled={isWorking}
            onClick={handleCompress}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-sm shadow-sm cursor-pointer"
          >
            {isWorking ? 'Compressing...' : 'Compress PDF'}
          </button>
        </div>
      )}

      {isWorking && <ProgressBar progress={progress} />}

      {resultBytes && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 p-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-3 text-sm">
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Original Size
              </p>
              <p className="text-lg font-bold">{formatBytes(originalSize)}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Compressed Size
              </p>
              <p className="text-lg font-bold">{formatBytes(compressedSize)}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Change
              </p>
              <p
                className={`text-lg font-bold ${
                  savedPercent >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {savedPercent >= 0 ? `${savedPercent}% smaller` : `${Math.abs(savedPercent)}% larger`}
              </p>
            </div>
          </div>

          <DownloadButton
            bytes={resultBytes}
            fileName={`${sanitizeBaseName(fileName)}_compressed.pdf`}
          />
        </div>
      )}
    </div>
  );
}
