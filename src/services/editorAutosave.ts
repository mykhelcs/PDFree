import type { EditorObject } from '../core';

const DB_NAME = 'pdf-toolkit-editor-db';
const DB_VERSION = 1;
const STORE_NAME = 'sessions';
const CURRENT_KEY = 'current';

export interface AutosavedEditorSession {
  fileName: string;
  pdfBytes: Uint8Array;
  objects: EditorObject[];
  formValues: Record<string, string | boolean>;
  flattenForm: boolean;
  zoom: number;
  savedAt: number;
}

function openEditorDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB.'));
  });
}

export async function saveAutosavedEditorSession(session: AutosavedEditorSession): Promise<void> {
  const db = await openEditorDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(session, CURRENT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to autosave editor session.'));
    });
  } finally {
    db.close();
  }
}

export async function loadAutosavedEditorSession(): Promise<AutosavedEditorSession | null> {
  const db = await openEditorDb();
  try {
    return await new Promise<AutosavedEditorSession | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(CURRENT_KEY);
      req.onsuccess = () => {
        const result = req.result as AutosavedEditorSession | undefined;
        resolve(result ?? null);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to load autosaved session.'));
    });
  } finally {
    db.close();
  }
}

export async function clearAutosavedEditorSession(): Promise<void> {
  const db = await openEditorDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(CURRENT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear autosaved session.'));
    });
  } finally {
    db.close();
  }
}
