import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Headphones,
  HelpCircle,
  Lightbulb,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Sparkles,
  Wrench,
  CreditCard,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type {
  SupportTicketCategory,
  SupportTicketDetail,
  SupportTicketStatus,
  SupportTicketSummary,
} from '../types';

const CATEGORIES: Array<{
  id: SupportTicketCategory;
  label: string;
  desc: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'ajuda_configuracao',
    label: 'Ajuda com configuração',
    desc: 'Configurar conta, medidas, impressão ou plotter',
    icon: <Settings size={17} color="#38bdf8" />,
  },
  {
    id: 'sugestao',
    label: 'Sugestão',
    desc: 'Ideias novas para o sistema Alisson Projetos',
    icon: <Lightbulb size={17} color="#facc15" />,
  },
  {
    id: 'melhoria',
    label: 'Melhoria no sistema',
    desc: 'Sugerir aprimoramento em alguma ferramenta existente',
    icon: <Sparkles size={17} color="#c084fc" />,
  },
  {
    id: 'duvida_ferramenta',
    label: 'Dúvida sobre ferramenta',
    desc: 'Como usar moldes, leque, bandeiras, 3D ou pipas',
    icon: <HelpCircle size={17} color="#60a5fa" />,
  },
  {
    id: 'problema_tecnico',
    label: 'Problema técnico / Erro',
    desc: 'Relatar algo que não funcionou como esperado',
    icon: <Wrench size={17} color="#f87171" />,
  },
  {
    id: 'pagamento_plano',
    label: 'Pagamento / Plano',
    desc: 'Dúvidas sobre assinatura, Pix, cartão ou renovação',
    icon: <CreditCard size={17} color="#4ade80" />,
  },
  {
    id: 'outro',
    label: 'Outro assunto',
    desc: 'Qualquer outro atendimento ou contato com o ADM',
    icon: <MessageSquare size={17} color="#94a3b8" />,
  },
];

function statusStyle(status: SupportTicketStatus) {
  if (status === 'concluido') {
    return {
      label: 'Finalizado',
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
    label: 'Na fila (aguardando)',
    bg: 'rgba(234, 179, 8, 0.16)',
    color: '#fde047',
    border: 'rgba(234, 179, 8, 0.45)',
  };
}

function formatDataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) return iso;
  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

export function SuportePage() {
  const { token } = useAuth();
  const [tickets, setTickets] = useState<SupportTicketSummary[]>([]);
  const [selected, setSelected] = useState<SupportTicketDetail | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Modo: 'new' (abrir chamado) ou 'thread' (visualizando chamado)
  const [mode, setMode] = useState<'new' | 'thread'>('new');

  // Form de novo chamado
  const [categoria, setCategoria] = useState<SupportTicketCategory>('ajuda_configuracao');
  const [assunto, setAssunto] = useState('');
  const [mensagem, setMensagem] = useState('');
  const [creating, setCreating] = useState(false);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  // Resposta em chamado aberto
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);

  const loadList = useCallback(async () => {
    if (!token) return;
    setLoadingList(true);
    setError(null);
    try {
      const res = await api.listMySupportTickets(token);
      setTickets(res.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar seus chamados.');
    } finally {
      setLoadingList(false);
    }
  }, [token]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const openTicket = async (id: number) => {
    if (!token) return;
    setMode('thread');
    setLoadingDetail(true);
    setCreateSuccess(null);
    try {
      const res = await api.getMySupportTicket(id, token);
      setSelected(res.data);
      setTickets((prev) => prev.map((t) => (t.id === id ? { ...t, unread_for_user: false } : t)));
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível abrir o chamado.');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (assunto.trim().length < 3) {
      alert('Digite um assunto com pelo menos 3 caracteres.');
      return;
    }
    if (mensagem.trim().length < 5) {
      alert('Escreva a mensagem completa do seu chamado.');
      return;
    }

    setCreating(true);
    setCreateSuccess(null);
    try {
      const res = await api.createSupportTicket(
        { categoria, assunto: assunto.trim(), mensagem: mensagem.trim() },
        token
      );
      setAssunto('');
      setMensagem('');
      setSelected(res.data);
      setMode('thread');
      setCreateSuccess(
        `Chamado #${res.data.id} enviado com sucesso! Ele está na fila aguardando resposta do suporte.`
      );
      await loadList();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível abrir o chamado.');
    } finally {
      setCreating(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !selected || replyText.trim().length < 2) return;
    setReplying(true);
    try {
      const res = await api.replyMySupportTicket(selected.id, replyText.trim(), token);
      setSelected(res.data);
      setReplyText('');
      await loadList();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível enviar sua mensagem.');
    } finally {
      setReplying(false);
    }
  };

  return (
    <div className="bandeira-workspace admin-page-shell">
      <div style={{ width: '100%', maxWidth: '1240px', minWidth: 0, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Header */}
        <div
          className="admin-sub-card"
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: 42, height: 42, borderRadius: 11, background: 'rgba(56,189,248,0.14)', border: '1px solid rgba(56,189,248,0.35)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <Headphones size={22} color="#38bdf8" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 700, color: '#f8fafc' }}>Central de Suporte</h2>
              <p style={{ margin: '3px 0 0', fontSize: '13.5px', color: '#94a3b8' }}>
                Abra um chamado para tirar dúvidas, pedir ajuda em configurações ou enviar sugestões e melhorias.
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => void loadList()}
              style={{
                background: '#161e2e',
                border: '1px solid #2b3a55',
                color: '#cbd5e1',
                borderRadius: '8px',
                padding: '9px 13px',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <RefreshCw size={14} /> Atualizar
            </button>
            <button
              type="button"
              onClick={() => { setMode('new'); setCreateSuccess(null); }}
              style={{
                background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                border: 'none',
                color: '#fff',
                borderRadius: '8px',
                padding: '9px 16px',
                fontSize: '13.5px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Plus size={15} /> Abrir Novo Chamado
            </button>
          </div>
        </div>

        <div className="admin-support-split">
          {/* Lista dos Meus Chamados */}
          <div className="admin-sub-card" style={{ gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#f8fafc' }}>
                Meus Chamados ({tickets.length})
              </h3>
            </div>

            {error && <p style={{ color: '#fca5a5', fontSize: '13px', margin: 0 }}>{error}</p>}

            {loadingList ? (
              <div style={{ padding: '28px', textAlign: 'center', color: '#94a3b8' }}>
                <Loader2 size={18} className="mold-import-spinner" /> Carregando...
              </div>
            ) : tickets.length === 0 ? (
              <div style={{ padding: '26px 14px', textAlign: 'center', color: '#64748b', fontSize: '13px', border: '1px dashed #24304f', borderRadius: '10px' }}>
                Você ainda não abriu nenhum chamado.
                <br />
                Use o formulário ao lado para falar com nossa equipe!
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '640px', overflowY: 'auto', paddingRight: '2px' }}>
                {tickets.map((t) => {
                  const st = statusStyle(t.status);
                  const active = mode === 'thread' && selected?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => void openTicket(t.id)}
                      style={{
                        textAlign: 'left',
                        padding: '12px 13px',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        background: active ? 'rgba(37, 99, 235, 0.18)' : '#161e2e',
                        border: active
                          ? '1.5px solid #38bdf8'
                          : t.unread_for_user
                            ? '1.5px solid #22c55e'
                            : '1px solid #24304f',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#94a3b8', fontFamily: 'monospace' }}>
                          #{t.id} · {t.categoria_label}
                        </span>
                        <span
                          style={{
                            fontSize: '10.5px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: st.bg,
                            color: st.color,
                            border: `1px solid ${st.border}`,
                          }}
                        >
                          {st.label}
                        </span>
                      </div>

                      <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#f8fafc' }}>{t.assunto}</div>

                      {t.last_message_preview && (
                        <div style={{ fontSize: '12px', color: '#94a3b8', lineHeight: 1.35 }}>
                          {t.last_sender_role === 'admin' ? 'Suporte: ' : 'Você: '}
                          {t.last_message_preview}
                        </div>
                      )}

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', fontSize: '11px', color: '#64748b' }}>
                        <span>{formatDataHora(t.last_message_at || t.created_at)}</span>
                        {t.unread_for_user ? (
                          <span style={{ color: '#4ade80', fontWeight: 700 }}>● Nova resposta!</span>
                        ) : t.status === 'na_fila' && t.queue_position ? (
                          <span style={{ color: '#fde047', fontWeight: 600 }}>Posição #{t.queue_position} na fila</span>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Direita: Abrir Novo Chamado OU Conversa do Chamado Selecionado */}
          <div className="admin-sub-card">
            {mode === 'new' || !selected ? (
              <>
                <div>
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#f8fafc' }}>
                    Abrir Novo Chamado de Suporte
                  </h3>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#94a3b8' }}>
                    Escolha o tipo de atendimento abaixo e envie sua mensagem. Seu chamado entra automaticamente na fila do ADM.
                  </p>
                </div>

                <form onSubmit={(e) => void handleCreate(e)} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '8px' }}>
                      1. Qual tipo de suporte você precisa?
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 155px), 1fr))', gap: '8px' }}>
                      {CATEGORIES.map((cat) => {
                        const active = categoria === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            disabled={creating}
                            onClick={() => setCategoria(cat.id)}
                            style={{
                              textAlign: 'left',
                              padding: '10px 12px',
                              borderRadius: '9px',
                              cursor: 'pointer',
                              background: active ? 'rgba(37, 99, 235, 0.2)' : '#161e2e',
                              border: active ? '1.5px solid #38bdf8' : '1px solid #24304f',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '13px', fontWeight: 700, color: '#f8fafc' }}>
                              {cat.icon}
                              {cat.label}
                            </span>
                            <span style={{ fontSize: '11.5px', color: '#94a3b8', lineHeight: 1.3 }}>{cat.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '6px' }}>
                      2. Assunto do chamado
                    </label>
                    <input
                      type="text"
                      required
                      disabled={creating}
                      value={assunto}
                      onChange={(e) => setAssunto(e.target.value)}
                      placeholder="Ex: Dúvida na configuração da bainha / Sugestão de nova função..."
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        background: '#161e2e',
                        border: '1px solid #2d3748',
                        borderRadius: '8px',
                        color: '#fff',
                        fontSize: '14px',
                        outline: 'none',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', marginBottom: '6px' }}>
                      3. Escreva sua mensagem completa
                    </label>
                    <textarea
                      required
                      disabled={creating}
                      rows={6}
                      value={mensagem}
                      onChange={(e) => setMensagem(e.target.value)}
                      placeholder="Descreva com detalhes o que você precisa, sua sugestão ou a configuração onde precisa de ajuda..."
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        background: '#161e2e',
                        border: '1px solid #2d3748',
                        borderRadius: '8px',
                        color: '#fff',
                        fontSize: '14px',
                        outline: 'none',
                        resize: 'vertical',
                        fontFamily: 'inherit',
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={creating}
                    style={{
                      background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                      color: '#fff',
                      border: 'none',
                      padding: '13px',
                      borderRadius: '8px',
                      fontSize: '14.5px',
                      fontWeight: 700,
                      cursor: creating ? 'default' : 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                    }}
                  >
                    {creating ? <Loader2 size={16} className="mold-import-spinner" /> : <Send size={16} />}
                    {creating ? 'Enviando chamado...' : 'Enviar Chamado para a Fila'}
                  </button>
                </form>
              </>
            ) : loadingDetail ? (
              <div style={{ padding: '40px', textAlign: 'center', color: '#94a3b8' }}>
                <Loader2 size={20} className="mold-import-spinner" /> Carregando conversa...
              </div>
            ) : (
              <>
                {createSuccess && (
                  <div style={{ padding: '11px 14px', borderRadius: '9px', background: 'rgba(34,197,94,0.14)', border: '1px solid rgba(34,197,94,0.4)', color: '#bbf7d0', fontSize: '13px' }}>
                    ✅ {createSuccess}
                  </div>
                )}

                {/* Cabeçalho do chamado */}
                <div style={{ borderBottom: '1px solid #1f293d', paddingBottom: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>
                      Chamado <strong style={{ color: '#fff', fontFamily: 'monospace' }}>#{selected.id}</strong> · {selected.categoria_label} · Aberto em {formatDataHora(selected.created_at)}
                    </div>
                    <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#f8fafc' }}>{selected.assunto}</h3>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px' }}>
                    {(() => {
                      const st = statusStyle(selected.status);
                      return (
                        <span style={{ fontSize: '12px', fontWeight: 700, padding: '4px 11px', borderRadius: '999px', background: st.bg, color: st.color, border: `1px solid ${st.border}`, display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                          {selected.status === 'concluido' ? <CheckCircle2 size={13} /> : <Clock size={13} />}
                          {st.label}
                        </span>
                      );
                    })()}
                    {selected.status === 'na_fila' && selected.queue_position && (
                      <span style={{ fontSize: '11.5px', color: '#fde047' }}>
                        Você está na posição #{selected.queue_position} da fila
                      </span>
                    )}
                  </div>
                </div>

                {/* Mensagens */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '420px', overflowY: 'auto', padding: '4px' }}>
                  {selected.messages.map((m) => {
                    const isAdmin = m.sender_role === 'admin';
                    return (
                      <div
                        key={m.id}
                        style={{
                          alignSelf: isAdmin ? 'flex-start' : 'flex-end',
                          maxWidth: '85%',
                          background: isAdmin ? '#16233a' : '#1e3a5f',
                          border: isAdmin ? '1px solid rgba(56,189,248,0.4)' : '1px solid rgba(96,165,250,0.35)',
                          borderRadius: '11px',
                          padding: '11px 14px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', fontSize: '11px', marginBottom: '5px' }}>
                          <strong style={{ color: isAdmin ? '#38bdf8' : '#93c5fd' }}>
                            {isAdmin ? '🎧 Suporte (ADM)' : 'Você'}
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

                {/* Campo de resposta (bloqueado se o chamado foi finalizado pelo suporte) */}
                {selected.status === 'concluido' ? (
                  <div
                    style={{
                      borderTop: '1px solid #1f293d',
                      paddingTop: '14px',
                    }}
                  >
                    <div
                      style={{
                        background: 'rgba(34, 197, 94, 0.1)',
                        border: '1px solid rgba(34, 197, 94, 0.35)',
                        borderRadius: '10px',
                        padding: '14px 16px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, flex: '1 1 240px' }}>
                        <strong style={{ color: '#4ade80', fontSize: '14px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <CheckCircle2 size={16} /> Chamado finalizado pelo suporte
                        </strong>
                        <span style={{ color: '#cbd5e1', fontSize: '12.5px', lineHeight: 1.45 }}>
                          Este atendimento foi encerrado e não aceita novas mensagens. Se precisar de mais ajuda ou tiver outro assunto, abra um novo chamado.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('new');
                          setSelected(null);
                          setReplyText('');
                          setCreateSuccess(null);
                        }}
                        style={{
                          background: '#2563eb',
                          color: '#fff',
                          border: 'none',
                          padding: '9px 15px',
                          borderRadius: '8px',
                          fontSize: '13px',
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          flexShrink: 0,
                        }}
                      >
                        <Plus size={14} /> Abrir novo chamado
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleReply(e)} style={{ borderTop: '1px solid #1f293d', paddingTop: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <textarea
                      rows={3}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      disabled={replying}
                      placeholder="Escreva uma resposta ou adicione mais detalhes ao chamado..."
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
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button
                        type="submit"
                        disabled={replying || replyText.trim().length < 2}
                        style={{
                          background: '#2563eb',
                          color: '#fff',
                          border: 'none',
                          padding: '9px 16px',
                          borderRadius: '8px',
                          fontSize: '13.5px',
                          fontWeight: 700,
                          cursor: replying ? 'default' : 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                        }}
                      >
                        {replying ? <Loader2 size={14} className="mold-import-spinner" /> : <Send size={14} />}
                        Enviar mensagem
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
