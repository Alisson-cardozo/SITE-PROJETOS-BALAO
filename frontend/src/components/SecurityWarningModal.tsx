import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Lock, Mail, MessageCircle, Send, ShieldAlert } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { SecurityUserWarning } from '../types';

interface SecurityWarningModalProps {
  warning: SecurityUserWarning;
  token?: string | null;
  busy?: boolean;
  isLoggedIn?: boolean;
  onAcknowledge: () => void;
  onAppealSubmitted?: (updated: SecurityUserWarning) => void;
  onLogoutBlocked?: () => void;
  onCloseBlockedVisitor?: () => void;
}

function buildWhatsappUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 8) return null;
  const withCountry = digits.startsWith('55') ? digits : `55${digits}`;
  return `https://wa.me/${withCountry}?text=${encodeURIComponent(
    'Olá! Meu acesso no Alisson Projetos ficou temporariamente restrito pelo Security Shield e gostaria de solicitar análise e liberação.'
  )}`;
}

export function SecurityWarningModal({
  warning,
  token = null,
  busy = false,
  isLoggedIn = false,
  onAcknowledge,
  onAppealSubmitted,
  onLogoutBlocked,
  onCloseBlockedVisitor,
}: SecurityWarningModalProps) {
  const [appealText, setAppealText] = useState(warning.appeal_message ?? '');
  const [submittingAppeal, setSubmittingAppeal] = useState(false);
  const [appealError, setAppealError] = useState<string | null>(null);

  const isBlocked = warning.blocked_account;
  const isAppealPending = warning.appeal_status === 'pending';
  const isLastWarning = !isBlocked && warning.strike_number >= Math.max(1, warning.max_strikes - 1);

  const accentBorder = isBlocked
    ? 'rgba(239, 68, 68, 0.85)'
    : isLastWarning
      ? 'rgba(249, 115, 22, 0.85)'
      : 'rgba(245, 158, 11, 0.8)';

  const accentBg = isBlocked
    ? 'linear-gradient(145deg, #2a070c 0%, #450a0a 48%, #0f172a 100%)'
    : isLastWarning
      ? 'linear-gradient(145deg, #2b1005 0%, #431407 48%, #0f172a 100%)'
      : 'linear-gradient(145deg, #221706 0%, #422006 45%, #0f172a 100%)';

  const badgeColor = isBlocked ? '#fca5a5' : isLastWarning ? '#fdba74' : '#fde68a';
  const strikes = Array.from({ length: Math.max(1, warning.max_strikes) }, (_, i) => i + 1);
  const whatsappUrl = buildWhatsappUrl(warning.admin_contact?.whatsapp);
  const adminEmail = warning.admin_contact?.email ?? null;

  async function handleSubmitAppeal(e: React.FormEvent) {
    e.preventDefault();
    setAppealError(null);
    const trimmed = appealText.trim();
    if (trimmed.length < 10) {
      setAppealError('Descreva com pelo menos 10 caracteres o que você estava fazendo para o administrador analisar.');
      return;
    }
    setSubmittingAppeal(true);
    try {
      const res = await api.submitSecurityWarningAppeal(warning.id, trimmed, token);
      if (res.data && onAppealSubmitted) {
        onAppealSubmitted(res.data);
      } else if (onAppealSubmitted) {
        onAppealSubmitted({
          ...warning,
          appeal_message: trimmed,
          appeal_status: 'pending',
        });
      }
    } catch (err) {
      setAppealError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível enviar a justificativa agora. Tente novamente ou chame o administrador no contato abaixo.'
      );
    } finally {
      setSubmittingAppeal(false);
    }
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(2, 6, 23, 0.86)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
        overflowY: 'auto',
      }}
    >
      <div
        style={{
          width: 'min(520px, 100%)',
          maxHeight: 'calc(100vh - 32px)',
          overflowY: 'auto',
          background: accentBg,
          border: `1.5px solid ${accentBorder}`,
          borderRadius: '18px',
          padding: '22px 22px 20px',
          boxShadow: '0 28px 70px rgba(0, 0, 0, 0.85)',
          color: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          gap: '13px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <div
            style={{
              width: 46,
              height: 46,
              borderRadius: '13px',
              background: isBlocked ? 'rgba(239, 68, 68, 0.25)' : 'rgba(245, 158, 11, 0.22)',
              border: `1px solid ${accentBorder}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            {isBlocked ? (
              <Lock size={23} color="#fca5a5" />
            ) : isLastWarning ? (
              <ShieldAlert size={23} color="#fdba74" />
            ) : (
              <AlertTriangle size={23} color="#fde68a" />
            )}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '11px', fontWeight: 800, letterSpacing: '0.06em', color: badgeColor, textTransform: 'uppercase' }}>
              ALISSON SECURITY SHIELD · AVISO DE SEGURANÇA
            </div>
            <h3 style={{ margin: '3px 0 0', fontSize: '1.08rem', fontWeight: 800, color: '#ffffff', lineHeight: 1.3 }}>
              {warning.title}
            </h3>
          </div>
        </div>

        {/* Barra visual de alertas (1 de 3, 2 de 3, 3 de 3) */}
        <div
          style={{
            background: 'rgba(2, 6, 23, 0.55)',
            border: '1px solid rgba(148, 163, 184, 0.22)',
            borderRadius: '12px',
            padding: '10px 12px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', fontWeight: 700, color: badgeColor }}>
            <span>Nível de alerta da sua sessão</span>
            <span>
              {warning.strike_number} de {warning.max_strikes} alertas
            </span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${strikes.length}, 1fr)`, gap: '6px' }}>
            {strikes.map((n) => {
              const active = n <= warning.strike_number;
              const segColor =
                n >= warning.max_strikes ? '#ef4444' : n === warning.max_strikes - 1 ? '#f97316' : '#f59e0b';
              return (
                <div
                  key={n}
                  style={{
                    height: '8px',
                    borderRadius: '999px',
                    background: active ? segColor : 'rgba(148, 163, 184, 0.2)',
                    boxShadow: active ? `0 0 10px ${segColor}88` : 'none',
                  }}
                />
              );
            })}
          </div>
        </div>

        <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.55, color: '#f1f5f9' }}>{warning.message}</p>

        {/* Formulário de justificativa e análise (quando bloqueado 3/3) */}
        {isBlocked && (
          <div
            style={{
              background: 'rgba(2, 6, 23, 0.58)',
              border: '1px solid rgba(248, 113, 113, 0.35)',
              borderRadius: '12px',
              padding: '13px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '0.8rem', fontWeight: 700, color: '#a7f3d0' }}>
              <CheckCircle2 size={15} />
              <span>Sua conta, assinatura e projetos continuam preservados — acesso apenas suspenso até liberação.</span>
            </div>

            {isAppealPending ? (
              <div
                style={{
                  background: 'rgba(245, 158, 11, 0.14)',
                  border: '1px solid rgba(251, 191, 36, 0.45)',
                  borderRadius: '10px',
                  padding: '11px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#fde68a', fontWeight: 800, fontSize: '0.84rem' }}>
                  <Clock size={15} /> Justificativa enviada — Em análise pelo administrador
                </div>
                {warning.appeal_message && (
                  <p style={{ margin: 0, fontSize: '0.8rem', color: '#e2e8f0', lineHeight: 1.45 }}>
                    <strong>Sua explicação:</strong> “{warning.appeal_message}”
                  </p>
                )}
                <span style={{ fontSize: '0.76rem', color: '#cbd5e1' }}>
                  Assim que o administrador revisar e liberar seu acesso pelo painel, você poderá entrar e usar o aplicativo normalmente.
                </span>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmitAppeal(e)} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <label style={{ fontSize: '0.8rem', fontWeight: 700, color: '#fecaca' }}>
                  Explique o que você estava fazendo para solicitar a liberação do acesso:
                </label>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  maxLength={1500}
                  placeholder="Ex: Eu estava tentando abrir um projeto / clicando em uma página e ocorreu esse alerta sem intenção..."
                  value={appealText}
                  onChange={(e) => setAppealText(e.target.value)}
                  style={{
                    width: '100%',
                    borderRadius: '9px',
                    border: '1px solid #475569',
                    background: '#0b1220',
                    color: '#f8fafc',
                    padding: '9px 11px',
                    fontSize: '0.83rem',
                    resize: 'vertical',
                    fontFamily: 'inherit',
                  }}
                />
                {appealError && <span style={{ fontSize: '0.76rem', color: '#fca5a5' }}>{appealError}</span>}
                <button
                  type="submit"
                  disabled={submittingAppeal || appealText.trim().length < 10}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#0284c7',
                    color: '#ffffff',
                    fontSize: '0.85rem',
                    fontWeight: 800,
                    cursor: submittingAppeal ? 'not-allowed' : 'pointer',
                    opacity: submittingAppeal || appealText.trim().length < 10 ? 0.65 : 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '7px',
                  }}
                >
                  <Send size={15} />
                  {submittingAppeal ? 'Enviando justificativa...' : 'Enviar justificativa para análise do administrador'}
                </button>
              </form>
            )}

            {/* Contato direto do administrador */}
            {(whatsappUrl || adminEmail) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '6px', borderTop: '1px solid rgba(148, 163, 184, 0.2)' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#cbd5e1' }}>
                  Precisa falar diretamente com o administrador?
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {whatsappUrl && (
                    <a
                      href={whatsappUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        flex: '1 1 160px',
                        padding: '8px 12px',
                        borderRadius: '9px',
                        background: 'rgba(16, 185, 129, 0.2)',
                        border: '1px solid rgba(52, 211, 153, 0.5)',
                        color: '#6ee7b7',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <MessageCircle size={15} /> Falar no WhatsApp do ADM
                    </a>
                  )}
                  {adminEmail && (
                    <a
                      href={`mailto:${adminEmail}?subject=${encodeURIComponent(`Liberação de acesso — ${warning.event_uid}`)}`}
                      style={{
                        flex: '1 1 160px',
                        padding: '8px 12px',
                        borderRadius: '9px',
                        background: 'rgba(56, 189, 248, 0.14)',
                        border: '1px solid rgba(56, 189, 248, 0.4)',
                        color: '#bae6fd',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        textDecoration: 'none',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '6px',
                      }}
                    >
                      <Mail size={15} /> {adminEmail}
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <div
          style={{
            fontSize: '11.5px',
            color: '#cbd5e1',
            background: 'rgba(2, 6, 23, 0.45)',
            borderRadius: '9px',
            padding: '8px 10px',
            border: '1px solid rgba(148, 163, 184, 0.18)',
          }}
        >
          Protocolo de auditoria: <code style={{ color: badgeColor }}>{warning.event_uid}</code> · Todas as atividades ficam registradas para conferência do administrador.
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '2px' }}>
          {isBlocked ? (
            isLoggedIn && onLogoutBlocked ? (
              <button
                type="button"
                onClick={onLogoutBlocked}
                style={{
                  width: '100%',
                  padding: '10px 16px',
                  borderRadius: '10px',
                  border: '1px solid rgba(248, 113, 113, 0.45)',
                  background: 'rgba(15, 23, 42, 0.85)',
                  color: '#fecaca',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Sair e aguardar liberação do administrador
              </button>
            ) : onCloseBlockedVisitor ? (
              <button
                type="button"
                onClick={onCloseBlockedVisitor}
                style={{
                  width: '100%',
                  padding: '10px 16px',
                  borderRadius: '10px',
                  border: '1px solid rgba(248, 113, 113, 0.45)',
                  background: 'rgba(15, 23, 42, 0.85)',
                  color: '#fecaca',
                  fontSize: '0.84rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Fechar aviso
              </button>
            ) : null
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={onAcknowledge}
              style={{
                width: '100%',
                padding: '11px 16px',
                borderRadius: '10px',
                border: 'none',
                background: isLastWarning ? '#ea580c' : '#d97706',
                color: '#ffffff',
                fontSize: '0.88rem',
                fontWeight: 800,
                cursor: busy ? 'not-allowed' : 'pointer',
                opacity: busy ? 0.65 : 1,
              }}
            >
              {busy ? 'Confirmando...' : 'Entendi — Não vou tentar acessar áreas restritas'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
