import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, Check, CheckCheck, Copy, Loader2, RefreshCw, Sparkles, Ticket } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { ClientComunicadoItem } from '../types';

interface ClientNotificacoesPageProps {
  onUseCoupon?: (codigo: string) => void;
}

function formatDateTimeBr(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]} às ${m[4]}:${m[5]}`;
  const d = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return d ? `${d[3]}/${d[2]}/${d[1]}` : iso;
}

function formatDateBr(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function formatBrl(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
}

export function ClientNotificacoesPage({ onUseCoupon }: ClientNotificacoesPageProps) {
  const { token } = useAuth();
  const [items, setItems] = useState<ClientComunicadoItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.listMyComunicados(token);
      setItems(res.data ?? []);
      setUnreadCount(res.unread_count ?? 0);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar suas notificações.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    if (filter === 'unread') return items.filter((item) => !item.is_read);
    return items;
  }, [items, filter]);

  const handleMarkRead = async (item: ClientComunicadoItem) => {
    if (!token || item.is_read || busyId === item.id) return;
    setBusyId(item.id);
    try {
      await api.markComunicadoAsRead(item.id, token, false);
      setItems((prev) =>
        prev.map((c) => (c.id === item.id ? { ...c, is_read: true, read_at: new Date().toISOString() } : c))
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      window.dispatchEvent(new CustomEvent('client-notifs-updated'));
    } catch {
      // silencioso
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    if (!token || unreadCount === 0 || markingAll) return;
    setMarkingAll(true);
    try {
      await api.markAllMyComunicadosRead(token);
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((c) => (c.is_read ? c : { ...c, is_read: true, read_at: nowIso })));
      setUnreadCount(0);
      window.dispatchEvent(new CustomEvent('client-notifs-updated'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível marcar todas como lidas.');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleCopyCoupon = async (id: number, codigo: string) => {
    try {
      await navigator.clipboard.writeText(codigo);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2000);
    } catch {
      // silencioso
    }
  };

  return (
    <div className="bandeira-workspace admin-page-shell">
      <div style={{ width: '100%', maxWidth: '960px', minWidth: 0, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Cabeçalho */}
        <div
          className="admin-sub-card"
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 11,
                background: 'rgba(56, 189, 248, 0.14)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Bell size={21} color="#38bdf8" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '21px', fontWeight: 700, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                Notificações e Comunicados
                {unreadCount > 0 && (
                  <span
                    style={{
                      fontSize: '12px',
                      fontWeight: 800,
                      padding: '2px 9px',
                      borderRadius: '999px',
                      background: '#0284c7',
                      color: '#fff',
                    }}
                  >
                    {unreadCount} não lida(s)
                  </span>
                )}
              </h2>
              <p style={{ margin: '3px 0 0', fontSize: '13px', color: '#94a3b8' }}>
                Veja aqui todos os comunicados, novidades, avisos e cupons enviados para você.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingAll}
                onClick={() => void handleMarkAllRead()}
                style={{
                  background: 'rgba(34, 197, 94, 0.16)',
                  border: '1px solid rgba(34, 197, 94, 0.45)',
                  color: '#86efac',
                  borderRadius: '8px',
                  padding: '8px 13px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: markingAll ? 'default' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {markingAll ? <Loader2 size={14} className="mold-import-spinner" /> : <CheckCheck size={14} />}
                Marcar todas como lidas
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
              style={{
                background: '#161e2e',
                border: '1px solid #2b3a55',
                color: '#cbd5e1',
                borderRadius: '8px',
                padding: '8px 13px',
                fontSize: '12.5px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <RefreshCw size={14} className={loading ? 'mold-import-spinner' : ''} />
              Atualizar
            </button>
          </div>
        </div>

        {/* Filtros */}
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setFilter('all')}
            style={{
              background: filter === 'all' ? '#0284c7' : '#111827',
              border: filter === 'all' ? '1px solid #38bdf8' : '1px solid #1f2937',
              color: filter === 'all' ? '#fff' : '#cbd5e1',
              borderRadius: '999px',
              padding: '6px 14px',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Todos ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('unread')}
            style={{
              background: filter === 'unread' ? '#0284c7' : '#111827',
              border: filter === 'unread' ? '1px solid #38bdf8' : '1px solid #1f2937',
              color: filter === 'unread' ? '#fff' : '#cbd5e1',
              borderRadius: '999px',
              padding: '6px 14px',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Não lidos ({unreadCount})
          </button>
        </div>

        {error && (
          <div style={{ padding: '12px 14px', borderRadius: '10px', background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '13px' }}>
            {error}
          </div>
        )}

        {loading && items.length === 0 ? (
          <div className="admin-sub-card" style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>
            <Loader2 size={20} className="mold-import-spinner" /> Carregando seus comunicados...
          </div>
        ) : filtered.length === 0 ? (
          <div className="admin-sub-card" style={{ textAlign: 'center', padding: '44px 20px', color: '#94a3b8', gap: '8px' }}>
            <Bell size={28} color="#475569" style={{ margin: '0 auto' }} />
            <strong style={{ color: '#e2e8f0', fontSize: '15px' }}>
              {filter === 'unread' ? 'Nenhuma notificação não lida' : 'Nenhum comunicado recebido ainda'}
            </strong>
            <span style={{ fontSize: '13px' }}>
              {filter === 'unread'
                ? 'Você já leu todos os comunicados enviados.'
                : 'Quando houver novidades, avisos ou ofertas exclusivas, eles aparecerão aqui.'}
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {filtered.map((item) => {
              const cupomCodigo = item.cupom_codigo?.trim() || null;
              const cupomValidoAte = formatDateBr(item.cupom_valido_ate);
              const isUnread = !item.is_read;

              return (
                <article
                  key={item.id}
                  className="admin-sub-card"
                  style={{
                    gap: '12px',
                    border: isUnread
                      ? cupomCodigo
                        ? '1.5px solid rgba(34, 197, 94, 0.55)'
                        : '1.5px solid rgba(56, 189, 248, 0.55)'
                      : '1px solid #1e293b',
                    background: isUnread ? 'rgba(15, 23, 42, 0.92)' : '#0f1624',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', minWidth: 0, flex: 1 }}>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '999px',
                          marginTop: '6px',
                          flexShrink: 0,
                          background: isUnread ? (cupomCodigo ? '#22c55e' : '#38bdf8') : '#334155',
                          boxShadow: isUnread ? '0 0 8px rgba(56,189,248,0.7)' : 'none',
                        }}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#f8fafc' }}>
                            {item.titulo}
                          </h3>
                          {isUnread && (
                            <span
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 800,
                                padding: '2px 7px',
                                borderRadius: '999px',
                                background: 'rgba(56, 189, 248, 0.18)',
                                color: '#7dd3fc',
                                textTransform: 'uppercase',
                              }}
                            >
                              Novo
                            </span>
                          )}
                          {cupomCodigo && (
                            <span
                              style={{
                                fontSize: '10.5px',
                                fontWeight: 800,
                                padding: '2px 7px',
                                borderRadius: '999px',
                                background: 'rgba(34, 197, 94, 0.18)',
                                color: '#86efac',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Ticket size={11} /> Cupom {item.cupom_percentual ? `${item.cupom_percentual}% OFF` : ''}
                            </span>
                          )}
                        </div>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>
                          Enviado em {formatDateTimeBr(item.created_at)}
                        </span>
                      </div>
                    </div>

                    {isUnread ? (
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleMarkRead(item)}
                        style={{
                          background: '#161e2e',
                          border: '1px solid #334155',
                          color: '#cbd5e1',
                          borderRadius: '7px',
                          padding: '6px 10px',
                          fontSize: '12px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <Check size={13} /> Marcar como lida
                      </button>
                    ) : (
                      <span style={{ fontSize: '11.5px', color: '#64748b', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <CheckCheck size={13} /> Lida
                      </span>
                    )}
                  </div>

                  <p
                    style={{
                      margin: 0,
                      color: '#cbd5e1',
                      fontSize: '14px',
                      lineHeight: 1.6,
                      whiteSpace: 'pre-wrap',
                    }}
                  >
                    {item.conteudo}
                  </p>

                  {cupomCodigo && (
                    <div
                      style={{
                        background: 'linear-gradient(135deg, rgba(22, 101, 52, 0.22) 0%, rgba(30, 58, 138, 0.22) 100%)',
                        border: '1px dashed rgba(74, 222, 128, 0.55)',
                        borderRadius: '10px',
                        padding: '12px 14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '8px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span
                            style={{
                              fontFamily: 'monospace',
                              fontSize: '17px',
                              fontWeight: 800,
                              letterSpacing: '2px',
                              color: '#fff',
                              background: 'rgba(11, 15, 24, 0.85)',
                              padding: '4px 12px',
                              borderRadius: '6px',
                              border: '1px solid rgba(148, 163, 184, 0.3)',
                            }}
                          >
                            {cupomCodigo}
                          </span>
                          {item.cupom_percentual ? (
                            <span style={{ background: '#16a34a', color: '#fff', fontSize: '12px', fontWeight: 800, padding: '3px 9px', borderRadius: '999px' }}>
                              {item.cupom_percentual}% OFF
                            </span>
                          ) : null}
                          {cupomValidoAte && (
                            <span style={{ fontSize: '12px', color: '#cbd5e1' }}>
                              Válido até <strong>{cupomValidoAte}</strong>
                            </span>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => void handleCopyCoupon(item.id, cupomCodigo)}
                            style={{
                              background: '#1e293b',
                              color: copiedId === item.id ? '#86efac' : '#e2e8f0',
                              border: '1px solid #334155',
                              padding: '7px 11px',
                              borderRadius: '7px',
                              cursor: 'pointer',
                              fontWeight: 600,
                              fontSize: '12px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                            }}
                          >
                            {copiedId === item.id ? <Check size={13} /> : <Copy size={13} />}
                            {copiedId === item.id ? 'Copiado!' : 'Copiar cupom'}
                          </button>
                          {onUseCoupon && (
                            <button
                              type="button"
                              onClick={() => {
                                if (isUnread) void handleMarkRead(item);
                                onUseCoupon(cupomCodigo);
                              }}
                              style={{
                                background: 'linear-gradient(135deg, #16a34a 0%, #2563eb 100%)',
                                color: '#fff',
                                border: 'none',
                                padding: '7px 13px',
                                borderRadius: '7px',
                                cursor: 'pointer',
                                fontWeight: 700,
                                fontSize: '12.5px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                              }}
                            >
                              <Sparkles size={13} />
                              Usar cupom nos Planos
                            </button>
                          )}
                        </div>
                      </div>

                      {item.cupom_precos && item.cupom_precos.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', paddingTop: '6px', borderTop: '1px solid rgba(74,222,128,0.2)' }}>
                          {item.cupom_precos.map((p) => (
                            <div key={p.plano_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12.5px', flexWrap: 'wrap', gap: '6px' }}>
                              <strong style={{ color: '#f1f5f9' }}>{p.nome}</strong>
                              <div style={{ display: 'flex', gap: '6px', alignItems: 'baseline' }}>
                                <span style={{ color: '#94a3b8', textDecoration: 'line-through', fontSize: '11.5px' }}>
                                  De {formatBrl(p.valor_original)}
                                </span>
                                <strong style={{ color: '#4ade80', fontSize: '14px' }}>
                                  por {formatBrl(p.valor_final)}
                                </strong>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
