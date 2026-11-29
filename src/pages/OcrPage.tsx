import { useEffect, useMemo, useRef, useState } from 'react';
import { saveAs } from 'file-saver';
import {
  Camera,
  Check,
  Copy,
  FileText,
  Play,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  SUPPORTED_OCR_LANGUAGES,
  buildPlainTextDocument,
  isPdfMagicBytes,
} from '../core';
import type {
  OcrLanguageCode,
  OcrPreprocessOptions,
  ProgressEventData,
} from '../core';
import { loadLocalNotoFontAssets } from '../services/editorPdfService';
import { ensureLanguageCached, getCachedLanguageCodes } from '../services/ocrLangCache';
import {
  generatePreprocessPreview,
  runOcrBatch,
} from '../services/ocrService';
import type { OcrQueueItem } from '../services/ocrService';
import { inspectPdfPageCount } from '../services/pdfRenderer';
import { pdfWorkerClient } from '../services/workerClient';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';
import { OcrSideBySideViewer } from '../components/ocr/OcrSideBySideViewer';

const DEFAULT_PREPROCESS: OcrPreprocessOptions = {
  autoRotate: false,
  grayscale: true,
  contrast: 15,
  useThreshold: false,
  threshold: 145,
  crop: { x: 0, y: 0, width: 1, height: 1 },
};

export function OcrPage() {
  const abortControllerRef = useRef<AbortController | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);

  const [queue, setQueue] = useState<OcrQueueItem[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [languages, setLanguages] = useState<OcrLanguageCode[]>(['eng']);
  const [cachedLangs, setCachedLangs] = useState<string[]>([]);
  const [preprocess, setPreprocess] = useState<OcrPreprocessOptions>(DEFAULT_PREPROCESS);
  const [previewPair, setPreviewPair] = useState<{ beforeUrl: string; afterUrl: string } | null>(
    null,
  );
  const [isRunning, setIsRunning] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [exportProgress, setExportProgress] = useState<ProgressEventData | null>(null);

  useEffect(() => {
    void getCachedLanguageCodes().then(setCachedLangs);
    return () => {
      abortControllerRef.current?.abort();
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const firstItem = queue[0] ?? null;

  // Live Before/After preview for preprocessing controls
  useEffect(() => {
    if (!firstItem) {
      setPreviewPair(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void generatePreprocessPreview(firstItem, preprocess)
        .then((pair) => {
          if (!cancelled) setPreviewPair(pair);
        })
        .catch(() => undefined);
    }, 200);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [firstItem, preprocess]);

  const handleFilesSelected = async (files: File[]) => {
    setError(null);
    const added: OcrQueueItem[] = [];

    try {
      for (const file of files) {
        const lower = file.name.toLowerCase();
        if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (!isPdfMagicBytes(bytes)) {
            setError(`"${file.name}" is not a valid PDF document.`);
            continue;
          }
          const pageCount = await inspectPdfPageCount(bytes, file.name);
          for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
            added.push({
              id: `${file.name}-p${pageNumber}-${crypto.randomUUID()}`,
              sourceName: file.name,
              kind: 'pdf-page',
              pageNumber,
              pdfBytes: bytes,
              status: 'queued',
            });
          }
        } else {
          added.push({
            id: `${file.name}-${crypto.randomUUID()}`,
            sourceName: file.name,
            kind: 'image',
            pageNumber: 1,
            file,
            status: 'queued',
          });
        }
      }

      if (added.length > 0) {
        setQueue((prev) => [...prev, ...added]);
        if (!selectedItemId) {
          setSelectedItemId(added[0].id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to queue files for OCR.');
    }
  };

  const openCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera capture requires HTTPS or localhost in a supported browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      cameraStreamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? `Camera unavailable: ${err.message}`
          : 'Could not access device camera.',
      );
    }
  };

  const closeCamera = () => {
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    setCameraOpen(false);
  };

  const captureCameraFrame = async () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/png'),
    );
    canvas.width = 0;
    canvas.height = 0;

    if (blob) {
      const file = new File([blob], `camera-scan-${Date.now()}.png`, {
        type: 'image/png',
      });
      await handleFilesSelected([file]);
      closeCamera();
    }
  };

  const toggleLanguage = (code: OcrLanguageCode) => {
    setLanguages((prev) => {
      if (prev.includes(code)) {
        return prev.length > 1 ? prev.filter((c) => c !== code) : prev;
      }
      return [...prev, code];
    });
  };

  const handlePrecacheLanguages = async () => {
    setError(null);
    try {
      await Promise.all(languages.map((code) => ensureLanguageCached(code)));
      setCachedLangs(await getCachedLanguageCodes());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to cache language pack.');
    }
  };

  const handleRunOcr = async () => {
    if (queue.length === 0 || languages.length === 0) return;
    setError(null);
    setIsRunning(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    // Reset queued items so user can re-run with updated preprocessing/languages
    const resetItems = queue.map((item) => ({
      ...item,
      status: 'queued' as const,
      errorMessage: undefined,
      result: undefined,
    }));
    setQueue(resetItems);

    try {
      await runOcrBatch({
        items: resetItems,
        languages,
        preprocess,
        signal: controller.signal,
        onItemUpdate: (id, patch) => {
          setQueue((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
        },
      });
      setCachedLangs(await getCachedLanguageCodes());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OCR batch failed.');
    } finally {
      setIsRunning(false);
      abortControllerRef.current = null;
    }
  };

  const handleCancelOcr = () => {
    abortControllerRef.current?.abort();
  };

  const handleUpdateWordText = (itemId: string, wordId: string, nextText: string) => {
    setQueue((prev) =>
      prev.map((item) => {
        if (item.id !== itemId || !item.result) return item;
        const nextWords = item.result.words.map((w) =>
          w.id === wordId ? { ...w, text: nextText } : w,
        );
        return {
          ...item,
          result: {
            ...item.result,
            words: nextWords,
            plainText: nextWords.map((w) => w.text).join(' '),
          },
        };
      }),
    );
  };

  const completedItems = useMemo(
    () => queue.filter((q) => q.status === 'done' && q.result),
    [queue],
  );

  const selectedResultItem =
    completedItems.find((q) => q.id === selectedItemId) ?? completedItems[0] ?? null;

  const combinedPlainText = useMemo(
    () =>
      buildPlainTextDocument(
        completedItems.map((item, idx) => ({
          pageNumber: idx + 1,
          text: item.result?.plainText ?? '',
        })),
      ),
    [completedItems],
  );

  const doneOrFailedCount = queue.filter(
    (q) => q.status === 'done' || q.status === 'error' || q.status === 'cancelled',
  ).length;
  const batchPercent = queue.length > 0 ? Math.round((doneOrFailedCount / queue.length) * 100) : 0;

  const handleCopyText = async () => {
    if (!combinedPlainText) return;
    await navigator.clipboard.writeText(combinedPlainText);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadTxt = () => {
    if (!combinedPlainText) return;
    saveAs(new Blob([combinedPlainText], { type: 'text/plain;charset=utf-8' }), 'ocr_text.txt');
  };

  const handleDownloadDocx = async () => {
    if (completedItems.length === 0) return;
    setIsExporting(true);
    try {
      const docxBytes = await pdfWorkerClient.buildDocx(
        completedItems.map((item, idx) => ({
          pageNumber: idx + 1,
          text: item.result?.plainText ?? '',
        })),
      );
      saveAs(
        new Blob([new Uint8Array(docxBytes)], {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        }),
        'ocr_document.docx',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'DOCX export failed.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDownloadSearchablePdf = async () => {
    if (completedItems.length === 0) return;
    setIsExporting(true);
    try {
      const fontAssets = await loadLocalNotoFontAssets();
      const pdfBytes = await pdfWorkerClient.buildSearchablePdf(
        completedItems.map((item, idx) => ({
          pageNumber: idx + 1,
          imageBytes: item.result!.exportImageBytes,
          imageMime: item.result!.exportImageMime,
          imageWidthPx: item.result!.imageWidthPx,
          imageHeightPx: item.result!.imageHeightPx,
          dpi: item.result!.dpi,
          words: item.result!.words,
        })),
        fontAssets.notoRegular,
        setExportProgress,
      );
      saveAs(new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' }), 'searchable_ocr.pdf');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Searchable PDF export failed.');
    } finally {
      setIsExporting(false);
      setExportProgress(null);
    }
  };

  const crop = preprocess.crop ?? { x: 0, y: 0, width: 1, height: 1 };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">OCR Scanner & Searchable PDF</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Extract text from images (JPG/PNG/WebP/HEIC), scanned PDFs (300 DPI), or camera capture
            with offline Tesseract.js workers.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void openCamera()}
          disabled={isRunning}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Camera className="h-4 w-4" aria-hidden="true" />
          Camera Capture
        </button>
      </div>

      <ErrorAlert message={error} onDismiss={() => setError(null)} />

      {cameraOpen && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Camera Preview</span>
            <button
              type="button"
              onClick={closeCamera}
              aria-label="Close camera"
              className="rounded-lg p-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="w-full max-h-80 rounded-xl bg-black object-contain"
          />
          <button
            type="button"
            onClick={() => void captureCameraFrame()}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 text-sm cursor-pointer"
          >
            Capture Frame
          </button>
        </div>
      )}

      <FileDropzone
        accept=".pdf,application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
        multiple
        disabled={isRunning}
        label="Drop images or scanned PDFs for OCR"
        hint="Supports JPG, PNG, WebP, HEIC, and multi-page PDFs (rasterized at 300 DPI)"
        onFilesSelected={handleFilesSelected}
        onError={setError}
      />

      {/* Language & Pre-processing Configuration */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Languages (Self-Hosted & Offline Cached)</h2>
            <button
              type="button"
              onClick={() => void handlePrecacheLanguages()}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              Cache selected offline
            </button>
          </div>

          <div className="flex flex-wrap gap-3">
            {SUPPORTED_OCR_LANGUAGES.map((lang) => {
              const active = languages.includes(lang.code);
              const isCached = cachedLangs.includes(lang.code);
              return (
                <label
                  key={lang.code}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm cursor-pointer ${
                    active
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggleLanguage(lang.code)}
                  />
                  <span>{lang.label}</span>
                  {isCached && (
                    <span className="rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-1.5 py-0.5 text-[10px] font-semibold">
                      Cached
                    </span>
                  )}
                </label>
              );
            })}
          </div>

          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
            <h3 className="font-semibold text-sm">Pre-processing</h3>

            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preprocess.autoRotate}
                  onChange={(e) =>
                    setPreprocess((p) => ({ ...p, autoRotate: e.target.checked }))
                  }
                />
                Auto-rotate / deskew
              </label>

              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preprocess.grayscale}
                  onChange={(e) =>
                    setPreprocess((p) => ({ ...p, grayscale: e.target.checked }))
                  }
                />
                Grayscale
              </label>

              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={preprocess.useThreshold}
                  onChange={(e) =>
                    setPreprocess((p) => ({ ...p, useThreshold: e.target.checked }))
                  }
                />
                Binarize (Threshold)
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span>Contrast: {preprocess.contrast}</span>
                <input
                  type="range"
                  min={-50}
                  max={80}
                  value={preprocess.contrast}
                  onChange={(e) =>
                    setPreprocess((p) => ({ ...p, contrast: Number(e.target.value) }))
                  }
                  className="w-full"
                />
              </label>

              {preprocess.useThreshold && (
                <label className="space-y-1">
                  <span>Threshold: {preprocess.threshold}</span>
                  <input
                    type="range"
                    min={60}
                    max={220}
                    value={preprocess.threshold}
                    onChange={(e) =>
                      setPreprocess((p) => ({ ...p, threshold: Number(e.target.value) }))
                    }
                    className="w-full"
                  />
                </label>
              )}
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="space-y-1">
                <span>Crop Left ({Math.round(crop.x * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={40}
                  value={Math.round(crop.x * 100)}
                  onChange={(e) => {
                    const left = Number(e.target.value) / 100;
                    setPreprocess((p) => ({
                      ...p,
                      crop: {
                        ...crop,
                        x: left,
                        width: Math.max(0.2, Math.min(1 - left, crop.width)),
                      },
                    }));
                  }}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <span>Crop Top ({Math.round(crop.y * 100)}%)</span>
                <input
                  type="range"
                  min={0}
                  max={40}
                  value={Math.round(crop.y * 100)}
                  onChange={(e) => {
                    const top = Number(e.target.value) / 100;
                    setPreprocess((p) => ({
                      ...p,
                      crop: {
                        ...crop,
                        y: top,
                        height: Math.max(0.2, Math.min(1 - top, crop.height)),
                      },
                    }));
                  }}
                  className="w-full"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Live Before / After Preview */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="text-sm font-semibold">Live Pre-processing Preview</h2>
          {previewPair ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <p className="text-xs text-slate-500">Original</p>
                <img
                  src={previewPair.beforeUrl}
                  alt="Original before preprocessing"
                  className="w-full h-48 object-contain rounded-lg bg-slate-100 dark:bg-slate-950"
                />
              </div>
              <div className="space-y-1">
                <p className="text-xs text-slate-500">Pre-processed</p>
                <img
                  src={previewPair.afterUrl}
                  alt="After preprocessing"
                  className="w-full h-48 object-contain rounded-lg bg-slate-100 dark:bg-slate-950"
                />
              </div>
            </div>
          ) : (
            <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-400">
              Add an image or PDF to preview pre-processing filters
            </div>
          )}
        </div>
      </div>

      {/* Batch Queue */}
      {queue.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold">
              Batch Queue ({queue.length} page{queue.length === 1 ? '' : 's'})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {!isRunning ? (
                <button
                  type="button"
                  onClick={() => void handleRunOcr()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 text-sm cursor-pointer"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  Run OCR
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleCancelOcr}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold px-4 py-2 text-sm cursor-pointer"
                >
                  <Square className="h-4 w-4" aria-hidden="true" />
                  Cancel
                </button>
              )}

              <button
                type="button"
                disabled={isRunning}
                onClick={() => {
                  setQueue([]);
                  setSelectedItemId(null);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 disabled:opacity-40 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Clear
              </button>
            </div>
          </div>

          {isRunning && (
            <ProgressBar
              progress={{
                percent: batchPercent,
                current: doneOrFailedCount,
                total: queue.length,
                stage: `Recognizing ${doneOrFailedCount} of ${queue.length} pages...`,
              }}
            />
          )}

          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 max-h-52 overflow-y-auto">
            {queue.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => item.result && setSelectedItemId(item.id)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs ${
                  selectedResultItem?.id === item.id
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate font-medium">
                    {item.sourceName} {item.kind === 'pdf-page' ? `(p.${item.pageNumber})` : ''}
                  </div>
                  {item.errorMessage && (
                    <div className="truncate text-[11px] text-red-600">{item.errorMessage}</div>
                  )}
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    item.status === 'done'
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : item.status === 'error'
                        ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                        : item.status === 'recognizing' || item.status === 'preprocessing'
                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {item.status}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Results: Side-by-Side Viewer + Exports */}
      {completedItems.length > 0 && selectedResultItem?.result && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold">Recognized Results</h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleCopyText()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy All Text'}
              </button>
              <button
                type="button"
                onClick={handleDownloadTxt}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" />
                Download .txt
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleDownloadDocx()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" />
                Download .docx
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => void handleDownloadSearchablePdf()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3.5 py-1.5 text-xs shadow-sm cursor-pointer"
              >
                Download Searchable PDF
              </button>
            </div>
          </div>

          {exportProgress && <ProgressBar progress={exportProgress} />}

          <OcrSideBySideViewer
            pageResult={selectedResultItem.result}
            onUpdateWordText={(wordId, nextText) =>
              handleUpdateWordText(selectedResultItem.id, wordId, nextText)
            }
          />

          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <label htmlFor="ocr-plain-text" className="block text-xs font-semibold text-slate-500">
              Combined Plain Text Output
            </label>
            <textarea
              id="ocr-plain-text"
              readOnly
              rows={5}
              value={combinedPlainText}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs font-mono"
            />
          </div>
        </div>
      )}
    </div>
  );
}
