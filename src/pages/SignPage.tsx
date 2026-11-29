import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { saveAs } from 'file-saver';
import {
  Calendar,
  CheckSquare,
  CopyPlus,
  Download,
  FileSignature,
  KeyRound,
  Lock,
  Plus,
  ShieldAlert,
  Trash2,
  Type,
  UserPlus,
} from 'lucide-react';
import {
  computeSha256Hex,
  extractSigner2Placeholders,
  inspectPkcs12Certificate,
  replicateFieldAcrossPages,
  sanitizeBaseName,
  signPdfWithPkcs12,
} from '../core';
import type {
  PdfPageGeometry,
  Pkcs12CertificateSummary,
  PlacedSignField,
  ProgressEventData,
  SavedSignatureAsset,
  SavedSignerPresets,
  SignatureFieldKind,
  SignerRole,
} from '../core';
import { inspectPdfForEditor, loadLocalNotoFontAssets } from '../services/editorPdfService';
import { openPdfJsDocument } from '../services/pdfRenderer';
import type { OpenedPdfJsHandle } from '../services/pdfRenderer';
import {
  loadEncryptedVault,
  saveSignatureAssetsToVault,
  saveSignerPresetsToVault,
} from '../services/signatureVault';
import { pdfWorkerClient } from '../services/workerClient';
import { ErrorAlert } from '../components/ErrorAlert';
import { FileDropzone } from '../components/FileDropzone';
import { ProgressBar } from '../components/ProgressBar';
import { LegalDisclaimer } from '../components/sign/LegalDisclaimer';
import { SignatureCreatorModal } from '../components/sign/SignatureCreatorModal';
import { SignPageCanvas } from '../components/sign/SignPageCanvas';

export function SignPage() {
  const pdfHandleRef = useRef<OpenedPdfJsHandle | null>(null);

  const [fileName, setFileName] = useState('');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [docSha256, setDocSha256] = useState('');
  const [pages, setPages] = useState<PdfPageGeometry[]>([]);
  const [activePage, setActivePage] = useState(1);
  const [zoom, setZoom] = useState(1);

  const [fields, setFields] = useState<PlacedSignField[]>([]);
  const [selectedFieldId, setSelectedFieldId] = useState<string | null>(null);
  const [signerRoleMode, setSignerRoleMode] = useState<SignerRole>('signer1');

  // Encrypted Vault state
  const [vaultAssets, setVaultAssets] = useState<SavedSignatureAsset[]>([]);
  const [presets, setPresets] = useState<SavedSignerPresets>({
    fullName: '',
    initials: '',
    dateFormat: 'iso',
  });
  const [cryptoVaultReady, setCryptoVaultReady] = useState(false);

  // Creator modal
  const [creatorModalKind, setCreatorModalKind] = useState<'signature' | 'initials' | null>(null);
  const [fillingPlaceholderId, setFillingPlaceholderId] = useState<string | null>(null);

  // Simple Export + Audit Page options
  const [appendAuditPage, setAppendAuditPage] = useState(true);
  const [signerEmail, setSignerEmail] = useState('');

  // Advanced .p12/.pfx Crypto Signing
  const [showAdvancedCrypto, setShowAdvancedCrypto] = useState(false);
  const [p12Bytes, setP12Bytes] = useState<Uint8Array | null>(null);
  const [p12FileName, setP12FileName] = useState('');
  const [p12Password, setP12Password] = useState('');
  const [p12Summary, setP12Summary] = useState<Pkcs12CertificateSummary | null>(null);

  const [progress, setProgress] = useState<ProgressEventData | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void loadEncryptedVault()
      .then((vault) => {
        setVaultAssets(vault.assets);
        setPresets(vault.presets);
        setCryptoVaultReady(vault.cryptoAvailable);
      })
      .catch(() => setCryptoVaultReady(false));

    return () => {
      void pdfHandleRef.current?.dispose();
      pdfHandleRef.current = null;
    };
  }, []);

  const handleSaveAsset = async (asset: SavedSignatureAsset) => {
    const nextAssets = [asset, ...vaultAssets];
    setVaultAssets(nextAssets);
    if (cryptoVaultReady) {
      await saveSignatureAssetsToVault(nextAssets).catch(() => undefined);
    }

    if (fillingPlaceholderId) {
      setFields((prev) =>
        prev.map((f) =>
          f.id === fillingPlaceholderId
            ? { ...f, imageBytes: asset.pngBytes, completed: true }
            : f,
        ),
      );
      setFillingPlaceholderId(null);
    } else if (pdfBytes) {
      placeImageField(asset);
    }
  };

  const handleDeleteAsset = async (id: string) => {
    const nextAssets = vaultAssets.filter((a) => a.id !== id);
    setVaultAssets(nextAssets);
    if (cryptoVaultReady) {
      await saveSignatureAssetsToVault(nextAssets).catch(() => undefined);
    }
  };

  const handleSavePresets = async (next: SavedSignerPresets) => {
    setPresets(next);
    if (cryptoVaultReady) {
      await saveSignerPresetsToVault(next).catch(() => undefined);
    }
  };

  const handleFilesSelected = async (files: File[]) => {
    const file = files[0];
    setError(null);
    setIsWorking(true);

    try {
      await pdfHandleRef.current?.dispose();
      pdfHandleRef.current = null;

      const bytes = new Uint8Array(await file.arrayBuffer());
      const [handle, inspected, hash, placeholders] = await Promise.all([
        openPdfJsDocument(bytes, file.name),
        inspectPdfForEditor(bytes, file.name),
        computeSha256Hex(bytes),
        extractSigner2Placeholders(bytes),
      ]);

      pdfHandleRef.current = handle;
      setFileName(file.name);
      setPdfBytes(bytes);
      setDocSha256(hash);
      setPages(inspected.pages);
      setActivePage(1);
      setFields(placeholders);
      setSelectedFieldId(placeholders[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open PDF for signing.');
    } finally {
      setIsWorking(false);
    }
  };

  const formatTodayDate = () => {
    const d = new Date();
    return presets.dateFormat === 'us'
      ? `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`
      : d.toISOString().slice(0, 10);
  };

  const placeImageField = (asset: SavedSignatureAsset) => {
    const id = `sign-field-${crypto.randomUUID()}`;
    const isInitials = asset.kind === 'initials';
    const newField: PlacedSignField = {
      id,
      pageNumber: activePage,
      kind: asset.kind,
      signerRole: 'signer1',
      label: asset.label,
      x: 60,
      y: 120,
      width: isInitials ? 90 : 180,
      height: isInitials ? 48 : 72,
      rotation: 0,
      imageBytes: asset.pngBytes,
      completed: true,
    };
    setFields((prev) => [...prev, newField]);
    setSelectedFieldId(id);
  };

  const placeBasicField = (kind: SignatureFieldKind) => {
    if (!pdfBytes) return;
    if (signerRoleMode === 'signer1' && (kind === 'signature' || kind === 'initials')) {
      const matching = vaultAssets.find((a) => a.kind === kind);
      if (matching) {
        placeImageField(matching);
      } else {
        setCreatorModalKind(kind);
      }
      return;
    }

    const id = `sign-field-${crypto.randomUUID()}`;
    const isPlaceholder = signerRoleMode === 'signer2';
    const labelPrefix = isPlaceholder ? 'Signer 2' : 'Signer 1';

    const newField: PlacedSignField = {
      id,
      pageNumber: activePage,
      kind,
      signerRole: signerRoleMode,
      label: `${labelPrefix} ${kind}`,
      x: 70,
      y: 140,
      width: kind === 'checkbox' ? 24 : kind === 'initials' ? 95 : 170,
      height: kind === 'checkbox' ? 24 : kind === 'signature' ? 68 : 34,
      rotation: 0,
      textValue:
        !isPlaceholder && kind === 'date'
          ? formatTodayDate()
          : !isPlaceholder && kind === 'text'
            ? presets.fullName || 'Full Name'
            : undefined,
      checked: !isPlaceholder && kind === 'checkbox' ? true : false,
      completed: !isPlaceholder,
    };

    setFields((prev) => [...prev, newField]);
    setSelectedFieldId(id);
  };

  const handleClickPlaceholder = (field: PlacedSignField) => {
    if (field.kind === 'signature' || field.kind === 'initials') {
      const matching = vaultAssets.find((a) => a.kind === field.kind);
      if (matching) {
        setFields((prev) =>
          prev.map((f) =>
            f.id === field.id
              ? { ...f, imageBytes: matching.pngBytes, completed: true }
              : f,
          ),
        );
      } else {
        setFillingPlaceholderId(field.id);
        setCreatorModalKind(field.kind);
      }
      return;
    }

    if (field.kind === 'checkbox') {
      setFields((prev) =>
        prev.map((f) =>
          f.id === field.id ? { ...f, checked: !f.checked, completed: true } : f,
        ),
      );
      return;
    }

    const defaultVal =
      field.kind === 'date' ? formatTodayDate() : presets.fullName || 'Signer 2';
    setFields((prev) =>
      prev.map((f) =>
        f.id === field.id ? { ...f, textValue: defaultVal, completed: true } : f,
      ),
    );
  };

  const handleApplySelectedToAllPages = () => {
    const selected = fields.find((f) => f.id === selectedFieldId);
    if (!selected || pages.length <= 1) return;
    const replicated = replicateFieldAcrossPages(selected, pages);
    setFields((prev) => {
      const others = prev.filter((f) => f.id !== selected.id);
      return [...others, ...replicated];
    });
  };

  const handleExportSimple = async () => {
    if (!pdfBytes) return;
    setError(null);
    setIsWorking(true);
    try {
      const fontAssets = await loadLocalNotoFontAssets();
      const signedBytes = await pdfWorkerClient.exportSignedPdf(
        pdfBytes,
        {
          fields,
          pages,
          appendAuditPage,
          auditInfo: {
            signerName: presets.fullName || 'Document Signer',
            signerEmail: signerEmail.trim() || undefined,
            timestampIso: new Date().toISOString(),
            documentSha256: docSha256,
          },
          notoFontBytes: fontAssets.notoRegular,
        },
        fileName,
        setProgress,
      );
      saveAs(
        new Blob([new Uint8Array(signedBytes)], { type: 'application/pdf' }),
        `${sanitizeBaseName(fileName)}_signed.pdf`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export signed PDF.');
    } finally {
      setIsWorking(false);
      setProgress(null);
    }
  };

  const handleP12FileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setP12Summary(null);
    const bytes = new Uint8Array(await file.arrayBuffer());
    setP12Bytes(bytes);
    setP12FileName(file.name);
  };

  const handleVerifyP12 = () => {
    if (!p12Bytes) return;
    setError(null);
    try {
      const summary = inspectPkcs12Certificate(p12Bytes, p12Password);
      setP12Summary(summary);
    } catch (err) {
      setP12Summary(null);
      setError(err instanceof Error ? err.message : 'Failed to unlock .p12/.pfx certificate.');
    }
  };

  const handleExportCryptoP12 = async () => {
    if (!pdfBytes || !p12Bytes) return;
    setError(null);
    setIsWorking(true);
    try {
      let baseForSigning = pdfBytes;
      if (fields.length > 0) {
        const fontAssets = await loadLocalNotoFontAssets();
        baseForSigning = await pdfWorkerClient.exportSignedPdf(
          pdfBytes,
          {
            fields,
            pages,
            appendAuditPage: false,
            notoFontBytes: fontAssets.notoRegular,
          },
          fileName,
          setProgress,
        );
      }

      const cryptoSigned = await signPdfWithPkcs12(baseForSigning, p12Bytes, p12Password);
      saveAs(
        new Blob([new Uint8Array(cryptoSigned)], { type: 'application/pdf' }),
        `${sanitizeBaseName(fileName)}_pkcs7_signed.pdf`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cryptographic PDF signing failed.');
    } finally {
      setIsWorking(false);
      setProgress(null);
    }
  };

  const selectedField = fields.find((f) => f.id === selectedFieldId) ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">E-Signature Tool</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Draw, type, or upload signatures; save them encrypted locally; place fields or Signer 2
          placeholders; and export flattened or PKCS#7 signed PDFs.
        </p>
      </div>

      <LegalDisclaimer />

      <ErrorAlert message={error} onDismiss={() => setError(null)} />

      {/* Encrypted Vault & Presets */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Lock className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              Saved Signatures & Initials (Encrypted in IndexedDB)
            </h2>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCreatorModalKind('signature')}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                New Signature
              </button>
              <button
                type="button"
                onClick={() => setCreatorModalKind('initials')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                New Initials
              </button>
            </div>
          </div>

          {vaultAssets.length === 0 ? (
            <p className="text-xs text-slate-500">
              No saved signatures yet. Create one using Draw, Type, or Upload.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2 max-h-40 overflow-y-auto">
              {vaultAssets.map((asset) => {
                const url = URL.createObjectURL(
                  new Blob([new Uint8Array(asset.pngBytes)], { type: 'image/png' }),
                );
                return (
                  <div
                    key={asset.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 p-2 bg-slate-50 dark:bg-slate-950"
                  >
                    <button
                      type="button"
                      disabled={!pdfBytes}
                      onClick={() => placeImageField(asset)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer disabled:opacity-50"
                    >
                      <img
                        src={url}
                        alt={asset.label}
                        onLoad={() => URL.revokeObjectURL(url)}
                        className="h-9 w-16 object-contain bg-white rounded border border-slate-200"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold">{asset.label}</div>
                        <div className="text-[10px] uppercase text-slate-400">{asset.kind}</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteAsset(asset.id)}
                      aria-label={`Delete ${asset.label}`}
                      className="rounded p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
          <h2 className="text-sm font-semibold">Signer Presets</h2>
          <div className="grid gap-3 sm:grid-cols-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-500">Full Name</span>
              <input
                type="text"
                value={presets.fullName}
                onChange={(e) => void handleSavePresets({ ...presets, fullName: e.target.value })}
                placeholder="Alex Santos"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Initials</span>
              <input
                type="text"
                value={presets.initials}
                onChange={(e) => void handleSavePresets({ ...presets, initials: e.target.value })}
                placeholder="A.S."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-500">Date Format</span>
              <select
                value={presets.dateFormat}
                onChange={(e) =>
                  void handleSavePresets({
                    ...presets,
                    dateFormat: e.target.value as 'iso' | 'us',
                  })
                }
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
              >
                <option value="iso">YYYY-MM-DD</option>
                <option value="us">MM/DD/YYYY</option>
              </select>
            </label>
          </div>
          {docSha256 && (
            <p className="text-[11px] font-mono text-slate-500 truncate" title={docSha256}>
              Document SHA-256: {docSha256}
            </p>
          )}
        </div>
      </div>

      {!pdfBytes ? (
        <FileDropzone
          accept=".pdf,application/pdf"
          disabled={isWorking}
          label="Drop a PDF to sign or prepare for Signer 2"
          onFilesSelected={(files) => void handleFilesSelected(files)}
          onError={setError}
        />
      ) : (
        <div className="space-y-4">
          {/* Placement Toolbar */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setSignerRoleMode('signer1')}
                  className={`rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                    signerRoleMode === 'signer1'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Place My Fields (Signer 1)
                </button>
                <button
                  type="button"
                  onClick={() => setSignerRoleMode('signer2')}
                  className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold cursor-pointer ${
                    signerRoleMode === 'signer2'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Add Signer 2 Placeholder
                </button>
              </div>

              <div className="flex items-center gap-2 text-xs">
                <span>Page</span>
                <select
                  aria-label="Active page"
                  value={activePage}
                  onChange={(e) => setActivePage(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                >
                  {pages.map((p) => (
                    <option key={p.pageNumber} value={p.pageNumber}>
                      {p.pageNumber} of {pages.length}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 cursor-pointer"
                >
                  -
                </button>
                <span className="tabular-nums">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1 cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => placeBasicField('signature')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <FileSignature className="h-3.5 w-3.5" />
                Signature
              </button>
              <button
                type="button"
                onClick={() => placeBasicField('initials')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <FileSignature className="h-3.5 w-3.5" />
                Initials
              </button>
              <button
                type="button"
                onClick={() => placeBasicField('date')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <Calendar className="h-3.5 w-3.5" />
                Date
              </button>
              <button
                type="button"
                onClick={() => placeBasicField('text')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <Type className="h-3.5 w-3.5" />
                Text
              </button>
              <button
                type="button"
                onClick={() => placeBasicField('checkbox')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-medium cursor-pointer"
              >
                <CheckSquare className="h-3.5 w-3.5" />
                Checkbox
              </button>

              {selectedField && (
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  {(selectedField.kind === 'text' || selectedField.kind === 'date') &&
                    selectedField.completed !== false && (
                      <input
                        type="text"
                        aria-label="Edit field value"
                        value={selectedField.textValue ?? ''}
                        onChange={(e) =>
                          setFields((prev) =>
                            prev.map((f) =>
                              f.id === selectedField.id
                                ? { ...f, textValue: e.target.value }
                                : f,
                            ),
                          )
                        }
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs"
                      />
                    )}

                  {selectedField.kind === 'initials' && pages.length > 1 && (
                    <button
                      type="button"
                      onClick={handleApplySelectedToAllPages}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                    >
                      <CopyPlus className="h-3.5 w-3.5" />
                      Apply to all pages
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setFields((prev) => prev.filter((f) => f.id !== selectedField.id));
                      setSelectedFieldId(null);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/60 px-2 py-1 text-xs font-medium cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Signing Canvas */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/50 p-4 overflow-auto max-h-[65vh]">
            {pages[activePage - 1] && (
              <SignPageCanvas
                pdfJsDoc={pdfHandleRef.current?.doc ?? null}
                pageGeometry={pages[activePage - 1]}
                zoom={zoom}
                fields={fields.filter((f) => f.pageNumber === activePage)}
                selectedFieldId={selectedFieldId}
                onSelectField={setSelectedFieldId}
                onUpdateField={(id, patch) =>
                  setFields((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))
                }
                onClickPlaceholder={handleClickPlaceholder}
              />
            )}
          </div>

          {isWorking && <ProgressBar progress={progress} />}

          {/* Simple Mode vs Advanced .p12/.pfx Mode */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <h2 className="text-base font-bold">Simple E-Signature Export</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Flattens your placed signatures into the PDF and preserves any Signer 2 placeholders
                for the next recipient to open in this same tool.
              </p>

              <div className="space-y-2 text-xs">
                <label className="inline-flex items-center gap-2 cursor-pointer font-medium">
                  <input
                    type="checkbox"
                    checked={appendAuditPage}
                    onChange={(e) => setAppendAuditPage(e.target.checked)}
                  />
                  Append Audit Page (timestamp, SHA-256 hash, simple e-signature notice)
                </label>

                {appendAuditPage && (
                  <input
                    type="email"
                    value={signerEmail}
                    onChange={(e) => setSignerEmail(e.target.value)}
                    placeholder="Signer email (optional for Audit Page)"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                  />
                )}
              </div>

              <button
                type="button"
                disabled={isWorking}
                onClick={() => void handleExportSimple()}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-semibold px-4 py-2.5 text-sm cursor-pointer"
              >
                <Download className="h-4 w-4" />
                Download Signed PDF
              </button>
            </div>

            <div className="rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/40 dark:bg-amber-950/20 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-amber-600" />
                  Advanced: Cryptographic .p12 / .pfx Signing
                </h2>
                <button
                  type="button"
                  onClick={() => setShowAdvancedCrypto((prev) => !prev)}
                  className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {showAdvancedCrypto ? 'Hide' : 'Configure Certificate'}
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Separate from simple e-signatures: embeds a detached PKCS#7 SHA-256 cryptographic
                signature using your own `.p12` / `.pfx` X.509 certificate (`node-forge`).
              </p>

              {showAdvancedCrypto && (
                <div className="space-y-3 pt-1 text-xs">
                  <div className="flex items-start gap-2 rounded-xl bg-amber-100/70 dark:bg-amber-950/60 p-2.5 text-amber-900 dark:text-amber-200">
                    <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>
                      Your certificate and passphrase stay strictly in browser memory and are never
                      saved or transmitted.
                    </span>
                  </div>

                  <input
                    type="file"
                    accept=".p12,.pfx,application/x-pkcs12"
                    onChange={(e) => void handleP12FileChange(e)}
                    className="block w-full file:mr-3 file:rounded-lg file:border-0 file:bg-slate-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white cursor-pointer"
                  />
                  {p12FileName && <p className="text-slate-500">Loaded: {p12FileName}</p>}

                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={p12Password}
                      onChange={(e) => setP12Password(e.target.value)}
                      placeholder="Certificate passphrase"
                      className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2"
                    />
                    <button
                      type="button"
                      disabled={!p12Bytes}
                      onClick={handleVerifyP12}
                      className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 font-semibold cursor-pointer"
                    >
                      Verify Cert
                    </button>
                  </div>

                  {p12Summary && (
                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/40 p-2.5 space-y-0.5">
                      <div>
                        <strong>Subject:</strong> {p12Summary.commonName}
                      </div>
                      <div>
                        <strong>Issuer:</strong> {p12Summary.issuer}
                      </div>
                      <div>
                        <strong>Valid:</strong> {p12Summary.validFrom.slice(0, 10)} →{' '}
                        {p12Summary.validTo.slice(0, 10)}
                      </div>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={isWorking || !p12Bytes}
                    onClick={() => void handleExportCryptoP12()}
                    className="inline-flex items-center gap-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-semibold px-4 py-2 text-sm cursor-pointer"
                  >
                    <KeyRound className="h-4 w-4" />
                    Sign with .p12/.pfx Certificate
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {creatorModalKind && (
        <SignatureCreatorModal
          kind={creatorModalKind}
          defaultText={
            creatorModalKind === 'initials' ? presets.initials : presets.fullName
          }
          onSave={(asset) => void handleSaveAsset(asset)}
          onClose={() => {
            setCreatorModalKind(null);
            setFillingPlaceholderId(null);
          }}
        />
      )}
    </div>
  );
}
