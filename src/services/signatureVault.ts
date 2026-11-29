import type { SavedSignatureAsset, SavedSignerPresets } from '../core';

const DB_NAME = 'pdf-toolkit-sign-vault';
const DB_VERSION = 1;
const KEY_STORE = 'keys';
const VAULT_STORE = 'vault';
const AES_KEY_ID = 'local-vault-aes-key';
const ASSETS_RECORD_ID = 'saved-signatures';
const PRESETS_RECORD_ID = 'signer-presets';

interface EncryptedPayload {
  iv: Uint8Array;
  ciphertext: ArrayBuffer;
}

interface SerializedSignatureAsset {
  id: string;
  kind: 'signature' | 'initials';
  label: string;
  pngBase64: string;
  createdAt: number;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEY_STORE)) {
        db.createObjectStore(KEY_STORE);
      }
      if (!db.objectStoreNames.contains(VAULT_STORE)) {
        db.createObjectStore(VAULT_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open signature vault DB.'));
  });
}

async function getOrCreateAesKey(db: IDBDatabase): Promise<CryptoKey> {
  if (!crypto?.subtle) {
    throw new Error('Web Crypto API requires HTTPS or localhost.');
  }

  const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE, 'readonly');
    const req = tx.objectStore(KEY_STORE).get(AES_KEY_ID);
    req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
    req.onerror = () => reject(req.error);
  });

  if (existing) {
    return existing;
  }

  const generated = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(KEY_STORE, 'readwrite');
    tx.objectStore(KEY_STORE).put(generated, AES_KEY_ID);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return generated;
}

async function encryptJson<T>(db: IDBDatabase, key: CryptoKey, recordId: string, value: T): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(JSON.stringify(value));
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  const payload: EncryptedPayload = { iv, ciphertext };
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE, 'readwrite');
    tx.objectStore(VAULT_STORE).put(payload, recordId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function decryptJson<T>(db: IDBDatabase, key: CryptoKey, recordId: string): Promise<T | null> {
  const payload = await new Promise<EncryptedPayload | undefined>((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE, 'readonly');
    const req = tx.objectStore(VAULT_STORE).get(recordId);
    req.onsuccess = () => resolve(req.result as EncryptedPayload | undefined);
    req.onerror = () => reject(req.error);
  });

  if (!payload) return null;

  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: new Uint8Array(payload.iv) },
    key,
    payload.ciphertext,
  );
  return JSON.parse(new TextDecoder().decode(plaintext)) as T;
}

export async function loadEncryptedVault(): Promise<{
  assets: SavedSignatureAsset[];
  presets: SavedSignerPresets;
  cryptoAvailable: boolean;
}> {
  if (!crypto?.subtle || typeof indexedDB === 'undefined') {
    return {
      assets: [],
      presets: { fullName: '', initials: '', dateFormat: 'iso' },
      cryptoAvailable: false,
    };
  }

  const db = await openVaultDb();
  try {
    const key = await getOrCreateAesKey(db);
    const serialized = (await decryptJson<SerializedSignatureAsset[]>(db, key, ASSETS_RECORD_ID)) ?? [];
    const presets = (await decryptJson<SavedSignerPresets>(db, key, PRESETS_RECORD_ID)) ?? {
      fullName: '',
      initials: '',
      dateFormat: 'iso',
    };

    return {
      assets: serialized.map((s) => ({
        id: s.id,
        kind: s.kind,
        label: s.label,
        pngBytes: base64ToUint8(s.pngBase64),
        createdAt: s.createdAt,
      })),
      presets,
      cryptoAvailable: true,
    };
  } finally {
    db.close();
  }
}

export async function saveSignatureAssetsToVault(assets: SavedSignatureAsset[]): Promise<void> {
  const db = await openVaultDb();
  try {
    const key = await getOrCreateAesKey(db);
    const serialized: SerializedSignatureAsset[] = assets.map((a) => ({
      id: a.id,
      kind: a.kind,
      label: a.label,
      pngBase64: uint8ToBase64(a.pngBytes),
      createdAt: a.createdAt,
    }));
    await encryptJson(db, key, ASSETS_RECORD_ID, serialized);
  } finally {
    db.close();
  }
}

export async function saveSignerPresetsToVault(presets: SavedSignerPresets): Promise<void> {
  const db = await openVaultDb();
  try {
    const key = await getOrCreateAesKey(db);
    await encryptJson(db, key, PRESETS_RECORD_ID, presets);
  } finally {
    db.close();
  }
}
