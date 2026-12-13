import { useMemo, useState } from 'react';
import { Briefcase, Check, Mail, MapPin, MessageCircle } from 'lucide-react';
import type { ServiceProviderProfile, ServiceProviderType } from '../types';

export const SERVICE_TYPE_LABELS: Record<ServiceProviderType, string> = {
  projeto_taqueado: 'Projeto Taqueado',
  projeto_riscado: 'Projeto Riscado',
  impressao_molde_taqueado: 'Impressão de Molde Taqueado',
  impressao_molde_riscado: 'Impressão de Molde Riscado',
};

export const ALL_SERVICE_TYPES: ServiceProviderType[] = [
  'projeto_taqueado',
  'projeto_riscado',
  'impressao_molde_taqueado',
  'impressao_molde_riscado',
];

function formatMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

interface ServiceProvidersListProps {
  providers: ServiceProviderProfile[];
  title?: string;
  subtitle?: string;
  defaultFilter?: ServiceProviderType | 'all';
  showFilterTabs?: boolean;
  whatsappContextMessage?: string;
  selectedId?: number | null;
  onSelectProvider?: (provider: ServiceProviderProfile) => void;
  emptyText?: string;
}

export function ServiceProvidersList({
  providers,
  title = 'Profissionais e Gráficas Disponíveis',
  subtitle = 'Escolha um prestador verificado mensalmente e fale direto pelo WhatsApp ou e-mail.',
  defaultFilter = 'all',
  showFilterTabs = true,
  whatsappContextMessage,
  selectedId = null,
  onSelectProvider,
  emptyText = 'Nenhum profissional ativo nesta categoria no momento.',
}: ServiceProvidersListProps) {
  const [filter, setFilter] = useState<ServiceProviderType | 'all'>(defaultFilter);

  const filtered = useMemo(() => {
    if (filter === 'all') return providers;
    return providers.filter((p) => p.servicos.includes(filter));
  }, [providers, filter]);

  return (
    <div
      style={{
        background: '#0b0f18',
        border: '1px solid #23304d',
        borderRadius: '14px',
        padding: '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        textAlign: 'left',
      }}
    >
      <div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', color: '#7dd3fc', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
          <Briefcase size={14} /> Rede de Prestadores Verificados
        </div>
        <h4 style={{ margin: '4px 0 0', fontSize: '16px', color: '#f8fafc', fontWeight: 700 }}>{title}</h4>
        {subtitle && <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: '#94a3b8', lineHeight: 1.45 }}>{subtitle}</p>}
      </div>

      {showFilterTabs && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <button
            type="button"
            onClick={() => setFilter('all')}
            style={{
              padding: '6px 10px',
              borderRadius: '999px',
              border: filter === 'all' ? '1px solid #38bdf8' : '1px solid #263349',
              background: filter === 'all' ? 'rgba(56, 189, 248, 0.18)' : '#111827',
              color: filter === 'all' ? '#e0f2fe' : '#cbd5e1',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Todos ({providers.length})
          </button>
          {ALL_SERVICE_TYPES.map((st) => {
            const count = providers.filter((p) => p.servicos.includes(st)).length;
            const active = filter === st;
            return (
              <button
                key={st}
                type="button"
                onClick={() => setFilter(st)}
                style={{
                  padding: '6px 10px',
                  borderRadius: '999px',
                  border: active ? '1px solid #38bdf8' : '1px solid #263349',
                  background: active ? 'rgba(56, 189, 248, 0.18)' : '#111827',
                  color: active ? '#e0f2fe' : '#cbd5e1',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {SERVICE_TYPE_LABELS[st]} ({count})
              </button>
            );
          })}
        </div>
      )}

      {filtered.length === 0 ? (
        <div style={{ padding: '18px 12px', textAlign: 'center', color: '#64748b', fontSize: '13px', borderRadius: '10px', background: '#111827', border: '1px dashed #263349' }}>
          {emptyText}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: '10px' }}>
          {filtered.map((p) => {
            const isSelected = selectedId === p.id;
            const waClean = p.whatsapp_digits.startsWith('55') ? p.whatsapp_digits : `55${p.whatsapp_digits}`;
            const defaultMsg = whatsappContextMessage || `Olá ${p.nome}! Vi seu cadastro no Alisson Projetos e gostaria de contratar um serviço.`;
            const waUrl = `https://wa.me/${waClean}?text=${encodeURIComponent(defaultMsg)}`;

            return (
              <div
                key={p.id}
                style={{
                  background: isSelected ? 'rgba(56, 189, 248, 0.1)' : '#111827',
                  border: isSelected ? '1.5px solid #38bdf8' : '1px solid #263349',
                  borderRadius: '12px',
                  padding: '13px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ fontSize: '15px', fontWeight: 700, color: '#f8fafc' }}>{p.nome}</div>
                      {p.cidade_uf && (
                        <div style={{ fontSize: '11.5px', color: '#94a3b8', display: 'inline-flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                          <MapPin size={12} /> {p.cidade_uf}
                        </div>
                      )}
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <span style={{ fontSize: '10.5px', color: '#94a3b8', display: 'block' }}>A partir de</span>
                      <strong style={{ fontSize: '14.5px', color: '#4ade80' }}>
                        {p.valor_base > 0 ? formatMoeda(p.valor_base) : 'A combinar'}
                      </strong>
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '2px' }}>
                    {p.servicos.map((s) => (
                      <span
                        key={s}
                        style={{
                          fontSize: '11px',
                          fontWeight: 600,
                          padding: '3px 8px',
                          borderRadius: '999px',
                          background: s.startsWith('impressao_') ? 'rgba(139, 92, 246, 0.16)' : 'rgba(56, 189, 248, 0.14)',
                          border: s.startsWith('impressao_') ? '1px solid rgba(139, 92, 246, 0.35)' : '1px solid rgba(56, 189, 248, 0.3)',
                          color: s.startsWith('impressao_') ? '#ddd6fe' : '#bae6fd',
                        }}
                      >
                        {SERVICE_TYPE_LABELS[s] ?? s}
                      </span>
                    ))}
                  </div>

                  {p.descricao && (
                    <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#cbd5e1', lineHeight: 1.45 }}>
                      {p.descricao}
                    </p>
                  )}

                  <div style={{ fontSize: '12px', color: '#94a3b8', display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '2px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', wordBreak: 'break-all' }}>
                      <Mail size={12} color="#7dd3fc" /> {p.email}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <MessageCircle size={12} color="#4ade80" /> {p.whatsapp}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                  {onSelectProvider && (
                    <button
                      type="button"
                      onClick={() => onSelectProvider(p)}
                      style={{
                        flex: '1 1 110px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '5px',
                        padding: '8px 10px',
                        borderRadius: '8px',
                        border: isSelected ? '1px solid #38bdf8' : '1px solid #2d3748',
                        background: isSelected ? '#0284c7' : '#1e293b',
                        color: '#fff',
                        fontSize: '12.5px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {isSelected ? <Check size={14} /> : null}
                      {isSelected ? 'Selecionado' : 'Escolher'}
                    </button>
                  )}
                  <a
                    href={waUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      flex: '1 1 120px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '6px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: 'rgba(37, 211, 102, 0.18)',
                      border: '1px solid rgba(37, 211, 102, 0.45)',
                      color: '#86efac',
                      textDecoration: 'none',
                      fontSize: '12.5px',
                      fontWeight: 700,
                    }}
                  >
                    <MessageCircle size={14} /> WhatsApp
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
