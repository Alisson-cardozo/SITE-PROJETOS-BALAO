/**
 * Persistência universal de rascunhos no navegador (localStorage + IndexedDB).
 *
 * - `localStorage` garante restauração instantânea síncrona ao abrir/atualizar (F5) sem piscar a tela.
 * - `IndexedDB` guarda o estado completo sem limite de 5 MB (inclusive imagens enviadas do dispositivo).
 * - Se um payload estourar a cota do `localStorage`, o fallback grava uma versão compacta no `localStorage`
 *   e o payload completo no `IndexedDB`, garantindo que o cliente NUNCA perca o trabalho.
 */

const IDB_NAME = 'alisson_workspace_drafts_db';
const IDB_VERSION = 1;
const IDB_STORE = 'drafts';

function openDraftDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
  });
}

export async function saveWorkspaceDraftIdb<T>(key: string, value: T): Promise<void> {
  try {
    const db = await openDraftDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IDB put failed'));
    });
    db.close();
  } catch {
    // ignore storage failures (e.g. private browsing restrictions)
  }
}

export async function loadWorkspaceDraftIdb<T>(key: string): Promise<T | null> {
  try {
    const db = await openDraftDb();
    const res = await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
      req.onerror = () => reject(req.error ?? new Error('IDB get failed'));
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function deleteWorkspaceDraftIdb(key: string): Promise<void> {
  try {
    const db = await openDraftDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IDB delete failed'));
    });
    db.close();
  } catch {
    // ignore
  }
}

/**
 * Grava síncrono no `localStorage` (com opção de compactador caso estoure a cota)
 * e assíncrono completo no `IndexedDB`.
 */
export function saveWorkspaceDraft<T>(
  key: string,
  fullValue: T,
  compactForLocal?: (value: T) => T
): boolean {
  let savedLocal = false;
  try {
    window.localStorage.setItem(key, JSON.stringify(fullValue));
    savedLocal = true;
  } catch {
    if (compactForLocal) {
      try {
        window.localStorage.setItem(key, JSON.stringify(compactForLocal(fullValue)));
        savedLocal = true;
      } catch {
        savedLocal = false;
      }
    }
  }
  void saveWorkspaceDraftIdb(key, fullValue);
  return savedLocal;
}

export function loadWorkspaceDraftSync<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as T;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function clearWorkspaceDraft(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
  void deleteWorkspaceDraftIdb(key);
}

/**
 * Garante gravação imediata antes de atualizar (F5), fechar aba ou trocar de janela.
 */
export function bindDraftFlushListeners(flushNow: () => void): () => void {
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flushNow();
  };
  window.addEventListener('beforeunload', flushNow);
  window.addEventListener('pagehide', flushNow);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('beforeunload', flushNow);
    window.removeEventListener('pagehide', flushNow);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
