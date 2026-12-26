import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, FileDown, Loader2, Mail, PenTool, Printer, Search, Shapes, Trash2, UserRound, Users, X, Zap } from 'lucide-react';
import type { GomoWizardInitialConfig } from './GomoWizardWorkspace';
import { BalloonThumbSvg } from '../components/BalloonThumbSvg';
import { PlotterSheetPreview } from '../components/PlotterSheetPreview';
import { SeparatedPiecesModal } from '../components/SeparatedPiecesModal';
import { useLogoWatermark } from '../hooks/useLogoWatermark';
import { api, ApiError, sendPlotterEmail, sendProjectEmail } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  buildGomoGeometry,
  buildPlotterPdfBlob,
  coneHeightsToCuts,
  createDefaultTaqueamentoSettings,
  createInitialConeHeights,
  exportPlotterPdf,
  generateTaqueamento,
  planPlotterLayout,
  type BaseCatalogMold,
} from '../lib/gomoWizardEngine';
import { buildMoldPdf } from '../lib/moldPdf';
import { downloadBlob, slugifyFilename } from '../lib/pdfExport';
import type { MoldPoint, MoldProjectSummary, MoldSummary } from '../types';
import './MoldCatalogGrid.css';

function formatCm(value: number): string {
  const n = Number(value);
  const text = Number.isFinite(n) ? n.toFixed(1).replace(/\.0$/, '').replace('.', ',') : '0';
  return `${text} cm`;
}

/** API envia data ja no horario de Brasilia (YYYY-MM-DD HH:mm:ss). */
function formatDateTime(value: string): string {
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) {
    return value;
  }

  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year}, ${hour}:${minute}`;
}

/**
 * Reconstructs true inflated 3D balloon (perimeter, vertical z height) from flat gomo table points
 * using dz = sqrt(max(0, dL^2 - dr^2)), so the balloon thumbnail matches the real inflated shape
 * (never stretched/skinny from using flat gomo arc length as vertical height!).
 */
function reconstructInflatedProfile(
  pontos: MoldPoint[] | undefined,
  quantidadeGomos: number,
  bainhaCm: number
): { perimeter: number[]; heightAcum: number[]; dist: number[] } {
  const pts = pontos ?? [];
  const gomos = Math.max(4, quantidadeGomos || 40);
  const halfSeam = Math.max(0, (bainhaCm || 0) / 2);

  const perimeter: number[] = [];
  const heightAcum: number[] = [];
  const dist: number[] = [];

  let zAccum = 0;
  let prevR = 0;

  for (let i = 0; i < pts.length; i++) {
    const dL = Math.max(0, Number(pts[i].altura_cm) || 0);
    const halfNet = Math.max(0, (Number(pts[i].largura_meia_cm) || 0) - halfSeam);
    const perim = halfNet * 2 * gomos;
    const r = perim / (2 * Math.PI);

    if (i === 0) {
      zAccum = 0;
      dist.push(0);
    } else {
      const dr = r - prevR;
      // Inflated vertical rise dz = sqrt(max(0, dL^2 - dr^2))
      const dz = dL > Math.abs(dr) ? Math.sqrt(dL * dL - dr * dr) : dL * 0.25;
      zAccum += dz;
      dist.push(dL);
    }

    perimeter.push(perim);
    heightAcum.push(zAccum);
    prevR = r;
  }

  return { perimeter, heightAcum, dist };
}

function moldToBaseCatalogMold(mold: MoldSummary): BaseCatalogMold {
  const thumb = mold.wizard_config?.thumb;
  if (thumb && thumb.perimeter?.length >= 2 && thumb.heightAcum?.length >= 2) {
    return {
      key: `saved-${mold.id}`,
      name: mold.nome,
      category: mold.modelo || 'Modelado',
      perimeter: thumb.perimeter,
      heightAcum: thumb.heightAcum,
    };
  }
  const profile = reconstructInflatedProfile(mold.pontos, mold.quantidade_gomos, mold.bainha_cm);
  return {
    key: `saved-${mold.id}`,
    name: mold.nome,
    category: mold.modelo || 'Modelado',
    perimeter: profile.perimeter,
    heightAcum: profile.heightAcum,
    dist: profile.dist,
  };
}

function buildWizardArtifactsFromMold(mold: MoldSummary) {
  const cfg = mold.wizard_config;
  const baseMold = moldToBaseCatalogMold(mold);
  const geom = buildGomoGeometry(
    baseMold,
    mold.altura_total_cm || 1000,
    mold.quantidade_gomos || 40,
    mold.bainha_cm ?? 1
  );
  const taqSettings = cfg?.taqSettings ?? createDefaultTaqueamentoSettings();
  const taq = generateTaqueamento(geom, taqSettings);

  const printByModules = Boolean(cfg?.printByModules);
  const coneHeights =
    cfg?.coneHeights && cfg.coneHeights.length > 0
      ? cfg.coneHeights
      : createInitialConeHeights(geom.lengthCm, 3);

  const activeCuts =
    printByModules && taq.modules.length > 0
      ? (() => {
          const cuts = [0, ...taq.modules.map((m) => m.b)];
          cuts[cuts.length - 1] = geom.lengthCm;
          return cuts;
        })()
      : coneHeightsToCuts(coneHeights, geom.lengthCm);

  const minRoll = Math.ceil((geom.dimensions.larguraMaxGomoCm + 3.2) * 10) / 10;
  const rollWidthCm = Math.max(cfg?.rollWidthCm ?? 90, minRoll);
  const joinAllowanceCm = cfg?.joinAllowanceCm ?? 1;
  const printMode = cfg?.printMode ?? (printByModules ? 'modules' : 'economy');
  const plotLayout = planPlotterLayout(geom, activeCuts, rollWidthCm, printMode, joinAllowanceCm);

  return { geom, taq, taqSettings, plotLayout };
}

function projectToBaseCatalogMold(project: MoldProjectSummary): BaseCatalogMold {
  const profile = reconstructInflatedProfile(
    project.pontos,
    project.quantidade_gomos,
    project.bainha_cm
  );
  return {
    key: `saved-proj-${project.id}`,
    name: project.display_nome || project.nome,
    category: project.modelo || 'Modelado',
    perimeter: profile.perimeter,
    heightAcum: profile.heightAcum,
    dist: profile.dist,
  };
}

type MailTarget =
  | { kind: 'mold'; mold: MoldSummary }
  | { kind: 'project'; project: MoldProjectSummary };

interface MoldGalleryProps {
  canUseTacos?: boolean;
  canUseRiscado?: boolean;
  onOpenInWizard?: (config: GomoWizardInitialConfig, targetTab: 'plotter-tacos' | 'plotter-riscado') => void;
}

export function MoldGallery({
  canUseTacos = true,
  canUseRiscado = true,
  onOpenInWizard,
}: MoldGalleryProps = {}) {
  const { token, user } = useAuth();
  const wm = useLogoWatermark('logo_molde_tacos');
  const [molds, setMolds] = useState<MoldSummary[]>([]);
  const [legacyProjects, setLegacyProjects] = useState<MoldProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [ownerFilter, setOwnerFilter] = useState<'all' | 'mine'>('all');
  const [creatorFilter, setCreatorFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Viewer modal state ("Ver molde")
  const [viewingMold, setViewingMold] = useState<MoldSummary | null>(null);
  const [viewingLegacyProject, setViewingLegacyProject] = useState<MoldProjectSummary | null>(null);
  const [useTarget, setUseTarget] = useState<MailTarget | null>(null);
  const canPrepareMold = Boolean(onOpenInWizard) && (canUseTacos || canUseRiscado);

  function launchMoldInWizard(target: MailTarget, choice: 'tacos' | 'leque-riscado' | 'leque-taqueado') {
    if (!onOpenInWizard) return;
    const isMold = target.kind === 'mold';
    const baseMold = isMold ? moldToBaseCatalogMold(target.mold) : projectToBaseCatalogMold(target.project);
    const projectName = isMold ? target.mold.nome : (target.project.display_nome || target.project.nome);
    const comprimentoRealCm = isMold
      ? Math.max(50, Number(target.mold.altura_total_cm) || 1000)
      : Math.max(50, Number(target.project.altura_total_cm) || 1000);
    const gomos = isMold
      ? Math.max(4, Number(target.mold.quantidade_gomos) || 40)
      : Math.max(4, Number(target.project.quantidade_gomos) || 40);
    const bainhaLateralCm = isMold
      ? Math.max(0, Number(target.mold.bainha_cm ?? 1))
      : Math.max(0, Number(target.project.bainha_cm ?? 1));
    const savedTaq = isMold ? target.mold.wizard_config?.taqSettings : undefined;

    setUseTarget(null);

    if (choice === 'tacos') {
      onOpenInWizard(
        {
          mold: baseMold,
          projectName,
          comprimentoRealCm,
          gomos,
          bainhaLateralCm,
          mode: 'gomo',
          initialSmooth: false,
          initialTaqSettings: savedTaq ? { ...savedTaq, smooth: false } : undefined,
        },
        'plotter-tacos'
      );
      return;
    }

    onOpenInWizard(
      {
        mold: baseMold,
        projectName,
        comprimentoRealCm,
        gomos,
        bainhaLateralCm,
        mode: 'leque',
        initialSmooth: choice === 'leque-riscado',
        initialTaqSettings: choice === 'leque-taqueado' && savedTaq ? { ...savedTaq, smooth: false } : undefined,
      },
      'plotter-riscado'
    );
  }

  const viewingArtifacts = useMemo(
    () => (viewingMold ? buildWizardArtifactsFromMold(viewingMold) : null),
    [viewingMold]
  );

  // Email modal state
  const [mailTarget, setMailTarget] = useState<MailTarget | null>(null);
  const [mailTo, setMailTo] = useState('');
  const [mailRecipientName, setMailRecipientName] = useState('');
  const [mailMessage, setMailMessage] = useState('');
  const [sendingMail, setSendingMail] = useState(false);
  const [mailError, setMailError] = useState<string | null>(null);
  const [mailSuccess, setMailSuccess] = useState<string | null>(null);

  const loadGallery = useCallback(async () => {
    if (!token) {
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const [moldsRes, projectsRes] = await Promise.all([
        api.listMolds(token),
        api.listProjects(token).catch(() => ({ data: [] as MoldProjectSummary[] })),
      ]);
      setMolds(moldsRes.data);
      setLegacyProjects(projectsRes.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel carregar a galeria.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadGallery();
  }, [loadGallery]);

  async function handleDeleteMold(mold: MoldSummary) {
    if (!token || !mold.can_delete) return;
    const confirmed = window.confirm(`Excluir o molde "${mold.nome}" da galeria?`);
    if (!confirmed) return;

    const key = `mold-${mold.id}`;
    setDeletingKey(key);
    setError(null);
    try {
      await api.deleteMold(mold.id, token);
      setMolds((prev) => prev.filter((item) => item.id !== mold.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel excluir o molde.');
    } finally {
      setDeletingKey(null);
    }
  }

  async function handleDeleteProject(project: MoldProjectSummary) {
    if (!token || !project.can_delete) return;
    const confirmed = window.confirm(`Excluir o projeto "${project.display_nome}" da galeria?`);
    if (!confirmed) return;

    const key = `proj-${project.id}`;
    setDeletingKey(key);
    setError(null);
    try {
      await api.deleteProject(project.id, token);
      setLegacyProjects((prev) => prev.filter((item) => item.id !== project.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel excluir o projeto.');
    } finally {
      setDeletingKey(null);
    }
  }

  async function handleDownloadMoldPdf(mold: MoldSummary) {
    const key = `mold-${mold.id}`;
    if (downloadingKey !== null) return;
    setDownloadingKey(key);
    setError(null);
    try {
      const allowed = await wm.authorizeLogoPrint();
      if (!allowed) return;
      const { geom, taq, taqSettings, plotLayout } = buildWizardArtifactsFromMold(mold);
      await exportPlotterPdf(mold.nome, geom, taq, plotLayout, taqSettings.bainhaTacoCm, wm.activeWatermarkUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nao foi possivel gerar o PDF.');
    } finally {
      setDownloadingKey(null);
    }
  }

  function handleDownloadProjectPdf(project: MoldProjectSummary) {
    const key = `proj-${project.id}`;
    if (downloadingKey !== null) return;
    setDownloadingKey(key);
    setError(null);
    try {
      const blob = buildMoldPdf({
        nome: project.nome,
        modelo: project.modelo,
        quantidadeGomos: project.quantidade_gomos,
        bainhaCm: project.bainha_cm,
        alturaTotalCm: project.altura_total_cm,
        pontos: project.pontos,
        plotterConfig: project.plotter_config,
        mode: 'pieces',
      });
      downloadBlob(blob, `${slugifyFilename(project.display_nome)}.pdf`, 'molde');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Nao foi possivel gerar o PDF.');
    } finally {
      setDownloadingKey(null);
    }
  }

  function openMailModal(target: MailTarget) {
    setMailTarget(target);
    setMailError(null);
    setMailSuccess(null);
    const name = target.kind === 'mold' ? target.mold.nome : target.project.display_nome;
    const gomos = target.kind === 'mold' ? target.mold.quantidade_gomos : target.project.quantidade_gomos;
    const altura = target.kind === 'mold' ? target.mold.altura_total_cm : target.project.altura_total_cm;
    setMailMessage(
      `Olá! Segue em anexo o molde "${name}" para impressão em plotter.\n• Escala real 1:1 (100% do tamanho do PDF)\n• Tamanho: ${formatCm(altura)} · ${gomos} gomos\n• Imprimir em preto e branco, mantendo todas as linhas e margens.\n• NÃO ajustar à página, reduzir ou ampliar.\nEnviado por: ${user?.name || 'Alisson Projetos'}`
    );
  }

  async function handleSendEmail() {
    if (!mailTarget || !token) return;
    const targetEmail = mailTo.trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      setMailError('Informe um e-mail válido do cliente ou da gráfica.');
      return;
    }

    setSendingMail(true);
    setMailError(null);
    setMailSuccess(null);
    try {
      if (mailTarget.kind === 'mold') {
        const allowed = await wm.authorizeLogoPrint();
        if (!allowed) {
          setSendingMail(false);
          return;
        }
        const { mold } = mailTarget;
        const { geom, taq, taqSettings, plotLayout } = buildWizardArtifactsFromMold(mold);
        const { blob, filename } = await buildPlotterPdfBlob(
          mold.nome,
          geom,
          taq,
          plotLayout,
          taqSettings.bainhaTacoCm,
          wm.activeWatermarkUrl
        );
        const formData = new FormData();
        formData.append('recipient_email', targetEmail);
        formData.append('recipient_name', mailRecipientName.trim());
        formData.append('project_name', mold.nome);
        formData.append('roll_width_cm', plotLayout.rollWidthCm.toFixed(1).replace('.', ','));
        formData.append('total_length_cm', plotLayout.totalLengthCm.toFixed(1).replace('.', ','));
        formData.append('gomos', String(mold.quantidade_gomos));
        formData.append('message', mailMessage.trim());
        formData.append('pdf', blob, filename);

        await sendPlotterEmail(formData, token);
      } else {
        const { project } = mailTarget;
        const pdfBlob = buildMoldPdf({
          nome: project.nome,
          modelo: project.modelo,
          quantidadeGomos: project.quantidade_gomos,
          bainhaCm: project.bainha_cm,
          alturaTotalCm: project.altura_total_cm,
          pontos: project.pontos,
          plotterConfig: project.plotter_config,
          mode: 'pieces',
        });
        const formData = new FormData();
        formData.append('client_email', targetEmail);
        formData.append('client_name', mailRecipientName.trim());
        formData.append('message', mailMessage.trim());
        formData.append('pdf', pdfBlob, `${slugifyFilename(project.display_nome)}.pdf`);

        await sendProjectEmail(project.id, formData, token);
      }
      setMailSuccess(`E-mail enviado com sucesso para ${targetEmail} com o PDF em anexo!`);
    } catch (err) {
      setMailError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível enviar o e-mail. Verifique as configurações de SMTP no .env.'
      );
    } finally {
      setSendingMail(false);
    }
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const creatorOptions = useMemo(() => {
    const counts = new Map<number, { id: number; name: string; count: number }>();
    for (const m of molds) {
      const id = m.created_by.id;
      const cur = counts.get(id);
      if (cur) cur.count += 1;
      else counts.set(id, { id, name: m.created_by.name || `Usuário #${id}`, count: 1 });
    }
    for (const p of legacyProjects) {
      const id = p.created_by.id;
      const cur = counts.get(id);
      if (cur) cur.count += 1;
      else counts.set(id, { id, name: p.created_by.name || `Usuário #${id}`, count: 1 });
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [molds, legacyProjects]);

  const filteredMolds = useMemo(
    () =>
      molds.filter((m) => {
        if (ownerFilter === 'mine' && user && m.created_by.id !== user.id) return false;
        if (creatorFilter !== 'all' && String(m.created_by.id) !== creatorFilter) return false;
        if (!normalizedQuery) return true;
        return (
          m.nome.toLowerCase().includes(normalizedQuery) ||
          m.modelo.toLowerCase().includes(normalizedQuery) ||
          (m.created_by.name || '').toLowerCase().includes(normalizedQuery)
        );
      }),
    [molds, ownerFilter, creatorFilter, user, normalizedQuery]
  );

  const filteredLegacyProjects = useMemo(
    () =>
      legacyProjects.filter((p) => {
        if (ownerFilter === 'mine' && user && p.created_by.id !== user.id) return false;
        if (creatorFilter !== 'all' && String(p.created_by.id) !== creatorFilter) return false;
        if (!normalizedQuery) return true;
        return (
          p.display_nome.toLowerCase().includes(normalizedQuery) ||
          p.modelo.toLowerCase().includes(normalizedQuery) ||
          (p.created_by.name || '').toLowerCase().includes(normalizedQuery)
        );
      }),
    [legacyProjects, ownerFilter, creatorFilter, user, normalizedQuery]
  );

  const totalAllCount = molds.length + legacyProjects.length;
  const totalMineCount = useMemo(() => {
    if (!user) return 0;
    return (
      molds.filter((m) => m.created_by.id === user.id).length +
      legacyProjects.filter((p) => p.created_by.id === user.id).length
    );
  }, [molds, legacyProjects, user]);

  const visibleCount = filteredMolds.length + filteredLegacyProjects.length;

  return (
    <div className="mold-gallery">
      <div className="mold-gallery-header">
        <h2>Galeria de Moldes</h2>
        <button type="button" className="mold-gallery-refresh" onClick={() => void loadGallery()} disabled={loading}>
          {loading ? <Loader2 size={16} className="mold-import-spinner" /> : null}
          Atualizar
        </button>
      </div>

      {/* Filter bar: Todos os moldes (comunidade) vs Meus moldes + Busca */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 16,
        }}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className={`mold-card-btn ${ownerFilter === 'all' && creatorFilter === 'all' ? 'plot' : 'edit'}`}
            style={{ padding: '8px 14px', fontSize: '0.84rem' }}
            onClick={() => {
              setOwnerFilter('all');
              setCreatorFilter('all');
            }}
          >
            <Users size={15} />
            Todos os moldes ({totalAllCount})
          </button>
          <button
            type="button"
            className={`mold-card-btn ${ownerFilter === 'mine' ? 'plot' : 'edit'}`}
            style={{ padding: '8px 14px', fontSize: '0.84rem' }}
            onClick={() => {
              setOwnerFilter('mine');
              setCreatorFilter('all');
            }}
          >
            <UserRound size={15} />
            Meus moldes ({totalMineCount})
          </button>
          {creatorOptions.length > 1 && (
            <select
              value={creatorFilter}
              onChange={(e) => {
                setCreatorFilter(e.target.value);
                if (e.target.value !== 'all') setOwnerFilter('all');
              }}
              aria-label="Filtrar moldes por cliente"
              style={{
                ...modalInputStyle,
                width: 'auto',
                minWidth: 210,
                padding: '8px 12px',
                fontSize: '0.84rem',
                background: 'rgba(15, 23, 42, 0.85)',
              }}
            >
              <option value="all">Filtrar por cliente (todos)</option>
              {creatorOptions.map((c) => (
                <option key={c.id} value={String(c.id)}>
                  {c.name} ({c.count})
                </option>
              ))}
            </select>
          )}
        </div>

        <div style={{ position: 'relative', minWidth: 220, flex: '0 1 300px' }}>
          <Search
            size={15}
            style={{
              position: 'absolute',
              left: 11,
              top: '50%',
              transform: 'translateY(-50%)',
              color: '#94a3b8',
              pointerEvents: 'none',
            }}
          />
          <input
            type="text"
            placeholder="Buscar molde, modelo ou criador..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              ...modalInputStyle,
              paddingLeft: 34,
              paddingTop: 8,
              paddingBottom: 8,
              background: 'rgba(15, 23, 42, 0.75)',
            }}
          />
        </div>
      </div>

      {error && <p className="mold-import-error">{error}</p>}

      {loading && totalAllCount === 0 ? (
        <div className="mold-gallery-empty">
          <Loader2 size={22} className="mold-import-spinner" />
          <span>Carregando galeria de moldes...</span>
        </div>
      ) : null}

      {!loading && visibleCount === 0 ? (
        <div className="mold-gallery-empty">
          <Shapes size={28} />
          <strong>
            {ownerFilter === 'mine'
              ? 'Você ainda não salvou nenhum molde'
              : searchQuery.trim()
                ? 'Nenhum molde encontrado para essa busca'
                : 'Nenhum molde salvo ainda'}
          </strong>
          <span>
            {ownerFilter === 'mine'
              ? 'Gere um molde em "Moldes" e salve na galeria ou mude para "Todos os moldes".'
              : 'Gere um molde em "Moldes" e salve na galeria para aparecer aqui.'}
          </span>
        </div>
      ) : null}

      <div className="mold-gallery-grid">
        {filteredMolds.map((mold) => {
          const cfg = mold.wizard_config;
          const taqSettings = cfg?.taqSettings ?? createDefaultTaqueamentoSettings();
          const key = `mold-${mold.id}`;
          const isSmooth = Boolean(taqSettings.smooth);
          const sameSizeTaco = !isSmooth && taqSettings.method !== 'variable' && taqSettings.tacoHeightCm > 0;

          return (
            <article
              key={key}
              className="mold-card"
              style={{ display: 'flex', flexDirection: 'column', gap: 14, overflow: 'hidden' }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 10,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0, wordBreak: 'break-word' }}>{mold.nome}</h3>
                  <span className="mold-card-model">{mold.modelo}</span>
                </div>

                {mold.can_delete ? (
                  <button
                    type="button"
                    className="mold-card-btn delete"
                    onClick={() => void handleDeleteMold(mold)}
                    disabled={deletingKey === key}
                    title="Excluir molde"
                    style={{ flexShrink: 0 }}
                  >
                    {deletingKey === key ? (
                      <Loader2 size={14} className="mold-import-spinner" />
                    ) : (
                      <Trash2 size={14} />
                    )}
                    Excluir
                  </button>
                ) : null}
              </div>

              {/* Beautiful catalog balloon thumbnail (exact same 3D-shaded silhouette!) */}
              <div
                className="mold-card-preview"
                style={{ width: '100%', height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 8 }}
              >
                {(() => {
                  const base = moldToBaseCatalogMold(mold);
                  return (
                    <BalloonThumbSvg
                      id={`gallery-mold-${mold.id}`}
                      perimeter={base.perimeter}
                      heightAcum={base.heightAcum}
                    />
                  );
                })()}
              </div>

              {/* Clean mold info below preview: Tamanho, Gomos, Bainha lateral, Bainha tacos + Tamanho do taco (when uniform) */}
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 8,
                }}
              >
                <div style={statBoxStyle}>
                  <span style={statLabelStyle}>Tamanho</span>
                  <strong style={statValueStyle}>{formatCm(mold.altura_total_cm)}</strong>
                </div>
                <div style={statBoxStyle}>
                  <span style={statLabelStyle}>Gomos</span>
                  <strong style={statValueStyle}>{mold.quantidade_gomos}</strong>
                </div>
                <div style={statBoxStyle}>
                  <span style={statLabelStyle}>Bainha lateral</span>
                  <strong style={statValueStyle}>{formatCm(mold.bainha_cm)}</strong>
                </div>
                <div style={statBoxStyle}>
                  <span style={statLabelStyle}>Bainha tacos</span>
                  <strong style={statValueStyle}>
                    {isSmooth ? 'Sem tacos' : formatCm(taqSettings.bainhaTacoCm)}
                  </strong>
                </div>
                {sameSizeTaco && (
                  <div style={{ ...statBoxStyle, gridColumn: '1 / -1' }}>
                    <span style={statLabelStyle}>Tamanho do taco</span>
                    <strong style={{ ...statValueStyle, color: '#2dd4bf' }}>
                      {formatCm(taqSettings.tacoHeightCm)}
                    </strong>
                  </div>
                )}
              </div>

              {/* Actions: Preparar / Utilizar + Ver molde + Baixar em PDF + Enviar para cliente ou gráfica */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 'auto' }}>
                {canPrepareMold && (
                  <button
                    type="button"
                    className="mold-card-btn"
                    style={{
                      width: '100%',
                      justifyContent: 'center',
                      padding: '10px 12px',
                      background: 'linear-gradient(135deg, #ff9924, #ea580c)',
                      borderColor: '#fb923c',
                      color: '#111827',
                      fontWeight: 800,
                    }}
                    onClick={() => setUseTarget({ kind: 'mold', mold })}
                  >
                    <Zap size={15} />
                    Preparar / Utilizar molde
                  </button>
                )}
                <button
                  type="button"
                  className="mold-card-btn edit"
                  style={{ width: '100%', justifyContent: 'center', padding: '10px 12px', borderColor: 'rgba(45, 212, 191, 0.45)', color: '#5eead4' }}
                  onClick={() => setViewingMold(mold)}
                >
                  <Eye size={15} />
                  Ver molde
                </button>
                <button
                  type="button"
                  className="mold-card-btn plot"
                  style={{ width: '100%', justifyContent: 'center', padding: '10px 12px' }}
                  disabled={downloadingKey === key}
                  onClick={() => void handleDownloadMoldPdf(mold)}
                >
                  {downloadingKey === key ? (
                    <Loader2 size={15} className="mold-import-spinner" />
                  ) : (
                    <FileDown size={15} />
                  )}
                  Baixar em PDF
                </button>
                <button
                  type="button"
                  className="mold-card-btn edit"
                  style={{ width: '100%', justifyContent: 'center', padding: '10px 12px' }}
                  onClick={() => openMailModal({ kind: 'mold', mold })}
                >
                  <Mail size={15} />
                  Enviar para cliente ou gráfica
                </button>
              </div>

              <div className="mold-card-meta">
                <div>
                  <UserRound size={14} />
                  <span>
                    Adicionado por <strong>{mold.created_by.name || 'Usuário'}</strong>
                    <em className="mold-card-date"> em {formatDateTime(mold.created_at)}</em>
                  </span>
                </div>
              </div>
            </article>
          );
        })}

        {/* Existing balloon projects migrated from the old "Meus Projetos" tab */}
        {filteredLegacyProjects.map((project) => {
          const key = `proj-${project.id}`;
          const tc = project.plotter_config.taco_configs;
          const allParts = [
            ...(tc.boca?.partitions ?? []),
            ...(tc.bojo?.partitions ?? []),
            ...(tc.bico?.partitions ?? []),
          ];
          const sizes = allParts
            .map((p) => p.alturaTacoCm)
            .filter((v): v is number => typeof v === 'number' && v > 0);
          const uniformLegacyTacoCm =
            sizes.length > 0 && sizes.every((v) => Math.abs(v - sizes[0]) < 0.01) ? sizes[0] : null;

          return (
            <article
              key={key}
              className="mold-card"
              style={{ display: 'flex', flexDirection: 'column', gap: 14, overflow: 'hidden' }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 10,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0, wordBreak: 'break-word' }}>{project.display_nome}</h3>
                  <span className="mold-card-model">{project.modelo}</span>
                </div>

                {project.can_delete ? (
                  <button
                    type="button"
                    className="mold-card-btn delete"
                    onClick={() => void handleDeleteProject(project)}
                    disabled={deletingKey === key}
                    title="Excluir projeto"
                    style={{ flexShrink: 0 }}
                  >
                    {deletingKey === key ? (
                      <Loader2 size={14} className="mold-import-spinner" />
                    ) : (
                      <Trash2 size={14} />
                    )}
                    Excluir
                  </button>
                ) : null}
              </div>

              <div
                className="mold-card-preview"
                style={{ width: '100%', height: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 8 }}
              >
                {(() => {
                  const profile = reconstructInflatedProfile(
                    project.pontos,
                    project.quantidade_gomos,
                    project.bainha_cm
                  );
                  return (
                    <BalloonThumbSvg
                      id={`gallery-proj-${project.id}`}
                      heightAcum={profile.heightAcum}
                      perimeter={profile.perimeter}
                    />
                  );
                })()}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                  gap: 8,
                }}
              >
                <div style={statBoxStyle}>
                  <span style={statLabelStyle}>Tamanho</span>
                  <strong style={statValueStyle}>{formatCm(project.altura_total_cm)}</strong>
                </div>
                <div style={statBoxStyle}>
                  <span style={statLabelStyle}>Gomos</span>
                  <strong style={statValueStyle}>{project.quantidade_gomos}</strong>
                </div>
                <div style={statBoxStyle}>
                  <span style={statLabelStyle}>Bainha lateral</span>
                  <strong style={statValueStyle}>{formatCm(project.bainha_cm)}</strong>
                </div>
                {uniformLegacyTacoCm !== null && (
                  <div style={statBoxStyle}>
                    <span style={statLabelStyle}>Tamanho do taco</span>
                    <strong style={{ ...statValueStyle, color: '#2dd4bf' }}>
                      {formatCm(uniformLegacyTacoCm)}
                    </strong>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 'auto' }}>
                {canPrepareMold && (
                  <button
                    type="button"
                    className="mold-card-btn"
                    style={{
                      width: '100%',
                      justifyContent: 'center',
                      padding: '10px 12px',
                      background: 'linear-gradient(135deg, #ff9924, #ea580c)',
                      borderColor: '#fb923c',
                      color: '#111827',
                      fontWeight: 800,
                    }}
                    onClick={() => setUseTarget({ kind: 'project', project })}
                  >
                    <Zap size={15} />
                    Preparar / Utilizar molde
                  </button>
                )}
                <button
                  type="button"
                  className="mold-card-btn edit"
                  style={{ width: '100%', justifyContent: 'center', padding: '10px 12px', borderColor: 'rgba(45, 212, 191, 0.45)', color: '#5eead4' }}
                  onClick={() => setViewingLegacyProject(project)}
                >
                  <Eye size={15} />
                  Ver molde
                </button>
                <button
                  type="button"
                  className="mold-card-btn plot"
                  style={{ width: '100%', justifyContent: 'center', padding: '10px 12px' }}
                  disabled={downloadingKey === key}
                  onClick={() => handleDownloadProjectPdf(project)}
                >
                  {downloadingKey === key ? (
                    <Loader2 size={15} className="mold-import-spinner" />
                  ) : (
                    <FileDown size={15} />
                  )}
                  Baixar em PDF
                </button>
                <button
                  type="button"
                  className="mold-card-btn edit"
                  style={{ width: '100%', justifyContent: 'center', padding: '10px 12px' }}
                  onClick={() => openMailModal({ kind: 'project', project })}
                >
                  <Mail size={15} />
                  Enviar para cliente ou gráfica
                </button>
              </div>

              <div className="mold-card-meta">
                <div>
                  <UserRound size={14} />
                  <span>
                    Salvo por <strong>{project.created_by.name || 'Usuário'}</strong>
                    <em className="mold-card-date"> em {formatDateTime(project.created_at)}</em>
                  </span>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Modal: Ver molde (arquivo taqueado completo 1:1 com zoom) */}
      {viewingMold && viewingArtifacts && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.86)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 990,
            padding: 16,
          }}
          onClick={() => setViewingMold(null)}
        >
          <div
            style={{
              width: 'min(1220px, 96vw)',
              height: 'min(860px, 92vh)',
              background: '#0f172a',
              border: '1px solid #1e293b',
              borderRadius: 14,
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              color: '#f8fafc',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                padding: '12px 16px',
                borderBottom: '1px solid #1e293b',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem' }}>{viewingMold.nome}</h3>
                <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginTop: 2 }}>
                  {formatCm(viewingMold.altura_total_cm)} · {viewingMold.quantidade_gomos} gomos ·{' '}
                  {viewingArtifacts.taq.totalTacosPerGomo.toLocaleString('pt-BR')} tacos/gomo ·{' '}
                  {viewingArtifacts.taq.totalTacosAllGomos.toLocaleString('pt-BR')} tacos total
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  className="mold-card-btn plot"
                  onClick={() => void handleDownloadMoldPdf(viewingMold)}
                >
                  <FileDown size={15} />
                  Baixar em PDF
                </button>
                <button
                  type="button"
                  className="mold-card-btn edit"
                  onClick={() => {
                    const target = viewingMold;
                    setViewingMold(null);
                    openMailModal({ kind: 'mold', mold: target });
                  }}
                >
                  <Mail size={15} />
                  Enviar para cliente ou gráfica
                </button>
                <button
                  type="button"
                  className="mold-card-btn"
                  style={{ padding: '7px 9px' }}
                  onClick={() => setViewingMold(null)}
                  title="Fechar visualização"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div style={{ flex: 1, minHeight: 0 }}>
              <PlotterSheetPreview
                projectName={viewingMold.nome}
                geom={viewingArtifacts.geom}
                taq={viewingArtifacts.taq}
                taqSettings={viewingArtifacts.taqSettings}
                plotLayout={viewingArtifacts.plotLayout}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal: Ver molde para projetos legados */}
      {viewingLegacyProject && (
        <SeparatedPiecesModal
          nome={viewingLegacyProject.display_nome}
          pontos={viewingLegacyProject.pontos}
          plotterConfig={viewingLegacyProject.plotter_config}
          bainhaCm={viewingLegacyProject.bainha_cm}
          onClose={() => setViewingLegacyProject(null)}
        />
      )}

      {/* Modal: Enviar para cliente ou gráfica */}
      {mailTarget && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(2, 6, 23, 0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 16,
          }}
          onClick={() => !sendingMail && setMailTarget(null)}
        >
          <div
            style={{
              width: 'min(480px, 100%)',
              background: '#0f172a',
              border: '1px solid #1e293b',
              borderRadius: 14,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              color: '#f8fafc',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem' }}>Enviar para cliente ou gráfica</h3>
              <button
                type="button"
                className="mold-card-btn"
                style={{ padding: '5px 8px' }}
                disabled={sendingMail}
                onClick={() => setMailTarget(null)}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label style={{ fontSize: '0.8rem', color: '#94a3b8' }}>E-mail do cliente ou da gráfica</label>
              <input
                type="email"
                placeholder="grafica@exemplo.com.br ou cliente@exemplo.com"
                value={mailTo}
                disabled={sendingMail}
                onChange={(e) => setMailTo(e.target.value)}
                style={modalInputStyle}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Nome do destinatário (opcional)</label>
              <input
                type="text"
                placeholder="Ex.: Gráfica Central ou nome do cliente"
                value={mailRecipientName}
                disabled={sendingMail}
                onChange={(e) => setMailRecipientName(e.target.value)}
                style={modalInputStyle}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label style={{ fontSize: '0.8rem', color: '#94a3b8' }}>Mensagem / instruções para impressão</label>
              <textarea
                rows={5}
                value={mailMessage}
                disabled={sendingMail}
                onChange={(e) => setMailMessage(e.target.value)}
                style={{ ...modalInputStyle, resize: 'vertical', fontFamily: 'inherit' }}
              />
            </div>

            {mailError && (
              <div
                style={{
                  fontSize: '0.8rem',
                  color: '#fca5a5',
                  background: 'rgba(239, 68, 68, 0.14)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  borderRadius: 8,
                  padding: '8px 10px',
                }}
              >
                {mailError}
              </div>
            )}

            {mailSuccess && (
              <div
                style={{
                  fontSize: '0.8rem',
                  color: '#86efac',
                  background: 'rgba(34, 197, 94, 0.14)',
                  border: '1px solid rgba(34, 197, 94, 0.4)',
                  borderRadius: 8,
                  padding: '8px 10px',
                }}
              >
                {mailSuccess}
              </div>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                className="mold-card-btn"
                style={{ justifyContent: 'center', padding: '10px 12px' }}
                disabled={sendingMail}
                onClick={() => setMailTarget(null)}
              >
                Cancelar
              </button>
              <button
                type="button"
                className="mold-card-btn plot"
                style={{ justifyContent: 'center', padding: '10px 12px' }}
                disabled={sendingMail}
                onClick={() => void handleSendEmail()}
              >
                {sendingMail ? <Loader2 size={15} className="mold-import-spinner" /> : <Mail size={15} />}
                {sendingMail ? 'Enviando...' : 'Enviar via e-mail'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Preparar / Utilizar molde no Taqueado ou Riscado */}
      {useTarget && (
        <div
          className="mold-use-modal-backdrop"
          onClick={() => setUseTarget(null)}
        >
          <div
            className="mold-use-modal"
            style={{ maxWidth: 460, width: '92vw', textAlign: 'left' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <h3 style={{ margin: 0, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Zap size={18} style={{ color: '#fb923c' }} />
                Preparar / Utilizar molde
              </h3>
              <button
                type="button"
                className="mold-card-btn"
                style={{ padding: '6px 8px' }}
                onClick={() => setUseTarget(null)}
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <p className="mold-use-modal-name" style={{ marginTop: 8 }}>
              {useTarget.kind === 'mold'
                ? useTarget.mold.nome
                : useTarget.project.display_nome || useTarget.project.nome}
            </p>
            <p style={{ margin: '0 0 12px', fontSize: '0.8rem', color: '#94a3b8' }}>
              {useTarget.kind === 'mold'
                ? `${formatCm(useTarget.mold.altura_total_cm)} · ${useTarget.mold.quantidade_gomos} gomos · bainha ${formatCm(useTarget.mold.bainha_cm)}`
                : `${formatCm(useTarget.project.altura_total_cm)} · ${useTarget.project.quantidade_gomos} gomos · bainha ${formatCm(useTarget.project.bainha_cm)}`}
            </p>
            <p className="mold-use-modal-question" style={{ marginBottom: 14 }}>
              Onde deseja abrir e modelar este molde agora?
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {canUseTacos && (
                <button
                  type="button"
                  onClick={() => launchMoldInWizard(useTarget, 'tacos')}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '12px 14px',
                    borderRadius: 11,
                    border: '1px solid rgba(45, 212, 191, 0.5)',
                    background: 'linear-gradient(135deg, rgba(13, 148, 136, 0.28), rgba(15, 23, 42, 0.92))',
                    color: '#f8fafc',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <Printer size={20} style={{ color: '#2dd4bf', flexShrink: 0 }} />
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <strong style={{ fontSize: '0.94rem' }}>Plotar Taqueado (Moldes Tacos)</strong>
                    <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                      Configurar tacos, módulos M1–M20, cones, conferência 3D e PDF 1:1.
                    </span>
                  </div>
                </button>
              )}

              {canUseRiscado && (
                <>
                  <button
                    type="button"
                    onClick={() => launchMoldInWizard(useTarget, 'leque-riscado')}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '12px 14px',
                      borderRadius: 11,
                      border: '1px solid rgba(251, 146, 60, 0.55)',
                      background: 'linear-gradient(135deg, rgba(234, 88, 12, 0.28), rgba(15, 23, 42, 0.92))',
                      color: '#f8fafc',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <PenTool size={20} style={{ color: '#fb923c', flexShrink: 0 }} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <strong style={{ fontSize: '0.94rem' }}>Plotar Leque Riscado (Molde Liso)</strong>
                      <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                        Abrir direto no riscado liso: cones, vetorização do leque, 3D e PDF 1:1.
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => launchMoldInWizard(useTarget, 'leque-taqueado')}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '12px 14px',
                      borderRadius: 11,
                      border: '1px solid rgba(250, 204, 21, 0.45)',
                      background: 'linear-gradient(135deg, rgba(202, 138, 4, 0.22), rgba(15, 23, 42, 0.92))',
                      color: '#f8fafc',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <PenTool size={20} style={{ color: '#facc15', flexShrink: 0 }} />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                      <strong style={{ fontSize: '0.94rem' }}>Plotar Leque Taqueado</strong>
                      <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                        Gerar leque real ou reto com taqueamento por cone e impressão 1:1.
                      </span>
                    </div>
                  </button>
                </>
              )}

              <button
                type="button"
                className="mold-use-btn"
                style={{ marginTop: 4 }}
                onClick={() => setUseTarget(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const statBoxStyle: React.CSSProperties = {
  background: 'rgba(15, 23, 42, 0.65)',
  border: '1px solid rgba(148, 163, 184, 0.14)',
  borderRadius: 9,
  padding: '8px 10px',
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  minWidth: 0,
};

const statLabelStyle: React.CSSProperties = {
  fontSize: '0.68rem',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  color: '#94a3b8',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const statValueStyle: React.CSSProperties = {
  fontSize: '0.92rem',
  fontWeight: 700,
  color: '#f8fafc',
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
};

const modalInputStyle: React.CSSProperties = {
  width: '100%',
  background: '#1e293b',
  border: '1px solid #334155',
  borderRadius: 8,
  padding: '9px 11px',
  color: '#f8fafc',
  fontSize: '0.86rem',
  boxSizing: 'border-box',
};
