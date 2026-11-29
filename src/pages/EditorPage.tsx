import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import { saveAs } from 'file-saver';
import { Trash2 } from 'lucide-react';
import { detectImageFormat, sanitizeBaseName } from '../core';
import type { ImageOverlayObject, ProgressEventData } from '../core';
import { openPdfJsDocument } from '../services/pdfRenderer';
import type { OpenedPdfJsHandle } from '../services/pdfRenderer';
import {
  clearAutosavedEditorSession,
  loadAutosavedEditorSession,
  saveAutosavedEditorSession,
} from '../services/editorAutosave';
import {
  inspectPdfForEditor,
  loadLocalNotoFontAssets,
  renderRedactedPagesForExport,
} from '../services/editorPdfService';
import { pdfWorkerClient } from '../services/workerClient';
import { useEditorStore } from '../stores/useEditorStore';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';
import { EditorPageCanvas } from '../components/editor/EditorPageCanvas';
import { EditorPageSidebar } from '../components/editor/EditorPageSidebar';
import { EditorPropertiesBar } from '../components/editor/EditorPropertiesBar';
import { EditorToolbar } from '../components/editor/EditorToolbar';

export function EditorPage() {
  const {
    fileName,
    pdfBytes,
    pages,
    activePageNumber,
    zoom,
    objects,
    formFields,
    formValues,
    flattenForm,
    loadDocument,
    resetDocument,
    addObject,
    setActivePage,
    undo,
    redo,
    copySelected,
    pasteClipboard,
    deleteSelected,
  } = useEditorStore();

  const pdfHandleRef = useRef<OpenedPdfJsHandle | null>(null);
  const pageContainerRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const observerRef = useRef<IntersectionObserver | null>(null);

  const [visiblePages, setVisiblePages] = useState<Set<number>>(() => new Set([1, 2]));
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressEventData | null>(null);
  const [isLoadingPdf, setIsLoadingPdf] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [autosaveStatus, setAutosaveStatus] = useState('Not saved yet');
  const [restorableSessionName, setRestorableSessionName] = useState<string | null>(null);

  // Check for existing IndexedDB autosave on mount
  useEffect(() => {
    let active = true;
    if (!pdfBytes) {
      void loadAutosavedEditorSession()
        .then((session) => {
          if (active && session && session.pdfBytes?.byteLength > 0) {
            setRestorableSessionName(session.fileName);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      active = false;
    };
  }, [pdfBytes]);

  // Cleanup pdfjs document handle on unmount
  useEffect(() => {
    return () => {
      void pdfHandleRef.current?.dispose();
      pdfHandleRef.current = null;
    };
  }, []);

  const openDocumentIntoEditor = useCallback(
    async (
      name: string,
      bytes: Uint8Array,
      restored?: {
        objects: typeof objects;
        formValues: typeof formValues;
        flattenForm: boolean;
        zoom: number;
      },
    ) => {
      setError(null);
      setIsLoadingPdf(true);
      try {
        await pdfHandleRef.current?.dispose();
        pdfHandleRef.current = null;

        const [handle, inspected] = await Promise.all([
          openPdfJsDocument(bytes, name),
          inspectPdfForEditor(bytes, name),
        ]);

        pdfHandleRef.current = handle;
        loadDocument({
          fileName: name,
          pdfBytes: bytes,
          pages: inspected.pages,
          formFields: inspected.formFields,
          objects: restored?.objects,
          formValues: restored?.formValues,
          flattenForm: restored?.flattenForm,
          zoom: restored?.zoom,
        });
        setVisiblePages(new Set([1, 2, 3]));
        setRestorableSessionName(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not open PDF in Editor.');
      } finally {
        setIsLoadingPdf(false);
      }
    },
    [loadDocument],
  );

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    const bytes = new Uint8Array(await file.arrayBuffer());
    await openDocumentIntoEditor(file.name, bytes);
  };

  const handleRestoreAutosave = async () => {
    try {
      const session = await loadAutosavedEditorSession();
      if (!session) return;
      await openDocumentIntoEditor(session.fileName, session.pdfBytes, {
        objects: session.objects,
        formValues: session.formValues,
        flattenForm: session.flattenForm,
        zoom: session.zoom,
      });
      setAutosaveStatus('Restored from IndexedDB');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not restore autosaved session.');
    }
  };

  const handleClearSession = async () => {
    await pdfHandleRef.current?.dispose();
    pdfHandleRef.current = null;
    resetDocument();
    await clearAutosavedEditorSession().catch(() => undefined);
    setRestorableSessionName(null);
    setAutosaveStatus('Cleared');
  };

  // Debounced IndexedDB autosave
  useEffect(() => {
    if (!pdfBytes || !fileName) return;
    setAutosaveStatus('Saving...');
    const timer = window.setTimeout(() => {
      void saveAutosavedEditorSession({
        fileName,
        pdfBytes,
        objects,
        formValues,
        flattenForm,
        zoom,
        savedAt: Date.now(),
      })
        .then(() => {
          const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          setAutosaveStatus(`Autosaved at ${time}`);
        })
        .catch(() => {
          setAutosaveStatus('Autosave unavailable');
        });
    }, 700);

    return () => window.clearTimeout(timer);
  }, [pdfBytes, fileName, objects, formValues, flattenForm, zoom]);

  // Keyboard shortcuts (Undo, Redo, Copy, Paste, Delete)
  useEffect(() => {
    if (!pdfBytes) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditingField =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (isEditingField) return;

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if ((mod && e.shiftKey && e.key.toLowerCase() === 'z') || (mod && e.key.toLowerCase() === 'y')) {
        e.preventDefault();
        redo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        copySelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        pasteClipboard();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelected();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pdfBytes, undo, redo, copySelected, pasteClipboard, deleteSelected]);

  // IntersectionObserver virtualization for 60fps on 50+ page PDFs
  useEffect(() => {
    observerRef.current?.disconnect();
    if (pages.length === 0) return;

    const obs = new IntersectionObserver(
      (entries) => {
        setVisiblePages((prev) => {
          const next = new Set(prev);
          let topVisible: number | null = null;
          for (const entry of entries) {
            const num = Number((entry.target as HTMLElement).dataset.pageNumber);
            if (!Number.isInteger(num)) continue;
            if (entry.isIntersecting) {
              next.add(num);
              if (num > 1) next.add(num - 1);
              if (num < pages.length) next.add(num + 1);
              if (topVisible === null || num < topVisible) topVisible = num;
            } else {
              next.delete(num);
            }
          }
          if (topVisible !== null) {
            setActivePage(topVisible);
          }
          return next;
        });
      },
      { rootMargin: '450px 0px', threshold: 0.05 },
    );

    observerRef.current = obs;
    for (const [, el] of pageContainerRefs.current) {
      obs.observe(el);
    }

    return () => obs.disconnect();
  }, [pages.length, setActivePage]);

  const registerPageRef = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      pageContainerRefs.current.set(pageNumber, el);
      observerRef.current?.observe(el);
    } else {
      const prevEl = pageContainerRefs.current.get(pageNumber);
      if (prevEl) observerRef.current?.unobserve(prevEl);
      pageContainerRefs.current.delete(pageNumber);
    }
  }, []);

  const handleJumpToPage = (pageNumber: number) => {
    setActivePage(pageNumber);
    setVisiblePages((prev) => new Set([...prev, pageNumber]));
    pageContainerRefs.current.get(pageNumber)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const insertImageFile = async (file: File) => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const fmt = detectImageFormat(bytes);
    if (!fmt) {
      setError(`"${file.name}" is not a valid PNG or JPEG image.`);
      return;
    }
    const url = URL.createObjectURL(
      new Blob([bytes], { type: fmt === 'png' ? 'image/png' : 'image/jpeg' }),
    );
    const img = new window.Image();
    img.onload = () => {
      const maxWidth = 220;
      const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
      const imageObj: ImageOverlayObject = {
        id: `img-${crypto.randomUUID()}`,
        kind: 'image',
        pageNumber: activePageNumber,
        x: 60,
        y: 60,
        width: Math.max(24, Math.round(img.width * ratio)),
        height: Math.max(24, Math.round(img.height * ratio)),
        imageBytes: bytes,
        mimeType: fmt === 'png' ? 'image/png' : 'image/jpeg',
        rotation: 0,
        opacity: 1,
      };
      URL.revokeObjectURL(url);
      addObject(imageObj, true);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError(`Could not decode "${file.name}".`);
    };
    img.src = url;
  };

  const handleDropOnWorkspace = (e: DragEvent<HTMLDivElement>) => {
    const files = e.dataTransfer?.files;
    if (!files || files.length === 0) return;
    const first = files[0];
    if (first.type === 'image/png' || first.type === 'image/jpeg') {
      e.preventDefault();
      void insertImageFile(first);
    }
  };

  const handleExport = async () => {
    if (!pdfBytes) return;
    setError(null);
    setIsExporting(true);

    try {
      const hasRedactions = objects.some((o) => o.kind === 'redact');
      const redactedPages = hasRedactions
        ? await renderRedactedPagesForExport(pdfBytes, fileName, objects, pages, setProgress)
        : [];

      const needsNoto = objects.some((o) => o.kind === 'text' && o.fontFamily === 'NotoSans');
      const fontAssets = needsNoto ? await loadLocalNotoFontAssets() : undefined;

      const exportedBytes = await pdfWorkerClient.exportEditedPdf(
        pdfBytes,
        {
          objects,
          formValues,
          flattenForm,
          fontAssets,
          redactedPages,
        },
        fileName,
        setProgress,
      );

      saveAs(
        new Blob([new Uint8Array(exportedBytes)], { type: 'application/pdf' }),
        `${sanitizeBaseName(fileName)}_edited.pdf`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export edited PDF.');
    } finally {
      setIsExporting(false);
      setProgress(null);
    }
  };

  const formFieldsByPage = useMemo(() => {
    const map = new Map<number, typeof formFields>();
    for (const f of formFields) {
      const list = map.get(f.pageNumber) ?? [];
      list.push(f);
      map.set(f.pageNumber, list);
    }
    return map;
  }, [formFields]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">PDF Editor</h1>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Add text, overlay-edit existing text, annotate, fill forms, redact, and export locally.
          </p>
        </div>

        {pdfBytes && (
          <button
            type="button"
            onClick={handleClearSession}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            Close & Clear Autosave
          </button>
        )}
      </div>

      <ErrorAlert message={error} onDismiss={() => setError(null)} />

      {!pdfBytes ? (
        <div className="space-y-4">
          {restorableSessionName && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/50 p-4 text-sm">
              <span>
                Unsaved session found for <strong>{restorableSessionName}</strong> in IndexedDB.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRestoreAutosave}
                  className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3.5 py-1.5 text-xs cursor-pointer"
                >
                  Restore Session
                </button>
                <button
                  type="button"
                  onClick={() => void clearAutosavedEditorSession().then(() => setRestorableSessionName(null))}
                  className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
                >
                  Discard
                </button>
              </div>
            </div>
          )}

          <FileDropzone
            accept=".pdf,application/pdf"
            disabled={isLoadingPdf}
            label={isLoadingPdf ? 'Opening PDF...' : 'Drop a PDF here to open in the Editor'}
            onFilesSelected={handleFilesSelected}
            onError={setError}
          />
        </div>
      ) : (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDropOnWorkspace}
          className="space-y-3"
        >
          <EditorToolbar
            onInsertImageFile={(file) => void insertImageFile(file)}
            onExport={() => void handleExport()}
            isExporting={isExporting}
            autosaveLabel={autosaveStatus}
          />

          <EditorPropertiesBar />

          {isExporting && <ProgressBar progress={progress} />}

          <div className="flex gap-4 items-start">
            <EditorPageSidebar onJumpToPage={handleJumpToPage} />

            <div className="min-w-0 flex-1 space-y-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/50 p-3 sm:p-6 overflow-auto max-h-[75vh]">
              {pages.map((pageGeom) => (
                <EditorPageCanvas
                  key={pageGeom.pageNumber}
                  pdfJsDoc={pdfHandleRef.current?.doc ?? null}
                  pageGeometry={pageGeom}
                  isVisible={visiblePages.has(pageGeom.pageNumber)}
                  pageFormFields={formFieldsByPage.get(pageGeom.pageNumber) ?? []}
                  registerPageRef={registerPageRef}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
