import { useState } from 'react';
import { Check, Copy, Sparkles, Ticket } from 'lucide-react';
import type { Comunicado } from '../types';

interface Props {
  comunicado: Pick<Comunicado, 'id' | 'titulo' | 'conteudo' | 'cupom_codigo' | 'cupom_percentual' | 'cupom_valido_ate' | 'cupom_precos'>;
  onClose: () => void;
  onUseCoupon?: (codigo: string) => void;
  unreadCount?: number;
  onOpenAllNotifications?: () => void;
}

function formatBrl(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
}

function formatDateBr(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** Pop-up centralizado de comunicado oficial do ADM (funciona logado ou deslogado). */
export function ComunicadoPopupModal({ comunicado, onClose, onUseCoupon, unreadCount, onOpenAllNotifications }: Props) {
  const [copied, setCopied] = useState(false);

  const cupomCodigo = comunicado.cupom_codigo?.trim() || null;
  const cupomPercentual =
    typeof comunicado.cupom_percentual === 'number' && comunicado.cupom_percentual > 0
      ? comunicado.cupom_percentual
      : null;
  const cupomValidoAte = formatDateBr(comunicado.cupom_valido_ate);

  const handleCopy = async () => {
    if (!cupomCodigo) return;
    try {
      await navigator.clipboard.writeText(cupomCodigo);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback silencioso
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '20px',
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        style={{
          background: '#111622',
          border: cupomCodigo ? '2px solid #22c55e' : '2px solid #3182ce',
          borderRadius: '14px',
          padding: '24px',
          maxWidth: '540px',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 10px 10px -5px rgba(0, 0, 0, 0.4)',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            borderBottom: '1px solid #1f293d',
            paddingBottom: '12px',
          }}
        >
          <div
            style={{
              background: cupomCodigo ? 'rgba(34,197,94,0.14)' : 'rgba(49,130,206,0.12)',
              padding: '8px',
              borderRadius: '8px',
            }}
          >
            <span style={{ fontSize: '20px' }}>{cupomCodigo ? '🎁' : '📢'}</span>
          </div>
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#fff', margin: 0 }}>
              {cupomCodigo ? 'Oferta Especial para Você' : 'Aviso Importante'}
            </h3>
            <span style={{ fontSize: '11px', color: '#718096' }}>Comunicado oficial · Alisson Projetos</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <h4 style={{ fontSize: '16px', fontWeight: 600, color: '#38bdf8', margin: 0 }}>{comunicado.titulo}</h4>
          <p
            style={{
              color: '#cbd5e0',
              fontSize: '14px',
              lineHeight: 1.55,
              whiteSpace: 'pre-wrap',
              margin: '4px 0 0 0',
              maxHeight: '240px',
              overflowY: 'auto',
              paddingRight: '6px',
            }}
          >
            {comunicado.conteudo}
          </p>
        </div>

        {cupomCodigo && (
          <div
            style={{
              background: 'linear-gradient(135deg, rgba(22, 101, 52, 0.28) 0%, rgba(30, 58, 138, 0.28) 100%)',
              border: '1.5px dashed rgba(74, 222, 128, 0.65)',
              borderRadius: '12px',
              padding: '16px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '8px',
              textAlign: 'center',
            }}
          >
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '1px', color: '#86efac' }}>
              <Ticket size={14} /> Cupom de Desconto Exclusivo
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', justifyContent: 'center' }}>
              <span
                style={{
                  fontFamily: 'monospace',
                  fontSize: '26px',
                  fontWeight: 800,
                  letterSpacing: '3px',
                  color: '#ffffff',
                  background: 'rgba(11, 15, 24, 0.85)',
                  padding: '6px 16px',
                  borderRadius: '8px',
                  border: '1px solid rgba(148, 163, 184, 0.3)',
                }}
              >
                {cupomCodigo}
              </span>
              {cupomPercentual !== null && (
                <span
                  style={{
                    background: '#16a34a',
                    color: '#ffffff',
                    fontSize: '14px',
                    fontWeight: 800,
                    padding: '6px 12px',
                    borderRadius: '999px',
                  }}
                >
                  {cupomPercentual}% OFF
                </span>
              )}
            </div>
            {cupomValidoAte && (
              <span style={{ fontSize: '12px', color: '#cbd5e1' }}>
                Válido até <strong style={{ color: '#fff' }}>{cupomValidoAte}</strong>
              </span>
            )}
            {comunicado.cupom_precos && comunicado.cupom_precos.length > 0 && (
              <div
                style={{
                  width: '100%',
                  marginTop: '4px',
                  background: 'rgba(11, 15, 24, 0.82)',
                  border: '1px solid rgba(74, 222, 128, 0.35)',
                  borderRadius: '9px',
                  padding: '10px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px',
                  textAlign: 'left',
                  boxSizing: 'border-box',
                }}
              >
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                  Quanto você paga usando o cupom {cupomCodigo}:
                </span>
                {comunicado.cupom_precos.map((p) => (
                  <div
                    key={p.plano_id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      flexWrap: 'wrap',
                      fontSize: '13px',
                    }}
                  >
                    <strong style={{ color: '#f8fafc' }}>{p.nome}</strong>
                    <div style={{ display: 'flex', alignItems: 'baseline', gap: '7px' }}>
                      <span style={{ fontSize: '12px', color: '#94a3b8', textDecoration: 'line-through' }}>
                        De {formatBrl(p.valor_original)}
                      </span>
                      <span style={{ fontSize: '16px', fontWeight: 800, color: '#4ade80' }}>
                        por {formatBrl(p.valor_final)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '4px', width: '100%' }}>
              <button
                type="button"
                onClick={() => void handleCopy()}
                style={{
                  background: '#1e293b',
                  color: copied ? '#86efac' : '#e2e8f0',
                  border: '1px solid #334155',
                  padding: '9px 14px',
                  borderRadius: '8px',
                  cursor: 'pointer',
                  fontWeight: 600,
                  fontSize: '13px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? 'Cupom copiado!' : 'Copiar código'}
              </button>
              {onUseCoupon && (
                <button
                  type="button"
                  onClick={() => onUseCoupon(cupomCodigo)}
                  style={{
                    background: 'linear-gradient(135deg, #16a34a 0%, #2563eb 100%)',
                    color: '#fff',
                    border: 'none',
                    padding: '9px 18px',
                    borderRadius: '8px',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '13.5px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    boxShadow: '0 4px 12px rgba(37, 99, 235, 0.35)',
                  }}
                >
                  <Sparkles size={15} />
                  Contratar / Renovar com Desconto
                </button>
              )}
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          style={{
            background: cupomCodigo ? '#1e293b' : '#3182ce',
            color: '#fff',
            border: cupomCodigo ? '1px solid #334155' : 'none',
            padding: '12px',
            borderRadius: '8px',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '14px',
            marginTop: '4px',
            textAlign: 'center',
            boxShadow: '0 4px 6px rgba(0, 0, 0, 0.2)',
          }}
        >
          Entendi / Fechar
        </button>

        {onOpenAllNotifications && (unreadCount ?? 0) > 1 && (
          <button
            type="button"
            onClick={onOpenAllNotifications}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#7dd3fc',
              fontSize: '12.5px',
              fontWeight: 600,
              cursor: 'pointer',
              padding: '2px 4px',
              textAlign: 'center',
              textDecoration: 'underline',
            }}
          >
            Ver todos os {unreadCount} comunicados na aba Notificações →
          </button>
        )}
      </div>
    </div>
  );
}
