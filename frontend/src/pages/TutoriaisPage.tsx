import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Film,
  Play,
  PlayCircle,
  Search,
  Sparkles,
} from 'lucide-react';

export type TutorialCategory =
  | 'todos'
  | 'moldes'
  | 'bandeiras'
  | '3d-acabamentos'
  | 'conta';

export interface TutorialItem {
  id: string;
  number: string;
  title: string;
  tabId: string;
  category: Exclude<TutorialCategory, 'todos'>;
  categoryLabel: string;
  duration: string;
  videoUrl: string;
  posterUrl: string;
  summary: string;
  steps: string[];
}

export const SYSTEM_TUTORIALS: TutorialItem[] = [
  {
    id: '01-galeria-de-moldes',
    number: '01',
    title: 'Galeria de Moldes',
    tabId: 'moldes-galeria',
    category: 'moldes',
    categoryLabel: 'Moldes & Plotter',
    duration: '16s',
    videoUrl: '/tutoriais/01-galeria-de-moldes.mp4',
    posterUrl: '/tutoriais/thumbs/01-galeria-de-moldes.jpg',
    summary: 'Navegue pelos moldes salvos, filtre por nome ou silhueta, confira medidas e abra direto para plotagem 1:1 ou 3D.',
    steps: [
      'Abra Moldes → Galeria de Moldes no menu lateral.',
      'Use o campo de busca para filtrar qualquer modelo rapidamente.',
      'Clique no molde desejado para conferir medidas, baixar PDF 1:1 ou abrir no Plotter e 3D.',
    ],
  },
  {
    id: '02-adicionar-tabela-de-molde',
    number: '02',
    title: 'Adicionar sua Tabela de Molde',
    tabId: 'moldes-tabela',
    category: 'moldes',
    categoryLabel: 'Moldes & Plotter',
    duration: '17s',
    videoUrl: '/tutoriais/02-adicionar-tabela-de-molde.mp4',
    posterUrl: '/tutoriais/thumbs/02-adicionar-tabela-de-molde.jpg',
    summary: 'Cadastre suas próprias medidas, quantidade de gomos, bainha lateral e tabela de pontos com prévia da silhueta ao vivo.',
    steps: [
      'Informe nome do molde, modelo, quantidade de gomos e bainha lateral.',
      'Preencha ou adicione pontos na tabela — a silhueta atualiza na hora ao lado.',
      'Clique em Salvar molde para liberar na Galeria, no Plotter 1:1 e no Estúdio 3D.',
    ],
  },
  {
    id: '03-plotar-moldes-tacos',
    number: '03',
    title: 'Plotar (Moldes Tacos)',
    tabId: 'plotter-tacos',
    category: 'moldes',
    categoryLabel: 'Moldes & Plotter',
    duration: '30s',
    videoUrl: '/tutoriais/03-plotar-moldes-tacos.mp4',
    posterUrl: '/tutoriais/thumbs/03-plotar-moldes-tacos.jpg',
    summary: 'Fluxo completo em 6 etapas: escolha entre 500 modelos, defina medidas, taqueamento M1–M20, cones, conferência 3D e PDF 1:1.',
    steps: [
      'Escolha um dos 500 modelos no catálogo e clique em Utilizar molde → Gerar gomo.',
      'Passe pelas etapas: Medidas, Conferência, Taqueamento (Progressivo/Variável/Geométrico/Livre) e Cones.',
      'Confira o balão em 3D (Cheio ou Silhueta) e exporte o PDF 1:1 na bobina configurada.',
    ],
  },
  {
    id: '04-plotar-leque-riscado-taqueado',
    number: '04',
    title: 'Plotar Leque (Riscado ou Taqueado)',
    tabId: 'plotter-riscado',
    category: 'moldes',
    categoryLabel: 'Moldes & Plotter',
    duration: '25s',
    videoUrl: '/tutoriais/04-plotar-leque-riscado-taqueado.mp4',
    posterUrl: '/tutoriais/thumbs/04-plotar-leque-riscado-taqueado.jpg',
    summary: 'Gere Leque Riscado (molde liso) ou Leque Taqueado, escolha Leque Real ou Reto, ajuste repetições, dê zoom e exporte em 1:1.',
    steps: [
      'Selecione um modelo no catálogo e clique em Utilizar molde → Gerar leque.',
      'Escolha Leque Riscado (liso, sem taqueamento) ou Leque Taqueado.',
      'Ajuste divisões dos cones, quantidade de gomos, dê zoom na prévia e salve o PDF 1:1.',
    ],
  },
  {
    id: '05-projetos-de-balao',
    number: '05',
    title: 'Projetos de Balão (Estúdio de Tacos)',
    tabId: 'projetos-balao',
    category: 'bandeiras',
    categoryLabel: 'Bandeiras & Painéis',
    duration: '22s',
    videoUrl: '/tutoriais/05-projetos-de-balao.mp4',
    posterUrl: '/tutoriais/thumbs/05-projetos-de-balao.jpg',
    summary: 'Crie projetos do zero por tamanho, gomos e tacos por gomo com repetição ao vivo, placas customizadas, prévia 3D e geração de molde.',
    steps: [
      'Configure o tamanho do balão, gomos, tacos/gomo e placa personalizada.',
      'Pinte na grade usando Pincel, Balde, Linha, Espelho e Repetição automática.',
      'Veja a Prévia 3D, exporte em PDF/PNG ou clique em Criar Molde já taqueado.',
    ],
  },
  {
    id: '06-bandeiras-tacos',
    number: '06',
    title: 'Bandeiras (Tacos)',
    tabId: 'bandeiras',
    category: 'bandeiras',
    categoryLabel: 'Bandeiras & Painéis',
    duration: '24s',
    videoUrl: '/tutoriais/06-bandeiras-tacos.mp4',
    posterUrl: '/tutoriais/thumbs/06-bandeiras-tacos.jpg',
    summary: 'Importe qualquer imagem, recorte, taqueie, ative numeração (com contraste até no preto), separe placas com contorno e divida em até 8+ páginas.',
    steps: [
      'Suba uma imagem do celular/PC, recorte e clique em Taquear imagem.',
      'Na aba 2. Numerar, ative os números nas cores; em 3. Grades, ative Separar placas com contorno.',
      'Em 5. Dividir, escolha inteira ou dividida (2, 4, 6, 8 ou mais páginas) e baixe o PDF.',
    ],
  },
  {
    id: '07-painel-e-letreiros',
    number: '07',
    title: 'Painel e Letreiros',
    tabId: 'painel-letreiros',
    category: 'bandeiras',
    categoryLabel: 'Bandeiras & Painéis',
    duration: '18s',
    videoUrl: '/tutoriais/07-painel-e-letreiros.mp4',
    posterUrl: '/tutoriais/thumbs/07-painel-e-letreiros.jpg',
    summary: 'Vetorize letreiros e painéis com malha de 10 a 50 cm, alterne entre modo Quadrado e Bolinha (LED), separe placas e exporte em várias páginas.',
    steps: [
      'Envie a imagem, confirme o recorte, escolha a malha (cm) e clique em Vetorizar imagem.',
      'Alterne entre Modo Quadrado e Modo Bolinha (LED) na barra superior.',
      'Ative Numeração, Separar placas e exporte o PDF inteiro ou dividido em até 8+ páginas.',
    ],
  },
  {
    id: '08-3d-e-fotos',
    number: '08',
    title: '3D e Fotos — Estúdio Completo',
    tabId: '3d-fotos',
    category: '3d-acabamentos',
    categoryLabel: '3D & Acabamentos',
    duration: '24s',
    videoUrl: '/tutoriais/08-3d-e-fotos.mp4',
    posterUrl: '/tutoriais/thumbs/08-3d-e-fotos.jpg',
    summary: 'Gire o balão em 360°, alterne câmera Cheio/Silhueta, vista sua arte HD, ative Fitas no Bojo (presas na boca ou soltas) e salve Foto HD ou Vídeo.',
    steps: [
      'Arraste sobre o balão para girar 360° e alterne entre Cheio (Persp.) e Silhueta (Orto).',
      'Suba a arte na aba Imagem e configure Lanternagem, Bandeira, Biscoito/Fitas e Cesto.',
      'Na aba Cenário / Salvar, troque Dia/Noite e baixe Foto HD ou Vídeo 360°.',
    ],
  },
  {
    id: '09-reduzir-imagem-hd',
    number: '09',
    title: 'Reduzir Imagem HD',
    tabId: 'reduzir-imagem',
    category: 'bandeiras',
    categoryLabel: 'Bandeiras & Painéis',
    duration: '16s',
    videoUrl: '/tutoriais/09-reduzir-imagem-hd.mp4',
    posterUrl: '/tutoriais/thumbs/09-reduzir-imagem-hd.jpg',
    summary: 'Deixe fotos pesadas super leves mantendo a nitidez usando presets rápidos e envie em 1 clique para Bandeira ou Painel.',
    steps: [
      'Envie a foto pesada que deseja otimizar.',
      'Escolha um preset de 1 clique (Bandeira / Painel, 3D / WhatsApp ou Super leve) ou ajuste manualmente.',
      'Baixe a imagem otimizada ou clique em Usar na aba Bandeira / Painel.',
    ],
  },
  {
    id: '10-lanternagem-de-bojo',
    number: '10',
    title: 'Lanternagem de Bojo',
    tabId: 'acabamento-lanternagem-bojo',
    category: '3d-acabamentos',
    categoryLabel: '3D & Acabamentos',
    duration: '20s',
    videoUrl: '/tutoriais/10-lanternagem-de-bojo.mp4',
    posterUrl: '/tutoriais/thumbs/10-lanternagem-de-bojo.jpg',
    summary: 'Monte a grade guiada por gomo, pinte lanternas, use repetição automática, veja a contagem por cor e acenda no Estúdio 3D.',
    steps: [
      'Defina gomos, lanternas por gomo, fileiras e espaçamento em cm.',
      'Pinte o padrão desejado na grade com divisórias por gomo e repita até o fim.',
      'Salve para acender no Estúdio 3D ou baixe o PDF numerado com contagem por cor.',
    ],
  },
  {
    id: '11-biscoito-cesto-golfier',
    number: '11',
    title: 'Biscoito & Cesto de Golfier',
    tabId: 'acabamento-biscoito-golfier',
    category: '3d-acabamentos',
    categoryLabel: '3D & Acabamentos',
    duration: '15s',
    videoUrl: '/tutoriais/11-biscoito-cesto-golfier.mp4',
    posterUrl: '/tutoriais/thumbs/11-biscoito-cesto-golfier.jpg',
    summary: 'Edite Faixa Lateral, Tampo e Cesto de Golfier (redondo, poligonal ou pontas agudas) com prévia 3D ao vivo, imagem do dispositivo e molde 1:1.',
    steps: [
      'Escolha a peça que deseja editar (Faixa Lateral, Tampo ou Cesto de Golfier).',
      'Crie em Imagem / Desenho Livre (enviando foto do celular/PC ou link) ou Taqueado.',
      'Acompanhe a prévia 3D ao vivo, salve para o Estúdio 3D ou baixe o Molde 1:1 em PDF.',
    ],
  },
  {
    id: '12-gaiolas-e-pratos',
    number: '12',
    title: 'Gaiolas e Pratos',
    tabId: 'gaiolas-pratos',
    category: '3d-acabamentos',
    categoryLabel: '3D & Acabamentos',
    duration: '19s',
    videoUrl: '/tutoriais/12-gaiolas-e-pratos.mp4',
    posterUrl: '/tutoriais/thumbs/12-gaiolas-e-pratos.jpg',
    summary: 'Desenhe Pratos e Gaiolas com Chapéu em Geométrico ou Taqueado, importe imagem do dispositivo, confira em 3D e exporte Molde 1:1.',
    steps: [
      'Escolha Criar Modelo de Prato ou Criar Modelo de Gaiola (lados + chapéu).',
      'Desenhe com ferramentas geométricas, importe imagem do celular/PC ou ative Taqueado.',
      'Confira o 3D ao vivo e baixe Projeto A4/A3 ou Molde 1:1 com bainha.',
    ],
  },
  {
    id: '13-pipa-e-art',
    number: '13',
    title: 'Pipa e Art',
    tabId: 'arte-pipa',
    category: '3d-acabamentos',
    categoryLabel: '3D & Acabamentos',
    duration: '21s',
    videoUrl: '/tutoriais/13-pipa-e-art.mp4',
    posterUrl: '/tutoriais/thumbs/13-pipa-e-art.jpg',
    summary: 'Monte Pipa, Raia ou Peixinho com medidas reais, vetorize imagem do celular/PC em Colorido ou Linear (Só Risco) e baixe Molde 1:1 + Forma MDF.',
    steps: [
      'No Passo 1 (Armação e Medidas), escolha Pipa, Raia ou Peixinho e ajuste varetas.',
      'No Passo 2 (Montagem & Taqueado), escolha Taqueado, Cortes Geométricos ou envie uma imagem.',
      'No Passo 3 (Projeto & PDF 1:1), baixe o Projeto, Molde do Papel 1:1 e Forma MDF.',
    ],
  },
  {
    id: '14-creditos',
    number: '14',
    title: 'Créditos & Minha Logo',
    tabId: 'creditos-logo',
    category: 'conta',
    categoryLabel: 'Conta & Suporte',
    duration: '13s',
    videoUrl: '/tutoriais/14-creditos.mp4',
    posterUrl: '/tutoriais/thumbs/14-creditos.jpg',
    summary: 'Envie sua logo própria para sair como marca d’água nos moldes, acompanhe seu saldo e compre pacotes via Pix ou Cartão.',
    steps: [
      'Envie sua logo em PNG transparente para aplicar nos moldes na etapa de Impressão.',
      'Consulte seu saldo disponível de créditos no topo da tela.',
      'Escolha um pacote pronto ou quantidade personalizada e finalize por Pix ou Cartão.',
    ],
  },
  {
    id: '15-seja-prestador-de-servico',
    number: '15',
    title: 'Seja um Prestador de Serviço',
    tabId: 'prestador-servico',
    category: 'conta',
    categoryLabel: 'Conta & Suporte',
    duration: '14s',
    videoUrl: '/tutoriais/15-seja-prestador-de-servico.mp4',
    posterUrl: '/tutoriais/thumbs/15-seja-prestador-de-servico.jpg',
    summary: 'Divulgue sua gráfica ou serviço de projetos na Landing Page e dentro do sistema, ou contrate profissionais verificados.',
    steps: [
      'Marque os serviços que você oferece (Projeto/Impressão Taqueado ou Riscado).',
      'Preencha seu nome ou gráfica, cidade/UF, WhatsApp e valor base.',
      'Salve e ative para aparecer na página inicial e para clientes que baixam moldes.',
    ],
  },
  {
    id: '16-seja-afiliado',
    number: '16',
    title: 'Seja Afiliado — Indique e Ganhe',
    tabId: 'seja-afiliado',
    category: 'conta',
    categoryLabel: 'Conta & Suporte',
    duration: '12s',
    videoUrl: '/tutoriais/16-seja-afiliado.mp4',
    posterUrl: '/tutoriais/thumbs/16-seja-afiliado.jpg',
    summary: 'Copie seu link exclusivo de indicação, acompanhe quem assinou pelo seu link e solicite saque das comissões no Pix.',
    steps: [
      'Clique em Copiar link ou Enviar no WhatsApp para divulgar seu link exclusivo.',
      'A cada novo cliente que ativar um plano pelo seu link, a comissão entra no seu saldo.',
      'Cadastre sua chave Pix e solicite retirada assim que atingir o saldo mínimo.',
    ],
  },
  {
    id: '17-notificacoes',
    number: '17',
    title: 'Notificações e Comunicados',
    tabId: 'notificacoes',
    category: 'conta',
    categoryLabel: 'Conta & Suporte',
    duration: '12s',
    videoUrl: '/tutoriais/17-notificacoes.mp4',
    posterUrl: '/tutoriais/thumbs/17-notificacoes.jpg',
    summary: 'Consulte todos os avisos, novidades lançadas e cupons de desconto recebidos na sua conta em um só lugar.',
    steps: [
      'Abra Notificações no menu lateral ou no sino do topo.',
      'Filtre entre Todos ou Não lidos para ver todos os comunicados já enviados.',
      'Se o aviso tiver cupom, clique em Usar cupom nos Planos para aplicar em 1 clique.',
    ],
  },
  {
    id: '18-suporte',
    number: '18',
    title: 'Suporte (Chamados)',
    tabId: 'suporte',
    category: 'conta',
    categoryLabel: 'Conta & Suporte',
    duration: '22s',
    videoUrl: '/tutoriais/18-suporte.mp4',
    posterUrl: '/tutoriais/thumbs/18-suporte.jpg',
    summary: 'Abra chamados para tirar dúvidas, pedir ajuda em configurações ou enviar sugestões e acompanhe as respostas do ADM na fila.',
    steps: [
      'Escolha o tipo de atendimento (Ajuda, Sugestão, Melhoria, Dúvida ou Problema técnico).',
      'Digite o assunto e descreva sua mensagem com detalhes, depois clique em Enviar Chamado.',
      'Acompanhe o status (Na fila, Em andamento ou Finalizado) e responda direto pelo chamado.',
    ],
  },
  {
    id: '19-avaliar-sistema',
    number: '19',
    title: 'Avaliar o Sistema',
    tabId: 'avaliar-sistema',
    category: 'conta',
    categoryLabel: 'Conta & Suporte',
    duration: '23s',
    videoUrl: '/tutoriais/19-avaliar-sistema.mp4',
    posterUrl: '/tutoriais/thumbs/19-avaliar-sistema.jpg',
    summary: 'Dê sua nota de 1 a 5 estrelas, escolha nome da conta ou turma/equipe, selecione seu Estado (UF), use sugestões prontas e envie.',
    steps: [
      'Clique nas estrelas (1 a 5) e escolha entre seu nome da conta ou nome da turma/equipe.',
      'Selecione seu Estado (UF) na lista e clique em uma ou mais sugestões prontas.',
      'Confira a prévia ao vivo ao lado e clique em Enviar avaliação.',
    ],
  },
  {
    id: '20-baixar-app-e-configuracoes',
    number: '20',
    title: 'Baixar App e Configurações da Conta',
    tabId: 'baixar-app',
    category: 'conta',
    categoryLabel: 'Conta & Suporte',
    duration: '15s',
    videoUrl: '/tutoriais/20-baixar-app-e-configuracoes.mp4',
    posterUrl: '/tutoriais/thumbs/20-baixar-app-e-configuracoes.jpg',
    summary: 'Instale o aplicativo oficial no Android, iPhone ou computador, ative avisos push e gerencie seu e-mail e senha.',
    steps: [
      'Em Baixar App e Avisos, siga o passo a passo para instalar o app na tela inicial.',
      'Ative as notificações push para receber avisos de novidades e respostas do suporte.',
      'Em Configurações do Usuário, atualize seus dados ou troque sua senha quando precisar.',
    ],
  },
];

const CATEGORIES: { id: TutorialCategory; label: string }[] = [
  { id: 'todos', label: 'Todos (20)' },
  { id: 'moldes', label: 'Moldes & Plotter' },
  { id: 'bandeiras', label: 'Bandeiras & Painéis' },
  { id: '3d-acabamentos', label: '3D & Acabamentos' },
  { id: 'conta', label: 'Conta & Suporte' },
];

const WATCHED_STORAGE_KEY = 'alisson_tutorials_watched_v1';

interface TutoriaisPageProps {
  onOpenTab?: (tabId: string) => void;
  availableTabIds?: ReadonlySet<string>;
}

export function TutoriaisPage({ onOpenTab, availableTabIds }: TutoriaisPageProps) {
  const [selectedId, setSelectedId] = useState<string>(SYSTEM_TUTORIALS[0].id);
  const [category, setCategory] = useState<TutorialCategory>('todos');
  const [search, setSearch] = useState('');
  const [autoPlayNext, setAutoPlayNext] = useState(false);
  const [watchedIds, setWatchedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(WATCHED_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  const playerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return SYSTEM_TUTORIALS.filter((t) => {
      if (category !== 'todos' && t.category !== category) return false;
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.summary.toLowerCase().includes(q) ||
        t.categoryLabel.toLowerCase().includes(q) ||
        t.number.includes(q)
      );
    });
  }, [category, search]);

  const currentIndex = useMemo(
    () => Math.max(0, SYSTEM_TUTORIALS.findIndex((t) => t.id === selectedId)),
    [selectedId]
  );
  const activeTutorial = SYSTEM_TUTORIALS[currentIndex] ?? SYSTEM_TUTORIALS[0];

  const markWatched = (id: string) => {
    setWatchedIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      try {
        localStorage.setItem(WATCHED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  useEffect(() => {
    if (!autoPlayNext || !videoRef.current) return;
    const vid = videoRef.current;
    vid.currentTime = 0;
    void vid.play().catch(() => {});
  }, [selectedId, autoPlayNext]);

  const handleSelectTutorial = (item: TutorialItem) => {
    setSelectedId(item.id);
    setAutoPlayNext(true);
    playerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handlePrev = () => {
    const prevIdx = (currentIndex - 1 + SYSTEM_TUTORIALS.length) % SYSTEM_TUTORIALS.length;
    setSelectedId(SYSTEM_TUTORIALS[prevIdx].id);
    setAutoPlayNext(true);
  };

  const handleNext = () => {
    const nextIdx = (currentIndex + 1) % SYSTEM_TUTORIALS.length;
    setSelectedId(SYSTEM_TUTORIALS[nextIdx].id);
    setAutoPlayNext(true);
  };

  const canOpenTargetTab =
    Boolean(onOpenTab) &&
    (!availableTabIds || availableTabIds.has(activeTutorial.tabId));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '1260px', margin: '0 auto', width: '100%' }}>
      {/* Cabeçalho */}
      <div
        style={{
          background: 'linear-gradient(135deg, rgba(16, 28, 46, 0.95), rgba(11, 20, 34, 0.98))',
          border: '1px solid rgba(56, 189, 248, 0.25)',
          borderRadius: '16px',
          padding: '20px 22px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '14px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
          <div
            style={{
              width: '48px',
              height: '48px',
              borderRadius: '14px',
              background: 'rgba(124, 245, 26, 0.14)',
              border: '1px solid rgba(124, 245, 26, 0.45)',
              color: '#a3f957',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
            }}
          >
            <PlayCircle size={26} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: '#f8fafc' }}>
              Tutoriais em Vídeo — Passo a Passo
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: '#94a3b8' }}>
              Assista demonstrações reais de cada aba do sistema com cliques guiados e abra a ferramenta direto daqui.
            </p>
          </div>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 14px',
            borderRadius: '999px',
            background: 'rgba(15, 23, 42, 0.85)',
            border: '1px solid rgba(124, 245, 26, 0.3)',
            color: '#befa86',
            fontSize: '0.82rem',
            fontWeight: 700,
          }}
        >
          <CheckCircle2 size={15} />
          <span>
            {watchedIds.length} de {SYSTEM_TUTORIALS.length} assistidos
          </span>
        </div>
      </div>

      {/* Player principal */}
      <div
        ref={playerRef}
        style={{
          background: '#0d1522',
          border: '1px solid rgba(124, 245, 26, 0.28)',
          borderRadius: '16px',
          overflow: 'hidden',
          boxShadow: '0 18px 42px rgba(0, 0, 0, 0.35)',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'stretch',
          }}
        >
          {/* Vídeo HD */}
          <div
            style={{
              background: '#05080f',
              position: 'relative',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: '220px',
              flex: '2 1 480px',
              minWidth: 0,
            }}
          >
            <video
              key={activeTutorial.id}
              ref={videoRef}
              src={activeTutorial.videoUrl}
              poster={activeTutorial.posterUrl}
              controls
              playsInline
              preload="metadata"
              onPlay={() => markWatched(activeTutorial.id)}
              onEnded={() => markWatched(activeTutorial.id)}
              style={{
                width: '100%',
                height: '100%',
                maxHeight: '520px',
                objectFit: 'contain',
                display: 'block',
                background: '#05080f',
              }}
            />
          </div>

          {/* Painel lateral do vídeo ativo */}
          <div
            style={{
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: '16px',
              flex: '1 1 300px',
              minWidth: 0,
              borderTop: '1px solid rgba(148, 163, 184, 0.14)',
              borderLeft: '1px solid rgba(148, 163, 184, 0.14)',
              background: 'linear-gradient(180deg, rgba(15, 23, 42, 0.9), rgba(10, 17, 30, 0.96))',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: '0.74rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    background: 'rgba(124, 245, 26, 0.14)',
                    border: '1px solid rgba(124, 245, 26, 0.45)',
                    color: '#befa86',
                  }}
                >
                  Aula {activeTutorial.number} · {activeTutorial.categoryLabel}
                </span>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.78rem',
                    color: '#94a3b8',
                  }}
                >
                  <Clock size={13} />
                  {activeTutorial.duration}
                </span>
              </div>

              <h3 style={{ margin: 0, fontSize: '1.18rem', fontWeight: 800, color: '#ffffff', lineHeight: 1.3 }}>
                {activeTutorial.title}
              </h3>

              <p style={{ margin: 0, fontSize: '0.86rem', color: '#cbd5e1', lineHeight: 1.5 }}>
                {activeTutorial.summary}
              </p>

              <div
                style={{
                  background: 'rgba(15, 23, 42, 0.72)',
                  border: '1px solid rgba(148, 163, 184, 0.16)',
                  borderRadius: '12px',
                  padding: '12px 14px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 700, color: '#7dd3fc' }}>
                  <Sparkles size={14} />
                  <span>O que você vai ver neste tutorial:</span>
                </div>
                <ol style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px', color: '#cbd5e1', fontSize: '0.82rem', lineHeight: 1.45 }}>
                  {activeTutorial.steps.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {canOpenTargetTab && onOpenTab ? (
                <button
                  type="button"
                  onClick={() => onOpenTab(activeTutorial.tabId)}
                  style={{
                    width: '100%',
                    padding: '11px 14px',
                    borderRadius: '10px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                    color: '#ffffff',
                    fontWeight: 800,
                    fontSize: '0.88rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                  }}
                >
                  <span>Abrir aba "{activeTutorial.title}"</span>
                  <ArrowRight size={16} />
                </button>
              ) : null}

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <button
                  type="button"
                  onClick={handlePrev}
                  style={{
                    padding: '9px 12px',
                    borderRadius: '9px',
                    border: '1px solid rgba(148, 163, 184, 0.25)',
                    background: 'rgba(30, 41, 59, 0.6)',
                    color: '#e2e8f0',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                  }}
                >
                  <ChevronLeft size={15} />
                  <span>Anterior</span>
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  style={{
                    padding: '9px 12px',
                    borderRadius: '9px',
                    border: '1px solid rgba(124, 245, 26, 0.4)',
                    background: 'rgba(124, 245, 26, 0.12)',
                    color: '#d9f99d',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '5px',
                  }}
                >
                  <span>Próximo</span>
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filtros + Busca */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {CATEGORIES.map((cat) => {
            const active = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '999px',
                  border: active
                    ? '1px solid rgba(124, 245, 26, 0.7)'
                    : '1px solid rgba(148, 163, 184, 0.22)',
                  background: active ? 'rgba(124, 245, 26, 0.16)' : 'rgba(15, 23, 42, 0.8)',
                  color: active ? '#d9f99d' : '#cbd5e1',
                  fontSize: '0.82rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {cat.label}
              </button>
            );
          })}
        </div>

        <div style={{ position: 'relative', minWidth: '240px', flex: '0 1 320px' }}>
          <Search
            size={15}
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: '#64748b',
              pointerEvents: 'none',
            }}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar tutorial (ex: 3D, bandeira, leque...)"
            style={{
              width: '100%',
              padding: '9px 12px 9px 36px',
              borderRadius: '10px',
              border: '1px solid rgba(148, 163, 184, 0.25)',
              background: '#0d1522',
              color: '#f8fafc',
              fontSize: '0.85rem',
            }}
          />
        </div>
      </div>

      {/* Grade de vídeos */}
      {filtered.length === 0 ? (
        <div
          style={{
            padding: '36px 20px',
            textAlign: 'center',
            borderRadius: '14px',
            background: '#0d1522',
            border: '1px solid rgba(148, 163, 184, 0.18)',
            color: '#94a3b8',
          }}
        >
          <Film size={28} style={{ opacity: 0.6, marginBottom: '8px' }} />
          <p style={{ margin: 0 }}>Nenhum tutorial encontrado para "{search}".</p>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
            gap: '14px',
          }}
        >
          {filtered.map((item) => {
            const isSelected = item.id === activeTutorial.id;
            const isWatched = watchedIds.includes(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTutorial(item)}
                style={{
                  textAlign: 'left',
                  padding: 0,
                  borderRadius: '14px',
                  overflow: 'hidden',
                  border: isSelected
                    ? '2px solid #7cf51a'
                    : '1px solid rgba(148, 163, 184, 0.2)',
                  background: isSelected ? 'rgba(22, 36, 26, 0.92)' : '#0d1522',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  transition: 'transform 0.16s ease, border-color 0.16s ease',
                  boxShadow: isSelected ? '0 0 24px rgba(124, 245, 26, 0.18)' : 'none',
                }}
              >
                {/* Miniatura */}
                <div style={{ position: 'relative', width: '100%', aspectRatio: '16 / 9', background: '#05080f', overflow: 'hidden' }}>
                  <img
                    src={item.posterUrl}
                    alt={`Tutorial ${item.title}`}
                    loading="lazy"
                    style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background: 'linear-gradient(180deg, rgba(5,8,15,0.12) 0%, rgba(5,8,15,0.62) 100%)',
                      display: 'grid',
                      placeItems: 'center',
                    }}
                  >
                    <div
                      style={{
                        width: '44px',
                        height: '44px',
                        borderRadius: '999px',
                        background: isSelected ? '#7cf51a' : 'rgba(15, 23, 42, 0.84)',
                        border: isSelected ? 'none' : '1.5px solid rgba(124, 245, 26, 0.8)',
                        color: isSelected ? '#05080f' : '#ffffff',
                        display: 'grid',
                        placeItems: 'center',
                        boxShadow: '0 6px 18px rgba(0,0,0,0.45)',
                      }}
                    >
                      <Play size={18} fill="currentColor" style={{ marginLeft: '2px' }} />
                    </div>
                  </div>

                  {/* Badge número */}
                  <span
                    style={{
                      position: 'absolute',
                      top: '8px',
                      left: '8px',
                      padding: '3px 8px',
                      borderRadius: '6px',
                      background: 'rgba(5, 8, 15, 0.84)',
                      border: '1px solid rgba(148, 163, 184, 0.28)',
                      color: '#e2e8f0',
                      fontSize: '0.7rem',
                      fontWeight: 800,
                    }}
                  >
                    #{item.number}
                  </span>

                  {/* Duração + Assistido */}
                  <span
                    style={{
                      position: 'absolute',
                      bottom: '8px',
                      right: '8px',
                      padding: '3px 8px',
                      borderRadius: '6px',
                      background: 'rgba(5, 8, 15, 0.86)',
                      color: '#f8fafc',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                    }}
                  >
                    {isWatched ? <CheckCircle2 size={12} style={{ color: '#7cf51a' }} /> : <Clock size={11} />}
                    {item.duration}
                  </span>
                </div>

                {/* Conteúdo do card */}
                <div style={{ padding: '12px 14px 14px', display: 'flex', flexDirection: 'column', gap: '5px', flex: 1 }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 700, color: '#7dd3fc', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    {item.categoryLabel}
                  </span>
                  <strong style={{ fontSize: '0.94rem', color: '#f8fafc', lineHeight: 1.3 }}>
                    {item.title}
                  </strong>
                  <span
                    style={{
                      fontSize: '0.78rem',
                      color: '#94a3b8',
                      lineHeight: 1.4,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {item.summary}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
