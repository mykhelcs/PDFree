import { Scale } from 'lucide-react';

export function LegalDisclaimer() {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900/80 p-3.5 text-xs text-slate-600 dark:text-slate-400">
      <Scale className="h-4 w-4 shrink-0 text-slate-500 mt-0.5" aria-hidden="true" />
      <p className="leading-relaxed">
        <strong>Legal Notice:</strong> Electronic signature validity varies by jurisdiction and
        document type (e.g., ESIGN/UETA in the US, eIDAS in the EU, Electronic Commerce Act in the
        Philippines). Simple visual signatures + SHA-256 audit pages do not constitute a
        certificate-authority-backed Qualified Electronic Signature. Use the{' '}
        <strong>Advanced .p12/.pfx Cryptographic Signing</strong> section when an X.509 PKI
        signature is required.
      </p>
    </div>
  );
}
