import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Loader2, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import { BalloonThumbSvg } from '../components/BalloonThumbSvg';
import { MoldSilhouettePreview } from '../components/MoldSilhouettePreview';
import type { GomoWizardInitialConfig } from './GomoWizardWorkspace';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { jsPDF } from 'jspdf';
import { trackUsageDownload } from '../lib/pdfExport';
import './MoldCatalogGrid.css';

const MODEL_OPTIONS = [
  'Modelado',
  'Truff',
  'Piao',
  'Bagda',
  'Lapidado',
  'Careca',
  'Hally',
  'Pingolbag',
  'Golfier',
  'Barrica',
  'Tangerina',
  'Magico',
  'Outros',
];

const CATEGORY_DISPLAY_LABELS: Record<string, string> = {
  Piao: 'Pião',
  Bagda: 'Bagdá',
  Magico: 'Mágico',
};

function getCategoryLabel(cat: string): string {
  return CATEGORY_DISPLAY_LABELS[cat] ?? cat;
}

function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

interface MoldPointRow {
  id: string;
  alturaCm: string;
  larguraMeiaCm: string;
}

interface BaseMoldData {
  name?: string;
  /** Perímetro (circunferência) em cada ponto do perfil. */
  perimeter: number[];
  /** Altura real (inflado) acumulada em cada ponto. */
  heightAcum: number[];
  /**
   * Comprimento de cada passo no papel do molde (site: dist / getHeight()).
   * LargoBase = soma(dist). NÃO usar diferenças de heightAcum.
   */
  dist?: number[];
}

interface MoldSpecs {
  boca: number;
  gajomax: number;
  altoInflado: number;
  anchoInflado: number;
  volumen: number;
  pontos: {
    ponto: number;
    dL: number;
    accumL: number;
    widthHalf: number;
  }[];
}

const CATEGORY_RULES: [string, RegExp][] = [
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

function categorize(key: string): string {
  for (const [name, re] of CATEGORY_RULES) {
    if (re.test(key)) {
      if (name === 'Truffy') return 'Truff';
      if (name === 'Pigolbag') return 'Pingolbag';
      if (name === 'Otros' || name === 'Corte Recto') return 'Outros';
      return name;
    }
  }
  return 'Outros';
}


interface MoldTableFormProps {
  editMoldId?: number | null;
  onSaved?: () => void;
  onCancelEdit?: () => void;
  onOpenGomoWizard?: (config: GomoWizardInitialConfig) => void;
  onOpenIn3D?: (moldKey: string) => void;
  onOpenInLeque?: () => void;
  /** When true (Plotar Moldes Tacos tab), opens straight on the mold catalog, hides "Digitar Pontos" and hides "Gerar leque". */
  catalogOnly?: boolean;
  /** When true (Plotar Leque tab), opens straight on the mold catalog, hides "Digitar Pontos" and shows only "Gerar leque" (asking Taqueado or Liso). */
  lequeOnly?: boolean;
}

function createPoint(alturaCm = '', larguraMeiaCm = ''): MoldPointRow {
  return { id: Math.random().toString(36).slice(2), alturaCm, larguraMeiaCm };
}

const NEW_MOLD_DRAFT_KEY = 'cardozo:mold-table-draft:new';
const MOLD_TABLE_UI_KEY = 'cardozo:mold-table-ui:v1';

function getEditMoldDraftKey(moldId: number): string {
  return `cardozo:mold-table-draft:edit:${moldId}`;
}

interface MoldTableUiDraft {
  activeFormTab?: 'manual' | 'template';
  selectedBaseModelKey?: string;
  catalogCategory?: string;
  catalogSearch?: string;
}

function loadMoldTableUiDraft(): MoldTableUiDraft | null {
  try {
    const raw = window.localStorage.getItem(MOLD_TABLE_UI_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MoldTableUiDraft;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveMoldTableUiDraft(ui: MoldTableUiDraft): void {
  try {
    window.localStorage.setItem(MOLD_TABLE_UI_KEY, JSON.stringify(ui));
  } catch {
    // ignore
  }
}

interface NewMoldDraft {
  nomeMolde: string;
  modelo: string;
  quantidadeGomos: string;
  bainhaCm: string;
  points: Array<{ alturaCm: string; larguraMeiaCm: string }>;
  updatedAt: number;
}

function loadMoldDraftByKey(key: string): NewMoldDraft | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<NewMoldDraft>;
    if (!parsed || !Array.isArray(parsed.points)) return null;
    const validPoints = parsed.points
      .filter((p) => p && typeof p === 'object')
      .map((p) => ({
        alturaCm: typeof p.alturaCm === 'string' ? p.alturaCm : String(p.alturaCm ?? ''),
        larguraMeiaCm: typeof p.larguraMeiaCm === 'string' ? p.larguraMeiaCm : String(p.larguraMeiaCm ?? ''),
      }));
    return {
      nomeMolde: typeof parsed.nomeMolde === 'string' ? parsed.nomeMolde : '',
      modelo: typeof parsed.modelo === 'string' ? normalizeModelo(parsed.modelo) : MODEL_OPTIONS[0],
      quantidadeGomos: typeof parsed.quantidadeGomos === 'string' ? parsed.quantidadeGomos : '',
      bainhaCm: typeof parsed.bainhaCm === 'string' ? parsed.bainhaCm : '',
      points: validPoints.length > 0 ? validPoints : [{ alturaCm: '', larguraMeiaCm: '' }, { alturaCm: '', larguraMeiaCm: '' }],
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function loadNewMoldDraft(): NewMoldDraft | null {
  return loadMoldDraftByKey(NEW_MOLD_DRAFT_KEY);
}

function saveMoldDraftByKey(key: string, draft: NewMoldDraft): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // ignore storage quota errors
  }
}

function saveNewMoldDraft(draft: NewMoldDraft): void {
  saveMoldDraftByKey(NEW_MOLD_DRAFT_KEY, draft);
}

function clearMoldDraftByKey(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function clearNewMoldDraft(): void {
  clearMoldDraftByKey(NEW_MOLD_DRAFT_KEY);
}

function hasDraftContent(
  nomeMolde: string,
  quantidadeGomos: string,
  bainhaCm: string,
  points: MoldPointRow[]
): boolean {
  if (nomeMolde.trim() || quantidadeGomos.trim() || bainhaCm.trim()) return true;
  if (points.length > 2) return true;
  return points.some((p) => p.alturaCm.trim() !== '' || p.larguraMeiaCm.trim() !== '');
}

function normalizeModelo(raw: string): string {
  const match = MODEL_OPTIONS.find((option) => option.toLowerCase() === raw.trim().toLowerCase());
  return match ?? MODEL_OPTIONS[MODEL_OPTIONS.length - 1];
}

export function MoldTableForm({
  editMoldId = null,
  onSaved,
  onCancelEdit,
  onOpenGomoWizard,
  onOpenIn3D,
  onOpenInLeque,
  catalogOnly = false,
  lequeOnly = false,
}: MoldTableFormProps) {
  const isCatalogDirect = catalogOnly || lequeOnly;
  const { token } = useAuth();
  const initialDraft = useMemo(
    () => (editMoldId == null ? loadNewMoldDraft() : loadMoldDraftByKey(getEditMoldDraftKey(editMoldId))),
    []
  );
  const initialUi = useMemo(() => loadMoldTableUiDraft(), []);
  const [nomeMolde, setNomeMolde] = useState(() => initialDraft?.nomeMolde ?? '');
  const [modelo, setModelo] = useState(() => initialDraft?.modelo ?? MODEL_OPTIONS[0]);
  const [quantidadeGomos, setQuantidadeGomos] = useState(() => initialDraft?.quantidadeGomos ?? '');
  const [bainhaCm, setBainhaCm] = useState(() => initialDraft?.bainhaCm ?? '');
  const [points, setPoints] = useState<MoldPointRow[]>(() =>
    initialDraft && initialDraft.points.length > 0
      ? initialDraft.points.map((p) => createPoint(p.alturaCm, p.larguraMeiaCm))
      : [createPoint(), createPoint()]
  );
  const [bulkAddCount, setBulkAddCount] = useState('1');
  const [activeFormTab, setActiveFormTab] = useState<'manual' | 'template'>(() =>
    isCatalogDirect ? 'template' : (initialUi?.activeFormTab ?? 'manual')
  );
  const pointInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const pendingFocusRef = useRef<{ index: number; field: 'alturaCm' | 'larguraMeiaCm' } | null>(null);
  const prevEditMoldIdRef = useRef<number | null>(editMoldId);
  const editHydratedRef = useRef<boolean>(editMoldId == null);

  useEffect(() => {
    if (isCatalogDirect) {
      setActiveFormTab('template');
    }
  }, [isCatalogDirect]);

  // Base models states
  const [baseModelsData, setBaseModelsData] = useState<Record<string, BaseMoldData> | null>(null);
  const [selectedBaseModelKey, setSelectedBaseModelKey] = useState<string>(() => initialUi?.selectedBaseModelKey ?? '');
  const [catalogCategory, setCatalogCategory] = useState<string>(() => initialUi?.catalogCategory ?? '');
  const [catalogSearch, setCatalogSearch] = useState<string>(() => initialUi?.catalogSearch ?? '');

  useEffect(() => {
    saveMoldTableUiDraft({
      activeFormTab: isCatalogDirect ? undefined : activeFormTab,
      selectedBaseModelKey,
      catalogCategory,
      catalogSearch,
    });
  }, [isCatalogDirect, activeFormTab, selectedBaseModelKey, catalogCategory, catalogSearch]);
  const [catalogLimit, setCatalogLimit] = useState<number>(40);
  const [loadingBaseModels, setLoadingBaseModels] = useState(false);
  const [calculatedSpecs, setCalculatedSpecs] = useState<MoldSpecs | null>(null);
  const [useMoldModalOpen, setUseMoldModalOpen] = useState(false);
  const [lequeStyleStep, setLequeStyleStep] = useState(false);
  const scaleConfigRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadingBaseModels(true);
    fetch('/data.json')
      .then((res) => {
        if (!res.ok) throw new Error('Não foi possível carregar o arquivo data.json');
        return res.json();
      })
      .then((data: Record<string, BaseMoldData>) => {
        if (cancelled) return;
        setBaseModelsData(data);
      })
      .catch((err) => {
        console.error('Erro ao carregar dados do arquivo JSON:', err);
      })
      .finally(() => {
        if (!cancelled) setLoadingBaseModels(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Reset calculations when template inputs change
  useEffect(() => {
    setCalculatedSpecs(null);
  }, [selectedBaseModelKey, quantidadeGomos, bainhaCm, modelo]);


  const [loadingMold, setLoadingMold] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [loadedEditorName, setLoadedEditorName] = useState<string | null>(null);
  const [canEditLoaded, setCanEditLoaded] = useState(true);

  const isEditing = editMoldId != null;

  useEffect(() => {
    const prevEditId = prevEditMoldIdRef.current;
    prevEditMoldIdRef.current = editMoldId;

    if (editMoldId == null) {
      // Só restaura o rascunho se o usuário saiu de uma edição de molde existente para criar um novo.
      // Nunca apaga os pontos digitados quando o token atualiza ou o componente remonta.
      if (prevEditId != null) {
        const draft = loadNewMoldDraft();
        setNomeMolde(draft?.nomeMolde ?? '');
        setModelo(draft?.modelo ?? MODEL_OPTIONS[0]);
        setQuantidadeGomos(draft?.quantidadeGomos ?? '');
        setBainhaCm(draft?.bainhaCm ?? '');
        setPoints(
          draft && draft.points.length > 0
            ? draft.points.map((p) => createPoint(p.alturaCm, p.larguraMeiaCm))
            : [createPoint(), createPoint()]
        );
        setLoadedEditorName(null);
        setCanEditLoaded(true);
        setFormError(null);
        setFormSuccess(null);
      }
      return;
    }

    if (!token) {
      return;
    }

    let cancelled = false;
    setLoadingMold(true);
    setFormError(null);
    setFormSuccess(null);
    setCanEditLoaded(true);

    api
      .getMold(editMoldId, token)
      .then((response) => {
        if (cancelled) {
          return;
        }
        const mold = response.data;
        if (!mold.can_edit) {
          setCanEditLoaded(false);
          setFormError('Apenas quem criou o molde pode editar. Crie uma copia na galeria para usar este molde.');
          return;
        }
        setCanEditLoaded(true);
        const editDraft = loadMoldDraftByKey(getEditMoldDraftKey(editMoldId));
        if (editDraft) {
          setNomeMolde(editDraft.nomeMolde);
          setModelo(editDraft.modelo);
          setQuantidadeGomos(editDraft.quantidadeGomos);
          setBainhaCm(editDraft.bainhaCm);
          setPoints(editDraft.points.map((p) => createPoint(p.alturaCm, p.larguraMeiaCm)));
        } else {
          setNomeMolde(mold.nome);
          setModelo(normalizeModelo(mold.modelo));
          setQuantidadeGomos(String(mold.quantidade_gomos));
          setBainhaCm(String(mold.bainha_cm));
          setPoints(
            mold.pontos.length > 0
              ? mold.pontos.map((point) => createPoint(String(point.altura_cm), String(point.largura_meia_cm)))
              : [createPoint(), createPoint()]
          );
        }
        setLoadedEditorName(mold.updated_by.name || mold.created_by.name || null);
        editHydratedRef.current = true;
      })
      .catch((error) => {
        if (!cancelled) {
          setCanEditLoaded(false);
          setFormError(error instanceof ApiError ? error.message : 'Nao foi possivel carregar o molde.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingMold(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [editMoldId, token]);

  const baseModelsList = useMemo(() => {
    if (!baseModelsData) return [];
    return Object.keys(baseModelsData)
      .map((key) => ({
        key,
        name: baseModelsData[key].name || key,
        category: categorize(key),
        data: baseModelsData[key],
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt', { numeric: true }));
  }, [baseModelsData]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    baseModelsList.forEach((m) => {
      counts[m.category] = (counts[m.category] ?? 0) + 1;
    });
    return counts;
  }, [baseModelsList]);

  const filteredCatalogModels = useMemo(() => {
    const query = normalizeSearchText(catalogSearch);
    return baseModelsList.filter((m) => {
      if (catalogCategory && m.category !== catalogCategory) return false;
      if (!query) return true;
      const haystack = normalizeSearchText(`${m.name} ${getCategoryLabel(m.category)} ${m.category}`);
      return haystack.includes(query);
    });
  }, [baseModelsList, catalogCategory, catalogSearch]);

  const selectedBaseModel = useMemo(() => {
    if (!selectedBaseModelKey) return null;
    return baseModelsList.find((m) => m.key === selectedBaseModelKey) ?? null;
  }, [baseModelsList, selectedBaseModelKey]);

  const handleSelectCatalogModel = (item: (typeof baseModelsList)[number]) => {
    setSelectedBaseModelKey(item.key);
    setModelo(item.category);
    setNomeMolde(item.name);
    setFormError(null);
    setFormSuccess(null);
    setTimeout(() => {
      scaleConfigRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 50);
  };

  function handleDownloadPDF() {
    if (!calculatedSpecs) return;
    const doc = new jsPDF();
    let y = 20;

    // Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(`Ficha Tecnica do Molde: ${nomeMolde}`, 14, y);
    y += 10;

    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(`Modelo / Categoria: ${modelo}`, 14, y);
    y += 6;
    doc.text(`Quantidade de Gomos: ${quantidadeGomos}`, 14, y);
    doc.text(`Tamanho da Bainha: ${bainhaCm} cm`, 100, y);
    y += 10;

    // Specs
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Medidas Reais (Estimadas)', 14, y);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Diametro da Boca: ${calculatedSpecs.boca.toFixed(1)} cm`, 14, y);
    doc.text(`Largura Max. Gomo: ${calculatedSpecs.gajomax.toFixed(1)} cm`, 100, y);
    y += 6;
    doc.text(`Altura Cheio: ${calculatedSpecs.altoInflado.toFixed(1)} cm`, 14, y);
    doc.text(`Largura Cheio: ${calculatedSpecs.anchoInflado.toFixed(1)} cm`, 100, y);
    y += 6;
    doc.text(`Volume Estimado: ${calculatedSpecs.volumen.toFixed(2)} m3`, 14, y);
    y += 12;

    // Table Header
    doc.setFont('helvetica', 'bold');
    doc.text('Ponto', 14, y);
    doc.text('Comprimento (cm)', 40, y);
    doc.text('Acumulado (cm)', 90, y);
    doc.text('Largura/2 (cm)', 140, y);
    doc.line(14, y + 2, 196, y + 2);
    y += 8;

    doc.setFont('helvetica', 'normal');
    calculatedSpecs.pontos.forEach((p, idx) => {
      if (y > 270) {
        doc.addPage();
        y = 20;
        // Table Header again
        doc.setFont('helvetica', 'bold');
        doc.text('Ponto', 14, y);
        doc.text('Comprimento (cm)', 40, y);
        doc.text('Acumulado (cm)', 90, y);
        doc.text('Largura/2 (cm)', 140, y);
        doc.line(14, y + 2, 196, y + 2);
        y += 8;
        doc.setFont('helvetica', 'normal');
      }

      doc.text(String(p.ponto), 14, y);
      doc.text(idx === 0 ? '-' : p.dL.toFixed(1), 40, y);
      doc.text(p.accumL.toFixed(1), 90, y);
      doc.text(p.widthHalf.toFixed(1), 140, y);
      y += 6;
    });

    const pdfName = `escala_${nomeMolde.toLowerCase().replace(/\s+/g, '_')}.pdf`;
    doc.save(pdfName);
    trackUsageDownload('molde', pdfName);
  }

  function handleDownloadCSV() {
    if (!calculatedSpecs) return;
    let csv = '\ufeffPonto;Comprimento (cm);Comprimento Acumulado (cm);Largura/2 (cm)\n';
    calculatedSpecs.pontos.forEach((p, idx) => {
      csv += `${p.ponto};${idx === 0 ? 0 : p.dL.toFixed(2)};${p.accumL.toFixed(2)};${p.widthHalf.toFixed(2)}\n`;
    });

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    const csvName = `escala_${nomeMolde.toLowerCase().replace(/\s+/g, '_')}.csv`;
    link.setAttribute('download', csvName);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    trackUsageDownload('molde', csvName);
  }


  // Salva rascunho automaticamente enquanto o cliente digita um molde novo OU edita um existente (evita perda ao atualizar!)
  useEffect(() => {
    if (isCatalogDirect) return;
    if (isEditing && editMoldId != null) {
      if (!editHydratedRef.current || loadingMold || !canEditLoaded) return;
      saveMoldDraftByKey(getEditMoldDraftKey(editMoldId), {
        nomeMolde,
        modelo,
        quantidadeGomos,
        bainhaCm,
        points: points.map((p) => ({ alturaCm: p.alturaCm, larguraMeiaCm: p.larguraMeiaCm })),
        updatedAt: Date.now(),
      });
      return;
    }
    if (!hasDraftContent(nomeMolde, quantidadeGomos, bainhaCm, points)) {
      clearNewMoldDraft();
      return;
    }
    saveNewMoldDraft({
      nomeMolde,
      modelo,
      quantidadeGomos,
      bainhaCm,
      points: points.map((p) => ({ alturaCm: p.alturaCm, larguraMeiaCm: p.larguraMeiaCm })),
      updatedAt: Date.now(),
    });
  }, [isEditing, editMoldId, loadingMold, canEditLoaded, isCatalogDirect, nomeMolde, modelo, quantidadeGomos, bainhaCm, points]);

  // Move foco automaticamente quando Enter adiciona uma nova linha ao final da tabela
  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending) return;
    const row = points[pending.index];
    if (!row) return;
    const el = pointInputRefs.current[`${row.id}:${pending.field}`];
    if (el) {
      el.focus();
      el.select();
      pendingFocusRef.current = null;
    }
  }, [points]);

  const draftActive = !isEditing && hasDraftContent(nomeMolde, quantidadeGomos, bainhaCm, points);

  function handleClearDraft() {
    if (
      !window.confirm(
        `Deseja apagar o rascunho atual (${points.length} pontos) e começar um molde do zero?`
      )
    ) {
      return;
    }
    clearNewMoldDraft();
    setNomeMolde('');
    setModelo(MODEL_OPTIONS[0]);
    setQuantidadeGomos('');
    setBainhaCm('');
    setPoints([createPoint(), createPoint()]);
    setFormError(null);
    setFormSuccess(null);
  }

  function focusPointField(index: number, field: 'alturaCm' | 'larguraMeiaCm') {
    const target = points[index];
    if (!target) return;
    const el = pointInputRefs.current[`${target.id}:${field}`];
    if (el) {
      el.focus();
      el.select();
    }
  }

  function handleFormKeyDown(event: KeyboardEvent<HTMLFormElement>) {
    if (event.key !== 'Enter') return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const tag = target.tagName.toLowerCase();
    // Bloqueia envio acidental do formulario ao apertar Enter dentro de qualquer campo de texto/numero
    if (tag === 'input' || tag === 'select') {
      event.preventDefault();
    }
  }

  function handlePointKeyDown(
    event: KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
    field: 'alturaCm' | 'larguraMeiaCm'
  ) {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      if (field === 'alturaCm') {
        focusPointField(rowIndex, 'larguraMeiaCm');
      } else if (rowIndex + 1 < points.length) {
        focusPointField(rowIndex + 1, 'alturaCm');
      } else {
        // Na última linha, Enter cria automaticamente o próximo ponto e já foca a Altura!
        pendingFocusRef.current = { index: points.length, field: 'alturaCm' };
        setPoints((prev) => [...prev, createPoint()]);
      }
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (rowIndex + 1 < points.length) {
        focusPointField(rowIndex + 1, field);
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (rowIndex > 0) {
        focusPointField(rowIndex - 1, field);
      }
    }
  }

  function addPoints(count: number) {
    const safeCount = Math.max(1, Math.min(500, Math.floor(count) || 1));
    setPoints((prev) => [...prev, ...Array.from({ length: safeCount }, () => createPoint())]);
  }

  function removePoint(id: string) {
    setPoints((prev) => (prev.length > 1 ? prev.filter((point) => point.id !== id) : prev));
  }

  function updatePoint(id: string, field: 'alturaCm' | 'larguraMeiaCm', value: string) {
    setPoints((prev) => prev.map((point) => (point.id === id ? { ...point, [field]: value } : point)));
  }



  async function handleSave(event: FormEvent) {
    event.preventDefault();
    if (!token || saving || (isEditing && !canEditLoaded)) {
      return;
    }

    const nome = nomeMolde.trim();
    const gomos = Number(quantidadeGomos);
    const bainha = Number(bainhaCm);

    if (!nome) {
      setFormError('Informe o nome do molde.');
      return;
    }
    if (!Number.isFinite(gomos) || gomos < 1) {
      setFormError('Informe a quantidade de gomos.');
      return;
    }
    if (!Number.isFinite(bainha) || bainha < 0) {
      setFormError('Informe o tamanho da bainha.');
      return;
    }

    if (points.length < 2) {
      setFormError('Adicione pelo menos 2 pontos para salvar o molde.');
      return;
    }

    const emptyRowIndex = points.findIndex(
      (point) => point.alturaCm.trim() === '' || point.larguraMeiaCm.trim() === ''
    );
    if (emptyRowIndex !== -1) {
      setFormError(
        `Preencha Altura e Largura/2 no ponto ${emptyRowIndex + 1} (ou remova linhas vazias antes de salvar).`
      );
      const missingField = points[emptyRowIndex].alturaCm.trim() === '' ? 'alturaCm' : 'larguraMeiaCm';
      focusPointField(emptyRowIndex, missingField);
      return;
    }

    const pontosPayload = points.map((point) => ({
      altura_cm: Number(point.alturaCm.replace(',', '.')),
      largura_meia_cm: Number(point.larguraMeiaCm.replace(',', '.')),
    }));

    const invalidRowIndex = pontosPayload.findIndex(
      (point) => !Number.isFinite(point.altura_cm) || !Number.isFinite(point.largura_meia_cm)
    );
    if (invalidRowIndex !== -1) {
      setFormError(`Valor inválido no ponto ${invalidRowIndex + 1}. Informe apenas números.`);
      focusPointField(invalidRowIndex, 'alturaCm');
      return;
    }

    setSaving(true);
    setFormError(null);
    setFormSuccess(null);

    try {
      const payload = {
        nome,
        modelo,
        quantidade_gomos: Math.floor(gomos),
        bainha_cm: bainha,
        pontos: pontosPayload,
      };

      if (isEditing && editMoldId != null) {
        await api.updateMold(editMoldId, payload, token);
        clearMoldDraftByKey(getEditMoldDraftKey(editMoldId));
      } else {
        await api.createMold(payload, token);
        clearNewMoldDraft();
      }

      onSaved?.();
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : 'Nao foi possivel salvar o molde.');
    } finally {
      setSaving(false);
    }
  }

  const computedPoints = useMemo(() => {
    let acumulada = 0;
    return points.map((point, index) => {
      const altura = Number(point.alturaCm) || 0;
      acumulada = index === 0 ? altura : acumulada + altura;
      return {
        ...point,
        ponto: index + 1,
        alturaAcumuladaCm: acumulada,
        larguraMeiaValue: Number(point.larguraMeiaCm) || 0,
      };
    });
  }, [points]);

  return (
    <form
      className="mold-form-layout"
      style={isCatalogDirect ? { gridTemplateColumns: '1fr' } : undefined}
      onSubmit={(event) => void handleSave(event)}
      onKeyDown={handleFormKeyDown}
    >
      <div className="mold-form-panel">
        <div className="mold-form-header mold-form-header-row">
          <div>
            <h2>
              {lequeOnly
                ? 'Plotar Leque (Riscado ou Taqueado)'
                : catalogOnly
                  ? 'Plotar (Moldes Tacos)'
                  : isEditing
                    ? 'Modificar Tabela de Molde'
                    : 'Adicionar sua Tabela de Molde'}
            </h2>
            {isEditing && loadedEditorName ? (
              <p className="mold-form-subtitle">Editando molde existente. Ultima gravacao: {loadedEditorName}.</p>
            ) : null}
          </div>
          <div className="mold-form-header-actions">
            {isEditing && onCancelEdit ? (
              <button
                type="button"
                className="mold-secondary-button"
                onClick={() => {
                  if (editMoldId != null) clearMoldDraftByKey(getEditMoldDraftKey(editMoldId));
                  onCancelEdit();
                }}
                disabled={saving}
              >
                Cancelar
              </button>
            ) : null}
            {activeFormTab === 'manual' && (
              <button type="submit" className="mold-save-button" disabled={saving || loadingMold}>
                {saving ? <Loader2 size={16} className="mold-import-spinner" /> : <Save size={16} />}
                {saving ? 'Salvando...' : isEditing ? 'Salvar alteracoes' : 'Salvar molde'}
              </button>
            )}
          </div>
        </div>

        {loadingMold && <p className="mold-form-loading">Carregando molde...</p>}
        {formError && <p className="mold-import-error">{formError}</p>}
        {formSuccess && <p className="mold-form-success">{formSuccess}</p>}

        {/* Abas do Formulário */}
        <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #263349', marginBottom: '24px', paddingBottom: '1px' }}>
          {!isCatalogDirect && (
          <button
            type="button"
            onClick={() => setActiveFormTab('manual')}
            style={{
              padding: '10px 16px',
              background: activeFormTab === 'manual' ? 'rgba(38, 51, 73, 0.5)' : 'transparent',
              border: 'none',
              borderBottom: activeFormTab === 'manual' ? '2px solid #3b82f6' : '2px solid transparent',
              color: activeFormTab === 'manual' ? '#f2f6fb' : '#8fa3bd',
              fontWeight: '600',
              cursor: 'pointer',
              fontSize: '14px',
              transition: 'all 0.2s',
              borderTopLeftRadius: '6px',
              borderTopRightRadius: '6px',
            }}
          >
            ✍️ Digitar Pontos
          </button>
          )}
          <button
            type="button"
            onClick={() => setActiveFormTab('template')}
            style={{
              padding: '10px 16px',
              background: activeFormTab === 'template' ? 'rgba(38, 51, 73, 0.5)' : 'transparent',
              border: 'none',
              borderBottom: activeFormTab === 'template' ? '2px solid #f59e0b' : '2px solid transparent',
              color: activeFormTab === 'template' ? '#f2f6fb' : '#8fa3bd',
              fontWeight: '600',
              cursor: 'pointer',
              fontSize: '14px',
              transition: 'all 0.2s',
              borderTopLeftRadius: '6px',
              borderTopRightRadius: '6px',
            }}
          >
            ⚡ Escala do Molde
          </button>
        </div>

        {activeFormTab === 'manual' ? (
          <>
            <div className="mold-form-grid">
              <label className="auth-field">
                <span>
                  Nome do Molde <em className="mold-required-mark">*</em>
                </span>
                <input
                  type="text"
                  required
                  placeholder="Obrigatório (ex: JZ10)"
                  value={nomeMolde}
                  onChange={(event) => setNomeMolde(event.target.value)}
                  disabled={loadingMold}
                />
              </label>

              <label className="auth-field">
                <span>Modelo</span>
                <select value={modelo} onChange={(event) => setModelo(event.target.value)} disabled={loadingMold}>
                  {MODEL_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>

              <label className="auth-field">
                <span>
                  Quantidade de Gomos <em className="mold-required-mark">*</em>
                </span>
                <input
                  type="number"
                  min={1}
                  required
                  placeholder="Obrigatório"
                  value={quantidadeGomos}
                  onChange={(event) => setQuantidadeGomos(event.target.value)}
                  disabled={loadingMold}
                />
              </label>

              <label className="auth-field">
                <span>
                  Tamanho da Bainha (cm) <em className="mold-required-mark">*</em>
                </span>
                <input
                  type="number"
                  min={0}
                  step="0.1"
                  required
                  placeholder="Obrigatório"
                  value={bainhaCm}
                  onChange={(event) => setBainhaCm(event.target.value)}
                  disabled={loadingMold}
                />
              </label>
            </div>

            <div className="mold-points-header" style={{ marginTop: '24px' }}>
              <div>
                <h3>Pontos do Molde ({points.length})</h3>
                <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
                  Dica: aperte <strong>Enter</strong> para pular para o próximo campo (e criar novo ponto no final).
                  {draftActive ? (
                    <span style={{ color: '#4ade80', marginLeft: '6px' }}>
                      ✓ Rascunho salvo automaticamente
                    </span>
                  ) : null}
                </p>
              </div>
              <div className="mold-points-actions" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                {draftActive && (
                  <button
                    type="button"
                    className="mold-secondary-button"
                    onClick={handleClearDraft}
                    disabled={loadingMold || saving}
                    title="Apagar rascunho atual e começar um molde vazio"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 12px', fontSize: '0.82rem' }}
                  >
                    <RotateCcw size={14} />
                    Limpar rascunho
                  </button>
                )}
                <div className="mold-add-point-group">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    className="mold-add-point-count"
                    value={bulkAddCount}
                    onChange={(event) => setBulkAddCount(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        event.stopPropagation();
                        addPoints(Number(bulkAddCount));
                      }
                    }}
                    onWheel={(event) => event.currentTarget.blur()}
                    aria-label="Quantidade de pontos para adicionar"
                    disabled={loadingMold}
                  />
                  <button
                    type="button"
                    className="mold-add-point"
                    onClick={() => addPoints(Number(bulkAddCount))}
                    disabled={loadingMold}
                  >
                    <Plus size={16} />
                    Adicionar pontos
                  </button>
                </div>
              </div>
            </div>

            <div className="mold-points-table-wrapper">
              <table className="mold-points-table">
                <thead>
                  <tr>
                    <th>Ponto</th>
                    <th>Altura (cm)</th>
                    <th>Largura/2 (cm)</th>
                    <th aria-label="Remover" />
                  </tr>
                </thead>
                <tbody>
                  {computedPoints.map((point, rowIndex) => (
                    <tr key={point.id}>
                      <td data-label="Ponto">{point.ponto}</td>
                      <td data-label="Altura (cm)">
                        <input
                          ref={(el) => {
                            pointInputRefs.current[`${point.id}:alturaCm`] = el;
                          }}
                          type="number"
                          step="0.1"
                          inputMode="decimal"
                          value={point.alturaCm}
                          onChange={(event) => updatePoint(point.id, 'alturaCm', event.target.value)}
                          onKeyDown={(event) => handlePointKeyDown(event, rowIndex, 'alturaCm')}
                          onWheel={(event) => event.currentTarget.blur()}
                          disabled={loadingMold}
                        />
                      </td>
                      <td data-label="Largura/2 (cm)">
                        <input
                          ref={(el) => {
                            pointInputRefs.current[`${point.id}:larguraMeiaCm`] = el;
                          }}
                          type="number"
                          step="0.1"
                          inputMode="decimal"
                          value={point.larguraMeiaCm}
                          onChange={(event) => updatePoint(point.id, 'larguraMeiaCm', event.target.value)}
                          onKeyDown={(event) => handlePointKeyDown(event, rowIndex, 'larguraMeiaCm')}
                          onWheel={(event) => event.currentTarget.blur()}
                          disabled={loadingMold}
                        />
                      </td>
                      <td data-label="Acoes" className="mold-points-actions-cell">
                        <button
                          type="button"
                          className="mold-remove-point"
                          onClick={() => removePoint(point.id)}
                          disabled={points.length <= 1 || loadingMold}
                          aria-label="Remover ponto"
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <>
            <div className="mold-catalog-section">
              <div className="mold-catalog-filters">
                <select
                  aria-label="Filtrar por categoria"
                  value={catalogCategory}
                  onChange={(e) => {
                    setCatalogCategory(e.target.value);
                    setCatalogLimit(40);
                  }}
                  disabled={loadingMold}
                >
                  <option value="">Todas as categorias ({baseModelsList.length})</option>
                  {MODEL_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {getCategoryLabel(option)} ({categoryCounts[option] ?? 0})
                    </option>
                  ))}
                </select>

                <input
                  type="search"
                  aria-label="Buscar modelo"
                  placeholder="Buscar modelo..."
                  value={catalogSearch}
                  onChange={(e) => {
                    setCatalogSearch(e.target.value);
                    setCatalogLimit(40);
                  }}
                  disabled={loadingMold}
                />
              </div>

              <p className="mold-catalog-count">
                {loadingBaseModels
                  ? 'Carregando catálogo de moldes...'
                  : filteredCatalogModels.length === 1
                    ? '1 modelo disponível'
                    : `${filteredCatalogModels.length} modelos disponíveis`}
              </p>

              {!loadingBaseModels && filteredCatalogModels.length > 0 && (
                <>
                  <div className="mold-catalog-grid">
                    {filteredCatalogModels.slice(0, catalogLimit).map((item) => {
                      const isSelected = selectedBaseModelKey === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          className={`mold-catalog-card ${isSelected ? 'selected' : ''}`}
                          onClick={() => handleSelectCatalogModel(item)}
                          disabled={loadingMold}
                        >
                          {isSelected && <span className="mold-catalog-card-badge">Selecionado</span>}
                          <BalloonThumbSvg
                            id={item.key}
                            perimeter={item.data.perimeter}
                            heightAcum={item.data.heightAcum}
                          />
                          <span className="mold-catalog-card-name">{item.name}</span>
                        </button>
                      );
                    })}
                  </div>

                  {filteredCatalogModels.length > catalogLimit && (
                    <button
                      type="button"
                      className="mold-catalog-load-more"
                      onClick={() => setCatalogLimit((prev) => prev + 40)}
                    >
                      Carregar mais moldes ({filteredCatalogModels.length - catalogLimit} restantes)
                    </button>
                  )}
                </>
              )}

              {!loadingBaseModels && filteredCatalogModels.length === 0 && (
                <div style={{ padding: '24px', textAlign: 'center', color: '#8fa3bd', background: '#131924', borderRadius: '10px', border: '1px solid #263245' }}>
                  Nenhum modelo encontrado para esse filtro.
                </div>
              )}
            </div>

            <div ref={scaleConfigRef} style={{ marginTop: '20px' }}>
              {selectedBaseModel ? (
                <div
                  className="mold-selected-banner"
                  style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '14px' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
                    <BalloonThumbSvg
                      id={`selected-${selectedBaseModel.key}`}
                      perimeter={selectedBaseModel.data.perimeter}
                      heightAcum={selectedBaseModel.data.heightAcum}
                    />
                    <div className="mold-selected-banner-info">
                      <div className="mold-selected-banner-title">{selectedBaseModel.name}</div>
                      <div className="mold-selected-banner-sub">
                        Categoria: {getCategoryLabel(selectedBaseModel.category)} · {selectedBaseModel.data.perimeter.length} pontos base
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setFormError(null);
                      setLequeStyleStep(false);
                      setUseMoldModalOpen(true);
                    }}
                    style={{
                      height: '44px',
                      background: 'linear-gradient(135deg, #ff9924, #ea580c)',
                      color: '#111827',
                      border: 'none',
                      fontWeight: '700',
                      padding: '0 24px',
                      borderRadius: '9px',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '0.94rem',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    ⚡ Utilizar molde
                  </button>
                </div>
              ) : (
                <div
                  style={{
                    padding: '16px 20px',
                    borderRadius: '10px',
                    border: '1px dashed #2e3d57',
                    background: '#111722',
                    color: '#94a3b8',
                    fontSize: '0.9rem',
                  }}
                >
                  {lequeOnly
                    ? 'Selecione um modelo acima para gerar o leque (taqueado ou liso).'
                    : catalogOnly
                      ? 'Selecione um modelo acima para utilizar o molde (gerar gomo ou ver em 3D).'
                      : 'Selecione um modelo acima para utilizar o molde (gerar gomo, ver em 3D ou gerar leque).'}
                </div>
              )}
            </div>

            <div style={{ marginTop: '12px' }}>
              <div>

                {calculatedSpecs && (
                  <>
                    <button
                      type="button"
                      onClick={handleDownloadPDF}
                      style={{
                        height: '42px',
                        background: 'linear-gradient(135deg, #10b981, #059669)',
                        color: '#fff',
                        border: 'none',
                        fontWeight: '600',
                        padding: '0 20px',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        transition: 'opacity 0.2s'
                      }}
                      onMouseOver={(e) => e.currentTarget.style.opacity = '0.9'}
                      onMouseOut={(e) => e.currentTarget.style.opacity = '1'}
                    >
                      📄 Baixar PDF
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadCSV}
                      style={{
                        height: '42px',
                        background: 'linear-gradient(135deg, #3b82f6, #2563eb)',
                        color: '#fff',
                        border: 'none',
                        fontWeight: '600',
                        padding: '0 20px',
                        borderRadius: '8px',
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        transition: 'opacity 0.2s'
                      }}
                      onMouseOver={(e) => e.currentTarget.style.opacity = '0.9'}
                      onMouseOut={(e) => e.currentTarget.style.opacity = '1'}
                    >
                      📊 Baixar CSV
                    </button>
                  </>
                )}
              </div>

              {calculatedSpecs && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '24px', marginTop: '24px' }}>
                  {/* Ficha Técnica Card */}
                  <div style={{
                    padding: '20px',
                    borderRadius: '12px',
                    background: 'rgba(30, 41, 59, 0.4)',
                    border: '1px solid #263349',
                    height: 'fit-content'
                  }}>
                    <h3 style={{ fontSize: '15px', color: '#3b82f6', margin: '0 0 16px 0', borderBottom: '1px solid #263349', paddingBottom: '8px' }}>
                      📐 Ficha Técnica (Medidas Reais)
                    </h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '14px', color: '#c3d1e6' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#8fa3bd' }}>Diâmetro da Boca:</span>
                        <strong style={{ color: '#f2f6fb' }}>{calculatedSpecs.boca.toFixed(1)} cm</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#8fa3bd' }}>Largura Máx. Gomo:</span>
                        <strong style={{ color: '#f2f6fb' }}>{calculatedSpecs.gajomax.toFixed(1)} cm</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#8fa3bd' }}>Altura Cheio:</span>
                        <strong style={{ color: '#f2f6fb' }}>{calculatedSpecs.altoInflado.toFixed(1)} cm</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#8fa3bd' }}>Largura Cheio:</span>
                        <strong style={{ color: '#f2f6fb' }}>{calculatedSpecs.anchoInflado.toFixed(1)} cm</strong>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: '#8fa3bd' }}>Volume Estimado:</span>
                        <strong style={{ color: '#10b981' }}>{calculatedSpecs.volumen.toFixed(2)} m³</strong>
                      </div>
                    </div>
                  </div>

                  {/* Tabela de Pontos Gerada */}
                  <div style={{
                    padding: '20px',
                    borderRadius: '12px',
                    background: 'rgba(30, 41, 59, 0.4)',
                    border: '1px solid #263349',
                    height: 'fit-content'
                  }}>
                    <h3 style={{ fontSize: '15px', color: '#10b981', margin: '0 0 16px 0', borderBottom: '1px solid #263349', paddingBottom: '8px' }}>
                      📋 Tabela de Pontos Calculada
                    </h3>
                    <div style={{ maxHeight: '300px', overflowY: 'auto', borderRadius: '8px', border: '1px solid #263349' }}>
                      <table className="mold-points-table" style={{ margin: 0, width: '100%' }}>
                        <thead style={{ position: 'sticky', top: 0, background: '#131c2d', zIndex: 1 }}>
                          <tr>
                            <th>Ponto</th>
                            <th>Comprimento (cm)</th>
                            <th>Acumulado (cm)</th>
                            <th>Largura/2 (cm)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {calculatedSpecs.pontos.map((p, idx) => (
                            <tr key={p.ponto}>
                              <td data-label="Ponto">{p.ponto}</td>
                              <td data-label="Comprimento (cm)">{idx === 0 ? '-' : p.dL.toFixed(1)}</td>
                              <td data-label="Acumulado (cm)">{p.accumL.toFixed(1)}</td>
                              <td data-label="Largura/2 (cm)">{p.widthHalf.toFixed(1)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {activeFormTab === 'manual' && (
          <div className="mold-form-footer" style={{ marginTop: '32px' }}>
            <button type="submit" className="mold-save-button" disabled={saving || loadingMold}>
              {saving ? <Loader2 size={16} className="mold-import-spinner" /> : <Save size={16} />}
              {saving ? 'Salvando...' : isEditing ? 'Salvar alteracoes' : 'Salvar molde'}
            </button>
          </div>
        )}
      </div>

      {useMoldModalOpen && selectedBaseModel && (
        <div
          className="mold-use-modal-backdrop"
          onClick={() => {
            setUseMoldModalOpen(false);
            setLequeStyleStep(false);
          }}
        >
          <div className="mold-use-modal" onClick={(e) => e.stopPropagation()}>
            <h3>{lequeStyleStep ? 'Tipo de Leque' : 'Utilizar molde'}</h3>
            <p className="mold-use-modal-name">{nomeMolde.trim() || selectedBaseModel.name}</p>
            <p className="mold-use-modal-question">
              {lequeStyleStep
                ? 'Como deseja gerar este leque?'
                : 'O que deseja criar com este modelo?'}
            </p>

            {lequeStyleStep ? (
              <div className="mold-use-modal-actions">
                <button
                  type="button"
                  className="mold-use-btn primary"
                  style={{ background: 'linear-gradient(135deg, #ff9924, #ea580c)', color: '#111827' }}
                  onClick={() => {
                    setUseMoldModalOpen(false);
                    setLequeStyleStep(false);
                    onOpenGomoWizard?.({
                      mold: {
                        key: selectedBaseModel.key,
                        name: selectedBaseModel.name,
                        category: selectedBaseModel.category,
                        perimeter: selectedBaseModel.data.perimeter,
                        heightAcum: selectedBaseModel.data.heightAcum,
                        dist: selectedBaseModel.data.dist,
                      },
                      projectName: selectedBaseModel.name,
                      comprimentoRealCm: 1000,
                      gomos: 40,
                      bainhaLateralCm: 1,
                      mode: 'leque',
                      initialSmooth: false,
                    });
                  }}
                >
                  Leque Taqueado
                </button>
                <button
                  type="button"
                  className="mold-use-btn primary"
                  style={{ background: 'linear-gradient(135deg, #f59e0b, #d97706)', color: '#111827' }}
                  onClick={() => {
                    setUseMoldModalOpen(false);
                    setLequeStyleStep(false);
                    onOpenGomoWizard?.({
                      mold: {
                        key: selectedBaseModel.key,
                        name: selectedBaseModel.name,
                        category: selectedBaseModel.category,
                        perimeter: selectedBaseModel.data.perimeter,
                        heightAcum: selectedBaseModel.data.heightAcum,
                        dist: selectedBaseModel.data.dist,
                      },
                      projectName: selectedBaseModel.name,
                      comprimentoRealCm: 1000,
                      gomos: 40,
                      bainhaLateralCm: 1,
                      mode: 'leque',
                      initialSmooth: true,
                    });
                  }}
                >
                  Leque Riscado
                </button>
                <button
                  type="button"
                  className="mold-use-btn"
                  onClick={() => setLequeStyleStep(false)}
                >
                  ← Voltar
                </button>
                <button
                  type="button"
                  className="mold-use-btn"
                  onClick={() => {
                    setUseMoldModalOpen(false);
                    setLequeStyleStep(false);
                  }}
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <div className="mold-use-modal-actions">
                {!catalogOnly && (
                  <button
                    type="button"
                    className="mold-use-btn primary"
                    style={
                      lequeOnly
                        ? { background: 'linear-gradient(135deg, #ff9924, #ea580c)', color: '#111827' }
                        : undefined
                    }
                    onClick={() => {
                      if (onOpenGomoWizard) {
                        setLequeStyleStep(true);
                      } else {
                        setUseMoldModalOpen(false);
                        onOpenInLeque?.();
                      }
                    }}
                  >
                    Gerar leque
                  </button>
                )}
                {!lequeOnly && (
                  <button
                    type="button"
                    className="mold-use-btn primary"
                    onClick={() => {
                      setUseMoldModalOpen(false);
                      onOpenGomoWizard?.({
                        mold: {
                          key: selectedBaseModel.key,
                          name: selectedBaseModel.name,
                          category: selectedBaseModel.category,
                          perimeter: selectedBaseModel.data.perimeter,
                          heightAcum: selectedBaseModel.data.heightAcum,
                          dist: selectedBaseModel.data.dist,
                        },
                        projectName: selectedBaseModel.name,
                        comprimentoRealCm: 1000,
                        gomos: 40,
                        bainhaLateralCm: 1,
                        mode: 'gomo',
                      });
                    }}
                  >
                    Gerar gomo
                  </button>
                )}
                <button
                  type="button"
                  className="mold-use-btn"
                  onClick={() => {
                    setUseMoldModalOpen(false);
                    onOpenIn3D?.(selectedBaseModel.key);
                  }}
                >
                  Ver molde 3D
                </button>
                <button
                  type="button"
                  className="mold-use-btn"
                  onClick={() => setUseMoldModalOpen(false)}
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {!isCatalogDirect && (
        <div className="mold-preview-panel">
          <h3>Previa da silhueta</h3>
          <MoldSilhouettePreview
            points={computedPoints.map((point) => ({
              alturaAcumuladaCm: point.alturaAcumuladaCm,
              larguraMeiaCm: point.larguraMeiaValue,
            }))}
          />
        </div>
      )}
    </form>
  );
}
