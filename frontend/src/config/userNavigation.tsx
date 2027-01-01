import {
  BarChart3,
  Bell,
  Box,
  Briefcase,
  Cookie,
  CreditCard,
  EyeOff,
  FilePlus2,
  Flag,
  Gift,
  Hammer,
  HardDrive,
  Headphones,
  Hexagon,
  ImageDown,
  KeyRound,
  LayoutGrid,
  MonitorSmartphone,
  Palette,
  PenTool,
  PlayCircle,
  Printer,
  Settings,
  Shapes,
  Share2,
  ShieldAlert,
  Star,
  Ticket,
  Users,
  Wallet,
  Wind,
  Mail,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  description: string;
  children?: NavItem[];
}

export const mainNavItems: NavItem[] = [
  {
    id: 'moldes',
    label: 'Moldes',
    icon: Shapes,
    description: 'Catalogo de moldes e cadastro da sua propria tabela.',
    children: [
      {
        id: 'moldes-galeria',
        label: 'Galeria de Moldes',
        icon: LayoutGrid,
        description: 'Catalogo de moldes organizado por categoria.',
      },
      {
        id: 'moldes-tabela',
        label: 'Adicionar sua Tabela de Molde',
        icon: FilePlus2,
        description: 'Cadastre as medidas e a tabela de pontos do seu proprio molde.',
      },
    ],
  },
  {
    id: 'plotter-tacos',
    label: 'Plotar (Moldes Tacos)',
    icon: Printer,
    description: 'Geracao e envio de plotagem por tacos.',
  },
  {
    id: 'plotter-riscado',
    label: 'Plotar Leque (Riscado ou Taqueado)',
    icon: PenTool,
    description: 'Geracao de leque real e leque reto (taqueado ou liso).',
  },
  {
    id: 'projetos-balao',
    label: 'Projetos de Balão',
    icon: Palette,
    description: 'Estudio de pintura de projetos do zero por tamanho, gomos, tacos por gomo, corrido e grade customizada.',
  },
  {
    id: 'bandeiras',
    label: 'Bandeiras (Tacos)',
    icon: Flag,
    description: 'Modulo de bandeiras pixeladas por taco.',
  },
  {
    id: 'painel-letreiros',
    label: 'Painel e Letreiros',
    icon: MonitorSmartphone,
    description: 'Criacao de paineis e letreiros luminosos.',
  },
  {
    id: '3d-fotos',
    label: '3D e Fotos',
    icon: Box,
    description: 'Modelos 3D e fotos do seu trabalho.',
  },
  {
    id: 'reduzir-imagem',
    label: 'Reduzir Imagem HD',
    icon: ImageDown,
    description: 'Diminua o tamanho do arquivo de uma foto em alta resolução, ajustando largura e qualidade.',
  },
  {
    id: 'acabamento-lanternagem-bojo',
    label: 'Lanternagem de Bojo',
    icon: Hammer,
    description: 'Acabamento de lanternagem do bojo do balao.',
  },
  {
    id: 'acabamento-biscoito-golfier',
    label: 'Biscoito de Golfier',
    icon: Cookie,
    description: 'Molde do biscoito de Golfier.',
  },
  {
    id: 'gaiolas-pratos',
    label: 'Gaiolas e Pratos',
    icon: Hexagon,
    description: 'Desenhe pratos (por dentro e em volta) e gaiolas (lados + chapéu) em escala real e use no 3D.',
  },
  {
    id: 'arte-pipa',
    label: 'Pipa e Art',
    icon: Wind,
    description: 'Monte pipas, raias e peixinhos com armação regulável (bambu/fibra mm), vários desenhos geométricos, taqueado e molde 1:1 c/ bainha.',
  },
  {
    id: 'creditos-logo',
    label: 'Créditos',
    icon: CreditCard,
    description: 'Compre créditos e gerencie seu saldo para usar nos recursos do sistema.',
  },
  {
    id: 'prestador-servico',
    label: 'Seja um prestador de serviço',
    icon: Briefcase,
    description: 'Cadastre seus serviços de projeto ou impressão (mensal) e contrate profissionais.',
  },
  {
    id: 'seja-afiliado',
    label: 'Seja Afiliado',
    icon: Gift,
    description: 'Indique clientes com seu link e ganhe comissão na ativação de planos.',
  },
  {
    id: 'notificacoes',
    label: 'Notificações',
    icon: Bell,
    description: 'Veja todos os comunicados, novidades e cupons enviados para você.',
  },
  {
    id: 'tutoriais',
    label: 'Tutoriais',
    icon: PlayCircle,
    description: 'Vídeos tutoriais passo a passo mostrando como usar cada aba do sistema.',
  },
  {
    id: 'suporte',
    label: 'Suporte',
    icon: Headphones,
    description: 'Abra um chamado para tirar dúvidas, pedir ajuda em configurações ou enviar sugestões e melhorias.',
  },
  {
    id: 'avaliar-sistema',
    label: 'Avaliar Sistema',
    icon: Star,
    description: 'Envie sua nota e opinião sobre o Alisson Projetos para aparecer no carrossel da página inicial.',
  },
];

export const accountNavItems: NavItem[] = [
  {
    id: 'baixar-app',
    label: 'Baixar App e Avisos',
    icon: MonitorSmartphone,
    description: 'Instale o aplicativo no celular e ative as notificações.',
  },
  {
    id: 'configuracoes',
    label: 'Configuracoes do Usuario',
    icon: Settings,
    description: 'Dados da conta e troca de senha.',
  },
];

export const adminNavItems: NavItem[] = [
  {
    id: 'admin-dashboard',
    label: 'Dashboard',
    icon: BarChart3,
    description: 'Faturamento de planos, créditos, moldes avulsos e clientes comprando ou não.',
  },
  {
    id: 'admin-usuarios',
    label: 'Usuarios',
    icon: Users,
    description: 'Todos os usuarios cadastrados no sistema.',
  },
  {
    id: 'admin-redes-sociais',
    label: 'Redes Sociais',
    icon: Share2,
    description: 'Telegram, Instagram e WhatsApp mostrados no rodape do sistema.',
  },
  {
    id: 'admin-abas',
    label: 'Abas',
    icon: EyeOff,
    description: 'Configure os links de vídeo tutorial exibidos em cada aba do sistema.',
  },
  {
    id: 'admin-plano',
    label: 'Planos',
    icon: Wallet,
    description: 'Planos de acesso (1 dia, 7 dias, mensal...), créditos, moldes sob encomenda e Mercado Pago.',
  },
  {
    id: 'admin-afiliados',
    label: 'Afiliados',
    icon: Gift,
    description: 'Configurar comissão (% ou fixo), saque mínimo, novos afiliados e pagamentos Pix.',
  },
  {
    id: 'admin-cupons',
    label: 'Cupons',
    icon: Ticket,
    description: 'Códigos de desconto e o cupom da campanha diária de reengajamento.',
  },
  {
    id: 'admin-notificacoes',
    label: 'Notificações',
    icon: Bell,
    description: 'Avisos de venda (push no celular) e histórico dos pagamentos confirmados.',
  },
  {
    id: 'admin-comunicacao',
    label: 'Comunicação',
    icon: Mail,
    description: 'Envie avisos aos clientes por e-mail e pop-up na tela.',
  },
  {
    id: 'admin-suporte',
    label: 'Suporte (Chamados)',
    icon: Headphones,
    description: 'Fila de chamados dos clientes: responda e atualize para Em andamento ou Finalizado.',
  },
  {
    id: 'admin-avaliacoes',
    label: 'Avaliações',
    icon: Star,
    description: 'Veja as avaliações dos clientes e escolha quais aparecem no carrossel da Landing Page.',
  },
  {
    id: 'admin-armazenamento',
    label: 'Armazenamento (VPS)',
    icon: HardDrive,
    description: 'Veja espaço em disco da VPS, imagens enviadas e apague arquivos sem uso ou antigos.',
  },
  {
    id: 'admin-security-shield',
    label: 'Security Shield',
    icon: ShieldAlert,
    description: 'Central de segurança em tempo real: bloqueios, honeypots, alertas, auditoria, 2FA e IA defensiva.',
  },
];

/** So aparece pra quem nao tem plano pago ativo (ver hasPaidAccess em
 * lib/access.ts) — nao faz parte de mainNavItems/accountNavItems porque nao
 * e um item "escondivel" pelo admin, e sim condicional ao status de
 * pagamento de cada usuario. */
export const solicitarAcessoNavItem: NavItem = {
  id: 'solicitar-acesso',
  label: 'Solicitar Acesso',
  icon: KeyRound,
  description: 'Escolha um plano e pague pra liberar o acesso ao sistema.',
};

/** Itens que podem ser escondidos dos usuarios comuns pelo admin — sempre a
 * FOLHA final (ex.: "Galeria de Moldes" e "Adicionar sua Tabela de Molde"
 * aparecem separados, nao o grupo "Moldes" inteiro), pra dar controle fino
 * por tela. Se as duas folhas de um grupo ficarem escondidas, o grupo some
 * sozinho do menu (ver filterHiddenNavItems). Nunca inclui os itens
 * exclusivos do admin. */
export const hideableNavItems: NavItem[] = flattenNavItems([...mainNavItems, ...accountNavItems]);

/**
 * Grupos de aba que um PLANO pode liberar — granularidade mais grossa que o
 * menu (`mainNavItems`), porque o backend so consegue proteger por
 * prefixo/controller de API: "Galeria de Moldes" e "Adicionar sua Tabela"
 * dividem a mesma rota (/api/molds), assim como "Plotter Tacos" e "Meus
 * Projetos > Moldes Taqueados" (/api/projects). Ver AbaAccessMiddleware e
 * PlanoService::ALL_ABAS no backend — os ids aqui tem que bater exatamente.
 */
export interface PlanoAbaGroup {
  id: string;
  label: string;
  icon: LucideIcon;
  description: string;
}

export const PLANO_ABA_GROUPS: PlanoAbaGroup[] = [
  {
    id: 'moldes',
    label: 'Moldes',
    icon: Shapes,
    description: 'Galeria de Moldes (+500 modelos) + Adicionar sua Tabela de Molde.',
  },
  {
    id: 'plotter-tacos',
    label: 'Plotar (Moldes Tacos)',
    icon: Printer,
    description: 'Geração de gomos taqueados, módulos M1–M20, cones, conferência 3D e PDF 1:1 para plotter.',
  },
  {
    id: 'plotter-riscado',
    label: 'Plotar Leque (Riscado ou Taqueado)',
    icon: PenTool,
    description: 'Geração de leque real, leque reto (taqueado ou liso) e gomos separados 1:1.',
  },
  {
    id: 'projetos-balao',
    label: 'Projetos de Balão',
    icon: Palette,
    description: 'Estúdio de pintura por gomos, tacos/gomo, placas customizadas, prévia 3D HD e gerar molde.',
  },
  {
    id: 'bandeiras',
    label: 'Bandeiras (Tacos)',
    icon: Flag,
    description: 'Bandeiras em tacos de seda, divisória de placas com contorno e PDF dividido em até 8+ páginas.',
  },
  {
    id: 'painel-letreiros',
    label: 'Painel e Letreiros',
    icon: MonitorSmartphone,
    description: 'Criação de painéis e letreiros luminosos (Quadrado ou Bolinha LED) + divisória de placas.',
  },
  {
    id: '3d-fotos',
    label: '3D e Fotos',
    icon: Box,
    description: 'Estúdio 3D completo com fitas no bojo, câmera Cheio/Silhueta, cenários, foto HD e vídeo.',
  },
  {
    id: 'reduzir-imagem',
    label: 'Reduzir Imagem HD',
    icon: ImageDown,
    description: 'Otimizar e reduzir peso de fotos em alta resolução antes de enviar para Bandeira ou 3D.',
  },
  {
    id: 'acabamento-lanternagem-bojo',
    label: 'Lanternagem de Bojo',
    icon: Hammer,
    description: 'Grade guiada por gomo, contagem de lanternas por cor e visualização acesa no 3D.',
  },
  {
    id: 'acabamento-biscoito-golfier',
    label: 'Biscoito & Cesto de Golfier',
    icon: Cookie,
    description: 'Modelos de Golfier com Biscoito, Cesto (redondo, poligonal ou pontas agudas) e molde 1:1.',
  },
  {
    id: 'gaiolas-pratos',
    label: 'Gaiolas e Pratos',
    icon: Hexagon,
    description: 'Pratos e Gaiolas com chapéu em geométrico ou taqueado, prévia 3D e molde 1:1 c/ bainha.',
  },
  {
    id: 'arte-pipa',
    label: 'Pipa e Art',
    icon: Wind,
    description: 'Pipas, raias e peixinhos com armação regulável, URL vetorizada, molde 1:1 e forma MDF.',
  },
];

const LEGACY_ACABAMENTOS_IDS = [
  'acabamento-lanternagem-bojo',
  'acabamento-biscoito-golfier',
  'gaiolas-pratos',
  'arte-pipa',
] as const;

const VALID_PLANO_ABA_SET = new Set(PLANO_ABA_GROUPS.map((g) => g.id));

/**
 * Normaliza a lista de abas retornada pela API de planos, expandindo o id
 * legado "acabamentos" para as 4 ferramentas individuais e mantendo planos
 * completos legados (que tinham todas as 8 chaves antigas) com todas as 12.
 */
export function normalizePlanAbas(abas: string[] | null | undefined): string[] {
  if (!abas || abas.length === 0) {
    return PLANO_ABA_GROUPS.map((g) => g.id);
  }
  const hasLegacyAll =
    abas.includes('moldes') &&
    abas.includes('plotter-tacos') &&
    abas.includes('plotter-riscado') &&
    abas.includes('bandeiras') &&
    abas.includes('painel-letreiros') &&
    abas.includes('3d-fotos') &&
    abas.includes('reduzir-imagem') &&
    abas.includes('acabamentos');
  if (hasLegacyAll) {
    return PLANO_ABA_GROUPS.map((g) => g.id);
  }
  const out = new Set<string>();
  for (const id of abas) {
    if (id === 'acabamentos') {
      for (const sub of LEGACY_ACABAMENTOS_IDS) out.add(sub);
    } else if (VALID_PLANO_ABA_SET.has(id)) {
      out.add(id);
    }
  }
  return [...out];
}

/** De qual grupo (PLANO_ABA_GROUPS) cada item SELECIONAVEL do menu depende —
 * usado pra saber se a aba atual esta bloqueada pelo plano do usuario (ver
 * UserArea.tsx). Ids que nao aparecem aqui (configuracoes, solicitar-acesso)
 * nunca ficam bloqueados por plano. */
export const PLANO_ABA_GROUP_BY_NAV_ID: Record<string, string> = {
  'moldes-galeria': 'moldes',
  'moldes-tabela': 'moldes',
  'plotter-tacos': 'plotter-tacos',
  'plotter-riscado': 'plotter-riscado',
  'projetos-balao': 'projetos-balao',
  bandeiras: 'bandeiras',
  'painel-letreiros': 'painel-letreiros',
  '3d-fotos': '3d-fotos',
  'reduzir-imagem': 'reduzir-imagem',
  'acabamento-lanternagem-bojo': 'acabamento-lanternagem-bojo',
  'acabamento-biscoito-golfier': 'acabamento-biscoito-golfier',
  'gaiolas-pratos': 'gaiolas-pratos',
  'arte-pipa': 'arte-pipa',
};

export function flattenNavItems(items: NavItem[]): NavItem[] {
  return items.flatMap((item) => (item.children && item.children.length > 0 ? item.children : [item]));
}

/**
 * Esconder e sempre por folha (ver hideableNavItems) — usado tanto pra
 * montar o menu quanto pra tirar atalhos escondidos de outros lugares do
 * sistema (ex: o botao "Plotar Risco" na galeria, que pula direto pro
 * Plotter Riscado sem passar pelo menu).
 */
export function isNavItemHidden(id: string, hiddenIds: ReadonlySet<string>): boolean {
  return hiddenIds.has(id);
}

/**
 * Filtra um array de grupos/itens de nav tirando as folhas escondidas — se
 * TODAS as folhas de um grupo (ex.: "Moldes") ficarem escondidas, o grupo
 * inteiro some do menu (nao faz sentido mostrar uma seta pra abrir um grupo
 * vazio). Usado em UserArea pra montar visibleMainNavItems/visibleAccountNavItems.
 */
export function filterHiddenNavItems(items: NavItem[], hiddenIds: ReadonlySet<string>): NavItem[] {
  return items
    .filter((item) => !hiddenIds.has(item.id))
    .map((item) =>
      item.children ? { ...item, children: item.children.filter((child) => !hiddenIds.has(child.id)) } : item
    )
    .filter((item) => !item.children || item.children.length > 0);
}
