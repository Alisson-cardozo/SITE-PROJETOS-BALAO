import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Coins,
  CreditCard,
  DollarSign,
  Download,
  Flag,
  Hammer,
  Loader2,
  Mail,
  Printer,
  RefreshCw,
  Search,
  ShoppingBag,
  TrendingUp,
  UserCheck,
  UserX,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { AdminDashboardData, UserDispatchInfo, UserUsageStats } from '../types';

function UsageCell({ stats }: { stats?: UserUsageStats | null }) {
  if (!stats || stats.total_acoes <= 0) {
    return <span style={{ fontSize: '12px', color: '#64748b' }}>Sem uso ainda</span>;
  }

  const hasMoldes = stats.moldes_baixados > 0 || stats.moldes_enviados_email > 0 || stats.moldes_criados > 0;
  const hasBandeiras = stats.bandeiras_criadas > 0 || stats.bandeiras_baixadas > 0 || stats.bandeiras_enviadas_email > 0;
  const lantCriadas = stats.lanternagem_criadas ?? 0;
  const lantBaix = stats.lanternagem_baixadas ?? 0;
  const lantEmail = stats.lanternagem_enviadas_email ?? 0;
  const hasLanternagem = lantCriadas > 0 || lantBaix > 0 || lantEmail > 0;
  const outrosBaix = stats.paineis_baixados + stats.outros_baixados;
  const outrosEmail = stats.paineis_enviados_email + stats.outros_enviados_email;
  const hasOutros = outrosBaix > 0 || outrosEmail > 0 || stats.outros_criados > 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontSize: '11.5px', lineHeight: 1.35 }}>
      {hasMoldes && (
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '5px',
            padding: '3px 7px',
            borderRadius: '6px',
            background: 'rgba(139, 92, 246, 0.14)',
            border: '1px solid rgba(139, 92, 246, 0.3)',
            color: '#ddd6fe',
          }}
          title="Moldes criados/salvos, baixados/impressos (PDF) e enviados por e-mail"
        >
          <strong style={{ color: '#c4b5fd' }}>Moldes:</strong>
          <span>{stats.moldes_baixados} imp/baix</span>
          <span>·</span>
          <span>{stats.moldes_enviados_email} e-mail</span>
          {stats.moldes_criados > 0 && (
            <>
              <span>·</span>
              <span style={{ color: '#a78bfa' }}>{stats.moldes_criados} salvos</span>
            </>
          )}
        </div>
      )}
      {hasBandeiras && (
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '5px',
            padding: '3px 7px',
            borderRadius: '6px',
            background: 'rgba(16, 185, 129, 0.13)',
            border: '1px solid rgba(16, 185, 129, 0.3)',
            color: '#a7f3d0',
          }}
          title="Bandeiras feitas/salvas, baixadas (PDF/PNG) e enviadas por e-mail"
        >
          <strong style={{ color: '#6ee7b7' }}>Bandeiras:</strong>
          <span>{stats.bandeiras_criadas} feitas</span>
          <span>·</span>
          <span>{stats.bandeiras_baixadas} baix</span>
          <span>·</span>
          <span>{stats.bandeiras_enviadas_email} e-mail</span>
        </div>
      )}
      {hasLanternagem && (
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '5px',
            padding: '3px 7px',
            borderRadius: '6px',
            background: 'rgba(245, 158, 11, 0.14)',
            border: '1px solid rgba(245, 158, 11, 0.32)',
            color: '#fde68a',
          }}
          title="Lanternagem de Bojo: salvas, baixadas e enviadas por e-mail"
        >
          <strong style={{ color: '#fbbf24' }}>Lanternagem:</strong>
          <span>{lantCriadas} salvas</span>
          {lantBaix > 0 && (
            <>
              <span>·</span>
              <span>{lantBaix} baix</span>
            </>
          )}
          {lantEmail > 0 && (
            <>
              <span>·</span>
              <span>{lantEmail} e-mail</span>
            </>
          )}
        </div>
      )}
      {hasOutros && (
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '5px',
            padding: '3px 7px',
            borderRadius: '6px',
            background: 'rgba(56, 189, 248, 0.12)',
            border: '1px solid rgba(56, 189, 248, 0.28)',
            color: '#bae6fd',
          }}
          title="Painéis, Gaiolas/Pratos, Biscoito e Pipa"
        >
          <strong style={{ color: '#7dd3fc' }}>Painéis/Outros:</strong>
          <span>{outrosBaix} baix</span>
          {outrosEmail > 0 && (
            <>
              <span>·</span>
              <span>{outrosEmail} e-mail</span>
            </>
          )}
          {stats.outros_criados > 0 && (
            <>
              <span>·</span>
              <span>{stats.outros_criados} salvos</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function DispatchCell({ info }: { info?: UserDispatchInfo | null }) {
  if (!info || info.total_envios <= 0) {
    return <span style={{ fontSize: '12px', color: '#64748b' }}>Nenhum envio</span>;
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
        {info.last_sent_email && (
          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              padding: '2px 7px',
              borderRadius: '999px',
              background: 'rgba(56, 189, 248, 0.16)',
              border: '1px solid rgba(56, 189, 248, 0.35)',
              color: '#7dd3fc',
            }}
          >
            ✉ E-mail
          </span>
        )}
        {info.last_sent_popup && (
          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              padding: '2px 7px',
              borderRadius: '999px',
              background: 'rgba(34, 197, 94, 0.16)',
              border: '1px solid rgba(34, 197, 94, 0.35)',
              color: '#86efac',
            }}
            title={info.last_popup_viewed ? 'Pop-up visualizado pelo cliente' : 'Pop-up enviado'}
          >
            🔔 Pop-up{info.last_popup_viewed ? ' ✓' : ''}
          </span>
        )}
        {info.last_has_discount ? (
          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 700,
              padding: '2px 7px',
              borderRadius: '999px',
              background: 'rgba(234, 179, 8, 0.18)',
              border: '1px solid rgba(234, 179, 8, 0.45)',
              color: '#fde047',
            }}
          >
            🎁 Com desconto{info.last_cupom_percentual ? ` (${info.last_cupom_percentual}% · ${info.last_cupom_codigo})` : ''}
          </span>
        ) : (
          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 600,
              padding: '2px 7px',
              borderRadius: '999px',
              background: 'rgba(148, 163, 184, 0.14)',
              border: '1px solid rgba(148, 163, 184, 0.3)',
              color: '#cbd5e1',
            }}
          >
            Sem desconto
          </span>
        )}
      </div>
      <span style={{ fontSize: '11px', color: '#94a3b8' }}>
        {formatDataHora(info.last_sent_at)}
        {info.total_envios > 1 ? ` · ${info.total_envios} envio(s)` : ''}
      </span>
    </div>
  );
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
}

function formatDataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) return iso;
  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

function getStatusBadge(status: string, hasPendingPayment?: boolean) {
  if (status === 'avulso') {
    return { label: 'Avulso', bg: 'rgba(139, 92, 246, 0.16)', color: '#d8b4fe', border: 'rgba(139, 92, 246, 0.4)' };
  }
  if (status === 'active') {
    return { label: 'Ativo', bg: 'rgba(72, 187, 120, 0.16)', color: '#68d391', border: 'rgba(72, 187, 120, 0.4)' };
  }
  if (status === 'expired') {
    return { label: 'Expirado', bg: 'rgba(237, 137, 54, 0.16)', color: '#fbd38d', border: 'rgba(237, 137, 54, 0.4)' };
  }
  if (status === 'blocked') {
    return { label: 'Bloqueado', bg: 'rgba(245, 101, 101, 0.16)', color: '#feb2b2', border: 'rgba(245, 101, 101, 0.4)' };
  }
  if (hasPendingPayment) {
    return { label: 'Gerou Pix s/ pagar', bg: 'rgba(236, 201, 75, 0.16)', color: '#faf089', border: 'rgba(236, 201, 75, 0.4)' };
  }
  return { label: 'Sem pagamento', bg: 'rgba(148, 163, 184, 0.15)', color: '#cbd5e1', border: 'rgba(148, 163, 184, 0.35)' };
}

export function AdminDashboardPage() {
  const { token } = useAuth();
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [buyerSearch, setBuyerSearch] = useState('');
  const [buyerTypeFilter, setBuyerTypeFilter] = useState<string>('all');
  const [nonBuyerSearch, setNonBuyerSearch] = useState('');
  const [nonBuyerFilter, setNonBuyerFilter] = useState<string>('all');
  const [syncingGmail, setSyncingGmail] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.adminDashboard(token);
      setData(res.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar o dashboard.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSyncUsageGmail = async () => {
    if (!token || syncingGmail) return;
    setSyncingGmail(true);
    setSyncMsg(null);
    try {
      const res = await api.adminSyncUsageGmail(token);
      const d = res.data;
      setSyncMsg(
        `Gmail sincronizado: ${d.imported} envio(s) novo(s) importado(s) (${d.matched_system_emails} e-mails do sistema analisados).`
      );
      await load();
    } catch (err) {
      setSyncMsg(err instanceof ApiError ? err.message : 'Não foi possível sincronizar o histórico do Gmail.');
    } finally {
      setSyncingGmail(false);
    }
  };

  const buyersFiltered = useMemo(() => {
    if (!data) return [];
    const q = buyerSearch.trim().toLowerCase();
    return data.comprando.filter((b) => {
      if (q && !b.name.toLowerCase().includes(q) && !b.email.toLowerCase().includes(q)) return false;
      if (buyerTypeFilter !== 'all' && !b.tipos.includes(buyerTypeFilter)) return false;
      return true;
    });
  }, [data, buyerSearch, buyerTypeFilter]);

  const nonBuyersFiltered = useMemo(() => {
    if (!data) return [];
    const q = nonBuyerSearch.trim().toLowerCase();
    return data.nao_comprando.filter((u) => {
      if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q)) return false;
      if (nonBuyerFilter === 'gerou_pix') return u.has_pending_payment;
      if (nonBuyerFilter === 'sem_tentativa') return !u.has_pending_payment;
      return true;
    });
  }, [data, nonBuyerSearch, nonBuyerFilter]);

  const r = data?.resumo;

  return (
    <div className="bandeira-workspace admin-users-page" style={{ padding: '24px' }}>
      <div
        className="bandeira-main-panel admin-users-panel"
        style={{
          width: '100%',
          maxWidth: '100%',
          margin: '0 auto',
          background: '#111622',
          border: '1px solid #1f293d',
          borderRadius: '14px',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '22px',
        }}
      >
        {/* Header */}
        <div
          className="bandeira-panel-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            borderBottom: '1px solid #1f293d',
            paddingBottom: '16px',
            marginBottom: 0,
          }}
        >
          <div>
            <h2 style={{ fontSize: '24px', fontWeight: 700, color: '#f7fafc', margin: 0 }}>
              Dashboard Financeiro e de Clientes
            </h2>
            <p style={{ color: '#94a3b8', margin: '4px 0 0 0', fontSize: '14px' }}>
              Acompanhe faturamento de planos, créditos, moldes avulsos, loja e quem está comprando ou não.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '7px',
              padding: '9px 14px',
              borderRadius: '8px',
              border: '1px solid #2b3a55',
              background: '#161e2e',
              color: '#e2e8f0',
              fontSize: '13px',
              fontWeight: 600,
              cursor: loading ? 'default' : 'pointer',
            }}
          >
            {loading ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
            Atualizar
          </button>
        </div>

        {error && (
          <div style={{ padding: '12px 14px', borderRadius: '8px', background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '13.5px' }}>
            {error}
          </div>
        )}

        {loading && !data ? (
          <div style={{ padding: '48px 16px', textAlign: 'center', color: '#94a3b8' }}>
            <Loader2 size={24} className="spin" style={{ marginBottom: '10px' }} />
            <div>Carregando resumo financeiro...</div>
          </div>
        ) : r ? (
          <>
            {/* Relatório Total de Produção e Uso dos Usuários no Topo */}
            {r.uso_sistema && (
              <section
                style={{
                  background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(17, 24, 39, 0.95) 100%)',
                  border: '1px solid #26354f',
                  borderRadius: '12px',
                  padding: '16px 18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 9,
                        background: 'rgba(139, 92, 246, 0.16)',
                        border: '1px solid rgba(139, 92, 246, 0.4)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <BarChart3 size={18} color="#c084fc" />
                    </span>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#f8fafc' }}>
                        Relatório Total de Produção no Sistema (Usuários)
                      </h3>
                      <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#94a3b8' }}>
                        Envios por e-mail incluem histórico do Gmail + novos envios. Downloads/impressões no navegador são contabilizados em tempo real a partir de 20/12/2026.
                      </p>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '12px',
                        fontWeight: 700,
                        color: '#bae6fd',
                        background: 'rgba(14, 165, 233, 0.14)',
                        border: '1px solid rgba(56, 189, 248, 0.35)',
                        padding: '4px 10px',
                        borderRadius: '999px',
                      }}
                    >
                      {r.uso_sistema.usuarios_com_uso} cliente(s) com produção
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSyncUsageGmail()}
                      disabled={syncingGmail}
                      title="Sincroniza os envios históricos de moldes, bandeiras e painéis da caixa de Enviados do Gmail"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '6px 11px',
                        borderRadius: '8px',
                        border: '1px solid rgba(56, 189, 248, 0.45)',
                        background: 'rgba(14, 165, 233, 0.14)',
                        color: '#bae6fd',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: syncingGmail ? 'default' : 'pointer',
                      }}
                    >
                      {syncingGmail ? <Loader2 size={13} className="spin" /> : <Mail size={13} />}
                      {syncingGmail ? 'Sincronizando Gmail...' : 'Sincronizar e-mails do Gmail'}
                    </button>
                  </div>
                </div>
                {syncMsg && (
                  <div
                    style={{
                      padding: '8px 12px',
                      borderRadius: '8px',
                      background: 'rgba(16, 185, 129, 0.12)',
                      border: '1px solid rgba(52, 211, 153, 0.35)',
                      color: '#a7f3d0',
                      fontSize: '12.5px',
                    }}
                  >
                    {syncMsg}
                  </div>
                )}

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                    gap: '12px',
                  }}
                >
                  <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #2e1065 0%, #4c1d95 100%)', border: '1px solid rgba(167, 139, 250, 0.3)' }}>
                    <div className="admin-stat-info">
                      <span className="admin-stat-label" style={{ color: '#ede9fe' }}>Moldes (E-mail · Baixados · Salvos)</span>
                      <h3 className="admin-stat-value">
                        {r.uso_sistema.moldes_enviados_email}{' '}
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#ddd6fe' }}>e-mail</span>
                      </h3>
                      <span className="admin-stat-sub" style={{ color: '#ddd6fe' }}>
                        <strong>{r.uso_sistema.moldes_baixados}</strong> baix./imp. · <strong>{r.uso_sistema.moldes_criados}</strong> salvos
                      </span>
                    </div>
                    <div className="admin-stat-icon"><Printer size={22} color="#ddd6fe" /></div>
                  </div>

                  <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #064e3b 0%, #047857 100%)', border: '1px solid rgba(52, 211, 153, 0.3)' }}>
                    <div className="admin-stat-info">
                      <span className="admin-stat-label" style={{ color: '#d1fae5' }}>Bandeiras (E-mail · Baixadas · Feitas)</span>
                      <h3 className="admin-stat-value">
                        {r.uso_sistema.bandeiras_enviadas_email}{' '}
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#a7f3d0' }}>por e-mail</span>
                      </h3>
                      <span className="admin-stat-sub" style={{ color: '#a7f3d0' }}>
                        <strong>{r.uso_sistema.bandeiras_baixadas}</strong> baixadas · <strong>{r.uso_sistema.bandeiras_criadas}</strong> salvas
                      </span>
                    </div>
                    <div className="admin-stat-icon"><Flag size={22} color="#a7f3d0" /></div>
                  </div>

                  <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #78350f 0%, #92400e 100%)', border: '1px solid rgba(251, 191, 36, 0.35)' }}>
                    <div className="admin-stat-info">
                      <span className="admin-stat-label" style={{ color: '#fef3c7' }}>Lanternagem de Bojo</span>
                      <h3 className="admin-stat-value">
                        {r.uso_sistema.lanternagem_criadas ?? 0}{' '}
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#fde68a' }}>salvas</span>
                      </h3>
                      <span className="admin-stat-sub" style={{ color: '#fde68a' }}>
                        <strong>{r.uso_sistema.lanternagem_baixadas ?? 0}</strong> baixadas · <strong>{r.uso_sistema.lanternagem_enviadas_email ?? 0}</strong> por e-mail
                      </span>
                    </div>
                    <div className="admin-stat-icon"><Hammer size={22} color="#fde68a" /></div>
                  </div>

                  <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #0c4a6e 0%, #0369a1 100%)', border: '1px solid rgba(56, 189, 248, 0.3)' }}>
                    <div className="admin-stat-info">
                      <span className="admin-stat-label" style={{ color: '#e0f2fe' }}>Total Enviados por E-mail</span>
                      <h3 className="admin-stat-value">{r.uso_sistema.total_enviados_email}</h3>
                      <span className="admin-stat-sub" style={{ color: '#bae6fd' }}>
                        Moldes: <strong>{r.uso_sistema.moldes_enviados_email}</strong> · Band.: <strong>{r.uso_sistema.bandeiras_enviadas_email}</strong> · Painéis: <strong>{r.uso_sistema.paineis_enviados_email}</strong>
                      </span>
                    </div>
                    <div className="admin-stat-icon"><Mail size={22} color="#bae6fd" /></div>
                  </div>

                  <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)', border: '1px solid #334155' }}>
                    <div className="admin-stat-info">
                      <span className="admin-stat-label" style={{ color: '#cbd5e1' }}>Total Geral (Salvos + Baixados)</span>
                      <h3 className="admin-stat-value" style={{ color: '#38bdf8' }}>
                        {r.uso_sistema.total_criados}{' '}
                        <span style={{ fontSize: '13px', fontWeight: 600, color: '#94a3b8' }}>salvos · {r.uso_sistema.total_baixados} baix.</span>
                      </h3>
                      <span className="admin-stat-sub" style={{ color: '#94a3b8' }}>
                        Gaiolas/Pratos: <strong>{r.uso_sistema.gaiola_prato_criados ?? r.uso_sistema.outros_criados}</strong> · Painéis: <strong>{r.uso_sistema.paineis_baixados}</strong> baix. / <strong>{r.uso_sistema.paineis_enviados_email}</strong> e-mail
                      </span>
                    </div>
                    <div className="admin-stat-icon"><Download size={22} color="#38bdf8" /></div>
                  </div>
                </div>
              </section>
            )}

            {/* Cards financeiros principais */}
            <div className="admin-stats-grid">
              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #134e4a 0%, #166534 100%)', border: 'none' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#bbf7d0' }}>Faturamento Total (Mês)</span>
                  <h3 className="admin-stat-value">{formatCurrency(r.faturamento_mes)}</h3>
                  <span className="admin-stat-sub" style={{ color: '#86efac' }}>
                    Geral acumulado: <strong>{formatCurrency(r.faturamento_total)}</strong>
                  </span>
                </div>
                <div className="admin-stat-icon"><TrendingUp size={22} color="#86efac" /></div>
              </div>

              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)', border: 'none' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#dbeafe' }}>Vendas de Planos / Acessos</span>
                  <h3 className="admin-stat-value">{formatCurrency(r.planos_mes)}</h3>
                  <span className="admin-stat-sub" style={{ color: '#bfdbfe' }}>
                    Total: {formatCurrency(r.planos_total)} · {r.planos_qtd_total} venda(s)
                  </span>
                </div>
                <div className="admin-stat-icon"><CreditCard size={22} color="#bfdbfe" /></div>
              </div>

              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #78350f 0%, #b45309 100%)', border: 'none' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#fef3c7' }}>Vendas de Créditos</span>
                  <h3 className="admin-stat-value">{formatCurrency(r.creditos_mes)}</h3>
                  <span className="admin-stat-sub" style={{ color: '#fde68a' }}>
                    Total: {formatCurrency(r.creditos_total)} · {r.creditos_unidades_total} créd. ({r.creditos_pacotes_total} pct)
                  </span>
                </div>
                <div className="admin-stat-icon"><Coins size={22} color="#fde68a" /></div>
              </div>

              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #3b0764 0%, #6b21a8 100%)', border: 'none' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#f3e8ff' }}>Moldes Avulsos (Encomenda)</span>
                  <h3 className="admin-stat-value">{formatCurrency(r.moldes_mes)}</h3>
                  <span className="admin-stat-sub" style={{ color: '#e9d5ff' }}>
                    Total: {formatCurrency(r.moldes_total)} · {r.moldes_qtd_total} molde(s) pago(s)
                  </span>
                </div>
                <div className="admin-stat-icon"><Hammer size={22} color="#e9d5ff" /></div>
              </div>

              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #0f172a 0%, #1e293b 100%)', border: '1px solid #334155' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#bae6fd' }}>Loja / Produtos Avulsos</span>
                  <h3 className="admin-stat-value">{formatCurrency(r.loja_mes)}</h3>
                  <span className="admin-stat-sub" style={{ color: '#7dd3fc' }}>
                    Total: {formatCurrency(r.loja_total)} · {r.loja_qtd_total} venda(s)
                  </span>
                </div>
                <div className="admin-stat-icon"><ShoppingBag size={22} color="#38bdf8" /></div>
              </div>

              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #1e1b4b 0%, #312e81 100%)', border: 'none' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#e0e7ff' }}>Prestadores (Taxa Mensal)</span>
                  <h3 className="admin-stat-value">{formatCurrency(r.prestadores_mes ?? 0)}</h3>
                  <span className="admin-stat-sub" style={{ color: '#c7d2fe' }}>
                    Total: {formatCurrency(r.prestadores_total ?? 0)} · {r.prestadores_qtd_total ?? 0} ativação(ões)
                  </span>
                </div>
                <div className="admin-stat-icon"><CheckCircle2 size={22} color="#a5b4fc" /></div>
              </div>

              <div className="admin-stat-card">
                <div className="admin-stat-info">
                  <span className="admin-stat-label">Conversão de Clientes</span>
                  <h3 className="admin-stat-value" style={{ color: '#48bb78' }}>
                    {r.clientes_comprando} <span style={{ fontSize: '14px', color: '#94a3b8', fontWeight: 500 }}>/ {r.clientes_total} cad.</span>
                  </h3>
                  <span className="admin-stat-sub" style={{ color: '#cbd5e1' }}>
                    {r.clientes_ativos} ativo(s) · {r.clientes_nao_comprando} sem compra
                  </span>
                </div>
                <div className="admin-stat-icon" style={{ background: 'rgba(72,187,120,0.12)' }}>
                  <DollarSign size={22} color="#48bb78" />
                </div>
              </div>
            </div>

            {/* Clientes que estão comprando */}
            <section
              style={{
                background: '#0b0f18',
                border: '1px solid #1e293b',
                borderRadius: '12px',
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ width: 34, height: 34, borderRadius: 9, background: 'rgba(72, 187, 120, 0.14)', border: '1px solid rgba(72, 187, 120, 0.35)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <UserCheck size={18} color="#48bb78" />
                  </span>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '17px', color: '#f8fafc' }}>
                      Clientes que estão comprando ({buyersFiltered.length})
                    </h3>
                    <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#94a3b8' }}>
                      Compradores com pagamento aprovado em planos, pacotes de créditos, moldes avulsos ou loja.
                    </p>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', flex: '1 1 320px', justifyContent: 'flex-end' }}>
                  <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: '280px' }}>
                    <Search size={15} color="#718096" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      value={buyerSearch}
                      onChange={(e) => setBuyerSearch(e.target.value)}
                      placeholder="Buscar comprador..."
                      style={{ width: '100%', padding: '8px 10px 8px 32px', background: '#111622', border: '1px solid #2d3748', borderRadius: '7px', color: '#f8fafc', fontSize: '13px', outline: 'none' }}
                    />
                  </div>
                  <select
                    value={buyerTypeFilter}
                    onChange={(e) => setBuyerTypeFilter(e.target.value)}
                    style={{ padding: '8px 10px', background: '#111622', border: '1px solid #2d3748', borderRadius: '7px', color: '#f8fafc', fontSize: '13px', outline: 'none' }}
                  >
                    <option value="all">Todos os tipos</option>
                    <option value="Plano">Planos</option>
                    <option value="Créditos">Créditos</option>
                    <option value="Molde Avulso">Moldes Avulsos</option>
                    <option value="Loja">Loja</option>
                  </select>
                </div>
              </div>

              {buyersFiltered.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '13.5px' }}>
                  Nenhum comprador encontrado com esse filtro.
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: '760px' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #1e293b', color: '#94a3b8', textAlign: 'left' }}>
                        <th style={{ padding: '10px 8px' }}>Cliente</th>
                        <th style={{ padding: '10px 8px' }}>Status</th>
                        <th style={{ padding: '10px 8px' }}>O que comprou</th>
                        <th style={{ padding: '10px 8px' }}>Planos</th>
                        <th style={{ padding: '10px 8px' }}>Créditos</th>
                        <th style={{ padding: '10px 8px' }}>Molde Avulso</th>
                        <th style={{ padding: '10px 8px' }}>Total Gasto</th>
                        <th style={{ padding: '10px 8px' }}>Última Compra</th>
                        <th style={{ padding: '10px 8px' }}>Produção / Uso</th>
                        <th style={{ padding: '10px 8px' }}>Disparos / Envios</th>
                      </tr>
                    </thead>
                    <tbody>
                      {buyersFiltered.map((b, idx) => {
                        const st = getStatusBadge(b.status);
                        return (
                          <tr key={`${b.email}-${idx}`} style={{ borderBottom: '1px solid #161f30', color: '#e2e8f0' }}>
                            <td style={{ padding: '10px 8px' }}>
                              <div style={{ fontWeight: 700, color: '#f8fafc' }}>{b.name}</div>
                              <div style={{ fontSize: '12px', color: '#94a3b8' }}>{b.email}</div>
                            </td>
                            <td style={{ padding: '10px 8px' }}>
                              <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: '999px', fontSize: '11.5px', fontWeight: 700, background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                                {st.label}
                              </span>
                            </td>
                            <td style={{ padding: '10px 8px' }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                                {b.tipos.map((t) => (
                                  <span key={t} style={{ fontSize: '11px', fontWeight: 600, padding: '2px 7px', borderRadius: '6px', background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.3)', color: '#bae6fd' }}>
                                    {t}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td style={{ padding: '10px 8px', color: b.planos_valor > 0 ? '#93c5fd' : '#64748b' }}>
                              {formatCurrency(b.planos_valor)}
                            </td>
                            <td style={{ padding: '10px 8px', color: b.creditos_valor > 0 ? '#fcd34d' : '#64748b' }}>
                              {formatCurrency(b.creditos_valor)}
                            </td>
                            <td style={{ padding: '10px 8px', color: b.moldes_valor > 0 ? '#d8b4fe' : '#64748b' }}>
                              {formatCurrency(b.moldes_valor)}
                            </td>
                            <td style={{ padding: '10px 8px', fontWeight: 800, color: '#4ade80' }}>
                              {formatCurrency(b.total_gasto)}
                              <div style={{ fontSize: '11px', color: '#94a3b8', fontWeight: 500 }}>{b.total_compras} compra(s)</div>
                            </td>
                            <td style={{ padding: '10px 8px', color: '#cbd5e1', fontSize: '12px' }}>
                              {formatDataHora(b.ultima_compra_at)}
                            </td>
                            <td style={{ padding: '10px 8px', minWidth: '215px' }}>
                              <UsageCell stats={b.usage_stats} />
                            </td>
                            <td style={{ padding: '10px 8px', minWidth: '190px' }}>
                              <DispatchCell info={b.dispatch_info} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Clientes que NÃO estão comprando */}
            <section
              style={{
                background: '#0b0f18',
                border: '1px solid #1e293b',
                borderRadius: '12px',
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '14px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ width: 34, height: 34, borderRadius: 9, background: 'rgba(245, 158, 11, 0.14)', border: '1px solid rgba(245, 158, 11, 0.35)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                    <UserX size={18} color="#fbbf24" />
                  </span>
                  <div>
                    <h3 style={{ margin: 0, fontSize: '17px', color: '#f8fafc' }}>
                      Clientes que não estão comprando ({nonBuyersFiltered.length})
                    </h3>
                    <p style={{ margin: '2px 0 0', fontSize: '12.5px', color: '#94a3b8' }}>
                      Usuários cadastrados sem nenhuma compra paga confirmada (ideal para acompanhar quem gerou Pix e desistiu).
                    </p>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', flex: '1 1 320px', justifyContent: 'flex-end' }}>
                  <div style={{ position: 'relative', flex: '1 1 200px', maxWidth: '280px' }}>
                    <Search size={15} color="#718096" style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)' }} />
                    <input
                      type="text"
                      value={nonBuyerSearch}
                      onChange={(e) => setNonBuyerSearch(e.target.value)}
                      placeholder="Buscar cliente sem compra..."
                      style={{ width: '100%', padding: '8px 10px 8px 32px', background: '#111622', border: '1px solid #2d3748', borderRadius: '7px', color: '#f8fafc', fontSize: '13px', outline: 'none' }}
                    />
                  </div>
                  <select
                    value={nonBuyerFilter}
                    onChange={(e) => setNonBuyerFilter(e.target.value)}
                    style={{ padding: '8px 10px', background: '#111622', border: '1px solid #2d3748', borderRadius: '7px', color: '#f8fafc', fontSize: '13px', outline: 'none' }}
                  >
                    <option value="all">Todos</option>
                    <option value="gerou_pix">Gerou Pix e não pagou</option>
                    <option value="sem_tentativa">Nunca tentou pagar</option>
                  </select>
                </div>
              </div>

              {nonBuyersFiltered.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '13.5px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
                  <CheckCircle2 size={16} color="#48bb78" /> Todos os clientes filtrados já possuem compras confirmadas!
                </div>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: '680px' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid #1e293b', color: '#94a3b8', textAlign: 'left' }}>
                        <th style={{ padding: '10px 8px' }}>Cliente</th>
                        <th style={{ padding: '10px 8px' }}>Situação</th>
                        <th style={{ padding: '10px 8px' }}>E-mail</th>
                        <th style={{ padding: '10px 8px' }}>Cadastro</th>
                        <th style={{ padding: '10px 8px' }}>Última atividade</th>
                        <th style={{ padding: '10px 8px' }}>Produção / Uso</th>
                        <th style={{ padding: '10px 8px' }}>Disparos / Envios</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nonBuyersFiltered.map((u) => {
                        const st = getStatusBadge(u.status, u.has_pending_payment);
                        return (
                          <tr key={u.user_id} style={{ borderBottom: '1px solid #161f30', color: '#e2e8f0' }}>
                            <td style={{ padding: '10px 8px' }}>
                              <div style={{ fontWeight: 700, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px' }}>
                                {u.name}
                                {u.is_online && (
                                  <span title="Online agora" style={{ width: 8, height: 8, borderRadius: '50%', background: '#48bb78', display: 'inline-block' }} />
                                )}
                              </div>
                              <div style={{ fontSize: '12px', color: '#94a3b8' }}>{u.email}</div>
                            </td>
                            <td style={{ padding: '10px 8px' }}>
                              <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: '999px', fontSize: '11.5px', fontWeight: 700, background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                                {st.label}
                              </span>
                            </td>
                            <td style={{ padding: '10px 8px', fontSize: '12px', color: u.email_verified ? '#68d391' : '#f6ad55' }}>
                              {u.email_verified ? 'Validado' : 'Não validado'}
                            </td>
                            <td style={{ padding: '10px 8px', fontSize: '12px', color: '#cbd5e1' }}>
                              {formatDataHora(u.created_at)}
                            </td>
                            <td style={{ padding: '10px 8px', fontSize: '12px', color: '#94a3b8' }}>
                              {formatDataHora(u.last_activity)}
                            </td>
                            <td style={{ padding: '10px 8px', minWidth: '215px' }}>
                              <UsageCell stats={u.usage_stats} />
                            </td>
                            <td style={{ padding: '10px 8px', minWidth: '190px' }}>
                              <DispatchCell info={u.dispatch_info} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}
