import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eye, Lightbulb, Loader2, Mail, Pencil, Trash2, UserRound, X } from 'lucide-react';
import { api, ApiError, sendPlotterEmail } from '../lib/api';
import { useAuth } from '../lib/auth';
import { buildColorSummary } from '../lib/bandeiraImage';
import { buildLanternaPdf } from '../lib/lanternaPdf';
import { downloadBlob, slugifyFilename } from '../lib/pdfExport';
import type { LanternaProject } from '../types';

interface LanternagemProjectGalleryProps {
  onOpen: (project: LanternaProject) => void;
  refreshKey?: number;
}

function formatDateTime(value: string): string {
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) return value;
  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year}, ${hour}:${minute}`;
}

/** Preview leve do card: desenha direto num canvas pequeno (nao 1 elemento
 * DOM por lanterna) — uma grade grande (ate ~45mil celulas) em SVG cru
 * deixaria a galeria travada com varios projetos na lista. */
function LanternaProjectThumbnail({ colors, gridWidth, gridHeight }: { colors: string[]; gridWidth: number; gridHeight: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || gridWidth <= 0 || gridHeight <= 0) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }
    canvas.width = gridWidth;
    canvas.height = gridHeight;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, gridWidth, gridHeight);
    for (let y = 0; y < gridHeight; y += 1) {
      for (let x = 0; x < gridWidth; x += 1) {
        const hex = colors[y * gridWidth + x];
        if (!hex || hex.toLowerCase() === '#000000') {
          continue;
        }
        ctx.fillStyle = hex;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  }, [colors, gridWidth, gridHeight]);

  return <canvas ref={canvasRef} className="lanterna-project-thumb" />;
}

function LanternaProjectPreviewCanvas({
  colors,
  gridWidth,
  gridHeight,
  bolinha = true,
}: {
  colors: string[];
  gridWidth: number;
  gridHeight: number;
  bolinha?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || gridWidth <= 0 || gridHeight <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cellPx = Math.max(4, Math.min(18, Math.floor(960 / Math.max(gridWidth, gridHeight))));
    canvas.width = gridWidth * cellPx;
    canvas.height = gridHeight * cellPx;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let y = 0; y < gridHeight; y += 1) {
      for (let x = 0; x < gridWidth; x += 1) {
        const hex = colors[y * gridWidth + x];
        if (!hex || hex.toLowerCase() === '#000000') continue;
        ctx.fillStyle = hex;
        if (bolinha && cellPx >= 6) {
          ctx.beginPath();
          ctx.arc(x * cellPx + cellPx / 2, y * cellPx + cellPx / 2, cellPx * 0.42, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(x * cellPx, y * cellPx, cellPx, cellPx);
        }
      }
    }
  }, [colors, gridWidth, gridHeight, bolinha]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        width: '100%',
        height: 'auto',
        maxHeight: '60vh',
        objectFit: 'contain',
        background: '#000',
        borderRadius: 8,
        imageRendering: 'pixelated',
      }}
    />
  );
}

function buildProjectLanternaPdf(project: LanternaProject): { blob: Blob; filename: string } {
  const st = project.state;
  const colors = Array.isArray(st?.colors) ? st.colors : [];
  const gridWidth = Math.max(1, st?.gridWidth || project.gomos * project.lanternas_por_gomo || 1);
  const gridHeight = Math.max(1, st?.gridHeight || project.lanternas_subindo || 1);
  const colorSummary = buildColorSummary(colors).filter((entry) => entry.hex.toLowerCase() !== '#000000');
  const divisaoCount = Math.max(1, st?.divisaoCount || 4);
  const divisaoInterval = Math.max(1, Math.round(gridWidth / divisaoCount));

  const blob = buildLanternaPdf({
    nome: project.nome || 'Lanternagem de Bojo',
    gomos: project.gomos,
    lanternasPorGomo: project.lanternas_por_gomo,
    lanternasSubindo: project.lanternas_subindo,
    colors,
    gridWidth,
    gridHeight,
    colorSummary,
    bolinha: st?.bolinha ?? true,
    showFineGrid: st?.showFineGrid ?? true,
    fineGridColor: st?.fineGridColor || '#94a3b8',
    showGomoLines: st?.showGomoLines ?? true,
    gomoLineColor: st?.gomoLineColor || '#2563eb',
    showDivisaoLines: st?.showDivisaoLines ?? false,
    divisaoInterval,
    divisaoLineColor: st?.divisaoLineColor || '#dc2626',
  });

  const filename = `${slugifyFilename(project.nome || 'lanternagem-de-bojo')}.pdf`;
  return { blob, filename };
}

export function LanternagemProjectGallery({ onOpen, refreshKey = 0 }: LanternagemProjectGalleryProps) {
  const { token, user } = useAuth();
  const [projects, setProjects] = useState<LanternaProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [viewingProject, setViewingProject] = useState<LanternaProject | null>(null);

  // Email modal state
  const [emailProject, setEmailProject] = useState<LanternaProject | null>(null);
  const [mailTo, setMailTo] = useState('');
  const [mailRecipientName, setMailRecipientName] = useState('');
  const [mailMessage, setMailMessage] = useState('');
  const [sendingMail, setSendingMail] = useState(false);
  const [mailError, setMailError] = useState<string | null>(null);
  const [mailSuccess, setMailSuccess] = useState<string | null>(null);

  const handleDownloadProjectPdf = (project: LanternaProject) => {
    setDownloadingId(project.id);
    setError(null);
    window.setTimeout(() => {
      try {
        const { blob, filename } = buildProjectLanternaPdf(project);
        downloadBlob(blob, filename, 'lanternagem');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Nao foi possivel gerar o PDF deste projeto.');
      } finally {
        setDownloadingId(null);
      }
    }, 20);
  };

  const openEmailModal = (project: LanternaProject) => {
    setEmailProject(project);
    setMailError(null);
    setMailSuccess(null);
    setMailMessage(
      `Olá! Segue em anexo o projeto de Lanternagem de Bojo em PDF.\n• Projeto: ${project.nome}\n• Gomos: ${project.gomos} | ${project.lanternas_por_gomo} lanternas/gomo | ${project.lanternas_subindo} subindo\nEnviado por: ${user?.name || 'Alisson Projetos'}`
    );
  };

  const handleSendProjectEmail = async () => {
    if (!emailProject || !token || sendingMail) return;
    const targetEmail = mailTo.trim();
    if (!targetEmail || !targetEmail.includes('@')) {
      setMailError('Informe um endereço de e-mail válido.');
      return;
    }
    setSendingMail(true);
    setMailError(null);
    setMailSuccess(null);
    try {
      const { blob, filename } = buildProjectLanternaPdf(emailProject);
      const formData = new FormData();
      formData.append('recipient_email', targetEmail);
      formData.append('recipient_name', mailRecipientName.trim());
      formData.append('project_name', emailProject.nome || 'Lanternagem de Bojo');
      formData.append('roll_width_cm', String(emailProject.state?.gridWidth || 0));
      formData.append('total_length_cm', String(emailProject.state?.gridHeight || 0));
      formData.append('gomos', String(emailProject.gomos));
      formData.append('message', mailMessage.trim());
      formData.append('module', 'lanternagem');
      formData.append('pdf', blob, filename);

      await sendPlotterEmail(formData, token);
      setMailSuccess(`E-mail enviado com sucesso para ${targetEmail} com o PDF em anexo!`);
    } catch (err) {
      setMailError(err instanceof ApiError ? err.message : 'Não foi possível enviar o e-mail.');
    } finally {
      setSendingMail(false);
    }
  };

  const loadProjects = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api.listLanternaProjects(token);
      setProjects(response.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel carregar os projetos de lanternagem.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadProjects();
  }, [loadProjects, refreshKey]);

  async function handleDelete(project: LanternaProject) {
    if (!token || !project.can_delete) return;
    const confirmed = window.confirm(`Excluir o projeto "${project.nome}"?`);
    if (!confirmed) return;

    setDeletingId(project.id);
    setError(null);
    try {
      await api.deleteLanternaProject(project.id, token);
      setProjects((prev) => prev.filter((item) => item.id !== project.id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel excluir o projeto.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="mold-gallery">
      <div className="mold-gallery-header">
        <h2>Lanternagem de Bojo</h2>
        <p>
          Projetos salvos como arquivo editavel (nao imagem) — abra pra continuar o desenho de onde parou.
        </p>
      </div>

      {error ? <p className="mold-import-error">{error}</p> : null}

      {loading ? (
        <p className="bandeira-size-hint">
          <Loader2 size={14} className="mold-import-spinner" /> Carregando projetos...
        </p>
      ) : projects.length === 0 ? (
        <div className="plotter-empty">
          <div className="plotter-empty-card">
            <Lightbulb size={28} />
            <h2>Nenhum projeto de lanternagem ainda</h2>
            <p>
              Na aba <strong>Lanternagem de Bojo</strong>, escolha gomos/lanternas, desenhe o padrao e clique em{' '}
              <strong>Salvar projeto</strong>. Ele aparece aqui pra voce reabrir e continuar depois.
            </p>
          </div>
        </div>
      ) : (
        <div className="mold-gallery-grid">
          {projects.map((project) => {
            const previewColors = Array.isArray(project.state?.colors) ? project.state.colors : [];
            const previewWidth = project.state?.gridWidth || 0;
            const previewHeight = project.state?.gridHeight || 0;
            return (
              <article key={project.id} className="mold-card">
                <div className="mold-card-preview riscado-project-preview lanterna-project-preview">
                  {previewColors.length > 0 && previewWidth > 0 && previewHeight > 0 ? (
                    <LanternaProjectThumbnail colors={previewColors} gridWidth={previewWidth} gridHeight={previewHeight} />
                  ) : (
                    <div className="riscado-project-svg-empty">
                      <Lightbulb size={28} opacity={0.4} />
                    </div>
                  )}
                </div>
                <div className="mold-card-body">
                  <h3>{project.nome}</h3>
                  <p className="mold-card-meta">
                    {project.gomos} gomos · {project.lanternas_por_gomo} lanternas/gomo · {project.lanternas_subindo}{' '}
                    subindo
                    {project.state?.distanciaVerticalCm
                      ? ` · ${project.state.distanciaVerticalCm} cm entre lanternas`
                      : ''}
                  </p>
                  <p className="mold-card-meta">
                    <UserRound size={13} /> {project.created_by.name} · atualizado {formatDateTime(project.updated_at)}
                  </p>
                  <div className="mold-card-actions" style={{ flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="mold-import-button"
                      onClick={() => setViewingProject(project)}
                    >
                      <Eye size={15} /> Visualizar
                    </button>
                    <button type="button" className="mold-save-button" onClick={() => onOpen(project)}>
                      <Pencil size={15} /> Editar
                    </button>
                    <button
                      type="button"
                      className="mold-import-button"
                      disabled={downloadingId === project.id}
                      onClick={() => handleDownloadProjectPdf(project)}
                    >
                      {downloadingId === project.id ? (
                        <Loader2 size={15} className="mold-import-spinner" />
                      ) : (
                        <Download size={15} />
                      )}
                      Baixar PDF
                    </button>
                    <button
                      type="button"
                      className="mold-import-button"
                      onClick={() => openEmailModal(project)}
                    >
                      <Mail size={15} /> Enviar e-mail
                    </button>
                    {project.can_delete ? (
                      <button
                        type="button"
                        className="mold-import-button"
                        disabled={deletingId === project.id}
                        onClick={() => void handleDelete(project)}
                      >
                        {deletingId === project.id ? (
                          <Loader2 size={15} className="mold-import-spinner" />
                        ) : (
                          <Trash2 size={15} />
                        )}
                        Apagar
                      </button>
                    ) : null}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {viewingProject ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 90,
            background: 'rgba(2, 6, 23, 0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => setViewingProject(null)}
        >
          <div
            style={{
              width: 'min(960px, 100%)',
              background: '#0f172a',
              border: '1px solid #1e293b',
              borderRadius: 12,
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '1.05rem' }}>{viewingProject.nome}</h3>
                <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: '0.82rem' }}>
                  {viewingProject.gomos} gomos · {viewingProject.lanternas_por_gomo} lanternas/gomo ·{' '}
                  {viewingProject.lanternas_subindo} subindo ({viewingProject.state?.gridWidth ?? 0} ×{' '}
                  {viewingProject.state?.gridHeight ?? 0})
                  {viewingProject.state?.distanciaVerticalCm
                    ? ` · ${viewingProject.state.distanciaVerticalCm} cm/fileira (${(((viewingProject.lanternas_subindo || 1) * viewingProject.state.distanciaVerticalCm) / 100).toFixed(2).replace('.', ',')} m)`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                className="mold-import-button"
                onClick={() => setViewingProject(null)}
                aria-label="Fechar visualização"
              >
                <X size={16} /> Fechar
              </button>
            </div>

            {Array.isArray(viewingProject.state?.colors) &&
            viewingProject.state.gridWidth > 0 &&
            viewingProject.state.gridHeight > 0 ? (
              <LanternaProjectPreviewCanvas
                colors={viewingProject.state.colors}
                gridWidth={viewingProject.state.gridWidth}
                gridHeight={viewingProject.state.gridHeight}
                bolinha={viewingProject.state.bolinha ?? true}
              />
            ) : (
              <p className="bandeira-size-hint">Sem prévia disponível.</p>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="mold-import-button"
                disabled={downloadingId === viewingProject.id}
                onClick={() => handleDownloadProjectPdf(viewingProject)}
              >
                {downloadingId === viewingProject.id ? (
                  <Loader2 size={15} className="mold-import-spinner" />
                ) : (
                  <Download size={15} />
                )}
                Baixar PDF
              </button>
              <button
                type="button"
                className="mold-import-button"
                onClick={() => {
                  const target = viewingProject;
                  setViewingProject(null);
                  openEmailModal(target);
                }}
              >
                <Mail size={15} /> Enviar via e-mail
              </button>
              {viewingProject.can_delete ? (
                <button
                  type="button"
                  className="mold-import-button"
                  disabled={deletingId === viewingProject.id}
                  onClick={async () => {
                    const target = viewingProject;
                    await handleDelete(target);
                    setViewingProject(null);
                  }}
                >
                  <Trash2 size={15} /> Apagar
                </button>
              ) : null}
              <button
                type="button"
                className="mold-save-button"
                onClick={() => {
                  const target = viewingProject;
                  setViewingProject(null);
                  onOpen(target);
                }}
              >
                <Pencil size={15} /> Abrir para editar
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {emailProject ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 95,
            background: 'rgba(2, 6, 23, 0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => !sendingMail && setEmailProject(null)}
        >
          <div
            style={{
              width: 'min(480px, 100%)',
              background: '#0f172a',
              border: '1px solid #1e293b',
              borderRadius: 12,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '1.02rem' }}>
                Enviar projeto por e-mail
              </h3>
              <button
                type="button"
                className="mold-import-button"
                disabled={sendingMail}
                onClick={() => setEmailProject(null)}
              >
                <X size={15} />
              </button>
            </div>
            <p style={{ margin: 0, color: '#94a3b8', fontSize: '0.82rem' }}>
              O PDF do projeto <strong>{emailProject.nome}</strong> será gerado e enviado em anexo para o e-mail informado.
            </p>

            <label className="auth-field" style={{ margin: 0 }}>
              <span>E-mail do destinatário (cliente ou gráfica)</span>
              <input
                type="email"
                placeholder="exemplo@email.com"
                value={mailTo}
                onChange={(e) => setMailTo(e.target.value)}
                disabled={sendingMail}
              />
            </label>

            <label className="auth-field" style={{ margin: 0 }}>
              <span>Nome do destinatário (opcional)</span>
              <input
                type="text"
                placeholder="Ex: Gráfica Central ou João"
                value={mailRecipientName}
                onChange={(e) => setMailRecipientName(e.target.value)}
                disabled={sendingMail}
              />
            </label>

            <label className="auth-field" style={{ margin: 0 }}>
              <span>Mensagem</span>
              <textarea
                rows={4}
                value={mailMessage}
                onChange={(e) => setMailMessage(e.target.value)}
                disabled={sendingMail}
                style={{
                  width: '100%',
                  background: '#0b1220',
                  border: '1px solid #334155',
                  borderRadius: 8,
                  color: '#e2e8f0',
                  padding: '8px 10px',
                  fontSize: '0.84rem',
                  resize: 'vertical',
                }}
              />
            </label>

            {mailError ? <p className="mold-import-error" style={{ margin: 0 }}>{mailError}</p> : null}
            {mailSuccess ? (
              <p
                style={{
                  margin: 0,
                  color: '#86efac',
                  background: 'rgba(22, 163, 74, 0.14)',
                  border: '1px solid rgba(34, 197, 94, 0.35)',
                  borderRadius: 8,
                  padding: '8px 10px',
                  fontSize: '0.82rem',
                }}
              >
                {mailSuccess}
              </p>
            ) : null}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button
                type="button"
                className="mold-import-button"
                disabled={sendingMail}
                onClick={() => setEmailProject(null)}
              >
                Fechar
              </button>
              <button
                type="button"
                className="mold-save-button"
                disabled={sendingMail}
                onClick={() => void handleSendProjectEmail()}
              >
                {sendingMail ? <Loader2 size={15} className="mold-import-spinner" /> : <Mail size={15} />}
                {sendingMail ? 'Enviando...' : 'Enviar PDF por e-mail'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
