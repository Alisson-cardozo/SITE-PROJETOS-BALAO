import { useCallback, useEffect, useState } from 'react';
import {
  Loader2,
  Send,
  Mail,
  Users,
  CheckCircle2,
  AlertTriangle,
  MessageSquare,
  Bell,
  Clock,
  Ticket,
  Sparkles,
  UserX,
  ShieldAlert,
  Megaphone,
  Zap,
  Target,
} from 'lucide-react';
import { AdminAutoDispatchPanel } from '../components/AdminAutoDispatchPanel';
import { CouponPricePreviewCard } from '../components/CouponPricePreviewCard';
import { api, ApiError } from '../lib/api';
import { isExpired } from '../lib/access';
import { useAuth } from '../lib/auth';
import type {
  Comunicado,
  ComunicadoAudienceCounts,
  ComunicadoAudienceType,
  Cupom,
  Plano,
  User,
} from '../types';

function formatDataHora(iso: string | null | undefined): string {
  if (!iso) return '-';
  const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) return iso;
  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

function formatDateBr(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function audienceBadge(type: string | undefined): { label: string; bg: string; color: string } {
  switch (type) {
    case 'expired':
      return { label: 'Vencidos', bg: 'rgba(237, 137, 54, 0.16)', color: '#fbd38d' };
    case 'expiring_soon':
      return { label: 'Próximos de vencer', bg: 'rgba(236, 201, 75, 0.16)', color: '#faf089' };
    case 'never_bought':
      return { label: 'Nunca assinaram', bg: 'rgba(56, 189, 248, 0.16)', color: '#7dd3fc' };
    case 'expired_or_pending':
      return { label: 'Vencidos + Sem pgto', bg: 'rgba(245, 101, 101, 0.16)', color: '#feb2b2' };
    case 'selected':
      return { label: 'Selecionados', bg: 'rgba(139, 92, 246, 0.16)', color: '#d8b4fe' };
    default:
      return { label: 'Todos', bg: 'rgba(56, 189, 248, 0.16)', color: '#bae6fd' };
  }
}

function isExpiringWithinDays(user: User, days: number): boolean {
  if (user.status !== 'active' || !user.access_expires_at) return false;
  const expTs = new Date(user.access_expires_at.replace(' ', 'T')).getTime();
  if (!Number.isFinite(expTs)) return false;
  const now = Date.now();
  return expTs > now && expTs <= now + days * 86_400_000;
}

type CommTab = 'geral' | 'automatico' | 'campanha';

export function AdminComunicadosPage() {
  const { token } = useAuth();
  const [activeTab, setActiveTab] = useState<CommTab>('geral');

  const [comunicados, setComunicados] = useState<Comunicado[]>([]);
  const [systemUsers, setSystemUsers] = useState<User[]>([]);
  const [cupons, setCupons] = useState<Cupom[]>([]);
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [counts, setCounts] = useState<ComunicadoAudienceCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Estados do formulário (usado em Comunicado Geral e Campanha Manual)
  const [titulo, setTitulo] = useState('');
  const [conteudo, setConteudo] = useState('');
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{
    target_count: number;
    sent: number;
    failed: number;
    send_email: boolean;
    show_popup: boolean;
    coupon_codigo?: string | null;
    coupon_percentual?: number | null;
    push?: { sent: number; failed: number; total: number };
  } | null>(null);

  // Público-alvo & canais
  const [geralAudience, setGeralAudience] = useState<'all' | 'selected'>('all');
  const [campanhaAudience, setCampanhaAudience] = useState<ComunicadoAudienceType>('expired');
  const [expiringDays, setExpiringDays] = useState<number>(3);
  const [expiredMinDays, setExpiredMinDays] = useState<number>(1);
  const [expiredMaxDays, setExpiredMaxDays] = useState<number>(10);
  const [sendEmail, setSendEmail] = useState<boolean>(true);
  const [showPopup, setShowPopup] = useState<boolean>(true);
  const [excludeInvalidEmails, setExcludeInvalidEmails] = useState<boolean>(true);

  // Seleção manual
  const [selectedEmails, setSelectedEmails] = useState<string[]>([]);
  const [searchUser, setSearchUser] = useState('');

  // Cupom de desconto (usado na aba Campanha — opcional e começa em "none" se quiser)
  const [couponMode, setCouponMode] = useState<'none' | 'quick' | 'existing'>('none');
  const [couponPercentual, setCouponPercentual] = useState<number>(10);
  const [couponCodigo, setCouponCodigo] = useState<string>('MINHA-RENOVACAO');
  const [couponCodigoEdited, setCouponCodigoEdited] = useState<boolean>(false);
  const [couponValidDays, setCouponValidDays] = useState<number>(7);
  const [selectedCouponId, setSelectedCouponId] = useState<number | ''>('');

  const loadCounts = useCallback(
    async (days: number, excludeInvalid: boolean, expMin: number, expMax: number) => {
      if (!token) return;
      try {
        const res = await api.adminComunicadoAudienceCounts(days, excludeInvalid, token, expMin, expMax);
        setCounts(res.data);
      } catch {
      }
    },
    [token]
  );

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [commRes, usersRes, cuponsRes, planosRes] = await Promise.all([
        api.adminListComunicados(token),
        api.adminListUsers(token),
        api.adminListCupons(token),
        api.adminListPlanos(token).catch(() => ({ data: [] as Plano[] })),
      ]);
      setComunicados(commRes.data);
      const clients = usersRes.data.filter((u) => u.role === 'user' && u.email);
      setSystemUsers(clients);
      setSelectedEmails(clients.map((u) => u.email));
      setCupons(cuponsRes.data);
      setPlanos(planosRes.data);
      const firstActive = cuponsRes.data.find((c) => c.ativo);
      if (firstActive && selectedCouponId === '') {
        setSelectedCouponId(firstActive.id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os dados.');
    } finally {
      setLoading(false);
    }
  }, [token, selectedCouponId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadCounts(expiringDays, excludeInvalidEmails, expiredMinDays, expiredMaxDays);
  }, [loadCounts, expiringDays, excludeInvalidEmails, expiredMinDays, expiredMaxDays]);

  const effectiveAudience: ComunicadoAudienceType =
    activeTab === 'geral' ? geralAudience : campanhaAudience;

  const effectiveCouponMode: 'none' | 'quick' | 'existing' =
    activeTab === 'geral' ? 'none' : couponMode;

  const handlePercentualChange = (pct: number) => {
    const safe = Math.max(1, Math.min(95, Math.round(pct || 0)));
    setCouponPercentual(safe);
    if (!couponCodigoEdited) {
      setCouponCodigo(`VOLTA${safe}`);
    }
  };

  const applyTemplate = (kind: 'expired_coupon' | 'expiring_soon' | 'never_bought') => {
    setActiveTab('campanha');
    setSendResult(null);
    if (kind === 'expired_coupon') {
      setCampanhaAudience('expired');
      setCouponMode('quick');
      setCouponPercentual(10);
      setCouponCodigo('MINHA-RENOVACAO');
      setCouponCodigoEdited(true);
      setSendEmail(true);
      setShowPopup(true);
      setTitulo('Renove com {{desconto}} OFF — de {{valor_original}} por apenas {{valor_com_desconto}}!');
      setConteudo(
        'Olá {{nome}},\n\nNotamos que o seu acesso ao Alisson Projetos venceu e queremos você de volta!\n\nPreparamos um cupom exclusivo de {{desconto}} OFF para sua renovação: de {{valor_original}}, você paga apenas {{valor_com_desconto}} usando o cupom {{cupom}}!\n\nClique no botão abaixo para renovar já com o seu desconto aplicado!'
      );
    } else if (kind === 'never_bought') {
      setCampanhaAudience('never_bought');
      setCouponMode('quick');
      setCouponPercentual(20);
      setCouponCodigo('MINHA-PRIMEIRA-ASSINATURA');
      setCouponCodigoEdited(true);
      setSendEmail(true);
      setShowPopup(true);
      setTitulo('Sua primeira assinatura com {{desconto}} OFF — de {{valor_original}} por apenas {{valor_com_desconto}}!');
      setConteudo(
        'Olá {{nome}},\n\nVimos que você já criou sua conta no Alisson Projetos, mas ainda não ativou um plano.\n\nLiberamos um cupom exclusivo de {{desconto}} OFF para a sua primeira assinatura: de {{valor_original}}, você paga apenas {{valor_com_desconto}} usando o cupom {{cupom}}!\n\nAtive agora e libere moldes taqueados, riscados, leque, bandeiras, painéis, lanternagem de bojo e muito mais!'
      );
    } else {
      setCampanhaAudience('expiring_soon');
      setCouponMode('none');
      setSendEmail(true);
      setShowPopup(true);
      setTitulo('Aviso: seu acesso ao Alisson Projetos vence em {{dias_restantes}}');
      setConteudo(
        'Olá {{nome}},\n\nSeu plano no Alisson Projetos está próximo de vencer (data prevista: {{data_vencimento}}).\n\nRenove com antecedência para continuar utilizando todas as ferramentas, moldes e projetos sem interrupção.'
      );
    }
  };

  const activeAudienceCount = (): number => {
    if (effectiveAudience === 'selected') return selectedEmails.length;
    if (!counts) return 0;
    if (effectiveAudience === 'expired') return counts.expired;
    if (effectiveAudience === 'expiring_soon') return counts.expiring_soon;
    if (effectiveAudience === 'never_bought') return counts.never_bought ?? 0;
    if (effectiveAudience === 'expired_or_pending') return counts.expired_or_pending;
    return counts.all;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    if (titulo.trim().length < 3) {
      alert('O título precisa ter pelo menos 3 caracteres.');
      return;
    }
    if (conteudo.trim().length < 5) {
      alert('A mensagem precisa ter pelo menos 5 caracteres.');
      return;
    }
    if (!sendEmail && !showPopup) {
      alert('Marque pelo menos um canal de envio: E-mail ou Pop-up no aplicativo.');
      return;
    }
    if (effectiveAudience === 'selected' && selectedEmails.length === 0) {
      alert('Selecione pelo menos 1 cliente para disparar.');
      return;
    }
    if (effectiveCouponMode === 'existing' && !selectedCouponId) {
      alert('Selecione um cupom ativo ou mude para "Escolher % agora".');
      return;
    }

    const estimated = activeAudienceCount();
    const channelLabel = [sendEmail ? 'E-mail' : null, showPopup ? 'Pop-up no app' : null].filter(Boolean).join(' + ');
    const couponSummary =
      effectiveCouponMode === 'quick'
        ? `\nCupom: ${couponCodigo || `VOLTA${couponPercentual}`} (${couponPercentual}% OFF)`
        : effectiveCouponMode === 'existing'
          ? `\nCupom existente #${selectedCouponId}`
          : '\nSem cupom (comunicado normal)';

    if (!window.confirm(`Confirmar disparo para ${estimated} cliente(s)?\nCanais: ${channelLabel}${couponSummary}`)) {
      return;
    }

    setSending(true);
    setSendResult(null);
    try {
      const response = await api.adminCreateComunicado(
        {
          titulo,
          conteudo,
          audience_type: effectiveAudience,
          expiring_days: effectiveAudience === 'expiring_soon' ? expiringDays : undefined,
          expired_min_days: effectiveAudience === 'expired' ? expiredMinDays : undefined,
          expired_max_days: effectiveAudience === 'expired' ? expiredMaxDays : undefined,
          send_email: sendEmail,
          show_popup: showPopup,
          exclude_invalid_emails: excludeInvalidEmails,
          emails: effectiveAudience === 'selected' ? selectedEmails : undefined,
          coupon_mode: effectiveCouponMode,
          coupon_id: effectiveCouponMode === 'existing' ? Number(selectedCouponId) : null,
          coupon_percentual: effectiveCouponMode === 'quick' ? couponPercentual : null,
          coupon_codigo: effectiveCouponMode === 'quick' ? couponCodigo.trim().toUpperCase() : null,
          coupon_valid_days: effectiveCouponMode === 'quick' && couponValidDays > 0 ? couponValidDays : null,
        },
        token
      );
      setSendResult({
        target_count: response.target_count,
        sent: response.email_stats.sent,
        failed: response.email_stats.failed,
        send_email: sendEmail,
        show_popup: showPopup,
        coupon_codigo: response.coupon?.codigo ?? null,
        coupon_percentual: response.coupon?.percentual ?? null,
        push: response.push_stats,
      });
      setTitulo('');
      setConteudo('');
      await Promise.all([load(), loadCounts(expiringDays, excludeInvalidEmails, expiredMinDays, expiredMaxDays)]);
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Falha ao enviar comunicado.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleUser = (email: string) => {
    setSelectedEmails((prev) =>
      prev.includes(email) ? prev.filter((e) => e !== email) : [...prev, email]
    );
  };

  const handleQuickSelect = (kind: 'all' | 'none' | 'expired' | 'expiring_soon' | 'active' | 'never_bought') => {
    if (kind === 'all') setSelectedEmails(systemUsers.map((u) => u.email));
    else if (kind === 'none') setSelectedEmails([]);
    else if (kind === 'expired') setSelectedEmails(systemUsers.filter((u) => u.status === 'active' && isExpired(u)).map((u) => u.email));
    else if (kind === 'expiring_soon') setSelectedEmails(systemUsers.filter((u) => isExpiringWithinDays(u, expiringDays)).map((u) => u.email));
    else if (kind === 'never_bought') setSelectedEmails(systemUsers.filter((u) => u.status === 'pending_payment').map((u) => u.email));
    else if (kind === 'active') setSelectedEmails(systemUsers.filter((u) => u.status === 'active' && !isExpired(u)).map((u) => u.email));
  };

  const filteredUsersForSelection = systemUsers.filter((u) => {
    const term = searchUser.toLowerCase();
    return u.name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term);
  });

  const activeCupons = cupons.filter((c) => c.ativo);

  const campanhaOptions: Array<{
    id: ComunicadoAudienceType;
    title: string;
    subtitle: string;
    count: number;
    accent: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'expired',
      title: 'Clientes Vencidos',
      subtitle: expiredMaxDays > 0 ? `De ${expiredMinDays} a ${expiredMaxDays} dias` : `Todos vencidos`,
      count: counts?.expired ?? 0,
      accent: '#ed8936',
      icon: <UserX size={16} color="#fbd38d" />,
    },
    {
      id: 'expiring_soon',
      title: 'Próximos de Vencer',
      subtitle: `Nos próximos ${expiringDays} dia(s)`,
      count: counts?.expiring_soon ?? 0,
      accent: '#ecc94b',
      icon: <Clock size={16} color="#faf089" />,
    },
    {
      id: 'never_bought',
      title: 'Nunca Assinaram',
      subtitle: 'Só criaram conta',
      count: counts?.never_bought ?? 0,
      accent: '#38bdf8',
      icon: <Users size={16} color="#7dd3fc" />,
    },
    {
      id: 'expired_or_pending',
      title: 'Vencidos + Sem Pgto',
      subtitle: 'Todos sem acesso ativo',
      count: counts?.expired_or_pending ?? 0,
      accent: '#f56565',
      icon: <AlertTriangle size={16} color="#feb2b2" />,
    },
    {
      id: 'selected',
      title: 'Selecionar Manual',
      subtitle: 'Escolher clientes',
      count: selectedEmails.length,
      accent: '#a78bfa',
      icon: <CheckCircle2 size={16} color="#c4b5fd" />,
    },
  ];

  const renderUserPicker = () => (
    <div
      style={{
        background: '#161e2e',
        border: '1px solid #2d3748',
        borderRadius: '8px',
        padding: '12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        maxHeight: '260px',
      }}
    >
      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          type="text"
          placeholder="Buscar cliente por nome ou e-mail..."
          value={searchUser}
          onChange={(e) => setSearchUser(e.target.value)}
          disabled={sending}
          style={{
            padding: '6px 10px',
            background: '#111622',
            border: '1px solid #2d3748',
            borderRadius: '6px',
            color: '#fff',
            fontSize: '13px',
            flex: '1 1 180px',
            outline: 'none',
          }}
        />
        <button type="button" onClick={() => handleQuickSelect('expired')} style={{ background: 'rgba(237,137,54,0.2)', color: '#fbd38d', border: '1px solid rgba(237,137,54,0.4)', padding: '5px 8px', borderRadius: '6px', cursor: 'pointer', fontSize: '11.5px', fontWeight: 600 }}>Vencidos</button>
        <button type="button" onClick={() => handleQuickSelect('expiring_soon')} style={{ background: 'rgba(236,201,75,0.2)', color: '#faf089', border: '1px solid rgba(236,201,75,0.4)', padding: '5px 8px', borderRadius: '6px', cursor: 'pointer', fontSize: '11.5px', fontWeight: 600 }}>Próx. vencer</button>
        <button type="button" onClick={() => handleQuickSelect('never_bought')} style={{ background: 'rgba(56,189,248,0.2)', color: '#7dd3fc', border: '1px solid rgba(56,189,248,0.4)', padding: '5px 8px', borderRadius: '6px', cursor: 'pointer', fontSize: '11.5px', fontWeight: 600 }}>Nunca assinaram</button>
        <button type="button" onClick={() => handleQuickSelect('active')} style={{ background: 'rgba(72,187,120,0.2)', color: '#86efac', border: '1px solid rgba(72,187,120,0.4)', padding: '5px 8px', borderRadius: '6px', cursor: 'pointer', fontSize: '11.5px', fontWeight: 600 }}>Ativos</button>
        <button type="button" onClick={() => handleQuickSelect('all')} style={{ background: '#2d3748', color: '#fff', border: 'none', padding: '5px 8px', borderRadius: '6px', cursor: 'pointer', fontSize: '11.5px' }}>Todos</button>
        <button type="button" onClick={() => handleQuickSelect('none')} style={{ background: '#2d3748', color: '#fff', border: 'none', padding: '5px 8px', borderRadius: '6px', cursor: 'pointer', fontSize: '11.5px' }}>Nenhum</button>
      </div>

      <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', paddingRight: '4px', flex: 1 }}>
        {filteredUsersForSelection.length === 0 ? (
          <span style={{ color: '#718096', fontSize: '12px', fontStyle: 'italic', textAlign: 'center', padding: '12px' }}>
            Nenhum cliente encontrado.
          </span>
        ) : (
          filteredUsersForSelection.map((u) => {
            const isChecked = selectedEmails.includes(u.email);
            const exp = u.status === 'active' && isExpired(u);
            let statusLabel = 'Pendente';
            let statusBg = 'rgba(236, 201, 75, 0.12)';
            let statusColor = '#ecc94b';
            if (u.status === 'active' && exp) {
              statusLabel = 'Expirado';
              statusBg = 'rgba(237, 137, 54, 0.16)';
              statusColor = '#fbd38d';
            } else if (u.status === 'active') {
              statusLabel = 'Ativo';
              statusBg = 'rgba(72, 187, 120, 0.12)';
              statusColor = '#48bb78';
            } else if (u.status === 'blocked') {
              statusLabel = 'Bloqueado';
              statusBg = 'rgba(229, 62, 62, 0.12)';
              statusColor = '#e53e3e';
            }
            return (
              <label
                key={u.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '6px 8px',
                  borderRadius: '4px',
                  background: isChecked ? 'rgba(49,130,206,0.14)' : 'transparent',
                  cursor: 'pointer',
                }}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => handleToggleUser(u.email)}
                  disabled={sending}
                  style={{ cursor: 'pointer' }}
                />
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                    <span style={{ color: '#fff', fontSize: '13px', fontWeight: 500 }}>{u.name}</span>
                    <span style={{ fontSize: '9.5px', fontWeight: 700, padding: '2px 5px', borderRadius: '3px', background: statusBg, color: statusColor, textTransform: 'uppercase' }}>
                      {statusLabel}
                    </span>
                    {u.access_expires_at && (
                      <span style={{ fontSize: '10.5px', color: '#94a3b8' }}>vence: {formatDateBr(u.access_expires_at)}</span>
                    )}
                  </div>
                  <span style={{ color: '#718096', fontSize: '11px' }}>{u.email}</span>
                </div>
              </label>
            );
          })
        )}
      </div>
    </div>
  );

  return (
    <div className="bandeira-workspace" style={{ padding: '24px' }}>
      <div style={{ width: '100%', maxWidth: '1260px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
        {/* Cabeçalho + 3 Abas Organizadas */}
        <div
          style={{
            background: '#111622',
            border: '1px solid #1f293d',
            borderRadius: '12px',
            padding: '20px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <h2 style={{ fontSize: '23px', fontWeight: 700, color: '#f7fafc', margin: 0 }}>
                Central de Comunicação e Disparos
              </h2>
              <p style={{ color: '#a0aec0', margin: '4px 0 0 0', fontSize: '13.5px' }}>
                Envie comunicados simples para todos, configure disparos automáticos de vencimento ou faça campanhas com cupom de desconto.
              </p>
            </div>
          </div>

          {/* Seletor de 3 Abas */}
          <div
            style={{
              display: 'flex',
              gap: '8px',
              flexWrap: 'wrap',
              background: '#0b0f18',
              padding: '6px',
              borderRadius: '10px',
              border: '1px solid #1f293d',
            }}
          >
            <button
              type="button"
              onClick={() => { setActiveTab('geral'); setSendResult(null); }}
              style={{
                flex: '1 1 200px',
                padding: '10px 14px',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 700,
                fontSize: '13.5px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                background: activeTab === 'geral' ? '#2563eb' : 'transparent',
                color: activeTab === 'geral' ? '#fff' : '#94a3b8',
              }}
            >
              <Megaphone size={16} />
              Comunicado Geral (Sem Cupom)
            </button>

            <button
              type="button"
              onClick={() => { setActiveTab('automatico'); setSendResult(null); }}
              style={{
                flex: '1 1 220px',
                padding: '10px 14px',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 700,
                fontSize: '13.5px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                background: activeTab === 'automatico' ? '#ca8a04' : 'transparent',
                color: activeTab === 'automatico' ? '#fff' : '#fde047',
              }}
            >
              <Zap size={16} />
              Disparos Automáticos (Vencimento)
            </button>

            <button
              type="button"
              onClick={() => { setActiveTab('campanha'); setSendResult(null); }}
              style={{
                flex: '1 1 220px',
                padding: '10px 14px',
                borderRadius: '8px',
                border: 'none',
                cursor: 'pointer',
                fontWeight: 700,
                fontSize: '13.5px',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                background: activeTab === 'campanha' ? '#16a34a' : 'transparent',
                color: activeTab === 'campanha' ? '#fff' : '#86efac',
              }}
            >
              <Target size={16} />
              Campanha Manual / Cupom
            </button>
          </div>
        </div>

        {/* ABA 2: DISPAROS AUTOMÁTICOS */}
        {activeTab === 'automatico' ? (
          <AdminAutoDispatchPanel />
        ) : (
          /* ABAS 1 E 3: COMUNICADO GERAL OU CAMPANHA MANUAL + HISTÓRICO */
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(360px, 1.35fr) minmax(300px, 0.9fr)', gap: '20px', alignItems: 'start' }}>
            <div style={{ background: '#111622', border: '1px solid #1f293d', borderRadius: '12px', padding: '22px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <h3 style={{ fontSize: '17px', fontWeight: 700, color: '#f7fafc', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  {activeTab === 'geral' ? (
                    <>
                      <Megaphone size={18} color="#38bdf8" />
                      Novo Comunicado para Clientes
                    </>
                  ) : (
                    <>
                      <Target size={18} color="#4ade80" />
                      Campanha Manual (Vencidos / Próximos / Cupom)
                    </>
                  )}
                </h3>

                {activeTab === 'campanha' && (
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => applyTemplate('never_bought')}
                      style={{
                        background: 'rgba(56, 189, 248, 0.14)',
                        border: '1px solid rgba(56, 189, 248, 0.4)',
                        color: '#7dd3fc',
                        borderRadius: '7px',
                        padding: '6px 10px',
                        fontSize: '12px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      ✨ Modelo: Nunca Assinaram
                    </button>
                    <button
                      type="button"
                      onClick={() => applyTemplate('expired_coupon')}
                      style={{
                        background: 'rgba(34, 197, 94, 0.14)',
                        border: '1px solid rgba(34, 197, 94, 0.4)',
                        color: '#86efac',
                        borderRadius: '7px',
                        padding: '6px 10px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      <Sparkles size={13} /> Modelo: Vencidos + Cupom
                    </button>
                    <button
                      type="button"
                      onClick={() => applyTemplate('expiring_soon')}
                      style={{
                        background: 'rgba(236, 201, 75, 0.14)',
                        border: '1px solid rgba(236, 201, 75, 0.4)',
                        color: '#faf089',
                        borderRadius: '7px',
                        padding: '6px 10px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                      }}
                    >
                      <Clock size={13} /> Modelo: Próximo de Vencer
                    </button>
                  </div>
                )}
              </div>

              <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                {/* Público-alvo conforme a aba */}
                {activeTab === 'geral' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <label style={{ fontSize: '12.5px', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase' }}>
                      1. Quem vai receber o comunicado?
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      <button
                        type="button"
                        onClick={() => setGeralAudience('all')}
                        style={{
                          padding: '11px 13px',
                          borderRadius: '9px',
                          cursor: 'pointer',
                          textAlign: 'left',
                          background: geralAudience === 'all' ? 'rgba(37, 99, 235, 0.2)' : '#161e2e',
                          border: geralAudience === 'all' ? '1.5px solid #38bdf8' : '1px solid #26334d',
                          color: '#f8fafc',
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: '13.5px', display: 'flex', justifyContent: 'space-between' }}>
                          <span>Todos os Clientes</span>
                          <span style={{ color: '#7dd3fc' }}>{counts?.all ?? systemUsers.length}</span>
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '2px' }}>Aviso geral sem cupom</div>
                      </button>

                      <button
                        type="button"
                        onClick={() => setGeralAudience('selected')}
                        style={{
                          padding: '11px 13px',
                          borderRadius: '9px',
                          cursor: 'pointer',
                          textAlign: 'left',
                          background: geralAudience === 'selected' ? 'rgba(139, 92, 246, 0.2)' : '#161e2e',
                          border: geralAudience === 'selected' ? '1.5px solid #a78bfa' : '1px solid #26334d',
                          color: '#f8fafc',
                        }}
                      >
                        <div style={{ fontWeight: 700, fontSize: '13.5px', display: 'flex', justifyContent: 'space-between' }}>
                          <span>Apenas Selecionados</span>
                          <span style={{ color: '#c4b5fd' }}>{selectedEmails.length}</span>
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#94a3b8', marginTop: '2px' }}>Escolher manualmente</div>
                      </button>
                    </div>
                    {geralAudience === 'selected' && renderUserPicker()}
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <label style={{ fontSize: '12.5px', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase' }}>
                      1. Público da Campanha
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: '8px' }}>
                      {campanhaOptions.map((opt) => {
                        const active = campanhaAudience === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={sending}
                            onClick={() => setCampanhaAudience(opt.id)}
                            style={{
                              textAlign: 'left',
                              padding: '10px 12px',
                              borderRadius: '9px',
                              cursor: 'pointer',
                              background: active ? 'rgba(37, 99, 235, 0.18)' : '#161e2e',
                              border: active ? `1.5px solid ${opt.accent}` : '1px solid #26334d',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '4px',
                            }}
                          >
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#f8fafc', fontSize: '13px', fontWeight: 700 }}>
                              {opt.icon} {opt.title}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                              <span style={{ fontSize: '11.5px', color: '#94a3b8' }}>{opt.subtitle}</span>
                              <span style={{ fontSize: '11.5px', fontWeight: 800, padding: '1px 7px', borderRadius: '999px', background: 'rgba(15, 23, 42, 0.85)', color: opt.accent }}>
                                {opt.count}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {campanhaAudience === 'expired' && (
                      <div style={{ background: 'rgba(237, 137, 54, 0.08)', border: '1px solid rgba(237, 137, 54, 0.35)', borderRadius: '8px', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ color: '#fbd38d', fontSize: '12.5px', fontWeight: 700 }}>Faixa de vencimento:</span>
                        <button
                          type="button"
                          onClick={() => { setExpiredMinDays(1); setExpiredMaxDays(10); }}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            border: expiredMinDays === 1 && expiredMaxDays === 10 ? '1px solid #ed8936' : '1px solid #334155',
                            background: expiredMinDays === 1 && expiredMaxDays === 10 ? 'rgba(237, 137, 54, 0.24)' : '#111622',
                            color: expiredMinDays === 1 && expiredMaxDays === 10 ? '#fbd38d' : '#cbd5e1',
                          }}
                        >
                          1 a 10 dias vencido
                        </button>
                        <button
                          type="button"
                          onClick={() => { setExpiredMinDays(0); setExpiredMaxDays(0); }}
                          style={{
                            padding: '4px 10px',
                            borderRadius: '6px',
                            fontSize: '12px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            border: expiredMaxDays === 0 ? '1px solid #ed8936' : '1px solid #334155',
                            background: expiredMaxDays === 0 ? 'rgba(237, 137, 54, 0.24)' : '#111622',
                            color: expiredMaxDays === 0 ? '#fbd38d' : '#cbd5e1',
                          }}
                        >
                          Todos vencidos ({counts?.expired_all ?? 0})
                        </button>
                        <span style={{ fontSize: '12px', color: '#94a3b8' }}>De</span>
                        <input
                          type="number"
                          min={0}
                          max={365}
                          value={expiredMinDays}
                          onChange={(e) => setExpiredMinDays(Math.max(0, Math.min(365, Number(e.target.value) || 0)))}
                          style={{ width: '56px', padding: '4px 7px', background: '#0b0f18', border: '1px solid #334155', borderRadius: '6px', color: '#fff', fontSize: '12.5px' }}
                        />
                        <span style={{ fontSize: '12px', color: '#94a3b8' }}>até</span>
                        <input
                          type="number"
                          min={0}
                          max={365}
                          value={expiredMaxDays}
                          onChange={(e) => setExpiredMaxDays(Math.max(0, Math.min(365, Number(e.target.value) || 0)))}
                          style={{ width: '56px', padding: '4px 7px', background: '#0b0f18', border: '1px solid #334155', borderRadius: '6px', color: '#fff', fontSize: '12.5px' }}
                        />
                        <span style={{ fontSize: '11.5px', color: '#94a3b8' }}>dias (0 = sem limite)</span>
                      </div>
                    )}

                    {campanhaAudience === 'expiring_soon' && (
                      <div style={{ background: 'rgba(236, 201, 75, 0.08)', border: '1px solid rgba(236, 201, 75, 0.3)', borderRadius: '8px', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ color: '#faf089', fontSize: '13px', fontWeight: 600 }}>Vencendo nos próximos:</span>
                        {[1, 3, 5, 7, 15, 30].map((d) => (
                          <button
                            key={d}
                            type="button"
                            onClick={() => setExpiringDays(d)}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              border: expiringDays === d ? '1px solid #ecc94b' : '1px solid #334155',
                              background: expiringDays === d ? 'rgba(236, 201, 75, 0.22)' : '#111622',
                              color: expiringDays === d ? '#fef08a' : '#cbd5e1',
                            }}
                          >
                            {d} {d === 1 ? 'dia' : 'dias'}
                          </button>
                        ))}
                        <input
                          type="number"
                          min={1}
                          max={90}
                          value={expiringDays}
                          onChange={(e) => setExpiringDays(Math.max(1, Math.min(90, Number(e.target.value) || 1)))}
                          style={{ width: '62px', padding: '4px 8px', background: '#0b0f18', border: '1px solid #334155', borderRadius: '6px', color: '#fff', fontSize: '12.5px' }}
                        />
                      </div>
                    )}

                    {campanhaAudience === 'selected' && renderUserPicker()}
                  </div>
                )}

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#cbd5e1', fontSize: '12.5px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={excludeInvalidEmails}
                    onChange={(e) => setExcludeInvalidEmails(e.target.checked)}
                    disabled={sending}
                  />
                  <span>
                    Pular e-mails inválidos detectados no Gmail
                    {(counts?.invalid_emails_count ?? 0) > 0 && (
                      <strong style={{ color: '#fca5a5', marginLeft: '5px' }}>
                        ({counts?.invalid_emails_count} detectado(s))
                      </strong>
                    )}
                  </span>
                </label>

                {/* Canais */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', borderTop: '1px solid #1f293d', paddingTop: '14px' }}>
                  <label style={{ fontSize: '12.5px', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase' }}>
                    2. Canais de Envio
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '10px 12px',
                        borderRadius: '9px',
                        cursor: 'pointer',
                        background: sendEmail ? 'rgba(56, 189, 248, 0.14)' : '#161e2e',
                        border: sendEmail ? '1.5px solid #38bdf8' : '1px solid #26334d',
                      }}
                    >
                      <input type="checkbox" checked={sendEmail} onChange={(e) => setSendEmail(e.target.checked)} disabled={sending} />
                      <Mail size={17} color={sendEmail ? '#38bdf8' : '#64748b'} />
                      <div>
                        <div style={{ color: '#f8fafc', fontSize: '13px', fontWeight: 700 }}>Enviar por E-mail</div>
                        <div style={{ color: '#94a3b8', fontSize: '11px' }}>Caixa de entrada do cliente</div>
                      </div>
                    </label>

                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '10px 12px',
                        borderRadius: '9px',
                        cursor: 'pointer',
                        background: showPopup ? 'rgba(34, 197, 94, 0.14)' : '#161e2e',
                        border: showPopup ? '1.5px solid #22c55e' : '1px solid #26334d',
                      }}
                    >
                      <input type="checkbox" checked={showPopup} onChange={(e) => setShowPopup(e.target.checked)} disabled={sending} />
                      <Bell size={17} color={showPopup ? '#4ade80' : '#64748b'} />
                      <div>
                        <div style={{ color: '#f8fafc', fontSize: '13px', fontWeight: 700 }}>Pop-up no Aplicativo</div>
                        <div style={{ color: '#94a3b8', fontSize: '11px' }}>Aparece apenas ao público acima</div>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Cupom — aparece APENAS na aba Campanha Manual (nunca polui o Comunicado Geral) */}
                {activeTab === 'campanha' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '1px solid #1f293d', paddingTop: '14px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                      <label style={{ fontSize: '12.5px', color: '#86efac', fontWeight: 700, textTransform: 'uppercase', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <Ticket size={15} /> 3. Cupom de Desconto (Opcional)
                      </label>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {(
                          [
                            { id: 'none', label: 'Sem cupom' },
                            { id: 'quick', label: 'Escolher % agora' },
                            { id: 'existing', label: 'Usar cupom salvo' },
                          ] as const
                        ).map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => setCouponMode(m.id)}
                            disabled={sending}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '7px',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                              border: couponMode === m.id ? '1px solid #22c55e' : '1px solid #2d3748',
                              background: couponMode === m.id ? 'rgba(34, 197, 94, 0.18)' : '#161e2e',
                              color: couponMode === m.id ? '#86efac' : '#94a3b8',
                            }}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {couponMode === 'quick' && (
                      <div style={{ background: 'rgba(22, 101, 52, 0.12)', border: '1px solid rgba(34, 197, 94, 0.35)', borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '12.5px', color: '#cbd5e1', fontWeight: 600, marginRight: '4px' }}>Desconto:</span>
                          {[10, 15, 20, 25, 30, 50].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() => handlePercentualChange(pct)}
                              style={{
                                padding: '5px 10px',
                                borderRadius: '6px',
                                fontSize: '12.5px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                border: couponPercentual === pct ? '1px solid #4ade80' : '1px solid #334155',
                                background: couponPercentual === pct ? '#16a34a' : '#0b0f18',
                                color: '#fff',
                              }}
                            >
                              {pct}%
                            </button>
                          ))}
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                          <div>
                            <label style={{ display: 'block', fontSize: '11.5px', color: '#94a3b8', marginBottom: '4px' }}>Desconto (%)</label>
                            <input
                              type="number"
                              min={1}
                              max={95}
                              value={couponPercentual}
                              onChange={(e) => handlePercentualChange(Number(e.target.value))}
                              style={{ width: '100%', padding: '8px 10px', background: '#0b0f18', border: '1px solid #2d3748', borderRadius: '6px', color: '#4ade80', fontWeight: 700, fontSize: '14px', boxSizing: 'border-box' }}
                            />
                          </div>
                          <div>
                            <label style={{ display: 'block', fontSize: '11.5px', color: '#94a3b8', marginBottom: '4px' }}>Código</label>
                            <input
                              type="text"
                              value={couponCodigo}
                              onChange={(e) => {
                                setCouponCodigoEdited(true);
                                setCouponCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''));
                              }}
                              style={{ width: '100%', padding: '8px 10px', background: '#0b0f18', border: '1px solid #2d3748', borderRadius: '6px', color: '#fff', fontFamily: 'monospace', fontWeight: 700, fontSize: '14px', boxSizing: 'border-box' }}
                            />
                          </div>
                          <div>
                            <label style={{ display: 'block', fontSize: '11.5px', color: '#94a3b8', marginBottom: '4px' }}>Validade</label>
                            <select
                              value={couponValidDays}
                              onChange={(e) => setCouponValidDays(Number(e.target.value))}
                              style={{ width: '100%', padding: '8px 10px', background: '#0b0f18', border: '1px solid #2d3748', borderRadius: '6px', color: '#fff', fontSize: '13px', boxSizing: 'border-box' }}
                            >
                              <option value={3}>Válido por 3 dias</option>
                              <option value={7}>Válido por 7 dias</option>
                              <option value={15}>Válido por 15 dias</option>
                              <option value={30}>Válido por 30 dias</option>
                              <option value={0}>Sem data limite</option>
                            </select>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => {
                              setCouponPercentual(20);
                              setCouponCodigo('MINHA-PRIMEIRA-ASSINATURA');
                              setCouponCodigoEdited(true);
                            }}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              border: couponCodigo === 'MINHA-PRIMEIRA-ASSINATURA' ? '1px solid #38bdf8' : '1px solid #334155',
                              background: couponCodigo === 'MINHA-PRIMEIRA-ASSINATURA' ? 'rgba(56, 189, 248, 0.22)' : '#0b0f18',
                              color: '#bae6fd',
                            }}
                          >
                            1ª Assinatura: MINHA-PRIMEIRA-ASSINATURA (20% OFF)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCouponPercentual(10);
                              setCouponCodigo('MINHA-RENOVACAO');
                              setCouponCodigoEdited(true);
                            }}
                            style={{
                              padding: '4px 10px',
                              borderRadius: '6px',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              border: couponCodigo === 'MINHA-RENOVACAO' ? '1px solid #4ade80' : '1px solid #334155',
                              background: couponCodigo === 'MINHA-RENOVACAO' ? 'rgba(34, 197, 94, 0.22)' : '#0b0f18',
                              color: '#86efac',
                            }}
                          >
                            Renovação: MINHA-RENOVACAO (10% OFF)
                          </button>
                        </div>

                        <CouponPricePreviewCard
                          planos={planos}
                          percentual={couponPercentual}
                          codigo={couponCodigo}
                        />
                      </div>
                    )}

                    {couponMode === 'existing' && (
                      <div style={{ background: '#161e2e', border: '1px solid #2d3748', borderRadius: '8px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        {activeCupons.length === 0 ? (
                          <span style={{ color: '#fca5a5', fontSize: '13px' }}>Nenhum cupom ativo. Use "Escolher % agora".</span>
                        ) : (
                          <>
                            <select
                              value={selectedCouponId}
                              onChange={(e) => setSelectedCouponId(Number(e.target.value))}
                              style={{ width: '100%', padding: '9px 10px', background: '#0b0f18', border: '1px solid #2d3748', borderRadius: '6px', color: '#fff', fontSize: '13.5px' }}
                            >
                              {activeCupons.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.codigo} — {c.percentual}% OFF ({c.nome})
                                </option>
                              ))}
                            </select>
                            {(() => {
                              const picked = activeCupons.find((c) => c.id === Number(selectedCouponId));
                              if (!picked) return null;
                              return (
                                <CouponPricePreviewCard
                                  planos={planos}
                                  percentual={picked.percentual}
                                  codigo={picked.codigo}
                                  planOverrides={picked.planos}
                                />
                              );
                            })()}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Título e Mensagem */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', borderTop: '1px solid #1f293d', paddingTop: '14px' }}>
                  <label style={{ fontSize: '12.5px', color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase' }}>
                    {activeTab === 'geral' ? '3. Título e Mensagem' : '4. Título e Mensagem'}
                  </label>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontSize: '12.5px', color: '#cbd5e1', fontWeight: 500 }}>Título / Assunto</label>
                    <input
                      type="text"
                      placeholder={activeTab === 'geral' ? 'Ex: Nova atualização no sistema Alisson Projetos!' : 'Ex: Volte para o Alisson Projetos com {{desconto}} de desconto!'}
                      value={titulo}
                      onChange={(e) => setTitulo(e.target.value)}
                      required
                      disabled={sending}
                      style={{ padding: '10px 12px', background: '#161e2e', border: '1px solid #2d3748', borderRadius: '6px', color: '#fff', fontSize: '14px', outline: 'none' }}
                    />
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <label style={{ fontSize: '12.5px', color: '#cbd5e1', fontWeight: 500 }}>Mensagem</label>
                    <textarea
                      placeholder={activeTab === 'geral' ? 'Escreva seu comunicado para os clientes...' : 'Escreva a mensagem (você pode usar {{nome}}, {{cupom}}, {{desconto}}, {{data_vencimento}})...'}
                      value={conteudo}
                      onChange={(e) => setConteudo(e.target.value)}
                      required
                      disabled={sending}
                      rows={6}
                      style={{ padding: '10px 12px', background: '#161e2e', border: '1px solid #2d3748', borderRadius: '6px', color: '#fff', fontSize: '14px', outline: 'none', resize: 'vertical', fontFamily: 'inherit' }}
                    />
                    <span style={{ fontSize: '11.5px', color: '#64748b' }}>
                      Variáveis opcionais: <code>{'{{nome}}'}</code>
                      {activeTab === 'campanha' && (
                        <>
                          , <code>{'{{valor_original}}'}</code>, <code>{'{{valor_com_desconto}}'}</code>, <code>{'{{economia}}'}</code>, <code>{'{{cupom}}'}</code>, <code>{'{{desconto}}'}</code>, <code>{'{{data_vencimento}}'}</code>, <code>{'{{dias_restantes}}'}</code>, <code>{'{{dias_vencido}}'}</code>
                        </>
                      )}
                    </span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={sending}
                  style={{
                    background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                    color: '#fff',
                    border: 'none',
                    padding: '13px',
                    borderRadius: '8px',
                    cursor: sending ? 'default' : 'pointer',
                    fontWeight: 700,
                    fontSize: '14.5px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    boxShadow: '0 6px 16px rgba(37, 99, 235, 0.35)',
                  }}
                >
                  {sending ? (
                    <>
                      <Loader2 size={17} className="mold-import-spinner" />
                      Disparando para {activeAudienceCount()} cliente(s)...
                    </>
                  ) : (
                    <>
                      <Send size={17} />
                      {activeTab === 'geral'
                        ? `Enviar comunicado para ${activeAudienceCount()} cliente(s)`
                        : `Disparar campanha para ${activeAudienceCount()} cliente(s)`}
                    </>
                  )}
                </button>
              </form>

              {sendResult && (
                <div style={{ background: '#161e2e', border: '1px solid rgba(72, 187, 120, 0.4)', borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#86efac', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <CheckCircle2 size={16} /> Disparo concluído ({sendResult.target_count} cliente(s))
                  </div>
                  <div style={{ display: 'flex', gap: '16px', fontSize: '13px', flexWrap: 'wrap' }}>
                    {sendResult.send_email && (
                      <>
                        <span style={{ color: '#48bb78' }}>✉ {sendResult.sent} e-mail(s) enviado(s)</span>
                        {sendResult.failed > 0 && <span style={{ color: '#fc8181' }}>⚠ {sendResult.failed} falha(s)</span>}
                      </>
                    )}
                    {sendResult.show_popup && (
                      <span style={{ color: '#38bdf8' }}>
                        🔔 Pop-up agendado {sendResult.push ? `(+ ${sendResult.push.sent}/${sendResult.push.total} push)` : ''}
                      </span>
                    )}
                    {sendResult.coupon_codigo && (
                      <span style={{ color: '#fde047', fontWeight: 600 }}>
                        🎁 Cupom ativo: {sendResult.coupon_codigo} ({sendResult.coupon_percentual}% OFF)
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Histórico de Disparos */}
            <div style={{ background: '#111622', border: '1px solid #1f293d', borderRadius: '12px', padding: '22px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <h3 style={{ fontSize: '17px', fontWeight: 700, color: '#f7fafc', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                <MessageSquare size={18} color="#48bb78" />
                Histórico de Comunicados
              </h3>

              {(counts?.invalid_emails_count ?? 0) > 0 && (
                <div style={{ background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '8px', padding: '10px 12px', fontSize: '12.5px', color: '#fecaca', display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                  <ShieldAlert size={16} color="#f87171" style={{ flexShrink: 0, marginTop: '2px' }} />
                  <span>
                    Existem <strong>{counts?.invalid_emails_count}</strong> conta(s) com e-mail inválido detectado no Gmail (aba <strong>Usuários → E-mails Inválidos</strong>).
                  </span>
                </div>
              )}

              {loading ? (
                <p style={{ color: '#a0aec0', textAlign: 'center', padding: '24px' }}>
                  <Loader2 size={16} className="mold-import-spinner" /> Carregando histórico...
                </p>
              ) : error ? (
                <p style={{ color: '#e53e3e', textAlign: 'center' }}>{error}</p>
              ) : comunicados.length === 0 ? (
                <p style={{ color: '#718096', textAlign: 'center', padding: '24px', fontStyle: 'italic' }}>
                  Nenhum comunicado enviado ainda.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', overflowY: 'auto', maxHeight: '720px', paddingRight: '4px' }}>
                  {comunicados.map((c) => {
                    const aud = audienceBadge(c.audience_type);
                    return (
                      <div key={c.id} style={{ background: '#161e2e', border: '1px solid #24304f', borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                          <span style={{ fontWeight: 700, color: '#f7fafc', fontSize: '14px' }}>{c.titulo}</span>
                          <span style={{ fontSize: '11px', color: '#718096', whiteSpace: 'nowrap' }}>{formatDataHora(c.created_at)}</span>
                        </div>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: aud.bg, color: aud.color }}>
                            {aud.label}{c.target_count ? ` (${c.target_count})` : ''}
                          </span>
                          {c.send_email !== false && (
                            <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 7px', borderRadius: '999px', background: 'rgba(56,189,248,0.12)', color: '#7dd3fc' }}>E-mail</span>
                          )}
                          {c.show_popup !== false && (
                            <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 7px', borderRadius: '999px', background: 'rgba(72,187,120,0.12)', color: '#86efac' }}>Pop-up</span>
                          )}
                          {c.cupom_codigo && (
                            <span style={{ fontSize: '11px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: 'rgba(234,179,8,0.16)', color: '#fde047', fontFamily: 'monospace' }}>
                              🎁 {c.cupom_codigo} ({c.cupom_percentual}%)
                            </span>
                          )}
                        </div>
                        <p style={{ color: '#cbd5e0', fontSize: '12.5px', margin: 0, whiteSpace: 'pre-wrap', lineHeight: '1.45' }}>
                          {c.conteudo}
                        </p>
                        {c.show_popup !== false && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', color: '#48bb78', background: 'rgba(72,187,120,0.06)', padding: '5px 8px', borderRadius: '4px', alignSelf: 'flex-start' }}>
                            <Users size={12} />
                            Pop-up visualizado por {c.total_views ?? 0} cliente(s)
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
