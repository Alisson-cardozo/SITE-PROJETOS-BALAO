import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Headphones,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type {
  AdminSupportTicketsData,
  SupportTicketDetail,
  SupportTicketStatus,
} from '../types';

function formatDataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) return iso;
  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

function statusMeta(status: SupportTicketStatus) {
  if (status === 'concluido') {
    return {
      label: 'Concluído',
      bg: 'rgba(34, 197, 94, 0.16)',
      color: '#4ade80',
      border: 'rgba(34, 197, 94, 0.45)',
    };
  }
  if (status === 'em_andamento') {
    return {
      label: 'Em andamento',
      bg: 'rgba(56, 189, 248, 0.16)',
      color: '#38bdf8',
      border: 'rgba(56, 189, 248, 0.45)',
    };
  }
  return {
    label: 'Na fila',
    bg: 'rgba(234, 179, 8, 0.16)',
    color: '#fde047',
    border: 'rgba(234, 179, 8, 0.45)',
  };
}

export function AdminSuportePage() {
  const { token } = useAuth();
  const [data, setData] = useState<AdminSupportTicketsData | null>(null);
  const [selected, setSelected] = useState<SupportTicketDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | SupportTicketStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [replyText, setReplyText] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.adminListSupportTickets(token);
      setData(res.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os chamados.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const openTicket = async (id: number) => {
    if (!token) return;
    setLoadingDetail(true);
    try {
      const res = await api.adminGetSupportTicket(id, token);
      setSelected(res.data);
      setData((prev) => {
        if (!prev) return prev;
        const wasUnread = prev.items.find((i) => i.id === id)?.unread_for_admin;
        return {
          ...prev,
          summary: {
            ...prev.summary,
            nao_lidos: wasUnread ? Math.max(0, prev.summary.nao_lidos - 1) : prev.summary.nao_lidos,
          },
          items: prev.items.map((i) => (i.id === id ? { ...i, unread_for_admin: false } : i)),
        };
      });
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível abrir o chamado.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleStatusChange = async (nextStatus: SupportTicketStatus) => {
    if (!token || !selected) return;
    setBusyAction(true);
    try {
      const res = await api.adminUpdateSupportTicketStatus(selected.id, nextStatus, token);
      setSelected(res.data);
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível alterar o status.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendReply = async (targetStatus: SupportTicketStatus) => {
    if (!token || !selected) return;
    if (replyText.trim().length < 2) {
      alert('Digite a resposta para o cliente.');
      return;
    }
    setBusyAction(true);
    try {
      const res = await api.adminReplySupportTicket(
        selected.id,
        { mensagem: replyText.trim(), status: targetStatus },
        token
      );
      setSelected(res.data);
      setReplyText('');
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível enviar a resposta.');
    } finally {
      setBusyAction(false);
    }
  };

  const filteredItems = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.items.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && t.categoria !== categoryFilter) return false;
      if (q) {
        const match =
          String(t.id).includes(q) ||
          t.assunto.toLowerCase().includes(q) ||
          (t.user_name ?? '').toLowerCase().includes(q) ||
          (t.user_email ?? '').toLowerCase().includes(q) ||
          t.categoria_label.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [data, statusFilter, categoryFilter, search]);

  const s = data?.summary;

  return (
    <div className="bandeira-workspace" style={{ padding: '24px' }}>
      <div style={{ width: '100%', maxWidth: '1320px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {/* Header */}
        <div
          style={{
            background: '#111622',
            border: '1px solid #1f293d',
            borderRadius: '14px',
            padding: '20px 24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: 42, height: 42, borderRadius: 11, background: 'rgba(56,189,248,0.14)', border: '1px solid rgba(56,189,248,0.35)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <Headphones size={22} color="#38bdf8" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 700, color: '#f8fafc' }}>
                Fila de Chamados — Suporte
              </h2>
              <p style={{ margin: '3px 0 0', fontSize: '13.5px', color: '#94a3b8' }}>
                Acompanhe os chamados dos clientes, responda diretamente e marque como <strong>Em andamento</strong> ou <strong>Concluído</strong>.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            style={{
              background: '#161e2e',
              border: '1px solid #2b3a55',
              color: '#e2e8f0',
              borderRadius: '8px',
              padding: '9px 14px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {loading ? <Loader2 size={14} className="mold-import-spinner" /> : <RefreshCw size={14} />}
            Atualizar fila
          </button>
        </div>

        {/* Cards de resumo */}
        {s && (
          <div className="admin-stats-grid">
            <div className="admin-stat-card" onClick={() => setStatusFilter('na_fila')} style={{ cursor: 'pointer' }}>
              <div className="admin-stat-info">
                <span className="admin-stat-label">Na Fila (Aguardando)</span>
                <h3 className="admin-stat-value" style={{ color: '#fde047' }}>{s.na_fila}</h3>
              </div>
              <div className="admin-stat-icon" style={{ background: 'rgba(234,179,8,0.14)' }}>
                <Clock size={20} color="#fde047" />
              </div>
            </div>

            <div className="admin-stat-card" onClick={() => setStatusFilter('em_andamento')} style={{ cursor: 'pointer' }}>
              <div className="admin-stat-info">
                <span className="admin-stat-label">Em Andamento</span>
                <h3 className="admin-stat-value" style={{ color: '#38bdf8' }}>{s.em_andamento}</h3>
              </div>
              <div className="admin-stat-icon" style={{ background: 'rgba(56,189,248,0.14)' }}>
                <MessageSquare size={20} color="#38bdf8" />
              </div>
            </div>

            <div className="admin-stat-card" onClick={() => setStatusFilter('concluido')} style={{ cursor: 'pointer' }}>
              <div className="admin-stat-info">
                <span className="admin-stat-label">Concluídos</span>
                <h3 className="admin-stat-value" style={{ color: '#4ade80' }}>{s.concluido}</h3>
              </div>
              <div className="admin-stat-icon" style={{ background: 'rgba(34,197,94,0.14)' }}>
                <CheckCircle2 size={20} color="#4ade80" />
              </div>
            </div>

            <div className="admin-stat-card" onClick={() => setStatusFilter('all')} style={{ cursor: 'pointer' }}>
              <div className="admin-stat-info">
                <span className="admin-stat-label">Não Lidos / Novos</span>
                <h3 className="admin-stat-value" style={{ color: s.nao_lidos > 0 ? '#f87171' : '#94a3b8' }}>
                  {s.nao_lidos}
                </h3>
              </div>
              <div className="admin-stat-icon" style={{ background: 'rgba(239,68,68,0.14)' }}>
                <Headphones size={20} color="#f87171" />
              </div>
            </div>
          </div>
        )}

        {/* Filtros */}
        <div
          style={{
            background: '#111622',
            border: '1px solid #1f293d',
            borderRadius: '10px',
            padding: '12px 14px',
            display: 'flex',
            gap: '10px',
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <Search size={15} color="#718096" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por cliente, e-mail, #ID ou assunto..."
              style={{ width: '100%', padding: '8px 10px 8px 34px', background: '#161e2e', border: '1px solid #2d3748', borderRadius: '7px', color: '#fff', fontSize: '13px', boxSizing: 'border-box' }}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | SupportTicketStatus)}
            style={{ padding: '8px 10px', background: '#161e2e', border: '1px solid #2d3748', borderRadius: '7px', color: '#fff', fontSize: '13px' }}
          >
            <option value="all">Status: Todos</option>
            <option value="na_fila">Na fila</option>
            <option value="em_andamento">Em andamento</option>
            <option value="concluido">Concluído</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            style={{ padding: '8px 10px', background: '#161e2e', border: '1px solid #2d3748', borderRadius: '7px', color: '#fff', fontSize: '13px' }}
          >
            <option value="all">Tipo: Todos</option>
            <option value="ajuda_configuracao">Ajuda com configuração</option>
            <option value="sugestao">Sugestão</option>
            <option value="melhoria">Melhoria no sistema</option>
            <option value="duvida_ferramenta">Dúvida sobre ferramenta</option>
            <option value="problema_tecnico">Problema técnico / Erro</option>
            <option value="pagamento_plano">Pagamento / Plano</option>
            <option value="outro">Outro assunto</option>
          </select>
        </div>

        {error && (
          <div style={{ padding: '12px 14px', borderRadius: '8px', background: 'rgba(239,68,68,0.14)', color: '#fca5a5' }}>
            {error}
          </div>
        )}

        {/* Fila (esquerda) + Atendimento (direita) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(310px, 0.95fr) minmax(380px, 1.5fr)', gap: '18px', alignItems: 'start' }}>
          {/* Fila de chamados */}
          <div style={{ background: '#111622', border: '1px solid #1f293d', borderRadius: '12px', padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontSize: '14px', fontWeight: 700, color: '#cbd5e1' }}>
              Chamados ({filteredItems.length})
            </div>

            {loading ? (
              <div style={{ textAlign: 'center', padding: '32px', color: '#94a3b8' }}>
                <Loader2 size={18} className="mold-import-spinner" /> Carregando...
              </div>
            ) : filteredItems.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '32px 12px', color: '#64748b', fontSize: '13px' }}>
                Nenhum chamado encontrado com esses filtros.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '640px', overflowY: 'auto', paddingRight: '2px' }}>
                {filteredItems.map((t) => {
                  const st = statusMeta(t.status);
                  const active = selected?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => void openTicket(t.id)}
                      style={{
                        textAlign: 'left',
                        padding: '12px',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        background: active ? 'rgba(37, 99, 235, 0.2)' : '#161e2e',
                        border: active
                          ? '1.5px solid #38bdf8'
                          : t.unread_for_admin
                            ? '1.5px solid #f59e0b'
                            : '1px solid #24304f',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '5px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#94a3b8', fontFamily: 'monospace' }}>
                          #{t.id} · {t.categoria_label}
                        </span>
                        <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: st.bg, color: st.color, border: `1px solid ${st.border}` }}>
                          {st.label}
                        </span>
                      </div>
                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#f8fafc' }}>{t.assunto}</div>
                      <div style={{ fontSize: '12px', color: '#93c5fd' }}>
                        {t.user_name} <span style={{ color: '#64748b' }}>({t.user_email})</span>
                      </div>
                      {t.last_message_preview && (
                        <div style={{ fontSize: '11.5px', color: '#94a3b8' }}>{t.last_message_preview}</div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#64748b' }}>
                        <span>{formatDataHora(t.last_message_at || t.created_at)}</span>
                        {t.unread_for_admin && <span style={{ color: '#fbbf24', fontWeight: 700 }}>● Novo</span>}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Painel de Resposta e Status */}
          <div style={{ background: '#111622', border: '1px solid #1f293d', borderRadius: '12px', padding: '20px', display: 'flex', flexDirection: 'column', gap: '16px', minHeight: '420px' }}>
            {!selected ? (
              <div style={{ margin: 'auto', textAlign: 'center', color: '#64748b', fontSize: '14px' }}>
                <Headphones size={34} color="#334155" style={{ marginBottom: '10px' }} />
                <div>Selecione um chamado na fila ao lado para ler e responder ao cliente.</div>
              </div>
            ) : loadingDetail ? (
              <div style={{ margin: 'auto', textAlign: 'center', color: '#94a3b8' }}>
                <Loader2 size={20} className="mold-import-spinner" /> Carregando chamado...
              </div>
            ) : (
              <>
                {/* Topo do chamado + seletor de status */}
                <div style={{ borderBottom: '1px solid #1f293d', paddingBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '3px' }}>
                      Chamado <strong style={{ color: '#fff', fontFamily: 'monospace' }}>#{selected.id}</strong> ·{' '}
                      <strong style={{ color: '#7dd3fc' }}>{selected.categoria_label}</strong>
                    </div>
                    <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#f8fafc' }}>{selected.assunto}</h3>
                    <div style={{ fontSize: '12.5px', color: '#cbd5e1', marginTop: '4px' }}>
                      Cliente: <strong>{selected.user_name}</strong> ({selected.user_email})
                      {selected.user_plano_nome ? ` · Plano: ${selected.user_plano_nome}` : ''}
                    </div>
                  </div>

                  {/* Botões rápidos de status */}
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    {(
                      [
                        { id: 'na_fila', label: 'Na fila', activeBg: '#ca8a04' },
                        { id: 'em_andamento', label: 'Em andamento', activeBg: '#0284c7' },
                        { id: 'concluido', label: 'Concluído', activeBg: '#16a34a' },
                      ] as const
                    ).map((opt) => {
                      const active = selected.status === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={busyAction || active}
                          onClick={() => void handleStatusChange(opt.id)}
                          style={{
                            padding: '6px 11px',
                            borderRadius: '7px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: active ? 'default' : 'pointer',
                            border: active ? 'none' : '1px solid #334155',
                            background: active ? opt.activeBg : '#161e2e',
                            color: active ? '#fff' : '#cbd5e1',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Mensagens */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '400px', overflowY: 'auto', padding: '4px' }}>
                  {selected.messages.map((m) => {
                    const isAdmin = m.sender_role === 'admin';
                    return (
                      <div
                        key={m.id}
                        style={{
                          alignSelf: isAdmin ? 'flex-end' : 'flex-start',
                          maxWidth: '85%',
                          background: isAdmin ? '#17352c' : '#161e2e',
                          border: isAdmin ? '1px solid rgba(34,197,94,0.45)' : '1px solid #2b3a55',
                          borderRadius: '11px',
                          padding: '11px 14px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '11px', marginBottom: '5px' }}>
                          <strong style={{ color: isAdmin ? '#4ade80' : '#7dd3fc' }}>
                            {isAdmin ? '🎧 Você (ADM)' : `👤 ${m.sender_name}`}
                          </strong>
                          <span style={{ color: '#94a3b8' }}>{formatDataHora(m.created_at)}</span>
                        </div>
                        <div style={{ color: '#f1f5f9', fontSize: '13.5px', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
                          {m.message}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Campo de resposta do ADM */}
                <div style={{ borderTop: '1px solid #1f293d', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <textarea
                    rows={4}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    disabled={busyAction}
                    placeholder="Escreva a resposta para o cliente..."
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      background: '#161e2e',
                      border: '1px solid #2d3748',
                      borderRadius: '8px',
                      color: '#fff',
                      fontSize: '13.5px',
                      outline: 'none',
                      resize: 'vertical',
                      fontFamily: 'inherit',
                      boxSizing: 'border-box',
                    }}
                  />
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      disabled={busyAction || replyText.trim().length < 2}
                      onClick={() => void handleSendReply('em_andamento')}
                      style={{
                        background: '#0284c7',
                        color: '#fff',
                        border: 'none',
                        padding: '9px 15px',
                        borderRadius: '8px',
                        fontSize: '13px',
                        fontWeight: 700,
                        cursor: busyAction ? 'default' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      {busyAction ? <Loader2 size={14} className="mold-import-spinner" /> : <Send size={14} />}
                      Responder (Em andamento)
                    </button>
                    <button
                      type="button"
                      disabled={busyAction || replyText.trim().length < 2}
                      onClick={() => void handleSendReply('concluido')}
                      style={{
                        background: '#16a34a',
                        color: '#fff',
                        border: 'none',
                        padding: '9px 15px',
                        borderRadius: '8px',
                        fontSize: '13px',
                        fontWeight: 700,
                        cursor: busyAction ? 'default' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                      }}
                    >
                      <CheckCircle2 size={14} />
                      Responder e Concluir
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
