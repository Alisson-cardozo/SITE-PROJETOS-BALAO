import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Loader2, Trash2, Users, CheckCircle2, Clock, Search, Filter, Gift, Crown, X, MailWarning, Mail, Printer, Flag, Hammer, Download } from 'lucide-react';
import { AdminInvalidEmailsPanel } from '../components/AdminInvalidEmailsPanel';
import { api, ApiError } from '../lib/api';
import { isExpired } from '../lib/access';
import { useAuth } from '../lib/auth';
import type { AdminDashboardUsageTotals, User, Plano } from '../types';

function formatDataHora(iso: string | null | undefined): string {
  if (!iso) return '-';
  const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) return iso;
  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

function formatCurrency(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}

function formatExpiryPreview(amount: number, unit: 'hours' | 'days'): string {
  const safe = Math.max(1, Math.round(amount || 1));
  const ms = unit === 'hours' ? safe * 3600_000 : safe * 86_400_000;
  const d = new Date(Date.now() + ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} às ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function UserRowActions({
  target,
  onChanged,
  onOpenAccessModal,
}: {
  target: User;
  onChanged: (updated: User) => void;
  onOpenAccessModal: (user: User, tab: 'plan' | 'trial') => void;
}) {
  const { token } = useAuth();
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Estados para troca de senha
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  const locked = target.status !== 'active' || isExpired(target);

  const handleRevokeSession = async () => {
    if (!token) return;
    if (!window.confirm(`Desconectar dispositivo ativo deste cliente?`)) return;
    setError(null);
    setBusy(true);
    try {
      await api.adminRevokeSession(target.id, token);
      onChanged({
        ...target,
        active_session_id: null,
        is_online: false,
        session_device: null,
        last_activity: null
      });
      alert('Sessão revogada com sucesso!');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel revogar a sessao.');
    } finally {
      setBusy(false);
    }
  };

  const isBlocked = target.status === 'blocked';
  const handleToggleBlock = async () => {
    if (!token) return;
    const next = isBlocked ? 'active' : 'blocked';
    if (!isBlocked && !window.confirm(`Bloquear o acesso de "${target.name}"?\n\nEle NÃO vai conseguir logar nem criar uma conta nova com o e-mail ${target.email}.`)) return;
    setError(null);
    setBusy(true);
    try {
      const response = await api.adminUpdateUserStatus(target.id, next, token);
      onChanged(response.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel alterar o bloqueio.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeAccess = async () => {
    if (!token) return;
    if (!window.confirm(`Remover o acesso do plano de "${target.name}"? Ele ficará sem as abas, como se não tivesse pago.`)) return;
    setError(null);
    setBusy(true);
    try {
      const response = await api.adminRevokeAccess(target.id, token);
      onChanged(response.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel remover o acesso.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!token) return;
    if (!window.confirm(`Excluir o usuario "${target.name}" para sempre?`)) return;
    setError(null);
    setDeleting(true);
    try {
      await api.adminDeleteUser(target.id, token);
      onChanged({ ...target, id: -1 });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel excluir.');
      setDeleting(false);
    }
  };

  const handleSavePassword = async () => {
    if (!token) return;
    if (newPassword.length < 8) {
      setPasswordError('A senha precisa ter pelo menos 8 caracteres.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('As senhas informadas nao coincidem.');
      return;
    }

    setPasswordError(null);
    setSavingPassword(true);
    try {
      await api.adminUpdateUserPassword(target.id, {
        password: newPassword,
        password_confirmation: confirmPassword
      }, token);
      alert('Senha redefinida com sucesso!');
      setIsChangingPassword(false);
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPasswordError(err instanceof ApiError ? err.message : 'Nao foi possivel alterar a senha.');
    } finally {
      setSavingPassword(false);
    }
  };

  if (isChangingPassword) {
    return (
      <div style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        background: '#1a202c',
        padding: '12px',
        borderRadius: '8px',
        border: '1px solid #2d3748',
        marginTop: '6px',
        width: '100%',
        boxSizing: 'border-box'
      }}>
        <div style={{ fontWeight: 600, fontSize: '13px', color: '#cbd5e0' }}>Alterar senha de {target.name}</div>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <input
            type="password"
            placeholder="Nova senha (mín. 8 chars)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            style={{
              padding: '6px 8px',
              borderRadius: '6px',
              border: '1px solid #4a5568',
              backgroundColor: '#111622',
              color: '#fff',
              fontSize: '13px',
              minWidth: '140px',
              flex: 1
            }}
          />
          <input
            type="password"
            placeholder="Confirme a nova senha"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            style={{
              padding: '6px 8px',
              borderRadius: '6px',
              border: '1px solid #4a5568',
              backgroundColor: '#111622',
              color: '#fff',
              fontSize: '13px',
              minWidth: '140px',
              flex: 1
            }}
          />
        </div>
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', alignItems: 'center' }}>
          {passwordError ? <span style={{ color: '#e53e3e', fontSize: '11px', marginRight: 'auto' }}>{passwordError}</span> : null}
          <button
            type="button"
            onClick={() => {
              setIsChangingPassword(false);
              setPasswordError(null);
              setNewPassword('');
              setConfirmPassword('');
            }}
            style={{
              backgroundColor: '#4a5568',
              color: '#fff',
              border: 'none',
              padding: '6px 12px',
              borderRadius: '6px',
              cursor: 'pointer',
              fontSize: '12px'
            }}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleSavePassword()}
            disabled={savingPassword}
            style={{
              backgroundColor: '#48bb78',
              color: '#fff',
              border: 'none',
              padding: '6px 12px',
              borderRadius: '6px',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '12px',
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
          >
            {savingPassword ? <Loader2 size={12} className="mold-import-spinner" /> : null}
            Salvar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-user-actions" style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
      <div className="admin-user-actions-row" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => onOpenAccessModal(target, 'plan')}
          disabled={busy}
          style={{
            backgroundColor: '#2563eb',
            color: '#fff',
            border: 'none',
            padding: '7px 13px',
            borderRadius: '7px',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontWeight: 600,
            fontSize: '13px',
          }}
          title="Escolher qual plano liberar e por quantos dias"
        >
          <Crown size={14} />
          {locked ? 'Liberar Plano' : 'Trocar / Renovar Plano'}
        </button>

        <button
          type="button"
          onClick={() => onOpenAccessModal(target, 'trial')}
          disabled={busy}
          style={{
            backgroundColor: '#059669',
            color: '#fff',
            border: 'none',
            padding: '7px 13px',
            borderRadius: '7px',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontWeight: 600,
            fontSize: '13px',
          }}
          title="Liberar teste grátis escolhendo horas ou dias"
        >
          <Gift size={14} />
          Teste Grátis
        </button>

        {!locked ? (
          <button
            type="button"
            onClick={() => void handleRevokeAccess()}
            disabled={busy}
            style={{
              backgroundColor: '#dd6b20',
              color: '#fff',
              border: 'none',
              padding: '7px 12px',
              borderRadius: '7px',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              fontWeight: 500,
              fontSize: '13px',
            }}
            title="Deixa o cliente sem as abas, como se não tivesse pago (ele ainda consegue logar)"
          >
            {busy ? <Loader2 size={12} className="mold-import-spinner" /> : null}
            Remover acesso
          </button>
        ) : null}

        {/* Bloquear / Desbloquear (por conta + e-mail) — vale pra qualquer cliente */}
        <button
          type="button"
          onClick={() => void handleToggleBlock()}
          disabled={busy}
          style={{
            backgroundColor: isBlocked ? '#38a169' : '#e53e3e',
            color: '#fff',
            border: 'none',
            padding: '6px 12px',
            borderRadius: '6px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontWeight: 500,
            fontSize: '13px'
          }}
          title={isBlocked ? 'Liberar o e-mail e a conta deste cliente' : 'Bloqueia a conta e o e-mail (não loga nem cria conta nova)'}
        >
          {busy ? <Loader2 size={12} className="mold-import-spinner" /> : null}
          {isBlocked ? 'Desbloquear' : 'Bloquear'}
        </button>

        {/* Botão de Trocar Senha */}
        <button
          type="button"
          onClick={() => setIsChangingPassword(true)}
          style={{
            backgroundColor: '#2b6cb0',
            color: '#fff',
            border: 'none',
            padding: '6px 12px',
            borderRadius: '6px',
            cursor: 'pointer',
            fontSize: '13px',
            fontWeight: 500
          }}
        >
          Senha
        </button>

        {target.active_session_id && (
          <button
            type="button"
            onClick={() => void handleRevokeSession()}
            disabled={busy}
            style={{
              backgroundColor: '#d69e2e',
              color: '#fff',
              border: 'none',
              padding: '6px 12px',
              borderRadius: '6px',
              cursor: 'pointer',
              fontSize: '13px',
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: '4px'
            }}
            title="Desconectar dispositivo ativo deste cliente"
          >
            {busy ? <Loader2 size={12} className="mold-import-spinner" /> : null}
            Desconectar
          </button>
        )}

        <button
          type="button"
          className="mold-secondary-button rifa-recusar-button"
          onClick={() => void handleDelete()}
          disabled={deleting}
          style={{
            backgroundColor: '#4a5568',
            color: '#fff',
            border: 'none',
            padding: '6px 12px',
            borderRadius: '6px',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '13px'
          }}
          title="Excluir usuario"
        >
          {deleting ? <Loader2 size={12} className="mold-import-spinner" /> : <Trash2 size={12} />}
          Excluir
        </button>
      </div>
      {error ? <small className="auth-error" style={{ color: '#e53e3e', marginTop: '2px' }}>{error}</small> : null}
    </div>
  );
}

export function AdminUsersPage() {
  const { user: currentUser, token } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    active: 0,
    expired: 0,
    pending: 0,
    blocked: 0,
  });
  const [usoSistema, setUsoSistema] = useState<AdminDashboardUsageTotals | null>(null);
  const [syncingGmail, setSyncingGmail] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Abas internas: Lista de clientes x E-mails inválidos detectados no Gmail
  const [activeTab, setActiveTab] = useState<'users' | 'invalid_emails'>('users');
  const [invalidEmailsCount, setInvalidEmailsCount] = useState<number>(0);

  // Filtros
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planoFilter, setPlanoFilter] = useState('all');
  const [pagamentoFilter, setPagamentoFilter] = useState('all'); // all | gerou_nao_pagou | ok
  const [emailFilter, setEmailFilter] = useState('all'); // all | validado | nao_validado
  const [roleFilter, setRoleFilter] = useState('all'); // all | admin | user
  const [onlineFilter, setOnlineFilter] = useState('all'); // all | online | offline
  const [dispatchFilter, setDispatchFilter] = useState('all'); // all | sent | email | popup | with_discount | no_discount | never

  // Blocklist de e-mails (bloqueio manual)
  const [blockedEmails, setBlockedEmails] = useState<Array<{ id: number; email: string; motivo: string | null; created_at: string }>>([]);
  const [showBlocklist, setShowBlocklist] = useState(false);
  const [blockInput, setBlockInput] = useState('');
  const [blockBusy, setBlockBusy] = useState(false);
  const [blockErr, setBlockErr] = useState<string | null>(null);

  // Modal tranquilo de Liberar Plano ou Teste Grátis
  const [accessModal, setAccessModal] = useState<{ user: User; tab: 'plan' | 'trial' } | null>(null);
  const [modalPlanoChoice, setModalPlanoChoice] = useState<string>('manual'); // 'manual' | 'keep' | String(plano.id)
  const [planDays, setPlanDays] = useState<number>(30);
  const [trialAmount, setTrialAmount] = useState<number>(24);
  const [trialUnit, setTrialUnit] = useState<'hours' | 'days'>('hours');
  const [trialPlanoChoice, setTrialPlanoChoice] = useState<string>('manual');
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const openAccessModal = (targetUser: User, tab: 'plan' | 'trial') => {
    const activePlans = planos.filter((p) => p.ativo !== false);
    const defaultPlan =
      (targetUser.plano_id && planos.find((p) => p.id === targetUser.plano_id)) ||
      activePlans[0] ||
      planos[0] ||
      null;

    setModalPlanoChoice(defaultPlan ? String(defaultPlan.id) : 'manual');
    setPlanDays(defaultPlan?.dias_acesso || 30);
    setTrialPlanoChoice(defaultPlan ? String(defaultPlan.id) : 'manual');
    setTrialAmount(24);
    setTrialUnit('hours');
    setModalError(null);
    setAccessModal({ user: targetUser, tab });
  };

  const handleConfirmAccessModal = async () => {
    if (!token || !accessModal) return;
    const targetUser = accessModal.user;
    setModalError(null);

    const resolvePlanoId = (choice: string): number | null | undefined => {
      if (choice === 'keep') return undefined;
      if (choice === 'manual') return null;
      const n = Number(choice);
      return Number.isFinite(n) && n > 0 ? n : null;
    };

    setModalBusy(true);
    try {
      if (accessModal.tab === 'plan') {
        const safeDays = Math.max(1, Math.min(3650, Math.round(Number(planDays) || 0)));
        if (!safeDays) {
          setModalError('Informe a quantidade de dias (1 a 3650).');
          setModalBusy(false);
          return;
        }
        const res = await api.adminGrantAccess(
          targetUser.id,
          safeDays,
          token,
          resolvePlanoId(modalPlanoChoice),
          { unit: 'days' }
        );
        handleRowChanged(res.data);
        setAccessModal(null);
      } else {
        const maxVal = trialUnit === 'hours' ? 24 * 365 : 3650;
        const safeAmount = Math.max(1, Math.min(maxVal, Math.round(Number(trialAmount) || 0)));
        if (!safeAmount) {
          setModalError('Informe o tempo do teste grátis.');
          setModalBusy(false);
          return;
        }
        const res = await api.adminGrantAccess(
          targetUser.id,
          safeAmount,
          token,
          resolvePlanoId(trialPlanoChoice),
          trialUnit === 'hours' ? { unit: 'hours', hours: safeAmount } : { unit: 'days' }
        );
        handleRowChanged(res.data);
        setAccessModal(null);
      }
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : 'Não foi possível liberar o acesso.');
    } finally {
      setModalBusy(false);
    }
  };

  const loadBlocklist = useCallback(async () => {
    if (!token) return;
    try {
      const r = await api.adminListBlockedEmails(token);
      setBlockedEmails(r.data);
    } catch { /* silencioso */ }
  }, [token]);

  const handleBlockEmailManual = async () => {
    if (!token) return;
    const email = blockInput.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setBlockErr('Informe um e-mail válido.'); return; }
    setBlockBusy(true);
    setBlockErr(null);
    try {
      await api.adminBlockEmail(email, token);
      setBlockInput('');
      await loadBlocklist();
      await load();
    } catch (err) {
      setBlockErr(err instanceof ApiError ? err.message : 'Não foi possível bloquear.');
    } finally {
      setBlockBusy(false);
    }
  };

  const handleUnblockEmail = async (email: string) => {
    if (!token) return;
    try {
      await api.adminUnblockEmail(email, token);
      await loadBlocklist();
    } catch { /* silencioso */ }
  };

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api.adminListUsers(token);
      setUsers(response.data);
      setStats({
        total: response.stats.total,
        active: response.stats.active,
        expired: response.stats.expired,
        pending: response.stats.pending,
        blocked: response.stats.blocked,
      });
      setUsoSistema(response.stats.uso_sistema ?? null);

      // Carregar os planos na mesma request sequencial
      const planosResponse = await api.adminListPlanos(token);
      setPlanos(planosResponse.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel carregar os dados.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
    void loadBlocklist();
    if (token) {
      api
        .adminListEmailBounces(token)
        .then((res) => setInvalidEmailsCount(res.data.summary.total_active))
        .catch(() => {});
    }
  }, [load, loadBlocklist, token]);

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

  const handleRowChanged = (updated: User) => {
    if (updated.id === -1) {
      void load();
      return;
    }
    setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    void load();
  };

  // Planos disponíveis dinâmicos
  const planosDisponiveis = Array.from(
    new Set(users.map((u) => u.plano_nome).filter((p): p is string => !!p))
  );

  // Filtragem dos dados
  const filteredUsers = users.filter((u) => {
    const term = search.toLowerCase().trim();
    const matchesSearch =
      u.name.toLowerCase().includes(term) ||
      u.email.toLowerCase().includes(term);

    const isExp = isExpired(u);
    let matchesStatus = true;
    if (statusFilter === 'active') {
      matchesStatus = u.status === 'active' && !isExp;
    } else if (statusFilter === 'expiring_soon') {
      if (u.status !== 'active' || !u.access_expires_at || isExp) {
        matchesStatus = false;
      } else {
        const expMs = new Date(u.access_expires_at.replace(' ', 'T')).getTime();
        matchesStatus = Number.isFinite(expMs) && expMs > Date.now() && expMs <= Date.now() + 7 * 86_400_000;
      }
    } else if (statusFilter === 'expired') {
      matchesStatus = u.status === 'active' && isExp;
    } else if (statusFilter === 'pending') {
      matchesStatus = u.status === 'pending_payment';
    } else if (statusFilter === 'blocked') {
      matchesStatus = u.status === 'blocked';
    }

    let matchesPlano = true;
    if (planoFilter !== 'all') {
      if (planoFilter === 'manual') {
        matchesPlano = !u.plano_nome;
      } else {
        matchesPlano = u.plano_nome === planoFilter;
      }
    }

    let matchesPagamento = true;
    if (pagamentoFilter === 'gerou_nao_pagou') {
      matchesPagamento = !!u.has_pending_payment;
    } else if (pagamentoFilter === 'ok') {
      matchesPagamento = !u.has_pending_payment;
    }

    const emailOk = u.role === 'admin' || !!u.email_verified;
    let matchesEmail = true;
    if (emailFilter === 'validado') {
      matchesEmail = emailOk;
    } else if (emailFilter === 'nao_validado') {
      matchesEmail = !emailOk;
    }

    let matchesRole = true;
    if (roleFilter !== 'all') {
      matchesRole = u.role === roleFilter;
    }

    let matchesOnline = true;
    if (onlineFilter === 'online') {
      matchesOnline = !!u.is_online;
    } else if (onlineFilter === 'offline') {
      matchesOnline = !u.is_online;
    }

    const d = u.dispatch_info;
    let matchesDispatch = true;
    if (dispatchFilter === 'sent') {
      matchesDispatch = !!d && d.total_envios > 0;
    } else if (dispatchFilter === 'email') {
      matchesDispatch = !!d && d.email_count > 0;
    } else if (dispatchFilter === 'popup') {
      matchesDispatch = !!d && d.popup_count > 0;
    } else if (dispatchFilter === 'with_discount') {
      matchesDispatch = !!d && d.discount_count > 0;
    } else if (dispatchFilter === 'no_discount') {
      matchesDispatch = !!d && d.total_envios > 0 && !d.last_has_discount;
    } else if (dispatchFilter === 'never') {
      matchesDispatch = !d || d.total_envios === 0;
    }

    return (
      matchesSearch &&
      matchesStatus &&
      matchesPlano &&
      matchesPagamento &&
      matchesEmail &&
      matchesRole &&
      matchesOnline &&
      matchesDispatch
    );
  });

  return (
    <div className="bandeira-workspace admin-users-page admin-page-shell">
      <div className="bandeira-main-panel admin-users-panel admin-main-card">
        
        {/* Header da Página */}
        <div
          className="bandeira-panel-header"
          style={{
            marginBottom: '6px',
            borderBottom: '1px solid #1f293d',
            paddingBottom: '14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ minWidth: 0 }}>
            <h2 style={{ fontSize: '23px', fontWeight: 600, color: '#f7fafc', margin: 0 }}>Gerenciamento de Clientes</h2>
            <p style={{ color: '#a0aec0', margin: '4px 0 0 0', fontSize: '13.5px' }}>Gerencie acessos, planos, produção dos usuários e audite e-mails inválidos retornados no Gmail.</p>
          </div>
          <div className="admin-segmented-tabs">
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              style={{
                padding: '8px 14px',
                borderRadius: '7px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '13px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                background: activeTab === 'users' ? '#2563eb' : 'transparent',
                color: activeTab === 'users' ? '#fff' : '#94a3b8',
              }}
            >
              <Users size={15} />
              Todos os Clientes ({users.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('invalid_emails')}
              style={{
                padding: '8px 14px',
                borderRadius: '7px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 600,
                fontSize: '13px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                background: activeTab === 'invalid_emails' ? '#dc2626' : 'transparent',
                color: activeTab === 'invalid_emails' ? '#fff' : '#fca5a5',
              }}
            >
              <MailWarning size={15} />
              E-mails Inválidos (Gmail)
              {invalidEmailsCount > 0 && (
                <span
                  style={{
                    background: activeTab === 'invalid_emails' ? 'rgba(255,255,255,0.22)' : 'rgba(239,68,68,0.22)',
                    color: '#fff',
                    borderRadius: '999px',
                    padding: '1px 8px',
                    fontSize: '11.5px',
                    fontWeight: 800,
                  }}
                >
                  {invalidEmailsCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {activeTab === 'invalid_emails' ? (
          <AdminInvalidEmailsPanel
            onUsersDeleted={() => void load()}
            onCountChange={(cnt) => setInvalidEmailsCount(cnt)}
          />
        ) : (
        <>

        {/* Relatório Total de Produção no Sistema (Usuários) */}
        {usoSistema && (
          <section
            className="admin-sub-card"
            style={{
              background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(17, 24, 39, 0.95) 100%)',
              border: '1px solid #26354f',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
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
                    flexShrink: 0,
                  }}
                >
                  <BarChart3 size={18} color="#c084fc" />
                </span>
                <div style={{ minWidth: 0 }}>
                  <h3 style={{ margin: 0, fontSize: '15.5px', fontWeight: 700, color: '#f8fafc' }}>
                    Relatório Total de Produção no Sistema (Usuários)
                  </h3>
                  <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#94a3b8' }}>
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
                  {usoSistema.usuarios_com_uso} cliente(s) com produção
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
                  {syncingGmail ? <Loader2 size={13} className="mold-import-spinner" /> : <Mail size={13} />}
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

            <div className="admin-production-grid">
              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #2e1065 0%, #4c1d95 100%)', border: '1px solid rgba(167, 139, 250, 0.3)' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#ede9fe' }}>Moldes (E-mail · Baixados · Salvos)</span>
                  <h3 className="admin-stat-value">
                    {usoSistema.moldes_enviados_email}{' '}
                    <span style={{ fontSize: '13px', fontWeight: 600, color: '#ddd6fe' }}>e-mail</span>
                  </h3>
                  <span className="admin-stat-sub" style={{ color: '#ddd6fe' }}>
                    <strong>{usoSistema.moldes_baixados}</strong> baix./imp. · <strong>{usoSistema.moldes_criados}</strong> salvos
                  </span>
                </div>
                <div className="admin-stat-icon"><Printer size={22} color="#ddd6fe" /></div>
              </div>

              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #064e3b 0%, #047857 100%)', border: '1px solid rgba(52, 211, 153, 0.3)' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#d1fae5' }}>Bandeiras (E-mail · Baixadas · Feitas)</span>
                  <h3 className="admin-stat-value">
                    {usoSistema.bandeiras_enviadas_email}{' '}
                    <span style={{ fontSize: '13px', fontWeight: 600, color: '#a7f3d0' }}>por e-mail</span>
                  </h3>
                  <span className="admin-stat-sub" style={{ color: '#a7f3d0' }}>
                    <strong>{usoSistema.bandeiras_baixadas}</strong> baixadas · <strong>{usoSistema.bandeiras_criadas}</strong> salvas
                  </span>
                </div>
                <div className="admin-stat-icon"><Flag size={22} color="#a7f3d0" /></div>
              </div>

              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #78350f 0%, #92400e 100%)', border: '1px solid rgba(251, 191, 36, 0.35)' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#fef3c7' }}>Lanternagem de Bojo</span>
                  <h3 className="admin-stat-value">
                    {usoSistema.lanternagem_criadas ?? 0}{' '}
                    <span style={{ fontSize: '13px', fontWeight: 600, color: '#fde68a' }}>salvas</span>
                  </h3>
                  <span className="admin-stat-sub" style={{ color: '#fde68a' }}>
                    <strong>{usoSistema.lanternagem_baixadas ?? 0}</strong> baixadas · <strong>{usoSistema.lanternagem_enviadas_email ?? 0}</strong> por e-mail
                  </span>
                </div>
                <div className="admin-stat-icon"><Hammer size={22} color="#fde68a" /></div>
              </div>

              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #0c4a6e 0%, #0369a1 100%)', border: '1px solid rgba(56, 189, 248, 0.3)' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#e0f2fe' }}>Total Enviados por E-mail</span>
                  <h3 className="admin-stat-value">{usoSistema.total_enviados_email}</h3>
                  <span className="admin-stat-sub" style={{ color: '#bae6fd' }}>
                    Moldes: <strong>{usoSistema.moldes_enviados_email}</strong> · Band.: <strong>{usoSistema.bandeiras_enviadas_email}</strong> · Painéis: <strong>{usoSistema.paineis_enviados_email}</strong>
                  </span>
                </div>
                <div className="admin-stat-icon"><Mail size={22} color="#bae6fd" /></div>
              </div>

              <div className="admin-stat-card" style={{ background: 'linear-gradient(135deg, #1e293b 0%, #0f172a 100%)', border: '1px solid #334155' }}>
                <div className="admin-stat-info">
                  <span className="admin-stat-label" style={{ color: '#cbd5e1' }}>Total Geral (Salvos + Baixados)</span>
                  <h3 className="admin-stat-value" style={{ color: '#38bdf8' }}>
                    {usoSistema.total_criados}{' '}
                    <span style={{ fontSize: '13px', fontWeight: 600, color: '#94a3b8' }}>salvos · {usoSistema.total_baixados} baix.</span>
                  </h3>
                  <span className="admin-stat-sub" style={{ color: '#94a3b8' }}>
                    Gaiolas/Pratos: <strong>{usoSistema.gaiola_prato_criados ?? usoSistema.outros_criados}</strong> · Painéis: <strong>{usoSistema.paineis_baixados}</strong> baix. / <strong>{usoSistema.paineis_enviados_email}</strong> e-mail
                  </span>
                </div>
                <div className="admin-stat-icon"><Download size={22} color="#38bdf8" /></div>
              </div>
            </div>
          </section>
        )}

        {/* Resumo de Contas (sem valores financeiros — faturamento fica na aba Dashboard) */}
        <div className="admin-stats-grid" style={{ marginBottom: '4px' }}>

          {/* Card Ativos */}
          <div className="admin-stat-card">
            <div className="admin-stat-info">
              <span className="admin-stat-label">Clientes Ativos</span>
              <h3 className="admin-stat-value" style={{ color: '#48bb78' }}>{stats.active}</h3>
            </div>
            <div className="admin-stat-icon" style={{ background: 'rgba(72,187,120,0.12)' }}><CheckCircle2 size={22} color="#48bb78" /></div>
          </div>

          {/* Card Pendentes */}
          <div className="admin-stat-card">
            <div className="admin-stat-info">
              <span className="admin-stat-label">Aguardando Pgto</span>
              <h3 className="admin-stat-value" style={{ color: '#ecc94b' }}>{stats.pending}</h3>
            </div>
            <div className="admin-stat-icon" style={{ background: 'rgba(236,201,75,0.12)' }}><Clock size={22} color="#ecc94b" /></div>
          </div>

          {/* Card Total */}
          <div className="admin-stat-card">
            <div className="admin-stat-info">
              <span className="admin-stat-label">Total Cadastrados</span>
              <h3 className="admin-stat-value">{stats.total}</h3>
            </div>
            <div className="admin-stat-icon" style={{ background: 'rgba(255,255,255,0.06)' }}><Users size={22} color="#a0aec0" /></div>
          </div>

        </div>

        {/* Barra de Filtros e Busca */}
        <div className="admin-filter-bar">
          
          {/* Busca por texto */}
          <div className="admin-filter-search">
            <Search size={16} color="#718096" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
            <input
              type="text"
              placeholder="Buscar por nome ou e-mail..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px 9px 36px',
                background: '#111622',
                border: '1px solid #2d3748',
                borderRadius: '7px',
                color: '#fff',
                fontSize: '13.5px',
                outline: 'none',
                boxSizing: 'border-box',
              }}
            />
          </div>

          {/* Filtro por Status */}
          <div className="admin-filter-select-wrap">
            <Filter size={14} color="#718096" />
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">Todos os Status</option>
              <option value="active">Ativos</option>
              <option value="expiring_soon">Próximos de vencer (7 dias)</option>
              <option value="pending">Aguardando pagamento</option>
              <option value="expired">Expirados</option>
              <option value="blocked">Bloqueados</option>
            </select>
          </div>

          {/* Filtro por Plano */}
          <div className="admin-filter-select-wrap">
            <Filter size={14} color="#718096" />
            <select value={planoFilter} onChange={(e) => setPlanoFilter(e.target.value)}>
              <option value="all">Todos os Planos</option>
              <option value="manual">Sem Plano / Manual</option>
              {planosDisponiveis.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </div>

          {/* Filtro por Pagamento */}
          <div className="admin-filter-select-wrap">
            <Filter size={14} color="#718096" />
            <select value={pagamentoFilter} onChange={(e) => setPagamentoFilter(e.target.value)}>
              <option value="all">Pagamento: Todos</option>
              <option value="gerou_nao_pagou">Gerou, não pagou</option>
              <option value="ok">Sem pendência</option>
            </select>
          </div>

          {/* Filtro por E-mail validado */}
          <div className="admin-filter-select-wrap">
            <Filter size={14} color="#718096" />
            <select value={emailFilter} onChange={(e) => setEmailFilter(e.target.value)}>
              <option value="all">E-mail: Todos</option>
              <option value="validado">Validado</option>
              <option value="nao_validado">Não validado</option>
            </select>
          </div>

          {/* Filtro por Papel */}
          <div className="admin-filter-select-wrap">
            <Filter size={14} color="#718096" />
            <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="all">Papel: Todos</option>
              <option value="user">Usuário</option>
              <option value="admin">Administrador</option>
            </select>
          </div>

          {/* Filtro por Online */}
          <div className="admin-filter-select-wrap">
            <Filter size={14} color="#718096" />
            <select value={onlineFilter} onChange={(e) => setOnlineFilter(e.target.value)}>
              <option value="all">Conexão: Todos</option>
              <option value="online">Online agora</option>
              <option value="offline">Offline</option>
            </select>
          </div>

          {/* Filtro por Disparos (E-mail / Pop-up / Desconto) */}
          <div className="admin-filter-select-wrap">
            <Filter size={14} color="#718096" />
            <select value={dispatchFilter} onChange={(e) => setDispatchFilter(e.target.value)}>
              <option value="all">Envios: Todos</option>
              <option value="sent">Já recebeu envio</option>
              <option value="email">Recebeu E-mail</option>
              <option value="popup">Recebeu Pop-up</option>
              <option value="with_discount">Enviado com desconto</option>
              <option value="no_discount">Enviado sem desconto</option>
              <option value="never">Nenhum envio ainda</option>
            </select>
          </div>

          {/* Limpar filtros + contador */}
          <div className="admin-filter-footer">
            <span style={{ color: '#94a3b8', fontSize: '12.5px', whiteSpace: 'nowrap', fontWeight: 600 }}>
              {filteredUsers.length} de {users.length} cliente(s)
            </span>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setStatusFilter('all');
                setPlanoFilter('all');
                setPagamentoFilter('all');
                setEmailFilter('all');
                setRoleFilter('all');
                setOnlineFilter('all');
                setDispatchFilter('all');
              }}
              style={{ padding: '7px 12px', background: '#2d3748', color: '#cbd5e0', border: '1px solid #4a5568', borderRadius: '6px', fontSize: '12.5px', cursor: 'pointer', whiteSpace: 'nowrap' }}
            >
              Limpar filtros
            </button>
          </div>

        </div>

        {/* Bloqueio de e-mails (blocklist) — bloquear por e-mail/ID caso queira */}
        <div style={{ marginBottom: '18px', background: '#161e2e', border: '1px solid #24304f', borderRadius: '12px', overflow: 'hidden' }}>
          <button
            type="button"
            onClick={() => setShowBlocklist((v) => !v)}
            style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', background: 'transparent', border: 'none', color: '#f7fafc', padding: '14px 16px', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              🚫 Bloqueio de e-mails
              {blockedEmails.length > 0 ? <span style={{ background: 'rgba(229,62,62,0.15)', color: '#f56565', borderRadius: '999px', padding: '2px 9px', fontSize: '12px' }}>{blockedEmails.length}</span> : null}
            </span>
            <span style={{ color: '#718096', fontSize: '13px' }}>{showBlocklist ? 'ocultar ▲' : 'mostrar ▼'}</span>
          </button>
          {showBlocklist && (
            <div style={{ padding: '0 16px 16px' }}>
              <p style={{ color: '#a0aec0', fontSize: '13px', margin: '0 0 12px' }}>
                E-mails aqui <strong>não conseguem logar</strong> nem <strong>criar conta nova</strong>. Bloquear um cliente na lista abaixo (botão <strong>Bloquear</strong>) já adiciona o e-mail dele aqui automaticamente.
              </p>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input
                  type="email"
                  value={blockInput}
                  onChange={(e) => { setBlockInput(e.target.value); setBlockErr(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') void handleBlockEmailManual(); }}
                  placeholder="email@dobloqueado.com"
                  style={{ flex: '1 1 240px', minWidth: 0, padding: '10px 12px', background: '#111622', border: '1px solid #2d3748', borderRadius: '8px', color: '#fff', fontSize: '14px', outline: 'none' }}
                />
                <button type="button" onClick={() => void handleBlockEmailManual()} disabled={blockBusy} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#e53e3e', color: '#fff', border: 'none', borderRadius: '8px', padding: '10px 18px', fontSize: '14px', fontWeight: 600, cursor: blockBusy ? 'default' : 'pointer', whiteSpace: 'nowrap' }}>
                  {blockBusy ? <Loader2 size={14} className="mold-import-spinner" /> : null} Bloquear e-mail
                </button>
              </div>
              {blockErr && <p className="mold-import-error" style={{ margin: '8px 0 0' }}>{blockErr}</p>}
              {blockedEmails.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '14px' }}>
                  {blockedEmails.map((b) => (
                    <div key={b.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', background: '#111622', border: '1px solid #2d3748', borderRadius: '8px', padding: '9px 12px' }}>
                      <span style={{ color: '#e2e8f0', fontSize: '13px', wordBreak: 'break-all' }}>
                        {b.email}{b.motivo ? <span style={{ color: '#718096' }}> · {b.motivo}</span> : null}
                      </span>
                      <button type="button" onClick={() => void handleUnblockEmail(b.email)} style={{ background: '#2d3748', color: '#90cdf4', border: '1px solid #4a5568', borderRadius: '6px', padding: '5px 12px', fontSize: '12px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>Desbloquear</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Tabela de Usuários */}
        {loading ? (
          <p className="bandeira-size-hint" style={{ padding: '24px 0', textAlign: 'center', color: '#a0aec0' }}>
            <Loader2 size={20} className="mold-import-spinner" style={{ marginRight: '8px' }} /> Carregando clientes...
          </p>
        ) : error ? (
          <p className="mold-import-error" style={{ color: '#e53e3e', textAlign: 'center', padding: '16px' }}>{error}</p>
        ) : filteredUsers.length === 0 ? (
          <div className="admin-users-empty">Nenhum cliente encontrado com os filtros aplicados.</div>
        ) : (
          <div className="admin-users-scroll-box">
            <div className="admin-users-list">
            {filteredUsers.map((u) => {
                    const isExp = isExpired(u);
                    let statusLabel = '';
                    let statusBg = '';
                    let statusColor = '';

                    if (u.status === 'active') {
                      if (isExp) {
                        statusLabel = 'Expirado';
                        statusBg = 'rgba(229, 62, 62, 0.1)';
                        statusColor = '#f56565';
                      } else {
                        statusLabel = 'Ativo';
                        statusBg = 'rgba(72, 187, 120, 0.1)';
                        statusColor = '#48bb78';
                      }
                    } else if (u.status === 'pending_payment') {
                      statusLabel = 'Aguardando Pgto';
                      statusBg = 'rgba(236, 201, 75, 0.1)';
                      statusColor = '#ecc94b';
                    } else {
                      statusLabel = 'Bloqueado';
                      statusBg = 'rgba(160, 174, 192, 0.1)';
                      statusColor = '#a0aec0';
                    }

              const emailOk = u.role === 'admin' || u.email_verified;

              return (
                <div key={u.id} className="admin-user-card">
                  {/* Topo: identidade + selos */}
                  <div className="admin-user-card-top">
                    <div className="admin-user-identity">
                      <span className="admin-user-name">{u.name}</span>
                      <span className="admin-user-email">{u.email}</span>
                      {u.session_device && <span className="admin-user-device">💻 {u.session_device}</span>}
                    </div>
                    <div className="admin-user-badges">
                      <span className="admin-badge" style={{ background: statusBg, color: statusColor }}>{statusLabel}</span>
                      {u.is_online ? (
                        <span className="admin-badge" style={{ background: 'rgba(72,187,120,0.15)', color: '#48bb78' }}>🟢 Online</span>
                      ) : u.last_activity ? (
                        <span className="admin-badge" style={{ background: 'rgba(237,137,54,0.12)', color: '#ed8936' }} title={`Última atividade: ${formatDataHora(u.last_activity)}`}>Offline</span>
                      ) : null}
                      {emailOk ? (
                        <span className="admin-badge" style={{ background: 'rgba(72,187,120,0.12)', color: '#48bb78' }}><CheckCircle2 size={12} /> E-mail</span>
                      ) : (
                        <span className="admin-badge" style={{ background: 'rgba(229,62,62,0.12)', color: '#f56565' }}><Clock size={12} /> E-mail ✗</span>
                      )}
                      {u.phone_verified ? (
                        <span className="admin-badge" style={{ background: 'rgba(37,211,102,0.14)', color: '#25d366' }}>📱 Tel. validado</span>
                      ) : u.phone ? (
                        <span className="admin-badge" style={{ background: 'rgba(229,62,62,0.12)', color: '#f56565' }}>📱 Tel. ✗</span>
                      ) : null}
                      {u.has_pending_payment && (
                        <span className="admin-badge" style={{ background: 'rgba(237,137,54,0.12)', color: '#ed8936' }} title="Gerou o pagamento (Pix) mas nunca efetuou">Gerou, não pagou</span>
                      )}
                      {u.dispatch_info && u.dispatch_info.total_envios > 0 && (
                        <>
                          {u.dispatch_info.email_count > 0 && (
                            <span
                              className="admin-badge"
                              style={{ background: 'rgba(56,189,248,0.16)', color: '#7dd3fc' }}
                              title={`Último envio: ${formatDataHora(u.dispatch_info.last_sent_at)} — ${u.dispatch_info.last_titulo}`}
                            >
                              ✉ E-mail enviado{u.dispatch_info.email_count > 1 ? ` (${u.dispatch_info.email_count})` : ''}
                            </span>
                          )}
                          {u.dispatch_info.popup_count > 0 && (
                            <span
                              className="admin-badge"
                              style={{ background: 'rgba(34,197,94,0.16)', color: '#86efac' }}
                              title={u.dispatch_info.last_popup_viewed ? 'Cliente já visualizou o pop-up' : 'Pop-up enviado (aguardando visualização)'}
                            >
                              🔔 Pop-up{u.dispatch_info.last_popup_viewed ? ' ✓ visto' : ' enviado'}
                            </span>
                          )}
                          {u.dispatch_info.last_has_discount ? (
                            <span
                              className="admin-badge"
                              style={{ background: 'rgba(234,179,8,0.18)', color: '#fde047' }}
                              title={`Cupom enviado: ${u.dispatch_info.last_cupom_codigo}`}
                            >
                              🎁 Com desconto{u.dispatch_info.last_cupom_percentual ? ` (${u.dispatch_info.last_cupom_percentual}% · ${u.dispatch_info.last_cupom_codigo})` : ''}
                            </span>
                          ) : (
                            <span className="admin-badge" style={{ background: 'rgba(148,163,184,0.14)', color: '#cbd5e1' }}>
                              Sem desconto
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Atividade ao vivo: qual aba/ferramenta o cliente está usando agora */}
                  {u.is_online && u.current_view && (
                    <div style={{ marginTop: '12px', display: 'inline-flex', alignItems: 'center', gap: '7px', background: 'rgba(66,153,225,0.12)', color: '#63b3ed', borderRadius: '9px', padding: '7px 13px', fontSize: '13px', fontWeight: 600 }}>
                      📍 Agora em: <strong style={{ color: '#90cdf4' }}>{u.current_view}</strong>
                    </div>
                  )}

                  {/* Meio: dados em grade rotulada */}
                  <div className="admin-user-meta">
                    <div className="admin-meta-item"><span>Telefone</span><strong style={{ color: u.phone ? '#e2e8f0' : '#718096' }}>{u.phone || '—'}</strong></div>
                    <div className="admin-meta-item"><span>Rede (IP)</span><strong style={{ color: u.last_ip ? '#e2e8f0' : '#718096', fontFamily: 'monospace' }}>{u.last_ip || '—'}</strong></div>
                    <div className="admin-meta-item"><span>Papel</span><strong style={{ color: u.role === 'admin' ? '#ecc94b' : '#e2e8f0' }}>{u.role === 'admin' ? 'Administrador' : 'Usuário'}</strong></div>
                    <div className="admin-meta-item"><span>Plano atual</span><strong>{u.plano_nome || 'Nenhum'}</strong></div>
                    <div className="admin-meta-item">
                      <span>Valor pago</span>
                      <strong style={{ color: u.valor_pago != null ? '#48bb78' : u.status === 'active' && !isExp ? '#38bdf8' : '#718096' }}>
                        {u.valor_pago != null
                          ? formatCurrency(u.valor_pago)
                          : u.status === 'active' && !isExp
                            ? 'Liberado manual / Teste'
                            : '—'}
                      </strong>
                    </div>
                    <div className="admin-meta-item"><span>Assinou em</span><strong>{u.access_started_at ? formatDataHora(u.access_started_at) : u.data_pagamento ? formatDataHora(u.data_pagamento) : '—'}</strong></div>
                    <div className="admin-meta-item"><span>Acesso até</span><strong>{u.access_expires_at ? formatDataHora(u.access_expires_at) : 'Sem limite'}</strong></div>
                    <div className="admin-meta-item"><span>Cadastrado em</span><strong>{formatDataHora(u.created_at)}</strong></div>
                    <div className="admin-meta-item">
                      <span>Último disparo</span>
                      <strong style={{ color: u.dispatch_info ? '#7dd3fc' : '#718096' }}>
                        {u.dispatch_info
                          ? `${formatDataHora(u.dispatch_info.last_sent_at)} (${u.dispatch_info.total_envios}x)`
                          : 'Nenhum envio'}
                      </strong>
                    </div>
                  </div>

                  {/* Relatório de Produção / Uso do cliente */}
                  {u.usage_stats && (
                    <div
                      style={{
                        marginTop: '12px',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: 'rgba(15, 23, 42, 0.72)',
                        border: '1px solid #1e293b',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        gap: '8px',
                        fontSize: '12px',
                      }}
                    >
                      <span style={{ fontWeight: 700, color: '#94a3b8', marginRight: '4px', fontSize: '11.5px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Produção:
                      </span>

                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '3px 9px',
                          borderRadius: '7px',
                          background: u.usage_stats.moldes_baixados + u.usage_stats.moldes_enviados_email + u.usage_stats.moldes_criados > 0
                            ? 'rgba(139, 92, 246, 0.16)'
                            : 'rgba(51, 65, 85, 0.35)',
                          border: u.usage_stats.moldes_baixados + u.usage_stats.moldes_enviados_email + u.usage_stats.moldes_criados > 0
                            ? '1px solid rgba(139, 92, 246, 0.38)'
                            : '1px solid rgba(71, 85, 105, 0.4)',
                          color: u.usage_stats.moldes_baixados + u.usage_stats.moldes_enviados_email + u.usage_stats.moldes_criados > 0
                            ? '#e9d5ff'
                            : '#94a3b8',
                        }}
                      >
                        <strong>Moldes:</strong>
                        <span>{u.usage_stats.moldes_baixados} imp/baix</span>
                        <span>·</span>
                        <span>{u.usage_stats.moldes_enviados_email} e-mail</span>
                        <span>·</span>
                        <span>{u.usage_stats.moldes_criados} salvos</span>
                      </span>

                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '3px 9px',
                          borderRadius: '7px',
                          background: u.usage_stats.bandeiras_criadas + u.usage_stats.bandeiras_baixadas + u.usage_stats.bandeiras_enviadas_email > 0
                            ? 'rgba(16, 185, 129, 0.15)'
                            : 'rgba(51, 65, 85, 0.35)',
                          border: u.usage_stats.bandeiras_criadas + u.usage_stats.bandeiras_baixadas + u.usage_stats.bandeiras_enviadas_email > 0
                            ? '1px solid rgba(16, 185, 129, 0.36)'
                            : '1px solid rgba(71, 85, 105, 0.4)',
                          color: u.usage_stats.bandeiras_criadas + u.usage_stats.bandeiras_baixadas + u.usage_stats.bandeiras_enviadas_email > 0
                            ? '#a7f3d0'
                            : '#94a3b8',
                        }}
                      >
                        <strong>Bandeiras:</strong>
                        <span>{u.usage_stats.bandeiras_criadas} feitas</span>
                        <span>·</span>
                        <span>{u.usage_stats.bandeiras_baixadas} baix</span>
                        <span>·</span>
                        <span>{u.usage_stats.bandeiras_enviadas_email} e-mail</span>
                      </span>

                      {((u.usage_stats.lanternagem_criadas ?? 0) > 0 ||
                        (u.usage_stats.lanternagem_baixadas ?? 0) > 0 ||
                        (u.usage_stats.lanternagem_enviadas_email ?? 0) > 0) && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '3px 9px',
                            borderRadius: '7px',
                            background: 'rgba(245, 158, 11, 0.14)',
                            border: '1px solid rgba(245, 158, 11, 0.35)',
                            color: '#fde68a',
                          }}
                        >
                          <strong>Lanternagem:</strong>
                          <span>{u.usage_stats.lanternagem_criadas ?? 0} salvas</span>
                          <span>·</span>
                          <span>{u.usage_stats.lanternagem_baixadas ?? 0} baix</span>
                          {(u.usage_stats.lanternagem_enviadas_email ?? 0) > 0 && (
                            <>
                              <span>·</span>
                              <span>{u.usage_stats.lanternagem_enviadas_email ?? 0} e-mail</span>
                            </>
                          )}
                        </span>
                      )}

                      {(u.usage_stats.paineis_baixados > 0 ||
                        u.usage_stats.paineis_enviados_email > 0 ||
                        u.usage_stats.outros_baixados > 0 ||
                        u.usage_stats.outros_criados > 0) && (
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '3px 9px',
                            borderRadius: '7px',
                            background: 'rgba(56, 189, 248, 0.14)',
                            border: '1px solid rgba(56, 189, 248, 0.35)',
                            color: '#bae6fd',
                          }}
                        >
                          <strong>Painéis/Outros:</strong>
                          <span>{u.usage_stats.paineis_baixados + u.usage_stats.outros_baixados} baix</span>
                          <span>·</span>
                          <span>{u.usage_stats.paineis_enviados_email + u.usage_stats.outros_enviados_email} e-mail</span>
                          {u.usage_stats.outros_criados > 0 && (
                            <>
                              <span>·</span>
                              <span>{u.usage_stats.outros_criados} salvos</span>
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Rodapé: ações */}
                  <div className="admin-user-actions-wrap">
                    {u.id === currentUser?.id ? (
                      <span className="admin-own-account">Sua conta</span>
                    ) : (
                      <UserRowActions target={u} onChanged={handleRowChanged} onOpenAccessModal={openAccessModal} />
                    )}
                  </div>
                </div>
              );
            })}
            </div>
          </div>
        )}
        </>
        )}
      </div>

      {accessModal ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 130,
            background: 'rgba(2, 6, 23, 0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={() => !modalBusy && setAccessModal(null)}
        >
          <div
            style={{
              width: 'min(560px, 100%)',
              maxHeight: '90vh',
              overflowY: 'auto',
              background: '#0f172a',
              border: '1px solid #1e293b',
              borderRadius: 16,
              padding: 20,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.55)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div>
                <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '1.08rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                  {accessModal.tab === 'trial' ? <Gift size={18} color="#34d399" /> : <Crown size={18} color="#60a5fa" />}
                  {accessModal.tab === 'trial' ? 'Liberar Teste Grátis' : 'Liberar Plano para o Cliente'}
                </h3>
                <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: '0.82rem' }}>
                  Cliente: <strong style={{ color: '#e2e8f0' }}>{accessModal.user.name}</strong> ({accessModal.user.email})
                </p>
              </div>
              <button
                type="button"
                onClick={() => !modalBusy && setAccessModal(null)}
                style={{
                  background: '#1e293b',
                  border: '1px solid #334155',
                  borderRadius: 8,
                  color: '#cbd5e1',
                  padding: '6px 10px',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <X size={15} />
                Fechar
              </button>
            </div>

            {/* Alternador entre Liberar Plano e Teste Grátis */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, background: '#0b1220', padding: 5, borderRadius: 10, border: '1px solid #1e293b' }}>
              <button
                type="button"
                onClick={() => setAccessModal((prev) => (prev ? { ...prev, tab: 'plan' } : null))}
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '0.84rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  background: accessModal.tab === 'plan' ? '#2563eb' : 'transparent',
                  color: accessModal.tab === 'plan' ? '#fff' : '#94a3b8',
                }}
              >
                <Crown size={15} />
                Liberar Plano
              </button>
              <button
                type="button"
                onClick={() => setAccessModal((prev) => (prev ? { ...prev, tab: 'trial' } : null))}
                style={{
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '0.84rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  background: accessModal.tab === 'trial' ? '#059669' : 'transparent',
                  color: accessModal.tab === 'trial' ? '#fff' : '#94a3b8',
                }}
              >
                <Gift size={15} />
                Teste Grátis
              </button>
            </div>

            {accessModal.tab === 'plan' ? (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1', textTransform: 'uppercase' }}>
                    1. Escolha qual plano liberar
                  </span>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
                    {planos.map((p) => {
                      const active = modalPlanoChoice === String(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setModalPlanoChoice(String(p.id));
                            if (p.dias_acesso > 0) setPlanDays(p.dias_acesso);
                          }}
                          style={{
                            textAlign: 'left',
                            padding: '11px 14px',
                            borderRadius: 10,
                            border: active ? '1.5px solid #3b82f6' : '1px solid #1e293b',
                            background: active ? 'rgba(37, 99, 235, 0.16)' : '#111827',
                            color: '#f8fafc',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 10,
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '0.9rem', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              {p.nome}
                              {p.carla_ia ? (
                                <span style={{ fontSize: '0.68rem', padding: '2px 7px', borderRadius: 999, background: 'rgba(16, 185, 129, 0.2)', color: '#6ee7b7' }}>
                                  IA Carla
                                </span>
                              ) : null}
                            </div>
                            <div style={{ fontSize: '0.76rem', color: '#94a3b8', marginTop: 2 }}>
                              Duração padrão: {p.dias_acesso} dias · {p.abas.length} ferramenta(s)
                            </div>
                          </div>
                          <strong style={{ color: '#93c5fd', fontSize: '0.92rem', whiteSpace: 'nowrap' }}>
                            {formatCurrency(p.valor)}
                          </strong>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => setModalPlanoChoice('manual')}
                      style={{
                        textAlign: 'left',
                        padding: '10px 14px',
                        borderRadius: 10,
                        border: modalPlanoChoice === 'manual' ? '1.5px solid #3b82f6' : '1px solid #1e293b',
                        background: modalPlanoChoice === 'manual' ? 'rgba(37, 99, 235, 0.16)' : '#111827',
                        color: '#e2e8f0',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>Acesso Completo (Sem vínculo a plano)</div>
                      <div style={{ fontSize: '0.74rem', color: '#94a3b8', marginTop: 2 }}>
                        Libera todas as abas manualmente sem marcar nome/valor de plano pago.
                      </div>
                    </button>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1', textTransform: 'uppercase' }}>
                    2. Tempo de acesso (dias)
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {[7, 15, 30, 60, 90, 180, 365].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setPlanDays(d)}
                        style={{
                          padding: '6px 11px',
                          borderRadius: 8,
                          border: planDays === d ? '1px solid #60a5fa' : '1px solid #334155',
                          background: planDays === d ? 'rgba(59, 130, 246, 0.25)' : '#111827',
                          color: planDays === d ? '#dbeafe' : '#cbd5e1',
                          fontSize: '0.78rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {d} dias
                      </button>
                    ))}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input
                      type="number"
                      min={1}
                      max={3650}
                      value={planDays}
                      onChange={(e) => setPlanDays(Math.max(0, Number(e.target.value) || 0))}
                      style={{
                        width: 110,
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: '1px solid #334155',
                        background: '#0b1220',
                        color: '#fff',
                        fontSize: '0.9rem',
                        fontWeight: 600,
                      }}
                    />
                    <span style={{ color: '#94a3b8', fontSize: '0.82rem' }}>
                      Válido até <strong style={{ color: '#93c5fd' }}>{formatExpiryPreview(planDays, 'days')}</strong>
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1', textTransform: 'uppercase' }}>
                    1. Escolha quanto tempo o teste grátis vai durar
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {[
                      { label: '2 horas', amount: 2, unit: 'hours' as const },
                      { label: '6 horas', amount: 6, unit: 'hours' as const },
                      { label: '12 horas', amount: 12, unit: 'hours' as const },
                      { label: '24 horas (1 dia)', amount: 24, unit: 'hours' as const },
                      { label: '3 dias', amount: 3, unit: 'days' as const },
                      { label: '7 dias', amount: 7, unit: 'days' as const },
                      { label: '15 dias', amount: 15, unit: 'days' as const },
                    ].map((preset) => {
                      const active = trialAmount === preset.amount && trialUnit === preset.unit;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => {
                            setTrialAmount(preset.amount);
                            setTrialUnit(preset.unit);
                          }}
                          style={{
                            padding: '7px 12px',
                            borderRadius: 8,
                            border: active ? '1px solid #34d399' : '1px solid #334155',
                            background: active ? 'rgba(16, 185, 129, 0.24)' : '#111827',
                            color: active ? '#d1fae5' : '#cbd5e1',
                            fontSize: '0.8rem',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                    <input
                      type="number"
                      min={1}
                      max={trialUnit === 'hours' ? 8760 : 3650}
                      value={trialAmount}
                      onChange={(e) => setTrialAmount(Math.max(0, Number(e.target.value) || 0))}
                      style={{
                        width: 100,
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: '1px solid #334155',
                        background: '#0b1220',
                        color: '#fff',
                        fontSize: '0.9rem',
                        fontWeight: 600,
                      }}
                    />
                    <select
                      value={trialUnit}
                      onChange={(e) => setTrialUnit(e.target.value === 'days' ? 'days' : 'hours')}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: '1px solid #334155',
                        background: '#0b1220',
                        color: '#fff',
                        fontSize: '0.86rem',
                        fontWeight: 600,
                      }}
                    >
                      <option value="hours">Horas</option>
                      <option value="days">Dias</option>
                    </select>
                    <span style={{ color: '#94a3b8', fontSize: '0.82rem' }}>
                      Expira em <strong style={{ color: '#6ee7b7' }}>{formatExpiryPreview(trialAmount, trialUnit)}</strong>
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#cbd5e1', textTransform: 'uppercase' }}>
                    2. Recursos liberados no teste
                  </span>
                  <select
                    value={trialPlanoChoice}
                    onChange={(e) => setTrialPlanoChoice(e.target.value)}
                    style={{
                      padding: '9px 11px',
                      borderRadius: 8,
                      border: '1px solid #334155',
                      background: '#0b1220',
                      color: '#fff',
                      fontSize: '0.86rem',
                    }}
                  >
                    {planos.map((p) => (
                      <option key={p.id} value={p.id}>
                        Recursos do plano: {p.nome} ({p.abas.length} abas{p.carla_ia ? ' + IA Carla' : ''})
                      </option>
                    ))}
                    <option value="manual">Acesso Completo (Todas as abas do sistema)</option>
                  </select>
                </div>
              </>
            )}

            {modalError ? <p style={{ margin: 0, color: '#f87171', fontSize: '0.84rem' }}>{modalError}</p> : null}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 6, borderTop: '1px solid #1e293b' }}>
              <button
                type="button"
                onClick={() => setAccessModal(null)}
                disabled={modalBusy}
                style={{
                  background: '#1e293b',
                  color: '#cbd5e1',
                  border: '1px solid #334155',
                  borderRadius: 8,
                  padding: '9px 15px',
                  fontSize: '0.86rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={modalBusy}
                onClick={() => void handleConfirmAccessModal()}
                style={{
                  background: accessModal.tab === 'trial' ? '#059669' : '#2563eb',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 8,
                  padding: '9px 18px',
                  fontSize: '0.88rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {modalBusy ? <Loader2 size={15} className="mold-import-spinner" /> : accessModal.tab === 'trial' ? <Gift size={15} /> : <Crown size={15} />}
                {accessModal.tab === 'trial' ? 'Liberar Teste Grátis Agora' : 'Confirmar e Liberar Plano'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
