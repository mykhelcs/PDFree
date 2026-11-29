import { saveAs } from 'file-saver';
import { Download } from 'lucide-react';
import { formatBytes } from '../core/validation';

interface DownloadButtonProps {
  bytes: Uint8Array;
  fileName: string;
  mimeType?: string;
  label?: string;
  className?: string;
}

export function DownloadButton({
  bytes,
  fileName,
  mimeType = 'application/pdf',
  label,
  className = '',
}: DownloadButtonProps) {
  const handleDownload = () => {
    const safeBytes = new Uint8Array(bytes);
    const blob = new Blob([safeBytes], { type: mimeType });
    saveAs(blob, fileName);
  };

  return (
    <button
      type="button"
      onClick={handleDownload}
      className={`inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-semibold px-4 py-2.5 text-sm shadow-sm transition-colors cursor-pointer ${className}`}
    >
      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{label ?? `Download ${fileName}`}</span>
      <span className="text-xs opacity-90 font-normal">({formatBytes(bytes.byteLength)})</span>
    </button>
  );
}
