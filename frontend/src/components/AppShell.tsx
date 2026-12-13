import { useEffect, useState, type ReactNode } from 'react';
import { Bell, CalendarCheck, ChevronDown, CreditCard, Lock, Menu, PanelLeftClose, PanelLeftOpen, Sparkles, X, Smartphone, Play, Minimize2, Maximize2 } from 'lucide-react';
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

export function AppShell({ user, navGroups, activeId, onSelect, onLogout, socialLinks, adminUnreadNotifs = 0, children }: AppShellProps) {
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
      id === 'configuracoes' ||
      id === 'baixar-app'
    ) {
      return false;
    }
    return true;
  };

  // Resumo curto da assinatura do cliente no topo (quando assinou + tempo restante)
  const subChip = (() => {
    if (user.role === 'admin') return null;
    const paid = hasPaidAccess(user);
    const expIso = user.access_expires_at ?? null;
    const startIso = user.access_started_at ?? user.data_pagamento ?? null;
    const fmtShort = (iso: string | null) => {
      if (!iso) return null;
      const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T'));
      if (Number.isNaN(d.getTime())) return null;
      return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
    };
    const startedShort = fmtShort(startIso);
    if (paid && expIso) {
      const expMs = new Date(expIso.includes('T') ? expIso : expIso.replace(' ', 'T')).getTime();
      const diffMs = expMs - Date.now();
      const dias = Math.max(0, Math.ceil(diffMs / 86400000));
      return {
        active: true,
        text: `Falta${dias === 1 ? '' : 'm'} ${dias}d${startedShort ? ` · Assinou ${startedShort}` : ''}`,
        target: 'configuracoes',
      };
    }
    return {
      active: false,
      text: expIso ? 'Assinatura expirada · Renovar' : 'Sem plano ativo · Assinar',
      target: 'solicitar-acesso',
    };
  })();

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
            <span className={`role-badge role-${user.role}`}>
              {user.role === 'admin' ? 'Administrador' : 'Usuário'}
            </span>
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

          {user.role === 'admin' && (
            <button
              type="button"
              onClick={() => handleSelect('admin-notificacoes')}
              title="Ver notificações do sistema (novos clientes, pagamentos, créditos e afiliados)"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 11px',
                borderRadius: 10,
                background: adminUnreadNotifs > 0 ? 'rgba(245, 158, 11, 0.18)' : 'rgba(15, 23, 42, 0.65)',
                border: adminUnreadNotifs > 0 ? '1px solid rgba(251, 191, 36, 0.55)' : '1px solid #263349',
                color: adminUnreadNotifs > 0 ? '#fde68a' : '#cbd5e1',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <Bell size={14} />
              <span>{adminUnreadNotifs > 0 ? `${adminUnreadNotifs} aviso(s)` : 'Avisos'}</span>
            </button>
          )}

          {subChip && (
            <button
              type="button"
              onClick={() => handleSelect(subChip.target)}
              title="Ver detalhes da sua assinatura"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 11px',
                borderRadius: 10,
                background: subChip.active ? 'rgba(16, 185, 129, 0.14)' : 'rgba(245, 158, 11, 0.14)',
                border: `1px solid ${subChip.active ? 'rgba(52, 211, 153, 0.4)' : 'rgba(251, 191, 36, 0.45)'}`,
                color: subChip.active ? '#6ee7b7' : '#fde68a',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <CalendarCheck size={14} />
              <span>{subChip.text}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setLogoModalOpen(true)}
            title="Ver saldo e comprar créditos"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '7px 11px',
              borderRadius: 10,
              background: 'rgba(14, 165, 233, 0.14)',
              border: '1px solid rgba(56, 189, 248, 0.4)',
              color: '#7dd3fc',
              fontSize: '0.78rem',
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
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
