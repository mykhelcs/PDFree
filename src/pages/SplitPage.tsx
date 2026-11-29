import { useState } from 'react';
import { Archive } from 'lucide-react';
import { saveAs } from 'file-saver';
import { formatBytes, sanitizeBaseName } from '../core';
import type { ProgressEventData, SplitMode, SplitOutputFile } from '../core';
import { renderPdfThumbnails } from '../services/pdfRenderer';
import type { RenderedThumbnail } from '../services/pdfRenderer';
import { pdfWorkerClient } from '../services/workerClient';
import { DownloadButton } from '../components/DownloadButton';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';
import { ThumbnailGrid } from '../components/ThumbnailGrid';

export function SplitPage() {
  const [fileName, setFileName] = useState('');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [totalPages, setTotalPages] = useState(0);
  const [thumbnails, setThumbnails] = useState<RenderedThumbnail[]>([]);
  const [mode, setMode] = useState<SplitMode>('ranges');
  const [rangesText, setRangesText] = useState('1-1');
  const [everyN, setEveryN] = useState(1);
  const [selectedPages, setSelectedPages] = useState<Set<number>>(new Set());
  const [progress, setProgress] = useState<ProgressEventData | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<SplitOutputFile[]>([]);

  const handleFileSelected = async (files: File[]) => {
    const file = files[0];
    setError(null);
    setOutputs([]);
    setIsWorking(true);

    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const rendered = await renderPdfThumbnails(bytes, file.name, {
        targetWidthPx: 200,
        onProgress: setProgress,
      });
      setFileName(file.name);
      setPdfBytes(bytes);
      setTotalPages(rendered.totalPages);
      setThumbnails(rendered.thumbnails);
      setRangesText(rendered.totalPages > 1 ? `1-${Math.ceil(rendered.totalPages / 2)}` : '1');
      setSelectedPages(new Set([1]));
    } catch (err) {
      setPdfBytes(null);
      setThumbnails([]);
      setError(err instanceof Error ? err.message : 'Could not load PDF.');
    } finally {
      setIsWorking(false);
      setProgress(null);
    }
  };

  const togglePage = (id: string) => {
    const pageNum = Number(id);
    setOutputs([]);
    setSelectedPages((prev) => {
      const next = new Set(prev);
      if (next.has(pageNum)) {
        next.delete(pageNum);
      } else {
        next.add(pageNum);
      }
      return next;
    });
  };

  const handleSplit = async () => {
    if (!pdfBytes) return;
    setError(null);
    setOutputs([]);
    setIsWorking(true);

    try {
      const result = await pdfWorkerClient.splitPdf(
        pdfBytes,
        {
          mode,
          rangesText,
          everyN,
          selectedPages: Array.from(selectedPages),
          baseName: sanitizeBaseName(fileName),
        },
        setProgress,
      );
      setOutputs(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Split failed.');
    } finally {
      setIsWorking(false);
    }
  };

  const handleDownloadAllZip = async () => {
    if (outputs.length === 0) return;
    setIsWorking(true);
    try {
      const zipBytes = await pdfWorkerClient.createZip(
        outputs.map((o) => ({ name: o.name, bytes: o.bytes })),
        setProgress,
      );
      const blob = new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' });
      saveAs(blob, `${sanitizeBaseName(fileName)}_split.zip`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build ZIP archive.');
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Split PDF</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Split by custom page ranges, every N pages, or extract selected pages visually.
        </p>
      </div>

      <ErrorAlert message={error} onDismiss={() => setError(null)} />

      <FileDropzone
        accept=".pdf,application/pdf"
        disabled={isWorking}
        label={pdfBytes ? `Loaded: ${fileName} (${totalPages} pages)` : 'Choose a PDF to split'}
        onFilesSelected={handleFileSelected}
        onError={setError}
      />

      {isWorking && <ProgressBar progress={progress} />}

      {pdfBytes && (
        <div className="space-y-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Split mode">
            {(
              [
                { id: 'ranges', label: 'Page Ranges' },
                { id: 'everyN', label: 'Every N Pages' },
                { id: 'selected', label: 'Visual Selection' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={mode === tab.id}
                onClick={() => {
                  setMode(tab.id);
                  setOutputs([]);
                }}
                className={`rounded-xl px-4 py-2 text-sm font-medium transition-colors cursor-pointer ${
                  mode === tab.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {mode === 'ranges' && (
            <div className="space-y-2">
              <label htmlFor="ranges-input" className="block text-sm font-medium">
                Page ranges (comma-separated, creates one PDF per group)
              </label>
              <input
                id="ranges-input"
                type="text"
                value={rangesText}
                onChange={(e) => setRangesText(e.target.value)}
                placeholder="e.g. 1-3, 5, 7-9"
                className="w-full max-w-md rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              />
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Document has {totalPages} page{totalPages === 1 ? '' : 's'}.
              </p>
            </div>
          )}

          {mode === 'everyN' && (
            <div className="space-y-2">
              <label htmlFor="everyn-input" className="block text-sm font-medium">
                Pages per split file
              </label>
              <input
                id="everyn-input"
                type="number"
                min={1}
                max={Math.max(1, totalPages)}
                value={everyN}
                onChange={(e) => setEveryN(Math.max(1, Number(e.target.value) || 1))}
                className="w-32 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
              />
            </div>
          )}

          {mode === 'selected' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">
                  Click pages to extract ({selectedPages.size} selected)
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedPages(new Set(thumbnails.map((t) => t.pageNumber)))
                    }
                    className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedPages(new Set())}
                    className="text-xs font-medium text-slate-500 hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <ThumbnailGrid
                selectable
                onToggleSelect={togglePage}
                items={thumbnails.map((thumb) => ({
                  id: String(thumb.pageNumber),
                  pageNumber: thumb.pageNumber,
                  dataUrl: thumb.dataUrl,
                  selected: selectedPages.has(thumb.pageNumber),
                }))}
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={isWorking}
              onClick={handleSplit}
              className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-sm shadow-sm cursor-pointer"
            >
              {isWorking ? 'Splitting...' : 'Split PDF'}
            </button>

            {outputs.length > 1 && (
              <button
                type="button"
                disabled={isWorking}
                onClick={handleDownloadAllZip}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold px-4 py-2.5 text-sm cursor-pointer"
              >
                <Archive className="h-4 w-4" aria-hidden="true" />
                Download All as ZIP ({outputs.length} files)
              </button>
            )}
          </div>
        </div>
      )}

      {outputs.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
            Generated Files ({outputs.length})
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {outputs.map((out) => (
              <div
                key={out.name}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{out.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pages: {out.pageNumbers.join(', ')} • {formatBytes(out.bytes.byteLength)}
                  </p>
                </div>
                <DownloadButton bytes={out.bytes} fileName={out.name} label="Download" />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
