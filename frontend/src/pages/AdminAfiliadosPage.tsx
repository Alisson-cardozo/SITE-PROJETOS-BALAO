import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  FileText,
  Gift,
  Loader2,
  MessageCircle,
  Save,
  Settings,
  Upload,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { AdminAffiliateOverview, AdminAffiliateWithdrawal, AffiliateCommissionType } from '../types';

function formatMoeda(val: number): string {
  return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatData(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/);
  if (!m) return iso;
  return m[4] ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : `${m[3]}/${m[2]}/${m[1]}`;
}

export function AdminAfiliadosPage() {
  const { token } = useAuth();
  const [data, setData] = useState<AdminAffiliateOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [commissionType, setCommissionType] = useState<AffiliateCommissionType>('percent');
  const [commissionValue, setCommissionValue] = useState('10');
  const [minWithdrawal, setMinWithdrawal] = useState('20');
  const [savingCfg, setSavingCfg] = useState(false);
  const [cfgMsg, setCfgMsg] = useState<string | null>(null);
  const [cfgErr, setCfgErr] = useState<string | null>(null);

  const [busyWdId, setBusyWdId] = useState<number | null>(null);
  const [payingWd, setPayingWd] = useState<AdminAffiliateWithdrawal | null>(null);
  const [payNote, setPayNote] = useState('');
  const [payReceiptData, setPayReceiptData] = useState<string | null>(null);
  const [payReceiptName, setPayReceiptName] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.adminAffiliateOverview(token);
      setData(res.data);
      setCommissionType(res.data.config.commission_type);
      setCommissionValue(String(res.data.config.commission_value));
      setMinWithdrawal(String(res.data.config.min_withdrawal));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os afiliados.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveConfig = async () => {
    if (!token) return;
    const val = Number(commissionValue.replace(',', '.'));
    const minW = Number(minWithdrawal.replace(',', '.'));
    if (!Number.isFinite(val) || val <= 0) {
      setCfgErr('Informe um valor válido de comissão.');
      return;
    }
    if (!Number.isFinite(minW) || minW < 1) {
      setCfgErr('O saque mínimo deve ser de pelo menos R$ 1,00.');
      return;
    }

    setSavingCfg(true);
    setCfgErr(null);
    setCfgMsg(null);
    try {
      const res = await api.adminAffiliateUpdateConfig(
        {
          commission_type: commissionType,
          commission_value: val,
          min_withdrawal: minW,
        },
        token
      );
      setData((prev) => (prev ? { ...prev, config: res.data } : prev));
      setCfgMsg('Regra de afiliados salva com sucesso!');
    } catch (err) {
      setCfgErr(err instanceof ApiError ? err.message : 'Não foi possível salvar a configuração.');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleOpenPayModal = (w: AdminAffiliateWithdrawal) => {
    setPayingWd(w);
    setPayNote('');
    setPayReceiptData(null);
    setPayReceiptName(null);
  };

  const handleReceiptFileChange = (file: File | null) => {
    if (!file) {
      setPayReceiptData(null);
      setPayReceiptName(null);
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      alert('O comprovante deve ter no máximo 3 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPayReceiptData(reader.result);
        setPayReceiptName(file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmPaid = async () => {
    if (!token || !payingWd) return;
    setBusyWdId(payingWd.id);
    try {
      await api.adminAffiliateUpdateWithdrawalStatus(
        payingWd.id,
        {
          status: 'paid',
          admin_note: payNote.trim() || undefined,
          receipt_data: payReceiptData,
        },
        token
      );
      setPayingWd(null);
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível confirmar o pagamento.');
    } finally {
      setBusyWdId(null);
    }
  };

  const handleRejectWithdrawal = async (id: number) => {
    if (!token) return;
    const note = window.prompt('Motivo para recusar este saque? (O saldo voltará para o afiliado)', '') ?? undefined;
    setBusyWdId(id);
    try {
      await api.adminAffiliateUpdateWithdrawalStatus(id, { status: 'rejected', admin_note: note }, token);
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Não foi possível atualizar o saque.');
    } finally {
      setBusyWdId(null);
    }
  };

  const buildWhatsappReceiptUrl = (w: AdminAffiliateWithdrawal) => {
    const digits = (w.affiliate_whatsapp || '').replace(/\D/g, '');
    if (digits.length < 10) return null;
    const intl = digits.startsWith('55') ? digits : `55${digits}`;
    const msg = `Olá ${w.affiliate_name}! Seu pagamento de comissão no Alisson Projetos no valor de ${formatMoeda(w.amount)} foi realizado para a chave Pix ${w.pix_key} (${w.holder_name}). Segue a confirmação/comprovante!`;
    return `https://wa.me/${intl}?text=${encodeURIComponent(msg)}`;
  };

  if (loading) {
    return (
      <div className="bandeira-workspace">
        <div className="bandeira-main-panel">
          <p className="bandeira-size-hint">
            <Loader2 size={16} className="mold-import-spinner" /> Carregando gestão de afiliados...
          </p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bandeira-workspace">
        <div className="bandeira-main-panel">
          <p className="mold-import-error">{error ?? 'Erro ao carregar dados.'}</p>
        </div>
      </div>
    );
  }

  const { summary, affiliates, withdrawals, commissions } = data;

  return (
    <div className="bandeira-workspace">
      <div className="bandeira-main-panel" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
        <div className="bandeira-panel-header">
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
            <Gift size={22} color="#34d399" /> Gestão de Afiliados
          </h2>
          <p>
            Configure a comissão paga aos afiliados (porcentagem ou valor fixo na primeira ativação de plano — não recorrente), o valor mínimo para saque e acompanhe novos afiliados e retiradas.
          </p>
        </div>

        {/* Configuração global */}
        <div className="bandeira-create-panel">
          <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Settings size={17} color="#38bdf8" /> Regras de Comissão e Saque Mínimo
          </h4>
          <p className="bandeira-size-hint">
            Regra única aplicada para todos os afiliados sobre a primeira assinatura paga do indicado (<strong>sem recorrência mensal</strong>).
          </p>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 190px), 1fr))',
              gap: '12px',
              marginTop: '10px',
            }}
          >
            <label className="auth-field">
              <span>Modelo de comissão</span>
              <select
                value={commissionType}
                onChange={(e) => setCommissionType(e.target.value as AffiliateCommissionType)}
              >
                <option value="percent">Porcentagem (%) do plano pago</option>
                <option value="fixed">Valor fixo (R$) por plano ativado</option>
              </select>
            </label>

            <label className="auth-field">
              <span>{commissionType === 'percent' ? 'Porcentagem (%)' : 'Valor fixo (R$)'}</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={commissionValue}
                onChange={(e) => setCommissionValue(e.target.value)}
              />
            </label>

            <label className="auth-field">
              <span>Valor mínimo para saque (R$)</span>
              <input
                type="number"
                step="0.01"
                min="1"
                value={minWithdrawal}
                onChange={(e) => setMinWithdrawal(e.target.value)}
              />
            </label>
          </div>

          {cfgErr && <p className="mold-import-error" style={{ marginTop: '10px' }}>{cfgErr}</p>}
          {cfgMsg && <p className="mold-form-success" style={{ marginTop: '10px' }}>{cfgMsg}</p>}

          <button
            type="button"
            className="mold-save-button"
            style={{ marginTop: '12px' }}
            onClick={() => void handleSaveConfig()}
            disabled={savingCfg}
          >
            {savingCfg ? <Loader2 size={16} className="mold-import-spinner" /> : <Save size={16} />}
            Salvar regras de afiliados
          </button>
        </div>

        {/* KPIs */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 155px), 1fr))',
            gap: '10px',
          }}
        >
          <div className="bandeira-create-panel" style={{ margin: 0 }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Afiliados cadastrados</span>
            <strong style={{ display: 'block', fontSize: '24px', color: '#f8fafc', marginTop: '4px' }}>
              {summary.total_affiliates}
            </strong>
          </div>
          <div className="bandeira-create-panel" style={{ margin: 0 }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Indicados / Ativaram plano</span>
            <strong style={{ display: 'block', fontSize: '24px', color: '#38bdf8', marginTop: '4px' }}>
              {summary.total_referrals} / {summary.total_activated}
            </strong>
          </div>
          <div className="bandeira-create-panel" style={{ margin: 0 }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Comissões geradas</span>
            <strong style={{ display: 'block', fontSize: '24px', color: '#34d399', marginTop: '4px' }}>
              {formatMoeda(summary.total_commissions)}
            </strong>
          </div>
          <div className="bandeira-create-panel" style={{ margin: 0 }}>
            <span style={{ fontSize: '12px', color: '#94a3b8' }}>Saques pendentes</span>
            <strong style={{ display: 'block', fontSize: '24px', color: '#fbbf24', marginTop: '4px' }}>
              {formatMoeda(summary.total_pending_withdrawals)}
            </strong>
            <small style={{ color: '#94a3b8' }}>Já pago: {formatMoeda(summary.total_paid_withdrawals)}</small>
          </div>
        </div>

        {/* Solicitações de saque */}
        <div className="bandeira-create-panel">
          <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Wallet size={17} color="#fbbf24" /> Solicitações de Saque Pix ({withdrawals.length})
          </h4>
          {withdrawals.length === 0 ? (
            <p className="bandeira-size-hint">Nenhuma solicitação de saque enviada ainda.</p>
          ) : (
            <div className="admin-table-scroll-box">
              <table className="admin-users-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Afiliado / Contato</th>
                    <th>Valor</th>
                    <th>Dados Pix</th>
                    <th>Data</th>
                    <th>Status</th>
                    <th>Ações e Comprovante</th>
                  </tr>
                </thead>
                <tbody>
                  {withdrawals.map((w) => {
                    const waUrl = buildWhatsappReceiptUrl(w);
                    return (
                      <tr key={w.id}>
                        <td>
                          <strong>{w.affiliate_name}</strong>
                          <br />
                          <small style={{ color: '#94a3b8' }}>{w.affiliate_email}</small>
                          {w.affiliate_whatsapp && (
                            <>
                              <br />
                              <small style={{ color: '#6ee7b7' }}>WA: {w.affiliate_whatsapp}</small>
                            </>
                          )}
                        </td>
                        <td style={{ fontWeight: 700, color: '#34d399' }}>{formatMoeda(w.amount)}</td>
                        <td>
                          <strong>{w.pix_key}</strong> ({w.pix_type || 'pix'})
                          <br />
                          <small style={{ color: '#94a3b8' }}>
                            {w.holder_name}
                            {w.holder_document ? ` · ${w.holder_document}` : ''}
                          </small>
                        </td>
                        <td>{formatData(w.created_at)}</td>
                        <td>
                          {w.status === 'paid' ? (
                            <span style={{ color: '#34d399', fontWeight: 700 }}>Já pago</span>
                          ) : w.status === 'rejected' ? (
                            <span style={{ color: '#f87171', fontWeight: 700 }}>Recusado</span>
                          ) : (
                            <span style={{ color: '#fbbf24', fontWeight: 700 }}>Pendente</span>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                            {w.status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  className="mold-save-button"
                                  style={{ padding: '6px 10px', fontSize: '12px' }}
                                  disabled={busyWdId === w.id}
                                  onClick={() => handleOpenPayModal(w)}
                                >
                                  <Check size={14} /> Pagar e enviar comprovante
                                </button>
                                <button
                                  type="button"
                                  className="mold-secondary-button"
                                  style={{ padding: '6px 10px', fontSize: '12px', color: '#f87171' }}
                                  disabled={busyWdId === w.id}
                                  onClick={() => void handleRejectWithdrawal(w.id)}
                                >
                                  <X size={14} /> Recusar
                                </button>
                              </>
                            )}
                            {w.status !== 'pending' && (
                              <small style={{ color: '#94a3b8' }}>{w.admin_note || formatData(w.paid_at)}</small>
                            )}
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noreferrer"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  background: '#16a34a',
                                  color: '#fff',
                                  padding: '5px 9px',
                                  borderRadius: '6px',
                                  fontSize: '11.5px',
                                  fontWeight: 700,
                                  textDecoration: 'none',
                                }}
                              >
                                <MessageCircle size={13} /> WhatsApp
                              </a>
                            )}
                            {w.receipt_data && (
                              <a
                                href={w.receipt_data}
                                download={`comprovante-saque-${w.id}.png`}
                                className="mold-secondary-button"
                                style={{ padding: '5px 9px', fontSize: '11.5px', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                              >
                                <FileText size={13} /> Comprovante
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Novos afiliados e ranking */}
        <div className="bandeira-create-panel">
          <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Users size={17} color="#38bdf8" /> Afiliados Cadastrados ({affiliates.length})
          </h4>
          {affiliates.length === 0 ? (
            <p className="bandeira-size-hint">Nenhum afiliado ativo ainda.</p>
          ) : (
            <div className="admin-table-scroll-box">
              <table className="admin-users-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Afiliado</th>
                    <th>Código / Desde</th>
                    <th>Dados Pix</th>
                    <th>Indicados (Ativos)</th>
                    <th>Ganho / Disponível</th>
                  </tr>
                </thead>
                <tbody>
                  {affiliates.map((a) => (
                    <tr key={a.user_id}>
                      <td>
                        <strong>{a.name}</strong>
                        <br />
                        <small style={{ color: '#94a3b8' }}>{a.email}</small>
                      </td>
                      <td>
                        <code>{a.affiliate_code}</code>
                        <br />
                        <small style={{ color: '#94a3b8' }}>{formatData(a.affiliate_registered_at)}</small>
                      </td>
                      <td>
                        {a.pix_key ? (
                          <>
                            <span>{a.pix_key}</span>
                            <br />
                            <small style={{ color: '#94a3b8' }}>{a.holder_name}</small>
                          </>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>Ainda não informou Pix</span>
                        )}
                      </td>
                      <td>
                        {a.total_referrals} ({a.activated_referrals} pagos)
                      </td>
                      <td>
                        <strong style={{ color: '#38bdf8' }}>{formatMoeda(a.total_earned)}</strong>
                        <br />
                        <small style={{ color: '#34d399' }}>Disp: {formatMoeda(a.available_balance)}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Histórico de comissões */}
        <div className="bandeira-create-panel">
          <h4>Últimas Comissões Geradas ({commissions.length})</h4>
          {commissions.length === 0 ? (
            <p className="bandeira-size-hint">Nenhuma comissão gerada até o momento.</p>
          ) : (
            <div className="admin-table-scroll-box">
              <table className="admin-users-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th>Data</th>
                    <th>Afiliado</th>
                    <th>Cliente Indicado</th>
                    <th>Plano Pago</th>
                    <th>Comissão</th>
                  </tr>
                </thead>
                <tbody>
                  {commissions.map((c) => (
                    <tr key={c.id}>
                      <td>{formatData(c.created_at)}</td>
                      <td>{c.affiliate_name}</td>
                      <td>
                        {c.referred_name}
                        <br />
                        <small style={{ color: '#94a3b8' }}>{c.referred_email}</small>
                      </td>
                      <td>
                        {c.plano_nome} ({formatMoeda(c.plano_valor)})
                      </td>
                      <td style={{ fontWeight: 700, color: '#34d399' }}>{formatMoeda(c.commission_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {payingWd && (
        <div
          onClick={() => setPayingWd(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(2, 6, 23, 0.82)',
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
              padding: '18px',
              maxWidth: '480px',
              maxHeight: '92vh',
              overflowY: 'auto',
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '16px' }}>
                Confirmar Pagamento Pix · {formatMoeda(payingWd.amount)}
              </h3>
              <button
                type="button"
                onClick={() => setPayingWd(null)}
                style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ background: '#0b1220', border: '1px solid #1e293b', borderRadius: '10px', padding: '10px 12px', fontSize: '13px', color: '#cbd5e1', lineHeight: 1.5 }}>
              <div><strong>Afiliado:</strong> {payingWd.affiliate_name} ({payingWd.affiliate_email})</div>
              <div><strong>Chave Pix ({payingWd.pix_type || 'pix'}):</strong> {payingWd.pix_key}</div>
              <div><strong>Titular:</strong> {payingWd.holder_name}</div>
              {payingWd.affiliate_whatsapp && <div><strong>WhatsApp:</strong> {payingWd.affiliate_whatsapp}</div>}
            </div>

            <label className="auth-field">
              <span>Anexar comprovante (Imagem ou PDF — vai no e-mail e no painel do afiliado)</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <label
                  className="mold-secondary-button"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', cursor: 'pointer' }}
                >
                  <Upload size={14} />
                  {payReceiptName ? `Trocar (${payReceiptName})` : 'Escolher arquivo de comprovante'}
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    style={{ display: 'none' }}
                    onChange={(e) => handleReceiptFileChange(e.target.files?.[0] ?? null)}
                  />
                </label>
                {payReceiptData && (
                  <button
                    type="button"
                    onClick={() => { setPayReceiptData(null); setPayReceiptName(null); }}
                    style={{ background: 'none', border: 'none', color: '#f87171', fontSize: '12px', cursor: 'pointer' }}
                  >
                    Remover
                  </button>
                )}
              </div>
            </label>

            <label className="auth-field">
              <span>Observação / ID da transação (opcional)</span>
              <input
                type="text"
                value={payNote}
                onChange={(e) => setPayNote(e.target.value)}
                placeholder="Ex: Pix enviado via Banco Inter"
              />
            </label>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="mold-save-button"
                style={{ flex: 1, justifyContent: 'center' }}
                disabled={busyWdId === payingWd.id}
                onClick={() => void handleConfirmPaid()}
              >
                {busyWdId === payingWd.id ? <Loader2 size={15} className="mold-import-spinner" /> : <Check size={15} />}
                Marcar como Pago e Enviar por E-mail
              </button>
              {buildWhatsappReceiptUrl(payingWd) && (
                <a
                  href={buildWhatsappReceiptUrl(payingWd)!}
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    background: '#16a34a',
                    color: '#fff',
                    padding: '10px 14px',
                    borderRadius: '8px',
                    fontSize: '13px',
                    fontWeight: 700,
                    textDecoration: 'none',
                  }}
                >
                  <MessageCircle size={15} /> Abrir WhatsApp
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
