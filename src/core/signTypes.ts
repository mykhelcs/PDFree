import type { PdfPageGeometry } from './editorTypes';

export type SignerRole = 'signer1' | 'signer2';

export type SignatureFieldKind = 'signature' | 'initials' | 'date' | 'text' | 'checkbox';

export interface PlacedSignField {
  id: string;
  pageNumber: number;
  kind: SignatureFieldKind;
  signerRole: SignerRole;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  /** For signature / initials: PNG bytes */
  imageBytes?: Uint8Array;
  /** For date / text */
  textValue?: string;
  /** For checkbox */
  checked?: boolean;
  /** Present when signer2 has filled a placeholder */
  completed?: boolean;
}

export interface SignAuditInfo {
  signerName: string;
  signerEmail?: string;
  timestampIso: string;
  documentSha256: string;
}

export interface SignExportOptions {
  fields: PlacedSignField[];
  pages: PdfPageGeometry[];
  appendAuditPage: boolean;
  auditInfo?: SignAuditInfo;
  notoFontBytes?: Uint8Array;
}

export interface Pkcs12CertificateSummary {
  commonName: string;
  issuer: string;
  validFrom: string;
  validTo: string;
}

export interface SavedSignatureAsset {
  id: string;
  kind: 'signature' | 'initials';
  label: string;
  pngBytes: Uint8Array;
  createdAt: number;
}

export interface SavedSignerPresets {
  fullName: string;
  initials: string;
  dateFormat: 'iso' | 'us';
}
