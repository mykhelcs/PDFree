# PDF Toolkit

A 100% client-side PDF utility suite built with React, Vite, TypeScript, and Tailwind CSS. Every operation runs locally in the browser via Web Workers and self-hosted `pdfjs-dist` / `pdf-lib` assets — **your files never leave your device**.

## Features (Prompt 1)

- **PDF Editor (`/editor`)**: Virtualized Konva overlay editor with Unicode Noto Sans & standard fonts, explicit Overlay Editing for existing PDF text, annotations/shapes/freehand/images, AcroForm filling & flatten option, permanent rasterized redaction, Undo/Redo, multi-select, copy/paste, and IndexedDB autosave. See [docs/EDITOR_DESIGN.md](docs/EDITOR_DESIGN.md).
- **OCR Scanner (`/ocr`)**: Client-side `tesseract.js` Web Worker pool with self-hosted English (`eng`) & Filipino/Tagalog (`tgl`) packs cached in IndexedDB, 300 DPI PDF rasterization, live pre-processing preview, side-by-side confidence viewer, and Plain Text / `.txt` / `.docx` / Searchable PDF export.
- **E-Sign PDF (`/sign`)**: Draw (`signature_pad` with stylus palm-rejection option), type (6 bundled handwriting fonts), or upload signatures with background removal; Web Crypto AES-GCM encrypted IndexedDB vault; Signer 2 placeholder round-trips; optional SHA-256 Audit Page; and separate `.p12`/`.pfx` cryptographic signing (`node-forge`).
- **File Converter Hub (`/convert`)**: Plugin-style `ConverterRegistry` with magic-byte detection, lazy-loaded engines for Images (`heic2any`/Canvas/BMP/SVG), Documents (`mammoth`/`marked` → PDF/HTML/TXT), Spreadsheets (SheetJS → XLSX/CSV/JSON/PDF), Data (`JSON/YAML/XML/CSV`), Audio/Video (`ffmpeg.wasm` with single-thread fallback), and PDF tool links.
- **Merge (`/merge`)**: Drag-and-drop multiple PDFs, reorder via drag or keyboard buttons, preview thumbnails, and merge.
- **Split (`/split`)**: Split by page ranges (`1-3, 5, 7-9`), every `N` pages, or visually selected thumbnails; download individual PDFs or all parts as a ZIP archive.
- **Organize (`/organize`)**: Reorder pages via drag-and-drop or keyboard arrows, rotate per page (`90°` CW/CCW), and delete unwanted pages.
- **Compress (`/compress`)**: Downscale and re-encode pages as JPEG at selectable quality (`Low`, `Medium`, `High`) with before/after size comparison.
- **Protect & Unlock (`/protect`)**: Encrypt PDFs with AES-256 passwords or remove a known password.
- **PDF to Images (`/pdf-to-images`)**: Export pages as PNG or JPG at selectable resolution into a ZIP archive.
- **Images to PDF (`/images-to-pdf`)**: Combine PNG/JPEG images into a PDF with configurable page size (`A4`, `Letter`, `Legal`, `Fit`) and margins.

## Architecture

- `src/core/`: Pure deterministic TypeScript functions with zero UI dependencies (`mergePdfs`, `splitPdf`, `organizePdf`, `protectPdf`, `unlockPdf`, `imagesToPdf`, `buildCompressedPdfFromJpegs`, `createZipArchive`, `validation`).
- `src/workers/`: Web Worker (`pdf.worker.ts`) running `pdf-lib`, `@cantoo/pdf-lib`, and `jszip` off the main thread.
- `src/services/`: Browser PDF rendering adapter (`pdfRenderer.ts`) using self-hosted `/pdfjs/pdf.worker.min.mjs`, `/pdfjs/cmaps/`, and `/pdfjs/standard_fonts/`, plus typed `workerClient.ts`.
- `src/components/` & `src/pages/`: Mobile-first, keyboard-accessible React UI with light/dark mode.

## Local Development

```bash
npm install
npm run dev
```

Vitest unit tests for `/src/core`:

```bash
npm test
```

## Docker Deployment (COOP / COEP Ready)

```bash
docker compose up -d --build
# Open http://localhost:8080
```

All runtime assets (`pdf.worker.min.mjs`, CMaps, standard fonts) are copied into `public/pdfjs/` by `scripts/copy-assets.mjs` during `postinstall` and `npm run build` so zero external CDN calls are made under `Cross-Origin-Embedder-Policy: require-corp`.

## Contributing: Adding a Converter (< 20 Lines)

Create a plugin file in `src/core/converter/converters/` implementing the `Converter` interface and register it inside `createDefaultConverterRegistry()` in `src/core/converter/index.ts`:

```ts
import type { Converter } from '../types';

export const myConverter: Converter = {
  id: 'txt-upper',
  from: ['txt'],
  to: ['txt'],
  async run(file, _options, onProgress) {
    onProgress?.(50, 'Transforming...');
    const text = (await file.text()).toUpperCase();
    onProgress?.(100, 'Done');
    return new Blob([text], { type: 'text/plain;charset=utf-8' });
  },
};
```

Always dynamically `import(...)` heavy third-party libraries inside `run()` so the initial bundle stays under 200 KB.

## OCR Accuracy Tips

- **Use 300 DPI or sharp, well-lit photos**: Scanned PDFs are automatically rasterized at 300 DPI; for phone photos, avoid shadows and skewed angles.
- **Enable Grayscale + Contrast (or Binarize)** on faint or uneven-background receipts and photocopies, checking the live Before/After preview before running OCR.
- **Use Auto-rotate / Deskew** when pages are slightly tilted (`±10°`).
- **Select only the needed languages**: Choosing `eng` + `tgl` helps Filipino/English mixed documents, whereas selecting extra unused languages increases ambiguity.

## Known Limitations

- **OCR Layout Limits**: Tesseract LSTM struggles with **handwriting**, **complex multi-cell tables** (column alignment is flattened to reading order), and **severely rotated / multi-column magazine layouts**.
- **200 MB Browser Limit**: Processing runs inside browser memory; very large documents (>200 MB) or hundreds of high-DPI pages can hit tab memory limits on low-RAM mobile devices.
- **Compression Rasterizes Pages**: The Compress tool re-renders pages into downscaled JPEG images, which flattens selectable text and vector graphics; already-compact text-only PDFs may occasionally grow if compressed at High quality.
- **Encrypted PDFs in Other Tools**: Encrypted PDFs must first be unlocked in **Protect / Unlock** before merging, splitting, organizing, compressing, or exporting to images.
- **LAN / Mobile HTTP**: Browser APIs that require a secure context (`SharedArrayBuffer`, Camera, Web Crypto) work on `http://localhost:8080` but require HTTPS when accessed from another device over a LAN IP.
