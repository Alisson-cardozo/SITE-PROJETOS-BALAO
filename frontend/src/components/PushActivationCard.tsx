import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Bell, BellRing, Check, Download, HelpCircle, Loader2, Share, Smartphone, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { getPwaInstallState, promptPwaInstall, subscribePwaInstall } from '../lib/pwaInstall';

type PushState = 'checando' | 'nao-suportado' | 'inativo' | 'ativado' | 'negado';

/** Converte a chave pública VAPID (base64url) para o formato do pushManager. */
function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const buffer = new ArrayBuffer(raw.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i += 1) out[i] = raw.charCodeAt(i);
  return out;
}

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

interface Props {
  /** 'floating' = card no canto pra baixar app e ativar notificações; 'inline' = bloco fixo. */
  variant?: 'floating' | 'inline';
  /** Mostra a seção de baixar/instalar o app dentro do card (padrão: true no floating). */
  showAppInstall?: boolean;
  onClose?: () => void;
  /** Chamado quando, no floating, app já está instalado E notificações já ativas. */
  onAlreadyActive?: () => void;
  /** Opcional: abre a página completa "Baixar App". */
  onOpenDownloadPage?: () => void;
}

/**
 * Card unificado para baixar/instalar o app no celular/PC e ativar notificações push
 * (funciona com ou sem login, garantindo pop-up de comunicados no dispositivo).
 */
export function PushActivationCard({
  variant = 'inline',
  showAppInstall,
  onClose,
  onAlreadyActive,
  onOpenDownloadPage,
}: Props) {
  const { user, token } = useAuth();
  const isFloating = variant === 'floating';
  const includeAppInstall = showAppInstall ?? isFloating;

  const pwaState = useSyncExternalStore(subscribePwaInstall, getPwaInstallState, getPwaInstallState);
  const isIos = useMemo(isIosDevice, []);
  const [installingApp, setInstallingApp] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);

  const [state, setState] = useState<PushState>('checando');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        if (!cancelled) setState('nao-suportado');
        return;
      }
      if (Notification.permission === 'denied') {
        if (!cancelled) setState('negado');
        return;
      }
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (cancelled) return;
        if (sub) {
          setState('ativado');
          if (isFloating && pwaState.installed) {
            onAlreadyActive?.();
          }
        } else {
          setState('inativo');
        }
      } catch {
        if (!cancelled) setState('inativo');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isFloating, onAlreadyActive, pwaState.installed]);

  const handleInstallApp = async () => {
    if (pwaState.canPrompt) {
      setInstallingApp(true);
      try {
        await promptPwaInstall();
      } finally {
        setInstallingApp(false);
      }
      return;
    }
    if (onOpenDownloadPage) {
      onOpenDownloadPage();
      return;
    }
    setShowInstallGuide((prev) => !prev);
  };

  const ativar = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        setState('nao-suportado');
        return;
      }
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'negado' : 'inativo');
        setError('Você precisa permitir as notificações no navegador.');
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      const { data } =
        token && user?.role === 'admin'
          ? await api.adminGetVapidPublicKey(token)
          : token
            ? await api.getVapidPublicKey(token)
            : await api.getPublicVapidPublicKey();
      const applicationServerKey = urlBase64ToUint8Array(data.public_key);

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
      }

      const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error('Não foi possível obter os dados da inscrição.');
      }

      const payload = { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } };
      if (token && user?.role === 'admin') {
        await api.adminSubscribePush(payload, token);
      } else if (token) {
        await api.subscribePush(payload, token);
      } else {
        await api.subscribePublicPush(payload);
      }
      setState('ativado');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível ativar as notificações.');
    } finally {
      setBusy(false);
    }
  };

  // Se o floating nao suporta push E o app ja esta instalado, nao ha acao util pendente.
  if (isFloating && state === 'nao-suportado' && pwaState.installed) return null;

  const wrapperStyle: React.CSSProperties = isFloating
    ? {
        position: 'fixed',
        right: '16px',
        bottom: '16px',
        zIndex: 9000,
        width: 'min(365px, calc(100vw - 32px))',
      }
    : { width: '100%' };

  return (
    <div style={wrapperStyle}>
      <div
        style={{
          background: 'rgba(17, 22, 34, 0.96)',
          backdropFilter: isFloating ? 'blur(12px)' : undefined,
          border: '1px solid rgba(56, 189, 248, 0.35)',
          borderRadius: '14px',
          padding: '16px',
          boxShadow: isFloating ? '0 14px 40px rgba(0, 0, 0, 0.55)' : 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: '12px',
          boxSizing: 'border-box',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px' }}>
          <div
            style={{
              background: state === 'ativado' ? 'rgba(72, 187, 120, 0.16)' : 'rgba(56, 189, 248, 0.14)',
              borderRadius: '10px',
              padding: '9px',
              flexShrink: 0,
            }}
          >
            {state === 'ativado' ? <BellRing size={20} color="#48bb78" /> : <Smartphone size={20} color="#38bdf8" />}
          </div>

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <h3 style={{ color: '#f7fafc', fontSize: '15px', fontWeight: 700, margin: 0 }}>
                {includeAppInstall ? 'Baixar App e Notificações' : 'Notificações do sistema'}
              </h3>
              {isFloating && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Minimizar card"
                  title="Minimizar"
                  style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 2, lineHeight: 0 }}
                >
                  <X size={16} />
                </button>
              )}
            </div>

            <p style={{ color: '#94a3b8', fontSize: '12.5px', margin: '4px 0 0', lineHeight: 1.45 }}>
              {includeAppInstall
                ? 'Instale o app no celular e ative os avisos para receber comunicados mesmo sem estar logado.'
                : state === 'ativado'
                  ? 'Tudo certo! Você receberá os comunicados e novidades neste dispositivo mesmo com o app fechado.'
                  : 'Ative para receber comunicados em pop-up no navegador e no aplicativo, mesmo fechado ou sem login.'}
            </p>
          </div>
        </div>

        {/* Bloco 1: Instalar / Baixar App */}
        {includeAppInstall && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              padding: '10px 12px',
              borderRadius: '10px',
              background: 'rgba(15, 23, 42, 0.72)',
              border: '1px solid #243247',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#e2e8f0' }}>Aplicativo para celular</span>
              {pwaState.installed ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '12px', fontWeight: 700, color: '#48bb78' }}>
                  <Check size={14} /> App instalado
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleInstallApp()}
                  disabled={installingApp}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '7px 12px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: installingApp ? 'default' : 'pointer',
                  }}
                >
                  {pwaState.canPrompt ? <Download size={14} /> : <HelpCircle size={14} />}
                  {installingApp
                    ? 'Instalando...'
                    : pwaState.canPrompt
                      ? 'Instalar App'
                      : 'Baixar no celular'}
                </button>
              )}
            </div>

            {showInstallGuide && !pwaState.installed && !pwaState.canPrompt && (
              <div style={{ fontSize: '11.5px', color: '#cbd5e1', lineHeight: 1.45, borderTop: '1px solid #1e293b', paddingTop: '8px' }}>
                {isIos ? (
                  <ol style={{ margin: 0, paddingLeft: '16px' }}>
                    <li>
                      No Safari, toque em <strong>Compartilhar</strong> <Share size={12} style={{ display: 'inline', verticalAlign: 'middle' }} />.
                    </li>
                    <li>
                      Escolha <strong>Adicionar à Tela de Início</strong> e toque em <strong>Adicionar</strong>.
                    </li>
                  </ol>
                ) : (
                  <ol style={{ margin: 0, paddingLeft: '16px' }}>
                    <li>
                      Abra o menu <strong>(⋮)</strong> do Chrome no celular ou clique no ícone de instalar na barra de endereço do PC.
                    </li>
                    <li>
                      Selecione <strong>Instalar aplicativo</strong> / <strong>Adicionar à tela inicial</strong>.
                    </li>
                  </ol>
                )}
              </div>
            )}
          </div>
        )}

        {/* Bloco 2: Ativar Notificações */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: includeAppInstall ? '10px 12px' : 0,
            borderRadius: includeAppInstall ? '10px' : 0,
            background: includeAppInstall ? 'rgba(15, 23, 42, 0.72)' : 'transparent',
            border: includeAppInstall ? '1px solid #243247' : 'none',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
            {includeAppInstall && (
              <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#e2e8f0' }}>Notificações e pop-ups</span>
            )}

            {state === 'ativado' ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', color: '#48bb78', fontSize: '12.5px', fontWeight: 700 }}>
                <Check size={15} /> Notificações ativadas
              </span>
            ) : state === 'nao-suportado' ? (
              <span style={{ fontSize: '11.5px', color: '#94a3b8' }}>
                {isIos ? 'No iPhone, instale o app na Tela de Início para ativar.' : 'Navegador sem suporte a push.'}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => void ativar()}
                disabled={busy || state === 'checando'}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  background: '#0ea5e9',
                  color: '#fff',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '8px 13px',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: busy ? 'default' : 'pointer',
                }}
              >
                {busy ? <Loader2 size={14} className="mold-import-spinner" /> : <Bell size={14} />}
                {state === 'negado' ? 'Tentar liberar notificações' : 'Ativar notificações'}
              </button>
            )}
          </div>

          {state === 'negado' && (
            <small style={{ color: '#fbbf24', fontSize: '11.5px', lineHeight: 1.4 }}>
              As notificações estão bloqueadas no navegador. Libere no ícone de cadeado ao lado do endereço do site e clique novamente.
            </small>
          )}
          {error && <small style={{ color: '#fc8181', fontSize: '11.5px', lineHeight: 1.4 }}>{error}</small>}
        </div>
      </div>
    </div>
  );
}
