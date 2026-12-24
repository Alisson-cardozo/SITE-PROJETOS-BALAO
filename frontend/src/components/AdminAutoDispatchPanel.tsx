import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Clock,
  Loader2,
  Mail,
  Pencil,
  Play,
  Plus,
  Power,
  Ticket,
  Trash2,
  UserPlus,
  UserX,
  X,
  Zap,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { CouponPricePreviewCard } from './CouponPricePreviewCard';
import type {
  AutoDispatchOverview,
  AutoDispatchRule,
  AutoDispatchRulePayload,
  AutoDispatchTriggerType,
  Plano,
} from '../types';

function formatDataHora(iso: string | null | undefined): string {
  if (!iso) return 'Nunca';
  const match = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!match) return iso;
  const [, year, month, day, hour, minute] = match;
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

const emptyRuleForm: AutoDispatchRulePayload = {
  name: '',
  trigger_type: 'after_expiry',
  days_offset: 1,
  days_max: 10,
  enabled: true,
  send_email: true,
  show_popup: true,
  titulo: '',
  conteudo: '',
  coupon_enabled: true,
  coupon_percentual: 10,
  coupon_codigo: 'MINHA-RENOVACAO',
  coupon_valid_days: 7,
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '9px 12px',
  background: '#0b0f18',
  border: '1px solid #2d3748',
  borderRadius: '7px',
  color: '#fff',
  fontSize: '13.5px',
  outline: 'none',
  boxSizing: 'border-box',
};

export function AdminAutoDispatchPanel() {
  const { token } = useAuth();
  const [overview, setOverview] = useState<AutoDispatchOverview | null>(null);
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [busyRuleId, setBusyRuleId] = useState<number | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [runFeedback, setRunFeedback] = useState<string | null>(null);

  // Modal de criar/editar regra
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<AutoDispatchRulePayload>(emptyRuleForm);
  const [codeEdited, setCodeEdited] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [res, planosRes] = await Promise.all([
        api.adminListAutoDispatchRules(token),
        api.adminListPlanos(token).catch(() => ({ data: [] as Plano[] })),
      ]);
      setOverview(res.data);
      setPlanos(planosRes.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar as regras automáticas.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = (trigger: AutoDispatchTriggerType) => {
    setEditingId(null);
    setCodeEdited(false);
    setFormError(null);
    if (trigger === 'before_expiry') {
      setForm({
        name: 'Aviso: 3 dias antes de vencer',
        trigger_type: 'before_expiry',
        days_offset: 3,
        days_max: null,
        enabled: true,
        send_email: true,
        show_popup: true,
        titulo: 'Seu acesso ao Alisson Projetos vence em {{dias_restantes}}',
        conteudo:
          'Olá {{nome}},\n\nSeu acesso ao Alisson Projetos vence em {{data_vencimento}}.\n\nRenove antes do vencimento para continuar usando todas as ferramentas sem interrupção!',
        coupon_enabled: false,
        coupon_percentual: 15,
        coupon_codigo: 'RENOVA15',
        coupon_valid_days: 5,
      });
    } else if (trigger === 'never_subscribed') {
      setForm({
        name: 'Alerta: Clientes que nunca assinaram (20% OFF)',
        trigger_type: 'never_subscribed',
        days_offset: 0,
        days_max: null,
        enabled: true,
        send_email: true,
        show_popup: true,
        titulo: 'Sua primeira assinatura com {{desconto}} OFF — de {{valor_original}} por apenas {{valor_com_desconto}}!',
        conteudo:
          'Olá {{nome}},\n\nVimos que você já criou sua conta no Alisson Projetos, mas ainda não ativou um plano.\n\nLiberamos um cupom exclusivo de {{desconto}} OFF para sua primeira assinatura: de {{valor_original}} você paga apenas {{valor_com_desconto}} usando o cupom {{cupom}}!',
        coupon_enabled: true,
        coupon_percentual: 20,
        coupon_codigo: 'MINHA-PRIMEIRA-ASSINATURA',
        coupon_valid_days: 7,
      });
    } else {
      setForm({
        name: 'Retorno: Vencido de 1 a 10 dias (10% OFF)',
        trigger_type: 'after_expiry',
        days_offset: 1,
        days_max: 10,
        enabled: true,
        send_email: true,
        show_popup: true,
        titulo: 'Renove com {{desconto}} OFF — de {{valor_original}} por apenas {{valor_com_desconto}}!',
        conteudo:
          'Olá {{nome}},\n\nSeu plano venceu há {{dias_vencido}} e preparamos um desconto especial de {{desconto}} OFF para sua renovação: de {{valor_original}} você paga apenas {{valor_com_desconto}} usando o cupom {{cupom}}!',
        coupon_enabled: true,
        coupon_percentual: 10,
        coupon_codigo: 'MINHA-RENOVACAO',
        coupon_valid_days: 7,
      });
    }
    setShowModal(true);
  };

  const openEdit = (rule: AutoDispatchRule) => {
    setEditingId(rule.id);
    setCodeEdited(Boolean(rule.coupon_codigo));
    setFormError(null);
    setForm({
      name: rule.name,
      trigger_type: rule.trigger_type,
      days_offset: rule.days_offset,
      days_max: rule.days_max ?? null,
      enabled: rule.enabled,
      send_email: rule.send_email,
      show_popup: rule.show_popup,
      titulo: rule.titulo,
      conteudo: rule.conteudo,
      coupon_enabled: rule.coupon_enabled,
      coupon_percentual: rule.coupon_percentual ?? 20,
      coupon_codigo: rule.coupon_codigo ?? 'VOLTA20',
      coupon_valid_days: rule.coupon_valid_days ?? 7,
    });
    setShowModal(true);
  };

  const handleToggleEnabled = async (rule: AutoDispatchRule) => {
    if (!token) return;
    setBusyRuleId(rule.id);
    setRunFeedback(null);
    try {
      await api.adminUpdateAutoDispatchRule(
        rule.id,
        {
          name: rule.name,
          trigger_type: rule.trigger_type,
          days_offset: rule.days_offset,
          days_max: rule.days_max ?? null,
          enabled: !rule.enabled,
          send_email: rule.send_email,
          show_popup: rule.show_popup,
          titulo: rule.titulo,
          conteudo: rule.conteudo,
          coupon_enabled: rule.coupon_enabled,
          coupon_percentual: rule.coupon_percentual,
          coupon_codigo: rule.coupon_codigo,
          coupon_valid_days: rule.coupon_valid_days,
        },
        token
      );
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível alterar o status da regra.');
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleSave = async () => {
    if (!token) return;
    setFormError(null);
    if (!form.send_email && !form.show_popup) {
      setFormError('Marque pelo menos um canal: E-mail ou Pop-up no aplicativo.');
      return;
    }
    if (form.titulo.trim().length < 3 || form.conteudo.trim().length < 5) {
      setFormError('Preencha o título e o conteúdo da mensagem.');
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        await api.adminUpdateAutoDispatchRule(editingId, form, token);
      } else {
        await api.adminCreateAutoDispatchRule(form, token);
      }
      setShowModal(false);
      await load();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Não foi possível salvar a regra.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (rule: AutoDispatchRule) => {
    if (!token) return;
    if (!window.confirm(`Excluir a regra automática "${rule.name}"?`)) return;
    setBusyRuleId(rule.id);
    try {
      await api.adminDeleteAutoDispatchRule(rule.id, token);
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível excluir a regra.');
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleDeleteAll = async () => {
    if (!token || rules.length === 0) return;
    if (!window.confirm(`Excluir todas as ${rules.length} regra(s) automática(s)?\nSem nenhuma regra, o sistema não enviará nada automaticamente.`)) return;
    setRunningAll(true);
    try {
      for (const r of rules) {
        await api.adminDeleteAutoDispatchRule(r.id, token);
      }
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível excluir todas as regras.');
    } finally {
      setRunningAll(false);
    }
  };

  const handleRunRule = async (rule: AutoDispatchRule) => {
    if (!token) return;
    if (
      !window.confirm(
        `Executar agora a regra "${rule.name}"?\nClientes pendentes neste momento: ${rule.pending_now}.\n(Cada cliente só recebe 1 vez por ciclo de vencimento.)`
      )
    ) {
      return;
    }
    setBusyRuleId(rule.id);
    setRunFeedback(null);
    try {
      const res = await api.adminRunAutoDispatchRule(rule.id, token);
      const d = res.data;
      setRunFeedback(
        `Regra "${d.rule_name}" executada: ${d.matched} cliente(s) neste lote · ${d.emails_sent} e-mail(s) enviado(s)` +
          (d.emails_failed > 0 ? ` · ${d.emails_failed} falha(s)` : '') +
          (d.popups_scheduled > 0 ? ` · ${d.popups_scheduled} pop-up(s) agendado(s)` : '') +
          (d.cupom_codigo ? ` · Cupom: ${d.cupom_codigo}` : '') +
          (d.remaining && d.remaining > 0
            ? ` · Ainda restam ${d.remaining} na fila (clique novamente para enviar o próximo lote de 25 ou aguarde o envio automático de hora em hora).`
            : '')
      );
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível executar a regra.');
    } finally {
      setBusyRuleId(null);
    }
  };

  const handleRunAll = async () => {
    if (!token) return;
    const activeCount = (overview?.rules ?? []).filter((r) => r.enabled).length;
    if (activeCount === 0) {
      alert('Nenhuma regra automática está ativada. Ligue pelo menos uma regra primeiro.');
      return;
    }
    if (!window.confirm(`Executar agora todas as ${activeCount} regra(s) ativa(s)?`)) return;
    setRunningAll(true);
    setRunFeedback(null);
    try {
      const res = await api.adminRunAllAutoDispatchRules(token);
      const d = res.data;
      setRunFeedback(
        `Execução concluída (${d.rules_executed} regra(s) ativa(s)): ${d.total_matched} cliente(s) · ${d.total_emails_sent} e-mail(s) enviado(s) · ${d.total_popups} pop-up(s).`
      );
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Erro ao executar regras.');
    } finally {
      setRunningAll(false);
    }
  };

  const rules = overview?.rules ?? [];
  const logs = overview?.recent_logs ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Explicação e ações do topo */}
      <div
        className="admin-sub-card"
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ maxWidth: '720px' }}>
          <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Zap size={18} color="#facc15" />
            Régua Automática (Vencimento e Clientes que Nunca Assinaram)
          </h3>
          <p style={{ margin: '6px 0 0', fontSize: '13px', color: '#94a3b8', lineHeight: 1.5 }}>
            O servidor verifica automaticamente <strong>de hora em hora</strong>. Crie regras para <strong>antes de vencer</strong>, <strong>após vencer</strong> ou para <strong>quem criou conta e nunca assinou</strong> (com ou sem cupom de desconto). Cada cliente recebe apenas <strong>1 vez por ciclo</strong> (e e-mails inválidos do Gmail são pulados).
          </p>
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => openCreate('before_expiry')}
            style={{
              background: 'rgba(236, 201, 75, 0.14)',
              border: '1px solid rgba(236, 201, 75, 0.45)',
              color: '#faf089',
              borderRadius: '8px',
              padding: '9px 13px',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Plus size={14} /> Nova regra (Antes de vencer)
          </button>
          <button
            type="button"
            onClick={() => openCreate('after_expiry')}
            style={{
              background: 'rgba(34, 197, 94, 0.14)',
              border: '1px solid rgba(34, 197, 94, 0.45)',
              color: '#86efac',
              borderRadius: '8px',
              padding: '9px 13px',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Plus size={14} /> Nova regra (Após vencer)
          </button>
          <button
            type="button"
            onClick={() => openCreate('never_subscribed')}
            style={{
              background: 'rgba(56, 189, 248, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              color: '#bae6fd',
              borderRadius: '8px',
              padding: '9px 13px',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <Plus size={14} /> Nova regra (Nunca assinaram)
          </button>
          <button
            type="button"
            disabled={runningAll}
            onClick={() => void handleRunAll()}
            style={{
              background: '#2563eb',
              border: 'none',
              color: '#fff',
              borderRadius: '8px',
              padding: '9px 14px',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: runningAll ? 'default' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            {runningAll ? <Loader2 size={14} className="mold-import-spinner" /> : <Play size={14} />}
            Rodar ativas agora
          </button>
          {rules.length > 0 && (
            <button
              type="button"
              disabled={runningAll}
              onClick={() => void handleDeleteAll()}
              style={{
                background: 'rgba(220, 38, 38, 0.16)',
                border: '1px solid rgba(220, 38, 38, 0.45)',
                color: '#fca5a5',
                borderRadius: '8px',
                padding: '9px 13px',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: runningAll ? 'default' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Trash2 size={14} /> Apagar todas
            </button>
          )}
        </div>
      </div>

      {runFeedback && (
        <div
          style={{
            padding: '12px 15px',
            borderRadius: '10px',
            background: 'rgba(34, 197, 94, 0.12)',
            border: '1px solid rgba(34, 197, 94, 0.4)',
            color: '#bbf7d0',
            fontSize: '13.5px',
          }}
        >
          ✅ {runFeedback}
        </div>
      )}

      {error && (
        <div style={{ padding: '12px 15px', borderRadius: '10px', background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div style={{ textAlign: 'center', padding: '32px', color: '#94a3b8' }}>
          <Loader2 size={20} className="mold-import-spinner" /> Carregando regras automáticas...
        </div>
      ) : rules.length === 0 ? (
        <div
          style={{
            background: '#111622',
            border: '1px dashed #334155',
            borderRadius: '12px',
            padding: '32px 20px',
            textAlign: 'center',
            color: '#94a3b8',
            fontSize: '13.5px',
            lineHeight: 1.6,
          }}
        >
          <strong style={{ color: '#f8fafc', fontSize: '15px', display: 'block', marginBottom: '6px' }}>
            Nenhuma regra automática ativa ou cadastrada
          </strong>
          O sistema <strong>não fará nenhum envio automático</strong> enquanto não houver regras aqui.
          <br />
          Use os botões <strong>+ Nova regra (Antes de vencer)</strong> ou <strong>+ Nova regra (Após vencer)</strong> acima para criar quantas quiser.
        </div>
      ) : (
        <div className="admin-auto-rules-grid">
          {rules.map((rule) => {
            const isBefore = rule.trigger_type === 'before_expiry';
            const isNever = rule.trigger_type === 'never_subscribed';
            const busy = busyRuleId === rule.id;
            return (
              <div
                key={rule.id}
                className="admin-sub-card"
                style={{
                  border: rule.enabled
                    ? isBefore
                      ? '1.5px solid rgba(236, 201, 75, 0.6)'
                      : isNever
                        ? '1.5px solid rgba(56, 189, 248, 0.6)'
                        : '1.5px solid rgba(34, 197, 94, 0.6)'
                    : '1px solid #1f293d',
                  gap: '12px',
                }}
              >
                {/* Cabeçalho do card */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '11.5px',
                          fontWeight: 700,
                          padding: '3px 9px',
                          borderRadius: '999px',
                          background: isBefore
                            ? 'rgba(236, 201, 75, 0.16)'
                            : isNever
                              ? 'rgba(56, 189, 248, 0.16)'
                              : 'rgba(237, 137, 54, 0.16)',
                          color: isBefore ? '#faf089' : isNever ? '#7dd3fc' : '#fbd38d',
                        }}
                      >
                        {isBefore ? <Clock size={12} /> : isNever ? <UserPlus size={12} /> : <UserX size={12} />}
                        {isBefore
                          ? `${rule.days_offset} dia(s) antes de vencer`
                          : isNever
                            ? rule.days_max
                              ? `Nunca assinaram · ${rule.days_offset} a ${rule.days_max} dias (máx. 2 e-mails)`
                              : rule.days_offset > 0
                                ? `Nunca assinaram · há ${rule.days_offset}+ dia(s) (máx. 2 e-mails)`
                                : 'Nunca assinaram · máx. 2 e-mails por cliente'
                            : rule.days_max
                              ? `Vencido de ${rule.days_offset} a ${rule.days_max} dias`
                              : `Vencido há ${rule.days_offset}+ dia(s)`}
                      </span>
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 700,
                          padding: '3px 8px',
                          borderRadius: '999px',
                          background: rule.enabled ? 'rgba(34,197,94,0.18)' : 'rgba(148,163,184,0.15)',
                          color: rule.enabled ? '#4ade80' : '#94a3b8',
                        }}
                      >
                        {rule.enabled ? '● AUTOMÁTICO ATIVO' : '○ DESLIGADO'}
                      </span>
                    </div>
                    <h4 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#f8fafc' }}>{rule.name}</h4>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleToggleEnabled(rule)}
                    style={{
                      background: rule.enabled ? '#16a34a' : '#1e293b',
                      border: rule.enabled ? '1px solid #22c55e' : '1px solid #334155',
                      color: '#fff',
                      borderRadius: '8px',
                      padding: '7px 12px',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <Power size={13} />
                    {rule.enabled ? 'Desligar' : 'Ligar automático'}
                  </button>
                </div>

                {/* Badges de canais + cupom */}
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  {rule.send_email && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', fontWeight: 600, padding: '3px 8px', borderRadius: '6px', background: 'rgba(56,189,248,0.12)', color: '#7dd3fc' }}>
                      <Mail size={12} /> E-mail
                    </span>
                  )}
                  {rule.show_popup && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', fontWeight: 600, padding: '3px 8px', borderRadius: '6px', background: 'rgba(34,197,94,0.12)', color: '#86efac' }}>
                      <Bell size={12} /> Pop-up no App
                    </span>
                  )}
                  {rule.coupon_enabled && rule.coupon_codigo ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', fontSize: '11.5px', fontWeight: 700, padding: '3px 8px', borderRadius: '6px', background: 'rgba(234,179,8,0.18)', color: '#fde047', fontFamily: 'monospace' }}>
                      <Ticket size={12} /> {rule.coupon_codigo} ({rule.coupon_percentual}% OFF
                      {rule.coupon_valid_days ? ` · ${rule.coupon_valid_days}d` : ''})
                    </span>
                  ) : (
                    <span style={{ fontSize: '11.5px', padding: '3px 8px', borderRadius: '6px', background: 'rgba(148,163,184,0.1)', color: '#94a3b8' }}>
                      Sem cupom
                    </span>
                  )}
                </div>

                {/* Prévia da mensagem */}
                <div style={{ background: '#0b0f18', border: '1px solid #1e293b', borderRadius: '8px', padding: '10px 12px', fontSize: '12.5px' }}>
                  <div style={{ fontWeight: 700, color: '#38bdf8', marginBottom: '4px' }}>{rule.titulo}</div>
                  <div style={{ color: '#cbd5e1', whiteSpace: 'pre-wrap', lineHeight: 1.45, maxHeight: '90px', overflowY: 'auto' }}>
                    {rule.conteudo}
                  </div>
                </div>

                {/* Métricas e botões */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', borderTop: '1px solid #1f293d', paddingTop: '10px' }}>
                  <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                    Elegíveis agora:{' '}
                    <strong style={{ color: rule.pending_now > 0 ? '#fde047' : '#e2e8f0' }}>{rule.pending_now}</strong>
                    {' · '}Total enviados: <strong style={{ color: '#4ade80' }}>{rule.total_sent}</strong>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>Última checagem: {formatDataHora(rule.last_run_at)}</div>
                  </div>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRunRule(rule)}
                      title="Disparar agora para os clientes elegíveis desta regra"
                      style={{
                        background: '#1e293b',
                        border: '1px solid #334155',
                        color: '#93c5fd',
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
                      {busy ? <Loader2 size={12} className="mold-import-spinner" /> : <Play size={12} />}
                      Executar agora
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openEdit(rule)}
                      style={{
                        background: '#2b6cb0',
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
                      <Pencil size={12} /> Editar
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDelete(rule)}
                      title="Excluir regra"
                      style={{
                        background: '#991b1b',
                        border: 'none',
                        color: '#fff',
                        borderRadius: '6px',
                        padding: '6px 8px',
                        cursor: 'pointer',
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Histórico recente de disparos automáticos */}
      <div className="admin-sub-card">
        <h4 style={{ margin: '0 0 6px', fontSize: '15.5px', fontWeight: 700, color: '#f8fafc' }}>
          Últimos disparos automáticos enviados ({logs.length})
        </h4>
        {logs.length === 0 ? (
          <p style={{ color: '#64748b', fontSize: '13px', margin: 0 }}>
            Nenhum disparo automático realizado ainda. Ligue uma regra acima (ou clique em "Executar agora") para começar.
          </p>
        ) : (
          <>
            <div className="admin-desktop-table">
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12.5px', minWidth: '640px' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #1e293b', color: '#94a3b8', textAlign: 'left' }}>
                    <th style={{ padding: '8px' }}>Data</th>
                    <th style={{ padding: '8px' }}>Regra</th>
                    <th style={{ padding: '8px' }}>Cliente</th>
                    <th style={{ padding: '8px' }}>Canais</th>
                    <th style={{ padding: '8px' }}>Cupom</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((l) => (
                    <tr key={l.id} style={{ borderBottom: '1px solid #161f30', color: '#e2e8f0' }}>
                      <td style={{ padding: '8px', color: '#94a3b8', whiteSpace: 'nowrap' }}>{formatDataHora(l.sent_at)}</td>
                      <td style={{ padding: '8px', fontWeight: 600 }}>{l.rule_name}</td>
                      <td style={{ padding: '8px' }}>
                        <div>{l.user_name}</div>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>{l.user_email}</div>
                      </td>
                      <td style={{ padding: '8px' }}>
                        <div style={{ display: 'flex', gap: '5px' }}>
                          {l.email_sent && <span style={{ fontSize: '11px', padding: '2px 6px', borderRadius: '4px', background: 'rgba(56,189,248,0.14)', color: '#7dd3fc' }}>E-mail</span>}
                          {l.popup_created && <span style={{ fontSize: '11px', padding: '2px 6px', borderRadius: '4px', background: 'rgba(34,197,94,0.14)', color: '#86efac' }}>Pop-up</span>}
                        </div>
                      </td>
                      <td style={{ padding: '8px', fontFamily: 'monospace', color: '#fde047' }}>{l.cupom_codigo || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="admin-mobile-cards">
              {logs.map((l) => (
                <div key={`m-log-${l.id}`} className="admin-mobile-card">
                  <div className="admin-mobile-card-head">
                    <div style={{ minWidth: 0, flex: '1 1 160px' }}>
                      <div style={{ fontWeight: 700, color: '#f8fafc', fontSize: '13.5px' }}>{l.user_name}</div>
                      <div style={{ fontSize: '11.5px', color: '#94a3b8', wordBreak: 'break-all' }}>{l.user_email}</div>
                    </div>
                    <span style={{ fontSize: '11px', color: '#94a3b8', whiteSpace: 'nowrap' }}>{formatDataHora(l.sent_at)}</span>
                  </div>
                  <div style={{ fontSize: '12px', color: '#cbd5e1', fontWeight: 600 }}>{l.rule_name}</div>
                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {l.email_sent && <span style={{ fontSize: '11px', padding: '2px 7px', borderRadius: '5px', background: 'rgba(56,189,248,0.14)', color: '#7dd3fc' }}>E-mail</span>}
                    {l.popup_created && <span style={{ fontSize: '11px', padding: '2px 7px', borderRadius: '5px', background: 'rgba(34,197,94,0.14)', color: '#86efac' }}>Pop-up</span>}
                    {l.cupom_codigo && <span style={{ fontSize: '11px', fontFamily: 'monospace', padding: '2px 7px', borderRadius: '5px', background: 'rgba(234,179,8,0.16)', color: '#fde047' }}>{l.cupom_codigo}</span>}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Modal de Criar / Editar Regra */}
      {showModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.78)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px',
            backdropFilter: 'blur(4px)',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: '580px',
              maxHeight: '92vh',
              overflowY: 'auto',
              background: '#111622',
              border: '1px solid #24304f',
              borderRadius: '14px',
              padding: '22px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '18px' }}>
                {editingId ? 'Editar regra automática' : 'Nova regra automática'}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>

            <div className="admin-modal-grid-2">
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>Nome da regra</label>
                <input
                  style={inputStyle}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex: Aviso 3 dias antes / Vencido há 10 dias"
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>Quando disparar?</label>
                <select
                  style={inputStyle}
                  value={form.trigger_type}
                  onChange={(e) => {
                    const next = e.target.value as AutoDispatchTriggerType;
                    setForm({
                      ...form,
                      trigger_type: next,
                      days_offset: next === 'after_expiry' ? 1 : next === 'never_subscribed' ? 0 : 3,
                      days_max: next === 'after_expiry' ? 10 : null,
                    });
                  }}
                >
                  <option value="before_expiry">Antes de vencer (próximo de vencer)</option>
                  <option value="after_expiry">Depois de vencer (já vencido)</option>
                  <option value="never_subscribed">Nunca assinaram (só criaram conta)</option>
                </select>
              </div>

              {form.trigger_type === 'before_expiry' ? (
                <div>
                  <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>
                    Quantos dias ANTES de vencer?
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    style={inputStyle}
                    value={form.days_offset}
                    onChange={(e) => setForm({ ...form, days_offset: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })}
                  />
                </div>
              ) : form.trigger_type === 'never_subscribed' ? (
                <div className="admin-modal-grid-2" style={{ gap: '8px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>
                      Cadastrado há (min. dias)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      placeholder="0 = todos"
                      style={inputStyle}
                      value={form.days_offset}
                      onChange={(e) => setForm({ ...form, days_offset: Math.max(0, Math.min(365, Number(e.target.value) || 0)) })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>
                      Até (dias de cadastro)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      placeholder="0 = sem limite"
                      style={inputStyle}
                      value={form.days_max ?? ''}
                      onChange={(e) => {
                        const v = e.target.value === '' ? null : Number(e.target.value);
                        setForm({ ...form, days_max: v && v > 0 ? Math.min(365, v) : null });
                      }}
                    />
                  </div>
                </div>
              ) : (
                <div className="admin-modal-grid-2" style={{ gap: '8px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>
                      Vencido de (dias)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      style={inputStyle}
                      value={form.days_offset}
                      onChange={(e) => setForm({ ...form, days_offset: Math.max(1, Math.min(365, Number(e.target.value) || 1)) })}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>
                      Até (dias vencido)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      placeholder="Ex: 10 (0 = sem limite)"
                      style={inputStyle}
                      value={form.days_max ?? ''}
                      onChange={(e) => {
                        const v = e.target.value === '' ? null : Number(e.target.value);
                        setForm({ ...form, days_max: v && v > 0 ? Math.min(365, v) : null });
                      }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Canais */}
            <div style={{ display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#e2e8f0', fontSize: '13px', cursor: 'pointer' }}>
                <input type="checkbox" checked={form.send_email} onChange={(e) => setForm({ ...form, send_email: e.target.checked })} />
                Enviar por E-mail
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#e2e8f0', fontSize: '13px', cursor: 'pointer' }}>
                <input type="checkbox" checked={form.show_popup} onChange={(e) => setForm({ ...form, show_popup: e.target.checked })} />
                Exibir Pop-up no Aplicativo
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#4ade80', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                <input type="checkbox" checked={form.enabled} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
                Automático ligado
              </label>
            </div>

            {/* Cupom opcional */}
            <div style={{ background: '#0f1626', border: '1px solid #24304f', borderRadius: '10px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#86efac', fontSize: '13.5px', fontWeight: 700, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={form.coupon_enabled}
                  onChange={(e) => setForm({ ...form, coupon_enabled: e.target.checked })}
                />
                Incluir cupom de desconto nesta mensagem automática
              </label>

              {form.coupon_enabled && (
                <>
                <div className="admin-modal-grid-3">
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: '#94a3b8', marginBottom: '4px' }}>Desconto (%)</label>
                    <input
                      type="number"
                      min={1}
                      max={95}
                      style={inputStyle}
                      value={form.coupon_percentual ?? 10}
                      onChange={(e) => {
                        const pct = Math.max(1, Math.min(95, Number(e.target.value) || 1));
                        setForm({
                          ...form,
                          coupon_percentual: pct,
                          coupon_codigo: codeEdited
                            ? form.coupon_codigo
                            : form.trigger_type === 'never_subscribed'
                              ? 'MINHA-PRIMEIRA-ASSINATURA'
                              : 'MINHA-RENOVACAO',
                        });
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: '#94a3b8', marginBottom: '4px' }}>Código</label>
                    <input
                      style={{ ...inputStyle, fontFamily: 'monospace', fontWeight: 700 }}
                      value={form.coupon_codigo ?? ''}
                      onChange={(e) => {
                        setCodeEdited(true);
                        setForm({ ...form, coupon_codigo: e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '') });
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: '11.5px', color: '#94a3b8', marginBottom: '4px' }}>Validade (dias)</label>
                    <input
                      type="number"
                      min={0}
                      max={365}
                      style={inputStyle}
                      value={form.coupon_valid_days ?? 7}
                      onChange={(e) => setForm({ ...form, coupon_valid_days: Number(e.target.value) || null })}
                    />
                  </div>
                </div>
                <CouponPricePreviewCard
                  planos={planos}
                  percentual={form.coupon_percentual ?? 0}
                  codigo={form.coupon_codigo ?? ''}
                />
                </>
              )}
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>Assunto do E-mail / Título do Pop-up</label>
              <input
                style={inputStyle}
                value={form.titulo}
                onChange={(e) => setForm({ ...form, titulo: e.target.value })}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px' }}>Conteúdo da Mensagem</label>
              <textarea
                rows={5}
                style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit' }}
                value={form.conteudo}
                onChange={(e) => setForm({ ...form, conteudo: e.target.value })}
              />
              <span style={{ fontSize: '11px', color: '#64748b' }}>
                Variáveis: <code>{'{{nome}}'}</code>, <code>{'{{valor_original}}'}</code>, <code>{'{{valor_com_desconto}}'}</code>, <code>{'{{economia}}'}</code>, <code>{'{{cupom}}'}</code>, <code>{'{{desconto}}'}</code>, <code>{'{{dias_cadastro}}'}</code>, <code>{'{{data_vencimento}}'}</code>, <code>{'{{dias_restantes}}'}</code>, <code>{'{{dias_vencido}}'}</code>
              </span>
            </div>

            {formError && <p style={{ margin: 0, color: '#fca5a5', fontSize: '13px' }}>{formError}</p>}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '6px' }}>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                style={{ background: '#1e293b', border: '1px solid #334155', color: '#cbd5e1', borderRadius: '8px', padding: '9px 14px', fontSize: '13px', cursor: 'pointer' }}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                style={{ background: '#2563eb', border: 'none', color: '#fff', borderRadius: '8px', padding: '9px 18px', fontSize: '13.5px', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                {saving && <Loader2 size={14} className="mold-import-spinner" />}
                Salvar regra
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
