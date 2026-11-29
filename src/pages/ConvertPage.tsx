import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { saveAs } from 'file-saver';
import {
  Archive,
  ArrowRight,
  Download,
  ExternalLink,
  Info,
  Play,
  Trash2,
} from 'lucide-react';
import {
  createDefaultConverterRegistry,
  detectFileFormatByMagicBytes,
} from '../core/converter';
import type { Converter, ConverterOptions, DetectedFileInfo } from '../core/converter';
import { formatBytes, sanitizeBaseName } from '../core/validation';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';

interface ConvertJobItem {
  id: string;
  file: File;
  detected: DetectedFileInfo;
  availableTargets: Array<{ format: string; converter: Converter }>;
  targetFormat: string;
  status: 'ready' | 'converting' | 'done' | 'error';
  progressPercent: number;
  progressStage: string;
  outputBlob?: Blob;
  outputName?: string;
  inputPreviewUrl?: string;
  outputPreviewUrl?: string;
  errorMessage?: string;
}

const IMAGE_FORMATS = new Set(['png', 'jpg', 'webp', 'avif', 'bmp', 'gif', 'svg', 'heic']);
const MEDIA_FORMATS = new Set(['mp4', 'mov', 'webm', 'mkv', 'gif', 'mp3', 'wav', 'm4a', 'ogg']);
const DATA_FORMATS = new Set(['json', 'yaml', 'xml', 'csv']);

export function ConvertPage() {
  const registry = useMemo(() => createDefaultConverterRegistry(), []);

  const [jobs, setJobs] = useState<ConvertJobItem[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  // Shared format options
  const [quality, setQuality] = useState(0.88);
  const [maxWidth, setMaxWidth] = useState<string>('');
  const [maxHeight, setMaxHeight] = useState<string>('');
  const [stripExif, setStripExif] = useState(true);
  const [prettyPrint, setPrettyPrint] = useState(true);
  const [mediaPreset, setMediaPreset] = useState<ConverterOptions['mediaPreset']>('default');

  useEffect(() => {
    return () => {
      jobs.forEach((j) => {
        if (j.inputPreviewUrl) URL.revokeObjectURL(j.inputPreviewUrl);
        if (j.outputPreviewUrl) URL.revokeObjectURL(j.outputPreviewUrl);
      });
    };
  }, [jobs]);

  const handleFilesSelected = async (files: File[]) => {
    setGlobalError(null);
    const added: ConvertJobItem[] = [];

    for (const file of files) {
      const sliceBuf = new Uint8Array(await file.slice(0, Math.min(file.size, 65536)).arrayBuffer());
      const detected = detectFileFormatByMagicBytes(sliceBuf, file.name);
      const targets = registry.getTargetFormats(detected.format);

      const inputPreviewUrl =
        IMAGE_FORMATS.has(detected.format) && detected.format !== 'heic'
          ? URL.createObjectURL(file)
          : undefined;

      added.push({
        id: `conv-${crypto.randomUUID()}`,
        file,
        detected,
        availableTargets: targets,
        targetFormat: targets[0]?.format ?? '',
        status: 'ready',
        progressPercent: 0,
        progressStage: '',
        inputPreviewUrl,
      });
    }

    setJobs((prev) => [...prev, ...added]);
  };

  const updateJob = (id: string, patch: Partial<ConvertJobItem>) => {
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  };

  const removeJob = (id: string) => {
    setJobs((prev) => {
      const target = prev.find((j) => j.id === id);
      if (target?.inputPreviewUrl) URL.revokeObjectURL(target.inputPreviewUrl);
      if (target?.outputPreviewUrl) URL.revokeObjectURL(target.outputPreviewUrl);
      return prev.filter((j) => j.id !== id);
    });
  };

  const runBatch = async () => {
    if (jobs.length === 0) return;
    setIsRunning(true);
    setGlobalError(null);

    let notoFontBytes: Uint8Array | undefined;
    const needsPdfFont = jobs.some((j) => j.targetFormat === 'pdf');
    if (needsPdfFont) {
      try {
        const res = await fetch('/fonts/noto-sans/NotoSans_400Regular.ttf');
        if (res.ok) notoFontBytes = new Uint8Array(await res.arrayBuffer());
      } catch {
        // fallback to Helvetica inside layout engine
      }
    }

    for (const job of jobs) {
      if (!job.targetFormat) {
        updateJob(job.id, {
          status: 'error',
          errorMessage: `No supported target format available for ${job.detected.format.toUpperCase()}.`,
        });
        continue;
      }

      try {
        updateJob(job.id, {
          status: 'converting',
          progressPercent: 5,
          progressStage: 'Starting...',
          errorMessage: undefined,
        });

        const converter = registry.getConverter(job.detected.format, job.targetFormat);
        const options: ConverterOptions = {
          targetFormat: job.targetFormat,
          quality,
          maxWidth: maxWidth ? Number(maxWidth) : undefined,
          maxHeight: maxHeight ? Number(maxHeight) : undefined,
          stripExif,
          prettyPrint,
          mediaPreset,
          notoFontBytes,
        };

        const outBlob = await converter.run(job.file, options, (percent, stage) => {
          updateJob(job.id, {
            progressPercent: percent,
            progressStage: stage ?? 'Converting...',
          });
        });

        const base = sanitizeBaseName(job.file.name.replace(/\.[^.]+$/, ''));
        const ext = outBlob.type === 'application/zip' ? 'zip' : job.targetFormat;
        const outputName = `${base}.${ext}`;
        const outputPreviewUrl = IMAGE_FORMATS.has(job.targetFormat) && outBlob.type.startsWith('image/')
          ? URL.createObjectURL(outBlob)
          : undefined;

        updateJob(job.id, {
          status: 'done',
          progressPercent: 100,
          progressStage: 'Done',
          outputBlob: outBlob,
          outputName,
          outputPreviewUrl,
        });
      } catch (err) {
        // Error isolated per file so remaining batch items continue
        updateJob(job.id, {
          status: 'error',
          errorMessage: err instanceof Error ? err.message : 'Conversion failed.',
        });
      }
    }

    setIsRunning(false);
  };

  const completedJobs = jobs.filter((j) => j.status === 'done' && j.outputBlob && j.outputName);

  const handleDownloadZip = async () => {
    if (completedJobs.length === 0) return;
    try {
      const { createZipArchive } = await import('../core/zip');
      const entries = await Promise.all(
        completedJobs.map(async (j) => ({
          name: j.outputName!,
          bytes: new Uint8Array(await j.outputBlob!.arrayBuffer()),
        })),
      );
      const zipBytes = await createZipArchive(entries);
      saveAs(new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' }), 'converted_files.zip');
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Failed to build ZIP archive.');
    }
  };

  const hasImageJob = jobs.some((j) => IMAGE_FORMATS.has(j.detected.format));
  const hasMediaJob = jobs.some((j) => MEDIA_FORMATS.has(j.detected.format));
  const hasDataJob = jobs.some((j) => DATA_FORMATS.has(j.detected.format));
  const activeFidelityNotices = Array.from(
    new Set(
      jobs
        .map((j) =>
          j.targetFormat && registry.hasPair(j.detected.format, j.targetFormat)
            ? registry.getConverter(j.detected.format, j.targetFormat).fidelityNotice
            : undefined,
        )
        .filter((n): n is string => Boolean(n)),
    ),
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">File Converter Hub</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Drop any file — format is auto-detected by magic bytes, converted locally with lazy-loaded
          engines, and supports batch ZIP export.
        </p>
      </div>

      <ErrorAlert message={globalError} onDismiss={() => setGlobalError(null)} />

      <FileDropzone
        accept="*"
        multiple
        disabled={isRunning}
        label="Drop files to detect format and convert"
        hint="Images (HEIC/WebP/AVIF/PNG/JPG/BMP/GIF/SVG), Documents (DOCX/MD/TXT/HTML), Spreadsheets (XLSX/XLS/CSV), Data (JSON/YAML/XML), Media (MP4/MOV/WebM/MKV/MP3/WAV/M4A/OGG), or PDF"
        onFilesSelected={(files) => void handleFilesSelected(files)}
        onError={setGlobalError}
      />

      {jobs.length > 0 && (
        <div className="space-y-4">
          {/* Context-sensitive Options */}
          {(hasImageJob || hasMediaJob || hasDataJob) && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 text-xs">
              {hasImageJob && (
                <>
                  <label className="space-y-1">
                    <span className="font-semibold">Image Quality: {Math.round(quality * 100)}%</span>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={quality}
                      onChange={(e) => setQuality(Number(e.target.value))}
                      className="w-full"
                    />
                  </label>
                  <div className="flex gap-2">
                    <label className="flex-1 space-y-1">
                      <span className="font-semibold">Max Width (px)</span>
                      <input
                        type="number"
                        placeholder="Original"
                        value={maxWidth}
                        onChange={(e) => setMaxWidth(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                      />
                    </label>
                    <label className="flex-1 space-y-1">
                      <span className="font-semibold">Max Height (px)</span>
                      <input
                        type="number"
                        placeholder="Original"
                        value={maxHeight}
                        onChange={(e) => setMaxHeight(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                      />
                    </label>
                  </div>
                  <label className="inline-flex items-center gap-2 self-center cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={stripExif}
                      onChange={(e) => setStripExif(e.target.checked)}
                    />
                    Strip EXIF metadata (via Canvas re-encode)
                  </label>
                </>
              )}

              {hasMediaJob && (
                <label className="space-y-1">
                  <span className="font-semibold">Audio/Video Preset</span>
                  <select
                    value={mediaPreset}
                    onChange={(e) =>
                      setMediaPreset(e.target.value as ConverterOptions['mediaPreset'])
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                  >
                    <option value="default">Standard Quality</option>
                    <option value="whatsapp">Compress for WhatsApp (720p CRF 28)</option>
                    <option value="high">High Quality (CRF 18)</option>
                    <option value="audio">Audio Only</option>
                  </select>
                </label>
              )}

              {hasDataJob && (
                <label className="inline-flex items-center gap-2 self-center cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={prettyPrint}
                    onChange={(e) => setPrettyPrint(e.target.checked)}
                  />
                  Pretty-print JSON / YAML / XML
                </label>
              )}
            </div>
          )}

          {activeFidelityNotices.map((notice) => (
            <div
              key={notice}
              className="flex items-start gap-2.5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200"
            >
              <Info className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          ))}

          {/* Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void runBatch()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-4 py-2 text-sm cursor-pointer"
              >
                <Play className="h-4 w-4" />
                {isRunning ? 'Converting...' : `Convert ${jobs.length} File${jobs.length === 1 ? '' : 's'}`}
              </button>

              {completedJobs.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleDownloadZip()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-semibold px-4 py-2 text-sm cursor-pointer"
                >
                  <Archive className="h-4 w-4" />
                  Download All as ZIP ({completedJobs.length})
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={isRunning}
              onClick={() => setJobs([])}
              className="text-xs font-medium text-slate-500 hover:text-red-600 cursor-pointer"
            >
              Clear queue
            </button>
          </div>

          {/* Per-file cards */}
          <div className="space-y-3">
            {jobs.map((job) => (
              <div
                key={job.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold">{job.file.name}</span>
                      <span className="rounded-full bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 px-2 py-0.5 text-[11px] font-bold uppercase">
                        {job.detected.format}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        ({job.detected.confidence}) • {formatBytes(job.file.size)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <ArrowRight className="h-4 w-4 text-slate-400" aria-hidden="true" />
                    <select
                      aria-label={`Target format for ${job.file.name}`}
                      value={job.targetFormat}
                      disabled={isRunning || job.availableTargets.length === 0}
                      onChange={(e) =>
                        updateJob(job.id, {
                          targetFormat: e.target.value,
                          status: 'ready',
                          outputBlob: undefined,
                        })
                      }
                      className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-semibold uppercase"
                    >
                      {job.availableTargets.length === 0 ? (
                        <option value="">Unsupported</option>
                      ) : (
                        job.availableTargets.map((t) => (
                          <option key={t.format} value={t.format}>
                            {t.format.toUpperCase()}
                          </option>
                        ))
                      )}
                    </select>

                    {job.detected.format === 'pdf' && (
                      <Link
                        to="/ocr"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        OCR <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}

                    {IMAGE_FORMATS.has(job.detected.format) && (
                      <Link
                        to="/ocr"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Run OCR <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}

                    <button
                      type="button"
                      disabled={isRunning}
                      onClick={() => removeJob(job.id)}
                      aria-label={`Remove ${job.file.name}`}
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {job.status === 'converting' && (
                  <ProgressBar
                    progress={{
                      percent: job.progressPercent,
                      current: job.progressPercent,
                      total: 100,
                      stage: job.progressStage,
                    }}
                  />
                )}

                {job.status === 'error' && job.errorMessage && (
                  <ErrorAlert message={job.errorMessage} />
                )}

                {job.status === 'done' && job.outputBlob && job.outputName && (
                  <div className="space-y-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span>
                        Output: <strong>{job.outputName}</strong> ({formatBytes(job.outputBlob.size)})
                      </span>
                      <button
                        type="button"
                        onClick={() => saveAs(job.outputBlob!, job.outputName!)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-1.5 cursor-pointer"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </button>
                    </div>

                    {job.inputPreviewUrl && job.outputPreviewUrl && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <p className="text-[11px] text-slate-500 mb-1">
                            Before ({formatBytes(job.file.size)})
                          </p>
                          <img
                            src={job.inputPreviewUrl}
                            alt="Before conversion"
                            className="h-32 w-full object-contain rounded bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div>
                          <p className="text-[11px] text-slate-500 mb-1">
                            After ({formatBytes(job.outputBlob.size)})
                          </p>
                          <img
                            src={job.outputPreviewUrl}
                            alt="After conversion"
                            className="h-32 w-full object-contain rounded bg-white dark:bg-slate-950"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
