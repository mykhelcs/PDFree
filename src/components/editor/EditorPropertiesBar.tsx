import { AlignCenter, AlignLeft, AlignRight, Bold, Italic } from 'lucide-react';
import type { EditorFontFamily, TextBoxObject } from '../../core';
import { useEditorStore } from '../../stores/useEditorStore';

export function EditorPropertiesBar() {
  const {
    activeTool,
    style,
    setStyle,
    objects,
    selectedIds,
    updateObjects,
  } = useEditorStore();

  const selectedObjects = objects.filter((o) => selectedIds.includes(o.id));
  const selectedText =
    selectedObjects.length === 1 && selectedObjects[0].kind === 'text'
      ? (selectedObjects[0] as TextBoxObject)
      : null;

  const showTextControls =
    activeTool === 'text' || activeTool === 'editText' || selectedText !== null;

  const updateSelected = (patch: Record<string, unknown>) => {
    if (selectedObjects.length > 0) {
      updateObjects(
        selectedObjects.map((o) => ({ id: o.id, patch })),
        true,
      );
    }
  };

  const currentFontFamily = selectedText?.fontFamily ?? style.fontFamily;
  const currentFontSize = selectedText?.fontSize ?? style.fontSize;
  const currentBold = selectedText?.bold ?? style.bold;
  const currentItalic = selectedText?.italic ?? style.italic;
  const currentAlign = selectedText?.align ?? style.align;
  const currentColor =
    selectedObjects[0]?.kind === 'text'
      ? selectedObjects[0].color
      : selectedObjects[0]?.kind === 'shape' || selectedObjects[0]?.kind === 'path'
        ? selectedObjects[0].stroke
        : style.color;
  const currentOpacity = selectedObjects[0]?.opacity ?? style.opacity;
  const currentStrokeWidth =
    selectedObjects[0]?.kind === 'shape' || selectedObjects[0]?.kind === 'path'
      ? selectedObjects[0].strokeWidth
      : style.strokeWidth;

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs">
      {showTextControls && (
        <>
          <label className="flex items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">Font</span>
            <select
              aria-label="Font family"
              value={currentFontFamily}
              onChange={(e) => {
                const fontFamily = e.target.value as EditorFontFamily;
                setStyle({ fontFamily });
                if (selectedText) updateSelected({ fontFamily });
              }}
              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
            >
              <option value="NotoSans">Noto Sans (Unicode)</option>
              <option value="Helvetica">Helvetica</option>
              <option value="TimesRoman">Times Roman</option>
              <option value="Courier">Courier</option>
            </select>
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">Size</span>
            <input
              aria-label="Font size"
              type="number"
              min={8}
              max={96}
              value={currentFontSize}
              onChange={(e) => {
                const fontSize = Math.max(8, Math.min(96, Number(e.target.value) || 14));
                setStyle({ fontSize });
                if (selectedText) updateSelected({ fontSize });
              }}
              className="w-16 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
            />
          </label>

          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-pressed={currentBold}
              aria-label="Bold"
              onClick={() => {
                const bold = !currentBold;
                setStyle({ bold });
                if (selectedText) updateSelected({ bold });
              }}
              className={`rounded-lg p-1.5 cursor-pointer ${
                currentBold
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Bold className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              aria-pressed={currentItalic}
              aria-label="Italic"
              onClick={() => {
                const italic = !currentItalic;
                setStyle({ italic });
                if (selectedText) updateSelected({ italic });
              }}
              className={`rounded-lg p-1.5 cursor-pointer ${
                currentItalic
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Italic className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            {(['left', 'center', 'right'] as const).map((alignment) => {
              const Icon =
                alignment === 'left' ? AlignLeft : alignment === 'center' ? AlignCenter : AlignRight;
              return (
                <button
                  key={alignment}
                  type="button"
                  aria-pressed={currentAlign === alignment}
                  aria-label={`Align ${alignment}`}
                  onClick={() => {
                    setStyle({ align: alignment });
                    if (selectedText) updateSelected({ align: alignment });
                  }}
                  className={`rounded-lg p-1.5 cursor-pointer ${
                    currentAlign === alignment
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>
        </>
      )}

      <label className="flex items-center gap-1.5">
        <span className="text-slate-500 dark:text-slate-400">Color</span>
        <input
          aria-label="Color"
          type="color"
          value={currentColor}
          onChange={(e) => {
            const val = e.target.value;
            setStyle({ color: val });
            if (selectedObjects.length > 0) {
              updateObjects(
                selectedObjects.map((o) => ({
                  id: o.id,
                  patch: o.kind === 'text' ? { color: val } : { stroke: val },
                })),
                true,
              );
            }
          }}
          className="h-6 w-8 rounded border border-slate-300 dark:border-slate-700 bg-transparent cursor-pointer"
        />
      </label>

      {!showTextControls && (
        <label className="flex items-center gap-1.5">
          <span className="text-slate-500 dark:text-slate-400">Stroke</span>
          <input
            aria-label="Stroke width"
            type="number"
            min={1}
            max={24}
            value={currentStrokeWidth}
            onChange={(e) => {
              const strokeWidth = Math.max(1, Math.min(24, Number(e.target.value) || 2));
              setStyle({ strokeWidth });
              if (selectedObjects.length > 0) updateSelected({ strokeWidth });
            }}
            className="w-14 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
          />
        </label>
      )}

      <label className="flex items-center gap-1.5">
        <span className="text-slate-500 dark:text-slate-400">
          Opacity ({Math.round(currentOpacity * 100)}%)
        </span>
        <input
          aria-label="Opacity"
          type="range"
          min={0.1}
          max={1}
          step={0.05}
          value={currentOpacity}
          onChange={(e) => {
            const opacity = Number(e.target.value);
            setStyle({ opacity });
            if (selectedObjects.length > 0) updateSelected({ opacity });
          }}
          className="w-20"
        />
      </label>

      {selectedText && (
        <label className="flex items-center gap-1.5 flex-1 min-w-[180px]">
          <span className="text-slate-500 dark:text-slate-400">Text</span>
          <input
            aria-label="Edit selected text"
            type="text"
            value={selectedText.text}
            onChange={(e) => updateSelected({ text: e.target.value })}
            className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1"
          />
        </label>
      )}

      {activeTool === 'editText' && (
        <span className="rounded-lg bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900 px-2.5 py-1 text-amber-800 dark:text-amber-300 font-medium">
          Overlay Editing: click any dashed text box on the page to cover & replace it.
        </span>
      )}

      {activeTool === 'redact' && (
        <span className="rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 px-2.5 py-1 text-red-700 dark:text-red-300 font-medium">
          Permanent Redaction: affected pages are rasterized on export to destroy underlying text.
        </span>
      )}
    </div>
  );
}
