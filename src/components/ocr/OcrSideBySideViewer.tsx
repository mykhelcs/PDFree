import { useState } from 'react';
import type { OcrPageResult } from '../../core';

interface OcrSideBySideViewerProps {
  pageResult: OcrPageResult;
  onUpdateWordText: (wordId: string, nextText: string) => void;
}

const LOW_CONFIDENCE_THRESHOLD = 70;

export function OcrSideBySideViewer({
  pageResult,
  onUpdateWordText,
}: OcrSideBySideViewerProps) {
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null);

  const selectedWord = pageResult.words.find((w) => w.id === selectedWordId) ?? null;
  const lowConfidenceCount = pageResult.words.filter(
    (w) => w.confidence < LOW_CONFIDENCE_THRESHOLD,
  ).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
        <span>
          Showing <strong>{pageResult.sourceName}</strong> (Page {pageResult.pageNumber}) —{' '}
          {pageResult.words.length} words detected
        </span>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900 px-2.5 py-0.5 text-amber-800 dark:text-amber-300 font-medium">
          {lowConfidenceCount} low-confidence word{lowConfidenceCount === 1 ? '' : 's'} (&lt;70%)
        </span>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Left: Original/Preprocessed Image with Word Bounding Boxes */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 p-3 overflow-auto max-h-[65vh]">
          <div className="relative inline-block w-full">
            <img
              src={pageResult.previewDataUrl}
              alt={`OCR page ${pageResult.pageNumber}`}
              className="w-full h-auto block rounded"
            />
            <div className="absolute inset-0">
              {pageResult.words.map((word) => {
                const isSelected = word.id === selectedWordId;
                const isLow = word.confidence < LOW_CONFIDENCE_THRESHOLD;
                const leftPct = (word.bbox.x0 / Math.max(1, pageResult.imageWidthPx)) * 100;
                const topPct = (word.bbox.y0 / Math.max(1, pageResult.imageHeightPx)) * 100;
                const widthPct =
                  ((word.bbox.x1 - word.bbox.x0) / Math.max(1, pageResult.imageWidthPx)) * 100;
                const heightPct =
                  ((word.bbox.y1 - word.bbox.y0) / Math.max(1, pageResult.imageHeightPx)) * 100;

                return (
                  <button
                    key={word.id}
                    type="button"
                    onClick={() => setSelectedWordId(word.id)}
                    title={`${word.text} (${word.confidence}%)`}
                    style={{
                      left: `${leftPct}%`,
                      top: `${topPct}%`,
                      width: `${Math.max(0.5, widthPct)}%`,
                      height: `${Math.max(0.5, heightPct)}%`,
                    }}
                    className={`absolute transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-2 border-blue-600 bg-blue-500/30 z-10'
                        : isLow
                          ? 'border border-amber-500 bg-amber-400/20 hover:bg-amber-400/35'
                          : 'border border-transparent hover:border-blue-400 hover:bg-blue-400/15'
                    }`}
                  />
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Interactive Words + Inline Correction */}
        <div className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 max-h-[65vh]">
          {selectedWord ? (
            <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/60 dark:bg-blue-950/40 p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-blue-900 dark:text-blue-200">
                  Selected Word (Confidence: {selectedWord.confidence}%)
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedWordId(null)}
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  Done
                </button>
              </div>
              <input
                type="text"
                aria-label="Correct recognized word"
                value={selectedWord.text}
                onChange={(e) => onUpdateWordText(selectedWord.id, e.target.value)}
                className="w-full rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm"
              />
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any word below or on the image to highlight its bounding box and edit it. Amber
              highlights indicate confidence below 70%.
            </p>
          )}

          <div className="flex-1 overflow-y-auto flex flex-wrap content-start gap-1.5 leading-relaxed">
            {pageResult.words.length === 0 ? (
              <p className="text-sm text-slate-400">No text words recognized on this page.</p>
            ) : (
              pageResult.words.map((word) => {
                const isSelected = word.id === selectedWordId;
                const isLow = word.confidence < LOW_CONFIDENCE_THRESHOLD;
                return (
                  <button
                    key={word.id}
                    type="button"
                    onClick={() => setSelectedWordId(word.id)}
                    title={`Confidence: ${word.confidence}%`}
                    className={`rounded-md px-1.5 py-0.5 text-sm transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600 text-white font-medium'
                        : isLow
                          ? 'bg-amber-100 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {word.text}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
