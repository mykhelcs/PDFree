import { useState } from 'react';
import { formatBytes, sanitizeBaseName } from '../core';
import type { ImageOutputFormat, ProgressEventData } from '../core';
import { inspectPdfPageCount, rasterizePdfToImages } from '../services/pdfRenderer';
import { pdfWorkerClient } from '../services/workerClient';
import { DownloadButton } from '../components/DownloadButton';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';

export function PdfToImagesPage() {
  const [fileName, setFileName] = useState('');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [pageCount, setPageCount] = useState(0);
  const [format, setFormat] = useState<ImageOutputFormat>('png');
  const [scale, setScale] = useState<number>(2);
  const [jpegQuality, setJpegQuality] = useState<number>(0.9);
  const [progress, setProgress] = useState<ProgressEventData | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zipBytes, setZipBytes] = useState<Uint8Array | null>(null);

  const handleFileSelected = async (files: File[]) => {
    const file = files[0];
    setError(null);
    setZipBytes(null);
    setIsWorking(true);

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const count = await inspectPdfPageCount(bytes, file.name);
      setFileName(file.name);
      setPdfBytes(bytes);
      setPageCount(count);
    } catch (err) {
      setPdfBytes(null);
      setError(err instanceof Error ? err.message : 'Failed to inspect PDF.');
    } finally {
      setIsWorking(false);
    }
  };

  const handleConvert = async () => {
    if (!pdfBytes) return;
    setError(null);
    setZipBytes(null);
    setIsWorking(true);

    try {
      const entries = await rasterizePdfToImages(
        pdfBytes,
        fileName,
        format,
        scale,
        jpegQuality,
        setProgress,
      );

      const zip = await pdfWorkerClient.createZip(entries, (workerProg) => {
        setProgress({
          percent: Math.round(80 + workerProg.percent * 0.2),
          current: workerProg.current,
          total: workerProg.total,
          stage: workerProg.stage,
        });
      });

      setZipBytes(zip);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Conversion failed.');
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">PDF to Images</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Export every page as PNG or JPG and download as a single ZIP archive.
        </p>
      </div>

      <ErrorAlert message={error} onDismiss={() => setError(null)} />

      <FileDropzone
        accept=".pdf,application/pdf"
        disabled={isWorking}
        label={
          pdfBytes
            ? `Loaded: ${fileName} (${pageCount} pages • ${formatBytes(pdfBytes.byteLength)})`
            : 'Choose a PDF to convert to images'
        }
        onFilesSelected={handleFileSelected}
        onError={setError}
      />

      {pdfBytes && (
        <div className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 max-w-xl">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="image-format" className="block text-sm font-medium">
                Output Format
              </label>
              <select
                id="image-format"
                value={format}
                onChange={(e) => {
                  setFormat(e.target.value as ImageOutputFormat);
                  setZipBytes(null);
                }}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="png">PNG (Lossless)</option>
                <option value="jpeg">JPG (Smaller Size)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="render-scale" className="block text-sm font-medium">
                Resolution Scale
              </label>
              <select
                id="render-scale"
                value={scale}
                onChange={(e) => {
                  setScale(Number(e.target.value));
                  setZipBytes(null);
                }}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value={1}>1x (72 DPI — Fast)</option>
                <option value={2}>2x (144 DPI — Standard)</option>
                <option value={3}>3x (216 DPI — High)</option>
              </select>
            </div>
          </div>

          {format === 'jpeg' && (
            <div className="space-y-1.5">
              <label htmlFor="jpeg-quality" className="block text-sm font-medium">
                JPEG Quality: {Math.round(jpegQuality * 100)}%
              </label>
              <input
                id="jpeg-quality"
                type="range"
                min={0.4}
                max={1}
                step={0.05}
                value={jpegQuality}
                onChange={(e) => setJpegQuality(Number(e.target.value))}
                className="w-full"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={isWorking}
              onClick={handleConvert}
              className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-sm shadow-sm cursor-pointer"
            >
              {isWorking ? 'Exporting...' : `Export ${pageCount} Pages as ${format.toUpperCase()}`}
            </button>

            {zipBytes && (
              <DownloadButton
                bytes={zipBytes}
                fileName={`${sanitizeBaseName(fileName)}_${format}.zip`}
                mimeType="application/zip"
                label="Download Images ZIP"
              />
            )}
          </div>
        </div>
      )}

      {isWorking && <ProgressBar progress={progress} />}
    </div>
  );
}
