import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Hammer,
  KeyRound,
  Loader2,
  PackageCheck,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { SolicitacaoChaveConsulta, SolicitacaoPedidoAdminRow } from '../types';

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  background: '#0b0f18',
  border: '1px solid #2d3748',
  borderRadius: '8px',
  color: '#fff',
  fontSize: '14px',
  outline: 'none',
  boxSizing: 'border-box',
};

function formatMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

interface AdminSolicitacaoMoldePageProps {
  embedded?: boolean;
}

export function AdminSolicitacaoMoldePage({ embedded = false }: AdminSolicitacaoMoldePageProps) {
  const { token } = useAuth();
  const [valorMetro, setValorMetro] = useState('0');
  const [videoUrl, setVideoUrl] = useState('');
  const [ativo, setAtivo] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);

  // Lista de pedidos recentes
  const [pedidos, setPedidos] = useState<SolicitacaoPedidoAdminRow[]>([]);
  const [loadingPedidos, setLoadingPedidos] = useState(false);
  const [filtroStatus, setFiltroStatus] = useState<'todos' | 'pago' | 'entregue' | 'aguardando_pagamento'>('todos');

  // Enviar chave grátis (só e-mail — o cliente escolhe o molde ao usar a chave)
  const [chaveEmail, setChaveEmail] = useState('');
  const [chaveBusy, setChaveBusy] = useState(false);
  const [chaveMsg, setChaveMsg] = useState<string | null>(null);
  const [chaveErr, setChaveErr] = useState<string | null>(null);

  // Consultar chave — ver se o molde foi entregue e qual é.
  const [consultaChave, setConsultaChave] = useState('');
  const [consultaBusy, setConsultaBusy] = useState(false);
  const [consultaErr, setConsultaErr] = useState<string | null>(null);
  const [consultaRes, setConsultaRes] = useState<SolicitacaoChaveConsulta | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setLoadingPedidos(true);
    setError(null);
    try {
      const [res, pedRes] = await Promise.all([
        api.adminSolicitacaoConfig(token),
        api.adminSolicitacaoListPedidos(token).catch(() => ({ data: [] as SolicitacaoPedidoAdminRow[] })),
      ]);
      setValorMetro(String(res.data.valor_metro ?? 0));
      setVideoUrl(res.data.video_url ?? '');
      setAtivo(res.data.ativo !== false);
      setPedidos(pedRes.data ?? []);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar.');
    } finally {
      setLoading(false);
      setLoadingPedidos(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const reloadPedidos = async () => {
    if (!token) return;
    setLoadingPedidos(true);
    try {
      const pedRes = await api.adminSolicitacaoListPedidos(token);
      setPedidos(pedRes.data ?? []);
    } catch {
      /* ignore */
    } finally {
      setLoadingPedidos(false);
    }
  };

  const enviarChave = async () => {
    if (!token) return;
    setChaveErr(null);
    setChaveMsg(null);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(chaveEmail.trim())) {
      setChaveErr('Informe um e-mail válido.');
      return;
    }
    setChaveBusy(true);
    try {
      const r = await api.adminSolicitacaoEnviarChave({ email: chaveEmail.trim().toLowerCase() }, token);
      setChaveMsg(`Chave enviada para ${chaveEmail.trim()} — ${r.chave}`);
      setChaveEmail('');
      await reloadPedidos();
    } catch (err) {
      setChaveErr(err instanceof ApiError ? err.message : 'Não foi possível enviar a chave.');
    } finally {
      setChaveBusy(false);
    }
  };

  const consultarChave = async (chaveParam?: string) => {
    if (!token) return;
    setConsultaErr(null);
    setConsultaRes(null);
    const chave = (chaveParam ?? consultaChave).trim().toUpperCase();
    if (chave === '') {
      setConsultaErr('Digite a chave.');
      return;
    }
    if (chaveParam) setConsultaChave(chave);
    setConsultaBusy(true);
    try {
      const r = await api.adminSolicitacaoConsultarChave(chave, token);
      setConsultaRes(r.data);
    } catch (err) {
      setConsultaErr(err instanceof ApiError ? err.message : 'Não foi possível consultar a chave.');
    } finally {
      setConsultaBusy(false);
    }
  };

  const handleSave = async () => {
    if (!token) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await api.adminSolicitacaoUpdateConfig(
        { valor_metro: Number(valorMetro.replace(',', '.')) || 0, video_url: videoUrl.trim(), ativo },
        token
      );
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const publicUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/solicitar-molde` : '/solicitar-molde';

  const valorMetroNum = Math.max(0, Number(valorMetro.replace(',', '.')) || 0);
  const entreguesCount = pedidos.filter((p) => p.status === 'entregue').length;
  const pagosPendentesCount = pedidos.filter((p) => p.status === 'pago').length;
  const aguardandoCount = pedidos.filter((p) => p.status === 'aguardando_pagamento').length;
  const faturamentoPedidos = pedidos
    .filter((p) => (p.status === 'pago' || p.status === 'entregue') && Number(p.valor) > 0)
    .reduce((acc, p) => acc + Number(p.valor || 0), 0);

  const pedidosFiltrados = pedidos.filter((p) => filtroStatus === 'todos' || p.status === filtroStatus);

  const content = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header + Link Público */}
      <div className="admin-section-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <h3>
              <Hammer size={20} color="#fb923c" /> Molde sob Encomenda (Página Pública)
            </h3>
            <p className="bandeira-size-hint" style={{ margin: '4px 0 0' }}>
              Configure o valor por metro, vídeo tutorial, ative/desative a venda avulsa sem assinatura e acompanhe chaves
              e pedidos.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="mold-secondary-button"
              onClick={() => {
                void navigator.clipboard.writeText(publicUrl);
                setLinkCopied(true);
                setTimeout(() => setLinkCopied(false), 2000);
              }}
            >
              {linkCopied ? <Check size={14} /> : <Copy size={14} />}
              {linkCopied ? 'Link copiado!' : 'Copiar link público'}
            </button>
            <a
              href="/solicitar-molde"
              target="_blank"
              rel="noreferrer"
              className="mold-secondary-button"
              style={{ textDecoration: 'none' }}
            >
              <ExternalLink size={14} />
              Abrir /solicitar-molde
            </a>
          </div>
        </div>

        {loading ? (
          <p className="bandeira-size-hint">
            <Loader2 size={16} className="mold-import-spinner" /> Carregando configurações...
          </p>
        ) : (
          <>
            {/* Resumo KPI */}
            <div className="admin-kpi-grid">
              <div className="admin-kpi-card">
                <span>Entregues</span>
                <strong style={{ color: '#4ade80' }}>{entreguesCount}</strong>
              </div>
              <div className="admin-kpi-card">
                <span>Pagos (em edição)</span>
                <strong style={{ color: '#fbbf24' }}>{pagosPendentesCount}</strong>
              </div>
              <div className="admin-kpi-card">
                <span>Aguardando Pix</span>
                <strong style={{ color: '#94a3b8' }}>{aguardandoCount}</strong>
              </div>
              <div className="admin-kpi-card">
                <span>Faturamento avulso</span>
                <strong style={{ color: '#38bdf8' }}>{formatMoeda(faturamentoPedidos)}</strong>
              </div>
            </div>

            {/* Switch Ativo / Desligado */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
                background: ativo ? 'rgba(72,187,120,0.08)' : 'rgba(160,174,192,0.08)',
                border: `1px solid ${ativo ? 'rgba(72,187,120,0.3)' : 'rgba(160,174,192,0.25)'}`,
                borderRadius: '10px',
                padding: '14px 16px',
              }}
            >
              <div>
                <div style={{ color: '#f7fafc', fontSize: '14.5px', fontWeight: 600 }}>
                  Venda de molde avulso (página pública)
                </div>
                <div style={{ color: '#a0aec0', fontSize: '12.5px', marginTop: '2px' }}>
                  {ativo
                    ? 'Ativa — clientes podem solicitar e pagar moldes diretamente em /solicitar-molde.'
                    : 'Desligada — a página mostra “indisponível” e não aceita novos pedidos.'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAtivo((v) => !v)}
                role="switch"
                aria-checked={ativo}
                style={{
                  position: 'relative',
                  width: '52px',
                  height: '28px',
                  borderRadius: '999px',
                  border: 'none',
                  cursor: 'pointer',
                  background: ativo ? '#48bb78' : '#4a5568',
                  transition: 'background 0.15s',
                  flexShrink: 0,
                }}
              >
                <span
                  style={{
                    position: 'absolute',
                    top: '3px',
                    left: ativo ? '27px' : '3px',
                    width: '22px',
                    height: '22px',
                    borderRadius: '50%',
                    background: '#fff',
                    transition: 'left 0.15s',
                  }}
                />
              </button>
            </div>

            {/* Preço por metro + Vídeo tutorial */}
            <div className="admin-plano-form-row">
              <div>
                <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>
                  Valor por metro do balão (R$)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  style={inputStyle}
                  value={valorMetro}
                  onChange={(e) => setValorMetro(e.target.value)}
                />
                <p style={{ color: '#94a3b8', fontSize: '12px', margin: '6px 0 0' }}>
                  Simulação: 5 m = <strong>{formatMoeda(valorMetroNum * 5)}</strong> · 10 m ={' '}
                  <strong>{formatMoeda(valorMetroNum * 10)}</strong> · 15 m ={' '}
                  <strong>{formatMoeda(valorMetroNum * 15)}</strong>
                </p>
              </div>
              <div>
                <label style={{ display: 'block', color: '#cbd5e0', fontSize: '13px', marginBottom: '6px', fontWeight: 600 }}>
                  Link do vídeo tutorial (YouTube)
                </label>
                <input
                  type="text"
                  style={inputStyle}
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=..."
                />
                <p style={{ color: '#94a3b8', fontSize: '12px', margin: '6px 0 0' }}>
                  Exibido no botão &quot;Como solicitar seu molde&quot; da página pública.
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => void handleSave()} disabled={saving} className="mold-save-button">
                {saving ? <Loader2 size={16} className="mold-import-spinner" /> : <Check size={16} />}
                Salvar configuração
              </button>
              {saved && (
                <span style={{ color: '#48bb78', fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Check size={15} /> Configuração salva!
                </span>
              )}
              {error && <span className="mold-import-error">{error}</span>}
            </div>
          </>
        )}
      </div>

      {/* Chaves: Enviar cortesia + Consultar chave */}
      <div className="admin-plano-form-row">
        <div className="admin-section-card">
          <h3>
            <KeyRound size={18} color="#a78bfa" /> Enviar chave grátis (Cortesia)
          </h3>
          <p className="bandeira-size-hint" style={{ margin: 0 }}>
            Gera uma chave única e envia para o e-mail do cliente. Ele acessa <strong>/solicitar-molde</strong> e
            escolhe o modelo, tamanho, gomos e bainha sem pagar.
          </p>
          <label className="auth-field" style={{ marginTop: 4 }}>
            <span>E-mail do cliente</span>
            <input
              type="email"
              style={inputStyle}
              value={chaveEmail}
              onChange={(e) => setChaveEmail(e.target.value)}
              placeholder="cliente@email.com"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void enviarChave();
              }}
            />
          </label>
          {chaveErr && <p className="mold-import-error" style={{ margin: 0 }}>{chaveErr}</p>}
          {chaveMsg && <p style={{ color: '#48bb78', fontSize: '13px', margin: 0, fontWeight: 600 }}>✅ {chaveMsg}</p>}
          <div>
            <button
              type="button"
              onClick={() => void enviarChave()}
              disabled={chaveBusy}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                background: '#7c3aed',
                color: '#fff',
                border: 'none',
                borderRadius: '8px',
                padding: '10px 16px',
                fontSize: '13.5px',
                fontWeight: 600,
                cursor: chaveBusy ? 'default' : 'pointer',
              }}
            >
              {chaveBusy ? <Loader2 size={15} className="mold-import-spinner" /> : <KeyRound size={15} />}
              Gerar e enviar chave
            </button>
          </div>
        </div>

        <div className="admin-section-card">
          <h3>
            <Search size={18} color="#38bdf8" /> Consultar uma chave
          </h3>
          <p className="bandeira-size-hint" style={{ margin: 0 }}>
            Digite a chave do cliente para conferir se já foi paga, se o molde foi entregue e ver todas as medidas.
          </p>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: 4 }}>
            <input
              type="text"
              style={{ ...inputStyle, flex: '1 1 180px', textTransform: 'uppercase', letterSpacing: '1.5px', fontWeight: 600 }}
              value={consultaChave}
              onChange={(e) => {
                setConsultaChave(e.target.value.toUpperCase());
                setConsultaErr(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void consultarChave();
              }}
              placeholder="CHAVE DO CLIENTE"
            />
            <button
              type="button"
              onClick={() => void consultarChave()}
              disabled={consultaBusy}
              className="mold-save-button"
            >
              {consultaBusy ? <Loader2 size={15} className="mold-import-spinner" /> : <Search size={15} />}
              Consultar
            </button>
          </div>

          {consultaErr && <p className="mold-import-error" style={{ margin: 0 }}>{consultaErr}</p>}

          {consultaRes && (
            <div style={{ background: '#0b0f18', border: '1px solid #23304d', borderRadius: '10px', padding: '14px' }}>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '4px 10px',
                  borderRadius: '999px',
                  fontSize: '12px',
                  fontWeight: 700,
                  marginBottom: '10px',
                  background: consultaRes.entregue ? 'rgba(72,187,120,0.15)' : 'rgba(236,201,75,0.15)',
                  color: consultaRes.entregue ? '#48bb78' : '#ecc94b',
                }}
              >
                {consultaRes.entregue ? <PackageCheck size={14} /> : <Clock size={14} />}
                {consultaRes.entregue
                  ? 'Molde ENTREGUE'
                  : consultaRes.status === 'pago'
                  ? 'Pago — ainda NÃO entregue'
                  : 'Aguardando pagamento'}
              </div>
              <div style={{ fontSize: '13px', color: '#cbd5e0', lineHeight: 1.75 }}>
                <div>
                  Molde: <strong style={{ color: '#f7fafc' }}>{consultaRes.modelo_nome || '(a definir)'}</strong>
                  {consultaRes.categoria ? ` (${consultaRes.categoria})` : ''}
                </div>
                <div>
                  Medidas: <strong>{consultaRes.tamanho_cm > 0 ? `${consultaRes.tamanho_cm} cm` : '—'}</strong> ·
                  Gomos: <strong>{consultaRes.gomos || '—'}</strong> · Bainha:{' '}
                  <strong>{consultaRes.bainha_cm} cm</strong>
                </div>
                <div>
                  Cliente: <strong>{consultaRes.email}</strong> · Valor:{' '}
                  <strong>{formatMoeda(consultaRes.valor)}</strong>
                </div>
                {consultaRes.entregue_at && (
                  <div>
                    Entregue em: <strong>{new Date(consultaRes.entregue_at).toLocaleString('pt-BR')}</strong>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Histórico detalhado de pedidos sob encomenda */}
      <div className="admin-section-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <h3>Pedidos recentes sob encomenda</h3>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {(['todos', 'entregue', 'pago', 'aguardando_pagamento'] as const).map((st) => (
              <button
                key={st}
                type="button"
                className="mold-secondary-button"
                style={
                  filtroStatus === st
                    ? { background: 'rgba(56,189,248,0.2)', borderColor: 'rgba(56,189,248,0.5)', color: '#f8fafc' }
                    : undefined
                }
                onClick={() => setFiltroStatus(st)}
              >
                {st === 'todos'
                  ? 'Todos'
                  : st === 'entregue'
                  ? 'Entregues'
                  : st === 'pago'
                  ? 'Pagos'
                  : 'Aguardando'}
              </button>
            ))}
            <button
              type="button"
              className="mold-secondary-button"
              onClick={() => void reloadPedidos()}
              disabled={loadingPedidos}
              title="Atualizar pedidos"
            >
              <RefreshCw size={14} className={loadingPedidos ? 'mold-import-spinner' : undefined} />
            </button>
          </div>
        </div>

        {pedidosFiltrados.length === 0 ? (
          <p className="bandeira-size-hint" style={{ margin: 0 }}>
            Nenhum pedido encontrado neste filtro.
          </p>
        ) : (
          <div className="table-scroll">
            <table className="rifa-compradores-table">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Modelo / Medidas</th>
                  <th>Valor</th>
                  <th>Status</th>
                  <th>Chave</th>
                </tr>
              </thead>
              <tbody>
                {pedidosFiltrados.slice(0, 30).map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div style={{ fontSize: 13 }}>{p.email}</div>
                      {p.created_at && (
                        <small style={{ color: '#64748b' }}>
                          {new Date(p.created_at).toLocaleDateString('pt-BR')}
                        </small>
                      )}
                    </td>
                    <td>
                      <div>{p.modelo_nome || '(a definir)'}</div>
                      <small style={{ color: '#94a3b8' }}>
                        {Number(p.tamanho_cm) > 0 ? `${p.tamanho_cm} cm · ${p.gomos} gomos` : 'Aguardando definição'}
                      </small>
                    </td>
                    <td>{Number(p.valor) > 0 ? formatMoeda(Number(p.valor)) : 'Cortesia'}</td>
                    <td>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          padding: '3px 8px',
                          borderRadius: 999,
                          background:
                            p.status === 'entregue'
                              ? 'rgba(72,187,120,0.16)'
                              : p.status === 'pago'
                              ? 'rgba(251,191,36,0.16)'
                              : 'rgba(148,163,184,0.14)',
                          color:
                            p.status === 'entregue'
                              ? '#4ade80'
                              : p.status === 'pago'
                              ? '#fbbf24'
                              : '#94a3b8',
                        }}
                      >
                        {p.status === 'entregue' ? 'Entregue' : p.status === 'pago' ? 'Pago' : 'Aguardando'}
                      </span>
                    </td>
                    <td>
                      {p.chave_unica ? (
                        <button
                          type="button"
                          className="mold-secondary-button"
                          style={{ padding: '4px 8px', fontSize: 12 }}
                          onClick={() => void consultarChave(p.chave_unica ?? undefined)}
                          title="Consultar detalhes desta chave"
                        >
                          {p.chave_unica}
                        </button>
                      ) : (
                        <span style={{ color: '#64748b', fontSize: 12 }}>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <div className="bandeira-workspace">
      <div className="admin-plano-shell">{content}</div>
    </div>
  );
}
