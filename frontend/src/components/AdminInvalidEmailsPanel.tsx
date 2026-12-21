import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  EyeOff,
  Loader2,
  MailWarning,
  Plug,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { EmailBounceItem, EmailBounceListData } from '../types';

function formatDataHora(iso: string | null | undefined): string {
  if (!iso) return '—';
  const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) return iso;
  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
}

function bounceBadge(item: EmailBounceItem): { label: string; bg: string; color: string; border: string } {
  if (item.source === 'dns_check') {
    return {
      label: 'Domínio não existe (DNS)',
      bg: 'rgba(249, 115, 22, 0.16)',
      color: '#fdba74',
      border: 'rgba(249, 115, 22, 0.45)',
    };
  }
  if (item.bounce_type === 'dominio_invalido') {
    return {
      label: 'Gmail: Domínio inexistente',
      bg: 'rgba(249, 115, 22, 0.16)',
      color: '#fdba74',
      border: 'rgba(249, 115, 22, 0.45)',
    };
  }
  if (item.bounce_type === 'erro_entrega') {
    return {
      label: 'Gmail: Erro de entrega',
      bg: 'rgba(234, 179, 8, 0.16)',
      color: '#fde047',
      border: 'rgba(234, 179, 8, 0.4)',
    };
  }
  return {
    label: item.source === 'smtp_send' ? 'SMTP: E-mail inexistente' : 'Gmail: E-mail inexistente',
    bg: 'rgba(239, 68, 68, 0.16)',
    color: '#fca5a5',
    border: 'rgba(239, 68, 68, 0.45)',
  };
}

interface Props {
  onUsersDeleted?: () => void;
  onCountChange?: (activeCount: number) => void;
}

export function AdminInvalidEmailsPanel({ onUsersDeleted, onCountChange }: Props) {
  const { token } = useAuth();
  const [data, setData] = useState<EmailBounceListData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Sincronização Gmail
  const [syncDays, setSyncDays] = useState<number>(90);
  const [checkDns, setCheckDns] = useState<boolean>(true);
  const [syncing, setSyncing] = useState(false);
  const [syncSummary, setSyncSummary] = useState<string | null>(null);

  // Configuração dedicada Gmail (opcional)
  const [showConfig, setShowConfig] = useState(false);
  const [cfgEmail, setCfgEmail] = useState('');
  const [cfgPass, setCfgPass] = useState('');
  const [cfgBusy, setCfgBusy] = useState(false);
  const [cfgMessage, setCfgMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Filtros e seleção na tabela
  const [search, setSearch] = useState('');
  const [showIgnored, setShowIgnored] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.adminListEmailBounces(token);
      setData(res.data);
      onCountChange?.(res.data.summary.total_active);
      if (res.data.config.source === 'settings' && res.data.config.email) {
        setCfgEmail(res.data.config.email);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os e-mails inválidos.');
    } finally {
      setLoading(false);
    }
  }, [token, onCountChange]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSync = async () => {
    if (!token) return;
    setSyncing(true);
    setError(null);
    setSyncSummary(null);
    try {
      const res = await api.adminSyncEmailBounces({ days: syncDays, check_dns: checkDns }, token);
      setData(res.data.list);
      setSelectedIds([]);
      onCountChange?.(res.data.list.summary.total_active);
      setSyncSummary(
        `Pasta lida: ${res.data.mailbox} · ${res.data.messages_scanned} retorno(s) analisado(s) no Gmail · ${res.data.matched_users_from_gmail} conta(s) do sistema encontrada(s) no Gmail` +
          (res.data.dns_invalid_detected > 0 ? ` · ${res.data.dns_invalid_detected} domínio(s) inexistente(s) via DNS.` : '.')
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Falha ao conectar e ler retornos no Gmail.');
    } finally {
      setSyncing(false);
    }
  };

  const handleTestGmail = async () => {
    if (!token) return;
    setCfgBusy(true);
    setCfgMessage(null);
    try {
      const res = await api.adminTestGmailBounceConfig(
        {
          email: cfgEmail.trim() || undefined,
          app_password: cfgPass.trim() || undefined,
        },
        token
      );
      setCfgMessage({ ok: true, text: res.data.message });
    } catch (err) {
      setCfgMessage({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Falha ao testar conexão com o Gmail.',
      });
    } finally {
      setCfgBusy(false);
    }
  };

  const handleSaveGmail = async () => {
    if (!token) return;
    setCfgBusy(true);
    setCfgMessage(null);
    try {
      await api.adminSaveGmailBounceConfig(
        { email: cfgEmail.trim(), app_password: cfgPass.trim() },
        token
      );
      setCfgPass('');
      setCfgMessage({ ok: true, text: 'Configuração do Gmail salva com sucesso (senha criptografada).' });
      await load();
    } catch (err) {
      setCfgMessage({
        ok: false,
        text: err instanceof ApiError ? err.message : 'Não foi possível salvar a configuração.',
      });
    } finally {
      setCfgBusy(false);
    }
  };

  const handleResetToEnv = async () => {
    if (!token) return;
    setCfgBusy(true);
    setCfgMessage(null);
    try {
      await api.adminSaveGmailBounceConfig({ email: '', app_password: '' }, token);
      setCfgEmail('');
      setCfgPass('');
      setCfgMessage({ ok: true, text: 'Voltou a usar o Gmail padrão configurado no servidor (.env).' });
      await load();
    } catch (err) {
      setCfgMessage({ ok: false, text: err instanceof ApiError ? err.message : 'Erro ao limpar configuração.' });
    } finally {
      setCfgBusy(false);
    }
  };

  const visibleItems = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.items.filter((item) => {
      if (!showIgnored && item.ignored) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.email.toLowerCase().includes(q) && !item.reason.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [data, search, showIgnored]);

  const toggleSelect = (userId: number) => {
    setSelectedIds((prev) => (prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]));
  };

  const selectAllNeverPaid = () => {
    setSelectedIds(visibleItems.filter((i) => !i.ignored && i.approved_payments === 0).map((i) => i.user_id));
  };

  const selectUnverifiedNeverPaid = () => {
    setSelectedIds(
      visibleItems.filter((i) => !i.ignored && !i.email_verified && i.approved_payments === 0).map((i) => i.user_id)
    );
  };

  const handleToggleIgnore = async (item: EmailBounceItem) => {
    if (!token) return;
    try {
      await api.adminToggleIgnoreBounce(item.bounce_id, !item.ignored, token);
      setSelectedIds((prev) => prev.filter((id) => id !== item.user_id));
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível atualizar o registro.');
    }
  };

  const handleDeleteUsers = async (userIds: number[]) => {
    if (!token || userIds.length === 0) return;
    const selectedRows = (data?.items ?? []).filter((i) => userIds.includes(i.user_id));
    const paidCount = selectedRows.filter((i) => i.approved_payments > 0).length;

    let msg = `Tem certeza que deseja EXCLUIR ${userIds.length} conta(s) permanentemente?`;
    if (alsoBlock) {
      msg += '\nOs e-mails também serão adicionados à blocklist.';
    }
    if (paidCount > 0) {
      msg += `\n\n⚠️ ATENÇÃO: ${paidCount} conta(s) selecionada(s) JÁ TIVERAM PAGAMENTO APROVADO! Confira se deseja mesmo excluir.`;
    }
    if (!window.confirm(msg)) return;

    setDeleting(true);
    try {
      const res = await api.adminDeleteBouncedUsers({ user_ids: userIds, block_emails: alsoBlock }, token);
      setSelectedIds([]);
      await load();
      onUsersDeleted?.();
      if (res.data.failed > 0) {
        alert(
          `${res.data.deleted} conta(s) excluída(s) e ${res.data.failed} falha(s):\n${res.data.errors.join('\n')}`
        );
      } else {
        alert(`${res.data.deleted} conta(s) excluída(s) com sucesso!`);
      }
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Falha ao excluir contas.');
    } finally {
      setDeleting(false);
    }
  };

  const cfg = data?.config;
  const summary = data?.summary;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Explicação e Status da Conexão Gmail */}
      <div
        style={{
          background: '#161e2e',
          border: '1px solid #24304f',
          borderRadius: '12px',
          padding: '18px',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
            <div
              style={{
                width: '40px',
                height: '40px',
                borderRadius: '10px',
                background: cfg?.configured ? 'rgba(34, 197, 94, 0.14)' : 'rgba(239, 68, 68, 0.14)',
                border: cfg?.configured ? '1px solid rgba(34, 197, 94, 0.35)' : '1px solid rgba(239, 68, 68, 0.35)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <MailWarning size={20} color={cfg?.configured ? '#4ade80' : '#f87171'} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '16.5px', fontWeight: 700, color: '#f8fafc' }}>
                Detector de E-mails Falsos / Inexistentes (via Gmail)
              </h3>
              <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#94a3b8', lineHeight: 1.5 }}>
                Conecta diretamente na sua conta do Gmail via <strong>IMAP (somente leitura)</strong> usando a mesma Senha de App de envio, lê os retornos de{' '}
                <strong>Mail Delivery Subsystem / Address not found</strong> e cruza com os cadastros do sistema.{' '}
                <strong style={{ color: '#e2e8f0' }}>Nenhuma conta é excluída automaticamente</strong> — você vê tudo aqui primeiro e decide o que excluir.
              </p>
              <div style={{ marginTop: '8px', display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center', fontSize: '12.5px' }}>
                {cfg?.configured ? (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#4ade80', fontWeight: 600 }}>
                    <CheckCircle2 size={14} />
                    Gmail conectado: <strong style={{ color: '#fff' }}>{cfg.email}</strong>
                    <span style={{ color: '#94a3b8', fontWeight: 400 }}>
                      ({cfg.source === 'settings' ? 'configurado no painel' : 'mesmo Gmail de envio do sistema'})
                    </span>
                  </span>
                ) : (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#fca5a5', fontWeight: 600 }}>
                    <AlertTriangle size={14} /> Nenhum Gmail configurado ainda
                  </span>
                )}
                {cfg?.last_sync_at && (
                  <span style={{ color: '#94a3b8' }}>· Última verificação: {formatDataHora(cfg.last_sync_at)}</span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowConfig((v) => !v)}
            style={{
              background: '#111622',
              border: '1px solid #334155',
              color: '#e2e8f0',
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
            <Settings size={14} />
            {showConfig ? 'Fechar configuração' : 'Configurar / Testar Gmail'}
          </button>
        </div>

        {/* Painel expansível de Configuração do Gmail IMAP */}
        {showConfig && (
          <div
            style={{
              background: '#0f1626',
              border: '1px solid #2b3a55',
              borderRadius: '10px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ fontSize: '13px', color: '#cbd5e1', lineHeight: 1.5 }}>
              <strong>Como funciona a conexão segura com o Gmail:</strong>
              <br />
              1. Por padrão, o sistema já usa o mesmo Gmail e Senha de App configurados para enviar e-mails (<code>MAIL_USER</code>/<code>MAIL_PASS</code>).
              <br />
              2. Se os e-mails de retorno chegarem em <strong>outro Gmail</strong> (ou se quiser informar a Senha de App por aqui), preencha abaixo.
              <br />
              3. No Google, a <strong>Senha de App</strong> tem 16 letras (Conta Google → Segurança → Verificação em duas etapas → Senhas de app). Ela fica salva criptografada.
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>
                  E-mail do Gmail
                </label>
                <input
                  type="email"
                  value={cfgEmail}
                  onChange={(e) => setCfgEmail(e.target.value)}
                  placeholder="seuemail@gmail.com"
                  style={{
                    width: '100%',
                    padding: '9px 11px',
                    background: '#111622',
                    border: '1px solid #334155',
                    borderRadius: '7px',
                    color: '#fff',
                    fontSize: '13.5px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>
                  Senha de App do Gmail (16 caracteres)
                </label>
                <input
                  type="password"
                  value={cfgPass}
                  onChange={(e) => setCfgPass(e.target.value)}
                  placeholder="xxxx xxxx xxxx xxxx"
                  style={{
                    width: '100%',
                    padding: '9px 11px',
                    background: '#111622',
                    border: '1px solid #334155',
                    borderRadius: '7px',
                    color: '#fff',
                    fontSize: '13.5px',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                disabled={cfgBusy}
                onClick={() => void handleTestGmail()}
                style={{
                  background: '#1e293b',
                  border: '1px solid #475569',
                  color: '#e2e8f0',
                  borderRadius: '7px',
                  padding: '8px 13px',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {cfgBusy ? <Loader2 size={14} className="mold-import-spinner" /> : <Plug size={14} />}
                Testar conexão IMAP
              </button>
              <button
                type="button"
                disabled={cfgBusy}
                onClick={() => void handleSaveGmail()}
                style={{
                  background: '#2563eb',
                  border: 'none',
                  color: '#fff',
                  borderRadius: '7px',
                  padding: '8px 14px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Salvar conta Gmail
              </button>
              {cfg?.source === 'settings' && (
                <button
                  type="button"
                  disabled={cfgBusy}
                  onClick={() => void handleResetToEnv()}
                  style={{
                    background: 'transparent',
                    border: '1px solid #475569',
                    color: '#94a3b8',
                    borderRadius: '7px',
                    padding: '8px 12px',
                    fontSize: '12px',
                    cursor: 'pointer',
                  }}
                >
                  Voltar a usar Gmail padrão (.env)
                </button>
              )}
            </div>

            {cfgMessage && (
              <div
                style={{
                  padding: '9px 12px',
                  borderRadius: '7px',
                  fontSize: '12.5px',
                  background: cfgMessage.ok ? 'rgba(34, 197, 94, 0.14)' : 'rgba(239, 68, 68, 0.14)',
                  border: cfgMessage.ok ? '1px solid rgba(34, 197, 94, 0.35)' : '1px solid rgba(239, 68, 68, 0.35)',
                  color: cfgMessage.ok ? '#86efac' : '#fca5a5',
                }}
              >
                {cfgMessage.text}
              </div>
            )}
          </div>
        )}

        {/* Controles da Varredura */}
        <div
          style={{
            display: 'flex',
            gap: '12px',
            flexWrap: 'wrap',
            alignItems: 'center',
            paddingTop: '10px',
            borderTop: '1px solid #24304f',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '12.5px', color: '#94a3b8' }}>Período no Gmail:</span>
            <select
              value={syncDays}
              onChange={(e) => setSyncDays(Number(e.target.value))}
              disabled={syncing}
              style={{
                padding: '8px 10px',
                background: '#111622',
                border: '1px solid #334155',
                borderRadius: '7px',
                color: '#fff',
                fontSize: '13px',
              }}
            >
              <option value={30}>Últimos 30 dias</option>
              <option value={90}>Últimos 90 dias</option>
              <option value={180}>Últimos 180 dias</option>
              <option value={365}>Último 1 ano</option>
              <option value={0}>Todo o histórico (até 250 retornos)</option>
            </select>
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', color: '#cbd5e1', fontSize: '12.5px', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={checkDns}
              onChange={(e) => setCheckDns(e.target.checked)}
              disabled={syncing}
            />
            Também checar domínios inexistentes (DNS) em contas não verificadas
          </label>

          <button
            type="button"
            onClick={() => void handleSync()}
            disabled={syncing}
            style={{
              marginLeft: 'auto',
              background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
              color: '#fff',
              border: 'none',
              borderRadius: '8px',
              padding: '10px 18px',
              fontSize: '13.5px',
              fontWeight: 700,
              cursor: syncing ? 'default' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              boxShadow: '0 4px 12px rgba(37, 99, 235, 0.35)',
            }}
          >
            {syncing ? <Loader2 size={16} className="mold-import-spinner" /> : <RefreshCw size={16} />}
            {syncing ? 'Lendo retornos do Gmail...' : 'Verificar e-mails inválidos no Gmail agora'}
          </button>
        </div>

        {syncSummary && (
          <div
            style={{
              padding: '10px 13px',
              borderRadius: '8px',
              background: 'rgba(34, 197, 94, 0.12)',
              border: '1px solid rgba(34, 197, 94, 0.35)',
              color: '#bbf7d0',
              fontSize: '13px',
            }}
          >
            ✅ {syncSummary}
          </div>
        )}

        {error && (
          <div
            style={{
              padding: '10px 13px',
              borderRadius: '8px',
              background: 'rgba(239, 68, 68, 0.14)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              color: '#fca5a5',
              fontSize: '13px',
            }}
          >
            {error}
          </div>
        )}
      </div>

      {/* Cards de resumo */}
      {summary && (
        <div className="admin-stats-grid">
          <div className="admin-stat-card">
            <div className="admin-stat-info">
              <span className="admin-stat-label">E-mails Inválidos Detectados</span>
              <h3 className="admin-stat-value" style={{ color: '#f87171' }}>{summary.total_active}</h3>
            </div>
            <div className="admin-stat-icon" style={{ background: 'rgba(239,68,68,0.14)' }}>
              <MailWarning size={20} color="#f87171" />
            </div>
          </div>

          <div className="admin-stat-card">
            <div className="admin-stat-info">
              <span className="admin-stat-label">Nunca Pagaram (seguro excluir)</span>
              <h3 className="admin-stat-value" style={{ color: '#fb923c' }}>{summary.never_paid_count}</h3>
            </div>
            <div className="admin-stat-icon" style={{ background: 'rgba(251,146,60,0.14)' }}>
              <Trash2 size={20} color="#fb923c" />
            </div>
          </div>

          <div className="admin-stat-card">
            <div className="admin-stat-info">
              <span className="admin-stat-label">Sem Código Validado</span>
              <h3 className="admin-stat-value" style={{ color: '#facc15' }}>{summary.unverified_count}</h3>
            </div>
            <div className="admin-stat-icon" style={{ background: 'rgba(250,204,21,0.14)' }}>
              <ShieldAlert size={20} color="#facc15" />
            </div>
          </div>

          <div className="admin-stat-card">
            <div className="admin-stat-info">
              <span className="admin-stat-label">Já Pagaram (atenção!)</span>
              <h3 className="admin-stat-value" style={{ color: '#38bdf8' }}>{summary.paid_warning_count}</h3>
            </div>
            <div className="admin-stat-icon" style={{ background: 'rgba(56,189,248,0.14)' }}>
              <AlertTriangle size={20} color="#38bdf8" />
            </div>
          </div>
        </div>
      )}

      {/* Barra de Busca + Ações em Lote */}
      <div
        style={{
          background: '#161e2e',
          border: '1px solid #24304f',
          borderRadius: '10px',
          padding: '14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <Search size={15} color="#718096" style={{ position: 'absolute', left: '11px', top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por nome, e-mail ou motivo do retorno..."
              style={{
                width: '100%',
                padding: '8px 10px 8px 34px',
                background: '#111622',
                border: '1px solid #2d3748',
                borderRadius: '7px',
                color: '#fff',
                fontSize: '13px',
                boxSizing: 'border-box',
              }}
            />
          </div>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#cbd5e1', fontSize: '12.5px', cursor: 'pointer' }}>
            <input type="checkbox" checked={showIgnored} onChange={(e) => setShowIgnored(e.target.checked)} />
            Mostrar ignorados
          </label>

          <button
            type="button"
            onClick={selectUnverifiedNeverPaid}
            style={{
              background: '#1e293b',
              border: '1px solid #334155',
              color: '#fde047',
              borderRadius: '7px',
              padding: '7px 11px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Selecionar sem código + sem pgto
          </button>

          <button
            type="button"
            onClick={selectAllNeverPaid}
            style={{
              background: '#1e293b',
              border: '1px solid #334155',
              color: '#fdba74',
              borderRadius: '7px',
              padding: '7px 11px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Selecionar todos sem pagamento
          </button>

          {selectedIds.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              style={{
                background: 'transparent',
                border: '1px solid #475569',
                color: '#94a3b8',
                borderRadius: '7px',
                padding: '7px 10px',
                fontSize: '12px',
                cursor: 'pointer',
              }}
            >
              Limpar seleção
            </button>
          )}
        </div>

        {/* Barra de exclusão em lote quando há selecionados */}
        {selectedIds.length > 0 && (
          <div
            style={{
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.4)',
              borderRadius: '8px',
              padding: '10px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
              <strong style={{ color: '#fecaca', fontSize: '13.5px' }}>
                {selectedIds.length} conta(s) selecionada(s) para exclusão
              </strong>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#e2e8f0', fontSize: '12.5px', cursor: 'pointer' }}>
                <input type="checkbox" checked={alsoBlock} onChange={(e) => setAlsoBlock(e.target.checked)} />
                Também bloquear esses e-mails na blocklist
              </label>
            </div>

            <button
              type="button"
              disabled={deleting}
              onClick={() => void handleDeleteUsers(selectedIds)}
              style={{
                background: '#dc2626',
                color: '#fff',
                border: 'none',
                borderRadius: '7px',
                padding: '9px 16px',
                fontSize: '13px',
                fontWeight: 700,
                cursor: deleting ? 'default' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              {deleting ? <Loader2 size={14} className="mold-import-spinner" /> : <Trash2 size={14} />}
              Excluir {selectedIds.length} conta(s) selecionada(s)
            </button>
          </div>
        )}
      </div>

      {/* Lista de E-mails Inválidos para Revisão */}
      {loading ? (
        <div style={{ textAlign: 'center', color: '#94a3b8', padding: '32px' }}>
          <Loader2 size={20} className="mold-import-spinner" /> Carregando lista de e-mails inválidos...
        </div>
      ) : visibleItems.length === 0 ? (
        <div
          style={{
            background: '#0f1626',
            border: '1px solid #1e293b',
            borderRadius: '12px',
            padding: '32px 18px',
            textAlign: 'center',
            color: '#94a3b8',
            fontSize: '13.5px',
          }}
        >
          Nenhum e-mail inválido pendente na lista. Clique em{' '}
          <strong style={{ color: '#e2e8f0' }}>"Verificar e-mails inválidos no Gmail agora"</strong> para consultar os retornos da sua caixa do Gmail.
        </div>
      ) : (
        <>
          <div className="admin-desktop-table" style={{ borderRadius: '10px', border: '1px solid #24304f' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: '860px' }}>
            <thead>
              <tr style={{ background: '#161e2e', borderBottom: '1px solid #24304f', color: '#94a3b8', textAlign: 'left' }}>
                <th style={{ padding: '11px 10px', width: '36px' }}></th>
                <th style={{ padding: '11px 10px' }}>Cliente / E-mail</th>
                <th style={{ padding: '11px 10px' }}>Retorno do Gmail / Motivo</th>
                <th style={{ padding: '11px 10px' }}>Conta / Validação</th>
                <th style={{ padding: '11px 10px' }}>Pagamentos</th>
                <th style={{ padding: '11px 10px' }}>Data do Retorno</th>
                <th style={{ padding: '11px 10px', textAlign: 'right' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((item) => {
                const badge = bounceBadge(item);
                const checked = selectedIds.includes(item.user_id);
                return (
                  <tr
                    key={item.bounce_id}
                    style={{
                      borderBottom: '1px solid #1e293b',
                      background: item.ignored
                        ? 'rgba(30, 41, 59, 0.35)'
                        : checked
                          ? 'rgba(239, 68, 68, 0.08)'
                          : '#111622',
                      opacity: item.ignored ? 0.65 : 1,
                    }}
                  >
                    <td style={{ padding: '11px 10px', textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelect(item.user_id)}
                        disabled={deleting}
                        style={{ cursor: 'pointer' }}
                      />
                    </td>
                    <td style={{ padding: '11px 10px' }}>
                      <div style={{ fontWeight: 700, color: '#f8fafc' }}>{item.name}</div>
                      <div style={{ fontSize: '12px', color: '#fca5a5', fontFamily: 'monospace' }}>{item.email}</div>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>
                        Cadastro: {formatDataHora(item.user_created_at)}
                      </div>
                    </td>
                    <td style={{ padding: '11px 10px', maxWidth: '300px' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: '999px',
                          background: badge.bg,
                          color: badge.color,
                          border: `1px solid ${badge.border}`,
                          marginBottom: '4px',
                        }}
                      >
                        {badge.label}
                      </span>
                      <div style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: 1.35 }}>
                        {item.reason || 'Endereço devolvido pelo servidor de e-mail'}
                      </div>
                    </td>
                    <td style={{ padding: '11px 10px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <span style={{ fontSize: '12px', color: '#e2e8f0', textTransform: 'capitalize' }}>
                          {item.status === 'pending_payment'
                            ? 'Aguardando Pgto'
                            : item.status === 'expired'
                              ? 'Expirado'
                              : item.status === 'active'
                                ? 'Ativo'
                                : 'Bloqueado'}
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            color: item.email_verified ? '#4ade80' : '#f87171',
                          }}
                        >
                          {item.email_verified ? '✓ Código validado' : '✗ Sem validar código'}
                        </span>
                      </div>
                    </td>
                    <td style={{ padding: '11px 10px' }}>
                      {item.approved_payments > 0 ? (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            background: 'rgba(234, 179, 8, 0.16)',
                            border: '1px solid rgba(234, 179, 8, 0.45)',
                            color: '#fde047',
                            fontSize: '11.5px',
                            fontWeight: 700,
                          }}
                        >
                          <AlertTriangle size={12} />
                          Já pagou {formatCurrency(item.total_paid)}
                        </span>
                      ) : (
                        <span style={{ color: '#94a3b8', fontSize: '12px' }}>Nunca pagou</span>
                      )}
                    </td>
                    <td style={{ padding: '11px 10px', color: '#cbd5e1', fontSize: '12px', whiteSpace: 'nowrap' }}>
                      {formatDataHora(item.bounced_at)}
                    </td>
                    <td style={{ padding: '11px 10px', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: '6px', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          onClick={() => void handleToggleIgnore(item)}
                          title={item.ignored ? 'Voltar para lista pendente' : 'Ignorar (manter conta)'}
                          style={{
                            background: '#1e293b',
                            border: '1px solid #334155',
                            color: '#cbd5e1',
                            borderRadius: '6px',
                            padding: '6px 9px',
                            fontSize: '12px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          {item.ignored ? <RotateCcw size={13} /> : <EyeOff size={13} />}
                          {item.ignored ? 'Restaurar' : 'Ignorar'}
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => void handleDeleteUsers([item.user_id])}
                          title="Excluir esta conta permanentemente"
                          style={{
                            background: '#dc2626',
                            border: 'none',
                            color: '#fff',
                            borderRadius: '6px',
                            padding: '6px 10px',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}
                        >
                          <Trash2 size={13} />
                          Excluir
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="admin-mobile-cards">
          {visibleItems.map((item) => {
            const badge = bounceBadge(item);
            const checked = selectedIds.includes(item.user_id);
            return (
              <div
                key={`m-bounce-${item.bounce_id}`}
                className="admin-mobile-card"
                style={{
                  background: item.ignored
                    ? 'rgba(30, 41, 59, 0.35)'
                    : checked
                      ? 'rgba(239, 68, 68, 0.08)'
                      : '#141b2b',
                  opacity: item.ignored ? 0.7 : 1,
                }}
              >
                <div className="admin-mobile-card-head">
                  <label style={{ display: 'flex', alignItems: 'flex-start', gap: '9px', flex: '1 1 180px', minWidth: 0, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(item.user_id)}
                      disabled={deleting}
                      style={{ marginTop: '3px', cursor: 'pointer' }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, color: '#f8fafc', fontSize: '14px' }}>{item.name}</div>
                      <div style={{ fontSize: '12px', color: '#fca5a5', fontFamily: 'monospace', wordBreak: 'break-all' }}>{item.email}</div>
                    </div>
                  </label>
                  <span
                    style={{
                      display: 'inline-block',
                      fontSize: '10.5px',
                      fontWeight: 700,
                      padding: '2px 8px',
                      borderRadius: '999px',
                      background: badge.bg,
                      color: badge.color,
                      border: `1px solid ${badge.border}`,
                    }}
                  >
                    {badge.label}
                  </span>
                </div>

                <div style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: 1.4 }}>
                  {item.reason || 'Endereço devolvido pelo servidor de e-mail'}
                </div>

                <div className="admin-mobile-card-grid">
                  <div className="admin-mobile-card-field">
                    <span>Validação</span>
                    <strong style={{ color: item.email_verified ? '#4ade80' : '#f87171' }}>
                      {item.email_verified ? '✓ Validado' : '✗ Sem validar'}
                    </strong>
                  </div>
                  <div className="admin-mobile-card-field">
                    <span>Pagamentos</span>
                    <strong style={{ color: item.approved_payments > 0 ? '#fde047' : '#94a3b8' }}>
                      {item.approved_payments > 0 ? `Já pagou ${formatCurrency(item.total_paid)}` : 'Nunca pagou'}
                    </strong>
                  </div>
                  <div className="admin-mobile-card-field">
                    <span>Cadastro</span>
                    <strong>{formatDataHora(item.user_created_at)}</strong>
                  </div>
                  <div className="admin-mobile-card-field">
                    <span>Retorno Gmail</span>
                    <strong>{formatDataHora(item.bounced_at)}</strong>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => void handleToggleIgnore(item)}
                    style={{
                      flex: 1,
                      background: '#1e293b',
                      border: '1px solid #334155',
                      color: '#cbd5e1',
                      borderRadius: '7px',
                      padding: '8px 10px',
                      fontSize: '12.5px',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                  >
                    {item.ignored ? <RotateCcw size={13} /> : <EyeOff size={13} />}
                    {item.ignored ? 'Restaurar' : 'Ignorar'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleDeleteUsers([item.user_id])}
                    style={{
                      flex: 1,
                      background: '#dc2626',
                      border: 'none',
                      color: '#fff',
                      borderRadius: '7px',
                      padding: '8px 10px',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                    }}
                  >
                    <Trash2 size={13} />
                    Excluir
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        </>
      )}
    </div>
  );
}
