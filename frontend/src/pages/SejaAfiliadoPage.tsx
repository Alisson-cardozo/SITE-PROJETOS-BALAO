import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  FileText,
  Gift,
  Loader2,
  MessageCircle,
  Save,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { AffiliateMeData } from '../types';

const PIX_FIELD_META: Record<string, { label: string; placeholder: string; type: string; hint: string }> = {
  email: {
    label: 'Chave Pix (E-mail) *',
    placeholder: 'seuemail@exemplo.com',
    type: 'email',
    hint: 'Digite exatamente o e-mail cadastrado como chave Pix no seu banco.',
  },
  cpf: {
    label: 'Chave Pix (CPF) *',
    placeholder: '000.000.000-00',
    type: 'text',
    hint: 'Informe os 11 dígitos do CPF cadastrado como chave Pix.',
  },
  cnpj: {
    label: 'Chave Pix (CNPJ) *',
    placeholder: '00.000.000/0000-00',
    type: 'text',
    hint: 'Informe o CNPJ cadastrado como chave Pix.',
  },
  telefone: {
    label: 'Chave Pix (Telefone / Celular com DDD) *',
    placeholder: '(21) 99999-9999',
    type: 'tel',
    hint: 'Informe o número com DDD cadastrado no Pix do seu banco.',
  },
  aleatoria: {
    label: 'Chave Pix (Chave Aleatória) *',
    placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',
    type: 'text',
    hint: 'Cole aqui o código da chave aleatória gerada no aplicativo do seu banco.',
  },
};

function formatMoeda(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatData(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return iso;
  return m[4] ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : `${m[3]}/${m[2]}/${m[1]}`;
}

export function SejaAfiliadoPage() {
  const { token } = useAuth();
  const [data, setData] = useState<AffiliateMeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [pixType, setPixType] = useState('cpf');
  const [pixKey, setPixKey] = useState('');
  const [holderName, setHolderName] = useState('');
  const [holderDocument, setHolderDocument] = useState('');
  const [whatsapp, setWhatsapp] = useState('');

  const [savingPayout, setSavingPayout] = useState(false);
  const [payoutSuccess, setPayoutSuccess] = useState<string | null>(null);
  const [payoutError, setPayoutError] = useState<string | null>(null);

  const [requestingWithdraw, setRequestingWithdraw] = useState(false);
  const [withdrawMsg, setWithdrawMsg] = useState<string | null>(null);
  const [withdrawErr, setWithdrawErr] = useState<string | null>(null);
  const [receiptModal, setReceiptModal] = useState<{ amount: number; dataUrl: string; paidAt: string | null } | null>(null);

  const [copiedLink, setCopiedLink] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.affiliateMe(token);
      setData(res.data);
      setPixType(res.data.profile.pix_type || 'cpf');
      setPixKey(res.data.profile.pix_key || '');
      setHolderName(res.data.profile.holder_name || '');
      setHolderDocument(res.data.profile.holder_document || '');
      setWhatsapp(res.data.profile.whatsapp || '');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os dados de afiliado.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCopyLink = async () => {
    if (!data) return;
    const link = data.profile.referral_link || `${window.location.origin}/?ref=${data.profile.affiliate_code}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Fallback silencioso
    }
  };

  const handleSavePayout = async () => {
    if (!token) return;
    setPayoutError(null);
    setPayoutSuccess(null);
    if (!pixKey.trim() || pixKey.trim().length < 3) {
      setPayoutError('Informe sua chave Pix corretamente.');
      return;
    }
    if (!holderName.trim() || holderName.trim().length < 3) {
      setPayoutError('Informe o nome completo do titular da conta Pix.');
      return;
    }
    const waDigits = whatsapp.replace(/\D/g, '');
    if (waDigits.length < 10) {
      setPayoutError('Informe seu WhatsApp com DDD para receber o comprovante do pagamento.');
      return;
    }
    setSavingPayout(true);
    try {
      const res = await api.affiliateSavePayout(
        {
          pix_type: pixType,
          pix_key: pixKey,
          holder_name: holderName,
          holder_document: holderDocument,
          whatsapp,
        },
        token
      );
      setData(res.data);
      setPayoutSuccess('Dados de pagamento salvos e cadastro de afiliado ativo!');
    } catch (err) {
      setPayoutError(err instanceof ApiError ? err.message : 'Não foi possível salvar os dados.');
    } finally {
      setSavingPayout(false);
    }
  };

  const handleRequestWithdraw = async () => {
    if (!token || !data) return;
    setRequestingWithdraw(true);
    setWithdrawErr(null);
    setWithdrawMsg(null);
    try {
      const res = await api.affiliateRequestWithdrawal(token);
      setData(res.data);
      setWithdrawMsg('Solicitação de saque enviada! O administrador foi notificado e fará o Pix em breve.');
    } catch (err) {
      setWithdrawErr(err instanceof ApiError ? err.message : 'Não foi possível solicitar o saque.');
    } finally {
      setRequestingWithdraw(false);
    }
  };

  if (loading) {
    return (
      <div className="bandeira-workspace">
        <div className="bandeira-main-panel">
          <p className="bandeira-size-hint">
            <Loader2 size={16} className="mold-import-spinner" /> Carregando seu painel de afiliado...
          </p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bandeira-workspace">
        <div className="bandeira-main-panel">
          <p className="mold-import-error">{error ?? 'Erro ao carregar programa de afiliados.'}</p>
        </div>
      </div>
    );
  }

  const { config, profile, referrals, withdrawals } = data;
  const fullLink = profile.referral_link.startsWith('http')
    ? profile.referral_link
    : `${window.location.origin}/?ref=${encodeURIComponent(profile.affiliate_code)}`;

  const commissionLabel =
    config.commission_type === 'percent'
      ? `${config.commission_value.toLocaleString('pt-BR')}% sobre o valor do plano`
      : `${formatMoeda(config.commission_value)} fixo por plano ativado`;

  const hasSavedPix = Boolean(
    profile.pix_key.trim() &&
      profile.holder_name.trim() &&
      profile.whatsapp.replace(/\D/g, '').length >= 10
  );
  const pixMeta = PIX_FIELD_META[pixType] ?? PIX_FIELD_META.cpf;
  const canWithdraw =
    hasSavedPix && profile.stats.available_balance >= config.min_withdrawal;
  const missingForMin = Math.max(0, config.min_withdrawal - profile.stats.available_balance);
  const progressPct = Math.min(100, Math.round((profile.stats.available_balance / Math.max(1, config.min_withdrawal)) * 100));

  const shareText = encodeURIComponent(
    `Conheça o Alisson Projetos — o sistema mais completo para projetos de balão ecológico em escala 1:1! Cadastre-se pelo meu link: ${fullLink}`
  );

  return (
    <div className="bandeira-workspace">
      <div className="bandeira-main-panel" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <div className="bandeira-panel-header">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
            <Gift size={22} color="#34d399" /> Seja Afiliado · Indique e Ganhe
          </h2>
          <p>
            Compartilhe seu link exclusivo. A cada novo cliente que se cadastrar por ele e ativar um plano, você recebe{' '}
            <strong style={{ color: '#6ee7b7' }}>{commissionLabel}</strong>.
          </p>
        </div>

        {/* Link de indicação */}
        <div
          className="bandeira-create-panel"
          style={{
            background: 'linear-gradient(145deg, rgba(16, 185, 129, 0.12), rgba(14, 165, 233, 0.08))',
            border: '1px solid rgba(52, 211, 153, 0.35)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <strong style={{ color: '#6ee7b7', fontSize: '14px' }}>Seu Link Exclusivo de Afiliado</strong>
            <span
              style={{
                fontSize: '11.5px',
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: '999px',
                background: 'rgba(15, 23, 42, 0.75)',
                border: '1px solid rgba(56, 189, 248, 0.35)',
                color: '#7dd3fc',
              }}
            >
              Código: {profile.affiliate_code}
            </span>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
            <input
              type="text"
              readOnly
              value={fullLink}
              onClick={(e) => e.currentTarget.select()}
              style={{
                flex: '1 1 260px',
                background: '#0b1220',
                color: '#f8fafc',
                border: '1px solid #26354d',
                borderRadius: '8px',
                padding: '10px 12px',
                fontSize: '13px',
              }}
            />
            <button type="button" className="mold-save-button" onClick={() => void handleCopyLink()}>
              {copiedLink ? <Check size={16} /> : <Copy size={16} />}
              {copiedLink ? 'Link copiado!' : 'Copiar link'}
            </button>
            <a
              href={`https://wa.me/?text=${shareText}`}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                background: '#16a34a',
                color: '#fff',
                padding: '10px 14px',
                borderRadius: '8px',
                fontWeight: 700,
                fontSize: '13px',
                textDecoration: 'none',
              }}
            >
              <MessageCircle size={16} /> Enviar no WhatsApp
            </a>
          </div>

          <p className="bandeira-size-hint" style={{ marginTop: '10px', marginBottom: 0 }}>
            <strong>Regra da comissão:</strong> pagamento único por cliente indicado (<strong>não é recorrente</strong>) — creditado na primeira ativação de plano confirmada pelo cliente que se cadastrou pelo seu link.
          </p>
        </div>

        {/* Resumo financeiro */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(185px, 1fr))',
            gap: '12px',
          }}
        >
          <div className="bandeira-create-panel" style={{ margin: 0, borderColor: 'rgba(52, 211, 153, 0.4)' }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Saldo disponível para saque</span>
            <div style={{ fontSize: '24px', fontWeight: 800, color: '#34d399', marginTop: '4px' }}>
              {formatMoeda(profile.stats.available_balance)}
            </div>
            <small style={{ color: '#94a3b8', fontSize: '11.5px' }}>
              Mínimo para saque: {formatMoeda(config.min_withdrawal)}
            </small>
          </div>

          <div className="bandeira-create-panel" style={{ margin: 0 }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Total ganho / Já pago</span>
            <div style={{ fontSize: '24px', fontWeight: 800, color: '#38bdf8', marginTop: '4px' }}>
              {formatMoeda(profile.stats.total_earned)}
            </div>
            <small style={{ color: '#6ee7b7', fontSize: '11.5px', fontWeight: 700 }}>
              Já pago: {formatMoeda(profile.stats.total_paid)} · Solicitado: {formatMoeda(profile.stats.total_pending)}
            </small>
          </div>

          <div className="bandeira-create-panel" style={{ margin: 0 }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Clientes indicados</span>
            <div style={{ fontSize: '24px', fontWeight: 800, color: '#f8fafc', marginTop: '4px' }}>
              {profile.stats.total_referrals}
            </div>
            <small style={{ color: '#6ee7b7', fontSize: '11.5px' }}>
              {profile.stats.activated_referrals} ativaram o plano
            </small>
          </div>

          <div className="bandeira-create-panel" style={{ margin: 0 }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Comissão por indicação</span>
            <div style={{ fontSize: '20px', fontWeight: 800, color: '#fbbf24', marginTop: '4px' }}>
              {config.commission_type === 'percent'
                ? `${config.commission_value.toLocaleString('pt-BR')}%`
                : formatMoeda(config.commission_value)}
            </div>
            <small style={{ color: '#94a3b8', fontSize: '11.5px' }}>
              {config.commission_type === 'percent' ? 'Sobre o 1º plano pago' : 'Valor fixo (não recorrente)'}
            </small>
          </div>
        </div>

        {/* Dados para recebimento + Solicitação de saque */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
            gap: '14px',
          }}
        >
          <div className="bandeira-create-panel" style={{ margin: 0 }}>
            <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
              <ShieldCheck size={18} color="#38bdf8" /> Dados para Receber Pagamento (Pix)
            </h4>
            <p className="bandeira-size-hint">
              Escolha o tipo da sua chave Pix. Ao pagar sua solicitação, o administrador envia o comprovante para o seu e-mail ou WhatsApp.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <label className="auth-field">
                <span>Tipo de Chave Pix</span>
                <select value={pixType} onChange={(e) => setPixType(e.target.value)}>
                  <option value="cpf">CPF</option>
                  <option value="cnpj">CNPJ</option>
                  <option value="email">E-mail</option>
                  <option value="telefone">Telefone / Celular</option>
                  <option value="aleatoria">Chave Aleatória</option>
                </select>
              </label>

              <label className="auth-field">
                <span>Nome completo do titular *</span>
                <input
                  type="text"
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  placeholder="Nome completo igual aparece no banco"
                />
              </label>

              <label className="auth-field">
                <span>{pixMeta.label}</span>
                <input
                  type={pixMeta.type}
                  value={pixKey}
                  onChange={(e) => setPixKey(e.target.value)}
                  placeholder={pixMeta.placeholder}
                />
                <small style={{ color: '#94a3b8', fontSize: '11.5px', marginTop: '3px', display: 'block' }}>
                  {pixMeta.hint}
                </small>
              </label>

              <label className="auth-field">
                <span>WhatsApp para receber o comprovante *</span>
                <input
                  type="tel"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  placeholder="(21) 99999-9999"
                />
              </label>

              <label className="auth-field">
                <span>CPF / CNPJ do titular (opcional)</span>
                <input
                  type="text"
                  value={holderDocument}
                  onChange={(e) => setHolderDocument(e.target.value)}
                  placeholder="000.000.000-00"
                />
              </label>

              {payoutError && <p className="mold-import-error">{payoutError}</p>}
              {payoutSuccess && <p className="mold-form-success">{payoutSuccess}</p>}

              <button
                type="button"
                className="mold-save-button"
                onClick={() => void handleSavePayout()}
                disabled={savingPayout}
              >
                {savingPayout ? <Loader2 size={16} className="mold-import-spinner" /> : <Save size={16} />}
                Salvar dados de recebimento
              </button>
            </div>
          </div>

          <div className="bandeira-create-panel" style={{ margin: 0, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '12px' }}>
            <div>
              <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                <Wallet size={18} color="#34d399" /> Solicitar Pagamento / Retirada
              </h4>
              <p className="bandeira-size-hint">
                Assim que seu saldo disponível atingir{' '}
                <strong>{formatMoeda(config.min_withdrawal)}</strong>, clique abaixo para solicitar a transferência via Pix ao administrador.
              </p>

              <div style={{ marginTop: '12px', background: '#0b1220', border: '1px solid #1f2e48', borderRadius: '10px', padding: '12px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', color: '#cbd5e1', marginBottom: '6px' }}>
                  <span>Progresso para o saque mínimo</span>
                  <strong>{progressPct}%</strong>
                </div>
                <div style={{ height: '8px', borderRadius: '999px', background: '#1e293b', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${progressPct}%`,
                      height: '100%',
                      background: canWithdraw ? '#10b981' : '#38bdf8',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
                <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '8px' }}>
                  {missingForMin > 0
                    ? `Faltam ${formatMoeda(missingForMin)} para liberar a solicitação de saque.`
                    : hasSavedPix
                      ? `Você já atingiu o mínimo! Pode sacar ${formatMoeda(profile.stats.available_balance)} agora.`
                      : 'Saldo mínimo atingido! Salve seus dados Pix ao lado para liberar o saque.'}
                </div>
              </div>
            </div>

            <div>
              {withdrawErr && <p className="mold-import-error">{withdrawErr}</p>}
              {withdrawMsg && <p className="mold-form-success">{withdrawMsg}</p>}
              <button
                type="button"
                className="mold-save-button"
                style={{ width: '100%', justifyContent: 'center' }}
                disabled={!canWithdraw || requestingWithdraw}
                onClick={() => void handleRequestWithdraw()}
              >
                {requestingWithdraw ? <Loader2 size={16} className="mold-import-spinner" /> : <Wallet size={16} />}
                Solicitar pagamento ({formatMoeda(profile.stats.available_balance)})
              </button>
            </div>
          </div>
        </div>

        {/* Lista de indicados */}
        <div className="bandeira-create-panel">
          <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Users size={18} color="#38bdf8" /> Clientes indicados pelo seu link ({referrals.length})
          </h4>
          {referrals.length === 0 ? (
            <p className="bandeira-size-hint">
              Nenhum cliente cadastrado pelo seu link ainda. Copie seu link acima e compartilhe!
            </p>
          ) : (
            <div className="admin-table-scroll-box">
              <table className="admin-users-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Cadastro</th>
                    <th>Status</th>
                    <th>Plano</th>
                    <th>Sua Comissão</th>
                  </tr>
                </thead>
                <tbody>
                  {referrals.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <strong>{r.name}</strong>
                        <br />
                        <small style={{ color: '#94a3b8' }}>{r.email_masked}</small>
                      </td>
                      <td>{formatData(r.created_at)}</td>
                      <td>
                        {r.plano_ativado ? (
                          <span style={{ color: '#34d399', fontWeight: 700 }}>Plano ativado</span>
                        ) : (
                          <span style={{ color: '#fbbf24' }}>Aguardando plano</span>
                        )}
                      </td>
                      <td>{r.plano_nome ?? '—'}</td>
                      <td style={{ fontWeight: 700, color: r.commission_amount > 0 ? '#34d399' : '#94a3b8' }}>
                        {r.commission_amount > 0 ? formatMoeda(r.commission_amount) : 'R$ 0,00'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Histórico de saques */}
        <div className="bandeira-create-panel">
          <h4>Histórico de saques solicitados ({withdrawals.length})</h4>
          {withdrawals.length === 0 ? (
            <p className="bandeira-size-hint">Você ainda não solicitou nenhuma retirada.</p>
          ) : (
            <div className="admin-table-scroll-box">
              <table className="admin-users-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Valor</th>
                    <th>Pix de destino</th>
                    <th>Status</th>
                    <th>Comprovante / Observação</th>
                  </tr>
                </thead>
                <tbody>
                  {withdrawals.map((w) => (
                    <tr key={w.id}>
                      <td>{formatData(w.created_at)}</td>
                      <td style={{ fontWeight: 700, color: '#34d399' }}>{formatMoeda(w.amount)}</td>
                      <td>
                        <span>{w.pix_key}</span>
                        <br />
                        <small style={{ color: '#94a3b8' }}>
                          {w.holder_name}
                          {w.whatsapp ? ` · WA: ${w.whatsapp}` : ''}
                        </small>
                      </td>
                      <td>
                        {w.status === 'paid' ? (
                          <span style={{ color: '#34d399', fontWeight: 700 }}>Já pago</span>
                        ) : w.status === 'rejected' ? (
                          <span style={{ color: '#f87171', fontWeight: 700 }}>Recusado (estornado)</span>
                        ) : (
                          <span style={{ color: '#fbbf24', fontWeight: 700 }}>Aguardando pagamento</span>
                        )}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                          <span>{w.admin_note ?? (w.paid_at ? `Pago em ${formatData(w.paid_at)}` : '—')}</span>
                          {w.receipt_data && (
                            <button
                              type="button"
                              className="mold-secondary-button"
                              style={{ padding: '4px 9px', fontSize: '11.5px', display: 'inline-flex', alignItems: 'center', gap: '5px' }}
                              onClick={() => setReceiptModal({ amount: w.amount, dataUrl: w.receipt_data!, paidAt: w.paid_at })}
                            >
                              <FileText size={13} /> Ver comprovante
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {receiptModal && (
        <div
          onClick={() => setReceiptModal(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(2, 6, 23, 0.85)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#0f172a',
              border: '1px solid #334155',
              borderRadius: '14px',
              padding: '16px',
              maxWidth: '520px',
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ color: '#f8fafc' }}>
                Comprovante · {formatMoeda(receiptModal.amount)}
              </strong>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                style={{ background: 'none', border: 'none', color: '#cbd5e1', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>
            {receiptModal.dataUrl.startsWith('data:application/pdf') ? (
              <iframe src={receiptModal.dataUrl} title="Comprovante Pix" style={{ width: '100%', height: '380px', border: 'none', borderRadius: '8px', background: '#fff' }} />
            ) : (
              <img src={receiptModal.dataUrl} alt="Comprovante Pix" style={{ width: '100%', maxHeight: '420px', objectFit: 'contain', borderRadius: '8px', background: '#020617' }} />
            )}
            <a
              href={receiptModal.dataUrl}
              download={`comprovante-afiliado.png`}
              className="mold-save-button"
              style={{ justifyContent: 'center', textDecoration: 'none' }}
            >
              Baixar comprovante
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
