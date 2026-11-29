import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent, KeyboardEvent } from 'react';
import { Upload } from 'lucide-react';
import { MAX_FILE_SIZE_BYTES, formatBytes } from '../core/validation';

interface FileDropzoneProps {
  accept: string;
  multiple?: boolean;
  label: string;
  hint?: string;
  disabled?: boolean;
  onFilesSelected: (files: File[]) => void;
  onError?: (message: string) => void;
}

export function FileDropzone({
  accept,
  multiple = false,
  label,
  hint,
  disabled = false,
  onFilesSelected,
  onError,
}: FileDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);

    const oversized = files.find((f) => f.size > MAX_FILE_SIZE_BYTES);
    if (oversized) {
      onError?.(
        `"${oversized.name}" (${formatBytes(oversized.size)}) exceeds the ${formatBytes(MAX_FILE_SIZE_BYTES)} browser limit.`,
      );
      return;
    }

    const empty = files.find((f) => f.size === 0);
    if (empty) {
      onError?.(`"${empty.name}" is empty (0 bytes).`);
      return;
    }

    onFilesSelected(multiple ? files : [files[0]]);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (disabled) return;
    handleFiles(e.dataTransfer.files);
  };

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    handleFiles(e.target.files);
    e.target.value = '';
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      inputRef.current?.click();
    }
  };

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-disabled={disabled}
      onClick={() => !disabled && inputRef.current?.click()}
      onKeyDown={handleKeyDown}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
      className={`group relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 sm:p-10 text-center transition-colors cursor-pointer select-none ${
        disabled
          ? 'opacity-50 cursor-not-allowed border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900'
          : isDragging
            ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40'
            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900/60 hover:border-blue-400 dark:hover:border-blue-500 hover:bg-slate-50 dark:hover:bg-slate-900'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        onChange={handleChange}
        className="sr-only"
      />
      <div className="mb-3 rounded-full bg-blue-50 dark:bg-blue-950 p-3 text-blue-600 dark:text-blue-400">
        <Upload className="h-6 w-6" aria-hidden="true" />
      </div>
      <p className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100">{label}</p>
      <p className="mt-1 text-xs sm:text-sm text-slate-500 dark:text-slate-400">
        {hint ?? `Drag & drop here, or click/press Enter to browse (max ${formatBytes(MAX_FILE_SIZE_BYTES)})`}
      </p>
    </div>
  );
}
