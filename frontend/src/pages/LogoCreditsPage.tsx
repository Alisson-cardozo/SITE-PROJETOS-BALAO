import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, CreditCard, ImagePlus, Loader2, QrCode, Sparkles, Trash2 } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { MercadoPagoCardForm, MIN_CARD_AMOUNT } from '../components/MercadoPagoCardForm';
import type { LogoCreditPackageItem } from '../components/LogoCreditsModal';

function formatBRL(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function LogoCreditsPage() {
  const { token, user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [credits, setCredits] = useState<number>(0);
  const [customLogoData, setCustomLogoData] = useState<string | null>(null);
  const [packages, setPackages] = useState<LogoCreditPackageItem[]>([]);
  const [mpPublicKey, setMpPublicKey] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoMsg, setLogoMsg] = useState<string | null>(null);

  const [selectedPkgId, setSelectedPkgId] = useState<number | null>(null);
  const [useCustomQty, setUseCustomQty] = useState(false);
  const [customQtyText, setCustomQtyText] = useState('3');
  const [creatingPix, setCreatingPix] = useState(false);
  const [cardMode, setCardMode] = useState(false);
  const [copied, setCopied] = useState(false);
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

  const loadState = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [meRes, settingsRes] = await Promise.all([
        api.getLogoCreditsMe(token),
        api.getSystemSettings(token).catch(() => null),
      ]);
      setCredits(meRes.data.credits);
      setCustomLogoData(meRes.data.custom_logo_data);
      setPackages(meRes.data.packages);
      if (meRes.data.packages.length > 0) {
        setSelectedPkgId((prev) => prev ?? meRes.data.packages[meRes.data.packages.length - 1].id);
      }
      if (settingsRes) {
        setMpPublicKey(settingsRes.data.mercado_pago_public_key ?? '');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os pacotes de créditos.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  // Poll pending Pix/card payment
  useEffect(() => {
    if (!token || !payment || payment.status !== 'pending') return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const res = await api.getLogoCreditPayment(payment.id, token);
        if (cancelled) return;
        setPayment(res.data);
        if (res.data.status === 'approved') {
          setCredits(res.data.user_credits);
          window.dispatchEvent(new CustomEvent('logo-credits-updated', { detail: res.data.user_credits }));
        }
      } catch {
        // ignore transient errors
      }
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [token, payment]);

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
      ? {
          isCustom: true as const,
          id: 0,
          creditos: parsedCustomQty,
          valor: customTotalValor,
        }
      : null
    : selectedPkg
    ? {
        isCustom: false as const,
        id: selectedPkg.id,
        creditos: selectedPkg.creditos,
        valor: selectedPkg.valor,
      }
    : null;

  const handleUploadLogo = async (file: File) => {
    if (!token || uploadingLogo) return;
    setUploadingLogo(true);
    setError(null);
    setLogoMsg(null);
    try {
      const objectUrl = URL.createObjectURL(file);
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          try {
            const maxDim = 512;
            const nw = Math.max(1, img.naturalWidth);
            const nh = Math.max(1, img.naturalHeight);
            const scale = Math.min(1, maxDim / Math.max(nw, nh));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(nw * scale));
            canvas.height = Math.max(1, Math.round(nh * scale));
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('Não foi possível processar a imagem.');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            resolve(canvas.toDataURL('image/png'));
          } catch (e) {
            reject(e);
          } finally {
            URL.revokeObjectURL(objectUrl);
          }
        };
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          reject(new Error('Não foi possível ler a imagem da logo.'));
        };
        img.src = objectUrl;
      });
      const res = await api.saveUserCustomLogo(dataUrl, token);
      setCustomLogoData(res.data.custom_logo_data);
      setCredits(res.data.credits);
      setLogoMsg('Sua logo foi salva com sucesso! Ela já está pronta para usar na etapa de Impressão.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar sua logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!token || uploadingLogo) return;
    setUploadingLogo(true);
    setError(null);
    setLogoMsg(null);
    try {
      const res = await api.saveUserCustomLogo(null, token);
      setCustomLogoData(res.data.custom_logo_data);
      setLogoMsg('Logo removida.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover a logo.');
    } finally {
      setUploadingLogo(false);
    }
  };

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
      setError(err instanceof ApiError ? err.message : 'Não foi possível gerar o Pix.');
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
    <div style={{ maxWidth: 960, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="admin-section-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={20} color="#38bdf8" />
            Créditos
          </h2>
          <p className="bandeira-size-hint" style={{ marginTop: 6 }}>
            Adquira créditos para usar nos recursos extras do sistema (como imprimir moldes com a sua própria logo).
            Seus créditos acumulam e não expiram.
          </p>
        </div>
        <div
          style={{
            padding: '12px 18px',
            borderRadius: 12,
            background: 'rgba(14, 165, 233, 0.14)',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            textAlign: 'center',
            minWidth: 160,
          }}
        >
          <div style={{ fontSize: '0.75rem', color: '#94a3b8', fontWeight: 600 }}>SEU SALDO ATUAL</div>
          <div style={{ fontSize: '1.6rem', fontWeight: 800, color: '#38bdf8', lineHeight: 1.2 }}>
            {credits} {credits === 1 ? 'crédito' : 'créditos'}
          </div>
          {user?.role === 'admin' && (
            <div style={{ fontSize: '0.72rem', color: '#4ade80', marginTop: 2 }}>Admin · Uso livre</div>
          )}
        </div>
      </div>

      {error && <p className="mold-import-error">{error}</p>}
      {logoMsg && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: 8,
            background: 'rgba(34, 197, 94, 0.14)',
            border: '1px solid rgba(34, 197, 94, 0.4)',
            color: '#bbf7d0',
            fontSize: '0.84rem',
          }}
        >
          {logoMsg}
        </div>
      )}

      {/* Minha Logo salva */}
      <div className="admin-section-card">
        <h3 style={{ marginTop: 0 }}>Minha Logo (Marca d&apos;água)</h3>
        <p className="bandeira-size-hint">
          Envie sua logo uma única vez (PNG com fundo transparente fica melhor). Ela ficará salva na sua conta para
          usar sempre que quiser imprimir moldes com a sua marca.
        </p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginTop: 10 }}>
          {customLogoData ? (
            <img
              src={customLogoData}
              alt="Minha logo"
              style={{ width: 68, height: 68, objectFit: 'contain', borderRadius: 10, background: '#fff', padding: 6 }}
            />
          ) : (
            <div
              style={{
                width: 68,
                height: 68,
                borderRadius: 10,
                background: '#0b1220',
                border: '1px dashed #334155',
                display: 'grid',
                placeItems: 'center',
                color: '#64748b',
                fontSize: '0.7rem',
                textAlign: 'center',
              }}
            >
              Sem logo
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <label className="mold-save-button" style={{ cursor: 'pointer', margin: 0 }}>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                style={{ display: 'none' }}
                disabled={uploadingLogo}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleUploadLogo(f);
                }}
              />
              {uploadingLogo ? <Loader2 size={15} className="mold-import-spinner" /> : <ImagePlus size={15} />}
              {customLogoData ? 'Trocar minha logo' : 'Enviar minha logo'}
            </label>
            {customLogoData && (
              <button
                type="button"
                className="mold-secondary-button"
                disabled={uploadingLogo}
                onClick={() => void handleRemoveLogo()}
              >
                <Trash2 size={15} /> Remover logo
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Pacotes de Créditos + Checkout Pix e Cartão */}
      <div className="admin-section-card">
        <h3 style={{ marginTop: 0 }}>Comprar Pacote de Créditos</h3>

        {loading ? (
          <p className="bandeira-size-hint">
            <Loader2 size={14} className="mold-import-spinner" /> Carregando pacotes...
          </p>
        ) : payment ? (
          payment.status === 'approved' ? (
            <div
              style={{
                padding: 20,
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
              <Check size={34} color="#4ade80" />
              <strong style={{ fontSize: '1.05rem', color: '#bbf7d0' }}>Pagamento aprovado!</strong>
              <p style={{ margin: 0, color: '#dcfce7', fontSize: '0.88rem' }}>
                +{payment.creditos} {payment.creditos === 1 ? 'crédito adicionado' : 'créditos adicionados'}! Seu novo
                saldo é <strong>{payment.user_credits} créditos</strong>.
              </p>
              <button type="button" className="mold-save-button" onClick={() => setPayment(null)}>
                Comprar outro pacote
              </button>
            </div>
          ) : payment.status === 'rejected' || payment.status === 'cancelled' ? (
            <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <strong style={{ color: '#fca5a5' }}>Pagamento não aprovado.</strong>
              <button
                type="button"
                className="mold-save-button"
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
              <Loader2 size={22} className="mold-import-spinner" />
              <strong>Confirmando pagamento no cartão...</strong>
              <button type="button" className="mold-secondary-button" onClick={() => setPayment(null)}>
                Voltar
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <p style={{ margin: 0, fontSize: '0.9rem', textAlign: 'center' }}>
                Pague via Pix <strong>{formatBRL(payment.valor)}</strong> para receber{' '}
                <strong style={{ color: '#38bdf8' }}>
                  {payment.creditos} {payment.creditos === 1 ? 'crédito' : 'créditos'}
                </strong>{' '}
                na hora:
              </p>
              {payment.qr_code_base64 && (
                <img
                  src={`data:image/png;base64,${payment.qr_code_base64}`}
                  alt="QR Code Pix"
                  style={{ width: 220, height: 220, borderRadius: 10, background: '#fff', padding: 8 }}
                />
              )}
              {payment.qr_code && (
                <button type="button" className="mold-save-button" onClick={() => void handleCopyPix()}>
                  {copied ? <Check size={15} /> : <Copy size={15} />}
                  {copied ? 'Código Pix copiado!' : 'Copiar código Pix (Copia e Cola)'}
                </button>
              )}
              <p className="bandeira-size-hint" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Loader2 size={14} className="mold-import-spinner" /> Aguardando confirmação do pagamento...
              </p>
              <button type="button" className="mold-secondary-button" onClick={() => setPayment(null)}>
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
                if (!token) throw new Error('Sessão expirada.');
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
                  setCredits(res.data.user_credits);
                  window.dispatchEvent(new CustomEvent('logo-credits-updated', { detail: res.data.user_credits }));
                }
              }}
              onSuccess={() => {}}
              onCancel={() => setCardMode(false)}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <p className="mold-import-error">
                Pagamento por cartão indisponível no momento (configure a Public Key do Mercado Pago na aba Plano).
              </p>
              <button type="button" className="mold-secondary-button" onClick={() => setCardMode(false)}>
                Voltar
              </button>
            </div>
          )
        ) : packages.length === 0 ? (
          <p className="bandeira-size-hint">Nenhum pacote de créditos ativo no momento.</p>
        ) : (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: 12,
                marginBottom: 16,
              }}
            >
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
                      padding: 16,
                      borderRadius: 12,
                      background: selected ? 'rgba(14, 165, 233, 0.16)' : '#0f172a',
                      border: selected ? '2px solid #38bdf8' : '1px solid #243247',
                      color: '#f8fafc',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                    }}
                  >
                    <span style={{ fontSize: '0.84rem', color: '#94a3b8', fontWeight: 600 }}>{pkg.nome}</span>
                    <strong style={{ fontSize: '1.35rem', color: '#38bdf8' }}>
                      {pkg.creditos} {pkg.creditos === 1 ? 'crédito' : 'créditos'}
                    </strong>
                    <span style={{ fontSize: '1.05rem', fontWeight: 700 }}>{formatBRL(pkg.valor)}</span>
                    <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>
                      {formatBRL(unit)} por molde impresso
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Quantidade avulsa digitada pelo cliente */}
            <div
              onClick={() => setUseCustomQty(true)}
              style={{
                padding: 14,
                borderRadius: 12,
                background: useCustomQty ? 'rgba(14, 165, 233, 0.14)' : '#0f172a',
                border: useCustomQty ? '2px solid #38bdf8' : '1px solid #243247',
                marginBottom: 16,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 14,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: '#f8fafc' }}>
                  Ou digite a quantidade que deseja
                </div>
                <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginTop: 2 }}>
                  Calculado pelo valor unitário de 1 crédito ({formatBRL(unitCreditPrice)} / molde) · Os créditos
                  acumulam no seu saldo
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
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
                    width: 82,
                    padding: '8px 10px',
                    borderRadius: 8,
                    background: '#0b1220',
                    border: '1px solid #334155',
                    color: '#f8fafc',
                    fontSize: '0.95rem',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                />
                <div style={{ minWidth: 115, textAlign: 'right' }}>
                  <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Total</div>
                  <strong style={{ fontSize: '1.05rem', color: '#38bdf8' }}>
                    {validCustomQty ? formatBRL(customTotalValor) : '—'}
                  </strong>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="mold-save-button"
                disabled={creatingPix || !checkoutItem}
                onClick={() => void handleGeneratePix()}
              >
                {creatingPix ? <Loader2 size={16} className="mold-import-spinner" /> : <QrCode size={16} />}
                {creatingPix
                  ? 'Gerando Pix...'
                  : checkoutItem
                  ? `Pagar ${formatBRL(checkoutItem.valor)} com Pix`
                  : 'Pagar com Pix'}
              </button>
              <button
                type="button"
                className="mold-secondary-button"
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
                <CreditCard size={16} />
                {checkoutItem ? `Pagar ${formatBRL(checkoutItem.valor)} com Cartão` : 'Pagar com Cartão'}
              </button>
            </div>
            {checkoutItem && checkoutItem.valor < MIN_CARD_AMOUNT ? (
              <p className="bandeira-size-hint" style={{ color: '#fbbf24', marginTop: 10 }}>
                Cartão de crédito liberado apenas para compras a partir de <strong>{formatBRL(MIN_CARD_AMOUNT)}</strong>{' '}
                (em 1x à vista). Para este valor, utilize o <strong>Pix</strong>.
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
