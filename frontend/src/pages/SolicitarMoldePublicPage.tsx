import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  CreditCard,
  KeyRound,
  Layers,
  Loader2,
  MessageCircle,
  PlayCircle,
  QrCode,
  RefreshCw,
  RotateCcw,
  Ruler,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { BalloonThumbSvg } from '../components/BalloonThumbSvg';
import { TacoChatWizard, type LiveTacoPreviewState } from '../components/TacoChatWizard';
import { SolicitacaoPrintConfigPanel } from '../components/SolicitacaoPrintConfigPanel';
import { ServiceProvidersList } from '../components/ServiceProvidersList';
import {
  deliverSolicitacaoToEmail,
  downloadSolicitacaoFormat,
  type BaseModel,
  type SolicitacaoPrintFormat,
  type SolicitacaoPrintOptions,
} from '../lib/solicitacaoTaqueado';
import { TacoCanvasViewport, type TacoCanvasViewportHandle } from '../components/TacoCanvasViewport';
import { MercadoPagoCardForm } from '../components/MercadoPagoCardForm';
import {
  buildGomoGeometry,
  createDefaultTaqueamentoSettings,
  generateTaqueamento,
  type BaseCatalogMold,
  type FreeModuleDef,
} from '../lib/gomoWizardEngine';
import type { ServiceProviderProfile, SolicitacaoConfigPublic, SolicitacaoPedido } from '../types';
import './MoldCatalogGrid.css';
import './SolicitarMoldePublicPage.css';

const POLL_MS = 4000;
const PEDIDO_STORAGE_KEY = 'solicitacao_molde_pedido_v1';
const TACOS_STORAGE_PREFIX = 'solicitacao_molde_tacos_';

// Catálogo de modelos (mesmo /data.json e categorias da aba "Escala do Molde").
const MODEL_OPTIONS = [
  'Modelado', 'Truff', 'Piao', 'Bagda', 'Lapidado', 'Careca', 'Hally',
  'Pingolbag', 'Golfier', 'Barrica', 'Tangerina', 'Magico', 'Outros',
];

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
      if (name === 'Corte Recto') return 'Outros';
      return name;
    }
  }
  return 'Outros';
}

interface RawCatalogEntry {
  name?: string;
  perimeter: number[];
  heightAcum: number[];
  dist?: number[];
}

interface CatalogModelo {
  key: string;
  name: string;
  categoria: string;
  perimeter: number[];
  heightAcum: number[];
  dist?: number[];
}

function formatMoeda(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function fmtNum(v: number, digits = 1): string {
  return Number.isFinite(v)
    ? v.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })
    : '0';
}

/** Converte um link do YouTube em URL de embed. */
function youtubeEmbed(url: string): string | null {
  const patterns = [
    /(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/embed\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{6,})/,
  ];
  for (const p of patterns) {
    const m = url.match(p);
    if (m) return `https://www.youtube.com/embed/${m[1]}`;
  }
  return null;
}

interface CatalogModelPickerProps {
  catalogo: CatalogModelo[];
  categoria: string;
  onCategoriaChange: (cat: string) => void;
  selectedKey: string;
  onSelect: (modelo: CatalogModelo) => void;
  error?: string;
  modal?: boolean;
  idPrefix: string;
}

/** Seletor visual de modelos igual à galeria principal, com busca, filtro por categoria e miniaturas 3D. */
function CatalogModelPicker({
  catalogo,
  categoria,
  onCategoriaChange,
  selectedKey,
  onSelect,
  error,
  modal = false,
  idPrefix,
}: CatalogModelPickerProps) {
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(24);

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of MODEL_OPTIONS) map[c] = 0;
    for (const item of catalogo) {
      map[item.categoria] = (map[item.categoria] ?? 0) + 1;
    }
    return map;
  }, [catalogo]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalogo.filter((item) => {
      if (categoria !== 'ALL' && item.categoria !== categoria) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.key.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [catalogo, categoria, search]);

  const visible = useMemo(() => filtered.slice(0, limit), [filtered, limit]);
  const selectedModel = useMemo(
    () => catalogo.find((item) => item.key === selectedKey) ?? null,
    [catalogo, selectedKey],
  );

  return (
    <div className={`sm-catalog-wrap ${modal ? 'sm-modal-catalog' : ''}`}>
      <div className="mold-catalog-filters">
        <select
          aria-label="Categoria do modelo"
          value={categoria}
          onChange={(e) => {
            onCategoriaChange(e.target.value);
            setLimit(24);
          }}
        >
          <option value="ALL">Todas as categorias ({catalogo.length})</option>
          {MODEL_OPTIONS.map((c) => (
            <option key={c} value={c}>
              {c} ({counts[c] ?? 0})
            </option>
          ))}
        </select>

        <input
          type="search"
          aria-label="Buscar modelo pelo nome"
          placeholder="Buscar modelo..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLimit(24);
          }}
        />
      </div>

      {selectedModel && (
        <div className="sm-selected-model-bar">
          <div className="sm-selected-model-info">
            <div className="sm-selected-model-thumb">
              <BalloonThumbSvg
                id={`${idPrefix}-sel-${selectedModel.key}`}
                perimeter={selectedModel.perimeter}
                heightAcum={selectedModel.heightAcum}
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '11px', color: '#7dd3fc', fontWeight: 700, textTransform: 'uppercase' }}>
                Modelo selecionado · {selectedModel.categoria}
              </div>
              <div style={{ fontSize: '14px', color: '#f8fafc', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {selectedModel.name}
              </div>
            </div>
          </div>
          <span className="mold-catalog-card-badge" style={{ position: 'static' }}>
            ✓ Escolhido
          </span>
        </div>
      )}

      <div className="mold-catalog-count">
        <span>
          {filtered.length} {filtered.length === 1 ? 'modelo disponível' : 'modelos disponíveis'}
        </span>
        {!selectedModel && <span style={{ color: '#7dd3fc' }}>Clique em um molde abaixo</span>}
      </div>

      {filtered.length === 0 ? (
        <div className="mold-catalog-empty">
          Nenhum modelo encontrado com esse filtro.
        </div>
      ) : (
        <div className="mold-catalog-grid">
          {visible.map((item) => {
            const isSel = item.key === selectedKey;
            return (
              <button
                key={item.key}
                type="button"
                className={`mold-catalog-card ${isSel ? 'selected' : ''}`}
                onClick={() => onSelect(item)}
              >
                <BalloonThumbSvg
                  id={`${idPrefix}-${item.key}`}
                  perimeter={item.perimeter}
                  heightAcum={item.heightAcum}
                />
                <span className="mold-catalog-card-name">{item.name}</span>
                {categoria === 'ALL' && (
                  <span className="mold-catalog-card-cat">{item.categoria}</span>
                )}
                {isSel && <span className="mold-catalog-card-badge">Selecionado</span>}
              </button>
            );
          })}
        </div>
      )}

      {visible.length < filtered.length && (
        <button
          type="button"
          className="mold-catalog-load-more"
          onClick={() => setLimit((prev) => prev + 24)}
        >
          Carregar mais moldes ({filtered.length - visible.length} restantes)
        </button>
      )}

      {error && <small style={{ color: '#fc8181' }}>{error}</small>}
    </div>
  );
}

type Step = 'dados' | 'pagamento' | 'pago';

export function SolicitarMoldePublicPage() {
  const [config, setConfig] = useState<SolicitacaoConfigPublic | null>(null);
  const [loadingCfg, setLoadingCfg] = useState(true);
  const [cfgError, setCfgError] = useState<string | null>(null);

  const [step, setStep] = useState<Step>('dados');
  const [showVideo, setShowVideo] = useState(false);
  const [videoPos, setVideoPos] = useState({ x: 40, y: 90 });
  const dragRef = useRef<{ ox: number; oy: number } | null>(null);
  const tacoCanvasRef = useRef<TacoCanvasViewportHandle | null>(null);

  const openVideo = () => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 1000;
    setVideoPos({ x: Math.max(12, w - 420), y: 80 });
    setShowVideo(true);
  };

  const startVideoDrag = (e: React.MouseEvent) => {
    dragRef.current = { ox: e.clientX - videoPos.x, oy: e.clientY - videoPos.y };
    const move = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      setVideoPos({ x: ev.clientX - dragRef.current.ox, y: ev.clientY - dragRef.current.oy });
    };
    const up = () => {
      dragRef.current = null;
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  const [showRecuperar, setShowRecuperar] = useState(false);

  // Catálogo completo (/data.json)
  const [catalogo, setCatalogo] = useState<CatalogModelo[]>([]);
  const [catLoading, setCatLoading] = useState(true);

  // Formulário
  const [categoria, setCategoria] = useState('ALL');
  const [modeloKey, setModeloKey] = useState('');
  const [tamanho, setTamanho] = useState('300');
  const [gomos, setGomos] = useState('');
  const [bainha, setBainha] = useState('');
  const [email, setEmail] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [criando, setCriando] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Pedido / pagamento
  const [pedido, setPedido] = useState<SolicitacaoPedido | null>(null);
  const [pixCopiado, setPixCopiado] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [verificandoPagamento, setVerificandoPagamento] = useState(false);
  const [verificacaoMsg, setVerificacaoMsg] = useState<string | null>(null);

  // Recuperação por chave
  const [chaveInput, setChaveInput] = useState('');
  const [recuperando, setRecuperando] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);

  // Prévia ao vivo vinda do TacoChatWizard (enquanto o cliente monta as partes)
  const [liveChatPreview, setLiveChatPreview] = useState<LiveTacoPreviewState | null>(null);
  const [deliveredBusy, setDeliveredBusy] = useState(false);
  const [deliveredDownloadingFmt, setDeliveredDownloadingFmt] = useState<SolicitacaoPrintFormat | null>(null);
  const [deliveredError, setDeliveredError] = useState<string | null>(null);
  const [deliveredResendMsg, setDeliveredResendMsg] = useState<string | null>(null);
  const [publicProviders, setPublicProviders] = useState<ServiceProviderProfile[]>([]);

  const resolveDeliveredBase = async (): Promise<BaseModel> => {
    let base: BaseModel | null = activePreviewModel
      ? {
          name: activePreviewModel.name,
          perimeter: activePreviewModel.perimeter,
          heightAcum: activePreviewModel.heightAcum,
          dist: activePreviewModel.dist,
        }
      : null;
    if (!base && pedido?.modelo_key) {
      const res = await fetch('/data.json');
      const data = (await res.json()) as Record<string, RawCatalogEntry>;
      const raw = data[pedido.modelo_key];
      if (raw) {
        base = {
          name: raw.name || pedido.modelo_nome,
          perimeter: raw.perimeter,
          heightAcum: raw.heightAcum,
          dist: raw.dist,
        };
      }
    }
    if (!base) throw new Error('Curva do modelo não encontrada no catálogo.');
    return base;
  };

  const handleDeliveredDownload = async (format: SolicitacaoPrintFormat, opts: Required<SolicitacaoPrintOptions>) => {
    if (!pedido?.taco_config_json?.partes?.length) return;
    setDeliveredDownloadingFmt(format);
    setDeliveredError(null);
    try {
      const base = await resolveDeliveredBase();
      const cfg = pedido.taco_config_json;
      await downloadSolicitacaoFormat(
        {
          base,
          modeloKey: pedido.modelo_key ?? undefined,
          alturaCm: pedido.tamanho_cm,
          gomos: pedido.gomos,
          bainhaCm: pedido.bainha_cm,
          nome: pedido.modelo_nome,
          modelo: pedido.categoria ?? '',
          partes: cfg.partes,
          tipo: cfg.tipo ?? 'unico',
          tamanhoUnico: cfg.tamanho_unico ?? 5,
        },
        format,
        opts
      );
    } catch (err) {
      setDeliveredError(err instanceof Error ? err.message : 'Não foi possível gerar o PDF.');
    } finally {
      setDeliveredDownloadingFmt(null);
    }
  };

  const handleDeliveredResend = async (opts: Required<SolicitacaoPrintOptions>) => {
    if (!pedido?.taco_config_json?.partes?.length) return;
    setDeliveredBusy(true);
    setDeliveredError(null);
    setDeliveredResendMsg(null);
    try {
      const base = await resolveDeliveredBase();
      const cfg = pedido.taco_config_json;
      const updated = await deliverSolicitacaoToEmail(
        pedido,
        {
          base,
          modeloKey: pedido.modelo_key ?? undefined,
          alturaCm: pedido.tamanho_cm,
          gomos: pedido.gomos,
          bainhaCm: pedido.bainha_cm,
          nome: pedido.modelo_nome,
          modelo: pedido.categoria ?? '',
          partes: cfg.partes,
          tipo: cfg.tipo ?? 'unico',
          tamanhoUnico: cfg.tamanho_unico ?? 5,
        },
        opts
      );
      setPedido(updated);
      setDeliveredResendMsg(`Reenviado para ${pedido.email} com bobina ${Math.round(opts.rollWidthCm)} cm!`);
    } catch (err) {
      setDeliveredError(err instanceof ApiError ? err.message : (err instanceof Error ? err.message : 'Não foi possível reenviar.'));
    } finally {
      setDeliveredBusy(false);
    }
  };

  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    api
      .solicitacaoConfig()
      .then((r) => setConfig(r.data))
      .catch((e) => setCfgError(e instanceof ApiError ? e.message : 'Não foi possível carregar.'))
      .finally(() => setLoadingCfg(false));
    api.publicProviders()
      .then((r) => setPublicProviders(r.data))
      .catch(() => setPublicProviders([]));
  }, []);

  // Restaura pedido salvo (URL ?pedido=&token= -> localStorage -> sessionStorage)
  // e reconcilia automaticamente no Mercado Pago caso o cliente atualize a página.
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const urlId = Number(params.get('pedido') || 0);
    const urlToken = (params.get('token') || '').trim();

    let savedId = urlId > 0 && urlToken ? urlId : 0;
    let savedToken = urlId > 0 && urlToken ? urlToken : '';

    const rawSaved =
      localStorage.getItem(PEDIDO_STORAGE_KEY) ||
      sessionStorage.getItem(PEDIDO_STORAGE_KEY);
    if (rawSaved) {
      try {
        const parsed: SolicitacaoPedido = JSON.parse(rawSaved);
        if (!savedId || parsed.id === savedId) {
          setPedido(parsed);
          setStep(parsed.status === 'aguardando_pagamento' ? 'pagamento' : 'pago');
        }
        if (!savedId && parsed.id && parsed.public_token) {
          savedId = parsed.id;
          savedToken = parsed.public_token;
        }
      } catch {
        localStorage.removeItem(PEDIDO_STORAGE_KEY);
        sessionStorage.removeItem(PEDIDO_STORAGE_KEY);
      }
    }

    if (savedId > 0 && savedToken) {
      api
        .solicitacaoStatus(savedId, savedToken)
        .then((r) => {
          if (cancelled) return;
          setPedido(r.data);
          setStep(r.data.status === 'aguardando_pagamento' ? 'pagamento' : 'pago');
        })
        .catch(() => {
          if (cancelled) return;
          localStorage.removeItem(PEDIDO_STORAGE_KEY);
          sessionStorage.removeItem(PEDIDO_STORAGE_KEY);
          const cleanUrl = new URL(window.location.href);
          cleanUrl.searchParams.delete('pedido');
          cleanUrl.searchParams.delete('token');
          window.history.replaceState(null, '', cleanUrl.toString());
        });
    }

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!pedido) return;
    const payload = JSON.stringify(pedido);
    try {
      localStorage.setItem(PEDIDO_STORAGE_KEY, payload);
      sessionStorage.setItem(PEDIDO_STORAGE_KEY, payload);
      const url = new URL(window.location.href);
      url.searchParams.set('pedido', String(pedido.id));
      url.searchParams.set('token', pedido.public_token);
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignora restrição de storage
    }
  }, [pedido]);

  const novoPedido = () => {
    if (pedido) localStorage.removeItem(`${TACOS_STORAGE_PREFIX}${pedido.id}`);
    localStorage.removeItem(PEDIDO_STORAGE_KEY);
    sessionStorage.removeItem(PEDIDO_STORAGE_KEY);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('pedido');
      url.searchParams.delete('token');
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignora
    }
    setPedido(null);
    setLiveChatPreview(null);
    setDeliveredError(null);
    setDeliveredResendMsg(null);
    setVerificacaoMsg(null);
    setStep('dados');
  };

  // Trocar modelo/gomos/bainha depois de pago
  const [showTrocar, setShowTrocar] = useState(false);
  const [trocarCat, setTrocarCat] = useState('ALL');
  const [trocarKey, setTrocarKey] = useState('');
  const [trocarGomos, setTrocarGomos] = useState('');
  const [trocarBainha, setTrocarBainha] = useState('');
  const [trocarBusy, setTrocarBusy] = useState(false);
  const [trocarErr, setTrocarErr] = useState<string | null>(null);

  const abrirTrocar = () => {
    if (!pedido) return;
    setTrocarCat(pedido.categoria ?? 'ALL');
    setTrocarKey(pedido.modelo_key ?? '');
    setTrocarGomos(String(pedido.gomos));
    setTrocarBainha(String(pedido.bainha_cm));
    setTrocarErr(null);
    setShowTrocar(true);
  };

  const salvarTrocar = async () => {
    if (!pedido) return;
    const modelo = catalogo.find((m) => m.key === trocarKey);
    if (!modelo) { setTrocarErr('Escolha um modelo.'); return; }
    if ((Number(trocarGomos) || 0) < 1) { setTrocarErr('Informe os gomos.'); return; }
    if (trocarBainha.trim() === '' || isNaN(Number(trocarBainha)) || Number(trocarBainha) < 0) { setTrocarErr('Informe a bainha.'); return; }
    setTrocarBusy(true);
    setTrocarErr(null);
    try {
      const r = await api.solicitacaoAtualizarDados(pedido.id, pedido.public_token, {
        modelo_key: modelo.key,
        categoria: modelo.categoria,
        modelo_nome: modelo.name,
        gomos: Number(trocarGomos),
        bainha_cm: Number(trocarBainha),
      });
      setPedido(r.data);
      setShowTrocar(false);
    } catch (err) {
      setTrocarErr(err instanceof ApiError ? err.message : 'Não foi possível salvar.');
    } finally {
      setTrocarBusy(false);
    }
  };

  // Chave-cortesia
  const isCortesia = !!pedido && pedido.status !== 'entregue' && Number(pedido.tamanho_cm) <= 0;
  const [cortCat, setCortCat] = useState('ALL');
  const [cortKey, setCortKey] = useState('');
  const [cortTamanho, setCortTamanho] = useState('300');
  const [cortGomos, setCortGomos] = useState('');
  const [cortBainha, setCortBainha] = useState('');
  const [cortBusy, setCortBusy] = useState(false);
  const [cortErr, setCortErr] = useState<string | null>(null);

  const definirDadosCortesia = async () => {
    if (!pedido) return;
    const modelo = catalogo.find((m) => m.key === cortKey);
    if (!modelo) { setCortErr('Escolha um modelo.'); return; }
    if ((Number(cortTamanho) || 0) < 1) { setCortErr('Informe o tamanho (cm).'); return; }
    if ((Number(cortGomos) || 0) < 1) { setCortErr('Informe os gomos.'); return; }
    if (cortBainha.trim() === '' || isNaN(Number(cortBainha)) || Number(cortBainha) < 0) { setCortErr('Informe a bainha.'); return; }
    setCortBusy(true);
    setCortErr(null);
    try {
      const r = await api.solicitacaoDefinirDados(pedido.id, pedido.public_token, {
        modelo_key: modelo.key,
        categoria: modelo.categoria,
        modelo_nome: modelo.name,
        tamanho_cm: Number(cortTamanho),
        gomos: Number(cortGomos),
        bainha_cm: Number(cortBainha),
      });
      setPedido(r.data);
    } catch (err) {
      setCortErr(err instanceof ApiError ? err.message : 'Não foi possível salvar.');
    } finally {
      setCortBusy(false);
    }
  };

  // Carrega o catálogo completo (/data.json)
  useEffect(() => {
    fetch('/data.json')
      .then((r) => r.json())
      .then((data: Record<string, RawCatalogEntry>) => {
        const list: CatalogModelo[] = Object.keys(data)
          .filter((key) => Array.isArray(data[key]?.perimeter) && data[key].perimeter.length >= 2)
          .map((key) => ({
            key,
            name: data[key]?.name || key,
            categoria: categorize(key),
            perimeter: data[key].perimeter,
            heightAcum: data[key].heightAcum,
            dist: data[key].dist,
          }))
          .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
        setCatalogo(list);
      })
      .catch(() => setCatalogo([]))
      .finally(() => setCatLoading(false));
  }, []);

  const valorMetro = config?.valor_metro ?? 0;
  const tamanhoNum = Number(tamanho) || 0;
  const valorEstimado = tamanhoNum > 0 && valorMetro > 0
    ? Math.max(0.5, Math.round((tamanhoNum / 100) * valorMetro * 100) / 100)
    : 0;

  const validarDados = (): { key: string; name: string; categoria: string } | null => {
    const errs: Record<string, string> = {};
    const modelo = catalogo.find((m) => m.key === modeloKey) ?? null;
    if (!modelo) errs.modelo_key = 'Escolha um modelo.';
    if (tamanhoNum < 1) errs.tamanho_cm = 'Informe o tamanho (cm).';
    if ((Number(gomos) || 0) < 1) errs.gomos = 'Informe os gomos.';
    if (bainha.trim() === '' || isNaN(Number(bainha)) || Number(bainha) < 0) errs.bainha_cm = 'Informe a bainha.';
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) errs.email = 'E-mail inválido.';
    setFieldErrors(errs);
    return Object.keys(errs).length ? null : modelo;
  };

  const abrirCartao = () => {
    setFormError(null);
    if (!validarDados()) return;
    if (!config?.mp_public_key) {
      setFormError(
        'Pagamento com cartão ainda não está ativo neste ambiente (configure a Public Key do Mercado Pago no painel Admin → Plano → Mercado Pago), ou conclua via Pix ao lado.'
      );
      return;
    }
    setCardOpen(true);
  };

  const cobrarCartao = async (card: {
    token: string; payment_method_id: string; installments: number; issuer_id: number | null; device_id: string | null; identification: { type: string; number: string };
  }) => {
    const modelo = validarDados();
    if (!modelo) throw new Error('Verifique os dados do pedido.');
    const r = await api.solicitacaoCriarCartao({
      modelo_key: modelo.key,
      categoria: modelo.categoria,
      modelo_nome: modelo.name,
      tamanho_cm: tamanhoNum,
      gomos: Number(gomos),
      bainha_cm: Number(bainha) || 0,
      email: email.trim().toLowerCase(),
      ...card,
    });
    setPedido(r.data);
    setCardOpen(false);
    setStep(r.data.status === 'aguardando_pagamento' ? 'pagamento' : 'pago');
  };

  const handleGerar = async () => {
    setFieldErrors({});
    setFormError(null);
    const modelo = validarDados();
    if (!modelo) return;

    setCriando(true);
    try {
      const r = await api.solicitacaoCriar({
        modelo_key: modelo.key,
        categoria: modelo.categoria,
        modelo_nome: modelo.name,
        tamanho_cm: tamanhoNum,
        gomos: Number(gomos),
        bainha_cm: Number(bainha) || 0,
        email: email.trim().toLowerCase(),
      });
      setPedido(r.data);
      setStep('pagamento');
    } catch (err) {
      if (err instanceof ApiError && err.errors) setFieldErrors(err.errors);
      setFormError(err instanceof ApiError ? err.message : 'Não foi possível gerar o pagamento.');
    } finally {
      setCriando(false);
    }
  };

  useEffect(() => {
    if (step !== 'pagamento' || !pedido || pedido.status !== 'aguardando_pagamento') return;
    const tick = async () => {
      try {
        const r = await api.solicitacaoStatus(pedido.id, pedido.public_token);
        setPedido(r.data);
        if (r.data.status !== 'aguardando_pagamento') {
          setStep('pago');
        }
      } catch {
        // tenta de novo no próximo tick
      }
    };
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void tick();
      }
    };
    pollRef.current = window.setInterval(() => void tick(), POLL_MS);
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [step, pedido]);

  const verificarAprovacaoAgora = useCallback(async () => {
    if (!pedido) return;
    setVerificandoPagamento(true);
    setVerificacaoMsg(null);
    try {
      const r = await api.solicitacaoStatus(pedido.id, pedido.public_token);
      setPedido(r.data);
      if (r.data.status !== 'aguardando_pagamento') {
        setStep('pago');
      } else {
        setVerificacaoMsg('Pagamento ainda pendente no Mercado Pago. Assim que compensar, a aba da IA abre automaticamente.');
      }
    } catch (err) {
      setVerificacaoMsg(err instanceof ApiError ? err.message : 'Não foi possível consultar agora. Tente novamente em instantes.');
    } finally {
      setVerificandoPagamento(false);
    }
  }, [pedido]);

  const handleSimular = useCallback(async () => {
    if (!pedido) return;
    try {
      const r = await api.solicitacaoSimularPago(pedido.id, pedido.public_token);
      setPedido(r.data);
      setStep('pago');
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Falha ao simular.');
    }
  }, [pedido]);

  const [cancelando, setCancelando] = useState(false);
  const handleCancelar = useCallback(async () => {
    if (!pedido) return;
    if (!window.confirm('Cancelar este pagamento? O pedido será descartado.')) return;
    setCancelando(true);
    try {
      await api.solicitacaoCancelar(pedido.id, pedido.public_token);
    } catch {
      // ignora
    } finally {
      setCancelando(false);
      novoPedido();
    }
  }, [pedido]);

  const handleRecuperar = useCallback(async () => {
    const chave = chaveInput.trim().toUpperCase();
    if (chave === '') {
      setRecError('Digite a chave.');
      return;
    }
    setRecuperando(true);
    setRecError(null);
    try {
      const r = await api.solicitacaoRecuperar(chave);
      setPedido(r.data);
      setStep('pago');
      setShowRecuperar(false);
    } catch (err) {
      setRecError(err instanceof ApiError ? err.message : 'Chave inválida.');
    } finally {
      setRecuperando(false);
    }
  }, [chaveInput]);

  // =========================================================================
  // PRÉVIA AO VIVO EM PROPORÇÃO REAL (igual ao Modelo Livre do Plotar Tacos)
  // =========================================================================
  const activePreviewModel = useMemo<CatalogModelo | null>(() => {
    if (step === 'dados') {
      return catalogo.find((m) => m.key === modeloKey) ?? null;
    }
    if (isCortesia) {
      return catalogo.find((m) => m.key === cortKey) ?? null;
    }
    if (pedido?.modelo_key) {
      return catalogo.find((m) => m.key === pedido.modelo_key) ?? null;
    }
    return null;
  }, [step, isCortesia, catalogo, modeloKey, cortKey, pedido?.modelo_key]);

  const previewLengthCm = useMemo(() => {
    if (step === 'dados') return Math.max(10, Number(tamanho) || 300);
    if (isCortesia) return Math.max(10, Number(cortTamanho) || 300);
    return Math.max(10, Number(pedido?.tamanho_cm) || 300);
  }, [step, isCortesia, tamanho, cortTamanho, pedido?.tamanho_cm]);

  const previewGomos = useMemo(() => {
    if (step === 'dados') return Math.max(4, Math.round(Number(gomos) || 24));
    if (isCortesia) return Math.max(4, Math.round(Number(cortGomos) || 24));
    return Math.max(4, Math.round(Number(pedido?.gomos) || 24));
  }, [step, isCortesia, gomos, cortGomos, pedido?.gomos]);

  const previewBainha = useMemo(() => {
    if (step === 'dados') return bainha.trim() === '' ? 1 : Math.max(0, Number(bainha) || 0);
    if (isCortesia) return cortBainha.trim() === '' ? 1 : Math.max(0, Number(cortBainha) || 0);
    return Math.max(0, Number(pedido?.bainha_cm) || 0);
  }, [step, isCortesia, bainha, cortBainha, pedido?.bainha_cm]);

  const liveFreeModules = useMemo<FreeModuleDef[]>(() => {
    if (step !== 'pago' || isCortesia) return [];
    const source = liveChatPreview ?? (pedido?.status === 'entregue' && pedido.taco_config_json
      ? {
          tipo: pedido.taco_config_json.tipo ?? 'unico',
          tamanhoUnico: pedido.taco_config_json.tamanho_unico ?? 5,
          partes: pedido.taco_config_json.partes ?? [],
          draft: null,
        }
      : null);
    if (!source) return [];
    const list: FreeModuleDef[] = [];
    const pushPart = (p: { tacosPorGomo: number; tacosSubindo: number; tamanhoTaco?: number }, idx: number, isDraft: boolean) => {
      const tacoH = Math.max(
        0.5,
        source.tipo === 'unico' ? (source.tamanhoUnico || 5) : (p.tamanhoTaco || 5)
      );
      const subindo = Math.max(1, Math.round(p.tacosSubindo));
      const cols = Math.max(1, Math.round(p.tacosPorGomo));
      list.push({
        id: isDraft ? 'draft' : `p_${idx}`,
        heightCm: subindo * tacoH,
        cols,
        tacoHeightCm: tacoH,
      });
    };
    source.partes.forEach((p, idx) => pushPart(p, idx, false));
    if (source.draft) {
      pushPart(source.draft, source.partes.length, true);
    }
    return list;
  }, [step, isCortesia, liveChatPreview, pedido?.status, pedido?.taco_config_json]);

  const liveGeom = useMemo(() => {
    if (!activePreviewModel) return null;
    const base: BaseCatalogMold = {
      key: activePreviewModel.key,
      name: activePreviewModel.name,
      category: activePreviewModel.categoria,
      perimeter: activePreviewModel.perimeter,
      heightAcum: activePreviewModel.heightAcum,
      dist: activePreviewModel.dist,
    };
    return buildGomoGeometry(base, previewLengthCm, previewGomos, previewBainha);
  }, [activePreviewModel, previewLengthCm, previewGomos, previewBainha]);

  const liveTaq = useMemo(() => {
    if (!liveGeom) return null;
    const settings = createDefaultTaqueamentoSettings();
    settings.method = 'free';
    settings.bainhaTacoCm = 0.5;
    settings.freeModules = liveFreeModules;
    return generateTaqueamento(liveGeom, settings);
  }, [liveGeom, liveFreeModules]);

  const embed = config?.video_url ? youtubeEmbed(config.video_url) : null;

  const inp: React.CSSProperties = {
    width: '100%',
    padding: '11px 12px',
    background: '#0b0f18',
    border: '1px solid #2d3748',
    borderRadius: '8px',
    color: '#fff',
    fontSize: '14px',
    outline: 'none',
    boxSizing: 'border-box',
  };

  const stepperIndex = step === 'dados' ? 0 : step === 'pagamento' ? 1 : pedido?.status === 'entregue' ? 3 : 2;

  return (
    <div className="sm-page">
      {/* Barra superior profissional */}
      <header className="sm-topbar">
        <div className="sm-topbar-inner">
          <a href="/" className="sm-brand">
            <img src="/logo-badge.png" alt="Alisson Projetos" />
            <div className="sm-brand-text">
              <strong>ALISSON PROJETOS</strong>
              <span>Molde taqueado e laudo com Inteligência Artificial</span>
            </div>
          </a>

          <div className="sm-top-actions">
            <a href="/" className="sm-top-btn">
              <ArrowLeft size={14} /> Voltar ao site
            </a>
            {step === 'dados' && config?.ativo !== false && (
              <button type="button" className="sm-top-btn" onClick={() => setShowRecuperar(true)}>
                <KeyRound size={14} /> Já paguei / tenho chave
              </button>
            )}
            {embed && (
              <button type="button" className="sm-top-btn video" onClick={openVideo}>
                <PlayCircle size={14} /> Tutorial em vídeo
              </button>
            )}
            {config?.whatsapp && (
              <a
                href={`https://wa.me/${(config.whatsapp || '').replace(/\D/g, '')}`}
                target="_blank"
                rel="noreferrer"
                className="sm-top-btn wa"
              >
                <MessageCircle size={14} /> Suporte WhatsApp
              </a>
            )}
          </div>
        </div>
      </header>

      <div className="sm-container">
        {/* Indicador de etapas */}
        <div className="sm-stepper">
          {[
            '1. Modelo e Medidas',
            '2. Pagamento Avulso',
            '3. Montar Tacos com IA',
            '4. Molde Entregue',
          ].map((label, idx) => (
            <div
              key={label}
              className={`sm-step-pill ${idx === stepperIndex ? 'active' : idx < stepperIndex ? 'done' : ''}`}
            >
              <span className="num">{idx < stepperIndex ? '✓' : idx + 1}</span>
              <span>{label}</span>
            </div>
          ))}
        </div>

        {loadingCfg ? (
          <div className="sm-card" style={{ textAlign: 'center', color: '#a0aec0' }}>
            <Loader2 size={20} className="mold-import-spinner" style={{ marginRight: '8px' }} /> Carregando...
          </div>
        ) : cfgError ? (
          <div className="sm-card">
            <p className="mold-import-error" style={{ textAlign: 'center', margin: 0 }}>{cfgError}</p>
          </div>
        ) : config ? (
          <div className="sm-studio">
            {/* COLUNA ESQUERDA: Formulário / Pagamento / Chat Carla */}
            <div className="sm-main-col">
              <div className="sm-ai-banner">
                <div className="sm-ai-avatar">
                  <Bot size={22} />
                </div>
                <div style={{ fontSize: '13.5px', lineHeight: 1.45, color: '#e2e8f0' }}>
                  Converse com a nossa <strong>Inteligência Artificial</strong> — ela calcula as medidas, gera o{' '}
                  <strong>laudo técnico</strong> e prepara seu arquivo taqueado <strong>1:1 sob medida</strong>, sem precisar assinar plano!
                </div>
              </div>

              {step === 'dados' && config.ativo === false && (
                <div className="sm-card" style={{ textAlign: 'center' }}>
                  <div style={{ fontSize: '34px', marginBottom: '6px' }}>🛠️</div>
                  <h3 style={{ color: '#f7fafc', margin: '0 0 6px' }}>Solicitação de molde indisponível no momento</h3>
                  <p style={{ color: '#a0aec0', fontSize: '14px', margin: 0 }}>
                    Estamos ajustando alguns detalhes. Volte em breve — ou fale com o suporte no WhatsApp.
                  </p>
                </div>
              )}

              {/* PASSO 1: dados */}
              {step === 'dados' && config.ativo !== false && (
                <div className="sm-card">
                  {catLoading ? (
                    <p style={{ color: '#a0aec0', fontSize: '14px', margin: 0 }}>
                      <Loader2 size={16} className="mold-import-spinner" style={{ marginRight: '8px' }} /> Carregando modelos...
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                      <div>
                        <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '8px', fontWeight: 700 }}>
                          Escolha o modelo na galeria
                        </label>
                        <CatalogModelPicker
                          idPrefix="sm-dados"
                          catalogo={catalogo}
                          categoria={categoria}
                          onCategoriaChange={(cat) => setCategoria(cat)}
                          selectedKey={modeloKey}
                          onSelect={(m) => {
                            setModeloKey(m.key);
                            setFieldErrors((prev) => {
                              if (!prev.modelo_key) return prev;
                              const next = { ...prev };
                              delete next.modelo_key;
                              return next;
                            });
                          }}
                          error={fieldErrors.modelo_key}
                        />
                      </div>

                      <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                        <div style={{ flex: '1 1 130px' }}>
                          <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>Tamanho do molde (cm)</label>
                          <input type="number" min={1} style={inp} value={tamanho} onChange={(e) => setTamanho(e.target.value)} placeholder="ex: 1000" />
                          {fieldErrors.tamanho_cm && <small style={{ color: '#fc8181' }}>{fieldErrors.tamanho_cm}</small>}
                        </div>
                        <div style={{ flex: '1 1 95px' }}>
                          <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>Gomos</label>
                          <input type="number" min={1} style={inp} value={gomos} onChange={(e) => setGomos(e.target.value)} placeholder="ex: 24" />
                          {fieldErrors.gomos && <small style={{ color: '#fc8181' }}>{fieldErrors.gomos}</small>}
                        </div>
                        <div style={{ flex: '1 1 95px' }}>
                          <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>Bainha (cm)</label>
                          <input type="number" min={0} step="0.1" style={inp} value={bainha} onChange={(e) => setBainha(e.target.value)} placeholder="ex: 1" />
                          {fieldErrors.bainha_cm && <small style={{ color: '#fc8181' }}>{fieldErrors.bainha_cm}</small>}
                        </div>
                      </div>

                      <div>
                        <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>Seu e-mail para receber o molde e a chave</label>
                        <input type="email" style={inp} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" />
                        {fieldErrors.email && <small style={{ color: '#fc8181' }}>{fieldErrors.email}</small>}
                      </div>

                      <div style={{ background: '#0b0f18', border: '1px solid #23304d', borderRadius: '10px', padding: '14px', textAlign: 'center' }}>
                        <span style={{ color: '#a0aec0', fontSize: '13px' }}>Valor do molde avulso</span>
                        <div style={{ color: '#48bb78', fontSize: '26px', fontWeight: 800 }}>
                          {valorEstimado > 0 ? formatMoeda(valorEstimado) : '—'}
                        </div>
                        {valorMetro > 0 && (
                          <span style={{ color: '#94a3b8', fontSize: '12px' }}>
                            {formatMoeda(valorMetro)}/metro · {tamanhoNum > 0 ? `${(tamanhoNum / 100).toLocaleString('pt-BR')} m` : 'informe o tamanho'}
                          </span>
                        )}
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: '10px',
                          background: 'rgba(56, 189, 248, 0.08)',
                          border: '1px solid rgba(56, 189, 248, 0.28)',
                          borderRadius: '10px',
                          padding: '11px 13px',
                          fontSize: '12.5px',
                          color: '#bae6fd',
                          lineHeight: 1.45,
                        }}
                      >
                        <Bot size={18} color="#38bdf8" style={{ flexShrink: 0, marginTop: '2px' }} />
                        <span>
                          <strong>Como funciona após o pagamento:</strong> assim que você pagar com{' '}
                          <strong>Pix</strong> ou <strong>Cartão de Crédito</strong>, será aberta aqui uma aba exclusiva para conversar com a nossa{' '}
                          <strong>Inteligência Artificial</strong> e criar todo o seu molde em segurança — com prévia em tempo real e envio 1:1 no seu e-mail.
                        </span>
                      </div>

                      {formError && <p className="mold-import-error" style={{ margin: 0 }}>{formError}</p>}

                      {cardOpen && config.mp_public_key ? (
                        <MercadoPagoCardForm
                          publicKey={config.mp_public_key}
                          planoId={0}
                          valor={valorEstimado}
                          authToken=""
                          onCharge={cobrarCartao}
                          onSuccess={() => {}}
                          onCancel={() => setCardOpen(false)}
                        />
                      ) : (
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button type="button" onClick={() => void handleGerar()} disabled={criando} style={{ flex: '1 1 170px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: '#3182ce', color: '#fff', border: 'none', borderRadius: '10px', padding: '13px', fontSize: '15px', fontWeight: 700, cursor: criando ? 'default' : 'pointer' }}>
                            {criando ? <Loader2 size={16} className="mold-import-spinner" /> : <QrCode size={18} />}
                            Pagar com Pix
                          </button>
                          <button type="button" onClick={abrirCartao} disabled={criando} style={{ flex: '1 1 170px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: 'linear-gradient(135deg, #1e293b, #0f172a)', color: '#f8fafc', border: '1px solid rgba(56, 189, 248, 0.45)', borderRadius: '10px', padding: '13px', fontSize: '15px', fontWeight: 700, cursor: criando ? 'default' : 'pointer' }}>
                            <CreditCard size={18} color="#38bdf8" /> Pagar com Cartão
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* PASSO 2: pagamento Pix */}
              {step === 'pagamento' && pedido && (
                <div className="sm-card" style={{ textAlign: 'center' }}>
                  <h3 style={{ color: '#f7fafc', margin: '0 0 6px' }}>Pague {formatMoeda(pedido.valor)} via Pix</h3>
                  <p style={{ color: '#a0aec0', fontSize: '13px', margin: '0 0 14px' }}>Modelo: {pedido.modelo_nome}</p>
                  {pedido.qr_code_base64 ? (
                    <img src={`data:image/png;base64,${pedido.qr_code_base64}`} alt="QR Code Pix" style={{ width: '220px', maxWidth: '100%', borderRadius: '8px', background: '#fff', padding: '8px' }} />
                  ) : (
                    <QrCode size={64} />
                  )}
                  {pedido.qr_code && (
                    <div style={{ marginTop: '14px' }}>
                      <button type="button" onClick={() => { void navigator.clipboard.writeText(pedido.qr_code ?? ''); setPixCopiado(true); setTimeout(() => setPixCopiado(false), 2000); }} style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', background: '#1a202c', color: '#cbd5e0', border: '1px solid #2d3748', borderRadius: '8px', padding: '10px 16px', fontSize: '14px', cursor: 'pointer' }}>
                        {pixCopiado ? <Check size={16} /> : <Copy size={16} />}
                        {pixCopiado ? 'Copiado!' : 'Copiar código Pix (copia e cola)'}
                      </button>
                    </div>
                  )}
                  <p style={{ color: '#a0aec0', fontSize: '13px', margin: '16px 0 0' }}>
                    <Loader2 size={14} className="mold-import-spinner" /> Aguardando confirmação do pagamento...
                  </p>

                  <div style={{ marginTop: '12px' }}>
                    <button
                      type="button"
                      onClick={() => void verificarAprovacaoAgora()}
                      disabled={verificandoPagamento}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '7px',
                        background: 'rgba(16, 185, 129, 0.14)',
                        color: '#6ee7b7',
                        border: '1px solid rgba(16, 185, 129, 0.4)',
                        borderRadius: '8px',
                        padding: '9px 15px',
                        fontSize: '13px',
                        fontWeight: 700,
                        cursor: verificandoPagamento ? 'default' : 'pointer',
                      }}
                    >
                      {verificandoPagamento ? <Loader2 size={14} className="mold-import-spinner" /> : <RefreshCw size={14} />}
                      Já paguei · Verificar aprovação agora
                    </button>
                    {verificacaoMsg && (
                      <p style={{ color: '#fbbf24', fontSize: '12px', margin: '8px 0 0' }}>{verificacaoMsg}</p>
                    )}
                  </div>

                  <div
                    style={{
                      marginTop: '14px',
                      background: 'rgba(16, 185, 129, 0.08)',
                      border: '1px solid rgba(16, 185, 129, 0.25)',
                      borderRadius: '10px',
                      padding: '10px 12px',
                      textAlign: 'left',
                      display: 'flex',
                      gap: '9px',
                      alignItems: 'flex-start',
                      fontSize: '12px',
                      color: '#cbd5e1',
                      lineHeight: 1.45,
                    }}
                  >
                    <ShieldCheck size={17} color="#34d399" style={{ flexShrink: 0, marginTop: '2px' }} />
                    <div>
                      <strong style={{ color: '#6ee7b7' }}>Pagamento protegido contra atualização:</strong> se você atualizar esta página ou sair para o app do banco, seu pedido fica salvo automaticamente. Assim que o pagamento aprovar, será aberta a <strong>aba da IA</strong> para você criar todo o seu molde em segurança — e você também recebe uma <strong>chave</strong> no seu e-mail.
                    </div>
                  </div>
                  {config.dev_mode && (
                    <button type="button" onClick={() => void handleSimular()} style={{ marginTop: '14px', background: '#805ad5', color: '#fff', border: 'none', borderRadius: '8px', padding: '8px 14px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                      🧪 Simular pagamento (teste local)
                    </button>
                  )}
                  <div style={{ marginTop: '16px', borderTop: '1px solid #1f293d', paddingTop: '14px' }}>
                    <button type="button" onClick={() => void handleCancelar()} disabled={cancelando} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'none', color: '#fc8181', border: '1px solid rgba(252,129,129,0.4)', borderRadius: '8px', padding: '9px 16px', fontSize: '13px', fontWeight: 600, cursor: cancelando ? 'default' : 'pointer' }}>
                      {cancelando ? <Loader2 size={14} className="mold-import-spinner" /> : <X size={15} />}
                      Cancelar pagamento
                    </button>
                  </div>
                </div>
              )}

              {/* PASSO 3: pago / Chat Carla / Entregue */}
              {step === 'pago' && pedido && (
                <div className="sm-card" style={{ textAlign: 'center' }}>
                  <Check size={36} color="#48bb78" style={{ marginBottom: '6px' }} />
                  <h3 style={{ color: '#f7fafc', margin: '0 0 6px' }}>Pagamento confirmado!</h3>
                  {pedido.chave_unica && (
                    <div style={{ background: '#0b0f18', border: '1px solid #23304d', borderRadius: '10px', padding: '12px', margin: '12px 0' }}>
                      <span style={{ color: '#a0aec0', fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px' }}>Sua chave</span>
                      <div style={{ color: '#f7fafc', fontSize: '22px', fontWeight: 700, letterSpacing: '4px' }}>{pedido.chave_unica}</div>
                      <span style={{ color: '#718096', fontSize: '12px' }}>Também enviamos por e-mail. Guarde para retomar.</span>
                    </div>
                  )}

                  {pedido.status === 'entregue' ? (
                    <div style={{ textAlign: 'left' }}>
                      <div style={{ background: 'rgba(72,187,120,0.1)', border: '1px solid rgba(72,187,120,0.3)', borderRadius: '10px', padding: '16px', color: '#68d391', fontSize: '14px', textAlign: 'center', marginBottom: '12px' }}>
                        <strong>Este molde já foi enviado!</strong><br />
                        Enviamos para <strong>{pedido.email}</strong>. Confira seu e-mail (e o spam).
                      </div>
                      {pedido.taco_config_json?.partes?.length ? (
                        <SolicitacaoPrintConfigPanel
                          baseModel={activePreviewModel ? {
                            name: activePreviewModel.name,
                            perimeter: activePreviewModel.perimeter,
                            heightAcum: activePreviewModel.heightAcum,
                            dist: activePreviewModel.dist,
                          } : null}
                          pedido={pedido}
                          partes={pedido.taco_config_json.partes}
                          tipo={pedido.taco_config_json.tipo ?? 'unico'}
                          tamanhoUnico={pedido.taco_config_json.tamanho_unico ?? 5}
                          mode="delivered"
                          providers={publicProviders}
                          sendingEmail={deliveredBusy}
                          downloadingFormat={deliveredDownloadingFmt}
                          error={deliveredError}
                          resendSuccess={deliveredResendMsg}
                          initialSettings={pedido.taco_config_json.print_settings ? {
                            formato: pedido.taco_config_json.print_settings.formato,
                            rollWidthCm: pedido.taco_config_json.print_settings.roll_width_cm,
                            printMode: pedido.taco_config_json.print_settings.print_mode,
                            joinAllowanceCm: pedido.taco_config_json.print_settings.join_allowance_cm,
                            incluirFatiados: pedido.taco_config_json.print_settings.incluir_fatiados,
                          } : undefined}
                          onSendEmail={handleDeliveredResend}
                          onDownloadFormat={handleDeliveredDownload}
                        />
                      ) : null}
                      <div style={{ background: '#0b0f18', border: '1px solid #23304d', borderRadius: '10px', padding: '14px', marginTop: '12px', fontSize: '13px', color: '#cbd5e0', lineHeight: 1.9 }}>
                        <div style={{ color: '#a0aec0', fontWeight: 600, marginBottom: '4px' }}>Informações do molde</div>
                        <div>Balão: <strong>{pedido.modelo_nome}</strong>{pedido.categoria ? ` (${pedido.categoria})` : ''}</div>
                        <div>Tamanho: <strong>{pedido.tamanho_cm} cm</strong> · Gomos: <strong>{pedido.gomos}</strong> · Bainha: <strong>{pedido.bainha_cm} cm</strong></div>
                        <div>Valor pago: <strong>{formatMoeda(pedido.valor)}</strong></div>
                      </div>
                      <button type="button" onClick={novoPedido} style={{ marginTop: '14px', background: '#3182ce', color: '#fff', border: 'none', borderRadius: '8px', padding: '11px 16px', fontSize: '14px', fontWeight: 600, cursor: 'pointer', width: '100%' }}>
                        Fazer novo pedido
                      </button>
                    </div>
                  ) : isCortesia ? (
                    <div style={{ marginTop: '10px', textAlign: 'left' }}>
                      <div style={{ background: 'rgba(128,90,213,0.12)', border: '1px solid rgba(128,90,213,0.35)', borderRadius: '10px', padding: '14px', color: '#d6bcfa', fontSize: '13.5px', marginBottom: '14px', textAlign: 'center' }}>
                        🎁 <strong>Chave liberada!</strong> Agora escolha o modelo e as medidas do seu molde.
                      </div>
                      {catLoading ? (
                        <p style={{ color: '#a0aec0', fontSize: '14px', margin: 0 }}>
                          <Loader2 size={16} className="mold-import-spinner" style={{ marginRight: '8px' }} /> Carregando modelos...
                        </p>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                          <div>
                            <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '8px', fontWeight: 700 }}>
                              Escolha o modelo na galeria
                            </label>
                            <CatalogModelPicker
                              idPrefix="sm-cort"
                              catalogo={catalogo}
                              categoria={cortCat}
                              onCategoriaChange={(cat) => setCortCat(cat)}
                              selectedKey={cortKey}
                              onSelect={(m) => setCortKey(m.key)}
                            />
                          </div>
                          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                            <div style={{ flex: '1 1 130px' }}>
                              <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>Tamanho (cm)</label>
                              <input type="number" min={1} style={inp} value={cortTamanho} onChange={(e) => setCortTamanho(e.target.value)} placeholder="ex: 1000" />
                            </div>
                            <div style={{ flex: '1 1 95px' }}>
                              <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>Gomos</label>
                              <input type="number" min={1} style={inp} value={cortGomos} onChange={(e) => setCortGomos(e.target.value)} />
                            </div>
                            <div style={{ flex: '1 1 95px' }}>
                              <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>Bainha (cm)</label>
                              <input type="number" min={0} step="0.1" style={inp} value={cortBainha} onChange={(e) => setCortBainha(e.target.value)} placeholder="ex: 1" />
                            </div>
                          </div>
                          {cortErr && <p className="mold-import-error" style={{ margin: 0 }}>{cortErr}</p>}
                          <button type="button" onClick={() => void definirDadosCortesia()} disabled={cortBusy} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: '#805ad5', color: '#fff', border: 'none', borderRadius: '10px', padding: '13px', fontSize: '15px', fontWeight: 700, cursor: cortBusy ? 'default' : 'pointer' }}>
                            {cortBusy ? <Loader2 size={16} className="mold-import-spinner" /> : null}
                            Continuar
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div style={{ marginTop: '10px', textAlign: 'left' }}>
                      <div style={{ background: '#0b0f18', border: '1px solid #23304d', borderRadius: '10px', padding: '12px 14px', marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
                        <div style={{ fontSize: '13px', color: '#cbd5e0' }}>
                          <strong>{pedido.modelo_nome}</strong>{pedido.categoria ? ` (${pedido.categoria})` : ''} · {pedido.gomos} gomos · bainha {pedido.bainha_cm} cm
                          <div style={{ color: '#718096', fontSize: '12px' }}>Tamanho {pedido.tamanho_cm} cm (fixo)</div>
                        </div>
                        <button type="button" onClick={abrirTrocar} style={{ background: '#1a202c', color: '#90cdf4', border: '1px solid #2d3748', borderRadius: '8px', padding: '8px 12px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                          Trocar modelo / gomos
                        </button>
                      </div>
                      <p style={{ color: '#90cdf4', fontSize: '14px', margin: '0 0 10px', fontWeight: 600 }}>
                        Agora monte os tacos passo a passo — a prévia ao lado atualiza na hora em proporção real:
                      </p>
                      <TacoChatWizard
                        pedido={pedido}
                        storageKey={`${TACOS_STORAGE_PREFIX}${pedido.id}`}
                        onEntregue={(p) => setPedido(p)}
                        onLivePreviewChange={setLiveChatPreview}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* COLUNA DIREITA: Prévia ao Vivo em Proporção Real (Modelo Livre + Laudo) */}
            <aside className="sm-preview-col">
              <div className="sm-preview-head">
                <h3>
                  <Layers size={16} color="#38bdf8" />
                  {liveFreeModules.length > 0
                    ? 'Prévia ao Vivo · Modelo Livre (Proporção Real)'
                    : 'Laudo e Silhueta em Proporção Real'}
                </h3>
                {liveGeom && (
                  <div className="sm-zoom-controls">
                    <button type="button" onClick={() => tacoCanvasRef.current?.zoomBy(0.8)} title="Diminuir zoom">
                      <ZoomOut size={13} />
                    </button>
                    <button type="button" onClick={() => tacoCanvasRef.current?.reset()} title="Ajustar gomo na tela">
                      <RotateCcw size={13} /> Ajustar
                    </button>
                    <button type="button" onClick={() => tacoCanvasRef.current?.zoomBy(1.25)} title="Aumentar zoom">
                      <ZoomIn size={13} />
                    </button>
                  </div>
                )}
              </div>

              {liveGeom ? (
                <>
                  {/* Laudo de medidas calculadas em tempo real */}
                  <div className="sm-laudo-grid">
                    <div className="sm-laudo-cell highlight">
                      <span>Larg. máx. gomo</span>
                      <strong>{fmtNum(liveGeom.dimensions.larguraMaxGomoCm, 1)} cm</strong>
                    </div>
                    <div className="sm-laudo-cell">
                      <span>Altura cheio</span>
                      <strong>{fmtNum(liveGeom.dimensions.alturaCheioCm / 100, 2)} m</strong>
                    </div>
                    <div className="sm-laudo-cell">
                      <span>Largura cheio</span>
                      <strong>{fmtNum(liveGeom.dimensions.larguraCheioCm / 100, 2)} m</strong>
                    </div>
                    <div className="sm-laudo-cell">
                      <span>Diâm. / Arame boca</span>
                      <strong>
                        {fmtNum(liveGeom.dimensions.diametroBocaCm, 1)} / {fmtNum(liveGeom.dimensions.arameBocaCm, 1)} cm
                      </strong>
                    </div>
                    <div className="sm-laudo-cell">
                      <span>Superfície</span>
                      <strong>{fmtNum(liveGeom.dimensions.superficieM2, 2)} m²</strong>
                    </div>
                    <div className="sm-laudo-cell">
                      <span>Volume</span>
                      <strong>{fmtNum(liveGeom.dimensions.volumeM3, 2)} m³</strong>
                    </div>
                  </div>

                  {/* Badges das partes já montadas no chat */}
                  {liveFreeModules.length > 0 && liveTaq && (
                    <div className="sm-part-badges">
                      <span className="sm-part-badge">
                        Total: {liveTaq.totalTacosPerGomo.toLocaleString('pt-BR')} tacos/gomo · {liveTaq.rows.length} fileiras
                      </span>
                      {liveFreeModules.map((m, idx) => (
                        <span
                          key={m.id}
                          className={`sm-part-badge ${m.id === 'draft' ? 'draft' : ''}`}
                        >
                          {m.id === 'draft' ? `Prévia M${idx + 1}` : `M${idx + 1}`}: {m.cols}×{Math.max(1, Math.round(m.heightCm / m.tacoHeightCm))} ({fmtNum(m.heightCm, 1)} cm)
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Viewport HTML5 Canvas idêntico ao Modelo Livre */}
                  <div className="sm-canvas-box">
                    <TacoCanvasViewport
                      ref={tacoCanvasRef}
                      geom={liveGeom}
                      taq={liveTaq!}
                      bainhaTacoCm={0.5}
                      tipBlankCm={0}
                      smooth={liveFreeModules.length === 0}
                      method="progressive"
                    />
                  </div>
                </>
              ) : (
                <div className="sm-canvas-box">
                  <div className="sm-canvas-empty">
                    <Ruler size={34} color="#38bdf8" />
                    <strong style={{ color: '#e2e8f0', fontSize: '15px' }}>
                      Selecione um modelo à esquerda
                    </strong>
                    <span>
                      Assim que você escolher o molde e digitar o tamanho, gomos e bainha, o desenho em escala
                      proporcional e o laudo completo aparecem aqui em tempo real.
                    </span>
                  </div>
                </div>
              )}
            </aside>
          </div>
        ) : null}

        {step === 'dados' && publicProviders.length > 0 && (
          <div style={{ marginTop: '20px' }}>
            <ServiceProvidersList
              providers={publicProviders}
              title="Prestadores de Serviço (Projetos e Impressão 1:1)"
              subtitle="Precisa contratar um projetista ou gráfica para imprimir seu molde? Escolha abaixo e fale direto no WhatsApp."
            />
          </div>
        )}
      </div>

      {/* Janela flutuante do vídeo tutorial */}
      {showVideo && embed && (
        <div
          style={{
            position: 'fixed',
            left: `${videoPos.x}px`,
            top: `${videoPos.y}px`,
            width: 'min(400px, calc(100vw - 24px))',
            zIndex: 9999,
            background: '#111622',
            border: '1px solid #2d3748',
            borderRadius: '12px',
            overflow: 'hidden',
            boxShadow: '0 16px 50px rgba(0,0,0,0.55)',
          }}
        >
          <div
            onMouseDown={startVideoDrag}
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', padding: '8px 12px', background: '#1a202c', cursor: 'move', userSelect: 'none' }}
          >
            <span style={{ color: '#e2e8f0', fontSize: '13px', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <PlayCircle size={15} color="#fc8181" /> Tutorial · arraste para mover
            </span>
            <button type="button" onClick={() => setShowVideo(false)} style={{ background: 'none', border: 'none', color: '#a0aec0', cursor: 'pointer', lineHeight: 0 }}><X size={18} /></button>
          </div>
          <div style={{ position: 'relative', paddingBottom: '56.25%', height: 0 }}>
            <iframe src={embed} title="Tutorial" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
          </div>
        </div>
      )}

      {/* Modal trocar modelo / gomos */}
      {showTrocar && (
        <div onClick={() => setShowTrocar(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px', backdropFilter: 'blur(4px)' }}>
          <div onClick={(e) => e.stopPropagation()} className="sm-card" style={{ width: '100%', maxWidth: '620px', maxHeight: '92vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <h3 style={{ color: '#f7fafc', margin: 0, fontSize: '17px' }}>Trocar modelo / gomos</h3>
              <button type="button" onClick={() => setShowTrocar(false)} style={{ background: 'none', border: 'none', color: '#718096', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <p style={{ color: '#718096', fontSize: '12px', margin: '0 0 14px' }}>O tamanho ({pedido?.tamanho_cm} cm) e o e-mail ficam travados.</p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <CatalogModelPicker
                idPrefix="sm-trocar"
                catalogo={catalogo}
                categoria={trocarCat}
                onCategoriaChange={(cat) => setTrocarCat(cat)}
                selectedKey={trocarKey}
                onSelect={(m) => setTrocarKey(m.key)}
                modal
              />
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <div style={{ flex: '1 1 120px' }}>
                  <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>Gomos</label>
                  <input type="number" min={1} style={inp} value={trocarGomos} onChange={(e) => setTrocarGomos(e.target.value)} />
                </div>
                <div style={{ flex: '1 1 120px' }}>
                  <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>Bainha (cm)</label>
                  <input type="number" min={0} step="0.1" style={inp} value={trocarBainha} onChange={(e) => setTrocarBainha(e.target.value)} />
                </div>
              </div>

              {trocarErr && <p className="mold-import-error" style={{ margin: 0 }}>{trocarErr}</p>}

              <button type="button" onClick={() => void salvarTrocar()} disabled={trocarBusy} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: '#3182ce', color: '#fff', border: 'none', borderRadius: '8px', padding: '12px', fontSize: '15px', fontWeight: 600, cursor: 'pointer' }}>
                {trocarBusy ? <Loader2 size={16} className="mold-import-spinner" /> : null}
                Salvar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal recuperar por chave */}
      {showRecuperar && (
        <div onClick={() => setShowRecuperar(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: '16px', backdropFilter: 'blur(4px)' }}>
          <div onClick={(e) => e.stopPropagation()} className="sm-card" style={{ width: '100%', maxWidth: '400px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ color: '#f7fafc', margin: 0, fontSize: '17px' }}>Já paguei</h3>
              <button type="button" onClick={() => setShowRecuperar(false)} style={{ background: 'none', border: 'none', color: '#718096', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <p style={{ color: '#a0aec0', fontSize: '13px', margin: '0 0 12px' }}>Cole a chave que enviamos no seu e-mail para continuar seu molde.</p>
            <input type="text" style={{ ...inp, textTransform: 'uppercase', letterSpacing: '3px', textAlign: 'center', fontSize: '18px', fontWeight: 700 }} value={chaveInput} onChange={(e) => { setChaveInput(e.target.value.toUpperCase()); setRecError(null); }} placeholder="SUA CHAVE" onKeyDown={(e) => { if (e.key === 'Enter') void handleRecuperar(); }} />
            {recError && <p className="mold-import-error" style={{ margin: '8px 0 0' }}>{recError}</p>}
            <button type="button" onClick={() => void handleRecuperar()} disabled={recuperando} style={{ width: '100%', marginTop: '14px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: '#3182ce', color: '#fff', border: 'none', borderRadius: '8px', padding: '12px', fontSize: '15px', fontWeight: 600, cursor: 'pointer' }}>
              {recuperando ? <Loader2 size={16} className="mold-import-spinner" /> : null}
              Continuar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
