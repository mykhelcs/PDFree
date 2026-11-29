import { useState } from 'react';
import { Lock, Unlock } from 'lucide-react';
import { formatBytes, sanitizeBaseName } from '../core';
import type { ProgressEventData } from '../core';
import { pdfWorkerClient } from '../services/workerClient';
import { DownloadButton } from '../components/DownloadButton';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';

type SecurityTab = 'protect' | 'unlock';

export function ProtectPage() {
  const [tab, setTab] = useState<SecurityTab>('protect');
  const [fileName, setFileName] = useState('');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [allowPrinting, setAllowPrinting] = useState(true);
  const [allowCopying, setAllowCopying] = useState(false);
  const [progress, setProgress] = useState<ProgressEventData | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultBytes, setResultBytes] = useState<Uint8Array | null>(null);

  const handleFileSelected = async (files: File[]) => {
    const file = files[0];
    setError(null);
    setResultBytes(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setFileName(file.name);
      setPdfBytes(bytes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read file.');
    }
  };

  const handleSubmit = async () => {
    if (!pdfBytes) return;
    setError(null);
    setResultBytes(null);

    if (tab === 'protect' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsWorking(true);
    try {
      if (tab === 'protect') {
        const encrypted = await pdfWorkerClient.protectPdf(
          pdfBytes,
          {
            userPassword: password,
            allowPrinting,
            allowCopying,
            allowModifying: false,
          },
          fileName,
          setProgress,
        );
        setResultBytes(encrypted);
      } else {
        const unlocked = await pdfWorkerClient.unlockPdf(
          pdfBytes,
          password,
          fileName,
          setProgress,
        );
        setResultBytes(unlocked);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setIsWorking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Protect & Unlock PDF</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Add AES-256 password encryption or remove password protection when you know the password.
        </p>
      </div>

      <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1">
        <button
          type="button"
          onClick={() => {
            setTab('protect');
            setError(null);
            setResultBytes(null);
          }}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium cursor-pointer ${
            tab === 'protect'
              ? 'bg-blue-600 text-white'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Lock className="h-4 w-4" aria-hidden="true" />
          Protect (Add Password)
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('unlock');
            setError(null);
            setResultBytes(null);
          }}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium cursor-pointer ${
            tab === 'unlock'
              ? 'bg-blue-600 text-white'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          <Unlock className="h-4 w-4" aria-hidden="true" />
          Unlock (Remove Password)
        </button>
      </div>

      <ErrorAlert message={error} onDismiss={() => setError(null)} />

      <FileDropzone
        accept=".pdf,application/pdf"
        disabled={isWorking}
        label={
          pdfBytes
            ? `Loaded: ${fileName} (${formatBytes(pdfBytes.byteLength)})`
            : tab === 'protect'
              ? 'Choose a PDF to encrypt'
              : 'Choose a password-protected PDF to unlock'
        }
        onFilesSelected={handleFileSelected}
        onError={setError}
      />

      {pdfBytes && (
        <div className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 max-w-xl">
          <div className="space-y-1.5">
            <label htmlFor="pdf-password" className="block text-sm font-medium">
              {tab === 'protect' ? 'Password to open PDF' : 'Current PDF password'}
            </label>
            <input
              id="pdf-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={tab === 'protect' ? 'new-password' : 'current-password'}
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />
          </div>

          {tab === 'protect' && (
            <>
              <div className="space-y-1.5">
                <label htmlFor="pdf-password-confirm" className="block text-sm font-medium">
                  Confirm password
                </label>
                <input
                  id="pdf-password-confirm"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-sm">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowPrinting}
                    onChange={(e) => setAllowPrinting(e.target.checked)}
                    className="rounded"
                  />
                  Allow printing
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowCopying}
                    onChange={(e) => setAllowCopying(e.target.checked)}
                    className="rounded"
                  />
                  Allow copying text
                </label>
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={isWorking || !password}
              onClick={handleSubmit}
              className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold px-5 py-2.5 text-sm shadow-sm cursor-pointer disabled:cursor-not-allowed"
            >
              {isWorking
                ? 'Processing...'
                : tab === 'protect'
                  ? 'Encrypt PDF'
                  : 'Unlock PDF'}
            </button>

            {resultBytes && (
              <DownloadButton
                bytes={resultBytes}
                fileName={`${sanitizeBaseName(fileName)}_${tab === 'protect' ? 'protected' : 'unlocked'}.pdf`}
              />
            )}
          </div>
        </div>
      )}

      {isWorking && <ProgressBar progress={progress} />}
    </div>
  );
}
