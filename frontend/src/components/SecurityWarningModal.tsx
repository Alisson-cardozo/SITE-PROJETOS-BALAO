import { AlertTriangle, Lock, ShieldAlert } from 'lucide-react';
import type { SecurityUserWarning } from '../types';

interface SecurityWarningModalProps {
  warning: SecurityUserWarning;
  busy?: boolean;
  isLoggedIn?: boolean;
  onAcknowledge: () => void;
  onLogoutBlocked?: () => void;
}

export function SecurityWarningModal({
  warning,
  busy = false,
  isLoggedIn = false,
  onAcknowledge,
  onLogoutBlocked,
}: SecurityWarningModalProps) {
  const isBlocked = warning.blocked_account;
  const isLastWarning = !isBlocked && warning.strike_number >= Math.max(1, warning.max_strikes - 1);

  const accentBorder = isBlocked
    ? 'rgba(239, 68, 68, 0.85)'
    : isLastWarning
      ? 'rgba(249, 115, 22, 0.85)'
      : 'rgba(245, 158, 11, 0.8)';

  const accentBg = isBlocked
    ? 'linear-gradient(145deg, #2a070c 0%, #450a0a 50%, #0f172a 100%)'
    : isLastWarning
      ? 'linear-gradient(145deg, #2b1005 0%, #431407 50%, #0f172a 100%)'
      : 'linear-gradient(145deg, #221706 0%, #422006 45%, #0f172a 100%)';

  const badgeColor = isBlocked ? '#fca5a5' : isLastWarning ? '#fdba74' : '#fde68a';
  const strikes = Array.from({ length: Math.max(1, warning.max_strikes) }, (_, i) => i + 1);

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(2, 6, 23, 0.84)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '16px',
      }}
    >
      <div
        style={{
          width: 'min(480px, 100%)',
          background: accentBg,
          border: `1.5px solid ${accentBorder}`,
          borderRadius: '18px',
          padding: '22px 22px 20px',
          boxShadow: '0 28px 70px rgba(0, 0, 0, 0.85)',
          color: '#f8fafc',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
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

        <p style={{ margin: 0, fontSize: '0.9rem', lineHeight: 1.55, color: '#f1f5f9' }}>{warning.message}</p>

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
          Registro de auditoria: <code style={{ color: badgeColor }}>{warning.event_uid}</code> · Todas as tentativas de acesso indevido ficam gravadas para análise do administrador.
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '2px' }}>
          {isBlocked ? (
            isLoggedIn && onLogoutBlocked ? (
              <button
                type="button"
                onClick={onLogoutBlocked}
                style={{
                  width: '100%',
                  padding: '11px 16px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#dc2626',
                  color: '#ffffff',
                  fontSize: '0.88rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                Encerrar Sessão Bloqueada
              </button>
            ) : (
              <div style={{ fontSize: '12px', color: '#fca5a5', fontWeight: 700, width: '100%', textAlign: 'center' }}>
                Acesso suspenso. Entre em contato com o administrador caso acredite que houve engano.
              </div>
            )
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
