const DB_NAME = 'pdf-toolkit-ocr-lang-db';
const DB_VERSION = 1;
const STORE_NAME = 'traineddata';

function openLangDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open OCR language cache DB'));
  });
}

export async function getCachedLanguageCodes(): Promise<string[]> {
  try {
    const db = await openLangDb();
    try {
      return await new Promise<string[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAllKeys();
        req.onsuccess = () => resolve((req.result as string[]) ?? []);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

export async function ensureLanguageCached(langCode: string): Promise<Uint8Array> {
  try {
    const db = await openLangDb();
    try {
      const cached = await new Promise<Uint8Array | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(langCode);
        req.onsuccess = () => resolve(req.result as Uint8Array | undefined);
        req.onerror = () => reject(req.error);
      });
      if (cached && cached.byteLength > 0) {
        return cached;
      }
    } finally {
      db.close();
    }
  } catch {
    // fallback to network fetch from self-hosted /tesseract/lang/
  }

  const res = await fetch(`/tesseract/lang/${langCode}.traineddata.gz`);
  if (!res.ok) {
    throw new Error(`Failed to load language pack "${langCode}" (${res.status}).`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());

  try {
    const db = await openLangDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(bytes, langCode);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // IndexedDB unavailable; still return downloaded bytes
  }

  return bytes;
}
