import { cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const publicPdfjsDir = resolve(rootDir, 'public', 'pdfjs');

mkdirSync(publicPdfjsDir, { recursive: true });

const workerCandidates = [
  resolve(rootDir, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs'),
  resolve(rootDir, 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.mjs'),
];

const workerSrc = workerCandidates.find((candidate) => existsSync(candidate));
if (workerSrc) {
  cpSync(workerSrc, resolve(publicPdfjsDir, 'pdf.worker.min.mjs'));
} else {
  console.warn('[copy-assets] pdfjs-dist worker not found yet; skipping.');
}

const cmapsSrc = resolve(rootDir, 'node_modules', 'pdfjs-dist', 'cmaps');
if (existsSync(cmapsSrc)) {
  cpSync(cmapsSrc, resolve(publicPdfjsDir, 'cmaps'), { recursive: true });
}

const standardFontsSrc = resolve(rootDir, 'node_modules', 'pdfjs-dist', 'standard_fonts');
if (existsSync(standardFontsSrc)) {
  cpSync(standardFontsSrc, resolve(publicPdfjsDir, 'standard_fonts'), { recursive: true });
}

const publicFontsDir = resolve(rootDir, 'public', 'fonts', 'noto-sans');
mkdirSync(publicFontsDir, { recursive: true });

const notoBase = resolve(rootDir, 'node_modules', '@expo-google-fonts', 'noto-sans');
const notoFiles = [
  ['400Regular', 'NotoSans_400Regular.ttf'],
  ['700Bold', 'NotoSans_700Bold.ttf'],
  ['400Regular_Italic', 'NotoSans_400Regular_Italic.ttf'],
  ['700Bold_Italic', 'NotoSans_700Bold_Italic.ttf'],
];

for (const [folder, fileName] of notoFiles) {
  const src = resolve(notoBase, folder, fileName);
  if (existsSync(src)) {
    cpSync(src, resolve(publicFontsDir, fileName));
  }
}

// Self-hosted Tesseract.js worker, WASM core, and language data (eng, tgl)
const publicTesseractDir = resolve(rootDir, 'public', 'tesseract');
const publicTesseractCoreDir = resolve(publicTesseractDir, 'core');
const publicTesseractLangDir = resolve(publicTesseractDir, 'lang');
mkdirSync(publicTesseractCoreDir, { recursive: true });
mkdirSync(publicTesseractLangDir, { recursive: true });

const tesseractWorkerSrc = resolve(rootDir, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js');
if (existsSync(tesseractWorkerSrc)) {
  cpSync(tesseractWorkerSrc, resolve(publicTesseractDir, 'worker.min.js'));
}

const tesseractCoreSrc = resolve(rootDir, 'node_modules', 'tesseract.js-core');
if (existsSync(tesseractCoreSrc)) {
  cpSync(tesseractCoreSrc, publicTesseractCoreDir, {
    recursive: true,
    filter: (srcPath) => {
      if (srcPath === tesseractCoreSrc) return true;
      return /\.(js|wasm)$/i.test(srcPath) && !srcPath.endsWith('index.js');
    },
  });
}

const langPacks = [
  ['@tesseract.js-data/eng', 'eng.traineddata.gz'],
  ['@tesseract.js-data/tgl', 'tgl.traineddata.gz'],
];
for (const [pkg, fileName] of langPacks) {
  const src = resolve(rootDir, 'node_modules', pkg, '4.0.0', fileName);
  if (existsSync(src)) {
    cpSync(src, resolve(publicTesseractLangDir, fileName));
  }
}

// Self-hosted handwriting fonts for E-Signature typing
const publicSignFontsDir = resolve(rootDir, 'public', 'fonts', 'signatures');
mkdirSync(publicSignFontsDir, { recursive: true });

const signFonts = [
  ['@expo-google-fonts/caveat', 'Caveat_400Regular.ttf'],
  ['@expo-google-fonts/dancing-script', 'DancingScript_400Regular.ttf'],
  ['@expo-google-fonts/pacifico', 'Pacifico_400Regular.ttf'],
  ['@expo-google-fonts/great-vibes', 'GreatVibes_400Regular.ttf'],
  ['@expo-google-fonts/sacramento', 'Sacramento_400Regular.ttf'],
  ['@expo-google-fonts/satisfy', 'Satisfy_400Regular.ttf'],
];
for (const [pkg, fileName] of signFonts) {
  const src = resolve(rootDir, 'node_modules', pkg, '400Regular', fileName);
  if (existsSync(src)) {
    cpSync(src, resolve(publicSignFontsDir, fileName));
  }
}

// Self-hosted ffmpeg.wasm cores (single-thread fallback + multi-thread)
const publicFfmpegStDir = resolve(rootDir, 'public', 'ffmpeg', 'st');
const publicFfmpegMtDir = resolve(rootDir, 'public', 'ffmpeg', 'mt');
mkdirSync(publicFfmpegStDir, { recursive: true });
mkdirSync(publicFfmpegMtDir, { recursive: true });

const ffmpegStSrc = resolve(rootDir, 'node_modules', '@ffmpeg', 'core', 'dist', 'esm');
if (existsSync(ffmpegStSrc)) {
  cpSync(ffmpegStSrc, publicFfmpegStDir, { recursive: true });
}

const ffmpegMtSrc = resolve(rootDir, 'node_modules', '@ffmpeg', 'core-mt', 'dist', 'esm');
if (existsSync(ffmpegMtSrc)) {
  cpSync(ffmpegMtSrc, publicFfmpegMtDir, { recursive: true });
}
