import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';

const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const MergePage = lazy(() => import('./pages/MergePage').then((m) => ({ default: m.MergePage })));
const SplitPage = lazy(() => import('./pages/SplitPage').then((m) => ({ default: m.SplitPage })));
const OrganizePage = lazy(() =>
  import('./pages/OrganizePage').then((m) => ({ default: m.OrganizePage })),
);
const CompressPage = lazy(() =>
  import('./pages/CompressPage').then((m) => ({ default: m.CompressPage })),
);
const ProtectPage = lazy(() =>
  import('./pages/ProtectPage').then((m) => ({ default: m.ProtectPage })),
);
const PdfToImagesPage = lazy(() =>
  import('./pages/PdfToImagesPage').then((m) => ({ default: m.PdfToImagesPage })),
);
const ImagesToPdfPage = lazy(() =>
  import('./pages/ImagesToPdfPage').then((m) => ({ default: m.ImagesToPdfPage })),
);
const EditorPage = lazy(() =>
  import('./pages/EditorPage').then((m) => ({ default: m.EditorPage })),
);
const OcrPage = lazy(() => import('./pages/OcrPage').then((m) => ({ default: m.OcrPage })));
const SignPage = lazy(() => import('./pages/SignPage').then((m) => ({ default: m.SignPage })));
const ConvertPage = lazy(() =>
  import('./pages/ConvertPage').then((m) => ({ default: m.ConvertPage })),
);

export function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Suspense
          fallback={
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-sm text-slate-500">
              Loading tool...
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/merge" element={<MergePage />} />
            <Route path="/split" element={<SplitPage />} />
            <Route path="/organize" element={<OrganizePage />} />
            <Route path="/compress" element={<CompressPage />} />
            <Route path="/protect" element={<ProtectPage />} />
            <Route path="/pdf-to-images" element={<PdfToImagesPage />} />
            <Route path="/images-to-pdf" element={<ImagesToPdfPage />} />
            <Route path="/editor" element={<EditorPage />} />
            <Route path="/ocr" element={<OcrPage />} />
            <Route path="/sign" element={<SignPage />} />
            <Route path="/convert" element={<ConvertPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
      </Layout>
    </BrowserRouter>
  );
}
