import { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { sanitizeBaseName } from '../core';
import type { PageOperation, ProgressEventData, RotationDegrees } from '../core';
import { renderPdfThumbnails } from '../services/pdfRenderer';
import { pdfWorkerClient } from '../services/workerClient';
import { DownloadButton } from '../components/DownloadButton';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';
import { ThumbnailGrid } from '../components/ThumbnailGrid';

interface PageCardState {
  id: string;
  sourcePageNumber: number;
  rotationDelta: RotationDegrees;
  dataUrl: string;
}

export function OrganizePage() {
  const [fileName, setFileName] = useState('');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [initialPages, setInitialPages] = useState<PageCardState[]>([]);
  const [pages, setPages] = useState<PageCardState[]>([]);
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
      const { thumbnails } = await renderPdfThumbnails(bytes, file.name, {
        targetWidthPx: 200,
        onProgress: setProgress,
      });

      const cards: PageCardState[] = thumbnails.map((thumb) => ({
        id: `page-${thumb.pageNumber}`,
        sourcePageNumber: thumb.pageNumber,
        rotationDelta: 0,
        dataUrl: thumb.dataUrl,
      }));

      setFileName(file.name);
      setPdfBytes(bytes);
      setInitialPages(cards);
      setPages(cards);
    } catch (err) {
      setPdfBytes(null);
      setPages([]);
      setError(err instanceof Error ? err.message : 'Could not load PDF.');
    } finally {
      setIsWorking(false);
      setProgress(null);
    }
  };

  const handleReorder = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= pages.length || fromIndex === toIndex) return;
    setResultBytes(null);
    setPages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleRotate = (id: string, delta: 90 | 270) => {
    setResultBytes(null);
    setPages((prev) =>
      prev.map((page) =>
        page.id === id
          ? {
              ...page,
              rotationDelta: ((page.rotationDelta + delta) % 360) as RotationDegrees,
            }
          : page,
      ),
    );
  };

  const handleDelete = (id: string) => {
    if (pages.length <= 1) {
      setError('At least 1 page must remain in the PDF.');
      return;
    }
    setError(null);
    setResultBytes(null);
    setPages((prev) => prev.filter((page) => page.id !== id));
  };

  const handleSave = async () => {
    if (!pdfBytes) return;
    setError(null);
    setResultBytes(null);
    setIsWorking(true);

    try {
      const operations: PageOperation[] = pages.map((p) => ({
        sourcePageNumber: p.sourcePageNumber,
        rotationDelta: p.rotationDelta,
      }));
      const output = await pdfWorkerClient.organizePdf(
        pdfBytes,
        operations,
        fileName,
        setProgress,
      );
      setResultBytes(output);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to organize PDF.');
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Reorder, Rotate & Delete Pages</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Drag thumbnails (or use arrow buttons) to reorder, rotate individual pages, or delete them.
        </p>
      </div>

      <ErrorAlert message={error} onDismiss={() => setError(null)} />

      <FileDropzone
        accept=".pdf,application/pdf"
        disabled={isWorking}
        label={pdfBytes ? `Loaded: ${fileName}` : 'Choose a PDF to organize'}
        onFilesSelected={handleFileSelected}
        onError={setError}
      />

      {isWorking && <ProgressBar progress={progress} />}

      {pages.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              {pages.length} of {initialPages.length} pages remaining
            </p>
            <button
              type="button"
              onClick={() => {
                setPages(initialPages);
                setResultBytes(null);
                setError(null);
              }}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset changes
            </button>
          </div>

          <ThumbnailGrid
            reorderable
            rotatable
            deletable
            onReorder={handleReorder}
            onRotate={handleRotate}
            onDelete={handleDelete}
            items={pages.map((p, index) => ({
              id: p.id,
              pageNumber: p.sourcePageNumber,
              label: `Pos ${index + 1} (orig #${p.sourcePageNumber})`,
              dataUrl: p.dataUrl,
              rotation: p.rotationDelta,
            }))}
          />

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={isWorking}
              onClick={handleSave}
              className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-sm shadow-sm cursor-pointer"
            >
              {isWorking ? 'Applying Changes...' : 'Apply & Build PDF'}
            </button>

            {resultBytes && (
              <DownloadButton
                bytes={resultBytes}
                fileName={`${sanitizeBaseName(fileName)}_organized.pdf`}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
