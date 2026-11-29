import { Link } from 'react-router-dom';
import {
  FileImage,
  FileKey2,
  FileOutput,
  FilePlus2,
  FileSignature,
  Grid,
  Minimize2,
  PenSquare,
  RefreshCw,
  ScanText,
  Scissors,
  ShieldCheck,
} from 'lucide-react';

const TOOLS = [
  {
    to: '/editor',
    title: 'PDF Editor',
    description: 'Add text, overlay-edit existing text, draw, highlight, fill forms, and permanently redact.',
    icon: PenSquare,
  },
  {
    to: '/ocr',
    title: 'OCR Scanner',
    description: 'Recognize text from images, scanned PDFs (300 DPI), or camera and export searchable PDFs or DOCX.',
    icon: ScanText,
  },
  {
    to: '/sign',
    title: 'E-Sign PDF',
    description: 'Draw, type, or upload signatures; store encrypted locally; place Signer 2 placeholders; or sign with .p12/.pfx.',
    icon: FileSignature,
  },
  {
    to: '/convert',
    title: 'File Converter Hub',
    description: 'Magic-byte auto-detected conversion for images, DOCX/MD, spreadsheets, JSON/YAML/XML/CSV, and audio/video.',
    icon: RefreshCw,
  },
  {
    to: '/merge',
    title: 'Merge PDFs',
    description: 'Combine multiple PDFs, reorder via drag-and-drop, and preview thumbnails.',
    icon: FilePlus2,
  },
  {
    to: '/split',
    title: 'Split PDF',
    description: 'Split by page ranges, every N pages, or extract visually selected pages.',
    icon: Scissors,
  },
  {
    to: '/organize',
    title: 'Reorder, Rotate & Delete',
    description: 'Rearrange pages via drag-and-drop, rotate individual pages, or remove unwanted ones.',
    icon: Grid,
  },
  {
    to: '/compress',
    title: 'Compress PDF',
    description: 'Downscale and re-encode pages at Low, Medium, or High quality with size comparison.',
    icon: Minimize2,
  },
  {
    to: '/protect',
    title: 'Protect & Unlock',
    description: 'Encrypt PDFs with a password (AES-256) or remove a password you know.',
    icon: FileKey2,
  },
  {
    to: '/pdf-to-images',
    title: 'PDF to Images',
    description: 'Export every PDF page as PNG or JPEG and download them in a ZIP archive.',
    icon: FileOutput,
  },
  {
    to: '/images-to-pdf',
    title: 'Images to PDF',
    description: 'Turn PNG and JPEG images into a PDF with configurable page sizes and margins.',
    icon: FileImage,
  },
];

export function HomePage() {
  return (
    <div className="space-y-8">
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm">
        <div className="inline-flex items-center gap-2 rounded-full bg-emerald-50 dark:bg-emerald-950/70 px-3 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 mb-4">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          100% Client-Side • Zero Uploads
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
          Private PDF utilities right in your browser
        </h1>
        <p className="mt-2 max-w-2xl text-sm sm:text-base text-slate-600 dark:text-slate-400">
          Every operation runs locally using Web Workers and WebAssembly. Your documents never
          leave your device, work offline once loaded, and support files up to 200 MB.
        </p>
      </section>

      <section aria-label="Available PDF tools" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {TOOLS.map((tool) => {
          const Icon = tool.icon;
          return (
            <Link
              key={tool.to}
              to={tool.to}
              className="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm hover:border-blue-500 dark:hover:border-blue-500 transition-colors"
            >
              <div className="mb-3 inline-flex rounded-xl bg-blue-50 dark:bg-blue-950/70 p-2.5 text-blue-600 dark:text-blue-400 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="font-semibold text-base text-slate-900 dark:text-slate-100">
                {tool.title}
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {tool.description}
              </p>
            </Link>
          );
        })}
      </section>
    </div>
  );
}
