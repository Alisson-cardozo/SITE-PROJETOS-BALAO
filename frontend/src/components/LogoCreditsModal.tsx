import { useEffect, useState } from 'react';
import { Check, Copy, CreditCard, Loader2, QrCode, Sparkles, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { MercadoPagoCardForm, MIN_CARD_AMOUNT } from './MercadoPagoCardForm';

export interface LogoCreditPackageItem {
  id: number;
  nome: string;
  creditos: number;
  valor: number;
  ativo: boolean;
}

interface LogoCreditsModalProps {
  open: boolean;
  token: string | null;
  packages: LogoCreditPackageItem[];
  currentCredits: number;
  onClose: () => void;
  onCredited: (newBalance: number) => void;
}

function formatBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function LogoCreditsModal({
  open,
  token,
  packages,
  currentCredits,
  onClose,
  onCredited,
}: LogoCreditsModalProps) {
  const [selectedPkgId, setSelectedPkgId] = useState<number | null>(null);
  const [useCustomQty, setUseCustomQty] = useState(false);
  const [customQtyText, setCustomQtyText] = useState('3');
  const [creatingPix, setCreatingPix] = useState(false);
  const [cardMode, setCardMode] = useState(false);
  const [mpPublicKey, setMpPublicKey] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [payment, setPayment] = useState<{
    id: number;
    creditos: number;
    valor: number;
    metodo?: string;
    status: string;
    qr_code: string | null;
    qr_code_base64: string | null;
    user_credits: number;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setPayment(null);
      setCardMode(false);
      setError(null);
      setCopied(false);
      return;
    }
    if (packages.length > 0 && selectedPkgId == null) {
      setSelectedPkgId(packages[packages.length - 1].id);
    }
    if (token) {
      api
        .getSystemSettings(token)
        .then((res) => setMpPublicKey(res.data.mercado_pago_public_key ?? ''))
        .catch(() => {});
    }
  }, [open, packages, selectedPkgId, token]);

  // Poll payment status every 3s while pending
  useEffect(() => {
    if (!open || !token || !payment || payment.status !== 'pending') return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const res = await api.getLogoCreditPayment(payment.id, token);
        if (cancelled) return;
        setPayment(res.data);
        if (res.data.status === 'approved') {
          onCredited(res.data.user_credits);
        }
      } catch {
        // ignore transient poll errors
      }
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, token, payment, onCredited]);

  if (!open) return null;

  const unitCreditPrice = (() => {
    const oneCredit = packages.find((p) => p.creditos === 1 && p.valor > 0);
    if (oneCredit) return oneCredit.valor;
    if (packages.length > 0 && packages[0].creditos > 0) {
      return Math.round((packages[0].valor / packages[0].creditos) * 100) / 100;
    }
    return 9.9;
  })();
  const parsedCustomQty = Math.max(1, Math.min(500, Math.round(Number(customQtyText) || 0)));
  const validCustomQty = /^\d+$/.test(customQtyText.trim()) && Number(customQtyText.trim()) >= 1;
  const customTotalValor = Math.round(parsedCustomQty * unitCreditPrice * 100) / 100;

  const selectedPkg = packages.find((p) => p.id === selectedPkgId) ?? packages[0] ?? null;
  const checkoutItem = useCustomQty
    ? validCustomQty
      ? { isCustom: true as const, id: 0, creditos: parsedCustomQty, valor: customTotalValor }
      : null
    : selectedPkg
    ? { isCustom: false as const, id: selectedPkg.id, creditos: selectedPkg.creditos, valor: selectedPkg.valor }
    : null;

  const handleGeneratePix = async () => {
    if (!token || creatingPix || !checkoutItem) return;
    setCreatingPix(true);
    setError(null);
    setCardMode(false);
    try {
      const payload = checkoutItem.isCustom
        ? { custom_credits: checkoutItem.creditos }
        : { package_id: checkoutItem.id };
      const res = await api.createLogoCreditPayment(payload, token);
      setPayment(res.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível gerar o Pix no Mercado Pago.');
    } finally {
      setCreatingPix(false);
    }
  };

  const handleCopyPix = async () => {
    if (!payment?.qr_code) return;
    try {
      await navigator.clipboard.writeText(payment.qr_code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 120,
        background: 'rgba(2, 6, 23, 0.82)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: 'min(560px, 100%)',
          maxHeight: '90vh',
          overflowY: 'auto',
          background: '#0f172a',
          border: '1px solid #1e293b',
          borderRadius: 14,
          padding: 20,
          color: '#e2e8f0',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          boxShadow: '0 20px 50px rgba(0,0,0,0.6)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="#38bdf8" />
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', color: '#f8fafc' }}>
                Comprar Créditos
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
                Saldo atual: <strong style={{ color: '#38bdf8' }}>{currentCredits}</strong>{' '}
                {currentCredits === 1 ? 'crédito' : 'créditos'} · Seus créditos acumulam no saldo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: '#1e293b',
              border: '1px solid #334155',
              borderRadius: 8,
              color: '#cbd5e1',
              padding: 6,
              cursor: 'pointer',
            }}
            aria-label="Fechar"
          >
            <X size={16} />
          </button>
        </div>

        {error && (
          <div
            style={{
              padding: '9px 12px',
              borderRadius: 8,
              background: 'rgba(239, 68, 68, 0.14)',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              color: '#fca5a5',
              fontSize: '0.8rem',
            }}
          >
            {error}
          </div>
        )}

        {payment ? (
          payment.status === 'approved' ? (
            <div
              style={{
                padding: 18,
                borderRadius: 10,
                background: 'rgba(34, 197, 94, 0.14)',
                border: '1px solid rgba(34, 197, 94, 0.45)',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <Check size={32} color="#4ade80" />
              <strong style={{ fontSize: '1rem', color: '#bbf7d0' }}>Pagamento aprovado!</strong>
              <p style={{ margin: 0, fontSize: '0.84rem', color: '#dcfce7' }}>
                +{payment.creditos} {payment.creditos === 1 ? 'crédito adicionado' : 'créditos adicionados'} à sua
                conta. Novo saldo: <strong>{payment.user_credits}</strong>.
              </p>
              <button
                type="button"
                className="gomo-wiz-btn primary"
                style={{ marginTop: 6 }}
                onClick={onClose}
              >
                Voltar e imprimir com minha logo
              </button>
            </div>
          ) : payment.status === 'rejected' || payment.status === 'cancelled' ? (
            <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong style={{ color: '#fca5a5' }}>Pagamento não aprovado pela operadora.</strong>
              <button
                type="button"
                className="gomo-wiz-btn primary"
                onClick={() => {
                  setPayment(null);
                  setCardMode(false);
                }}
              >
                Tentar novamente
              </button>
            </div>
          ) : payment.metodo === 'cartao' ? (
            <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <Loader2 size={22} className="spin" color="#38bdf8" />
              <strong>Confirmando pagamento no cartão...</strong>
              <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>
                Assim que a operadora confirmar, seus créditos entram automaticamente.
              </span>
              <button type="button" className="gomo-wiz-btn" onClick={() => setPayment(null)}>
                Voltar
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <div style={{ textAlign: 'center', fontSize: '0.85rem' }}>
                Escaneie o QR Code Pix ou copie o código abaixo para pagar{' '}
                <strong style={{ color: '#38bdf8' }}>{formatBRL(payment.valor)}</strong> ({payment.creditos}{' '}
                {payment.creditos === 1 ? 'crédito' : 'créditos'}):
              </div>
              {payment.qr_code_base64 && (
                <img
                  src={`data:image/png;base64,${payment.qr_code_base64}`}
                  alt="QR Code Pix"
                  style={{ width: 210, height: 210, borderRadius: 10, background: '#fff', padding: 8 }}
                />
              )}
              {payment.qr_code && (
                <button
                  type="button"
                  className="gomo-wiz-btn primary"
                  style={{ width: '100%' }}
                  onClick={() => void handleCopyPix()}
                >
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  {copied ? 'Código Pix copiado!' : 'Copiar código Pix (Copia e Cola)'}
                </button>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: '#94a3b8' }}>
                <Loader2 size={14} className="spin" />
                Aguardando confirmação do pagamento... os créditos entram na hora!
              </div>
              <button
                type="button"
                className="gomo-wiz-btn"
                onClick={() => setPayment(null)}
              >
                Escolher outro pacote
              </button>
            </div>
          )
        ) : cardMode && checkoutItem ? (
          mpPublicKey ? (
            <MercadoPagoCardForm
              publicKey={mpPublicKey}
              planoId={checkoutItem.id}
              valor={checkoutItem.valor}
              authToken={token ?? ''}
              onCharge={async (card) => {
                if (!token) throw new Error('Sessão expirada. Faça login novamente.');
                const res = await api.createLogoCreditCardPayment(
                  {
                    ...(checkoutItem.isCustom
                      ? { custom_credits: checkoutItem.creditos }
                      : { package_id: checkoutItem.id }),
                    token: card.token,
                    payment_method_id: card.payment_method_id,
                    installments: card.installments,
                    issuer_id: card.issuer_id,
                    device_id: card.device_id,
                    identification: card.identification,
                  },
                  token
                );
                setCardMode(false);
                setPayment(res.data);
                if (res.data.status === 'approved') {
                  onCredited(res.data.user_credits);
                }
              }}
              onSuccess={() => {}}
              onCancel={() => setCardMode(false)}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p style={{ color: '#fca5a5', fontSize: '0.84rem', margin: 0 }}>
                Pagamento por cartão indisponível no momento (configure a Public Key do Mercado Pago na aba Plano).
              </p>
              <button type="button" className="gomo-wiz-btn" onClick={() => setCardMode(false)}>
                Voltar
              </button>
            </div>
          )
        ) : packages.length === 0 ? (
          <p style={{ color: '#94a3b8', fontSize: '0.85rem', margin: 0 }}>
            Nenhum pacote de créditos ativo no momento. Fale com o administrador do sistema.
          </p>
        ) : (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
              {packages.map((pkg) => {
                const selected = !useCustomQty && selectedPkg?.id === pkg.id;
                const unit = pkg.creditos > 0 ? pkg.valor / pkg.creditos : pkg.valor;
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => {
                      setUseCustomQty(false);
                      setSelectedPkgId(pkg.id);
                    }}
                    style={{
                      textAlign: 'left',
                      padding: 12,
                      borderRadius: 10,
                      background: selected ? 'rgba(14, 165, 233, 0.16)' : '#111c2d',
                      border: selected ? '2px solid #38bdf8' : '1px solid #243247',
                      color: '#f8fafc',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <span style={{ fontSize: '0.8rem', color: '#94a3b8', fontWeight: 600 }}>{pkg.nome}</span>
                    <strong style={{ fontSize: '1.15rem', color: '#38bdf8' }}>
                      {pkg.creditos} {pkg.creditos === 1 ? 'crédito' : 'créditos'}
                    </strong>
                    <span style={{ fontSize: '0.92rem', fontWeight: 700 }}>{formatBRL(pkg.valor)}</span>
                    <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>{formatBRL(unit)} / molde</span>
                  </button>
                );
              })}
            </div>

            <div
              onClick={() => setUseCustomQty(true)}
              style={{
                padding: 11,
                borderRadius: 10,
                background: useCustomQty ? 'rgba(14, 165, 233, 0.14)' : '#111c2d',
                border: useCustomQty ? '2px solid #38bdf8' : '1px solid #243247',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#f8fafc' }}>
                  Ou digite a quantidade
                </div>
                <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                  {formatBRL(unitCreditPrice)} por crédito · acumula no saldo
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  type="text"
                  inputMode="numeric"
                  value={customQtyText}
                  onFocus={() => setUseCustomQty(true)}
                  onChange={(e) => {
                    setUseCustomQty(true);
                    setCustomQtyText(e.target.value.replace(/\D/g, '').slice(0, 3));
                  }}
                  placeholder="Ex: 7"
                  style={{
                    width: 68,
                    padding: '6px 8px',
                    borderRadius: 6,
                    background: '#0b1220',
                    border: '1px solid #334155',
                    color: '#f8fafc',
                    fontSize: '0.9rem',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                />
                <strong style={{ fontSize: '0.95rem', color: '#38bdf8', minWidth: 82, textAlign: 'right' }}>
                  {validCustomQty ? formatBRL(customTotalValor) : '—'}
                </strong>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <button
                type="button"
                className="gomo-wiz-btn primary"
                disabled={creatingPix || !checkoutItem}
                onClick={() => void handleGeneratePix()}
              >
                {creatingPix ? <Loader2 size={15} className="spin" /> : <QrCode size={15} />}
                {creatingPix
                  ? 'Gerando Pix...'
                  : checkoutItem
                  ? `Pix (${formatBRL(checkoutItem.valor)})`
                  : 'Pagar com Pix'}
              </button>
              <button
                type="button"
                className="gomo-wiz-btn amber"
                disabled={creatingPix || !checkoutItem || checkoutItem.valor < MIN_CARD_AMOUNT}
                title={
                  checkoutItem && checkoutItem.valor < MIN_CARD_AMOUNT
                    ? `Cartão liberado somente a partir de ${formatBRL(MIN_CARD_AMOUNT)}`
                    : undefined
                }
                onClick={() => {
                  if (!checkoutItem || checkoutItem.valor < MIN_CARD_AMOUNT) return;
                  setError(null);
                  setCardMode(true);
                }}
              >
                <CreditCard size={15} />
                {checkoutItem ? `Cartão (${formatBRL(checkoutItem.valor)})` : 'Pagar com Cartão'}
              </button>
            </div>
            {checkoutItem && checkoutItem.valor < MIN_CARD_AMOUNT ? (
              <p style={{ margin: 0, fontSize: '0.75rem', color: '#fbbf24' }}>
                Cartão liberado somente a partir de <strong>{formatBRL(MIN_CARD_AMOUNT)}</strong> (1x à vista). Abaixo
                disso, use o Pix.
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
