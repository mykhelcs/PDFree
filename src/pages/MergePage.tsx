import { useState } from 'react';
import type { DragEvent } from 'react';
import { ArrowDown, ArrowUp, FileText, Trash2 } from 'lucide-react';
import { PdfToolkitError, formatBytes } from '../core';
import type { ProgressEventData } from '../core';
import { renderPdfThumbnails } from '../services/pdfRenderer';
import { pdfWorkerClient } from '../services/workerClient';
import { DownloadButton } from '../components/DownloadButton';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';

interface MergeItem {
  id: string;
  name: string;
  bytes: Uint8Array;
  pageCount: number;
  thumbnailUrl: string | null;
}

export function MergePage() {
  const [items, setItems] = useState<MergeItem[]>([]);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [progress, setProgress] = useState<ProgressEventData | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultBytes, setResultBytes] = useState<Uint8Array | null>(null);

  const handleFilesSelected = async (files: File[]) => {
    setError(null);
    setResultBytes(null);
    setIsWorking(true);

    try {
      const loadedItems: MergeItem[] = [];
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        setProgress({
          percent: Math.round(((i + 0.5) / files.length) * 100),
          current: i + 1,
          total: files.length,
          stage: `Reading ${file.name}...`,
        });

        const bytes = new Uint8Array(await file.arrayBuffer());
        const { totalPages, thumbnails } = await renderPdfThumbnails(bytes, file.name, {
          targetWidthPx: 140,
          maxPages: 1,
        });

        loadedItems.push({
          id: `${file.name}-${file.size}-${crypto.randomUUID()}`,
          name: file.name,
          bytes,
          pageCount: totalPages,
          thumbnailUrl: thumbnails[0]?.dataUrl ?? null,
        });
      }

      setItems((prev) => [...prev, ...loadedItems]);
    } catch (err) {
      setError(
        err instanceof PdfToolkitError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Could not read PDF file.',
      );
    } finally {
      setIsWorking(false);
      setProgress(null);
    }
  };

  const moveItem = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    setResultBytes(null);
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const removeItem = (id: string) => {
    setResultBytes(null);
    setItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleDrop = (toIdx: number) => (e: DragEvent<HTMLLIElement>) => {
    e.preventDefault();
    const fromIdx = dragIdx ?? Number(e.dataTransfer.getData('text/plain'));
    setDragIdx(null);
    if (Number.isInteger(fromIdx)) {
      moveItem(fromIdx, toIdx);
    }
  };

  const handleMerge = async () => {
    setError(null);
    setResultBytes(null);
    setIsWorking(true);
    try {
      const merged = await pdfWorkerClient.mergePdfs(
        items.map((item) => ({ name: item.name, bytes: item.bytes })),
        setProgress,
      );
      setResultBytes(merged);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to merge PDFs.');
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Merge PDFs</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Drop two or more PDFs, drag or use arrows to reorder them, and merge into one file.
        </p>
      </div>

      <ErrorAlert message={error} onDismiss={() => setError(null)} />

      <FileDropzone
        accept=".pdf,application/pdf"
        multiple
        disabled={isWorking}
        label="Add PDF files to merge"
        hint="Drop multiple PDFs here or click to select"
        onFilesSelected={handleFilesSelected}
        onError={setError}
      />

      {items.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              {items.length} file{items.length === 1 ? '' : 's'} queued (
              {items.reduce((sum, f) => sum + f.pageCount, 0)} total pages)
            </h2>
            <button
              type="button"
              onClick={() => {
                setItems([]);
                setResultBytes(null);
              }}
              className="text-xs font-medium text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 cursor-pointer"
            >
              Clear all
            </button>
          </div>

          <ul className="space-y-2.5">
            {items.map((item, idx) => (
              <li
                key={item.id}
                draggable
                onDragStart={(e) => {
                  setDragIdx(idx);
                  e.dataTransfer.setData('text/plain', String(idx));
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop(idx)}
                className="flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 cursor-grab active:cursor-grabbing"
              >
                <div className="h-14 w-11 shrink-0 overflow-hidden rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={`Preview of ${item.name}`}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <FileText className="h-5 w-5 text-slate-400" aria-hidden="true" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{item.name}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {item.pageCount} page{item.pageCount === 1 ? '' : 's'} •{' '}
                    {formatBytes(item.bytes.byteLength)}
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0 || isWorking}
                    onClick={() => moveItem(idx, idx - 1)}
                    aria-label={`Move ${item.name} up`}
                    className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowUp className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === items.length - 1 || isWorking}
                    onClick={() => moveItem(idx, idx + 1)}
                    aria-label={`Move ${item.name} down`}
                    className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={isWorking}
                    onClick={() => removeItem(item.id)}
                    aria-label={`Remove ${item.name}`}
                    className="rounded-lg p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={items.length < 2 || isWorking}
              onClick={handleMerge}
              className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-sm shadow-sm transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              {isWorking ? 'Merging...' : `Merge ${items.length} PDFs`}
            </button>

            {resultBytes && <DownloadButton bytes={resultBytes} fileName="merged.pdf" />}
          </div>
        </div>
      )}

      {isWorking && <ProgressBar progress={progress} />}
    </div>
  );
}
