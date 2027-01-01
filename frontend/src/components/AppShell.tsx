import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, Bell, CalendarCheck, ChevronDown, CreditCard, LifeBuoy, Lock, Menu, PanelLeftClose, PanelLeftOpen, ShieldAlert, Sparkles, X, Smartphone, Play, Minimize2, Maximize2 } from 'lucide-react';
import { EcoCommitmentBanner, SocialLinksRow } from './EcoCommitmentFooter';
import { LogoCreditsModal, type LogoCreditPackageItem } from './LogoCreditsModal';
import type { NavItem } from '../config/userNavigation';
import type { SystemSettings, User } from '../types';
import { hasPaidAccess } from '../lib/access';
import { api, ApiError } from '../lib/api';

const COLLAPSE_STORAGE_KEY = 'sidebar_collapsed';

interface AppShellProps {
  user: User;
  navGroups: NavItem[][];
  activeId: string;
  onSelect: (id: string) => void;
  onLogout: (options?: { skipServer?: boolean }) => void;
  socialLinks?: SystemSettings | null;
  adminUnreadNotifs?: number;
  adminUnreadSupport?: number;
  adminUnreadSecurity?: number;
  clientUnreadComunicados?: number;
  children: ReactNode;
}

function AppFooter({
  socialLinks,
  onDownloadApp,
}: {
  socialLinks?: SystemSettings | null;
  onDownloadApp: () => void;
}) {
  return (
    <footer className="app-footer">
      <div className="app-footer-top">
        <p className="app-footer-text">
          <Sparkles size={15} className="app-footer-sparkle" />
          Tenha um sistema próprio! <span className="app-footer-cta">Entre em contato</span>
        </p>

        <div className="app-footer-actions">
          <button type="button" className="app-footer-download app-footer-download-glow" onClick={onDownloadApp}>
            <Smartphone size={15} />
            Baixe o App no Celular
          </button>

          <SocialLinksRow socialLinks={socialLinks} />
        </div>
      </div>

      <EcoCommitmentBanner />
    </footer>
  );
}

function findOpenParentId(navGroups: NavItem[][], activeId: string): string | null {
  for (const group of navGroups) {
    for (const item of group) {
      if (item.children?.some((child) => child.id === activeId)) {
        return item.id;
      }
    }
  }
  return null;
}

export function AppShell({ user, navGroups, activeId, onSelect, onLogout, socialLinks, adminUnreadNotifs = 0, adminUnreadSupport = 0, adminUnreadSecurity = 0, clientUnreadComunicados = 0, children }: AppShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1');
  const [openIds, setOpenIds] = useState<Set<string>>(() => {
    const parentId = findOpenParentId(navGroups, activeId);
    return parentId ? new Set([parentId]) : new Set();
  });

  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [tutorialMinimized, setTutorialMinimized] = useState(false);
  const [logoCredits, setLogoCredits] = useState<number>(0);
  const [logoPackages, setLogoPackages] = useState<LogoCreditPackageItem[]>([]);
  const [logoModalOpen, setLogoModalOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [dismissedStageKey, setDismissedStageKey] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const authToken = localStorage.getItem('plotter_token');

  useEffect(() => {
    if (!authToken) return;
    let cancelled = false;
    api
      .getLogoCreditsMe(authToken)
      .then((res) => {
        if (cancelled) return;
        setLogoCredits(res.data.credits);
        setLogoPackages(res.data.packages);
      })
      .catch(() => {});

    const onUpdated = (ev: Event) => {
      const next = (ev as CustomEvent<number>).detail;
      if (typeof next === 'number' && Number.isFinite(next)) {
        setLogoCredits(next);
      }
    };
    window.addEventListener('logo-credits-updated', onUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('logo-credits-updated', onUpdated);
    };
  }, [authToken]);

  useEffect(() => {
    setTutorialOpen(false);
    setTutorialMinimized(false);
  }, [activeId]);

  const activeTutorial = socialLinks?.tutorials?.[activeId];
  const showTutorialButton = activeTutorial && activeTutorial.show && !!activeTutorial.video_url;
  const embedUrl = showTutorialButton ? getYoutubeEmbedUrl(activeTutorial.video_url) : null;

  // Cliente SEM acesso pago vê um botão do YouTube no topo, que leva direto pro
  // canal (admin configura o link em Redes Sociais) — pra ver as funcionalidades.
  const youtubeCta = user && !hasPaidAccess(user) && socialLinks?.youtube ? socialLinks.youtube : null;

  const activeItem = navGroups
    .flatMap((g) => g.flatMap((item) => (item.children?.length ? item.children : [item])))
    .find((item) => item.id === activeId);

  useEffect(() => {
    localStorage.setItem(COLLAPSE_STORAGE_KEY, collapsed ? '1' : '0');
  }, [collapsed]);

  // Periodic session heartbeat to keep user session alive
  useEffect(() => {
    const token = localStorage.getItem('plotter_token');
    if (!token) return;

    const sendHeartbeat = () => {
      api.heartbeat(token).catch((err) => {
        // Só encerra a sessão se o servidor explicitamente rejeitar o token (401/403).
        // Quedas de rede ao reabrir o PWA/celular nunca devem deslogar o usuário.
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          onLogout({ skipServer: true });
        }
      });
    };

    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, 25000);

    return () => clearInterval(interval);
  }, [onLogout]);

  function handleSelect(id: string) {
    onSelect(id);
    setSidebarOpen(false);
    setOpenIds(new Set());
  }

  function toggleGroup(id: string) {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.clear();
        next.add(id);
      }
      return next;
    });
  }

  const isUserLocked = !hasPaidAccess(user);

  const isItemLocked = (id: string) => {
    if (!isUserLocked) return false;
    if (
      id === 'solicitar-acesso' ||
      id === 'prestador-servico' ||
      id === 'seja-afiliado' ||
      id === 'notificacoes' ||
      id === 'suporte' ||
      id === 'configuracoes' ||
      id === 'baixar-app'
    ) {
      return false;
    }
    return true;
  };

  // Resumo completo da assinatura no topo (ao lado do nome) + alerta de renovacao (2 dias e 1 dia)
  const planInfo = (() => {
    if (user.role === 'admin') {
      return {
        isAdmin: true,
        paid: true,
        planoNome: 'Acesso Vitalício (Admin)',
        vencimentoFull: null as string | null,
        startedShort: null as string | null,
        remainingText: 'Validade ilimitada',
        shortChipText: 'Admin · Vitalício',
        tone: 'ok' as 'ok' | 'warn' | 'urgent',
        renewalStage: null as '2d' | '1d' | null,
        expIso: null as string | null,
      };
    }

    const paid = hasPaidAccess(user);
    const expIso = user.access_expires_at ?? null;
    const startIso = user.access_started_at ?? user.data_pagamento ?? null;
    const parseIso = (iso: string | null) => {
      if (!iso) return null;
      const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T'));
      return Number.isNaN(d.getTime()) ? null : d;
    };
    const startedDate = parseIso(startIso);
    const expDate = parseIso(expIso);
    const startedShort = startedDate ? startedDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : null;
    const vencimentoFull = expDate ? expDate.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : null;
    const planoNome = user.plano_nome || (paid ? 'Plano Ativo' : 'Sem plano ativo');

    if (paid && expDate) {
      const diffMs = Math.max(0, expDate.getTime() - nowMs);
      const diasInteiros = Math.floor(diffMs / 86400000);
      const horasRestantes = Math.floor((diffMs % 86400000) / 3600000);
      const ceilDias = Math.max(0, Math.ceil(diffMs / 86400000));

      const remainingText =
        diffMs <= 0
          ? 'Vencido'
          : diasInteiros >= 1
            ? `Falta${diasInteiros === 1 ? '' : 'm'} ${diasInteiros} ${diasInteiros === 1 ? 'dia' : 'dias'}${horasRestantes > 0 ? ` e ${horasRestantes}h` : ''}`
            : `Falta${horasRestantes === 1 ? '' : 'm'} ${Math.max(1, horasRestantes)}h (vence hoje)`;

      const renewalStage: '2d' | '1d' | null =
        diffMs > 0 ? (ceilDias <= 1 ? '1d' : ceilDias === 2 ? '2d' : null) : null;
      const tone: 'ok' | 'warn' | 'urgent' =
        ceilDias <= 1 ? 'urgent' : ceilDias === 2 ? 'warn' : 'ok';

      return {
        isAdmin: false,
        paid: true,
        planoNome,
        vencimentoFull,
        startedShort,
        remainingText,
        shortChipText: `${planoNome} · ${ceilDias}d${startedShort ? ` (${startedShort})` : ''}`,
        tone,
        renewalStage,
        expIso,
      };
    }

    if (paid && !expDate) {
      return {
        isAdmin: false,
        paid: true,
        planoNome,
        vencimentoFull: null,
        startedShort,
        remainingText: 'Validade ilimitada',
        shortChipText: `${planoNome} · Ilimitado`,
        tone: 'ok' as const,
        renewalStage: null as '2d' | '1d' | null,
        expIso: null,
      };
    }

    return {
      isAdmin: false,
      paid: false,
      planoNome,
      vencimentoFull,
      startedShort,
      remainingText: vencimentoFull ? `Vencido em ${vencimentoFull}` : 'Assinar para liberar',
      shortChipText: vencimentoFull ? 'Expirado · Renovar' : 'Sem plano · Assinar',
      tone: 'urgent' as const,
      renewalStage: null as '2d' | '1d' | null,
      expIso,
    };
  })();

  const renewalStorageKey =
    !planInfo.isAdmin && planInfo.renewalStage && planInfo.expIso
      ? `renewal_notice_seen:${user.id}:${planInfo.expIso}:${planInfo.renewalStage}`
      : null;

  const showRenewalModal = (() => {
    if (!renewalStorageKey || activeId === 'solicitar-acesso') return false;
    if (dismissedStageKey === renewalStorageKey) return false;
    try {
      return window.localStorage.getItem(renewalStorageKey) !== '1';
    } catch {
      return true;
    }
  })();

  const dismissRenewalModal = () => {
    if (!renewalStorageKey) return;
    try {
      window.localStorage.setItem(renewalStorageKey, '1');
    } catch {}
    setDismissedStageKey(renewalStorageKey);
  };

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <div className="app-topbar-left">
          <button
            type="button"
            className="menu-toggle"
            aria-label={sidebarOpen ? 'Fechar menu' : 'Abrir menu'}
            onClick={() => setSidebarOpen((open) => !open)}
          >
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div>
            <h1>Olá, {user.name}</h1>
            <div className="topbar-user-meta-row">
              <span className={`role-badge role-${user.role}`}>
                {user.role === 'admin' ? 'Administrador' : 'Usuário'}
              </span>
              <span
                className={`topbar-plan-pill is-${planInfo.tone}${planInfo.isAdmin ? ' is-admin-pill' : ''}`}
                onClick={() => {
                  if (!planInfo.isAdmin) handleSelect('solicitar-acesso');
                }}
                style={{ cursor: planInfo.isAdmin ? 'default' : 'pointer' }}
                title={planInfo.isAdmin ? 'Conta de administrador' : 'Clique para ver plano ou renovar assinatura'}
              >
                <CalendarCheck size={12} />
                <span>
                  Plano: <strong>{planInfo.planoNome}</strong>
                </span>
                {planInfo.vencimentoFull ? (
                  <span>
                    · Vence: <strong>{planInfo.vencimentoFull}</strong>
                  </span>
                ) : null}
                <span>
                  · <strong>{planInfo.remainingText}</strong>
                </span>
              </span>
            </div>
          </div>
        </div>
        <div className="app-topbar-actions">
          {youtubeCta && (
            <a
              href={youtubeCta}
              target="_blank"
              rel="noreferrer"
              className="topbar-youtube-btn"
              title="Veja as funcionalidades no nosso canal do YouTube"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8zM9.5 15.5v-7l6.5 3.5-6.5 3.5z" />
              </svg>
              <span>Ver funcionalidades</span>
            </a>
          )}
          {showTutorialButton && embedUrl && !tutorialOpen && (
            <button
              type="button"
              className="tutorial-pulse-btn"
              onClick={() => setTutorialOpen(true)}
              style={{
                background: 'linear-gradient(135deg, #3182ce 0%, #2b6cb0 100%)',
                color: '#fff',
                border: 'none',
                borderRadius: '10px',
                padding: '10px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                fontWeight: 600,
                fontSize: '13px',
                cursor: 'pointer',
                transition: 'all 0.2s ease-in-out',
                height: '38px',
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.transform = 'translateY(-1px) scale(1.02)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.transform = 'none';
              }}
            >
              <Play size={14} fill="currentColor" />
              <span>Vídeo Tutorial</span>
            </button>
          )}

          {user.role === 'admin' && adminUnreadSecurity > 0 && (
            <button
              type="button"
              className="topbar-chip-btn"
              onClick={() => handleSelect('admin-security-shield')}
              title="Há alertas de segurança pendentes no ALISSON SECURITY SHIELD"
              style={{
                background: 'rgba(220, 38, 38, 0.24)',
                border: '1px solid rgba(248, 113, 113, 0.72)',
                color: '#fecaca',
              }}
            >
              <ShieldAlert size={14} />
              <span>Segurança ({adminUnreadSecurity})</span>
            </button>
          )}

          {user.role === 'admin' && adminUnreadSupport > 0 && (
            <button
              type="button"
              className="topbar-chip-btn"
              onClick={() => handleSelect('admin-suporte')}
              title="Há novos chamados aguardando resposta no Suporte"
              style={{
                background: 'rgba(14, 165, 233, 0.22)',
                border: '1px solid rgba(56, 189, 248, 0.65)',
                color: '#bae6fd',
              }}
            >
              <LifeBuoy size={14} />
              <span>Suporte ({adminUnreadSupport})</span>
            </button>
          )}

          {user.role === 'admin' && (
            <button
              type="button"
              className="topbar-chip-btn"
              onClick={() => handleSelect('admin-notificacoes')}
              title="Ver notificações do sistema (novos clientes, chamados de suporte, pagamentos, créditos e afiliados)"
              style={{
                background: adminUnreadNotifs > 0 ? 'rgba(245, 158, 11, 0.18)' : 'rgba(15, 23, 42, 0.65)',
                border: adminUnreadNotifs > 0 ? '1px solid rgba(251, 191, 36, 0.55)' : '1px solid #263349',
                color: adminUnreadNotifs > 0 ? '#fde68a' : '#cbd5e1',
              }}
            >
              <Bell size={14} />
              <span>{adminUnreadNotifs > 0 ? `${adminUnreadNotifs} aviso(s)` : 'Avisos'}</span>
            </button>
          )}

          {!planInfo.isAdmin && (
            <button
              type="button"
              className="topbar-chip-btn"
              onClick={() => handleSelect('notificacoes')}
              title="Ver todos os comunicados e notificações enviados para você"
              style={{
                background: clientUnreadComunicados > 0 ? 'rgba(56, 189, 248, 0.18)' : 'rgba(15, 23, 42, 0.65)',
                border: clientUnreadComunicados > 0 ? '1px solid rgba(56, 189, 248, 0.55)' : '1px solid #263349',
                color: clientUnreadComunicados > 0 ? '#bae6fd' : '#cbd5e1',
              }}
            >
              <Bell size={14} />
              <span>{clientUnreadComunicados > 0 ? `Notificações (${clientUnreadComunicados})` : 'Notificações'}</span>
            </button>
          )}

          {!planInfo.isAdmin && (
            <button
              type="button"
              className="topbar-chip-btn"
              onClick={() => handleSelect('solicitar-acesso')}
              title="Ver ou renovar sua assinatura"
              style={{
                background: planInfo.tone === 'urgent' ? 'rgba(239, 68, 68, 0.16)' : planInfo.tone === 'warn' ? 'rgba(245, 158, 11, 0.16)' : 'rgba(16, 185, 129, 0.14)',
                border: `1px solid ${planInfo.tone === 'urgent' ? 'rgba(248, 113, 113, 0.5)' : planInfo.tone === 'warn' ? 'rgba(251, 191, 36, 0.5)' : 'rgba(52, 211, 153, 0.4)'}`,
                color: planInfo.tone === 'urgent' ? '#fecaca' : planInfo.tone === 'warn' ? '#fde68a' : '#6ee7b7',
              }}
            >
              <CalendarCheck size={14} />
              <span>{planInfo.shortChipText}</span>
            </button>
          )}

          <button
            type="button"
            className="topbar-chip-btn"
            onClick={() => setLogoModalOpen(true)}
            title="Ver saldo e comprar créditos"
            style={{
              background: 'rgba(14, 165, 233, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              color: '#7dd3fc',
            }}
          >
            <CreditCard size={14} />
            <span>
              Créditos: {logoCredits}
            </span>
          </button>

          <button type="button" className="topbar-logout" onClick={() => onLogout()}>
            Sair
          </button>
        </div>
      </header>

      <div className="app-body">
        {sidebarOpen && <div className="app-sidebar-backdrop" onClick={() => setSidebarOpen(false)} />}

        <aside className={`app-sidebar ${sidebarOpen ? 'open' : ''} ${collapsed ? 'collapsed' : ''}`}>
          {navGroups.map((group, groupIndex) => (
            <nav className="app-nav-group" key={groupIndex}>
              {group.map((item) => {
                const Icon = item.icon;
                const hasChildren = !!item.children?.length;

                if (hasChildren) {
                  const isOpen = openIds.has(item.id);
                  const isActiveParent = item.children!.some((child) => child.id === activeId);

                  return (
                    <div key={item.id} className="app-nav-parent">
                      <button
                        type="button"
                        className={`app-nav-item ${isActiveParent ? 'active-parent' : ''}`}
                        onClick={() => toggleGroup(item.id)}
                        aria-expanded={isOpen}
                        title={item.label}
                      >
                        <Icon size={18} />
                        <span>{item.label}</span>
                        {isItemLocked(item.id) && <Lock size={12} className="app-nav-lock-icon" />}
                        <ChevronDown size={16} className={`app-nav-chevron ${isOpen ? 'open' : ''}`} />
                      </button>

                      {isOpen && (
                        <div className="app-nav-children">
                          {item.children!.map((child) => (
                            <button
                              key={child.id}
                              type="button"
                              className={`app-nav-subitem ${child.id === activeId ? 'active' : ''}`}
                              onClick={() => handleSelect(child.id)}
                            >
                              <span>{child.label}</span>
                              {isItemLocked(child.id) && <Lock size={11} className="app-nav-lock-icon" />}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                }

                const isActive = item.id === activeId;
                const badgeCount =
                  user.role === 'admin' && item.id === 'admin-notificacoes'
                    ? adminUnreadNotifs
                    : user.role === 'admin' && item.id === 'admin-suporte'
                      ? adminUnreadSupport
                      : item.id === 'notificacoes'
                        ? clientUnreadComunicados
                        : 0;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`app-nav-item ${isActive ? 'active' : ''}`}
                    onClick={() => handleSelect(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    title={item.label}
                  >
                    <Icon size={18} />
                    <span>{item.label}</span>
                    {badgeCount > 0 && !collapsed && (
                      <span
                        style={{
                          marginLeft: 'auto',
                          minWidth: 20,
                          height: 20,
                          padding: '0 6px',
                          borderRadius: '999px',
                          background: item.id === 'admin-suporte' || item.id === 'notificacoes' ? '#0284c7' : '#d97706',
                          color: '#fff',
                          fontSize: '11px',
                          fontWeight: 800,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {badgeCount}
                      </span>
                    )}
                    {isItemLocked(item.id) && <Lock size={12} className="app-nav-lock-icon" />}
                  </button>
                );
              })}
            </nav>
          ))}

          <button
            type="button"
            className="sidebar-collapse-toggle"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? 'Expandir menu' : 'Minimizar menu'}
            title={collapsed ? 'Expandir menu' : 'Minimizar menu'}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            {!collapsed && <span>Minimizar</span>}
          </button>
        </aside>

        <main className="app-content">
          {!planInfo.isAdmin && planInfo.renewalStage && activeId !== 'solicitar-acesso' && (
            <div className={`renewal-banner ${planInfo.renewalStage === '1d' ? 'is-urgent' : ''}`}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                <AlertTriangle size={22} color={planInfo.renewalStage === '1d' ? '#f87171' : '#fbbf24'} style={{ flexShrink: 0 }} />
                <div>
                  <strong style={{ display: 'block', color: '#f8fafc', fontSize: '0.94rem' }}>
                    {planInfo.renewalStage === '1d'
                      ? 'Sua assinatura está prestes a vencer (falta 1 dia ou menos)!'
                      : 'Aviso de vencimento: sua assinatura vence em 2 dias!'}
                  </strong>
                  <span style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>
                    Plano ativo: <strong>{planInfo.planoNome}</strong> · Vencimento:{' '}
                    <strong>{planInfo.vencimentoFull}</strong> · <strong>{planInfo.remainingText}</strong>.
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="mold-save-button"
                onClick={() => handleSelect('solicitar-acesso')}
              >
                <CreditCard size={15} />
                Efetuar Pagamento e Renovar
              </button>
            </div>
          )}
          {children}
          <AppFooter socialLinks={socialLinks} onDownloadApp={() => handleSelect('baixar-app')} />
        </main>
      </div>

      {/* Card Flutuante do Vídeo Tutorial */}
      {showTutorialButton && embedUrl && tutorialOpen && (
        <div
          style={{
            position: 'fixed',
            bottom: '80px',
            right: '24px',
            width: '380px',
            maxWidth: 'calc(100vw - 48px)',
            background: '#111622',
            border: '2px solid #3182ce',
            boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7), 0 0 15px rgba(49, 130, 206, 0.2)',
            borderRadius: '12px',
            zIndex: 9999,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            transition: 'all 0.3s ease-in-out',
            height: tutorialMinimized ? '44px' : '294px',
          }}
        >
          {/* Card Header */}
          <div
            style={{
              background: '#182030',
              padding: '10px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: '1px solid #1f293d',
              height: '44px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
              <span style={{ fontSize: '16px', flexShrink: 0 }}>🎥</span>
              <span
                style={{
                  color: '#fff',
                  fontSize: '13px',
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Tutorial: {activeItem?.label}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              {/* Minimize / Maximize */}
              <button
                type="button"
                onClick={() => setTutorialMinimized(!tutorialMinimized)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#718096',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '4px',
                  transition: 'color 0.2s',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = '#fff')}
                onMouseLeave={(e) => (e.currentTarget.style.color = '#718096')}
                title={tutorialMinimized ? 'Maximizar' : 'Minimizar'}
              >
                {tutorialMinimized ? <Maximize2 size={14} /> : <Minimize2 size={14} />}
              </button>

              {/* Close */}
              <button
                type="button"
                onClick={() => setTutorialOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#718096',
                  cursor: 'pointer',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: '4px',
                  transition: 'color 0.2s',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = '#e53e3e')}
                onMouseLeave={(e) => (e.currentTarget.style.color = '#718096')}
                title="Fechar"
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {/* Card Body - Video Player */}
          <div style={{ 
            flex: 1, 
            position: 'relative', 
            background: '#000',
            display: tutorialMinimized ? 'none' : 'block'
          }}>
            <iframe
              width="100%"
              height="246"
              src={embedUrl}
              title="Vídeo Tutorial"
              frameBorder="0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              style={{ border: 'none', display: 'block' }}
            ></iframe>
          </div>
        </div>
      )}

      <LogoCreditsModal
        open={logoModalOpen}
        token={authToken}
        packages={logoPackages}
        currentCredits={logoCredits}
        onClose={() => setLogoModalOpen(false)}
        onCredited={(newBalance) => {
          setLogoCredits(newBalance);
          window.dispatchEvent(new CustomEvent('logo-credits-updated', { detail: newBalance }));
        }}
      />

      {showRenewalModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 130,
            background: 'rgba(2, 6, 23, 0.84)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={dismissRenewalModal}
        >
          <div
            style={{
              width: 'min(470px, 100%)',
              background: '#0f172a',
              border: `1px solid ${planInfo.renewalStage === '1d' ? 'rgba(248, 113, 113, 0.65)' : 'rgba(251, 191, 36, 0.6)'}`,
              borderRadius: 16,
              padding: 22,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              boxShadow: '0 24px 64px rgba(0, 0, 0, 0.72)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <AlertTriangle size={24} color={planInfo.renewalStage === '1d' ? '#f87171' : '#fbbf24'} />
                <div>
                  <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '1.06rem' }}>
                    {planInfo.renewalStage === '1d'
                      ? 'Falta apenas 1 dia para vencer sua assinatura!'
                      : 'Sua assinatura vence em 2 dias!'}
                  </h3>
                  <p style={{ margin: '4px 0 0', color: '#94a3b8', fontSize: '0.82rem' }}>
                    Renove agora via Pix ou Cartão para continuar com acesso sem interrupções.
                  </p>
                </div>
              </div>
              <button type="button" className="mold-import-button" onClick={dismissRenewalModal} aria-label="Fechar aviso">
                <X size={15} />
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))',
                gap: 8,
                padding: 12,
                borderRadius: 12,
                background: '#0b1220',
                border: '1px solid #1e293b',
              }}
            >
              <div>
                <span style={{ display: 'block', fontSize: '0.7rem', color: '#94a3b8' }}>Plano ativo</span>
                <strong style={{ fontSize: '0.86rem', color: '#f8fafc' }}>{planInfo.planoNome}</strong>
              </div>
              <div>
                <span style={{ display: 'block', fontSize: '0.7rem', color: '#94a3b8' }}>Vencimento</span>
                <strong style={{ fontSize: '0.86rem', color: '#f8fafc' }}>{planInfo.vencimentoFull}</strong>
              </div>
              <div>
                <span style={{ display: 'block', fontSize: '0.7rem', color: '#94a3b8' }}>Tempo restante</span>
                <strong style={{ fontSize: '0.86rem', color: planInfo.renewalStage === '1d' ? '#f87171' : '#fbbf24' }}>
                  {planInfo.remainingText}
                </strong>
              </div>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="mold-import-button" onClick={dismissRenewalModal}>
                Lembrar depois
              </button>
              <button
                type="button"
                className="mold-save-button"
                onClick={() => {
                  dismissRenewalModal();
                  handleSelect('solicitar-acesso');
                }}
              >
                <CreditCard size={15} />
                Efetuar Pagamento e Renovar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function getYoutubeEmbedUrl(url: string): string | null {
  if (!url) return null;
  let videoId: string | null = null;
  try {
    const regExp = /^.*(youtu.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=|shorts\/)([^#\&\?]*).*/;
    const match = url.match(regExp);
    if (match && match[2].length === 11) {
      videoId = match[2];
    }
  } catch (e) {
    return null;
  }
  return videoId ? `https://www.youtube.com/embed/${videoId}` : null;
}
