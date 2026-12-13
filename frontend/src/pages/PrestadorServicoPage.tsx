import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  QrCode,
  Save,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { MercadoPagoCardForm } from '../components/MercadoPagoCardForm';
import {
  ALL_SERVICE_TYPES,
  SERVICE_TYPE_LABELS,
  ServiceProvidersList,
} from '../components/ServiceProvidersList';
import type {
  ServiceProviderConfig,
  ServiceProviderPayment,
  ServiceProviderProfile,
  ServiceProviderType,
} from '../types';

function formatMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatData(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  background: '#0b0f18',
  border: '1px solid #2d3748',
  borderRadius: '8px',
  color: '#fff',
  fontSize: '14px',
  outline: 'none',
  boxSizing: 'border-box',
};

export function PrestadorServicoPage() {
  const { user, token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [profile, setProfile] = useState<ServiceProviderProfile | null>(null);
  const [config, setConfig] = useState<ServiceProviderConfig | null>(null);
  const [publicProviders, setPublicProviders] = useState<ServiceProviderProfile[]>([]);

  // Form
  const [nome, setNome] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [whatsapp, setWhatsapp] = useState(user?.phone ?? '');
  const [cidadeUf, setCidadeUf] = useState('');
  const [descricao, setDescricao] = useState('');
  const [valorBase, setValorBase] = useState('50');
  const [servicos, setServicos] = useState<ServiceProviderType[]>(['impressao_molde_taqueado']);

  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const [saveErr, setSaveErr] = useState<string | null>(null);

  // Pagamento mensal
  const [pixPayment, setPixPayment] = useState<ServiceProviderPayment | null>(null);
  const [pixBusy, setPixBusy] = useState(false);
  const [pixCopiado, setPixCopiado] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [payErr, setPayErr] = useState<string | null>(null);
  const [paySuccessMsg, setPaySuccessMsg] = useState<string | null>(null);
  const pollRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.providerMe(token);
      const { profile: prof, payments, config: cfg, public_providers: pubs } = res.data;
      setProfile(prof);
      setConfig(cfg);
      setPublicProviders(pubs);

      if (prof) {
        setNome(prof.nome);
        setEmail(prof.email);
        setWhatsapp(prof.whatsapp);
        setCidadeUf(prof.cidade_uf ?? '');
        setDescricao(prof.descricao ?? '');
        setValorBase(String(prof.valor_base));
        setServicos(prof.servicos);
      }

      const pendingPix = payments.find((p) => p.status === 'pending' && p.metodo === 'pix' && p.qr_code_base64);
      if (pendingPix) setPixPayment(pendingPix);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os dados.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  // Polling Pix
  useEffect(() => {
    if (!token || !pixPayment || pixPayment.status !== 'pending') return;
    const tick = async () => {
      try {
        const res = await api.providerCheckPayment(pixPayment.id, token);
        setPixPayment(res.data);
        if (res.data.status === 'approved') {
          setPaySuccessMsg('Assinatura mensal ativada por 30 dias! Seu perfil já aparece na vitrine e no Projeto Avulso.');
          if (res.profile) setProfile(res.profile);
          void load();
        }
      } catch {
        // tenta no próximo tick
      }
    };
    pollRef.current = window.setInterval(() => void tick(), 4000);
    return () => {
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [token, pixPayment, load]);

  const toggleServico = (st: ServiceProviderType) => {
    setServicos((prev) => (prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st]));
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSaveMsg(null);
    setSaveErr(null);

    if (cidadeUf.trim().length < 3) {
      setSaveErr('Informe sua Cidade / UF (campo obrigatório).');
      return;
    }
    if (descricao.trim().length < 50) {
      setSaveErr(`Descreva seus serviços com no mínimo 50 caracteres (atual: ${descricao.trim().length}/50).`);
      return;
    }

    setSaving(true);
    try {
      const res = await api.providerSaveProfile(
        {
          nome: nome.trim(),
          email: email.trim().toLowerCase(),
          whatsapp: whatsapp.trim(),
          cidade_uf: cidadeUf.trim(),
          descricao: descricao.trim(),
          valor_base: Number(valorBase.replace(',', '.')) || 0,
          servicos,
        },
        token
      );
      setProfile(res.data);
      setSaveMsg('Cadastro salvo com sucesso!');
      void load();
    } catch (err) {
      setSaveErr(err instanceof ApiError ? err.message : 'Não foi possível salvar o cadastro.');
    } finally {
      setSaving(false);
    }
  };

  const handleGerarPix = async () => {
    if (!token) return;
    setPixBusy(true);
    setPayErr(null);
    setPaySuccessMsg(null);
    try {
      const res = await api.providerCreatePix(token);
      setPixPayment(res.data);
    } catch (err) {
      setPayErr(err instanceof ApiError ? err.message : 'Não foi possível gerar o Pix.');
    } finally {
      setPixBusy(false);
    }
  };

  const handleCobrarCartao = async (card: {
    token: string;
    payment_method_id: string;
    installments: number;
    issuer_id: number | null;
    device_id: string | null;
    identification: { type: string; number: string };
  }) => {
    if (!token) throw new Error('Faça login novamente.');
    const res = await api.providerCreateCard(card, token);
    if (res.profile) setProfile(res.profile);
    setCardOpen(false);
    if (res.data.status === 'approved') {
      setPaySuccessMsg('Pagamento aprovado! Seu perfil está ativo por 30 dias.');
      void load();
    } else {
      setPayErr('Pagamento com cartão não aprovado.');
    }
  };

  const handleSimularLocal = async () => {
    if (!token || !pixPayment) return;
    try {
      const res = await api.providerSimulatePayment(pixPayment.id, token);
      setPixPayment(res.data);
      if (res.profile) setProfile(res.profile);
      setPaySuccessMsg('Assinatura mensal ativada (simulação local)! Já está visível para todos os clientes.');
      void load();
    } catch (err) {
      setPayErr(err instanceof ApiError ? err.message : 'Falha na simulação.');
    }
  };

  return (
    <div className="bandeira-workspace" style={{ padding: '24px' }}>
      <div
        className="bandeira-main-panel"
        style={{
          width: '100%',
          maxWidth: '1080px',
          margin: '0 auto',
          background: '#111622',
          border: '1px solid #1f293d',
          borderRadius: '14px',
          padding: '24px',
          display: 'flex',
          flexDirection: 'column',
          gap: '22px',
        }}
      >
        <div style={{ borderBottom: '1px solid #1f293d', paddingBottom: '14px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#7dd3fc', fontSize: '12px', fontWeight: 700, textTransform: 'uppercase' }}>
            <Briefcase size={15} /> Seja um prestador de serviço
          </div>
          <h2 style={{ fontSize: '24px', fontWeight: 700, color: '#f8fafc', margin: '4px 0 0' }}>
            Divulgue seus serviços de Projetos e Impressão 1:1
          </h2>
          <p style={{ color: '#94a3b8', margin: '4px 0 0', fontSize: '14px', lineHeight: 1.5 }}>
            Cadastre seus serviços, cidade/UF, WhatsApp, e-mail e valor base e ative sua assinatura mensal.
          </p>

          <div
            style={{
              marginTop: '12px',
              background: 'rgba(56, 189, 248, 0.08)',
              border: '1px solid rgba(56, 189, 248, 0.28)',
              borderRadius: '10px',
              padding: '12px 14px',
              fontSize: '13px',
              color: '#e2e8f0',
              lineHeight: 1.55,
            }}
          >
            <strong style={{ color: '#7dd3fc', display: 'block', marginBottom: '4px' }}>
              Onde o seu serviço será divulgado automaticamente:
            </strong>
            <div>1. <strong>Carrossel da Landing Page:</strong> aparece na página inicial do site para todos os visitantes conhecerem seu trabalho.</div>
            <div>2. <strong>Molde Avulso (Projeto Avulso):</strong> aparece para quem compra/baixa moldes avulsos contratar quem imprime ou projeta.</div>
            <div>3. <strong>Aqui dentro do Sistema:</strong> aparece na aba de Prestadores de Serviço e na etapa de impressão dos projetos.</div>
          </div>
        </div>

        {error && (
          <div style={{ padding: '12px', borderRadius: '8px', background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.45)', color: '#fca5a5', fontSize: '13.5px' }}>
            {error}
          </div>
        )}

        {loading ? (
          <div style={{ padding: '36px', textAlign: 'center', color: '#94a3b8' }}>
            <Loader2 size={22} className="spin" /> Carregando...
          </div>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '16px', alignItems: 'start' }}>
              {/* Formulário de cadastro do prestador */}
              <form
                onSubmit={(e) => void handleSaveProfile(e)}
                style={{
                  background: '#0b0f18',
                  border: '1px solid #23304d',
                  borderRadius: '12px',
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                <h3 style={{ margin: 0, fontSize: '17px', color: '#f8fafc' }}>1. Seus dados e serviços</h3>

                <div>
                  <label style={{ display: 'block', color: '#cbd5e1', fontSize: '13px', fontWeight: 600, marginBottom: '8px' }}>
                    Quais serviços você presta? (marque um ou mais)
                  </label>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    {ALL_SERVICE_TYPES.map((st) => {
                      const active = servicos.includes(st);
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => toggleServico(st)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '7px',
                            padding: '9px 10px',
                            borderRadius: '9px',
                            border: active ? '1.5px solid #38bdf8' : '1px solid #263349',
                            background: active ? 'rgba(56, 189, 248, 0.14)' : '#111827',
                            color: active ? '#e0f2fe' : '#cbd5e1',
                            fontSize: '12.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <span
                            style={{
                              width: '16px',
                              height: '16px',
                              borderRadius: '4px',
                              border: active ? '1px solid #38bdf8' : '1px solid #475569',
                              background: active ? '#0284c7' : 'transparent',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            {active && <Check size={12} color="#fff" />}
                          </span>
                          <span>{SERVICE_TYPE_LABELS[st]}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', color: '#cbd5e1', fontSize: '13px', fontWeight: 600, marginBottom: '5px' }}>
                    Seu nome ou nome da gráfica
                  </label>
                  <input type="text" style={inputStyle} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex: Gráfica Balão Arte" required />
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <div style={{ flex: '1 1 180px' }}>
                    <label style={{ display: 'block', color: '#cbd5e1', fontSize: '13px', fontWeight: 600, marginBottom: '5px' }}>
                      WhatsApp (obrigatório) *
                    </label>
                    <input type="text" style={inputStyle} value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="(11) 99999-9999" required />
                  </div>
                  <div style={{ flex: '1 1 130px' }}>
                    <label style={{ display: 'block', color: '#cbd5e1', fontSize: '13px', fontWeight: 600, marginBottom: '5px' }}>
                      Valor base (R$) *
                    </label>
                    <input type="number" min={0} step="0.50" style={inputStyle} value={valorBase} onChange={(e) => setValorBase(e.target.value)} required />
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                  <div style={{ flex: '2 1 200px' }}>
                    <label style={{ display: 'block', color: '#cbd5e1', fontSize: '13px', fontWeight: 600, marginBottom: '5px' }}>
                      E-mail de contato *
                    </label>
                    <input type="email" style={inputStyle} value={email} onChange={(e) => setEmail(e.target.value)} required />
                  </div>
                  <div style={{ flex: '1 1 130px' }}>
                    <label style={{ display: 'block', color: '#cbd5e1', fontSize: '13px', fontWeight: 600, marginBottom: '5px' }}>
                      Cidade / UF (obrigatório) *
                    </label>
                    <input type="text" style={inputStyle} value={cidadeUf} onChange={(e) => setCidadeUf(e.target.value)} placeholder="Ex: Rio de Janeiro - RJ" required />
                  </div>
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '5px', gap: '8px' }}>
                    <label style={{ color: '#cbd5e1', fontSize: '13px', fontWeight: 600 }}>
                      Detalhes do atendimento (mín. 50 caracteres) *
                    </label>
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: descricao.trim().length >= 50 ? '#4ade80' : '#fbbf24' }}>
                      {descricao.trim().length} / 50 mín.
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    minLength={50}
                    required
                    style={{ ...inputStyle, resize: 'vertical' }}
                    value={descricao}
                    onChange={(e) => setDescricao(e.target.value)}
                    placeholder="Explique detalhadamente como funciona seu serviço: tamanhos de bobina disponíveis, prazos de entrega, tipos de projeto, envio ou retirada..."
                  />
                </div>

                {saveErr && <p style={{ margin: 0, color: '#fca5a5', fontSize: '12.5px' }}>{saveErr}</p>}
                {saveMsg && <p style={{ margin: 0, color: '#68d391', fontSize: '13px', fontWeight: 600 }}>{saveMsg}</p>}

                <button
                  type="submit"
                  disabled={saving}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    background: '#2563eb',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '9px',
                    padding: '12px 16px',
                    fontSize: '14px',
                    fontWeight: 700,
                    cursor: saving ? 'default' : 'pointer',
                  }}
                >
                  {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
                  Salvar cadastro
                </button>
              </form>

              {/* Bloco 2: Taxa Mensal de Ativação */}
              <div
                style={{
                  background: '#0b0f18',
                  border: '1px solid #23304d',
                  borderRadius: '12px',
                  padding: '18px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                  <h3 style={{ margin: 0, fontSize: '17px', color: '#f8fafc' }}>2. Ativação Mensal</h3>
                  {profile?.is_active_monthly ? (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 10px', borderRadius: '999px', background: 'rgba(72,187,120,0.16)', border: '1px solid rgba(72,187,120,0.4)', color: '#68d391', fontSize: '12px', fontWeight: 700 }}>
                      <CheckCircle2 size={13} /> Ativo até {formatData(profile.monthly_expires_at)}
                    </span>
                  ) : (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 10px', borderRadius: '999px', background: 'rgba(236,201,75,0.16)', border: '1px solid rgba(236,201,75,0.4)', color: '#faf089', fontSize: '12px', fontWeight: 700 }}>
                      <Clock size={13} /> {profile ? 'Aguardando ativação mensal' : 'Salve seu cadastro primeiro'}
                    </span>
                  )}
                </div>

                <div style={{ background: '#111827', border: '1px solid #25324a', borderRadius: '10px', padding: '14px', textAlign: 'center' }}>
                  <span style={{ color: '#94a3b8', fontSize: '12.5px' }}>Taxa mensal para divulgação (30 dias)</span>
                  <div style={{ fontSize: '28px', fontWeight: 800, color: '#4ade80', margin: '4px 0' }}>
                    {config ? formatMoeda(config.valor_mensal) : '—'}
                  </div>
                  <span style={{ color: '#7dd3fc', fontSize: '12px' }}>
                    Seu contato aparece nesta aba e para clientes que baixarem moldes avulsos!
                  </span>
                </div>

                {paySuccessMsg && (
                  <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(72,187,120,0.14)', border: '1px solid rgba(72,187,120,0.4)', color: '#86efac', fontSize: '13px', fontWeight: 600 }}>
                    {paySuccessMsg}
                  </div>
                )}
                {payErr && (
                  <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '13px' }}>
                    {payErr}
                  </div>
                )}

                {!profile ? (
                  <p style={{ margin: 0, color: '#94a3b8', fontSize: '13px', textAlign: 'center' }}>
                    Preencha e salve o formulário ao lado para liberar o pagamento da mensalidade.
                  </p>
                ) : cardOpen && config?.mp_public_key && token ? (
                  <MercadoPagoCardForm
                    publicKey={config.mp_public_key}
                    planoId={0}
                    valor={config.valor_mensal}
                    authToken={token}
                    onCharge={handleCobrarCartao}
                    onSuccess={() => {}}
                    onCancel={() => setCardOpen(false)}
                  />
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => void handleGerarPix()}
                        disabled={pixBusy}
                        style={{ flex: '1 1 150px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: '#16a34a', color: '#fff', border: 'none', borderRadius: '9px', padding: '12px', fontSize: '14px', fontWeight: 700, cursor: pixBusy ? 'default' : 'pointer' }}
                      >
                        {pixBusy ? <Loader2 size={16} className="spin" /> : <QrCode size={16} />}
                        {profile.is_active_monthly ? 'Renovar +30 dias (Pix)' : 'Pagar mensalidade (Pix)'}
                      </button>

                      {config?.mp_public_key && (
                        <button
                          type="button"
                          onClick={() => setCardOpen(true)}
                          style={{ flex: '1 1 150px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', background: '#1a202c', color: '#e2e8f0', border: '1px solid #2d3748', borderRadius: '9px', padding: '12px', fontSize: '14px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          <CreditCard size={16} /> Pagar com Cartão
                        </button>
                      )}
                    </div>

                    {pixPayment && pixPayment.status === 'pending' && (
                      <div style={{ background: '#111827', border: '1px solid #25324a', borderRadius: '10px', padding: '14px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '10px' }}>
                        {pixPayment.qr_code_base64 && (
                          <img src={`data:image/png;base64,${pixPayment.qr_code_base64}`} alt="QR Code Pix" style={{ width: '180px', maxWidth: '100%', background: '#fff', padding: '6px', borderRadius: '8px' }} />
                        )}
                        {pixPayment.qr_code && (
                          <button
                            type="button"
                            onClick={() => {
                              void navigator.clipboard.writeText(pixPayment.qr_code ?? '');
                              setPixCopiado(true);
                              setTimeout(() => setPixCopiado(false), 2000);
                            }}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#1a202c', color: '#cbd5e1', border: '1px solid #2d3748', borderRadius: '8px', padding: '8px 14px', fontSize: '13px', cursor: 'pointer' }}
                          >
                            {pixCopiado ? <Check size={14} /> : <Copy size={14} />}
                            {pixCopiado ? 'Código copiado!' : 'Copiar Pix (copia e cola)'}
                          </button>
                        )}
                        <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                          <Loader2 size={13} className="spin" /> Aguardando confirmação automática do pagamento...
                        </span>
                        {config?.dev_mode && (
                          <button
                            type="button"
                            onClick={() => void handleSimularLocal()}
                            style={{ background: '#7c3aed', color: '#fff', border: 'none', borderRadius: '8px', padding: '8px 12px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                          >
                            🧪 Simular pagamento mensal (local)
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Bloco 3: Vitrine dos profissionais cadastrados */}
            <ServiceProvidersList
              providers={publicProviders}
              title={`Profissionais e Gráficas Cadastrados (${publicProviders.length})`}
              subtitle="Veja quem presta serviço de Projeto Taqueado, Projeto Riscado e Impressão 1:1 de moldes."
            />
          </>
        )}
      </div>
    </div>
  );
}
