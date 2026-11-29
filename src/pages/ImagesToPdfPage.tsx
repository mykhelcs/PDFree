import { useEffect, useState } from 'react';
import { detectImageFormat, formatBytes } from '../core';
import type { MarginPreset, PageSizePreset, ProgressEventData } from '../core';
import { pdfWorkerClient } from '../services/workerClient';
import { DownloadButton } from '../components/DownloadButton';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';
import { ThumbnailGrid } from '../components/ThumbnailGrid';

interface ImageItemState {
  id: string;
  name: string;
  bytes: Uint8Array;
  previewUrl: string;
}

export function ImagesToPdfPage() {
  const [images, setImages] = useState<ImageItemState[]>([]);
  const [pageSize, setPageSize] = useState<PageSizePreset>('a4');
  const [margin, setMargin] = useState<MarginPreset>('small');
  const [progress, setProgress] = useState<ProgressEventData | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultBytes, setResultBytes] = useState<Uint8Array | null>(null);

  useEffect(() => {
    return () => {
      images.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    };
  }, [images]);

  const handleFilesSelected = async (files: File[]) => {
    setError(null);
    setResultBytes(null);
    const added: ImageItemState[] = [];

    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const fmt = detectImageFormat(bytes);
      if (!fmt) {
        setError(`"${file.name}" is not a valid PNG or JPEG image.`);
        continue;
      }
      const previewUrl = URL.createObjectURL(
        new Blob([bytes], { type: fmt === 'png' ? 'image/png' : 'image/jpeg' }),
      );
      added.push({
        id: `${file.name}-${crypto.randomUUID()}`,
        name: file.name,
        bytes,
        previewUrl,
      });
    }

    if (added.length > 0) {
      setImages((prev) => [...prev, ...added]);
    }
  };

  const handleReorder = (from: number, to: number) => {
    if (to < 0 || to >= images.length || from === to) return;
    setResultBytes(null);
    setImages((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const handleDelete = (id: string) => {
    setResultBytes(null);
    setImages((prev) => {
      const target = prev.find((img) => img.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((img) => img.id !== id);
    });
  };

  const handleBuildPdf = async () => {
    if (images.length === 0) return;
    setError(null);
    setResultBytes(null);
    setIsWorking(true);

    try {
      const pdfBytes = await pdfWorkerClient.imagesToPdf(
        images.map((img) => ({ name: img.name, bytes: img.bytes })),
        { pageSize, margin },
        setProgress,
      );
      setResultBytes(pdfBytes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to build PDF.');
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Images to PDF</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Combine PNG or JPG images into a PDF with customizable page size and margins.
        </p>
      </div>

      <ErrorAlert message={error} onDismiss={() => setError(null)} />

      <FileDropzone
        accept="image/png,image/jpeg,.png,.jpg,.jpeg"
        multiple
        disabled={isWorking}
        label="Add PNG or JPEG images"
        hint="Drag & drop images or click to select multiple"
        onFilesSelected={handleFilesSelected}
        onError={setError}
      />

      {images.length > 0 && (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
            <div className="space-y-1.5">
              <label htmlFor="page-size-select" className="block text-sm font-medium">
                Page Size
              </label>
              <select
                id="page-size-select"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(e.target.value as PageSizePreset);
                  setResultBytes(null);
                }}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="a4">A4 (595 × 842 pt)</option>
                <option value="letter">US Letter (612 × 792 pt)</option>
                <option value="legal">US Legal (612 × 1008 pt)</option>
                <option value="fit">Fit to Image Size</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="margin-select" className="block text-sm font-medium">
                Page Margin
              </label>
              <select
                id="margin-select"
                value={margin}
                onChange={(e) => {
                  setMargin(e.target.value as MarginPreset);
                  setResultBytes(null);
                }}
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="none">None (0 pt)</option>
                <option value="small">Small (18 pt)</option>
                <option value="medium">Medium (36 pt)</option>
                <option value="large">Large (72 pt)</option>
              </select>
            </div>
          </div>

          <ThumbnailGrid
            reorderable
            deletable
            onReorder={handleReorder}
            onDelete={handleDelete}
            items={images.map((img, idx) => ({
              id: img.id,
              pageNumber: idx + 1,
              label: `${img.name} (${formatBytes(img.bytes.byteLength)})`,
              dataUrl: img.previewUrl,
            }))}
          />

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={isWorking}
              onClick={handleBuildPdf}
              className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-sm shadow-sm cursor-pointer"
            >
              {isWorking ? 'Building PDF...' : `Create PDF from ${images.length} Image${images.length === 1 ? '' : 's'}`}
            </button>

            {resultBytes && <DownloadButton bytes={resultBytes} fileName="images.pdf" />}
          </div>
        </div>
      )}

      {isWorking && <ProgressBar progress={progress} />}
    </div>
  );
}
