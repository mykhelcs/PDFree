import { useState } from 'react';
import type { DragEvent } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  RotateCcw,
  RotateCw,
  Trash2,
} from 'lucide-react';
import type { RotationDegrees } from '../core';

export interface ThumbnailGridItem {
  id: string;
  pageNumber: number;
  label?: string;
  dataUrl: string;
  rotation?: RotationDegrees;
  selected?: boolean;
}

interface ThumbnailGridProps {
  items: ThumbnailGridItem[];
  selectable?: boolean;
  reorderable?: boolean;
  rotatable?: boolean;
  deletable?: boolean;
  onToggleSelect?: (id: string) => void;
  onReorder?: (fromIndex: number, toIndex: number) => void;
  onRotate?: (id: string, delta: 90 | 270) => void;
  onDelete?: (id: string) => void;
}

export function ThumbnailGrid({
  items,
  selectable = false,
  reorderable = false,
  rotatable = false,
  deletable = false,
  onToggleSelect,
  onReorder,
  onRotate,
  onDelete,
}: ThumbnailGridProps) {
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const handleDragStart = (index: number) => (e: DragEvent<HTMLDivElement>) => {
    if (!reorderable) return;
    setDragIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(index));
  };

  const handleDragOver = (index: number) => (e: DragEvent<HTMLDivElement>) => {
    if (!reorderable) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (overIndex !== index) {
      setOverIndex(index);
    }
  };

  const handleDrop = (toIndex: number) => (e: DragEvent<HTMLDivElement>) => {
    if (!reorderable) return;
    e.preventDefault();
    const fromIndex = dragIndex ?? Number(e.dataTransfer.getData('text/plain'));
    setDragIndex(null);
    setOverIndex(null);
    if (Number.isInteger(fromIndex) && fromIndex !== toIndex) {
      onReorder?.(fromIndex, toIndex);
    }
  };

  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3 sm:gap-4">
      {items.map((item, idx) => {
        const rotation = item.rotation ?? 0;
        const isSelected = Boolean(item.selected);
        const isDragOver = overIndex === idx && dragIndex !== idx;

        return (
          <div
            key={item.id}
            draggable={reorderable}
            onDragStart={handleDragStart(idx)}
            onDragOver={handleDragOver(idx)}
            onDrop={handleDrop(idx)}
            onDragEnd={() => {
              setDragIndex(null);
              setOverIndex(null);
            }}
            className={`group relative flex flex-col rounded-xl border bg-white dark:bg-slate-900 p-2.5 transition-all ${
              isDragOver
                ? 'border-blue-500 ring-2 ring-blue-500/40'
                : isSelected
                  ? 'border-blue-600 ring-2 ring-blue-600/30 dark:border-blue-400'
                  : 'border-slate-200 dark:border-slate-800'
            } ${reorderable ? 'cursor-grab active:cursor-grabbing' : ''}`}
          >
            {selectable ? (
              <button
                type="button"
                onClick={() => onToggleSelect?.(item.id)}
                aria-pressed={isSelected}
                aria-label={`Select ${item.label ?? `Page ${item.pageNumber}`}`}
                className="relative w-full aspect-[3/4] overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center cursor-pointer"
              >
                <img
                  src={item.dataUrl}
                  alt={item.label ?? `Page ${item.pageNumber}`}
                  className="max-h-full max-w-full object-contain transition-transform"
                  style={{ transform: `rotate(${rotation}deg)` }}
                />
                <span
                  className={`absolute top-2 right-2 flex h-6 w-6 items-center justify-center rounded-full border text-xs font-bold ${
                    isSelected
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-300 bg-white/90 text-transparent dark:border-slate-600 dark:bg-slate-900/80'
                  }`}
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </button>
            ) : (
              <div className="relative w-full aspect-[3/4] overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                <img
                  src={item.dataUrl}
                  alt={item.label ?? `Page ${item.pageNumber}`}
                  className="max-h-full max-w-full object-contain transition-transform"
                  style={{ transform: `rotate(${rotation}deg)` }}
                />
              </div>
            )}

            <div className="mt-2 flex items-center justify-between gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
              <span className="truncate">{item.label ?? `Page ${item.pageNumber}`}</span>
              {rotation !== 0 && (
                <span className="shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {rotation}°
                </span>
              )}
            </div>

            {(reorderable || rotatable || deletable) && (
              <div className="mt-2 flex items-center justify-between gap-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                {reorderable && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onReorder?.(idx, idx - 1)}
                      aria-label={`Move ${item.label ?? `Page ${item.pageNumber}`} earlier`}
                      className="rounded p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => onReorder?.(idx, idx + 1)}
                      aria-label={`Move ${item.label ?? `Page ${item.pageNumber}`} later`}
                      className="rounded p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {rotatable && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onRotate?.(item.id, 270)}
                      aria-label={`Rotate ${item.label ?? `Page ${item.pageNumber}`} left`}
                      className="rounded p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRotate?.(item.id, 90)}
                      aria-label={`Rotate ${item.label ?? `Page ${item.pageNumber}`} right`}
                      className="rounded p-1 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}

                {deletable && (
                  <button
                    type="button"
                    onClick={() => onDelete?.(item.id)}
                    aria-label={`Delete ${item.label ?? `Page ${item.pageNumber}`}`}
                    className="rounded p-1 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
