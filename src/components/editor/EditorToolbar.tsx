import { useRef } from 'react';
import type { ChangeEvent } from 'react';
import {
  ArrowUpRight,
  Circle,
  Copy,
  ClipboardPaste,
  Download,
  Eraser,
  Highlighter,
  ImagePlus,
  Minus,
  MousePointer,
  Pen,
  Redo2,
  Square,
  Strikethrough,
  Trash2,
  Type,
  Underline,
  Undo2,
  ZoomIn,
  ZoomOut,
  FileText,
} from 'lucide-react';
import type { EditorTool } from '../../core';
import { useEditorStore } from '../../stores/useEditorStore';

interface EditorToolbarProps {
  onInsertImageFile: (file: File) => void;
  onExport: () => void;
  isExporting: boolean;
  autosaveLabel: string;
}

const TOOL_BUTTONS: Array<{
  id: EditorTool;
  label: string;
  icon: typeof MousePointer;
  badge?: string;
}> = [
  { id: 'select', label: 'Select', icon: MousePointer },
  { id: 'text', label: 'Add Text', icon: Type },
  { id: 'editText', label: 'Overlay Edit Text', icon: FileText, badge: 'Overlay' },
  { id: 'highlight', label: 'Highlight', icon: Highlighter },
  { id: 'underline', label: 'Underline', icon: Underline },
  { id: 'strikethrough', label: 'Strikethrough', icon: Strikethrough },
  { id: 'draw', label: 'Freehand', icon: Pen },
  { id: 'rect', label: 'Rectangle', icon: Square },
  { id: 'ellipse', label: 'Ellipse', icon: Circle },
  { id: 'line', label: 'Line', icon: Minus },
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { id: 'redact', label: 'Redact (Permanent)', icon: Eraser, badge: 'Permanent' },
];

export function EditorToolbar({
  onInsertImageFile,
  onExport,
  isExporting,
  autosaveLabel,
}: EditorToolbarProps) {
  const imageInputRef = useRef<HTMLInputElement>(null);
  const {
    activeTool,
    setTool,
    zoom,
    setZoom,
    past,
    future,
    undo,
    redo,
    selectedIds,
    deleteSelected,
    copySelected,
    pasteClipboard,
    clipboard,
    formFields,
    flattenForm,
    setFlattenForm,
  } = useEditorStore();

  const handleImageChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onInsertImageFile(file);
    }
    e.target.value = '';
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2.5 shadow-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        {TOOL_BUTTONS.map((btn) => {
          const Icon = btn.icon;
          const active = activeTool === btn.id;
          return (
            <button
              key={btn.id}
              type="button"
              onClick={() => setTool(btn.id)}
              title={btn.label}
              aria-pressed={active}
              className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? btn.id === 'redact'
                    ? 'bg-red-600 text-white'
                    : 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{btn.label}</span>
              {btn.badge && (
                <span
                  className={`rounded px-1 py-0.5 text-[10px] font-semibold ${
                    active
                      ? 'bg-white/20 text-white'
                      : btn.id === 'redact'
                        ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  }`}
                >
                  {btn.badge}
                </span>
              )}
            </button>
          );
        })}

        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,.png,.jpg,.jpeg"
          onChange={handleImageChange}
          className="sr-only"
        />
        <button
          type="button"
          onClick={() => imageInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Insert Image</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={past.length === 0}
            onClick={undo}
            title="Undo (Ctrl/Cmd+Z)"
            aria-label="Undo"
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={future.length === 0}
            onClick={redo}
            title="Redo (Ctrl/Cmd+Shift+Z)"
            aria-label="Redo"
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <Redo2 className="h-4 w-4" aria-hidden="true" />
          </button>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1" aria-hidden="true" />

          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={copySelected}
            title="Copy selected (Ctrl/Cmd+C)"
            aria-label="Copy selected"
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <Copy className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={clipboard.length === 0}
            onClick={() => pasteClipboard()}
            title="Paste (Ctrl/Cmd+V)"
            aria-label="Paste"
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <ClipboardPaste className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={deleteSelected}
            title="Delete selected (Del)"
            aria-label="Delete selected"
            className="rounded-lg p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>

          <span className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setZoom(zoom - 0.15)}
            aria-label="Zoom out"
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ZoomOut className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className="rounded-lg px-2 py-1 text-xs font-medium tabular-nums hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom(zoom + 0.15)}
            aria-label="Zoom in"
            className="rounded-lg p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ZoomIn className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {formFields.length > 0 && (
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={flattenForm}
                onChange={(e) => setFlattenForm(e.target.checked)}
                className="rounded"
              />
              Flatten form fields ({formFields.length})
            </label>
          )}

          <span className="text-[11px] text-slate-500 dark:text-slate-400">{autosaveLabel}</span>

          <button
            type="button"
            disabled={isExporting}
            onClick={onExport}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold px-3.5 py-2 text-xs sm:text-sm shadow-sm cursor-pointer"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{isExporting ? 'Exporting...' : 'Export PDF'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
