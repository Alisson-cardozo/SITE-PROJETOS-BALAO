import type { BandeiraGridRun } from './bandeiraImage';

export type BalaoProjetoMode = 'balao' | 'grade-livre';

export interface BalaoProjetoData {
  id: string;
  nome: string;
  createdAt: string;
  updatedAt: string;
  mode: BalaoProjetoMode;
  tamanhoBalaoCm: number;
  gomos: number;
  tacosPorGomo: number;
  tacosSubindo: number;
  tacoSizeCm: number;
  corrido: boolean;
  mirrorGomos: boolean;
  backgroundColor: string;
  ignoreBackgroundInCount: boolean;
  gridWidth: number;
  gridHeight: number;
  colorsRuns: BandeiraGridRun[];
  customGridEnabled: boolean;
  customGridCols: number;
  customGridRows: number;
  customGridColor: string;
  customGridThickness: number;
  showFineGrid: boolean;
  fineGridColor: string;
  showGomoLines: boolean;
  gomoLineColor: string;
  showNumbers: boolean;
  spacedEnabled?: boolean;
  spacedCols?: number;
  spacedRows?: number;
  spacedBorderColor?: string;
  spacedGapColor?: string;
  thumbnailDataUrl?: string;
}

const DB_NAME = 'alisson-projetos-balao-db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_DRAFTS = 'drafts';
const DRAFT_KEY = 'current';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !('indexedDB' in window)) {
      reject(new Error('IndexedDB indisponível'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DRAFTS)) {
        db.createObjectStore(STORE_DRAFTS);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Erro ao abrir banco local'));
  });
}

export async function listBalaoProjetos(): Promise<BalaoProjetoData[]> {
  try {
    const db = await openDatabase();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const store = tx.objectStore(STORE_PROJECTS);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (Array.isArray(req.result) ? req.result : []) as BalaoProjetoData[];
        items.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        resolve(items);
      };
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return [];
  }
}

export async function saveBalaoProjeto(project: BalaoProjetoData): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).put(project);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Não foi possível salvar o projeto.'));
    };
  });
}

export async function deleteBalaoProjeto(id: string): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECTS, 'readwrite');
    tx.objectStore(STORE_PROJECTS).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Não foi possível excluir o projeto.'));
    };
  });
}

export async function loadBalaoProjetoDraft(userId?: number): Promise<BalaoProjetoData | null> {
  try {
    const db = await openDatabase();
    const key = userId ? `${DRAFT_KEY}:u${userId}` : DRAFT_KEY;
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_DRAFTS, 'readonly');
      const req = tx.objectStore(STORE_DRAFTS).get(key);
      req.onsuccess = () => resolve((req.result as BalaoProjetoData | undefined) ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    });
  } catch {
    return null;
  }
}

export async function saveBalaoProjetoDraft(draft: BalaoProjetoData, userId?: number): Promise<void> {
  try {
    const db = await openDatabase();
    const key = userId ? `${DRAFT_KEY}:u${userId}` : DRAFT_KEY;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).put(draft, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // rascunho silencioso
  }
}

export async function clearBalaoProjetoDraft(userId?: number): Promise<void> {
  try {
    const db = await openDatabase();
    const key = userId ? `${DRAFT_KEY}:u${userId}` : DRAFT_KEY;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_DRAFTS, 'readwrite');
      tx.objectStore(STORE_DRAFTS).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // silencioso
  }
}

export function buildThumbnailDataUrl(colors: string[], width: number, height: number): string {
  const maxDim = 220;
  const scale = Math.min(maxDim / Math.max(width, 1), maxDim / Math.max(height, 1), 6);
  const w = Math.max(16, Math.round(width * scale));
  const h = Math.max(16, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const cellW = w / width;
  const cellH = h / height;
  for (let y = 0; y < height; y += 1) {
    let runStart = 0;
    let runColor = colors[y * width];
    for (let x = 1; x <= width; x += 1) {
      const curr = x < width ? colors[y * width + x] : null;
      if (curr !== runColor) {
        ctx.fillStyle = runColor;
        ctx.fillRect(runStart * cellW, y * cellH, (x - runStart) * cellW + 0.4, cellH + 0.4);
        runStart = x;
        runColor = curr as string;
      }
    }
  }
  return canvas.toDataURL('image/png');
}
