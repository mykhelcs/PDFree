import { getEffectiveViewportSize } from '../../core';
import { useEditorStore } from '../../stores/useEditorStore';

interface EditorPageSidebarProps {
  onJumpToPage: (pageNumber: number) => void;
}

export function EditorPageSidebar({ onJumpToPage }: EditorPageSidebarProps) {
  const { pages, activePageNumber, objects } = useEditorStore();

  const countByPage = new Map<number, number>();
  for (const obj of objects) {
    countByPage.set(obj.pageNumber, (countByPage.get(obj.pageNumber) ?? 0) + 1);
  }

  return (
    <aside
      aria-label="Page navigator"
      className="hidden md:flex w-44 shrink-0 flex-col rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5 max-h-[75vh] overflow-y-auto space-y-1.5"
    >
      <p className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        Pages ({pages.length})
      </p>
      {pages.map((page) => {
        const active = page.pageNumber === activePageNumber;
        const size = getEffectiveViewportSize(page);
        const editCount = countByPage.get(page.pageNumber) ?? 0;

        return (
          <button
            key={page.pageNumber}
            type="button"
            onClick={() => onJumpToPage(page.pageNumber)}
            className={`flex items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer ${
              active
                ? 'bg-blue-600 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <div>
              <div>Page {page.pageNumber}</div>
              <div className={`text-[10px] ${active ? 'text-blue-100' : 'text-slate-400'}`}>
                {Math.round(size.width)} × {Math.round(size.height)} pt
              </div>
            </div>
            {editCount > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  active
                    ? 'bg-white/20 text-white'
                    : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                }`}
              >
                {editCount}
              </span>
            )}
          </button>
        );
      })}
    </aside>
  );
}
