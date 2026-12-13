export interface MoldDataEntry {
  name?: string;
  perimeter: number[];
  heightAcum: number[];
  dist?: number[];
}

export interface MoldOption {
  key: string;
  name: string;
  category: string;
}

export interface MoldArcMetrics {
  arcBase: number[];
  totalArcBase: number;
  rawHeight: number;
  rawMaxPerimeter: number;
  bellyArcFrac: number;
}

export const MOLD_CATEGORY_ORDER = [
  'Modelado',
  'Piao',
  'Bagda',
  'Truffy',
  'Careca',
  'Golfier',
  'Pigolbag',
  'Lapidado',
  'Hally',
  'Barrica',
  'Tangerina',
  'Magico',
  'Otros',
  'Corte Recto',
];

const CATEGORY_RULES: Array<[string, RegExp]> = [
  ['Corte Recto', /corte.?ret[oa]/i],
  ['Tangerina', /tangerin/i],
  ['Barrica', /barrica/i],
  ['Hally', /hally/i],
  ['Lapidado', /lapidado/i],
  ['Pigolbag', /pi[gn]ol?bag|pigobald|piglbag/i],
  ['Golfier', /golfier/i],
  ['Careca', /careca/i],
  ['Bagda', /bagda/i],
  ['Truffy', /truff/i],
  ['Piao', /piao/i],
  ['Magico', /magico/i],
  ['Modelado', /modelado/i],
];

export function categorizeMold(key: string): string {
  for (const [label, regex] of CATEGORY_RULES) {
    if (regex.test(key)) return label;
  }
  return 'Otros';
}

let cachedCatalogPromise: Promise<Record<string, MoldDataEntry>> | null = null;

/** Carrega e faz cache do catálogo oficial /data.json em memória. */
export function loadMoldCatalogData(): Promise<Record<string, MoldDataEntry>> {
  if (!cachedCatalogPromise) {
    cachedCatalogPromise = fetch('/data.json').then((res) => {
      if (!res.ok) {
        cachedCatalogPromise = null;
        throw new Error('Falha ao carregar catálogo de modelos (/data.json)');
      }
      return res.json() as Promise<Record<string, MoldDataEntry>>;
    });
  }
  return cachedCatalogPromise;
}

export function buildMoldCatalogIndex(data: Record<string, MoldDataEntry>): {
  list: MoldOption[];
  byCategory: Record<string, MoldOption[]>;
} {
  const list = Object.keys(data)
    .map((key) => ({
      key,
      name: data[key].name || key,
      category: categorizeMold(key),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt'));

  const byCategory: Record<string, MoldOption[]> = {};
  for (const m of list) {
    if (!byCategory[m.category]) byCategory[m.category] = [];
    byCategory[m.category].push(m);
  }
  return { list, byCategory };
}

/** Calcula o comprimento de arco real ao longo do gomo (mesma métrica do motor de moldes). */
export function computeMoldArcMetrics(entry: MoldDataEntry): MoldArcMetrics {
  const perimeter = entry.perimeter || [];
  const heightAcum = entry.heightAcum || [];
  const n = Math.min(perimeter.length, heightAcum.length);
  if (n < 2) {
    return {
      arcBase: [0],
      totalArcBase: 1,
      rawHeight: 1,
      rawMaxPerimeter: 1,
      bellyArcFrac: 0.55,
    };
  }

  const arcBase: number[] = [0];
  let maxPerim = 0;
  let bellyIdx = 0;
  for (let i = 0; i < n; i += 1) {
    const p = Math.max(0, Number(perimeter[i]) || 0);
    if (i > 0) {
      const dr = (p - Math.max(0, Number(perimeter[i - 1]) || 0)) / (2 * Math.PI);
      const dz = (Number(heightAcum[i]) || 0) - (Number(heightAcum[i - 1]) || 0);
      arcBase.push(arcBase[i - 1] + Math.hypot(dr, dz));
    }
    if (p >= maxPerim) {
      maxPerim = p;
      bellyIdx = i;
    }
  }

  const totalArcBase = Math.max(1e-3, arcBase[n - 1]);
  const rawHeight = Math.max(1e-3, Number(heightAcum[n - 1]) || totalArcBase);
  return {
    arcBase,
    totalArcBase,
    rawHeight,
    rawMaxPerimeter: Math.max(1e-3, maxPerim),
    bellyArcFrac: Math.max(0, Math.min(1, arcBase[bellyIdx] / totalArcBase)),
  };
}
