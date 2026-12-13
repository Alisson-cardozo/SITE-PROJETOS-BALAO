import { useState } from 'react';
import { Loader2, Trash2, AlertTriangle, CalendarCheck, Clock } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { hasPaidAccess, isExpired } from '../lib/access';
import { PushActivationCard } from '../components/PushActivationCard';

/** Zona de perigo: o proprio usuario exclui a conta (pede a senha atual). */
function DeleteAccountPanel() {
  const { token, logout } = useAuth();
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    if (!token) return;
    if (password.trim() === '') {
      setError('Digite sua senha para confirmar.');
      return;
    }
    if (!window.confirm('Tem certeza? Sua conta e todos os seus dados serão apagados para sempre. Esta ação não pode ser desfeita.')) {
      return;
    }
    setError(null);
    setDeleting(true);
    try {
      await api.deleteAccount(password, token);
      alert('Sua conta foi excluída. Você será desconectado.');
      await logout();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível excluir a conta.');
      setDeleting(false);
    }
  };

  return (
    <div
      className="bandeira-create-panel"
      style={{ border: '1px solid rgba(229,62,62,0.4)', background: 'rgba(229,62,62,0.04)' }}
    >
      <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#f56565' }}>
        <AlertTriangle size={18} /> Excluir minha conta
      </h4>
      <p className="bandeira-size-hint">
        Apaga sua conta e todos os seus dados <strong>permanentemente</strong>. Esta ação não pode ser desfeita.
      </p>

      {!confirming ? (
        <button
          type="button"
          onClick={() => {
            setConfirming(true);
            setError(null);
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            background: 'transparent',
            color: '#f56565',
            border: '1px solid #f56565',
            borderRadius: '8px',
            padding: '10px 16px',
            fontSize: '14px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Trash2 size={16} /> Quero excluir minha conta
        </button>
      ) : (
        <>
          <label className="auth-field">
            <span>Confirme sua senha</span>
            <input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              autoComplete="current-password"
              placeholder="Sua senha atual"
            />
          </label>

          {error ? <p className="mold-import-error">{error}</p> : null}

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => void handleDelete()}
              disabled={deleting}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '8px',
                background: '#e53e3e',
                color: '#fff',
                border: 'none',
                borderRadius: '8px',
                padding: '10px 16px',
                fontSize: '14px',
                fontWeight: 600,
                cursor: deleting ? 'default' : 'pointer',
              }}
            >
              {deleting ? <Loader2 size={16} className="mold-import-spinner" /> : <Trash2 size={16} />}
              Excluir para sempre
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                setPassword('');
                setError(null);
              }}
              disabled={deleting}
              style={{
                background: '#2d3748',
                color: '#cbd5e0',
                border: '1px solid #4a5568',
                borderRadius: '8px',
                padding: '10px 16px',
                fontSize: '14px',
                cursor: 'pointer',
              }}
            >
              Cancelar
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function ChangeEmailPanel() {
  const { user, token, updateUser } = useAuth();
  const [step, setStep] = useState<'pedir' | 'confirmar'>('pedir');
  const [currentPassword, setCurrentPassword] = useState(() => sessionStorage.getItem('temp_user_pwd') || '');
  const [newEmail, setNewEmail] = useState('');
  const [code, setCode] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  /** Passo 1: valida senha + e-mail novo e dispara o código pro e-mail NOVO. */
  const handleEnviarCodigo = async () => {
    if (!token) return;
    setFieldErrors({});
    setFormError(null);
    setSuccess(false);

    if (currentPassword.trim() === '') {
      setFieldErrors({ current_password: 'Informe sua senha atual.' });
      return;
    }
    if (newEmail.trim() === '') {
      setFieldErrors({ new_email: 'Informe o novo e-mail.' });
      return;
    }

    setSaving(true);
    try {
      await api.changeEmail({ current_password: currentPassword, new_email: newEmail.trim().toLowerCase() }, token);
      setStep('confirmar');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.errors) setFieldErrors(err.errors);
        setFormError(err.message);
      } else {
        setFormError('Nao foi possivel enviar o código.');
      }
    } finally {
      setSaving(false);
    }
  };

  /** Passo 2: confirma com o código que chegou no e-mail novo. */
  const handleConfirmar = async () => {
    if (!token) return;
    setFieldErrors({});
    setFormError(null);

    if (!/^\d{6}$/.test(code.trim())) {
      setFieldErrors({ code: 'Digite o código de 6 dígitos.' });
      return;
    }

    setSaving(true);
    try {
      const response = await api.confirmEmailChange(code.trim(), token);
      updateUser({ email: response.user.email });
      setCurrentPassword('');
      setNewEmail('');
      setCode('');
      setStep('pedir');
      setSuccess(true);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.errors) setFieldErrors(err.errors);
        setFormError(err.message);
      } else {
        setFormError('Nao foi possivel confirmar o código.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bandeira-create-panel">
      <h4>Trocar e-mail</h4>
      <p className="bandeira-size-hint">
        E-mail atual: <strong>{user?.email}</strong>
      </p>

      {step === 'pedir' ? (
        <>
          <label className="auth-field">
            <span>Novo e-mail</span>
            <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} autoComplete="email" />
            {fieldErrors.new_email && <small className="auth-error">{fieldErrors.new_email}</small>}
          </label>

          <label className="auth-field">
            <span>Senha atual</span>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
            {fieldErrors.current_password && <small className="auth-error">{fieldErrors.current_password}</small>}
          </label>

          {formError ? <p className="mold-import-error">{formError}</p> : null}
          {success ? <p className="mold-form-success">E-mail atualizado com sucesso.</p> : null}

          <button type="button" className="mold-save-button" onClick={() => void handleEnviarCodigo()} disabled={saving}>
            {saving ? <Loader2 size={16} className="mold-import-spinner" /> : null}
            Enviar código de confirmação
          </button>
        </>
      ) : (
        <>
          <p className="bandeira-size-hint">
            Enviamos um código de 6 dígitos para <strong>{newEmail}</strong>. Digite-o abaixo para confirmar a troca.
          </p>
          <label className="auth-field">
            <span>Código de confirmação</span>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              style={{ letterSpacing: '6px', textAlign: 'center', fontSize: '18px', fontWeight: 700 }}
            />
            {fieldErrors.code && <small className="auth-error">{fieldErrors.code}</small>}
          </label>

          {formError ? <p className="mold-import-error">{formError}</p> : null}

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button type="button" className="mold-save-button" onClick={() => void handleConfirmar()} disabled={saving}>
              {saving ? <Loader2 size={16} className="mold-import-spinner" /> : null}
              Confirmar novo e-mail
            </button>
            <button
              type="button"
              onClick={() => { setStep('pedir'); setCode(''); setFormError(null); setFieldErrors({}); }}
              disabled={saving}
              style={{ background: '#2d3748', color: '#cbd5e0', border: '1px solid #4a5568', borderRadius: '8px', padding: '10px 16px', fontSize: '14px', cursor: 'pointer' }}
            >
              Voltar
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Configuracoes da conta do usuario (troca de e-mail, notificacoes, senha e exclusao).
 */

export function UserSettingsPage() {
  const { user, token } = useAuth();
  const [currentPassword, setCurrentPassword] = useState(() => sessionStorage.getItem('temp_user_pwd') || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!token) return;
    setFieldErrors({});
    setFormError(null);
    setSuccess(false);

    if (currentPassword.trim() === '') {
      setFieldErrors({ current_password: 'Informe sua senha atual.' });
      return;
    }
    if (newPassword.length < 8) {
      setFieldErrors({ new_password: 'A nova senha precisa ter pelo menos 8 caracteres.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFieldErrors({ confirm_password: 'As senhas nao sao iguais.' });
      return;
    }

    setSaving(true);
    try {
      await api.changePassword({ current_password: currentPassword, new_password: newPassword }, token);
      sessionStorage.setItem('temp_user_pwd', newPassword);
      setCurrentPassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setSuccess(true);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.errors) setFieldErrors(err.errors);
        setFormError(err.message);
      } else {
        setFormError('Nao foi possivel trocar a senha.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bandeira-workspace">
      <div className="bandeira-main-panel">
        <div className="bandeira-panel-header">
          <h2>Configuracoes do Usuario</h2>
          <p>Dados da conta, troca de senha e e-mail.</p>
        </div>

        <div className="bandeira-create-panel">
          <h4>Sua conta</h4>
          <p className="bandeira-size-hint">
            Nome: <strong>{user?.name}</strong> — Email: <strong>{user?.email}</strong>
          </p>
        </div>

        {user && user.role !== 'admin' && (() => {
          const startedRaw = user.access_started_at ?? user.data_pagamento ?? null;
          const expiresRaw = user.access_expires_at ?? null;
          const fmtDt = (iso: string | null | undefined) => {
            if (!iso) return '—';
            const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T'));
            if (Number.isNaN(d.getTime())) return iso;
            return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
          };
          const expTime = expiresRaw ? new Date(expiresRaw.includes('T') ? expiresRaw : expiresRaw.replace(' ', 'T')).getTime() : 0;
          const startTime = startedRaw ? new Date(startedRaw.includes('T') ? startedRaw : startedRaw.replace(' ', 'T')).getTime() : 0;
          const diffMs = expTime - Date.now();
          const active = hasPaidAccess(user);
          const expired = isExpired(user);

          let restanteText = 'Sem assinatura ativa';
          if (active && expTime > 0) {
            const dias = Math.floor(diffMs / 86400000);
            const horas = Math.floor((diffMs % 86400000) / 3600000);
            if (dias >= 1) {
              restanteText = `Falta${dias === 1 ? '' : 'm'} ${dias} ${dias === 1 ? 'dia' : 'dias'}${horas > 0 ? ` e ${horas}h` : ''}`;
            } else {
              restanteText = `Expira em ${Math.max(1, horas)} hora(s)`;
            }
          } else if (expired) {
            restanteText = 'Assinatura expirada';
          }

          let progressPct = 0;
          if (active && expTime > startTime && startTime > 0) {
            const totalSpan = expTime - startTime;
            progressPct = Math.max(0, Math.min(100, Math.round((diffMs / totalSpan) * 100)));
          }

          return (
            <div
              className="bandeira-create-panel"
              style={{
                border: active ? '1px solid rgba(52, 211, 153, 0.38)' : '1px solid rgba(251, 191, 36, 0.4)',
                background: active ? 'rgba(16, 185, 129, 0.06)' : 'rgba(245, 158, 11, 0.06)',
                marginTop: '14px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <h4 style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: 0 }}>
                  <CalendarCheck size={18} color={active ? '#34d399' : '#fbbf24'} /> Minha Assinatura
                </h4>
                <span
                  style={{
                    fontSize: '12px',
                    fontWeight: 800,
                    padding: '4px 10px',
                    borderRadius: '999px',
                    background: active ? 'rgba(16, 185, 129, 0.16)' : 'rgba(245, 158, 11, 0.16)',
                    color: active ? '#6ee7b7' : '#fde68a',
                    border: `1px solid ${active ? 'rgba(52, 211, 153, 0.4)' : 'rgba(251, 191, 36, 0.4)'}`,
                  }}
                >
                  {active ? 'Plano Ativo' : expired ? 'Expirado' : 'Aguardando Pagamento'}
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))',
                  gap: '10px',
                  marginTop: '12px',
                }}
              >
                <div>
                  <span style={{ fontSize: '11.5px', color: '#94a3b8', display: 'block' }}>Plano</span>
                  <strong style={{ color: '#f8fafc' }}>{user.plano_nome ?? 'Nenhum plano ativo'}</strong>
                </div>
                <div>
                  <span style={{ fontSize: '11.5px', color: '#94a3b8', display: 'block' }}>Assinou em</span>
                  <strong style={{ color: '#f8fafc' }}>{fmtDt(startedRaw)}</strong>
                </div>
                <div>
                  <span style={{ fontSize: '11.5px', color: '#94a3b8', display: 'block' }}>Válido até</span>
                  <strong style={{ color: '#f8fafc' }}>{fmtDt(expiresRaw)}</strong>
                </div>
                <div>
                  <span style={{ fontSize: '11.5px', color: '#94a3b8', display: 'block' }}>Tempo restante</span>
                  <strong style={{ color: active ? '#34d399' : '#fbbf24', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                    <Clock size={14} /> {restanteText}
                  </strong>
                </div>
              </div>

              {active && expTime > startTime && startTime > 0 && (
                <div style={{ marginTop: '10px' }}>
                  <div style={{ height: '6px', borderRadius: '999px', background: '#1e293b', overflow: 'hidden' }}>
                    <div style={{ width: `${progressPct}%`, height: '100%', background: 'linear-gradient(90deg, #10b981, #38bdf8)' }} />
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Notificacoes do sistema (push) — pra receber os comunicados/novidades. */}
        <div style={{ margin: '16px 0' }}>
          <PushActivationCard variant="inline" showAppInstall />
        </div>

        <ChangeEmailPanel />

        <div className="bandeira-create-panel">
          <h4>Trocar senha</h4>

          <label className="auth-field">
            <span>Senha atual</span>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
            {fieldErrors.current_password && <small className="auth-error">{fieldErrors.current_password}</small>}
          </label>

          <label className="auth-field">
            <span>Nova senha</span>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
            />
            {fieldErrors.new_password && <small className="auth-error">{fieldErrors.new_password}</small>}
          </label>

          <label className="auth-field">
            <span>Repita a nova senha</span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
            />
            {fieldErrors.confirm_password && <small className="auth-error">{fieldErrors.confirm_password}</small>}
          </label>

          {formError ? <p className="mold-import-error">{formError}</p> : null}
          {success ? <p className="mold-form-success">Senha atualizada com sucesso.</p> : null}

          <button type="button" className="mold-save-button" onClick={() => void handleSave()} disabled={saving}>
            {saving ? <Loader2 size={16} className="mold-import-spinner" /> : null}
            Salvar nova senha
          </button>
        </div>

        {user?.role !== 'admin' ? <DeleteAccountPanel /> : null}
      </div>
    </div>
  );
}
