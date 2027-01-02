import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  BellRing,
  Bot,
  CheckCircle2,
  Download,
  FileText,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Trash2,
  UserX,
  Bug,
} from 'lucide-react';
import { jsPDF } from 'jspdf';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type {
  SecurityAuditLogItem,
  SecurityEnforcementMode,
  SecurityEventItem,
  SecurityHoneypotItem,
  SecurityIncidentItem,
  SecurityIncidentStatus,
  SecurityIpBlockItem,
  SecurityOverviewData,
  SecurityRiskLevel,
  SecurityRuleItem,
  SecuritySessionItem,
  SecuritySettingsData,
  SecurityUserWarning,
} from '../types';
import './AdminSecurityShieldPage.css';

type ShieldTab = 'overview' | 'events' | 'incidents' | 'blocks' | 'ai' | 'settings';

const RISK_LABEL: Record<SecurityRiskLevel, string> = {
  low: 'Baixo',
  moderate: 'Moderado',
  high: 'Alto',
  critical: 'Crítico',
};

const MODE_LABEL: Record<SecurityEnforcementMode, string> = {
  monitor: 'Monitoramento (Sem bloqueio automático)',
  balanced: 'Balanceado (Bloqueia ataques claros)',
  strict: 'Rigoroso (Proteção máxima ativa)',
};

const CATEGORY_LABEL: Record<string, string> = {
  sql_injection: 'SQL Injection',
  xss: 'Tentativa XSS',
  sensitive_file: 'Acesso a arquivo sensível (.env/config)',
  honeypot: 'Armadilha Digital (Honeypot)',
  brute_force: 'Força Bruta / Login',
  unauthorized_admin: 'Acesso Admin não autorizado',
  cross_account_access: 'Acesso a projeto de outro usuário (IDOR)',
  premium_bypass: 'Tentativa sem assinatura / plano',
  rate_limit: 'Abuso de requisições / API',
  excessive_downloads: 'Downloads excessivos',
  automated_scraping: 'Bot / Scanner / Clonagem',
  devtools_signal: 'Sinal DevTools (baixa confiança)',
  security_test: 'Teste de alerta do administrador',
};

const AI_QUICK_PROMPTS = [
  'Quais foram as tentativas de invasão de hoje?',
  'Alguém tentou copiar meus moldes?',
  'Quais APIs estão recebendo acessos suspeitos?',
  'Algum usuário tentou acessar funcionalidades sem pagar?',
  'Quais contas apresentaram comportamento anormal?',
  'Existem vulnerabilidades no meu sistema?',
  'Quais medidas de segurança devo aplicar?',
];

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '-';
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
}

export function AdminSecurityShieldPage() {
  const { token } = useAuth();
  const [tab, setTab] = useState<ShieldTab>('overview');
  const [days, setDays] = useState<number>(7);
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [overview, setOverview] = useState<SecurityOverviewData | null>(null);
  const [events, setEvents] = useState<SecurityEventItem[]>([]);
  const [eventsMeta, setEventsMeta] = useState({ page: 1, limit: 30, total: 0, pages: 1 });
  const [evRisk, setEvRisk] = useState('');
  const [evCategory, setEvCategory] = useState('');
  const [evSearch, setEvSearch] = useState('');
  const [evIncludeFp, setEvIncludeFp] = useState(false);
  const [expandedEventId, setExpandedEventId] = useState<number | null>(null);

  const [incidents, setIncidents] = useState<SecurityIncidentItem[]>([]);
  const [sessions, setSessions] = useState<SecuritySessionItem[]>([]);
  const [userWarnings, setUserWarnings] = useState<SecurityUserWarning[]>([]);
  const [blocks, setBlocks] = useState<SecurityIpBlockItem[]>([]);
  const [honeypots, setHoneypots] = useState<SecurityHoneypotItem[]>([]);
  const [rules, setRules] = useState<SecurityRuleItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLogItem[]>([]);
  const [settingsDraft, setSettingsDraft] = useState<SecuritySettingsData | null>(null);

  // Form de novo bloqueio/allowlist manual
  const [newIp, setNewIp] = useState('');
  const [newIpType, setNewIpType] = useState<'block' | 'allow'>('block');
  const [newIpReason, setNewIpReason] = useState('');
  const [newIpPermanent, setNewIpPermanent] = useState(false);
  const [newIpMinutes, setNewIpMinutes] = useState(60);

  // 2FA TOTP setup
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauth_url: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');

  // IA de Seguranca
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMessages, setAiMessages] = useState<Array<{ role: 'user' | 'assistant'; text: string; meta?: string }>>([
    {
      role: 'assistant',
      text: 'Olá! Sou o Assistente de Segurança do ALISSON SECURITY SHIELD. Analiso eventos reais, tentativas de invasão, abuso de APIs, downloads de moldes e vulnerabilidades do sistema. Clique em uma pergunta rápida abaixo ou digite sua dúvida.',
    },
  ]);

  const showMsg = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    window.setTimeout(() => {
      setFeedback((cur) => (cur?.text === text ? null : cur));
    }, 6000);
  };

  const loadOverview = useCallback(async () => {
    if (!token) return;
    try {
      const res = await api.adminSecurityOverview(token, days);
      setOverview(res.data);
      setSettingsDraft((prev) => prev ?? res.data.settings);
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Falha ao carregar visão geral de segurança.');
    }
  }, [token, days]);

  const loadEvents = useCallback(
    async (page = 1) => {
      if (!token) return;
      try {
        const res = await api.adminSecurityEvents(token, {
          page,
          limit: 30,
          risk_level: evRisk || undefined,
          category: evCategory || undefined,
          search: evSearch.trim() || undefined,
          include_fp: evIncludeFp,
        });
        setEvents(res.data);
        setEventsMeta(res.meta);
      } catch (err) {
        showMsg('err', err instanceof ApiError ? err.message : 'Falha ao carregar eventos.');
      }
    },
    [token, evRisk, evCategory, evSearch, evIncludeFp]
  );

  const loadTabDetails = useCallback(
    async (targetTab: ShieldTab) => {
      if (!token) return;
      try {
        if (targetTab === 'events') {
          await loadEvents(1);
        } else if (targetTab === 'incidents') {
          const [incRes, sesRes, warnRes] = await Promise.all([
            api.adminSecurityIncidents(token),
            api.adminSecuritySessions(token),
            api.adminSecurityWarnings(token),
          ]);
          setIncidents(incRes.data ?? []);
          setSessions(sesRes.data ?? []);
          setUserWarnings(warnRes.data ?? []);
        } else if (targetTab === 'blocks') {
          const [blkRes, hpRes] = await Promise.all([
            api.adminSecurityBlocks(token),
            api.adminSecurityHoneypots(token),
          ]);
          setBlocks(blkRes.data ?? []);
          setHoneypots(hpRes.data ?? []);
        } else if (targetTab === 'settings') {
          const [rRes, sRes, aRes] = await Promise.all([
            api.adminSecurityRules(token),
            api.adminSecuritySettings(token),
            api.adminSecurityAuditLogs(token),
          ]);
          setRules(rRes.data ?? []);
          setSettingsDraft(sRes.data ?? null);
          setAuditLogs(aRes.data ?? []);
        }
      } catch (err) {
        showMsg('err', err instanceof ApiError ? err.message : 'Falha ao carregar dados desta aba.');
      }
    },
    [token, loadEvents]
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    void loadOverview().finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadOverview]);

  useEffect(() => {
    void loadTabDetails(tab);
  }, [tab, loadTabDetails]);

  useEffect(() => {
    if (!autoRefresh || tab !== 'overview') return;
    const id = window.setInterval(() => {
      void loadOverview();
    }, 30000);
    return () => window.clearInterval(id);
  }, [autoRefresh, tab, loadOverview]);

  const maxTimeline = useMemo(() => {
    const vals = (overview?.timeline ?? []).map((t) => t.total);
    return Math.max(1, ...vals);
  }, [overview?.timeline]);

  const totalRiskCount = useMemo(() => {
    if (!overview) return 1;
    const r = overview.by_risk;
    return Math.max(1, r.low + r.moderate + r.high + r.critical);
  }, [overview]);

  async function handleTestAlert() {
    if (!token) return;
    setBusy(true);
    try {
      await api.adminSecurityTestAlert(token);
      showMsg('ok', 'Alerta de teste disparado! Verifique o pop-up em tempo real e a aba Notificações.');
      window.dispatchEvent(new CustomEvent('admin-notifs-updated'));
      await loadOverview();
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao disparar alerta de teste.');
    } finally {
      setBusy(false);
    }
  }

  async function handleExportCsv() {
    if (!token) return;
    setBusy(true);
    try {
      const res = await api.adminSecurityExportCsv(token);
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = res.filename || 'security-shield-relatorio.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showMsg('ok', 'Relatório CSV exportado com sucesso.');
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Falha ao exportar CSV.');
    } finally {
      setBusy(false);
    }
  }

  function handleExportPdf() {
    if (!overview) return;
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    doc.setFontSize(16);
    doc.text('ALISSON SECURITY SHIELD — Relatorio de Seguranca', 14, 18);
    doc.setFontSize(10);
    doc.text(`Gerado em: ${new Date().toLocaleString('pt-BR')} | Periodo: ultimos ${days} dias`, 14, 25);
    doc.text(`Modo atual: ${overview.settings.enforcement_mode.toUpperCase()}`, 14, 31);

    const k = overview.kpis;
    let y = 41;
    doc.setFontSize(12);
    doc.text('Resumo Executivo (KPIs)', 14, y);
    y += 7;
    doc.setFontSize(10);
    const lines = [
      `Total de eventos suspeitos: ${k.total_events} (24h: ${k.events_24h})`,
      `Tentativas de invasao identificadas: ${k.invasion_attempts}`,
      `Requisicoes bloqueadas: ${k.blocked_requests}`,
      `IPs bloqueados ativos: ${k.blocked_ips}`,
      `Contas sob investigacao: ${k.accounts_investigating}`,
      `Eventos criticos: ${k.critical_events} | Altos: ${k.high_events}`,
      `Incidentes abertos: ${k.open_incidents} | Hits em Honeypots: ${k.honeypot_hits}`,
    ];
    for (const ln of lines) {
      doc.text(`- ${ln}`, 16, y);
      y += 6;
    }

    y += 4;
    doc.setFontSize(12);
    doc.text('Ultimos Eventos Criticos/Altos', 14, y);
    y += 7;
    doc.setFontSize(9);
    const list = overview.recent_critical.slice(0, 14);
    if (list.length === 0) {
      doc.text('Nenhum evento critico ou alto registrado no periodo.', 16, y);
      y += 6;
    } else {
      for (const ev of list) {
        if (y > 272) {
          doc.addPage();
          y = 18;
        }
        const row = `[${ev.risk_level.toUpperCase()} ${ev.risk_score}] ${fmtDate(ev.created_at)} | IP ${ev.ip_address} | ${ev.route} | ${ev.title}`;
        const wrapped = doc.splitTextToSize(row, 180) as string[];
        doc.text(wrapped, 14, y);
        y += wrapped.length * 4.8 + 2;
      }
    }

    if (y > 240) {
      doc.addPage();
      y = 18;
    }
    y += 4;
    doc.setFontSize(12);
    doc.text('Auditoria de Vulnerabilidades', 14, y);
    y += 7;
    doc.setFontSize(9);
    for (const chk of overview.audit_report?.checks ?? []) {
      if (y > 272) {
        doc.addPage();
        y = 18;
      }
      const wrapped = doc.splitTextToSize(`[${chk.status.toUpperCase()}] ${chk.title}: ${chk.detail}`, 180) as string[];
      doc.text(wrapped, 14, y);
      y += wrapped.length * 4.8 + 2;
    }

    doc.save(`alisson-security-shield-${new Date().toISOString().slice(0, 10)}.pdf`);
    showMsg('ok', 'Relatório PDF gerado com sucesso.');
  }

  async function handleQuickBlockIp(ip: string, listType: 'block' | 'allow', reason: string) {
    if (!token) return;
    setBusy(true);
    try {
      await api.adminSecurityCreateBlock(
        {
          ip_address: ip,
          list_type: listType,
          reason,
          is_permanent: listType === 'allow',
          duration_minutes: listType === 'block' ? 60 : undefined,
        },
        token
      );
      showMsg('ok', listType === 'block' ? `IP ${ip} bloqueado por 60 minutos.` : `IP ${ip} adicionado à lista de permissões.`);
      await Promise.all([loadOverview(), tab === 'blocks' ? loadTabDetails('blocks') : Promise.resolve()]);
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Não foi possível aplicar regra de IP.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateManualBlock(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !newIp.trim()) return;
    setBusy(true);
    try {
      await api.adminSecurityCreateBlock(
        {
          ip_address: newIp.trim(),
          list_type: newIpType,
          reason: newIpReason.trim() || undefined,
          is_permanent: newIpType === 'allow' ? true : newIpPermanent,
          duration_minutes: newIpPermanent ? undefined : newIpMinutes,
        },
        token
      );
      setNewIp('');
      setNewIpReason('');
      showMsg('ok', 'Regra de IP salva com sucesso.');
      await Promise.all([loadTabDetails('blocks'), loadOverview()]);
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao salvar regra de IP.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteBlock(id: number) {
    if (!token) return;
    setBusy(true);
    try {
      await api.adminSecurityDeleteBlock(id, token);
      showMsg('ok', 'IP desbloqueado / removido da lista.');
      await Promise.all([loadTabDetails('blocks'), loadOverview()]);
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao remover regra.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleFalsePositive(ev: SecurityEventItem) {
    if (!token) return;
    setBusy(true);
    try {
      await api.adminSecurityMarkFalsePositive(ev.id, !ev.is_false_positive, token);
      showMsg('ok', ev.is_false_positive ? 'Evento restaurado para análise.' : 'Evento marcado como falso positivo.');
      await Promise.all([loadEvents(eventsMeta.page), loadOverview()]);
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao atualizar evento.');
    } finally {
      setBusy(false);
    }
  }

  async function handleIncidentStatus(inc: SecurityIncidentItem, status: SecurityIncidentStatus) {
    if (!token) return;
    setBusy(true);
    try {
      await api.adminSecurityUpdateIncident(inc.id, { status }, token);
      showMsg('ok', `Incidente ${inc.incident_uid} atualizado para ${status}.`);
      await Promise.all([loadTabDetails('incidents'), loadOverview()]);
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao atualizar incidente.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevokeSession(sessionId: number) {
    if (!token) return;
    setBusy(true);
    try {
      await api.adminSecurityRevokeSession(sessionId, token);
      showMsg('ok', 'Sessão revogada imediatamente.');
      await loadTabDetails('incidents');
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao revogar sessão.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResetUserWarnings(w: SecurityUserWarning) {
    if (!token) return;
    setBusy(true);
    try {
      await api.adminSecurityResetWarnings(
        {
          user_id: w.user_id,
          ip_address: w.ip_address,
          unblock_account: true,
        },
        token
      );
      showMsg('ok', 'Alertas zerados e acesso/IP desbloqueado com sucesso.');
      await Promise.all([loadTabDetails('incidents'), loadOverview()]);
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao zerar alertas.');
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleHoneypot(hp: SecurityHoneypotItem) {
    if (!token) return;
    setBusy(true);
    try {
      await api.adminSecurityUpdateHoneypot(hp.id, !hp.enabled, token);
      await loadTabDetails('blocks');
      showMsg('ok', `Armadilha ${hp.slug} ${hp.enabled ? 'desativada' : 'ativada'}.`);
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao atualizar honeypot.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateRule(rule: SecurityRuleItem, patch: Partial<SecurityRuleItem>) {
    if (!token) return;
    setBusy(true);
    try {
      const res = await api.adminSecurityUpdateRule(rule.id, patch, token);
      setRules(res.data);
      showMsg('ok', `Regra "${rule.name}" atualizada.`);
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao atualizar regra.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !settingsDraft) return;
    setBusy(true);
    try {
      const res = await api.adminSecurityUpdateSettings(settingsDraft, token);
      setSettingsDraft(res.data);
      showMsg('ok', 'Configurações do Security Shield salvas com sucesso.');
      await loadOverview();
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao salvar configurações.');
    } finally {
      setBusy(false);
    }
  }

  async function handleCleanup() {
    if (!token) return;
    setBusy(true);
    try {
      const res = await api.adminSecurityCleanup(settingsDraft?.retention_days, token);
      showMsg(
        'ok',
        `Limpeza LGPD concluída: ${res.data.events} eventos, ${res.data.signals} sinais, ${res.data.alerts} alertas e ${res.data.expired_blocks} bloqueios expirados limpos.`
      );
      await loadOverview();
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro na limpeza de retenção.');
    } finally {
      setBusy(false);
    }
  }

  async function handleStart2faSetup() {
    if (!token) return;
    setBusy(true);
    try {
      const res = await api.adminSecuritySetup2fa(token);
      setTotpSetup(res.data);
      setTotpCode('');
      showMsg('ok', 'Chave 2FA gerada! Cadastre no Google Authenticator/Authy e digite o código de 6 dígitos para confirmar.');
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao iniciar 2FA.');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirm2fa() {
    if (!token || !totpCode.trim()) return;
    setBusy(true);
    try {
      const res = await api.adminSecurityConfirm2fa(totpCode.trim(), token);
      setSettingsDraft(res.data);
      setTotpSetup(null);
      setTotpCode('');
      showMsg('ok', 'Autenticação em 2 fatores (2FA) ativada para o administrador!');
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Código 2FA inválido.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable2fa() {
    if (!token) return;
    if (!window.confirm('Deseja realmente desativar o 2FA do administrador?')) return;
    setBusy(true);
    try {
      const res = await api.adminSecurityDisable2fa(token);
      setSettingsDraft(res.data);
      setTotpSetup(null);
      showMsg('ok', '2FA do administrador desativado.');
    } catch (err) {
      showMsg('err', err instanceof ApiError ? err.message : 'Erro ao desativar 2FA.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAskAi(promptText?: string) {
    const q = (promptText ?? aiQuestion).trim();
    if (!token || !q || aiLoading) return;
    setAiQuestion('');
    setAiMessages((prev) => [...prev, { role: 'user', text: q }]);
    setAiLoading(true);
    try {
      const res = await api.adminSecurityAskAi(q, token);
      setAiMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: res.data.answer,
          meta: `Motor: ${res.data.engine} · ${fmtDate(res.data.generated_at)}`,
        },
      ]);
    } catch (err) {
      setAiMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: err instanceof ApiError ? `Erro: ${err.message}` : 'Não foi possível consultar a IA de segurança agora.',
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  }

  const currentMode: SecurityEnforcementMode = overview?.settings.enforcement_mode ?? 'monitor';

  return (
    <div className="shield-page">
      {/* Cabeçalho principal */}
      <div className="shield-hero">
        <div className="shield-hero-left">
          <div className="shield-hero-icon">
            <ShieldAlert size={26} />
          </div>
          <div>
            <h2>ALISSON SECURITY SHIELD</h2>
            <p>Central avançada de monitoramento contínuo, proteção de propriedade intelectual, honeypots e IA defensiva.</p>
          </div>
        </div>
        <div className="shield-hero-actions">
          <span className={`shield-mode-pill mode-${currentMode}`}>
            <Shield size={14} />
            {MODE_LABEL[currentMode]}
          </span>
          <select
            className="shield-select"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            aria-label="Período de análise"
          >
            <option value={1}>Últimas 24h</option>
            <option value={7}>Últimos 7 dias</option>
            <option value={30}>Últimos 30 dias</option>
            <option value={90}>Últimos 90 dias</option>
          </select>
          <button
            type="button"
            className="shield-btn"
            onClick={() => void Promise.all([loadOverview(), loadTabDetails(tab)])}
            disabled={busy}
          >
            <RefreshCw size={14} /> Atualizar
          </button>
          <button type="button" className="shield-btn primary" onClick={() => void handleTestAlert()} disabled={busy}>
            <BellRing size={14} /> Testar Alerta (Pop-up)
          </button>
        </div>
      </div>

      {feedback && (
        <div className={`shield-notice ${feedback.type}`}>
          {feedback.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Sub-abas da Central */}
      <div className="shield-tabs" role="tablist">
        <button type="button" className={`shield-tab-btn ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>
          <Activity size={15} /> Visão Geral
        </button>
        <button type="button" className={`shield-tab-btn ${tab === 'events' ? 'active' : ''}`} onClick={() => setTab('events')}>
          <Search size={15} /> Eventos &amp; Evidências
        </button>
        <button type="button" className={`shield-tab-btn ${tab === 'incidents' ? 'active' : ''}`} onClick={() => setTab('incidents')}>
          <AlertTriangle size={15} /> Incidentes &amp; Sessões
        </button>
        <button type="button" className={`shield-tab-btn ${tab === 'blocks' ? 'active' : ''}`} onClick={() => setTab('blocks')}>
          <Ban size={15} /> Bloqueios &amp; Honeypots
        </button>
        <button type="button" className={`shield-tab-btn ${tab === 'ai' ? 'active' : ''}`} onClick={() => setTab('ai')}>
          <Bot size={15} /> IA de Segurança
        </button>
        <button type="button" className={`shield-tab-btn ${tab === 'settings' ? 'active' : ''}`} onClick={() => setTab('settings')}>
          <Sliders size={15} /> Regras, 2FA &amp; Auditoria
        </button>
      </div>

      {loading && !overview ? (
        <div className="shield-card" style={{ alignItems: 'center', padding: '36px' }}>
          <Loader2 size={24} className="mold-import-spinner" />
          <span style={{ color: '#94a3b8', fontSize: '0.86rem' }}>Carregando telemetria em tempo real...</span>
        </div>
      ) : null}

      {/* ===================== ABA 1: VISÃO GERAL ===================== */}
      {tab === 'overview' && overview && (
        <>
          <div className="shield-kpi-grid">
            <div className="shield-kpi-card accent-cyan">
              <div className="shield-kpi-head">
                <span>Eventos Suspeitos</span>
                <Activity size={15} color="#38bdf8" />
              </div>
              <div className="shield-kpi-value">{overview.kpis.total_events}</div>
              <div className="shield-kpi-sub">Últimas 24h: {overview.kpis.events_24h}</div>
            </div>

            <div className="shield-kpi-card accent-red">
              <div className="shield-kpi-head">
                <span>Tentativas de Invasão</span>
                <ShieldAlert size={15} color="#f87171" />
              </div>
              <div className="shield-kpi-value">{overview.kpis.invasion_attempts}</div>
              <div className="shield-kpi-sub">Críticos: {overview.kpis.critical_events} · Altos: {overview.kpis.high_events}</div>
            </div>

            <div className="shield-kpi-card accent-amber">
              <div className="shield-kpi-head">
                <span>Requisições Bloqueadas</span>
                <Ban size={15} color="#fbbf24" />
              </div>
              <div className="shield-kpi-value">{overview.kpis.blocked_requests}</div>
              <div className="shield-kpi-sub">IPs bloqueados ativos: {overview.kpis.blocked_ips}</div>
            </div>

            <div className="shield-kpi-card accent-amber">
              <div className="shield-kpi-head">
                <span>Contas sob Investigação</span>
                <UserX size={15} color="#fb923c" />
              </div>
              <div className="shield-kpi-value">{overview.kpis.accounts_investigating}</div>
              <div className="shield-kpi-sub">Incidentes abertos: {overview.kpis.open_incidents}</div>
            </div>

            <div className="shield-kpi-card accent-green">
              <div className="shield-kpi-head">
                <span>Armadilhas (Honeypots)</span>
                <Bug size={15} color="#34d399" />
              </div>
              <div className="shield-kpi-value">{overview.kpis.honeypot_hits}</div>
              <div className="shield-kpi-sub">Interações totais em iscas</div>
            </div>
          </div>

          <div className="shield-grid-2">
            {/* Gráfico de atividade diária */}
            <div className="shield-card">
              <div className="shield-card-head">
                <h3>
                  <Activity size={16} color="#38bdf8" /> Atividade de Segurança (Últimos dias)
                </h3>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.76rem', color: '#94a3b8' }}>
                  <input type="checkbox" checked={autoRefresh} onChange={(e) => setAutoRefresh(e.target.checked)} />
                  Auto-atualizar (30s)
                </label>
              </div>
              <div className="shield-chart">
                {overview.timeline.map((item) => {
                  const pct = Math.round((item.total / maxTimeline) * 100);
                  const shortDay = item.day.slice(5).replace('-', '/');
                  return (
                    <div key={item.day} className="shield-chart-col" title={`${item.day}: ${item.total} evento(s) | ${item.high_crit} alto/crítico | ${item.blocked} bloqueado(s)`}>
                      <div className="shield-chart-bar-wrap">
                        <div
                          className={`shield-chart-bar ${item.high_crit > 0 ? 'has-crit' : ''}`}
                          style={{ height: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                      <span className="shield-chart-label">{shortDay}</span>
                    </div>
                  );
                })}
              </div>
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '0.74rem', color: '#94a3b8' }}>
                <span>Azul: eventos baixos/moderados</span>
                <span style={{ color: '#f87171' }}>Vermelho: dias com eventos altos/críticos</span>
              </div>
            </div>

            {/* Distribuição por risco + exportação */}
            <div className="shield-card">
              <div className="shield-card-head">
                <h3>
                  <ShieldCheck size={16} color="#34d399" /> Classificação de Risco (0–100)
                </h3>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button type="button" className="shield-btn sm" onClick={() => void handleExportCsv()} disabled={busy}>
                    <Download size={13} /> CSV
                  </button>
                  <button type="button" className="shield-btn sm cyan" onClick={handleExportPdf}>
                    <FileText size={13} /> PDF
                  </button>
                </div>
              </div>
              <div className="shield-risk-bars">
                {(
                  [
                    { key: 'critical', label: 'Crítico (75–100)', color: '#ef4444' },
                    { key: 'high', label: 'Alto (50–74)', color: '#f97316' },
                    { key: 'moderate', label: 'Moderado (25–49)', color: '#f59e0b' },
                    { key: 'low', label: 'Baixo (0–24)', color: '#38bdf8' },
                  ] as const
                ).map((item) => {
                  const val = overview.by_risk[item.key] ?? 0;
                  const pct = Math.round((val / totalRiskCount) * 100);
                  return (
                    <div key={item.key} className="shield-risk-row">
                      <div className="shield-risk-row-head">
                        <span>{item.label}</span>
                        <strong>
                          {val} ({pct}%)
                        </strong>
                      </div>
                      <div className="shield-risk-track">
                        <div className="shield-risk-fill" style={{ width: `${pct}%`, background: item.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="shield-grid-2">
            {/* Mapa / Tabela de Origem Geográfica Aproximada */}
            <div className="shield-card">
              <h3>
                <Globe size={16} color="#38bdf8" /> Origem Geográfica Aproximada dos Eventos
              </h3>
              {overview.geo_stats.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: '0.82rem', margin: 0 }}>
                  Nenhuma origem geográfica registrada no período.
                </p>
              ) : (
                <div className="shield-table-wrap">
                  <table className="shield-table" style={{ minWidth: 380 }}>
                    <thead>
                      <tr>
                        <th>Localização</th>
                        <th>Eventos</th>
                        <th>IPs</th>
                        <th>Risco Máx.</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.geo_stats.map((g, idx) => (
                        <tr key={`${g.country}-${g.city}-${idx}`}>
                          <td>{[g.city, g.region, g.country].filter((x) => x && x !== '-').join(', ') || g.country}</td>
                          <td>{g.events}</td>
                          <td>{g.unique_ips}</td>
                          <td>
                            <span className={`shield-badge risk-${g.max_risk >= 75 ? 'critical' : g.max_risk >= 50 ? 'high' : g.max_risk >= 25 ? 'moderate' : 'low'}`}>
                              {g.max_risk}/100
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* APIs mais visadas + Monitoramento de Downloads */}
            <div className="shield-card">
              <h3>
                <Lock size={16} color="#fbbf24" /> Rotas de API Visadas &amp; Monitoramento de Downloads
              </h3>
              {overview.top_routes.length > 0 && (
                <div className="shield-table-wrap">
                  <table className="shield-table" style={{ minWidth: 360 }}>
                    <thead>
                      <tr>
                        <th>Rota</th>
                        <th>Hits</th>
                        <th>Risco</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.top_routes.slice(0, 6).map((r, i) => (
                        <tr key={`${r.route}-${i}`}>
                          <td>
                            <code style={{ color: '#7dd3fc' }}>{r.http_method}</code> {r.route}
                          </td>
                          <td>{r.hits}</td>
                          <td>{r.max_risk}/100</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#94a3b8', marginTop: '4px' }}>
                Contas com mais exportações / downloads no período
              </div>
              {overview.top_downloaders.length === 0 ? (
                <p style={{ color: '#64748b', fontSize: '0.8rem', margin: 0 }}>Sem downloads registrados no período.</p>
              ) : (
                <div className="shield-table-wrap">
                  <table className="shield-table" style={{ minWidth: 360 }}>
                    <thead>
                      <tr>
                        <th>Conta</th>
                        <th>Período</th>
                        <th>Última 1h</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.top_downloaders.slice(0, 6).map((u) => (
                        <tr key={u.user_id}>
                          <td>
                            <strong>{u.name}</strong>
                            <div style={{ fontSize: '0.72rem', color: '#64748b' }}>{u.email}</div>
                          </td>
                          <td>{u.total_actions}</td>
                          <td>{u.last_hour}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Últimos eventos críticos/altos */}
          <div className="shield-card">
            <div className="shield-card-head">
              <h3>
                <ShieldAlert size={16} color="#f87171" /> Últimos Alertas Altos e Críticos
              </h3>
              <button type="button" className="shield-btn sm" onClick={() => setTab('events')}>
                Ver histórico completo
              </button>
            </div>
            {overview.recent_critical.length === 0 ? (
              <p style={{ color: '#6ee7b7', fontSize: '0.84rem', margin: 0 }}>
                Nenhum evento alto ou crítico recente. Sistema operando normalmente.
              </p>
            ) : (
              <div className="shield-table-wrap">
                <table className="shield-table">
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Risco</th>
                      <th>Evento</th>
                      <th>IP / Localização</th>
                      <th>Conta</th>
                      <th>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.recent_critical.map((ev) => (
                      <tr key={ev.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(ev.created_at)}</td>
                        <td>
                          <span className={`shield-badge risk-${ev.risk_level}`}>
                            {RISK_LABEL[ev.risk_level]} ({ev.risk_score})
                          </span>
                        </td>
                        <td>
                          <strong>{ev.title}</strong>
                          <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                            {ev.http_method} {ev.route} (HTTP {ev.response_code})
                          </div>
                        </td>
                        <td>
                          <code>{ev.ip_address}</code>
                          <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                            {[ev.city, ev.country].filter(Boolean).join(', ') || '-'}
                          </div>
                        </td>
                        <td>{ev.user_email || 'Visitante'}</td>
                        <td>{ev.action_taken}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* ===================== ABA 2: EVENTOS & EVIDÊNCIAS ===================== */}
      {tab === 'events' && (
        <div className="shield-card">
          <div className="shield-card-head">
            <h3>
              <Search size={16} color="#38bdf8" /> Histórico Completo de Segurança ({eventsMeta.total})
            </h3>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button type="button" className="shield-btn sm" onClick={() => void handleExportCsv()} disabled={busy}>
                <Download size={13} /> Exportar CSV
              </button>
              <button type="button" className="shield-btn sm cyan" onClick={handleExportPdf}>
                <FileText size={13} /> Exportar PDF
              </button>
            </div>
          </div>

          <div className="shield-filters">
            <input
              className="shield-input"
              placeholder="Buscar por IP, e-mail, rota ou UID..."
              value={evSearch}
              onChange={(e) => setEvSearch(e.target.value)}
              style={{ flex: '1 1 220px' }}
            />
            <select className="shield-select" value={evRisk} onChange={(e) => setEvRisk(e.target.value)}>
              <option value="">Todos os riscos</option>
              <option value="critical">Crítico (75–100)</option>
              <option value="high">Alto (50–74)</option>
              <option value="moderate">Moderado (25–49)</option>
              <option value="low">Baixo (0–24)</option>
            </select>
            <select className="shield-select" value={evCategory} onChange={(e) => setEvCategory(e.target.value)}>
              <option value="">Todas as categorias</option>
              {Object.entries(CATEGORY_LABEL).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', color: '#cbd5e1' }}>
              <input type="checkbox" checked={evIncludeFp} onChange={(e) => setEvIncludeFp(e.target.checked)} />
              Incluir falsos positivos
            </label>
            <button type="button" className="shield-btn cyan" onClick={() => void loadEvents(1)}>
              Filtrar
            </button>
          </div>

          <div className="shield-table-wrap">
            <table className="shield-table">
              <thead>
                <tr>
                  <th>Data / UID</th>
                  <th>Risco</th>
                  <th>Evento / Rota</th>
                  <th>Origem / Dispositivo</th>
                  <th>Conta</th>
                  <th>Ações Rápidas</th>
                </tr>
              </thead>
              <tbody>
                {events.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>
                      Nenhum evento encontrado com esses filtros.
                    </td>
                  </tr>
                ) : (
                  events.map((ev) => (
                    <tr key={ev.id} style={ev.is_false_positive ? { opacity: 0.55 } : undefined}>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div>{fmtDate(ev.created_at)}</div>
                        <code style={{ fontSize: '0.7rem', color: '#64748b' }}>{ev.event_uid}</code>
                      </td>
                      <td>
                        <span className={`shield-badge risk-${ev.risk_level}`}>
                          {RISK_LABEL[ev.risk_level]} ({ev.risk_score})
                        </span>
                        <div style={{ fontSize: '0.7rem', color: '#94a3b8', marginTop: '4px' }}>{ev.action_taken}</div>
                      </td>
                      <td>
                        <strong>{ev.title}</strong>
                        <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>
                          {CATEGORY_LABEL[ev.category] ?? ev.category} · <code>{ev.http_method} {ev.route}</code> ({ev.response_code})
                        </div>
                        {expandedEventId === ev.id && (
                          <pre className="shield-evidence-pre">
                            {JSON.stringify(
                              {
                                isp: ev.isp,
                                asn: ev.asn,
                                vpn_proxy: ev.is_vpn_proxy,
                                user_agent: ev.user_agent,
                                device_hash: ev.device_fingerprint_hash?.slice(0, 16),
                                evidence: ev.evidence,
                              },
                              null,
                              2
                            )}
                          </pre>
                        )}
                      </td>
                      <td>
                        <code>{ev.ip_address}</code>
                        {ev.is_vpn_proxy && <span className="shield-badge status-warning" style={{ marginLeft: '5px' }}>VPN/Proxy</span>}
                        <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                          {[ev.city, ev.region, ev.country].filter(Boolean).join(', ') || '-'}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                          {[ev.browser, ev.os, ev.device_category].filter(Boolean).join(' · ')}
                        </div>
                      </td>
                      <td>
                        {ev.user_name ? (
                          <>
                            <strong>{ev.user_name}</strong>
                            <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{ev.user_email}</div>
                          </>
                        ) : (
                          <span style={{ color: '#64748b' }}>Visitante</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                          <button
                            type="button"
                            className="shield-btn sm"
                            onClick={() => setExpandedEventId((cur) => (cur === ev.id ? null : ev.id))}
                          >
                            {expandedEventId === ev.id ? 'Ocultar' : 'Evidências'}
                          </button>
                          <button
                            type="button"
                            className="shield-btn sm primary"
                            onClick={() => void handleQuickBlockIp(ev.ip_address, 'block', `Bloqueio via evento ${ev.event_uid}`)}
                            disabled={busy}
                          >
                            Bloquear IP
                          </button>
                          <button
                            type="button"
                            className="shield-btn sm success"
                            onClick={() => void handleQuickBlockIp(ev.ip_address, 'allow', `Liberado (falso positivo) ${ev.event_uid}`)}
                            disabled={busy}
                          >
                            Permitir IP
                          </button>
                          <button
                            type="button"
                            className="shield-btn sm"
                            onClick={() => void handleToggleFalsePositive(ev)}
                            disabled={busy}
                          >
                            {ev.is_false_positive ? 'Restaurar' : 'Falso Positivo'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {eventsMeta.pages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
              <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                Página {eventsMeta.page} de {eventsMeta.pages} ({eventsMeta.total} registros)
              </span>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  className="shield-btn sm"
                  disabled={eventsMeta.page <= 1}
                  onClick={() => void loadEvents(eventsMeta.page - 1)}
                >
                  Anterior
                </button>
                <button
                  type="button"
                  className="shield-btn sm"
                  disabled={eventsMeta.page >= eventsMeta.pages}
                  onClick={() => void loadEvents(eventsMeta.page + 1)}
                >
                  Próxima
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===================== ABA 3: INCIDENTES & SESSÕES ===================== */}
      {tab === 'incidents' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="shield-card">
            <h3>
              <AlertTriangle size={16} color="#f97316" /> Incidentes Correlacionados ({incidents.length})
            </h3>
            <div className="shield-table-wrap">
              <table className="shield-table">
                <thead>
                  <tr>
                    <th>UID / Título</th>
                    <th>Severidade</th>
                    <th>IP / Conta</th>
                    <th>Ocorrências</th>
                    <th>Status</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {incidents.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '20px', color: '#64748b' }}>
                        Nenhum incidente aberto ou histórico até o momento.
                      </td>
                    </tr>
                  ) : (
                    incidents.map((inc) => (
                      <tr key={inc.id}>
                        <td>
                          <strong>{inc.title}</strong>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                            {inc.incident_uid} · Último: {fmtDate(inc.last_seen_at)}
                          </div>
                        </td>
                        <td>
                          <span className={`shield-badge risk-${inc.severity}`}>
                            {RISK_LABEL[inc.severity]} ({inc.max_risk_score})
                          </span>
                        </td>
                        <td>
                          <code>{inc.ip_address || '-'}</code>
                          <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{inc.user_email || 'Sem conta'}</div>
                        </td>
                        <td>{inc.events_count}</td>
                        <td>{inc.status}</td>
                        <td>
                          <select
                            className="shield-select"
                            value={inc.status}
                            disabled={busy}
                            onChange={(e) => void handleIncidentStatus(inc, e.target.value as SecurityIncidentStatus)}
                          >
                            <option value="open">Aberto</option>
                            <option value="investigating">Investigando</option>
                            <option value="resolved">Resolvido</option>
                            <option value="false_positive">Falso Positivo</option>
                          </select>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="shield-card">
            <h3>
              <ShieldAlert size={16} color="#fbbf24" /> Alertas Enviados na Tela de Usuários (Sistema 3 Alertas — {userWarnings.length})
            </h3>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#94a3b8' }}>
              Mostra cada aviso exibido diretamente na tela de quem tentou acessar áreas restritas (1/3, 2/3 e 3/3 com bloqueio automático).
            </p>
            <div className="shield-table-wrap">
              <table className="shield-table">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Usuário / IP</th>
                    <th>Alerta</th>
                    <th>Motivo</th>
                    <th>Status</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {userWarnings.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '18px', color: '#64748b' }}>
                        Nenhum alerta progressivo disparado na tela de usuários até o momento.
                      </td>
                    </tr>
                  ) : (
                    userWarnings.map((w) => (
                      <tr key={w.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(w.created_at)}</td>
                        <td>
                          {w.user_name ? (
                            <>
                              <strong>{w.user_name}</strong>
                              <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{w.user_email}</div>
                            </>
                          ) : (
                            <span style={{ color: '#94a3b8' }}>Visitante</span>
                          )}
                          <code style={{ fontSize: '0.72rem' }}>{w.ip_address}</code>
                        </td>
                        <td>
                          <span className={`shield-badge ${w.blocked_account ? 'risk-critical' : w.strike_number >= w.max_strikes - 1 ? 'risk-high' : 'risk-moderate'}`}>
                            {w.strike_number} de {w.max_strikes}
                          </span>
                        </td>
                        <td>
                          <div>{CATEGORY_LABEL[w.category] ?? w.category}</div>
                          {w.appeal_message && (
                            <div
                              style={{
                                marginTop: '6px',
                                padding: '7px 9px',
                                borderRadius: '8px',
                                background: 'rgba(245, 158, 11, 0.12)',
                                border: '1px solid rgba(251, 191, 36, 0.38)',
                                fontSize: '0.75rem',
                                color: '#fef3c7',
                                lineHeight: 1.4,
                              }}
                            >
                              <strong>Justificativa do cliente:</strong> “{w.appeal_message}”
                              {w.appeal_submitted_at && (
                                <div style={{ fontSize: '0.68rem', color: '#fcd34d', marginTop: '2px' }}>
                                  Enviada em {fmtDate(w.appeal_submitted_at)}
                                </div>
                              )}
                            </div>
                          )}
                        </td>
                        <td>
                          {w.blocked_account ? (
                            w.appeal_status === 'pending' ? (
                              <span className="shield-badge status-warning">⏳ Em análise (Justificativa enviada)</span>
                            ) : (
                              <span className="shield-badge risk-critical">Acesso restrito (aguardando justificativa)</span>
                            )
                          ) : w.acknowledged_at ? (
                            <span className="shield-badge status-ok">Ciente em {fmtDate(w.acknowledged_at)}</span>
                          ) : (
                            <span className="shield-badge status-warning">Pendente na tela</span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            className={`shield-btn sm ${w.blocked_account ? 'success' : ''}`}
                            disabled={busy}
                            onClick={() => void handleResetUserWarnings(w)}
                          >
                            {w.blocked_account ? 'Liberar Acesso' : 'Zerar alertas'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="shield-card">
            <h3>
              <KeyRound size={16} color="#38bdf8" /> Sessões Monitoradas &amp; Revogação Imediata ({sessions.length})
            </h3>
            <div className="shield-table-wrap">
              <table className="shield-table">
                <thead>
                  <tr>
                    <th>Usuário</th>
                    <th>IP / Dispositivo</th>
                    <th>Última Atividade</th>
                    <th>Status</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: '20px', color: '#64748b' }}>
                        As novas sessões de login aparecerão aqui automaticamente.
                      </td>
                    </tr>
                  ) : (
                    sessions.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <strong>{s.user_name}</strong> ({s.user_role})
                          <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{s.user_email}</div>
                        </td>
                        <td>
                          <code>{s.ip_address}</code>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                            {[s.browser, s.os, s.device_category].filter(Boolean).join(' · ')}
                          </div>
                        </td>
                        <td>{fmtDate(s.last_seen_at)}</td>
                        <td>
                          {s.revoked_at ? (
                            <span className="shield-badge risk-high">Revogada em {fmtDate(s.revoked_at)}</span>
                          ) : (
                            <span className="shield-badge status-ok">Ativa</span>
                          )}
                        </td>
                        <td>
                          {!s.revoked_at && (
                            <button
                              type="button"
                              className="shield-btn sm primary"
                              disabled={busy}
                              onClick={() => void handleRevokeSession(s.id)}
                            >
                              Revogar Sessão
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================== ABA 4: BLOQUEIOS & HONEYPOTS ===================== */}
      {tab === 'blocks' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="shield-card">
            <h3>
              <Ban size={16} color="#f87171" /> Gerenciamento de Bloqueios e Lista de Permissões (Allowlist)
            </h3>
            <form onSubmit={(e) => void handleCreateManualBlock(e)} className="shield-form-grid">
              <label className="shield-field">
                <span>Endereço IP (IPv4 ou IPv6)</span>
                <input
                  className="shield-input"
                  placeholder="Ex: 191.123.45.67"
                  value={newIp}
                  onChange={(e) => setNewIp(e.target.value)}
                  required
                />
              </label>
              <label className="shield-field">
                <span>Tipo da Lista</span>
                <select className="shield-select" value={newIpType} onChange={(e) => setNewIpType(e.target.value as 'block' | 'allow')}>
                  <option value="block">Lista de Bloqueio (Blocklist)</option>
                  <option value="allow">Lista de Permissões (Allowlist — nunca bloqueia)</option>
                </select>
              </label>
              {newIpType === 'block' && (
                <label className="shield-field">
                  <span>Duração</span>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <input
                      type="number"
                      className="shield-input"
                      min={1}
                      max={43200}
                      disabled={newIpPermanent}
                      value={newIpMinutes}
                      onChange={(e) => setNewIpMinutes(Number(e.target.value))}
                      style={{ width: '100px' }}
                    />
                    <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>min</span>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '0.76rem' }}>
                      <input type="checkbox" checked={newIpPermanent} onChange={(e) => setNewIpPermanent(e.target.checked)} />
                      Permanente
                    </label>
                  </div>
                </label>
              )}
              <label className="shield-field">
                <span>Motivo</span>
                <input
                  className="shield-input"
                  placeholder="Motivo administrativo..."
                  value={newIpReason}
                  onChange={(e) => setNewIpReason(e.target.value)}
                />
              </label>
              <div style={{ display: 'flex', alignItems: 'flex-end' }}>
                <button type="submit" className="shield-btn primary" disabled={busy}>
                  Salvar Regra de IP
                </button>
              </div>
            </form>

            <div className="shield-table-wrap">
              <table className="shield-table">
                <thead>
                  <tr>
                    <th>IP</th>
                    <th>Tipo</th>
                    <th>Motivo</th>
                    <th>Validade / Status</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {blocks.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: '18px', color: '#64748b' }}>
                        Nenhum IP na lista de bloqueios ou permissões.
                      </td>
                    </tr>
                  ) : (
                    blocks.map((b) => (
                      <tr key={b.id} style={b.unblocked_at ? { opacity: 0.5 } : undefined}>
                        <td>
                          <code>{b.ip_address}</code>
                        </td>
                        <td>
                          <span className={`shield-badge ${b.list_type === 'allow' ? 'status-ok' : 'risk-critical'}`}>
                            {b.list_type === 'allow' ? 'Permitido (Allow)' : 'Bloqueado'}
                          </span>
                        </td>
                        <td>{b.reason}</td>
                        <td>
                          {b.unblocked_at
                            ? `Removido em ${fmtDate(b.unblocked_at)}`
                            : b.is_permanent
                              ? 'Permanente (Admin)'
                              : `Expira em ${fmtDate(b.expires_at)}`}
                        </td>
                        <td>
                          {!b.unblocked_at && (
                            <button type="button" className="shield-btn sm" disabled={busy} onClick={() => void handleDeleteBlock(b.id)}>
                              Desbloquear / Remover
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="shield-card">
            <h3>
              <Bug size={16} color="#34d399" /> Armadilhas Digitais Defensivas (Honeypots &amp; Honeytokens)
            </h3>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#94a3b8' }}>
              Recursos-isca puramente defensivos, sem credenciais ou dados reais. Qualquer scanner ou invasor que sondar essas rotas dispara alerta crítico imediato.
            </p>
            <div className="shield-table-wrap">
              <table className="shield-table">
                <thead>
                  <tr>
                    <th>Rota-Isca</th>
                    <th>Tipo</th>
                    <th>Descrição</th>
                    <th>Hits</th>
                    <th>Último Acesso</th>
                    <th>Ativo</th>
                  </tr>
                </thead>
                <tbody>
                  {honeypots.map((hp) => (
                    <tr key={hp.id}>
                      <td>
                        <code style={{ color: '#fde68a' }}>{hp.path_pattern}</code>
                      </td>
                      <td>{hp.resource_type}</td>
                      <td>{hp.description}</td>
                      <td>
                        <strong>{hp.hit_count}</strong>
                      </td>
                      <td>{fmtDate(hp.last_hit_at)}</td>
                      <td>
                        <button
                          type="button"
                          className={`shield-btn sm ${hp.enabled ? 'success' : ''}`}
                          disabled={busy}
                          onClick={() => void handleToggleHoneypot(hp)}
                        >
                          {hp.enabled ? 'Ativo' : 'Desativado'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================== ABA 5: IA DE SEGURANÇA ===================== */}
      {tab === 'ai' && (
        <div className="shield-card">
          <h3>
            <Bot size={18} color="#38bdf8" /> Assistente de Inteligência Artificial — Security Shield
          </h3>
          <p style={{ margin: 0, fontSize: '0.8rem', color: '#94a3b8' }}>
            Analisa logs reais sanitizados, identifica padrões de extração de moldes, falsos positivos e recomenda melhorias defensivas (protegido contra prompt injection; nunca altera produção sem sua ação).
          </p>

          <div className="shield-ai-chips">
            {AI_QUICK_PROMPTS.map((q) => (
              <button key={q} type="button" className="shield-ai-chip" disabled={aiLoading} onClick={() => void handleAskAi(q)}>
                {q}
              </button>
            ))}
          </div>

          <div className="shield-ai-chat">
            {aiMessages.map((m, idx) => (
              <div key={idx} className={`shield-ai-msg ${m.role}`}>
                <div>{m.text}</div>
                {m.meta && <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '6px' }}>{m.meta}</div>}
              </div>
            ))}
            {aiLoading && (
              <div className="shield-ai-msg assistant" style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
                <Loader2 size={15} className="mold-import-spinner" /> Analisando telemetria de segurança...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleAskAi();
            }}
            style={{ display: 'flex', gap: '8px' }}
          >
            <input
              className="shield-input"
              style={{ flex: 1 }}
              placeholder="Pergunte sobre invasões, moldes, contas suspeitas ou vulnerabilidades..."
              value={aiQuestion}
              onChange={(e) => setAiQuestion(e.target.value)}
              disabled={aiLoading}
            />
            <button type="submit" className="shield-btn cyan" disabled={aiLoading || !aiQuestion.trim()}>
              <Send size={14} /> Perguntar
            </button>
          </form>
        </div>
      )}

      {/* ===================== ABA 6: REGRAS, 2FA, CONFIG & AUDITORIA ===================== */}
      {tab === 'settings' && settingsDraft && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {/* Configurações Gerais e Alertas */}
          <form onSubmit={(e) => void handleSaveSettings(e)} className="shield-card">
            <div className="shield-card-head">
              <h3>
                <Sliders size={16} color="#38bdf8" /> Configurações Gerais, Modo de Operação e Alertas
              </h3>
              <button type="submit" className="shield-btn cyan" disabled={busy}>
                Salvar Configurações
              </button>
            </div>

            <div className="shield-form-grid">
              <label className="shield-field">
                <span>Modo de Operação do Security Shield</span>
                <select
                  className="shield-select"
                  value={settingsDraft.enforcement_mode}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, enforcement_mode: e.target.value as SecurityEnforcementMode })}
                >
                  <option value="monitor">Monitoramento (recomendado inicialmente — zero bloqueios automáticos)</option>
                  <option value="balanced">Balanceado (bloqueia SQLi, XSS, .env e ataques evidentes)</option>
                  <option value="strict">Rigoroso (bloqueios temporários automáticos + rate limit ativo)</option>
                </select>
              </label>

              <label className="shield-field">
                <span>Nível mínimo para gerar alertas (Pop-up / Notificações / Push)</span>
                <select
                  className="shield-select"
                  value={settingsDraft.alert_min_level ?? settingsDraft.alert_min_risk ?? 'high'}
                  onChange={(e) => {
                    const val = e.target.value as SecurityRiskLevel;
                    setSettingsDraft({ ...settingsDraft, alert_min_level: val, alert_min_risk: val });
                  }}
                >
                  <option value="critical">Apenas Crítico (75–100)</option>
                  <option value="high">Alto e Crítico (50–100)</option>
                  <option value="moderate">Moderado, Alto e Crítico (25–100)</option>
                  <option value="low">Todos os níveis (0–100)</option>
                </select>
              </label>

              <label className="shield-field">
                <span>Alertas na tela do invasor antes de bloquear</span>
                <input
                  type="number"
                  className="shield-input"
                  min={1}
                  max={10}
                  value={settingsDraft.user_warning_max_strikes ?? 3}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, user_warning_max_strikes: Number(e.target.value) })}
                />
              </label>

              <label className="shield-field">
                <span>Limite de requisições API / min por IP</span>
                <input
                  type="number"
                  className="shield-input"
                  min={20}
                  max={2000}
                  value={settingsDraft.api_rate_limit_per_min}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, api_rate_limit_per_min: Number(e.target.value) })}
                />
              </label>

              <label className="shield-field">
                <span>Limite de downloads por hora por conta</span>
                <input
                  type="number"
                  className="shield-input"
                  min={10}
                  max={1000}
                  value={settingsDraft.download_limit_per_hour}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, download_limit_per_hour: Number(e.target.value) })}
                />
              </label>

              <label className="shield-field">
                <span>Janela de agrupamento de alertas (segundos)</span>
                <input
                  type="number"
                  className="shield-input"
                  min={60}
                  max={3600}
                  value={settingsDraft.alert_group_window_sec}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, alert_group_window_sec: Number(e.target.value) })}
                />
              </label>

              <label className="shield-field">
                <span>Retenção LGPD dos logs (dias)</span>
                <input
                  type="number"
                  className="shield-input"
                  min={7}
                  max={365}
                  value={settingsDraft.retention_days}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, retention_days: Number(e.target.value) })}
                />
              </label>

              <label className="shield-field">
                <span>E-mail para alertas críticos (opcional)</span>
                <input
                  type="email"
                  className="shield-input"
                  placeholder="Usa o e-mail padrão do sistema se vazio"
                  value={settingsDraft.notify_email_to ?? ''}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, notify_email_to: e.target.value || null })}
                />
              </label>

              <label className="shield-field">
                <span>Webhook externo para alertas (ex: WhatsApp gateway opcional)</span>
                <input
                  type="url"
                  className="shield-input"
                  placeholder="https://..."
                  value={settingsDraft.notify_whatsapp_webhook ?? ''}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, notify_whatsapp_webhook: e.target.value || null })}
                />
              </label>
            </div>

            <div className="shield-form-grid">
              <label className="shield-toggle-row">
                <span>Security Shield ativo</span>
                <input
                  type="checkbox"
                  checked={settingsDraft.shield_enabled}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, shield_enabled: e.target.checked })}
                />
              </label>
              <label className="shield-toggle-row">
                <span>Alerta em Pop-up no painel ADM</span>
                <input
                  type="checkbox"
                  checked={settingsDraft.notify_popup}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, notify_popup: e.target.checked })}
                />
              </label>
              <label className="shield-toggle-row">
                <span>Salvar na aba Notificações do ADM</span>
                <input
                  type="checkbox"
                  checked={settingsDraft.notify_panel}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, notify_panel: e.target.checked })}
                />
              </label>
              <label className="shield-toggle-row">
                <span>Enviar Push PWA para o ADM</span>
                <input
                  type="checkbox"
                  checked={settingsDraft.notify_push}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, notify_push: e.target.checked })}
                />
              </label>
              <label className="shield-toggle-row">
                <span>Enviar alerta por E-mail</span>
                <input
                  type="checkbox"
                  checked={settingsDraft.notify_email}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, notify_email: e.target.checked })}
                />
              </label>
              <label className="shield-toggle-row">
                <span>Avisar invasor na tela (1/3, 2/3, 3/3)</span>
                <input
                  type="checkbox"
                  checked={settingsDraft.user_warning_enabled ?? true}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, user_warning_enabled: e.target.checked })}
                />
              </label>
              <label className="shield-toggle-row">
                <span>Bloquear conta/IP automaticamente no 3º alerta</span>
                <input
                  type="checkbox"
                  checked={settingsDraft.user_warning_auto_block ?? true}
                  onChange={(e) => setSettingsDraft({ ...settingsDraft, user_warning_auto_block: e.target.checked })}
                />
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" className="shield-btn" disabled={busy} onClick={() => void handleCleanup()}>
                <Trash2 size={14} /> Executar Limpeza LGPD Agora
              </button>
              <button type="submit" className="shield-btn cyan" disabled={busy}>
                Salvar Alterações
              </button>
            </div>
          </form>

          {/* 2FA TOTP para Administradores */}
          <div className="shield-card">
            <div className="shield-card-head">
              <h3>
                <KeyRound size={16} color="#fbbf24" /> Autenticação em Dois Fatores (2FA TOTP) para Administradores
              </h3>
              <span className={`shield-badge ${settingsDraft.admin_2fa_enabled ? 'status-ok' : 'status-warning'}`}>
                {settingsDraft.admin_2fa_enabled ? '2FA Ativo' : '2FA Desativado'}
              </span>
            </div>
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#94a3b8' }}>
              Compatível com Google Authenticator, Microsoft Authenticator e Authy (padrão RFC 6238, 6 dígitos).
            </p>
            {!settingsDraft.admin_2fa_enabled ? (
              <>
                {!totpSetup ? (
                  <div>
                    <button type="button" className="shield-btn cyan" disabled={busy} onClick={() => void handleStart2faSetup()}>
                      Configurar 2FA do Administrador
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', background: 'rgba(2,6,23,0.55)', padding: '14px', borderRadius: '10px', border: '1px solid #334155' }}>
                    <div style={{ fontSize: '0.82rem' }}>
                      1. Abra seu aplicativo autenticador (Google Authenticator ou Authy) e adicione uma chave manual:
                    </div>
                    <code style={{ fontSize: '1.05rem', letterSpacing: '0.12em', color: '#fde68a', background: '#0f172a', padding: '10px', borderRadius: '8px' }}>
                      {totpSetup.secret}
                    </code>
                    <div style={{ fontSize: '0.74rem', color: '#64748b', wordBreak: 'break-all' }}>URI: {totpSetup.otpauth_url}</div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <input
                        className="shield-input"
                        placeholder="Digite o código de 6 dígitos"
                        maxLength={6}
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        style={{ width: '210px' }}
                      />
                      <button type="button" className="shield-btn success" disabled={busy || totpCode.length !== 6} onClick={() => void handleConfirm2fa()}>
                        Confirmar e Ativar 2FA
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div>
                <button type="button" className="shield-btn primary" disabled={busy} onClick={() => void handleDisable2fa()}>
                  Desativar 2FA do Administrador
                </button>
              </div>
            )}
          </div>

          {/* Regras de Detecção */}
          <div className="shield-card">
            <h3>
              <Shield size={16} color="#34d399" /> Regras de Detecção e Pontuação
            </h3>
            <div className="shield-table-wrap">
              <table className="shield-table">
                <thead>
                  <tr>
                    <th>Regra</th>
                    <th>Peso</th>
                    <th>Modo</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.name}</strong>
                        <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{r.description}</div>
                      </td>
                      <td>{r.risk_weight}/100</td>
                      <td>
                        <select
                          className="shield-select"
                          value={r.mode}
                          disabled={busy || r.code === 'devtools_signal'}
                          onChange={(e) => void handleUpdateRule(r, { mode: e.target.value as SecurityRuleItem['mode'] })}
                        >
                          <option value="monitor">Monitorar</option>
                          <option value="block">Bloquear</option>
                          <option value="challenge">Desafiar</option>
                        </select>
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`shield-btn sm ${r.enabled ? 'success' : ''}`}
                          disabled={busy}
                          onClick={() => void handleUpdateRule(r, { enabled: !r.enabled })}
                        >
                          {r.enabled ? 'Ativa' : 'Pausada'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Relatório de Vulnerabilidades & Ferramentas Open Source */}
          {overview?.audit_report && (
            <div className="shield-grid-2">
              <div className="shield-card">
                <h3>
                  <ShieldCheck size={16} color="#34d399" /> Relatório Automático de Vulnerabilidades
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {(overview.audit_report.checks ?? []).map((chk, idx) => (
                    <div key={chk.id ?? chk.code ?? idx} style={{ padding: '10px', borderRadius: '9px', background: 'rgba(2,6,23,0.45)', border: '1px solid #1e293b' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <strong style={{ fontSize: '0.82rem' }}>{chk.title}</strong>
                        <span
                          className={`shield-badge ${
                            chk.status === 'ok'
                              ? 'status-ok'
                              : chk.status === 'warning'
                                ? 'status-warning'
                                : chk.status === 'info'
                                  ? 'risk-low'
                                  : 'risk-critical'
                          }`}
                        >
                          {chk.status === 'ok'
                            ? 'Protegido'
                            : chk.status === 'warning'
                              ? 'Atenção'
                              : chk.status === 'info'
                                ? 'Info'
                                : 'Crítico'}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: '#94a3b8', marginTop: '4px' }}>{chk.detail}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="shield-card">
                <h3>
                  <Globe size={16} color="#38bdf8" /> Avaliação de Ferramentas Open Source (VPS)
                </h3>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {(overview.audit_report.opensource_analysis ?? overview.audit_report.open_source_tools ?? []).map((t) => (
                    <div key={t.name} style={{ padding: '10px', borderRadius: '9px', background: 'rgba(2,6,23,0.45)', border: '1px solid #1e293b' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.82rem' }}>
                          {t.name} <span style={{ fontWeight: 400, color: '#64748b' }}>({t.license})</span>
                        </strong>
                        <span className="shield-badge risk-low">{t.recommendation}</span>
                      </div>
                      <div style={{ fontSize: '0.74rem', color: '#94a3b8', marginTop: '4px' }}>
                        <strong>Consumo:</strong> {t.footprint ?? t.resource_impact ?? '-'}
                        {t.status ? ` · Status: ${t.status}` : ''}
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#cbd5e1', marginTop: '3px' }}>{t.notes ?? t.reason ?? ''}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Logs de Auditoria Administrativa */}
          <div className="shield-card">
            <h3>
              <FileText size={16} color="#94a3b8" /> Auditoria de Ações Administrativas ({auditLogs.length})
            </h3>
            <div className="shield-table-wrap">
              <table className="shield-table">
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Admin</th>
                    <th>Ação</th>
                    <th>Alvo</th>
                    <th>IP</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', padding: '18px', color: '#64748b' }}>
                        Nenhuma ação administrativa registrada ainda.
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((a) => (
                      <tr key={a.id}>
                        <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(a.created_at)}</td>
                        <td>{a.admin_name}</td>
                        <td>
                          <code>{a.action}</code>
                        </td>
                        <td>
                          {a.target_type} {a.target_id ? `#${a.target_id}` : ''}
                        </td>
                        <td>
                          <code>{a.ip_address || '-'}</code>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
