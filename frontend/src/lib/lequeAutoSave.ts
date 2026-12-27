import type { PlotPrintMode, TaqueamentoSettings } from './gomoWizardEngine';
import type { LequeCadConfig, LequeCadCurve } from './lequeCadEngine';
import type { ConeArtworkSlice, FanPaperPreset, FanType, SubtoneCleanupLevel } from './lequeEngine';
import type { WarpGrid } from './warpGrid';

const DRAFT_PREFIX = 'alisson_leque_draft_v1:';
const ACTIVE_WIZARD_KEY = 'alisson_gomo_active_wizard_v1';
const IDB_NAME = 'alisson_leque_autosave_db';
const IDB_VERSION = 2;
const IDB_IMAGE_STORE = 'images';
const IDB_DRAFT_STORE = 'drafts';

export type ConeArtworkSliceMeta = Omit<ConeArtworkSlice, 'src'> & { hasImage?: boolean };

export interface LequeDraftSnapshot {
  savedAt: number;
  step: string;
  projectName: string;
  comprimentoRealCm: number;
  gomos: number;
  bainhaLateralCm: number;
  fanType: FanType;
  partsPerCone: number;
  coneCount: number;
  coneHeights: number[];
  fanArtworkFitMode: 'rect' | 'ready_fan' | 'ready_fan_cones';
  fanArtworkGores: number;
  fanArtworkScaleX: number;
  fanArtworkScaleY: number;
  fanArtworkOffsetX: number;
  fanArtworkOffsetY: number;
  fanArtworkRepeat: boolean;
  fanRepeatPattern: 'tile' | 'mirror' | 'full';
  fanShowOnlyArtworkGores: boolean;
  fanArtworkVectorize: boolean;
  fanArtworkOutlineOnly: boolean;
  fanArtworkContours: boolean;
  fanSubtoneCleanup: SubtoneCleanupLevel;
  fanArtworkColorCount?: number;
  fanArtworkSmooth?: number;
  fanArtworkSpeckle?: number;
  fanArtworkOutlineWidth?: number;
  fanArtworkColorOverrides?: Record<number, string>;
  fanPrintMode?: 'sheet' | 'real1to1';
  fanPrintArtStyle?: 'color' | 'outline' | 'risk_seams';
  fanPrintIncludeDrawingSeams?: boolean;
  fanPaper?: FanPaperPreset;
  fanCustomW?: number;
  fanCustomH?: number;
  fanScalePct?: number;
  fanGapCm?: number;
  fanRealGapCm?: number;
  taqSettings?: TaqueamentoSettings;
  printByModules?: boolean;
  rollWidthCm?: number;
  joinAllowanceCm?: number;
  printMode?: PlotPrintMode;
  hasArtworkImage: boolean;
  fanReadyWarps?: Record<number, WarpGrid>;
  fanConeArtworksMeta?: Record<number, ConeArtworkSliceMeta>;
  cadConfig: LequeCadConfig;
}

export function makeLequeDraftKey(moldKey: string, mode: 'gomo' | 'leque', smooth: boolean): string {
  return `${DRAFT_PREFIX}${mode}:${smooth ? 'liso' : 'taq'}:${moldKey}`;
}

function roundNum(v: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function compactCurvesForLocalStorage(curves: LequeCadCurve[]): LequeCadCurve[] {
  // Strip unedited auto-generated curves from localStorage (they regenerate from image + warps
  // AND the full curve list is persisted in IndexedDB with no 5MB limit!)
  return curves
    .filter((c) => !c.fromAuto)
    .map((c) => ({
      ...c,
      points: c.points.map((p) => {
        const out: LequeCadCurve['points'][number] = {
          u: roundNum(p.u, 5),
          yCm: roundNum(p.yCm, 3),
        };
        if (p.inDu) out.inDu = roundNum(p.inDu, 5);
        if (p.inDy) out.inDy = roundNum(p.inDy, 3);
        if (p.outDu) out.outDu = roundNum(p.outDu, 5);
        if (p.outDy) out.outDy = roundNum(p.outDy, 3);
        if (p.breakBefore) out.breakBefore = true;
        return out;
      }),
    }));
}

function compactWarps(warps?: Record<number, WarpGrid>): Record<number, WarpGrid> | undefined {
  if (!warps || Object.keys(warps).length === 0) return undefined;
  const rp = (p: { x: number; y: number }) => ({ x: roundNum(p.x, 5), y: roundNum(p.y, 5) });
  const out: Record<number, WarpGrid> = {};
  for (const [k, g] of Object.entries(warps)) {
    out[Number(k)] = {
      corners: [rp(g.corners[0]), rp(g.corners[1]), rp(g.corners[2]), rp(g.corners[3])],
      topInner: g.topInner.map(rp),
      bottomInner: g.bottomInner.map(rp),
      leftInner: g.leftInner.map(rp),
      rightInner: g.rightInner.map(rp),
    };
  }
  return out;
}

/**
 * Synchronously saves a compact, quota-safe snapshot to localStorage (never fails on 300+ auto-contours!)
 * AND asynchronously saves the FULL snapshot (including all curves) to IndexedDB.
 */
export function saveLequeDraftSync(key: string, snapshot: LequeDraftSnapshot): boolean {
  const compactSnapshot: LequeDraftSnapshot = {
    ...snapshot,
    fanReadyWarps: compactWarps(snapshot.fanReadyWarps),
    cadConfig: {
      ...snapshot.cadConfig,
      curves: compactCurvesForLocalStorage(snapshot.cadConfig.curves || []),
    },
  };

  let savedLocal = false;
  try {
    localStorage.setItem(key, JSON.stringify(compactSnapshot));
    savedLocal = true;
  } catch {
    // Fallback: if localStorage is nearly full from other apps, still persist warps & settings!
    try {
      const minimal: LequeDraftSnapshot = {
        ...compactSnapshot,
        cadConfig: { ...compactSnapshot.cadConfig, curves: [] },
      };
      localStorage.setItem(key, JSON.stringify(minimal));
      savedLocal = true;
    } catch {
      savedLocal = false;
    }
  }

  // Always persist the FULL unlimited snapshot (including every curve & warp) in IndexedDB!
  void saveLequeDraftIdb(key, snapshot);
  return savedLocal;
}

export function loadLequeDraftSync(key: string): LequeDraftSnapshot | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LequeDraftSnapshot;
    if (!parsed || typeof parsed !== 'object' || !parsed.cadConfig) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearLequeDraft(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
  void deleteDraftImage(key);
  void deleteDraftConeImages(key);
  void deleteLequeDraftIdb(key);
}

export function saveActiveWizardSession(payload: { tabId: string; config: unknown } | null): void {
  try {
    if (!payload) {
      localStorage.removeItem(ACTIVE_WIZARD_KEY);
      return;
    }
    localStorage.setItem(ACTIVE_WIZARD_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
}

export function loadActiveWizardSession<T>(): { tabId: string; config: T } | null {
  try {
    const raw = localStorage.getItem(ACTIVE_WIZARD_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { tabId?: string; config?: T };
    if (!parsed || typeof parsed.tabId !== 'string' || !parsed.config) return null;
    return { tabId: parsed.tabId, config: parsed.config };
  } catch {
    return null;
  }
}

function openAutosaveDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_IMAGE_STORE)) {
          db.createObjectStore(IDB_IMAGE_STORE);
        }
        if (!db.objectStoreNames.contains(IDB_DRAFT_STORE)) {
          db.createObjectStore(IDB_DRAFT_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveLequeDraftIdb(key: string, snapshot: LequeDraftSnapshot): Promise<void> {
  const db = await openAutosaveDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_DRAFT_STORE, 'readwrite');
      const store = tx.objectStore(IDB_DRAFT_STORE);
      store.put(snapshot, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadLequeDraftIdb(key: string): Promise<LequeDraftSnapshot | null> {
  const db = await openAutosaveDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(IDB_DRAFT_STORE)) {
        db.close();
        resolve(null);
        return;
      }
      const tx = db.transaction(IDB_DRAFT_STORE, 'readonly');
      const store = tx.objectStore(IDB_DRAFT_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result as LequeDraftSnapshot | undefined;
        db.close();
        if (val && typeof val === 'object' && val.cadConfig) resolve(val);
        else resolve(null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteLequeDraftIdb(key: string): Promise<void> {
  const db = await openAutosaveDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      if (!db.objectStoreNames.contains(IDB_DRAFT_STORE)) {
        db.close();
        resolve();
        return;
      }
      const tx = db.transaction(IDB_DRAFT_STORE, 'readwrite');
      tx.objectStore(IDB_DRAFT_STORE).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function saveDraftImage(key: string, dataUrl: string | null): Promise<void> {
  const db = await openAutosaveDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_IMAGE_STORE, 'readwrite');
      const store = tx.objectStore(IDB_IMAGE_STORE);
      if (dataUrl) store.put(dataUrl, key);
      else store.delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadDraftImage(key: string): Promise<string | null> {
  const db = await openAutosaveDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_IMAGE_STORE, 'readonly');
      const store = tx.objectStore(IDB_IMAGE_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = typeof req.result === 'string' ? req.result : null;
        db.close();
        resolve(val);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteDraftImage(key: string): Promise<void> {
  return saveDraftImage(key, null);
}

export async function saveDraftConeImages(key: string, srcs: Record<number, string> | null): Promise<void> {
  const db = await openAutosaveDb();
  if (!db) return;
  const storeKey = `${key}:cones`;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_IMAGE_STORE, 'readwrite');
      const store = tx.objectStore(IDB_IMAGE_STORE);
      if (srcs && Object.keys(srcs).length > 0) store.put(srcs, storeKey);
      else store.delete(storeKey);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadDraftConeImages(key: string): Promise<Record<number, string> | null> {
  const db = await openAutosaveDb();
  if (!db) return null;
  const storeKey = `${key}:cones`;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_IMAGE_STORE, 'readonly');
      const store = tx.objectStore(IDB_IMAGE_STORE);
      const req = store.get(storeKey);
      req.onsuccess = () => {
        const val = req.result;
        db.close();
        if (val && typeof val === 'object') resolve(val as Record<number, string>);
        else resolve(null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function deleteDraftConeImages(key: string): Promise<void> {
  return saveDraftConeImages(key, null);
}
