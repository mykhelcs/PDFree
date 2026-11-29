import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import SignaturePad from 'signature_pad';
import { Eraser, Image as ImageIcon, PenTool, Type, Undo2, X } from 'lucide-react';
import { removeSignatureBackgroundRgba } from '../../core';
import type { SavedSignatureAsset } from '../../core';

const HANDWRITING_FONTS = [
  { id: 'Caveat', label: 'Caveat' },
  { id: 'Dancing Script', label: 'Dancing Script' },
  { id: 'Pacifico', label: 'Pacifico' },
  { id: 'Great Vibes', label: 'Great Vibes' },
  { id: 'Sacramento', label: 'Sacramento' },
  { id: 'Satisfy', label: 'Satisfy' },
] as const;

interface SignatureCreatorModalProps {
  kind: 'signature' | 'initials';
  defaultText?: string;
  onSave: (asset: SavedSignatureAsset) => void;
  onClose: () => void;
}

type CreatorTab = 'draw' | 'type' | 'upload';

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (res) => (res ? resolve(res) : reject(new Error('Failed to encode PNG.'))),
      'image/png',
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

export function SignatureCreatorModal({
  kind,
  defaultText = '',
  onSave,
  onClose,
}: SignatureCreatorModalProps) {
  const [tab, setTab] = useState<CreatorTab>('draw');
  const [penColor, setPenColor] = useState('#0f172a');
  const [stylusOnly, setStylusOnly] = useState(false);

  // Type state
  const [typedText, setTypedText] = useState(
    defaultText || (kind === 'initials' ? 'A.S.' : 'Alex Santos'),
  );
  const [selectedFont, setSelectedFont] = useState<string>(HANDWRITING_FONTS[0].id);

  // Upload state
  const [uploadedBitmap, setUploadedBitmap] = useState<ImageBitmap | null>(null);
  const [bgThreshold, setBgThreshold] = useState(215);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState<string | null>(null);

  const drawCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const padRef = useRef<SignaturePad | null>(null);
  const uploadCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Initialize SignaturePad on Draw tab
  useEffect(() => {
    if (tab !== 'draw' || !drawCanvasRef.current) return;
    const canvas = drawCanvasRef.current;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.max(300, Math.round(rect.width * ratio));
    canvas.height = Math.max(160, Math.round(rect.height * ratio));
    const ctx = canvas.getContext('2d');
    ctx?.scale(ratio, ratio);

    const pad = new SignaturePad(canvas, {
      penColor,
      minWidth: 1.2,
      maxWidth: 3.4,
      throttle: 8,
    });
    padRef.current = pad;

    // Optional stylus-only palm rejection filter using PointerEvent.pointerType
    const rejectNonPen = (evt: PointerEvent) => {
      if (stylusOnly && evt.pointerType === 'touch') {
        evt.stopImmediatePropagation();
        evt.preventDefault();
      }
    };
    canvas.addEventListener('pointerdown', rejectNonPen, { capture: true });

    return () => {
      canvas.removeEventListener('pointerdown', rejectNonPen, { capture: true });
      pad.off();
      padRef.current = null;
    };
  }, [tab, stylusOnly]);

  useEffect(() => {
    if (padRef.current) {
      padRef.current.penColor = penColor;
    }
  }, [penColor]);

  // Re-run transparent background removal preview when upload bitmap or threshold changes
  useEffect(() => {
    if (!uploadedBitmap || !uploadCanvasRef.current) return;
    const canvas = uploadCanvasRef.current;
    const maxW = 500;
    const scale = uploadedBitmap.width > maxW ? maxW / uploadedBitmap.width : 1;
    canvas.width = Math.max(1, Math.round(uploadedBitmap.width * scale));
    canvas.height = Math.max(1, Math.round(uploadedBitmap.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(uploadedBitmap, 0, 0, canvas.width, canvas.height);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const cleaned = removeSignatureBackgroundRgba(imgData.data, bgThreshold);
    imgData.data.set(cleaned);
    ctx.putImageData(imgData, 0, 0);
    setUploadPreviewUrl(canvas.toDataURL('image/png'));
  }, [uploadedBitmap, bgThreshold]);

  useEffect(() => {
    return () => {
      uploadedBitmap?.close();
    };
  }, [uploadedBitmap]);

  const handleUploadChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const bmp = await createImageBitmap(file);
    setUploadedBitmap(bmp);
  };

  const handleUndoStroke = () => {
    const pad = padRef.current;
    if (!pad) return;
    const data = pad.toData();
    if (data.length > 0) {
      data.pop();
      pad.fromData(data);
    }
  };

  const handleConfirm = async () => {
    let pngBytes: Uint8Array | null = null;
    let label = kind === 'initials' ? 'Initials' : 'Signature';

    if (tab === 'draw') {
      const pad = padRef.current;
      const canvas = drawCanvasRef.current;
      if (!pad || !canvas || pad.isEmpty()) return;
      pngBytes = await canvasToPngBytes(canvas);
      label = `Drawn ${label}`;
    } else if (tab === 'type') {
      if (!typedText.trim()) return;
      await document.fonts.ready;
      const canvas = document.createElement('canvas');
      canvas.width = kind === 'initials' ? 260 : 560;
      canvas.height = 160;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = penColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `68px "${selectedFont}", cursive`;
        ctx.fillText(typedText.trim(), canvas.width / 2, canvas.height / 2, canvas.width - 24);
      }
      pngBytes = await canvasToPngBytes(canvas);
      canvas.width = 0;
      canvas.height = 0;
      label = `${typedText.trim()} (${selectedFont})`;
    } else if (tab === 'upload') {
      if (!uploadCanvasRef.current || !uploadedBitmap) return;
      pngBytes = await canvasToPngBytes(uploadCanvasRef.current);
      label = `Uploaded ${label}`;
    }

    if (!pngBytes) return;

    onSave({
      id: `sig-asset-${crypto.randomUUID()}`,
      kind,
      label,
      pngBytes,
      createdAt: Date.now(),
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Create ${kind}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold capitalize">Create {kind}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
            {(
              [
                { id: 'draw', label: 'Draw', icon: PenTool },
                { id: 'type', label: 'Type', icon: Type },
                { id: 'upload', label: 'Upload', icon: ImageIcon },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                    tab === item.id
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          {tab !== 'upload' && (
            <div className="flex items-center gap-1.5">
              {[
                { hex: '#0f172a', name: 'Black' },
                { hex: '#1d4ed8', name: 'Blue' },
                { hex: '#b91c1c', name: 'Crimson' },
              ].map((swatch) => (
                <button
                  key={swatch.hex}
                  type="button"
                  aria-label={`Ink ${swatch.name}`}
                  onClick={() => setPenColor(swatch.hex)}
                  style={{ backgroundColor: swatch.hex }}
                  className={`h-6 w-6 rounded-full border-2 cursor-pointer ${
                    penColor === swatch.hex
                      ? 'border-blue-500 ring-2 ring-blue-400/40'
                      : 'border-white dark:border-slate-800'
                  }`}
                />
              ))}
            </div>
          )}
        </div>

        {tab === 'draw' && (
          <div className="space-y-3">
            <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white overflow-hidden">
              <canvas
                ref={drawCanvasRef}
                style={{ touchAction: 'none' }}
                className="w-full h-44 block cursor-crosshair"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={stylusOnly}
                  onChange={(e) => setStylusOnly(e.target.checked)}
                />
                Stylus-only palm rejection (ignore finger touch)
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleUndoStroke}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo
                </button>
                <button
                  type="button"
                  onClick={() => padRef.current?.clear()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  Clear
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'type' && (
          <div className="space-y-3">
            <input
              type="text"
              aria-label="Typed signature text"
              value={typedText}
              onChange={(e) => setTypedText(e.target.value)}
              placeholder="Enter your name or initials"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm"
            />

            <div className="grid gap-2 sm:grid-cols-2">
              {HANDWRITING_FONTS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSelectedFont(f.id)}
                  className={`rounded-xl border p-3 text-center transition-colors cursor-pointer bg-white text-slate-900 ${
                    selectedFont === f.id
                      ? 'border-blue-600 ring-2 ring-blue-500/30'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div
                    style={{ fontFamily: `"${f.id}", cursive`, color: penColor }}
                    className="text-3xl leading-tight truncate"
                  >
                    {typedText || 'Preview'}
                  </div>
                  <div className="mt-1 text-[10px] text-slate-500">{f.label}</div>
                </button>
              ))}
            </div>
          </div>
        )}

        {tab === 'upload' && (
          <div className="space-y-3">
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
              onChange={(e) => void handleUploadChange(e)}
              className="block w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-blue-600 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white cursor-pointer"
            />
            <canvas ref={uploadCanvasRef} className="hidden" />
            {uploadPreviewUrl && (
              <div className="space-y-2">
                <div
                  className="rounded-xl border border-slate-300 dark:border-slate-700 p-3 flex items-center justify-center h-40"
                  style={{
                    backgroundImage:
                      'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
                    backgroundSize: '16px 16px',
                    backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                  }}
                >
                  <img
                    src={uploadPreviewUrl}
                    alt="Transparent signature preview"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <label className="block text-xs">
                  Background removal threshold: {bgThreshold}
                  <input
                    type="range"
                    min={150}
                    max={250}
                    value={bgThreshold}
                    onChange={(e) => setBgThreshold(Number(e.target.value))}
                    className="w-full"
                  />
                </label>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-xs font-medium cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 text-xs cursor-pointer"
          >
            Save & Use {kind}
          </button>
        </div>
      </div>
    </div>
  );
}
