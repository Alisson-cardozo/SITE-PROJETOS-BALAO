import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { LifeBuoy, ShieldAlert, Smartphone, X } from 'lucide-react';
import { AppShell } from '../components/AppShell';
import { SectionPlaceholder } from '../components/SectionPlaceholder';
import { PushActivationCard } from '../components/PushActivationCard';
import { ComunicadoPopupModal } from '../components/ComunicadoPopupModal';
import { ReviewPromptModal } from '../components/ReviewPromptModal';
import { SecurityWarningModal } from '../components/SecurityWarningModal';
import {
  accountNavItems,
  filterHiddenNavItems,
  flattenNavItems,
  isNavItemHidden,
  mainNavItems,
  normalizePlanAbas,
  PLANO_ABA_GROUP_BY_NAV_ID,
  solicitarAcessoNavItem,
  type NavItem,
} from '../config/userNavigation';
import { api } from '../lib/api';
import { hasPaidAccess } from '../lib/access';
import { useAuth } from '../lib/auth';
import { loadActiveWizardSession, saveActiveWizardSession } from '../lib/lequeAutoSave';
import { startPassiveSecuritySensor } from '../lib/securitySensor';
import type { LanternaProject, Notificacao, SecurityUserWarning, SystemSettings, Comunicado } from '../types';
import type { GomoWizardInitialConfig } from './GomoWizardWorkspace';
// Tela de planos fica "eager" — e o que o cliente SEM plano ve (caso mais
// comum), entao nao vale a pena separar num pedaco a parte.
import { SolicitarAcessoPage } from './SolicitarAcessoPage';

// CODE SPLITTING: cada ferramenta vira um ARQUIVO JS separado, baixado SO
// quando o cliente abre a aba. Cliente sem o plano nunca abre -> nunca baixa o
// codigo daquela ferramenta. O 3D (Three.js), que e o maior, sai do pacote
// principal.
const ArtePipaWorkspace = lazy(() => import('./ArtePipaWorkspace').then((m) => ({ default: m.ArtePipaWorkspace })));
const BaixarAppPage = lazy(() => import('./BaixarAppPage').then((m) => ({ default: m.BaixarAppPage })));
const BalaoProjetoWorkspace = lazy(() => import('./BalaoProjetoWorkspace').then((m) => ({ default: m.BalaoProjetoWorkspace })));
const BandeiraWorkspace = lazy(() => import('./BandeiraWorkspace').then((m) => ({ default: m.BandeiraWorkspace })));
const BiscoitoGolfierWorkspace = lazy(() => import('./BiscoitoGolfierWorkspace').then((m) => ({ default: m.BiscoitoGolfierWorkspace })));
const GomoWizardWorkspace = lazy(() => import('./GomoWizardWorkspace').then((m) => ({ default: m.GomoWizardWorkspace })));
const GaiolasPratosWorkspace = lazy(() => import('./GaiolasPratosWorkspace').then((m) => ({ default: m.GaiolasPratosWorkspace })));
const LanternagemBojoWorkspace = lazy(() => import('./LanternagemBojoWorkspace').then((m) => ({ default: m.LanternagemBojoWorkspace })));
const LanternagemProjectGallery = lazy(() => import('./LanternagemProjectGallery').then((m) => ({ default: m.LanternagemProjectGallery })));
const LogoCreditsPage = lazy(() => import('./LogoCreditsPage').then((m) => ({ default: m.LogoCreditsPage })));
const Modelo3DWorkspace = lazy(() => import('./Modelo3DWorkspace').then((m) => ({ default: m.Modelo3DWorkspace })));
const MoldGallery = lazy(() => import('./MoldGallery').then((m) => ({ default: m.MoldGallery })));
const MoldTableForm = lazy(() => import('./MoldTableForm').then((m) => ({ default: m.MoldTableForm })));
const PainelWorkspace = lazy(() => import('./PainelWorkspace').then((m) => ({ default: m.PainelWorkspace })));
const PrestadorServicoPage = lazy(() => import('./PrestadorServicoPage').then((m) => ({ default: m.PrestadorServicoPage })));
const ReduzirImagemPage = lazy(() => import('./ReduzirImagemPage').then((m) => ({ default: m.ReduzirImagemPage })));
const SejaAfiliadoPage = lazy(() => import('./SejaAfiliadoPage').then((m) => ({ default: m.SejaAfiliadoPage })));
const ClientNotificacoesPage = lazy(() => import('./ClientNotificacoesPage').then((m) => ({ default: m.ClientNotificacoesPage })));
const SuportePage = lazy(() => import('./SuportePage').then((m) => ({ default: m.SuportePage })));
const TutoriaisPage = lazy(() => import('./TutoriaisPage').then((m) => ({ default: m.TutoriaisPage })));
const AvaliarSistemaPage = lazy(() => import('./AvaliarSistemaPage').then((m) => ({ default: m.AvaliarSistemaPage })));
const UserSettingsPage = lazy(() => import('./UserSettingsPage').then((m) => ({ default: m.UserSettingsPage })));

/** Ultima aba visitada (ver useState de activeId) -- so a aba em si, nao o
 * projeto especifico que estava aberto (ex: "Modificar" um molde nao
 * reabre sozinho depois de um F5). */
const LAST_TAB_STORAGE_KEY = 'sistema-novo:user-area:last-tab';



interface UserAreaProps {
  /** Grupos de navegacao extras (ex: "Usuarios" no menu do admin), somados aos padroes. */
  extraNavGroups?: NavItem[][];
  /** Rotas extras — recebe o activeId e devolve o conteudo, ou null se nao for dela. */
  extraRoutes?: (activeId: string, navigateTo: (id: string) => void) => ReactNode | null;
}

export function UserArea({ extraNavGroups = [], extraRoutes }: UserAreaProps) {
  const { user, token, logout } = useAuth();
  const [systemSettings, setSystemSettings] = useState<SystemSettings | null>(null);
  const [pendingComm, setPendingComm] = useState<Comunicado | null>(null);
  const [clientUnreadComunicados, setClientUnreadComunicados] = useState<number>(0);
  const [showReviewPrompt, setShowReviewPrompt] = useState(false);
  const [adminUnreadNotifs, setAdminUnreadNotifs] = useState<number>(0);
  const [adminUnreadSupport, setAdminUnreadSupport] = useState<number>(0);
  const [adminUnreadSecurity, setAdminUnreadSecurity] = useState<number>(0);
  const [supportAlertNotif, setSupportAlertNotif] = useState<Notificacao | null>(null);
  const [dismissedSupportIds, setDismissedSupportIds] = useState<number[]>([]);
  const [securityAlertNotif, setSecurityAlertNotif] = useState<Notificacao | null>(null);
  const [dismissedSecurityIds, setDismissedSecurityIds] = useState<number[]>([]);
  const [userSecurityWarning, setUserSecurityWarning] = useState<SecurityUserWarning | null>(null);
  const [ackingWarning, setAckingWarning] = useState(false);

  // Card flutuante "Baixar App & Ativar Notificações" — visivel pra quem ainda nao
  // instalou o app ou nao ativou push. Pode ser minimizado para um atalho discreto no canto.
  const [pushCardVisible, setPushCardVisible] = useState(
    () => typeof window !== 'undefined' && window.localStorage.getItem('push_card_dismissed') !== '1'
  );
  const [cornerFullySatisfied, setCornerFullySatisfied] = useState(false);
  const dismissPushCard = useCallback(() => {
    window.localStorage.setItem('push_card_dismissed', '1');
    setPushCardVisible(false);
  }, []);
  const reopenPushCard = useCallback(() => {
    window.localStorage.removeItem('push_card_dismissed');
    setPushCardVisible(true);
  }, []);
  const hidePushCard = useCallback(() => {
    setPushCardVisible(false);
    setCornerFullySatisfied(true);
  }, []);

  // Pop-up diario de avaliacao: aparece 1x por dia ate o cliente avaliar (nunca para admin)
  useEffect(() => {
    if (!token || !user || user.role === 'admin') {
      setShowReviewPrompt(false);
      return;
    }
    const todayKey = new Date().toISOString().slice(0, 10);
    const storageKey = `alisson_review_popup_day_${user.id}`;
    try {
      if (window.localStorage.getItem(storageKey) === todayKey) {
        return;
      }
    } catch {
      // ignore storage errors
    }

    let cancelled = false;
    api
      .getMySystemReview(token)
      .then((res) => {
        if (cancelled) return;
        if (!res.data) {
          setShowReviewPrompt(true);
        }
      })
      .catch(() => {});

    const onSubmitted = () => setShowReviewPrompt(false);
    window.addEventListener('user-review-submitted', onSubmitted);
    return () => {
      cancelled = true;
      window.removeEventListener('user-review-submitted', onSubmitted);
    };
  }, [token, user]);

  const dismissReviewPromptToday = useCallback(() => {
    setShowReviewPrompt(false);
    if (!user) return;
    try {
      const todayKey = new Date().toISOString().slice(0, 10);
      window.localStorage.setItem(`alisson_review_popup_day_${user.id}`, todayKey);
    } catch {
      // ignore storage errors
    }
  }, [user]);

  // Ao logar, vincula automaticamente qualquer subscription push ja ativa no navegador ao user_id atual
  useEffect(() => {
    if (!token || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (!sub) return;
        const json = sub.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
        if (json.endpoint && json.keys?.p256dh && json.keys?.auth) {
          void api
            .subscribePush({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } }, token)
            .catch(() => {});
        }
      })
      .catch(() => {});
  }, [token]);

  useEffect(() => {
    if (!token) return;
    api
      .getSystemSettings(token)
      .then((response) => setSystemSettings(response.data))
      .catch(() => {
        // silencioso -- rodape/ocultar abas sao cosmeticos, nao pode travar o app se falhar
      });

    const loadPendingComunicado = () => {
      api
        .getPendingComunicado(token)
        .then((res) => {
          if (typeof res.unread_count === 'number') {
            setClientUnreadComunicados(res.unread_count);
          }
          if (res.data) {
            setPendingComm(res.data);
          }
        })
        .catch(() => {});
    };

    // Se abriu direto de uma notificacao push (/?comunicado=ID), busca/exibe tambem
    const params = new URLSearchParams(window.location.search);
    const commIdParam = Number(params.get('comunicado') || '0');
    if (commIdParam > 0) {
      api
        .getPublicComunicadoById(commIdParam)
        .then((res) => {
          if (res.data) setPendingComm(res.data);
        })
        .catch(() => {});
    }

    loadPendingComunicado();
    const pollId = window.setInterval(loadPendingComunicado, 30000);
    const onFocus = () => loadPendingComunicado();
    const onClientNotifsUpdated = () => loadPendingComunicado();
    window.addEventListener('focus', onFocus);
    window.addEventListener('client-notifs-updated', onClientNotifsUpdated);

    const onSwMessage = (event: MessageEvent) => {
      const msg = event.data as { type?: string; payload?: { data?: Record<string, unknown>; title?: string; body?: string }; data?: Record<string, unknown> } | null;
      if (!msg) return;
      if (msg.type === 'PUSH_RECEIVED' || msg.type === 'OPEN_COMUNICADO') {
        loadPendingComunicado();
        const d = msg.payload?.data ?? msg.data;
        const cid = Number(d?.comunicado_id ?? 0);
        if (cid > 0 && typeof d?.titulo === 'string' && typeof d?.conteudo === 'string') {
          setPendingComm({
            id: cid,
            titulo: d.titulo,
            conteudo: d.conteudo,
            cupom_codigo: typeof d?.cupom_codigo === 'string' ? d.cupom_codigo : null,
            cupom_percentual: typeof d?.cupom_percentual === 'number' ? d.cupom_percentual : null,
            cupom_valido_ate: typeof d?.cupom_valido_ate === 'string' ? d.cupom_valido_ate : null,
            created_at: new Date().toISOString(),
          });
        }
      }
    };
    navigator.serviceWorker?.addEventListener('message', onSwMessage);

    return () => {
      window.clearInterval(pollId);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('client-notifs-updated', onClientNotifsUpdated);
      navigator.serviceWorker?.removeEventListener('message', onSwMessage);
    };
  }, [token]);

  const handleCloseComunicado = async () => {
    const url = new URL(window.location.href);
    if (url.searchParams.has('comunicado')) {
      url.searchParams.delete('comunicado');
      window.history.replaceState({}, '', url.toString());
    }
    if (!pendingComm || !token) {
      setPendingComm(null);
      return;
    }
    try {
      await api.markComunicadoAsRead(pendingComm.id, token, true);
      setPendingComm(null);
      setClientUnreadComunicados((prev) => Math.max(0, prev - 1));
      window.dispatchEvent(new CustomEvent('client-notifs-updated'));
    } catch {
      setPendingComm(null);
    }
  };

  const hiddenIds = useMemo(() => new Set(systemSettings?.hidden_nav_items ?? []), [systemSettings]);

  // Cadastro novo sem plano pago ativo: so pode usar "Solicitar Acesso" e
  // "Configuracoes do Usuario" -- todo o resto do menu some ate ele pagar.
  // Admin nunca fica bloqueado (ver hasPaidAccess). Independente da aba
  // escondida pelo admin (hiddenIds/isNavItemHidden), que e um mecanismo
  // cosmetico separado.
  const locked = user !== null && !hasPaidAccess(user);

  // Aba oculta some pra todo mundo, admin incluso — "Usuarios"/"Redes Sociais"/
  // "Abas" ficam de fora dessa lista (sao um grupo de nav a parte, sempre
  // visivel), entao o admin nunca perde acesso a tela que desfaz o ocultar.
  // Esconder e por FOLHA (ex.: so "Galeria de Moldes", nao o grupo "Moldes"
  // inteiro) — filterHiddenNavItems tira as folhas escondidas e some com o
  // grupo sozinho se todas as folhas dele sumirem.
  const visibleMainNavItems = useMemo(() => filterHiddenNavItems(mainNavItems, hiddenIds), [hiddenIds]);
  const visibleAccountNavItems = useMemo(() => filterHiddenNavItems(accountNavItems, hiddenIds), [hiddenIds]);

  const navGroups = useMemo(
    () => {
      // Sem plano pago: menu mostra "Solicitar Acesso" + "Seja um prestador de servico" + "Seja Afiliado" + "Notificacoes" + "Suporte" + conta.
      if (locked) {
        const freeTabs = visibleMainNavItems.filter(
          (item) =>
            item.id === 'prestador-servico' ||
            item.id === 'seja-afiliado' ||
            item.id === 'notificacoes' ||
            item.id === 'tutoriais' ||
            item.id === 'suporte' ||
            item.id === 'avaliar-sistema'
        );
        const unlockedGroup = [solicitarAcessoNavItem, ...freeTabs];
        return [unlockedGroup, visibleAccountNavItems];
      }
      // Com plano: mostra SO as abas que o plano do usuario libera (allowed_abas).
      // As que o plano nao inclui somem do menu (nao aparecem mais com cadeado).
      // Admin (allowed_abas === null) ve tudo.
      const normalizedAllowed = user?.allowed_abas ? normalizePlanAbas(user.allowed_abas) : null;
      const keepByPlano = (id: string): boolean => {
        if (!user || user.role === 'admin' || !normalizedAllowed) return true;
        const group = PLANO_ABA_GROUP_BY_NAV_ID[id];
        if (!group) return true; // configuracoes etc — sempre visivel
        return normalizedAllowed.includes(group);
      };
      const planoMainNavItems = visibleMainNavItems
        .filter((item) => (item.children ? true : keepByPlano(item.id)))
        .map((item) =>
          item.children ? { ...item, children: item.children.filter((child) => keepByPlano(child.id)) } : item
        )
        .filter((item) => !item.children || item.children.length > 0);
      return [planoMainNavItems, visibleAccountNavItems, ...extraNavGroups];
    },
    [locked, visibleMainNavItems, visibleAccountNavItems, extraNavGroups, user]
  );
  const selectableItems = useMemo(() => navGroups.flatMap((group) => flattenNavItems(group)), [navGroups]);
  const selectableTabIdSet = useMemo(() => new Set(selectableItems.map((item) => item.id)), [selectableItems]);

  /** Uma aba escondida some do menu E de qualquer atalho que pule direto pra
   * ela (ex: "Plotar Risco" na galeria) — vale pra todo mundo, admin incluso. */
  const canUse = (id: string) => !isNavItemHidden(id, hiddenIds);

  /**
   * O plano do usuario nao inclui essa aba? `allowed_abas === null` (admin,
   * ou plano que libera tudo) nunca bloqueia aqui — so entra em jogo quando
   * o usuario JA tem acesso pago (nao confundir com `locked`, que e "nao
   * pagou nada ainda"). Ids fora de PLANO_ABA_GROUP_BY_NAV_ID (configuracoes,
   * solicitar-acesso) nunca ficam bloqueados por plano.
   */
  const isBlockedByPlano = (id: string) => {
    if (!user || user.role === 'admin' || !user.allowed_abas) return false;
    const group = PLANO_ABA_GROUP_BY_NAV_ID[id];
    if (!group) return false;
    return !normalizePlanAbas(user.allowed_abas).includes(group);
  };

  // Lembra a ultima aba visitada -- atualizar a pagina (F5) tem que manter o
  // usuario onde ele estava, nao voltar pra "Galeria de Moldes" (1o item).
  const [activeId, setActiveId] = useState(() => {
    try {
      const saved = window.localStorage.getItem(LAST_TAB_STORAGE_KEY);
      if (saved && selectableItems.some((item) => item.id === saved)) {
        return saved;
      }
    } catch {
      // localStorage indisponivel (modo privado etc) -- comeca na 1a aba
    }
    return selectableItems[0].id;
  });

  /** Imagem ja reduzida em "Reduzir Imagem HD", a caminho da aba Bandeira ou
   * Painel (botao "Usar na aba X") — entregue via prop pra ferramenta destino
   * assim que ela monta, depois zerada (ver onInitialFileConsumed). */
  const [imageHandoff, setImageHandoff] = useState<File | null>(null);
  const handleUseReducedImage = useCallback((imageFile: File, target: 'bandeiras' | 'painel-letreiros') => {
    setImageHandoff(imageFile);
    setActiveId(target);
  }, []);

  const [editingMoldId, setEditingMoldId] = useState<number | null>(() => {
    try {
      const saved = window.localStorage.getItem('sistema-novo:user-area:editing-mold-id');
      return saved ? Number(saved) : null;
    } catch {
      return null;
    }
  });

  const [lanternaProjectId, setLanternaProjectId] = useState<number | null>(() => {
    try {
      const saved = window.localStorage.getItem('sistema-novo:user-area:lanterna-project-id');
      return saved ? Number(saved) : null;
    } catch {
      return null;
    }
  });

  const [gomoWizardConfig, setGomoWizardConfig] = useState<GomoWizardInitialConfig | null>(() => {
    const saved = loadActiveWizardSession<GomoWizardInitialConfig>();
    if (saved && saved.tabId === activeId) {
      return saved.config;
    }
    return null;
  });

  useEffect(() => {
    if (gomoWizardConfig && (activeId === 'plotter-tacos' || activeId === 'plotter-riscado' || activeId === 'moldes-tabela')) {
      saveActiveWizardSession({ tabId: activeId, config: gomoWizardConfig });
    } else if (!gomoWizardConfig) {
      saveActiveWizardSession(null);
    }
  }, [gomoWizardConfig, activeId]);
  const [initial3dMoldKey, setInitial3dMoldKey] = useState<string | null>(null);
  const [initialFogosSelection, setInitialFogosSelection] = useState<{ id: number; tipo: 'prato' | 'gaiola' | 'biscoito' } | null>(null);
  const [initialCupomCode, setInitialCupomCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const c = new URLSearchParams(window.location.search).get('cupom');
    return c ? c.trim().toUpperCase() : null;
  });

  // Se o cliente abriu o sistema por um link de e-mail com ?cupom=CODIGO, vai direto pra tela de planos
  useEffect(() => {
    if (!initialCupomCode) return;
    setActiveId('solicitar-acesso');
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('cupom')) {
        url.searchParams.delete('cupom');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignora
    }
  }, [initialCupomCode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LAST_TAB_STORAGE_KEY, activeId);
    } catch {
      // ignora se localStorage nao gravar (modo privado etc)
    }
  }, [activeId]);

  // Se a aba ativa nao existe mais no menu (ex: ficou sem plano -> so sobra
  // "Solicitar Acesso"; ou o plano nao inclui a aba salva) manda pra 1a aba
  // disponivel.
  useEffect(() => {
    if (activeId !== 'solicitar-acesso' && !selectableItems.some((item) => item.id === activeId)) {
      setActiveId(selectableItems[0].id);
    }
  }, [selectableItems, activeId]);

  useEffect(() => {
    try {
      if (editingMoldId !== null) {
        window.localStorage.setItem('sistema-novo:user-area:editing-mold-id', String(editingMoldId));
      } else {
        window.localStorage.removeItem('sistema-novo:user-area:editing-mold-id');
      }
    } catch {}
  }, [editingMoldId]);

  useEffect(() => {
    try {
      if (lanternaProjectId !== null) {
        window.localStorage.setItem('sistema-novo:user-area:lanterna-project-id', String(lanternaProjectId));
      } else {
        window.localStorage.removeItem('sistema-novo:user-area:lanterna-project-id');
      }
    } catch {}
  }, [lanternaProjectId]);

  // Reporta pro admin qual aba/ferramenta o cliente esta usando agora.
  // Manda ao trocar de aba e a cada 40s pra manter o "online" fresco.
  useEffect(() => {
    if (!token || user?.role === 'admin') return;
    const current = selectableItems.find((item) => item.id === activeId) ?? selectableItems[0];
    const label = current?.label;
    if (!label) return;
    const report = () => {
      void api.reportActivity(label, token).catch(() => {});
    };
    report();
    const id = window.setInterval(report, 40000);
    return () => window.clearInterval(id);
  }, [token, activeId, selectableItems, user?.role]);

  if (!user) {
    return null;
  }

  const activeItem = selectableItems.find((item) => item.id === activeId) ?? selectableItems[0];

  function handleSelect(id: string) {
    // Navegacao pelo menu sempre abre a secao limpa; edicao so via botao "Modificar".
    setEditingMoldId(null);
    setGomoWizardConfig(null);
    if (id !== 'acabamento-lanternagem-bojo') {
      setLanternaProjectId(null);
    }
    setActiveId(id);
  }

  function handleOpenLanternaProject(project: LanternaProject) {
    setLanternaProjectId(project.id);
    setActiveId('acabamento-lanternagem-bojo');
  }

  function handleMoldSaved() {
    setEditingMoldId(null);
    setActiveId('moldes-galeria');
  }

  function handleCancelEdit() {
    setEditingMoldId(null);
    setActiveId('moldes-galeria');
  }

  const extraContent = extraRoutes?.(activeId, handleSelect) ?? null;

  // Rede de seguranca: se o activeId atual corresponde a uma aba escondida
  // (chegou ali por algum atalho que a gente deixou passar), mostra o
  // placeholder generico em vez do conteudo de verdade.
  const blocked = !canUse(activeId);
  // Trava por 2 motivos possiveis: nao pagou plano nenhum ainda (`locked`),
  // ou ja paga mas o PLANO especifico dele nao inclui essa aba
  // (`isBlockedByPlano`) — os dois casos reaproveitam a mesma tela de
  // "Solicitar Acesso" com o aviso de aba bloqueada.
  const isLockedTab =
    activeId !== 'solicitar-acesso' &&
    activeId !== 'prestador-servico' &&
    activeId !== 'seja-afiliado' &&
    activeId !== 'notificacoes' &&
    activeId !== 'suporte' &&
    activeId !== 'configuracoes' &&
    activeId !== 'baixar-app' &&
    (locked || isBlockedByPlano(activeId));

  // Sensor passivo de segurança (LGPD-safe: nunca bloqueia, pré-carrega rastreio de PDF 1:1)
  useEffect(() => {
    return startPassiveSecuritySensor(token, user?.role === 'admin');
  }, [token, user?.role]);

  // Avisos progressivos na tela do usuário (sistema 3 alertas + bloqueio automático no 3º)
  useEffect(() => {
    if (!token || !user || user.role === 'admin') {
      setUserSecurityWarning(null);
      return;
    }
    const checkWarning = () => {
      api
        .getPendingSecurityWarning(token)
        .then((res) => {
          setUserSecurityWarning(res.data ?? null);
        })
        .catch(() => {});
    };
    checkWarning();
    const timer = window.setInterval(checkWarning, 15000);
    window.addEventListener('focus', checkWarning);
    window.addEventListener('security-user-warning-check', checkWarning);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', checkWarning);
      window.removeEventListener('security-user-warning-check', checkWarning);
    };
  }, [token, user]);

  useEffect(() => {
    if (!token || user?.role !== 'admin') {
      setAdminUnreadNotifs(0);
      setAdminUnreadSupport(0);
      setAdminUnreadSecurity(0);
      setSupportAlertNotif(null);
      setSecurityAlertNotif(null);
      return;
    }
    const fetchPending = () => {
      api
        .adminGetPendingNotificacoes(token)
        .then((res) => {
          setAdminUnreadNotifs(res.count);
          const list = res.data ?? [];
          const supportPending = list.filter((n) => n.tipo === 'suporte');
          setAdminUnreadSupport(supportPending.length);
          const latestSupport = supportPending.find((n) => !dismissedSupportIds.includes(n.id)) ?? null;
          setSupportAlertNotif(activeId === 'admin-suporte' ? null : latestSupport);

          const securityPending = list.filter((n) => n.tipo === 'seguranca');
          setAdminUnreadSecurity(securityPending.length);
          const latestSecurity =
            securityPending.find(
              (n) => n.dados?.show_popup !== false && !dismissedSecurityIds.includes(n.id)
            ) ?? null;
          setSecurityAlertNotif(activeId === 'admin-security-shield' ? null : latestSecurity);
        })
        .catch(() => {});
    };
    fetchPending();
    const timer = window.setInterval(fetchPending, 20000);
    window.addEventListener('admin-notifs-updated', fetchPending);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('admin-notifs-updated', fetchPending);
    };
  }, [token, user?.role, activeId, dismissedSupportIds, dismissedSecurityIds]);

  return (
    <>
    <AppShell
      user={user}
      navGroups={navGroups}
      activeId={activeId}
      onSelect={handleSelect}
      onLogout={(opts) => void logout(opts)}
      socialLinks={systemSettings}
      adminUnreadNotifs={adminUnreadNotifs}
      adminUnreadSupport={adminUnreadSupport}
      adminUnreadSecurity={adminUnreadSecurity}
      clientUnreadComunicados={clientUnreadComunicados}
    >
      <Suspense fallback={<div style={{ padding: '48px', textAlign: 'center', color: '#94a3b8' }}>Carregando…</div>}>
      {blocked ? (
        <SectionPlaceholder item={activeItem} note="Essa area nao esta disponivel no momento." />
      ) : isLockedTab ? (
        <SolicitarAcessoPage
          lockedTabLabel={activeItem.label}
          systemSettings={systemSettings}
          initialCupomCode={initialCupomCode}
          onInitialCupomConsumed={() => setInitialCupomCode(null)}
        />
      ) : activeId === 'solicitar-acesso' ? (
        <SolicitarAcessoPage
          systemSettings={systemSettings}
          initialCupomCode={initialCupomCode}
          onInitialCupomConsumed={() => setInitialCupomCode(null)}
        />
      ) : activeId === 'moldes-galeria' || activeId === 'projetos-moldes-taqueados' ? (
        <MoldGallery
          canUseTacos={canUse('plotter-tacos') && !isBlockedByPlano('plotter-tacos')}
          canUseRiscado={canUse('plotter-riscado') && !isBlockedByPlano('plotter-riscado')}
          onOpenInWizard={(config, targetTab) => {
            setGomoWizardConfig(config);
            setActiveId(targetTab);
          }}
        />
      ) : activeId === 'bandeiras' ? (
        <BandeiraWorkspace initialFile={imageHandoff} onInitialFileConsumed={() => setImageHandoff(null)} />
      ) : activeId === 'projetos-balao' ? (
        <BalaoProjetoWorkspace
          onCreateMold={(config) => {
            setGomoWizardConfig(config);
            setActiveId('plotter-tacos');
          }}
        />
      ) : activeId === 'acabamento-lanternagem-bojo' ? (
        <LanternagemBojoWorkspace projectId={lanternaProjectId} />
      ) : activeId === 'acabamento-biscoito-golfier' ? (
        <BiscoitoGolfierWorkspace
          onUseIn3D={(proj) => {
            if (proj.tipo !== 'pipa') {
              setInitialFogosSelection({ id: proj.id, tipo: proj.tipo });
            }
            setActiveId('3d-fotos');
          }}
        />
      ) : activeId === 'gaiolas-pratos' ? (
        <GaiolasPratosWorkspace
          onUseIn3D={(proj) => {
            if (proj.tipo !== 'pipa') {
              setInitialFogosSelection({ id: proj.id, tipo: proj.tipo });
            }
            setActiveId('3d-fotos');
          }}
        />
      ) : activeId === 'arte-pipa' ? (
        <ArtePipaWorkspace />
      ) : activeId === 'projetos-lanternagem-bojo' ? (
        <LanternagemProjectGallery onOpen={handleOpenLanternaProject} />
      ) : activeId === 'painel-letreiros' ? (
        <PainelWorkspace initialFile={imageHandoff} onInitialFileConsumed={() => setImageHandoff(null)} />
      ) : activeId === '3d-fotos' ? (
        <Modelo3DWorkspace
          initialMoldKey={initial3dMoldKey}
          onInitialMoldKeyConsumed={() => setInitial3dMoldKey(null)}
          initialFogosSelection={initialFogosSelection}
          onInitialFogosSelectionConsumed={() => setInitialFogosSelection(null)}
        />
      ) : activeId === 'reduzir-imagem' ? (
        <ReduzirImagemPage onUseIn={handleUseReducedImage} />
      ) : activeId === 'creditos-logo' ? (
        <LogoCreditsPage />
      ) : activeId === 'prestador-servico' ? (
        <PrestadorServicoPage />
      ) : activeId === 'seja-afiliado' ? (
        <SejaAfiliadoPage />
      ) : activeId === 'notificacoes' ? (
        <ClientNotificacoesPage
          onUseCoupon={(codigo) => {
            setInitialCupomCode(codigo.trim().toUpperCase());
            setActiveId('solicitar-acesso');
          }}
        />
      ) : activeId === 'tutoriais' ? (
        <TutoriaisPage
          availableTabIds={selectableTabIdSet}
          onOpenTab={(tabId) => handleSelect(tabId)}
        />
      ) : activeId === 'suporte' ? (
        <SuportePage />
      ) : activeId === 'avaliar-sistema' ? (
        <AvaliarSistemaPage />
      ) : activeId === 'baixar-app' ? (
        <BaixarAppPage />
      ) : activeId === 'configuracoes' ? (
        <UserSettingsPage />
      ) : activeId === 'moldes-tabela' || activeId === 'plotter-tacos' || activeId === 'plotter-riscado' ? (
        gomoWizardConfig ? (
          <GomoWizardWorkspace
            initialConfig={gomoWizardConfig}
            onExit={() => setGomoWizardConfig(null)}
          />
        ) : (
          <MoldTableForm
            editMoldId={editingMoldId}
            catalogOnly={activeId === 'plotter-tacos'}
            lequeOnly={activeId === 'plotter-riscado'}
            onSaved={handleMoldSaved}
            onCancelEdit={editingMoldId != null ? handleCancelEdit : undefined}
            onOpenGomoWizard={(config) => setGomoWizardConfig(config)}
            onOpenIn3D={(moldKey) => {
              setInitial3dMoldKey(moldKey);
              setActiveId('3d-fotos');
            }}
            onOpenInLeque={() => setActiveId('plotter-riscado')}
          />
        )
      ) : extraContent ? (
        extraContent
      ) : (
        <SectionPlaceholder item={activeItem} />
      )}
      </Suspense>
    </AppShell>

    {/* Card flutuante no canto pra baixar o app e ativar notificacoes push */}
    {!cornerFullySatisfied && (
      pushCardVisible ? (
        <PushActivationCard
          variant="floating"
          showAppInstall
          onClose={dismissPushCard}
          onAlreadyActive={hidePushCard}
          onOpenDownloadPage={() => {
            dismissPushCard();
            handleSelect('baixar-app');
          }}
        />
      ) : (
        <button
          type="button"
          onClick={reopenPushCard}
          style={{
            position: 'fixed',
            right: '16px',
            bottom: '16px',
            zIndex: 8500,
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            padding: '9px 13px',
            borderRadius: '999px',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            background: 'rgba(15, 23, 42, 0.92)',
            color: '#e0f2fe',
            fontSize: '12px',
            fontWeight: 700,
            cursor: 'pointer',
            boxShadow: '0 8px 22px rgba(0, 0, 0, 0.45)',
          }}
        >
          <Smartphone size={14} color="#38bdf8" />
          App e Avisos
        </button>
      )
    )}

    {/* Alerta em tempo real no app do dono quando chega um chamado no Suporte */}
    {user.role === 'admin' && supportAlertNotif && activeId !== 'admin-suporte' && (
      <div
        role="alert"
        style={{
          position: 'fixed',
          top: '76px',
          right: '18px',
          zIndex: 9200,
          width: 'min(360px, calc(100vw - 32px))',
          background: 'linear-gradient(135deg, #0f172a 0%, #172554 100%)',
          border: '1px solid rgba(56, 189, 248, 0.65)',
          borderRadius: '14px',
          padding: '14px 16px',
          boxShadow: '0 20px 45px rgba(2, 6, 23, 0.7), 0 0 0 1px rgba(56, 189, 248, 0.25)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: 8,
                background: 'rgba(14, 165, 233, 0.22)',
                border: '1px solid rgba(56, 189, 248, 0.5)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <LifeBuoy size={16} color="#38bdf8" />
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#f8fafc', lineHeight: 1.3 }}>
                {supportAlertNotif.titulo}
              </div>
              <div style={{ fontSize: '12px', color: '#bae6fd', marginTop: '2px', lineHeight: 1.35 }}>
                {supportAlertNotif.mensagem}
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar aviso"
            onClick={() => {
              setDismissedSupportIds((prev) => [...prev, supportAlertNotif.id]);
              setSupportAlertNotif(null);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94a3b8',
              cursor: 'pointer',
              padding: '2px',
              flexShrink: 0,
            }}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
          <button
            type="button"
            onClick={() => {
              setDismissedSupportIds((prev) => [...prev, supportAlertNotif.id]);
              setSupportAlertNotif(null);
            }}
            style={{
              padding: '6px 10px',
              borderRadius: '8px',
              border: '1px solid #334155',
              background: 'rgba(15, 23, 42, 0.65)',
              color: '#cbd5e1',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Depois
          </button>
          <button
            type="button"
            onClick={() => {
              const nid = supportAlertNotif.id;
              setDismissedSupportIds((prev) => [...prev, nid]);
              setSupportAlertNotif(null);
              if (token) {
                void api
                  .adminMarkNotificacaoRead(nid, token)
                  .then(() => window.dispatchEvent(new CustomEvent('admin-notifs-updated')))
                  .catch(() => {});
              }
              handleSelect('admin-suporte');
            }}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: 'none',
              background: '#0284c7',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <LifeBuoy size={13} /> Abrir Suporte
          </button>
        </div>
      </div>
    )}

    {/* Pop-up em tempo real do ALISSON SECURITY SHIELD para o administrador */}
    {user.role === 'admin' && securityAlertNotif && activeId !== 'admin-security-shield' && (
      <div
        role="alert"
        style={{
          position: 'fixed',
          top: supportAlertNotif && activeId !== 'admin-suporte' ? '208px' : '76px',
          right: '18px',
          zIndex: 9250,
          width: 'min(385px, calc(100vw - 32px))',
          background: 'linear-gradient(135deg, #1f0a0f 0%, #450a0a 55%, #0f172a 100%)',
          border: '1px solid rgba(248, 113, 113, 0.78)',
          borderRadius: '14px',
          padding: '14px 16px',
          boxShadow: '0 22px 50px rgba(2, 6, 23, 0.8), 0 0 0 1px rgba(239, 68, 68, 0.35)',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: '9px', minWidth: 0 }}>
            <span
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                background: 'rgba(239, 68, 68, 0.25)',
                border: '1px solid rgba(248, 113, 113, 0.65)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <ShieldAlert size={17} color="#fca5a5" />
            </span>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '11px', fontWeight: 800, color: '#fca5a5', letterSpacing: '0.04em' }}>
                  ALISSON SECURITY SHIELD
                </span>
                {typeof securityAlertNotif.dados?.risk_score === 'number' && (
                  <span
                    style={{
                      fontSize: '10.5px',
                      fontWeight: 800,
                      padding: '1px 7px',
                      borderRadius: '999px',
                      background: 'rgba(239, 68, 68, 0.32)',
                      color: '#fecaca',
                      border: '1px solid rgba(248, 113, 113, 0.5)',
                    }}
                  >
                    Risco {securityAlertNotif.dados.risk_score}/100
                  </span>
                )}
              </div>
              <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#f8fafc', lineHeight: 1.3, marginTop: '3px' }}>
                {securityAlertNotif.titulo}
              </div>
              <div style={{ fontSize: '12px', color: '#fecaca', marginTop: '3px', lineHeight: 1.38 }}>
                {securityAlertNotif.mensagem}
              </div>
              {securityAlertNotif.dados?.ip_address && (
                <div style={{ fontSize: '11px', color: '#fda4af', marginTop: '4px', opacity: 0.9 }}>
                  IP: {securityAlertNotif.dados.ip_address}
                  {securityAlertNotif.dados.location ? ` · ${securityAlertNotif.dados.location}` : ''}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            aria-label="Fechar alerta de segurança"
            onClick={() => {
              setDismissedSecurityIds((prev) => [...prev, securityAlertNotif.id]);
              setSecurityAlertNotif(null);
            }}
            style={{
              background: 'transparent',
              border: 'none',
              color: '#fca5a5',
              cursor: 'pointer',
              padding: '2px',
              flexShrink: 0,
            }}
          >
            <X size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px' }}>
          <button
            type="button"
            onClick={() => {
              setDismissedSecurityIds((prev) => [...prev, securityAlertNotif.id]);
              setSecurityAlertNotif(null);
            }}
            style={{
              padding: '6px 10px',
              borderRadius: '8px',
              border: '1px solid rgba(248, 113, 113, 0.35)',
              background: 'rgba(15, 23, 42, 0.72)',
              color: '#e2e8f0',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Depois
          </button>
          <button
            type="button"
            onClick={() => {
              const nid = securityAlertNotif.id;
              setDismissedSecurityIds((prev) => [...prev, nid]);
              setSecurityAlertNotif(null);
              if (token) {
                void api
                  .adminMarkNotificacaoRead(nid, token)
                  .then(() => window.dispatchEvent(new CustomEvent('admin-notifs-updated')))
                  .catch(() => {});
              }
              handleSelect('admin-security-shield');
            }}
            style={{
              padding: '6px 12px',
              borderRadius: '8px',
              border: 'none',
              background: '#dc2626',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <ShieldAlert size={13} /> Abrir Security Shield
          </button>
        </div>
      </div>
    )}

    {/* Modal de Alerta Progressivo na tela do usuário (1/3, 2/3, 3/3 Bloqueio com justificativa) */}
    {user.role !== 'admin' && userSecurityWarning && (
      <SecurityWarningModal
        warning={userSecurityWarning}
        token={token}
        busy={ackingWarning}
        isLoggedIn
        onAcknowledge={() => {
          const wid = userSecurityWarning.id;
          setAckingWarning(true);
          void api
            .ackSecurityWarning(wid, token)
            .then(() => setUserSecurityWarning(null))
            .catch(() => setUserSecurityWarning(null))
            .finally(() => setAckingWarning(false));
        }}
        onAppealSubmitted={(updated) => setUserSecurityWarning(updated)}
        onLogoutBlocked={() => {
          setUserSecurityWarning(null);
          void logout({ skipServer: true });
        }}
      />
    )}

    {/* Pop-up de Comunicado */}
    {pendingComm && (
      <ComunicadoPopupModal
        comunicado={pendingComm}
        unreadCount={clientUnreadComunicados}
        onClose={() => void handleCloseComunicado()}
        onOpenAllNotifications={() => {
          void handleCloseComunicado();
          handleSelect('notificacoes');
        }}
        onUseCoupon={(codigo) => {
          void handleCloseComunicado();
          setInitialCupomCode(codigo.trim().toUpperCase());
          setActiveId('solicitar-acesso');
        }}
      />
    )}

    {/* Pop-up diário de Avaliação do Sistema (1x por dia até o cliente avaliar; não sobrepõe comunicado) */}
    {!pendingComm && showReviewPrompt && token && user.role !== 'admin' && activeId !== 'avaliar-sistema' && (
      <ReviewPromptModal
        token={token}
        userName={user.name}
        onDismissToday={dismissReviewPromptToday}
        onSubmitted={() => {
          setShowReviewPrompt(false);
        }}
      />
    )}

    </>
  );
}
