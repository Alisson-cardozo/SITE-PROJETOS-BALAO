import { Eye, Sparkles } from 'lucide-react';
import type { Plano } from '../types';

function formatBrl(value: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value || 0);
}

interface CouponPricePreviewCardProps {
  planos: Plano[];
  percentual: number;
  codigo: string;
  planOverrides?: Array<{ plano_id: number; percentual: number }>;
}

/**
 * Prévia em tempo real para o ADM ver exatamente o valor original de cada plano,
 * quanto vai ficar com o cupom e a mensagem "De R$ X por apenas R$ Y" enviada ao cliente.
 */
export function CouponPricePreviewCard({
  planos,
  percentual,
  codigo,
  planOverrides,
}: CouponPricePreviewCardProps) {
  const activePlanos = planos.filter((p) => p.ativo && Number(p.valor) > 0);
  if (activePlanos.length === 0) {
    return null;
  }

  const overrideMap = new Map<number, number>();
  if (planOverrides && planOverrides.length > 0) {
    for (const ov of planOverrides) {
      overrideMap.set(ov.plano_id, ov.percentual);
    }
  }

  const rows = activePlanos
    .filter((p) => overrideMap.size === 0 || overrideMap.has(p.id))
    .map((p) => {
      const pct = overrideMap.size > 0 ? (overrideMap.get(p.id) ?? 0) : percentual;
      const original = Number(p.valor) || 0;
      const safePct = Math.max(0, Math.min(99, Number(pct) || 0));
      const finalVal = Math.max(0.01, Math.round(original * (1 - safePct / 100) * 100) / 100);
      const economia = Math.max(0, Math.round((original - finalVal) * 100) / 100);
      return {
        id: p.id,
        nome: p.nome,
        original,
        pct: safePct,
        finalVal,
        economia,
      };
    })
    .filter((r) => r.pct > 0);

  if (rows.length === 0) {
    return null;
  }

  const cleanCode = (codigo || '').trim().toUpperCase() || 'CUPOM';
  const main = rows[0];

  return (
    <div
      style={{
        background: 'linear-gradient(135deg, rgba(15, 23, 42, 0.95) 0%, rgba(20, 83, 45, 0.22) 100%)',
        border: '1px solid rgba(74, 222, 128, 0.42)',
        borderRadius: '10px',
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 800, color: '#86efac', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          <Eye size={14} /> Prévia do que o cliente vai pagar com o cupom
        </span>
        <span style={{ fontSize: '11.5px', fontWeight: 700, fontFamily: 'monospace', color: '#fde047', background: 'rgba(234, 179, 8, 0.14)', border: '1px solid rgba(234, 179, 8, 0.35)', padding: '2px 8px', borderRadius: '6px' }}>
          {cleanCode}
        </span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        {rows.map((r) => (
          <div
            key={r.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
              padding: '8px 10px',
              borderRadius: '8px',
              background: 'rgba(11, 15, 24, 0.78)',
              border: '1px solid #1e293b',
            }}
          >
            <div style={{ fontSize: '13px', fontWeight: 700, color: '#f8fafc' }}>
              {r.nome}{' '}
              <span style={{ fontSize: '11px', fontWeight: 700, color: '#4ade80', marginLeft: '4px' }}>
                ({r.pct}% OFF)
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12.5px', color: '#94a3b8', textDecoration: 'line-through' }}>
                De {formatBrl(r.original)}
              </span>
              <span style={{ fontSize: '15.5px', fontWeight: 800, color: '#4ade80' }}>
                por {formatBrl(r.finalVal)}
              </span>
              <span style={{ fontSize: '11px', color: '#86efac' }}>
                (economiza {formatBrl(r.economia)})
              </span>
            </div>
          </div>
        ))}
      </div>

      <div
        style={{
          fontSize: '12px',
          color: '#cbd5e1',
          background: 'rgba(30, 41, 59, 0.55)',
          borderRadius: '7px',
          padding: '8px 10px',
          lineHeight: 1.45,
          display: 'flex',
          alignItems: 'flex-start',
          gap: '7px',
        }}
      >
        <Sparkles size={14} color="#fde047" style={{ flexShrink: 0, marginTop: '2px' }} />
        <span>
          O e-mail e o pop-up já enviam automaticamente ao cliente a tabela de valores:{' '}
          <strong style={{ color: '#f8fafc' }}>{main.nome}</strong> de{' '}
          <span style={{ textDecoration: 'line-through', color: '#94a3b8' }}>{formatBrl(main.original)}</span> por apenas{' '}
          <strong style={{ color: '#4ade80' }}>{formatBrl(main.finalVal)}</strong> usando o cupom{' '}
          <strong style={{ color: '#fde047', fontFamily: 'monospace' }}>{cleanCode}</strong>.
        </span>
      </div>
    </div>
  );
}
