import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import {
  FileImage,
  FileKey2,
  FileOutput,
  FilePlus2,
  FileSignature,
  Files,
  Grid,
  Menu,
  Minimize2,
  Moon,
  PenSquare,
  RefreshCw,
  ScanText,
  Scissors,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';

interface NavItem {
  to: string;
  label: string;
  icon: typeof Files;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/editor', label: 'PDF Editor', icon: PenSquare },
  { to: '/ocr', label: 'OCR Scanner', icon: ScanText },
  { to: '/sign', label: 'E-Sign PDF', icon: FileSignature },
  { to: '/convert', label: 'File Converter', icon: RefreshCw },
  { to: '/merge', label: 'Merge', icon: FilePlus2 },
  { to: '/split', label: 'Split', icon: Scissors },
  { to: '/organize', label: 'Organize', icon: Grid },
  { to: '/compress', label: 'Compress', icon: Minimize2 },
  { to: '/protect', label: 'Protect / Unlock', icon: FileKey2 },
  { to: '/pdf-to-images', label: 'PDF to Images', icon: FileOutput },
  { to: '/images-to-pdf', label: 'Images to PDF', icon: FileImage },
];

export function Layout({ children }: { children: ReactNode }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem('pdf-toolkit-theme');
    if (saved) return saved === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      localStorage.setItem('pdf-toolkit-theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('pdf-toolkit-theme', 'light');
    }
  }, [isDark]);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors ${
      isActive
        ? 'bg-blue-600 text-white shadow-sm'
        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
    }`;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              className="lg:hidden rounded-lg p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>

            <Link to="/" className="flex items-center gap-2.5 font-bold text-lg tracking-tight">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
                <Files className="h-5 w-5" aria-hidden="true" />
              </span>
              <span>PDF Toolkit</span>
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/70 px-3 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300"
              title="All processing runs locally in your browser via WebAssembly and Web Workers"
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Your files never leave your device</span>
              <span className="sm:hidden">100% Local</span>
            </div>

            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-7xl flex-1 gap-6 px-4 py-6 sm:px-6">
        <aside
          aria-label="Tool navigation"
          className="hidden lg:block w-60 shrink-0"
        >
          <nav className="sticky top-20 space-y-1">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink key={item.to} to={item.to} className={navLinkClass}>
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div
              className="fixed inset-0 bg-slate-950/50"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <nav
              aria-label="Mobile tool navigation"
              className="fixed inset-y-0 left-0 w-72 bg-white dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 p-4 space-y-1 overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
                <span className="font-bold">Tools</span>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileOpen(false)}
                    className={navLinkClass}
                  >
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
          </div>
        )}

        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </div>
  );
}
