import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { useAuth, ApiError } from '../lib/auth';
import { ArrowRight, ArrowUpRight, Bot, Gift, Menu, Smartphone, Sparkles, X } from 'lucide-react';
import { isStandaloneDisplay } from '../lib/pwaInstall';
import { api } from '../lib/api';
import type {
  AffiliateConfig,
  Comunicado,
  PlanoPublic,
  PublicSystemReviewsData,
  SecurityUserWarning,
  ServiceProviderProfile,
} from '../types';
import { PushActivationCard } from '../components/PushActivationCard';
import { ComunicadoPopupModal } from '../components/ComunicadoPopupModal';
import { SecurityWarningModal } from '../components/SecurityWarningModal';
import { LandingShowcase } from '../components/LandingShowcase';
import { AiHologramSpotlight } from '../components/AiHologramSpotlight';
import type { PublicSocialLinksData } from '../components/EcoCommitmentFooter';
import './LandingPage.css';

type Mode = 'login' | 'register' | 'forgot';

export function LoginPage() {
  const { login, register, confirmRegister } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [requires2fa, setRequires2fa] = useState(false);
  const [confirmPassword, setConfirmPassword] = useState('');
  const [registerStep, setRegisterStep] = useState<'form' | 'verify'>('form');
  const [registerCode, setRegisterCode] = useState('');
  const [registerExpiresAt, setRegisterExpiresAt] = useState<string | null>(null);
  const [registerSecondsLeft, setRegisterSecondsLeft] = useState<number | null>(null);
  const [forgotStep, setForgotStep] = useState<'request' | 'verify'>('request');
  const [resetCode, setResetCode] = useState('');
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // PWA/Notificações corner card + Pop-up de comunicado (mesmo deslogado)
  const [showCornerCard, setShowCornerCard] = useState(() => localStorage.getItem('plotar_pwa_dismissed') !== '1');
  const [cornerHiddenForever, setCornerHiddenForever] = useState(false);
  const [publicComm, setPublicComm] = useState<Pick<Comunicado, 'id' | 'titulo' | 'conteudo'> | null>(null);
  const [publicPlanos, setPublicPlanos] = useState<PlanoPublic[]>([]);
  const [publicProviders, setPublicProviders] = useState<ServiceProviderProfile[]>([]);
  const [publicReviewsData, setPublicReviewsData] = useState<PublicSystemReviewsData | null>(null);
  const [affiliateConfig, setAffiliateConfig] = useState<AffiliateConfig | null>(null);
  const [socialLinks, setSocialLinks] = useState<PublicSocialLinksData | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [visitorWarning, setVisitorWarning] = useState<SecurityUserWarning | null>(null);
  const [ackingVisitorWarning, setAckingVisitorWarning] = useState(false);
  const [referralCode, setReferralCode] = useState<string>(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      const fromUrl = (p.get('ref') || '').trim();
      if (fromUrl) {
        localStorage.setItem('alisson_affiliate_ref', fromUrl);
        return fromUrl;
      }
      return (localStorage.getItem('alisson_affiliate_ref') || '').trim();
    } catch {
      return '';
    }
  });

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const fromUrl = (p.get('ref') || '').trim();
    if (fromUrl) {
      setReferralCode(fromUrl);
      try {
        localStorage.setItem('alisson_affiliate_ref', fromUrl);
      } catch {}
      setMode('register');
    }
  }, []);

  useEffect(() => {
    api.listPublicPlanos()
      .then((res) => {
        setPublicPlanos(res.data);
      })
      .catch(() => {
        // ignore fetch failures on login screen
      });
    api.getPublicSocialLinks()
      .then((res) => {
        setSocialLinks(res.data);
      })
      .catch(() => {});
    api.publicProviders()
      .then((res) => {
        setPublicProviders(res.data);
      })
      .catch(() => {});
    api.publicAffiliateConfig()
      .then((res) => {
        setAffiliateConfig(res.data);
      })
      .catch(() => {});
    api.listPublicSystemReviews()
      .then((res) => {
        setPublicReviewsData(res.data);
      })
      .catch(() => {});

    const checkVisitorWarning = () => {
      api
        .getPendingSecurityWarning(null)
        .then((res) => setVisitorWarning(res.data ?? null))
        .catch(() => {});
    };
    checkVisitorWarning();
    window.addEventListener('security-user-warning-check', checkVisitorWarning);
    return () => {
      window.removeEventListener('security-user-warning-check', checkVisitorWarning);
    };
  }, []);

  const markPublicSeen = useCallback((id: number) => {
    try {
      localStorage.setItem(`seen_public_comm_${id}`, '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const openPublicComunicado = useCallback(async (id: number, fallback?: { titulo?: string; conteudo?: string }) => {
    try {
      const res = await api.getPublicComunicadoById(id);
      if (res.data) {
        setPublicComm(res.data);
        return;
      }
    } catch {
      // fallback abaixo se ja vier no payload do push
    }
    if (fallback?.titulo && fallback?.conteudo) {
      setPublicComm({ id, titulo: fallback.titulo, conteudo: fallback.conteudo });
    }
  }, []);

  useEffect(() => {
    // 1. Abertura direta via notificacao push (/?comunicado=123)
    const params = new URLSearchParams(window.location.search);
    const commParam = Number(params.get('comunicado') || '0');
    if (commParam > 0) {
      void openPublicComunicado(commParam);
    }

    // 2. Se o app esta instalado ou notificacoes ativas, verifica comunicado recente
    const checkLatestIfSubscribed = async () => {
      const notifGranted = typeof Notification !== 'undefined' && Notification.permission === 'granted';
      if (!isStandaloneDisplay() && !notifGranted) return;
      try {
        const res = await api.getPublicLatestComunicado();
        const c = res.data;
        if (c && localStorage.getItem(`seen_public_comm_${c.id}`) !== '1') {
          setPublicComm(c);
        }
      } catch {
        // silencioso
      }
    };

    void checkLatestIfSubscribed();
    const timer = window.setInterval(() => void checkLatestIfSubscribed(), 30000);
    const onFocus = () => void checkLatestIfSubscribed();
    window.addEventListener('focus', onFocus);

    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data as { type?: string; payload?: { data?: Record<string, unknown>; title?: string; body?: string }; data?: Record<string, unknown> } | null;
      if (!msg) return;
      const d = msg.payload?.data ?? msg.data;
      const cid = Number(d?.comunicado_id ?? 0);
      if ((msg.type === 'PUSH_RECEIVED' || msg.type === 'OPEN_COMUNICADO') && cid > 0) {
        void openPublicComunicado(cid, {
          titulo: typeof d?.titulo === 'string' ? d.titulo : msg.payload?.title,
          conteudo: typeof d?.conteudo === 'string' ? d.conteudo : msg.payload?.body,
        });
      }
    };
    navigator.serviceWorker?.addEventListener('message', onSwMessage);

    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, [openPublicComunicado]);

  function handleDismissCornerCard() {
    setShowCornerCard(false);
    localStorage.setItem('plotar_pwa_dismissed', '1');
  }

  function handleClosePublicComunicado() {
    if (publicComm) {
      markPublicSeen(publicComm.id);
    }
    setPublicComm(null);
    const url = new URL(window.location.href);
    if (url.searchParams.has('comunicado')) {
      url.searchParams.delete('comunicado');
      window.history.replaceState({}, '', url.toString());
    }
  }

  function switchMode(nextMode: Mode) {
    setMode(nextMode);
    setFieldErrors({});
    setFormError(null);
    setFormSuccess(null);
    setConfirmPassword('');
    setRegisterStep('form');
    setRegisterCode('');
    setRegisterExpiresAt(null);
    setRegisterSecondsLeft(null);
    if (nextMode === 'forgot') {
      setForgotStep('request');
      setResetCode('');
      setPassword('');
    }
  }

  useEffect(() => {
    if (mode !== 'register' || registerStep !== 'verify' || !registerExpiresAt) {
      setRegisterSecondsLeft(null);
      return;
    }
    const targetMs = new Date(registerExpiresAt.replace(' ', 'T')).getTime();
    if (!Number.isFinite(targetMs)) return;

    const tick = () => {
      const left = Math.max(0, Math.floor((targetMs - Date.now()) / 1000));
      setRegisterSecondsLeft(left);
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [mode, registerStep, registerExpiresAt]);

  async function handleResendRegisterCode() {
    setFormError(null);
    setFormSuccess(null);
    setIsSubmitting(true);
    try {
      const res = await api.resendRegisterCode(email.trim());
      if (res.expires_at) setRegisterExpiresAt(res.expires_at);
      setFormSuccess(res.message ?? 'Novo código enviado para o seu e-mail!');
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 410) {
          setRegisterStep('form');
          setRegisterCode('');
          setRegisterExpiresAt(null);
        }
        setFormError(error.message);
      } else {
        setFormError('Não foi possível reenviar o código agora.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleForgotSendCode() {
    setFieldErrors({});
    setFormError(null);
    setFormSuccess(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setFieldErrors({ email: 'Informe o e-mail da sua conta.' });
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await api.forgotPassword(cleanEmail);
      setForgotStep('verify');
      setFormSuccess(
        res.message ?? 'Se este e-mail estiver cadastrado, enviamos um código de 6 dígitos para redefinir sua senha.'
      );
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.errors) setFieldErrors(error.errors);
        setFormError(error.message);
      } else {
        setFormError('Nao foi possivel enviar o codigo. Tente novamente.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setFormSuccess(null);

    if (mode === 'forgot') {
      if (forgotStep === 'request') {
        await handleForgotSendCode();
        return;
      }
      if (!/^\d{6}$/.test(resetCode.trim())) {
        setFieldErrors({ code: 'Informe o código de 6 dígitos enviado ao seu e-mail.' });
        return;
      }
      if (password.length < 8) {
        setFieldErrors({ password: 'A nova senha precisa ter pelo menos 8 caracteres.' });
        return;
      }
      if (password !== confirmPassword) {
        setFieldErrors({ confirmPassword: 'As senhas não são iguais.' });
        return;
      }
      setIsSubmitting(true);
      try {
        const res = await api.resetPassword({ email: email.trim(), code: resetCode.trim(), password });
        setMode('login');
        setPassword('');
        setConfirmPassword('');
        setResetCode('');
        setForgotStep('request');
        setFormSuccess(res.message ?? 'Senha alterada com sucesso! Entre com a sua nova senha.');
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.errors) setFieldErrors(error.errors);
          setFormError(error.message);
        } else {
          setFormError('Nao foi possivel redefinir a senha. Tente novamente.');
        }
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (mode === 'register' && registerStep === 'verify') {
      if (!/^\d{6}$/.test(registerCode.trim())) {
        setFieldErrors({ registerCode: 'Digite o código de 6 dígitos enviado para o seu e-mail.' });
        return;
      }
      setIsSubmitting(true);
      try {
        await confirmRegister(email.trim(), registerCode.trim(), password);
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.status === 410) {
            setRegisterStep('form');
            setRegisterCode('');
            setRegisterExpiresAt(null);
          }
          setFormError(error.message);
        } else {
          setFormError('Não foi possível validar o código. Tente novamente.');
        }
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (mode === 'register' && password !== confirmPassword) {
      setFieldErrors({ confirmPassword: 'As senhas nao sao iguais.' });
      return;
    }

    if (mode === 'register' && !acceptedTerms) {
      setFieldErrors({ terms: 'Você precisa aceitar o Compromisso com a Segurança e o Meio Ambiente para criar sua conta.' });
      return;
    }

    setIsSubmitting(true);

    try {
      if (mode === 'login') {
        await login(email, password, requires2fa ? totpCode : undefined);
      } else {
        const pending = await register(name, email, password, acceptedTerms, referralCode);
        if (pending && pending.requires_verification) {
          setEmail(pending.email);
          setRegisterExpiresAt(pending.expires_at);
          setRegisterCode('');
          setRegisterStep('verify');
          setFormSuccess(
            pending.message ??
              `Enviamos um código de 6 dígitos para ${pending.email}. Digite abaixo para concluir a criação da sua conta.`
          );
        }
      }
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.data?.requires_2fa === true) {
          setRequires2fa(true);
        }
        if (error.data?.security_warning && typeof error.data.security_warning === 'object') {
          setVisitorWarning(error.data.security_warning as SecurityUserWarning);
        }
        if (error.errors) {
          setFieldErrors(error.errors);
        }
        setFormError(error.message);
      } else {
        setFormError('Nao foi possivel conectar ao servidor. Tente novamente.');
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  function goToAuth(targetMode: Mode) {
    switchMode(targetMode);
    setMobileMenuOpen(false);
    setAuthModalOpen(true);
  }

  function renderAuthCard(inModal = false) {
    return (
      <div className="auth-card" style={inModal ? { margin: 0, width: '100%', maxWidth: '100%' } : undefined}>
        <div className="auth-brand" style={inModal ? { justifyContent: 'space-between', width: '100%' } : undefined}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <img src="/logo-badge.png" alt="Alisson Projetos" className="auth-brand-badge" />
            <div>
              <h1>Acessar Sistema</h1>
              <p>Entre na sua conta ou cadastre-se em segundos.</p>
            </div>
          </div>
          {inModal && (
            <button
              type="button"
              onClick={() => setAuthModalOpen(false)}
              aria-label="Fechar janela de acesso"
              style={{ background: 'rgba(15,23,42,0.8)', border: '1px solid rgba(148,163,184,0.35)', color: '#cbd5e1', borderRadius: '8px', width: '34px', height: '34px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', flexShrink: 0 }}
            >
              <X size={17} />
            </button>
          )}
        </div>

        {mode === 'forgot' ? (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, padding: '8px 10px', borderRadius: 10, background: 'rgba(56, 189, 248, 0.1)', border: '1px solid rgba(56, 189, 248, 0.25)' }}>
            <strong style={{ fontSize: '0.88rem', color: '#7dd3fc' }}>Esqueci minha senha</strong>
            <button
              type="button"
              data-testid="forgot-back-login-btn"
              onClick={() => switchMode('login')}
              style={{ background: 'none', border: 'none', color: '#cbd5e1', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', padding: 0 }}
            >
              ← Voltar para Entrar
            </button>
          </div>
        ) : (
          <div className="auth-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              className={mode === 'login' ? 'active' : ''}
              onClick={() => switchMode('login')}
            >
              Entrar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              className={mode === 'register' ? 'active' : ''}
              onClick={() => switchMode('register')}
            >
              Criar conta
            </button>
          </div>
        )}

        <form className="auth-form" onSubmit={handleSubmit} noValidate>
          {formSuccess && (
            <div style={{ background: 'rgba(16, 185, 129, 0.14)', border: '1px solid rgba(52, 211, 153, 0.4)', color: '#6ee7b7', borderRadius: 9, padding: '8px 11px', fontSize: '0.8rem', fontWeight: 600 }}>
              {formSuccess}
            </div>
          )}
          {mode === 'register' && registerStep === 'verify' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ background: 'rgba(56, 189, 248, 0.1)', border: '1px solid rgba(56, 189, 248, 0.35)', borderRadius: '10px', padding: '12px', fontSize: '12.5px', color: '#e2e8f0', lineHeight: 1.5 }}>
                <strong style={{ color: '#7dd3fc', display: 'block', marginBottom: '4px' }}>
                  Confirme seu e-mail para criar a conta
                </strong>
                Enviamos um código de 6 dígitos para <strong style={{ color: '#fff' }}>{email}</strong>.
                <br />
                <span style={{ color: '#fca5a5', fontWeight: 600 }}>
                  Sua conta só será criada após digitar este código.
                  {registerSecondsLeft !== null && (
                    <>
                      {' '}
                      {registerSecondsLeft > 0
                        ? `Tempo restante: ${String(Math.floor(registerSecondsLeft / 60)).padStart(2, '0')}:${String(registerSecondsLeft % 60).padStart(2, '0')}.`
                        : 'Prazo expirado! Volte e tente novamente.'}
                    </>
                  )}
                </span>
              </div>

              <label className="auth-field">
                <span>Código de 6 dígitos (enviado no e-mail)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoFocus
                  placeholder="000000"
                  value={registerCode}
                  onChange={(event) => setRegisterCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                  style={{ fontSize: '20px', letterSpacing: '6px', textAlign: 'center', fontWeight: 700 }}
                  required
                />
                {fieldErrors.registerCode && <small className="auth-error">{fieldErrors.registerCode}</small>}
              </label>
            </div>
          ) : (
            <>
          {mode === 'register' && referralCode && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', background: 'rgba(16, 185, 129, 0.12)', border: '1px solid rgba(52, 211, 153, 0.35)', color: '#6ee7b7', borderRadius: '9px', padding: '8px 11px', fontSize: '12px', fontWeight: 600 }}>
              <Gift size={15} />
              <span>Indicação de afiliado aplicada: <strong>{referralCode}</strong></span>
            </div>
          )}
          {mode === 'register' && (
            <label className="auth-field">
              <span>Nome completo</span>
              <input
                type="text"
                autoFocus={inModal}
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                required
              />
              {fieldErrors.name && <small className="auth-error">{fieldErrors.name}</small>}
            </label>
          )}

          <label className="auth-field">
            <span>E-mail</span>
            <input
              type="email"
              name="email"
              autoFocus={inModal && mode === 'login'}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete={mode === 'login' ? 'username' : 'email'}
              required
            />
            {fieldErrors.email && <small className="auth-error">{fieldErrors.email}</small>}
          </label>

          {mode === 'forgot' && forgotStep === 'request' && (
            <p style={{ margin: '0 0 4px', fontSize: '0.78rem', color: '#94a3b8', lineHeight: 1.45 }}>
              Digite o e-mail da sua conta. Vamos enviar um código de 6 dígitos para você criar uma nova senha.
            </p>
          )}

          {mode === 'forgot' && forgotStep === 'verify' && (
            <label className="auth-field">
              <span>Código de 6 dígitos (enviado no e-mail)</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                data-testid="forgot-code-input"
                placeholder="000000"
                value={resetCode}
                onChange={(event) => setResetCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                required
              />
              {fieldErrors.code && <small className="auth-error">{fieldErrors.code}</small>}
            </label>
          )}

          {(mode !== 'forgot' || forgotStep === 'verify') && (
            <label className="auth-field">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span>{mode === 'forgot' ? 'Nova senha (mín. 8 caracteres)' : 'Senha'}</span>
                {mode === 'login' && (
                  <button
                    type="button"
                    data-testid="auth-forgot-password-btn"
                    onClick={() => switchMode('forgot')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#7dd3fc',
                      fontSize: '0.76rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0,
                      textDecoration: 'underline',
                    }}
                  >
                    Esqueci minha senha
                  </button>
                )}
              </div>
              <input
                type="password"
                name="password"
                data-testid={mode === 'forgot' ? 'forgot-new-password-input' : undefined}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                required
                minLength={mode !== 'login' ? 8 : undefined}
              />
              {fieldErrors.password && <small className="auth-error">{fieldErrors.password}</small>}
            </label>
          )}

          {mode === 'login' && requires2fa && (
            <label className="auth-field">
              <span>Código 2FA (6 dígitos do autenticador)</span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="000000"
                value={totpCode}
                onChange={(event) => setTotpCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                autoComplete="one-time-code"
                required
              />
            </label>
          )}

          {(mode === 'register' || (mode === 'forgot' && forgotStep === 'verify')) && (
            <label className="auth-field">
              <span>{mode === 'forgot' ? 'Repita a nova senha' : 'Repita a senha'}</span>
              <input
                type="password"
                data-testid={mode === 'forgot' ? 'forgot-confirm-password-input' : undefined}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                required
                minLength={8}
              />
              {fieldErrors.confirmPassword && <small className="auth-error">{fieldErrors.confirmPassword}</small>}
            </label>
          )}

          {mode === 'register' && (
            <div style={{ background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.28)', borderRadius: '10px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                <strong style={{ fontSize: '12px', color: '#6ee7b7', letterSpacing: '0.02em' }}>
                  Termo de Compromisso Ambiental e Segurança
                </strong>
                <button
                  type="button"
                  onClick={() => setTermsOpen((v) => !v)}
                  style={{ background: 'none', border: 'none', color: '#7dd3fc', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}
                >
                  {termsOpen ? 'Ocultar termos' : 'Ler termos completos'}
                </button>
              </div>

              {termsOpen && (
                <div style={{ fontSize: '11.5px', color: '#cbd5e1', lineHeight: 1.5, background: 'rgba(2, 6, 23, 0.55)', borderRadius: '8px', padding: '10px', maxHeight: '150px', overflowY: 'auto', border: '1px solid rgba(148, 163, 184, 0.2)' }}>
                  <p style={{ margin: '0 0 6px', fontWeight: 700, color: '#a7f3d0' }}>
                    ALISSON PROJETOS — COMPROMISSO COM A SEGURANÇA E O MEIO AMBIENTE
                  </p>
                  <p style={{ margin: '0 0 6px' }}>
                    O <strong>ALISSON PROJETOS</strong> apoia e valoriza exclusivamente a cultura do balão ecológico, sem fogo ou dispositivos incendiários, promovendo a arte, a criatividade e a preservação ambiental.
                  </p>
                  <p style={{ margin: '0 0 6px' }}>
                    Não incentivamos práticas que coloquem em risco vidas, propriedades ou a natureza. Ao criar sua conta, você declara estar ciente e de acordo em utilizar a plataforma exclusivamente para fins ecológicos, artísticos e seguros.
                  </p>
                  <p style={{ margin: '0 0 6px' }}>
                    Nosso compromisso está alinhado à <strong>Lei Federal nº 9.605/1998, Art. 42 (Lei de Crimes Ambientais)</strong>, que estabelece penalidades para atividades envolvendo balões que possam provocar incêndios.
                  </p>
                  <p style={{ margin: 0, fontWeight: 700, color: '#6ee7b7' }}>
                    ALISSON PROJETOS — Nossa arte respeita a vida e o meio ambiente.
                  </p>
                </div>
              )}

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', fontSize: '12px', color: '#e2e8f0', lineHeight: 1.45, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => {
                    setAcceptedTerms(e.target.checked);
                    if (e.target.checked) {
                      setFieldErrors((prev) => {
                        if (!prev.terms) return prev;
                        const next = { ...prev };
                        delete next.terms;
                        return next;
                      });
                    }
                  }}
                  style={{ marginTop: '3px', accentColor: '#10b981', flexShrink: 0 }}
                />
                <span>
                  Li e aceito os <strong>Termos de Compromisso com a Segurança e o Meio Ambiente</strong> (cultura exclusivamente ecológica, sem fogo — Lei nº 9.605/1998, Art. 42).
                </span>
              </label>
              {fieldErrors.terms && <small className="auth-error">{fieldErrors.terms}</small>}
            </div>
          )}
            </>
          )}

          {formError && <p className="auth-form-error">{formError}</p>}

          <button
            type="submit"
            className="auth-submit"
            data-testid={mode === 'forgot' ? (forgotStep === 'request' ? 'forgot-send-code-btn' : 'forgot-submit-reset-btn') : undefined}
            disabled={isSubmitting || (mode === 'register' && registerStep === 'verify' && registerSecondsLeft === 0)}
          >
            {isSubmitting
              ? 'Aguarde...'
              : mode === 'login'
                ? 'Entrar'
                : mode === 'register'
                  ? registerStep === 'verify'
                    ? 'Confirmar código e criar conta'
                    : 'Enviar código no e-mail'
                  : forgotStep === 'request'
                    ? 'Enviar código no e-mail'
                    : 'Trocar senha'}
          </button>

          {mode === 'register' && registerStep === 'verify' && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleResendRegisterCode()}
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: '1px solid rgba(148, 163, 184, 0.3)',
                  color: '#cbd5e1',
                  borderRadius: 9,
                  padding: '8px 12px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Reenviar código
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setRegisterStep('form');
                  setRegisterCode('');
                  setRegisterExpiresAt(null);
                  setFormError(null);
                  setFormSuccess(null);
                }}
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: '1px solid rgba(148, 163, 184, 0.3)',
                  color: '#94a3b8',
                  borderRadius: 9,
                  padding: '8px 12px',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Corrigir e-mail / Voltar
              </button>
            </div>
          )}

          {mode === 'forgot' && forgotStep === 'verify' && (
            <button
              type="button"
              data-testid="forgot-resend-btn"
              disabled={isSubmitting}
              onClick={() => void handleForgotSendCode()}
              style={{
                background: 'transparent',
                border: '1px solid rgba(148, 163, 184, 0.3)',
                color: '#cbd5e1',
                borderRadius: 9,
                padding: '8px 12px',
                fontSize: '0.78rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Reenviar código para meu e-mail
            </button>
          )}
        </form>

        {/* Botão chamativo da IA dentro do card de acesso */}
        <a href="/solicitar-molde" className="lp-ai-spotlight-btn auth-molde-cta-v2">
          <span className="lp-ai-btn-left">
            <span className="lp-ai-icon-orb">
              <Bot size={20} />
            </span>
            <span className="lp-ai-btn-copy">
              <span className="lp-ai-tag-row">
                <span className="lp-ai-dot" />
                IA · Comprar Molde Avulso
              </span>
              <strong>Gerar Laudo com a IA</strong>
              <small>Compre só o seu molde sem assinar o sistema</small>
            </span>
          </span>
          <span className="lp-ai-action-pill">
            Abrir IA <ArrowRight size={13} />
          </span>
        </a>
      </div>
    );
  }

  return (
    <div className="lp-page">
      <div className="auth-glow auth-glow-a" aria-hidden="true" />
      <div className="auth-glow auth-glow-b" aria-hidden="true" />
      <div className="auth-glow auth-glow-c" aria-hidden="true" />

      {/* Top Navigation */}
      {visitorWarning && (
        <SecurityWarningModal
          warning={visitorWarning}
          token={null}
          busy={ackingVisitorWarning}
          isLoggedIn={false}
          onAcknowledge={() => {
            const wid = visitorWarning.id;
            setAckingVisitorWarning(true);
            void api
              .ackSecurityWarning(wid, null)
              .then(() => setVisitorWarning(null))
              .catch(() => setVisitorWarning(null))
              .finally(() => setAckingVisitorWarning(false));
          }}
          onAppealSubmitted={(updated) => setVisitorWarning(updated)}
          onCloseBlockedVisitor={() => setVisitorWarning(null)}
        />
      )}
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <a href="#topo" className="lp-brand">
            <img src="/logo-badge.png" alt="Alisson Projetos" />
            <div className="lp-brand-title">
              <strong>Alisson Projetos</strong>
              <span>Sistema Completo em Escala 1:1</span>
            </div>
          </a>

          <nav className="lp-nav-links" aria-label="Navegação da landing page">
            <a href="#ferramentas">Ferramentas</a>
            <a href="#etapas">Todas as Etapas</a>
            <a href="#ia-laudo">IA &amp; Laudo</a>
            {publicPlanos.length > 0 && <a href="#planos">Planos</a>}
            {publicReviewsData && publicReviewsData.reviews.length > 0 && <a href="#avaliacoes">Avaliações</a>}
            <a href="#prestadores">Serviços</a>
            <a href="#afiliados">Seja Afiliado</a>
          </nav>

          <div className="lp-nav-actions">
            <a href="/solicitar-molde" className="lp-nav-ai-pill">
              <Bot size={15} /> IA · Laudo Avulso
            </a>
            <button type="button" className="lp-nav-login-btn" onClick={() => goToAuth('register')}>
              <span>Criar conta</span>
              <span className="lp-circle-arrow" aria-hidden="true">
                <ArrowUpRight size={14} />
              </span>
            </button>
          </div>

          <button
            type="button"
            className="lp-nav-menu-toggle"
            aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
            onClick={() => setMobileMenuOpen((v) => !v)}
          >
            {mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="lp-mobile-drawer">
            <a href="#ferramentas" onClick={() => setMobileMenuOpen(false)}>Ferramentas do Sistema</a>
            <a href="#etapas" onClick={() => setMobileMenuOpen(false)}>Todas as Etapas</a>
            <a href="#ia-laudo" onClick={() => setMobileMenuOpen(false)}>IA e Laudo Técnico</a>
            {publicPlanos.length > 0 && (
              <a href="#planos" onClick={() => setMobileMenuOpen(false)}>Planos</a>
            )}
            {publicReviewsData && publicReviewsData.reviews.length > 0 && (
              <a href="#avaliacoes" onClick={() => setMobileMenuOpen(false)}>Avaliações</a>
            )}
            <a href="#prestadores" onClick={() => setMobileMenuOpen(false)}>Prestação de Serviços</a>
            <a href="#afiliados" onClick={() => setMobileMenuOpen(false)}>Seja Afiliado</a>
            <a href="/solicitar-molde" className="lp-nav-ai-pill" style={{ justifyContent: 'center' }}>
              <Bot size={15} /> Acessar IA · Gerar Laudo
            </a>
            <button type="button" className="lp-nav-login-btn" onClick={() => goToAuth('register')}>
              Criar conta
            </button>
          </div>
        )}
      </header>

      {/* Hero + Acesso */}
      <section id="topo" className="lp-hero">
        <div className="lp-wrap">
          <div className="lp-hero-grid">
            {/* Esquerda: Apresentação + Botão IA + Métricas */}
            <div className="lp-hero-copy">
              <span className="lp-hero-badge">
                <Sparkles size={13} /> O 1º Sistema Mais Completo em Escala Real 1:1
              </span>

              <h1 className="lp-hero-title">
                PROJETOS EM <span>ESCALA 1:1</span> E ESTÚDIO <span>3D</span> DE VERDADE.
              </h1>

              <p className="lp-hero-sub">
                Mais de <strong>500 moldes prontos</strong>, taqueamento, leque riscado, divisória de placas,
                <strong> Golfier (Biscoito &amp; Cesto)</strong>, <strong>lanternagem acesa</strong>, <strong>fitas no bojo</strong>,
                Gaiolas, Pratos e Pipa e Art — com planos flexíveis a partir de 1 dia ou compra de molde avulso com IA.
              </p>

              {/* Holograma animado da IA + pop-ups saindo dela para criar molde sem conta */}
              <AiHologramSpotlight />

              <div className="lp-hero-ctas">
                {publicPlanos.length > 0 ? (
                  <a href="#planos" className="lp-btn-neon">
                    <span>Ver Planos de Acesso</span>
                    <span className="lp-circle-arrow" aria-hidden="true">
                      <ArrowUpRight size={15} />
                    </span>
                  </a>
                ) : (
                  <a href="#ferramentas" className="lp-btn-neon">
                    <span>Explorar Ferramentas</span>
                    <span className="lp-circle-arrow" aria-hidden="true">
                      <ArrowUpRight size={15} />
                    </span>
                  </a>
                )}
                <a href="#destaques" className="lp-btn-ghost">
                  Ver Resultados Reais <ArrowRight size={15} />
                </a>
              </div>

              <div className="lp-nexus-pillars">
                <div className="lp-nexus-pillar">
                  <strong>500+</strong>
                  <span>Moldes oficiais</span>
                </div>
                <span className="lp-nexus-plus" aria-hidden="true">+</span>
                <div className="lp-nexus-pillar">
                  <strong>1:1 REAL</strong>
                  <span>Pronto p/ plotter</span>
                </div>
                <span className="lp-nexus-plus" aria-hidden="true">+</span>
                <div className="lp-nexus-pillar">
                  <strong>3D 360°</strong>
                  <span>Bojo, Fitas &amp; Vídeo</span>
                </div>
                <span className="lp-nexus-plus" aria-hidden="true">+</span>
                <div className="lp-nexus-pillar">
                  <strong>APP PWA</strong>
                  <span>Android, iOS &amp; PC</span>
                </div>
              </div>
            </div>

            {/* Direita: Login / Cadastro */}
            <div id="acesso" className="lp-hero-auth-col">
              {renderAuthCard(false)}
            </div>
          </div>
        </div>
      </section>

      {/* Vitrine Interativa com todas as imagens reais, abas e etapas */}
      <LandingShowcase
        publicPlanos={publicPlanos}
        publicProviders={publicProviders}
        publicReviewsData={publicReviewsData}
        affiliateConfig={affiliateConfig}
        socialLinks={socialLinks}
        onGoRegister={() => goToAuth('register')}
      />

      {/* Card Flutuante no canto: Baixar Aplicativo + Ativar Notificações */}
      {!cornerHiddenForever && (
        showCornerCard ? (
          <PushActivationCard
            variant="floating"
            showAppInstall
            onClose={handleDismissCornerCard}
            onAlreadyActive={() => setCornerHiddenForever(true)}
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              localStorage.removeItem('plotar_pwa_dismissed');
              setShowCornerCard(true);
            }}
            style={{
              position: 'fixed',
              right: '16px',
              bottom: '16px',
              zIndex: 9000,
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '10px 14px',
              borderRadius: '999px',
              border: '1px solid rgba(56, 189, 248, 0.45)',
              background: 'rgba(15, 23, 42, 0.94)',
              color: '#e0f2fe',
              fontSize: '12.5px',
              fontWeight: 700,
              cursor: 'pointer',
              boxShadow: '0 10px 25px rgba(0, 0, 0, 0.45)',
            }}
          >
            <Smartphone size={15} color="#38bdf8" />
            Baixar App e Notificações
          </button>
        )
      )}

      {/* Modal de Acesso ao clicar em Entrar / Criar conta */}
      {authModalOpen && (
        <div
          onClick={() => setAuthModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9500,
            background: 'rgba(2, 6, 23, 0.82)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            overflowY: 'auto',
          }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '450px' }}>
            {renderAuthCard(true)}
          </div>
        </div>
      )}

      {/* Pop-up de Comunicado mesmo quando o cliente ainda não fez login */}
      {publicComm && <ComunicadoPopupModal comunicado={publicComm} onClose={handleClosePublicComunicado} />}
    </div>
  );
}
