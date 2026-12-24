import { useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Box,
  Briefcase,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cookie,
  CreditCard,
  Flag,
  Gift,
  Hammer,
  Hexagon,
  ImageDown,
  Infinity as InfinityIcon,
  Layers,
  Mail,
  MapPin,
  Maximize2,
  MessageCircle,
  MonitorSmartphone,
  Palette,
  PenTool,
  Printer,
  Shapes,
  Sparkles,
  Wind,
  X,
} from 'lucide-react';
import { PLANO_ABA_GROUPS } from '../config/userNavigation';
import { SERVICE_TYPE_LABELS } from './ServiceProvidersList';
import type { AffiliateConfig, PlanoPublic, ServiceProviderProfile } from '../types';
import { EcoCommitmentBanner, SocialLinksRow, type PublicSocialLinksData } from './EcoCommitmentFooter';

interface ShotItem {
  src: string;
  label: string;
  caption: string;
}

interface ModuleStep {
  title: string;
  detail: string;
}

interface FeatureHighlight {
  label: string;
  text: string;
}

interface LandingModule {
  id: string;
  tabLabel: string;
  title: string;
  subtitle: string;
  icon: typeof Shapes;
  steps: ModuleStep[];
  shots: ShotItem[];
  highlights?: FeatureHighlight[];
}

const LANDING_MODULES: LandingModule[] = [
  {
    id: 'plotter-tacos',
    tabLabel: 'Plotar (Moldes Tacos)',
    title: 'Plotar (Moldes Tacos) — Fluxo Completo em 6 Etapas',
    subtitle:
      'Escolha entre 500 modelos disponíveis no catálogo, ajuste medidas em cm ou metros, faça o taqueamento com módulos editáveis, confira em 3D e exporte em escala 1:1 para plotter.',
    icon: Printer,
    steps: [
      { title: '1 - Medidas', detail: 'Escolha entre 500 modelos reais e defina o comprimento do gomo, quantidade de gomos e bainha lateral.' },
      { title: '2 - Conferência', detail: 'Conferência da silhueta e medidas do balão (largura máxima, altura, diâmetro/arame da boca, m² e m³).' },
      { title: '3 - Taqueamento & Geométricos', detail: 'Distribuição Progressiva, Variável, Geométricos (com círculo, meio círculo, lua, coração, prévia do gomo e 3D com zoom) ou Livre (M1..M20) + Assistente IA Carla.' },
      { title: '4 - Cones', detail: 'Divida os cortes em cones com trava por cone e ajuste fino acompanhando a silhueta e bainha.' },
      { title: '5 - Conferência 3D', detail: 'Gire o balão 360°, confira os cortes dos cones em laranja e posicione a logo (sistema, minha logo ou sem logo).' },
      { title: '6 - Impressão 1:1', detail: 'Configure a largura da bobina, Gomo inteiro ou Economizar papel, soma total de tacos por gomo, escolha Sem Logo / Minha Logo / Sistema, baixe o PDF 1:1 ou envie por e-mail.' },
    ],
    shots: [
      { src: '/landing/catalogo-moldes.webp', label: '500 Modelos Reais', caption: 'Catálogo com 500 modelos disponíveis dentro da aba Plotar (Moldes Tacos).' },
      { src: '/landing/plotter-tacos-modulos.webp', label: 'Taqueamento e Módulos', caption: 'Etapa 3 — Taqueamento Progressivo com módulos editáveis (M1 a M20) e contagem de tacos.' },
      { src: '/landing/plotter-tacos-zoom.webp', label: 'Zoom nos Tacos e Bainha', caption: 'Detalhe da Boca ao Bico com largura do gomo, bainha lateral de 1,0 cm e total de tacos.' },
      { src: '/landing/plotter-tacos-3d.webp', label: 'Conferência 3D', caption: 'Etapa 5 — Conferência 3D do molde taqueado com linhas laranjas dos cones e logo.' },
      { src: '/landing/plotter-tacos-pdf.webp', label: 'Impressão 1:1 Plotter', caption: 'Etapa 6 — Prévia em escala 1:1, bobina 90 cm, marca d’água, PDF, e-mail e galeria.' },
    ],
  },
  {
    id: 'bandeiras',
    tabLabel: 'Bandeiras (Tacos)',
    title: 'Bandeiras — Taqueamento de Imagem (Recorte + 5 Etapas)',
    subtitle:
      'Transforme qualquer foto ou desenho em bandeira pixelada pronta para cortar em tacos de papel de seda, com pintura numerada e divisão de PDF alinhada no taco.',
    icon: Flag,
    steps: [
      { title: 'Upload e Recorte', detail: 'Envie uma imagem nova ou importe um projeto pronto e recorte exatamente a área que deseja taquear.' },
      { title: '1. Cores', detail: 'Reduza cores automaticamente, crie moldura com espessura personalizada e retoque com Mover, Lápis, Conta-gotas e Desfazer.' },
      { title: '2. Numerar', detail: 'Ative os números de cada cor sobre os blocos da grade com legenda pronta e contagem total.' },
      { title: '3. Grades', detail: 'Visualize grades finas de blocos e marcação das folhas na escala.' },
      { title: '4. Folhas e Soma Total', detail: 'Cálculo automático da quantidade de folhas (70×50 cm) por cor e soma total geral de todos os tacos da bandeira.' },
      { title: '5. Dividir / Baixar PDF Limpo', detail: 'Baixe Inteira, Dividir em 2 ou em 4 com prévia cortada certinho na linha do taco (sem marca d’água indesejada no projeto), PNG ou E-mail.' },
    ],
    shots: [
      { src: '/landing/bandeira-recorte.webp', label: 'Recorte de Imagem', caption: 'Modal inicial de recorte livre antes de gerar a grade de tacos da bandeira.' },
      { src: '/landing/bandeira-cores.webp', label: '1. Cores e Moldura', caption: 'Redução de paleta, cor personalizada no Lápis, moldura e ferramentas de desenho.' },
      { src: '/landing/bandeira-numeracao.webp', label: '2. Numerar e Legenda', caption: 'Pintura numerada diretamente nos blocos com legenda de cores numerada à direita.' },
    ],
  },
  {
    id: 'painel',
    tabLabel: 'Painel e Letreiros',
    title: 'Painel e Letreiros — Vetorização e Malha (5 Etapas)',
    subtitle:
      'Carregue uma arte ou letreiro, escolha a malha (10 a 50 cm), alterne entre Quadrado e Bolinha (LED) e exporte pronto para montagem.',
    icon: MonitorSmartphone,
    steps: [
      { title: '1. Cores e Malha', detail: 'Defina o tamanho da malha (ex.: 20 cm), reduza cores, crie moldura em módulos e edite com Lápis e Conta-gotas.' },
      { title: 'Quadrado ou Bolinha (LED)', detail: 'Alterne na barra superior entre blocos quadrados ou visualização luminosa estilo Bolinha (LED).' },
      { title: '2. Numerar', detail: 'Exiba os números de cada cor sobre os módulos da grade para montagem sem erros.' },
      { title: '3. Grades · 4. Contagem Total', detail: 'Confira a tabela de cores com nome, código, contagem por cor e soma total geral de módulos.' },
      { title: '5. Exportar PDF Limpo / PNG', detail: 'Gere PDF inteiro ou dividido com prévia de corte alinhada na grade (projeto limpo sem nome no rodapé), PNG ou envie por e-mail.' },
    ],
    shots: [
      { src: '/landing/painel-led.webp', label: 'Modo Bolinha (LED)', caption: 'Painel em Malha 20 cm no modo Bolinha (LED) com barra de ferramentas completa.' },
      { src: '/landing/painel-cores.webp', label: 'Tabela de Cores', caption: 'Listagem completa das cores com contagem de módulos por cor.' },
    ],
  },
  {
    id: 'lanternagem',
    tabLabel: 'Lanternagem de Bojo',
    title: 'Lanternagem de Bojo — Grade Guiada e Projetos Salvos',
    subtitle:
      'Monte lanternagens do zero com medidas reais por gomo ou importe um projeto pronto 1:1 sem perder nitidez, pronto para aplicar em escala real no 3D.',
    icon: Hammer,
    steps: [
      { title: 'Configuração com Diagrama Real', detail: 'Defina quantidade de gomos, lanternas por gomo, lanternas subindo (altura) e distância entre lanternas (cm) a partir da reta do bojo.' },
      { title: 'Grade em Branco ou Importação 1:1', detail: 'Crie a grade em branco com divisórias azuis/vermelhas por gomo, importe projeto pronto (PNG/JPG/PDF/JSON) ou converta imagem para a grade.' },
      { title: 'Ferramentas de Edição e Repetição', detail: 'Use Mover, Lápis, Conta-gotas, Seleção, Copiar, Colar do lado, Repetir até o fim e Desfazer.' },
      { title: 'Cores, Numerar e Soma Total de Lanternas', detail: 'Troque cores, numere a grade, acompanhe a contagem por cor + soma total geral de lanternas no PDF e salve em Projetos Salvos.' },
      { title: 'Exportar PDF / PNG / E-mail', detail: 'Gere PDF de referência numerado com total de lanternas, baixe em PNG ou envie via e-mail.' },
    ],
    shots: [
      { src: '/landing/lanterna-config.webp', label: 'Diagrama e Medidas', caption: 'Tela inicial da Lanternagem de Bojo explicando reta do bojo, fileiras e escala em cm.' },
      { src: '/landing/lanterna-grade.webp', label: 'Grade por Gomo', caption: 'Grade em branco (64×16) com linhas azuis e vermelhas separando cada gomo.' },
      { src: '/landing/lanterna-editor.webp', label: 'Editor e Contagem', caption: 'Pintura de lanternas com seleção, repetição lateral e contagem automática por cor.' },
    ],
  },
  {
    id: 'estudio-3d',
    tabLabel: '3D e Fotos (9 Abas)',
    title: '3D e Fotos — Estúdio Completo do Balão (9 Abas Integradas)',
    subtitle:
      'Monte e visualize seu projeto completo em 3D com 9 ferramentas integradas: Modelos, Imagem HD, Leque (Lek), Lanternagem Acesa c/ malha fina, Bandeira, Biscoito, Cesto de Golfier, Gaiolas/Pratos em escala real e Cenário.',
    icon: Box,
    steps: [
      { title: '1. Modelos · 2. Imagem · 3. Lek', detail: 'Navegue pelas categorias e troque o molde 3D na hora, aplique arte nítida em escala real no balão ou ajuste leques com grade.' },
      { title: '4. Lanternagem Acesa & Malha Fina', detail: 'Carregue sua lanternagem em escala real, ative malha fina de linha real e acenda as lanterninhas (estilo tradicional ou redondinha LED).' },
      { title: '5. Bandeira · 6. Biscoito · 7. Cesto', detail: 'Adicione Bandeira, Biscoito de Golfier e a nova aba Cesto (use o Cesto de Golfier sozinho ou combinado com o Biscoito em 3D!).' },
      { title: '8. Fogos / Gaiolas e Pratos em Escala Real', detail: 'Use suas Gaiolas (com chapéu) e Pratos desenhados no sistema em escala real ou simule fogos espaçados abaixo do balão.' },
      { title: '9. Cenário, Foto HD e Vídeo 3D', detail: 'Alterne entre Dia (Sol), Tarde, Noite (Lua e Estrelas), Cidade + Céu, Nuvens ou Cor Sólida — baixe Foto HD ou grave Vídeo 10s.' },
    ],
    shots: [
      { src: '/landing/3d-cesto-lanterna-acesa.png', label: 'Lanternagem Acesa + Cesto 3D', caption: 'Novo 3D com malha fina, lanternas acesas luminosas, arte aplicada e Cesto de Golfier ativo.' },
      { src: '/landing/3d-modelos.webp', label: '1. Modelos 3D', caption: 'Seleção de modelos no cenário noturno com controle 360° e zoom.' },
      { src: '/landing/3d-lanterna-wire.webp', label: '4. Lanternagem + Fios', caption: 'Lanternagem de bojo em escala real com arte ativa e malha fina dos fios.' },
      { src: '/landing/3d-cenarios.webp', label: 'Cenário Noite e Cidade', caption: 'Cenário Noite (Lua e Estrelas) com Cidade + Céu e opções de baixar foto ou gravar vídeo de 10s.' },
      { src: '/landing/3d-fogos.webp', label: 'Fogos (Gaiolas/Pratos)', caption: 'Simulação animada de fogos abaixo do balão durante o cenário noturno.' },
      { src: '/landing/3d-arte.webp', label: 'Cor Sólida no Fundo', caption: 'Escolha qualquer cor de fundo personalizada para destacar a arte e capturar fotos limpas.' },
    ],
  },
  {
    id: 'reduzir-hd',
    tabLabel: 'Reduzir Imagem HD',
    title: 'Reduzir Imagem HD — Otimização em 3 Passos',
    subtitle:
      'Deixe fotos pesadas muito mais leves mantendo alta nitidez para abrir rápido em Bandeiras, Painéis, 3D ou enviar no WhatsApp.',
    icon: ImageDown,
    steps: [
      { title: '1. Escolha a foto', detail: 'Selecione qualquer PNG, JPG ou WebP pesado direto do celular ou computador.' },
      { title: '2. Ajuste rápido em 1 clique', detail: 'Use os presets prontos (Bandeira / Painel, 3D / WhatsApp ou Super leve) ou ajuste largura máxima, formato (WebP, PNG, JPEG) e qualidade.' },
      { title: 'Comparativo imediato', detail: 'Acompanhe tamanho original vs reduzido e dimensões finais (ex.: 129 KB → 23 KB, economia de 82%).' },
      { title: '3. Baixe ou envie direto', detail: 'Clique em Baixar imagem reduzida ou envie direto com 1 clique para Usar na aba Bandeira ou Usar na aba Painel.' },
    ],
    shots: [
      { src: '/landing/reduzir-hd-1.webp', label: 'Tela Inicial (3 Passos)', caption: 'Passo a passo simples na abertura de Reduzir Imagem HD.' },
      { src: '/landing/reduzir-hd-ajuste.webp', label: 'Presets e Qualidade', caption: 'Escolha presets de 1 clique, formato de saída WebP e qualidade.' },
      { src: '/landing/reduzir-hd-2.webp', label: 'Resultado (-82%)', caption: 'Comparativo de peso e dimensões com botões para usar direto em Bandeira ou Painel.' },
    ],
  },
  {
    id: 'plotter-leque',
    tabLabel: 'Plotar Leque (5 Etapas)',
    title: 'Plotar Leque (Riscado ou Taqueado) + Arte nos Gomos',
    subtitle:
      'Gere Leque Real ou Leque Reto em 5 etapas, importe um leque pronto com grade livre por cone e exporte riscado vetorial ou taqueado em escala 1:1.',
    icon: PenTool,
    steps: [
      { title: '1 · Medidas', detail: 'Defina o comprimento do gomo, quantidade de gomos e bainha lateral.' },
      { title: '2 · Taqueamento', detail: 'Escolha entre Leque Taqueado ou Leque Riscado (apenas risco).' },
      { title: '3 · Cones', detail: 'Ajuste a quantidade e a altura de cada cone do leque.' },
      { title: '4 · Leque + Arte nos Gomos', detail: 'Alterne entre Leque Real ou Leque Reto, ajuste partes por cone e insira Imagem normal ou Leque pronto (tudo em 1 imagem ou cones separados com grade livre curva).' },
      { title: '5 · Impressão', detail: 'Vetorize (2 a 16 cores), ative Apenas traços (risco p/ plotter), escolha Folha (A0–A4) ou Escala Real 1:1 por gomo, marca d’água e PDF/E-mail.' },
    ],
    shots: [],
    highlights: [
      { label: 'Leque Real ou Leque Reto', text: 'Curvatura natural do bojo ou tronco contínuo sem fendas.' },
      { label: 'Leque Pronto com Grade Livre', text: 'Encaixe cada cone individualmente com pontos livres na grade curva.' },
      { label: 'Modo Apenas Traços (Vetor)', text: 'Converte desenhos em risco vetorial limpo para plotter e corte em papel.' },
      { label: 'Escala Real 1:1 por Gomo', text: 'Gera gomos separados e numerados (Gomo 01, 02...) com marca d’água.' },
    ],
  },
  {
    id: 'biscoito-extras',
    tabLabel: 'Biscoito & Cesto de Golfier',
    title: 'Estúdio Biscoito & Cesto de Golfier — Desenho, Taqueado e 3D ao Vivo',
    subtitle:
      'Desenhe ou taqueie o Tampo Superior, a Lateral e o Cesto de Golfier (copo redondo, poligonal, pontas agudas ou formato do desenho) com prévia 3D em tempo real e molde 1:1 com bainha.',
    icon: Cookie,
    steps: [
      { title: '1. Biscoito · 2. Lateral · 3. Cesto de Golfier', detail: 'Edite separadamente o disco superior, as tiras laterais e o Cesto (redondo, poligonal, pontas agudas ou formato desenhado ex.: seta/estrela repetida).' },
      { title: 'Geométrico ou Taqueado Montado', detail: 'Use dezenas de desenhos geométricos prontos, rabisco livre + balde de tinta, Vetorizar (P&B), ou pinte no modo Taqueado Montado com repetições e contagem automática.' },
      { title: 'Prévia 3D ao Vivo & Enviar p/ 3D', detail: 'Gire em 3D enquanto desenha (Só Cesto, Só Biscoito ou Conjunto Completo) e envie direto para montar no Balão em 3D.' },
      { title: 'Projeto A4/A3 & Molde 1:1 c/ Bainha', detail: 'Baixe projeto em folha comum (A4/A3) ou molde taqueado/geométrico em Tamanho Real 1:1 já pronto com bainha.' },
    ],
    shots: [
      { src: '/landing/biscoito-cesto-3d.png', label: 'Cesto + Biscoito 3D ao Vivo', caption: 'Estúdio Biscoito & Cesto de Golfier no modo Taqueado com prévia 3D ao vivo e molde 1:1 c/ bainha.' },
    ],
  },
  {
    id: 'gaiolas-pratos',
    tabLabel: 'Gaiolas e Pratos (3D + 1:1)',
    title: 'Gaiolas e Pratos — Desenho Geométrico, Taqueado e 3D em Escala Real',
    subtitle:
      'Crie Pratos de fogos (por dentro e em volta) e Gaiolas completas (lados + chapéu cônico/sextavado) em Geométrico ou Taqueado, veja em 3D espaçado e exporte em escala real 1:1.',
    icon: Hexagon,
    steps: [
      { title: 'Escolha Prato ou Gaiola c/ Chapéu', detail: 'Configure formato (Redondo, Sextavado, Octogonal, Pontas Agudas ou Formato Livre), largura, altura do corpo, altura do chapéu e escala real em cm.' },
      { title: 'Geométrico c/ Balde & Modelos Pinterest', detail: 'Desenhe por dentro e por fora com linha, círculo, meio círculo, curvas, balde de tinta dentro de áreas fechadas, Vetorizar só risco ou escolha dezenas de desenhos prontos.' },
      { title: 'Taqueado Montado (Lados + Chapéu)', detail: 'Alterne para Taqueado Montado com repetições automáticas, pinte os taquinhos tanto das laterais quanto do chapéu e veja o chapéu em linha reta no 3D.' },
      { title: 'Prévia 3D Espaçada & Escala Real no Balão', detail: 'Veja os pratos distanciados um do outro em 3D para conferir cada desenho ou salve para aplicar diretamente abaixo do balão na aba 3D e Fotos.' },
      { title: 'Projeto A4/A3 & Molde 1:1 c/ Bainha', detail: 'Baixe PDF Projeto A4/A3, Molde Taqueado Pronto 1:1 c/ Bainha, PDF 1:1 vetorial, SVG ou PNG.' },
    ],
    shots: [
      { src: '/landing/gaiolas-pratos-3d.png', label: 'Gaiola Sextavada + Chapéu 3D', caption: 'Chapéu da 1ª Gaiola em Taqueado Montado com prévia 3D em tempo real e exportação 1:1 c/ bainha.' },
    ],
  },
  {
    id: 'pipa-art',
    tabLabel: 'Pipa e Art (Novo!)',
    title: 'Pipa e Art — Armação, URL Vetorizada, Taqueado e Molde da Forma 1:1',
    subtitle:
      'Monte Pipas (3 varetas), Raias e Peixinhos com medidas reais, bambu ou fibra em mm, dezenas de desenhos geométricos/taqueados, imagem por URL vetorizada e download do Molde + Forma de Madeira/MDF 1:1.',
    icon: Wind,
    steps: [
      { title: '1 · Armação (Pipa, Raia ou Peixinho)', detail: 'Regule vareta central, superior e inferior em Bambu ou Fibra (1.2 a 4.5 mm), distância de Bico/Caixa/Baixo, enverga, bainha externa e bainha entre tacos (3 mm, 5 mm, 6 cm...).' },
      { title: '2 · Geométricos, Taqueado & URL Vetorizada', detail: 'Escolha entre 12 padrões taqueados, 10 geométricos coloridos e 10 só risco — ou cole a URL de qualquer imagem e vetorize em Colorido Vetor, Linear (Só Risco) ou Taqueado arrastando dentro da pipa!' },
      { title: '3 · Papel Só Abaixo da 1ª Vareta', detail: 'Na Pipa normal, o papel e a arte ficam exatamente da 1ª vareta horizontal para baixo (bico superior aberto só na linha), já recortado na bainha externa e entre tacos.' },
      { title: '4 · Projeto + Molde Papel 1:1 + Molde da Forma 1:1', detail: 'Baixe PDF Projeto (consumo de seda 50×50 / 70×50 e cabresto), Molde do Papel 1:1 (Plotter/A4/A3) e o Molde da Forma de Pipa 1:1 com canaletas das varetas e alvos de preguinhos (⊕) p/ MDF!' },
    ],
    shots: [
      { src: '/landing/pipa-art-projeto.png', label: 'Projeto, Bainha & Forma 1:1', caption: 'Passo 3 da Pipa e Art com cálculo de taquinhos, bainha externa/entre tacos, Molde 1:1 e Forma 1:1.' },
      { src: '/landing/pipa-art-url-vetor.png', label: 'URL Vetorizada Linear / Colorida', caption: 'Imagem externa carregada pela URL e vetorizada em Linear (Só Risco) exatamente abaixo da 1ª vareta.' },
    ],
  },
  {
    id: 'projetos-balao',
    tabLabel: 'Projetos de Balão + Molde',
    title: 'Projetos de Balão — Estúdio Criativo de Tacos + Gerador de Molde + 3D',
    subtitle:
      'Crie projetos de balão do zero escolhendo tamanho (5 m+), gomos, tacos/gomo, tamanho real do taco (ex.: 3 cm) e placas customizadas (20×10) — com zoom no scroll, prévia 3D HD e geração direta de Molde.',
    icon: Palette,
    steps: [
      { title: '1 · Balão ou Grade Customizada', detail: 'Escolha tamanho do balão, gomos, tacos por gomo, tamanho do taco em cm (ex.: 3 cm), modo Corrido ou Repetição por Gomo, ou digite sua grade livre (ex.: 200×100).' },
      { title: '2 · Estúdio com Pincel e Paletas', detail: 'Desenhe com Pincel (1× a 5×), Balde de Tinta, Linha, Retângulo, Conta-gotas, Repetição, Espelhos, Zoom no Scroll e arraste com Botão Direito.' },
      { title: '3 · Placas, Dividido, Espaçado e Soma de Tacos', detail: 'Divida em placas customizadas (ex.: 20×10) ou tiras Divididas e Espaçadas (1, 2, 3, 4 cols, por gomo) com numeração e totais.' },
      { title: '4 · Prévia 3D HD + Criar Molde Pronto', detail: 'Veja o balão em 3D nítido com escala real do projeto (5 m+) e clique em Criar Molde para gerar o molde completo já taqueado no modelo escolhido!' },
      { title: '5 · Prévia p/ Cliente, PDF e E-mail', detail: 'Baixe em PDF/PNG/JSON ou envie direto por e-mail para o Cliente ou para a Gráfica.' },
    ],
    shots: [],
    highlights: [
      { label: 'Modo Repetição ou Corrido', text: 'Pinte 1 gomo e replique automaticamente nos demais ou faça desenho corrido na volta toda.' },
      { label: 'Taco em cm e Placas Customizadas', text: 'Configure taco de 3 cm, 4 cm, 5 cm e divida em placas exatas (ex.: 20×10 tacos).' },
      { label: 'Dividido e Espaçado p/ Cliente', text: 'Separe tiras/blocos com borda de destaque e numeração pronta para entrega.' },
      { label: 'Prévia 3D ao Vivo (Opcional)', text: 'Escolha o modelo visual do balão e veja cada pincelada aplicada em 3D na hora.' },
    ],
  },
];

interface BlueprintCardData {
  id: string;
  title: string;
  tag: string;
  icon: typeof Shapes;
  steps: string[];
  shot?: string;
  shotTitle?: string;
}

const ALL_TABS_BLUEPRINT: BlueprintCardData[] = [
  {
    id: 'moldes',
    title: 'Moldes (Galeria & Tabela)',
    tag: '500 Modelos + Tabela Própria',
    icon: Shapes,
    steps: [
      'Catálogo oficial com 500 modelos disponíveis por silhueta',
      'Galeria com Todos os moldes e Meus moldes salvos + PDF 1:1',
      'Adicionar sua Tabela de Molde com medidas e pontos manuais',
    ],
    shot: '/landing/catalogo-moldes.webp',
    shotTitle: 'Catálogo com 500 modelos disponíveis',
  },
  {
    id: 'plotter-tacos',
    title: 'Plotar (Moldes Tacos)',
    tag: '6 Etapas · IA Carla · 3D',
    icon: Printer,
    steps: [
      '1 - Medidas · 2 - Conferência · 3 - Taqueamento / Geométricos (com curvas e prévia 3D)',
      '4 - Cones · 5 - Conferência 3D com corte dos cones · IA Carla na conversa',
      '6 - Impressão 1:1 (bobina, total de tacos por gomo, Sem Logo / Minha Logo / Sistema)',
    ],
    shot: '/landing/plotter-tacos-3d.webp',
    shotTitle: 'Plotar Tacos — Conferência 3D com cortes dos cones',
  },
  {
    id: 'plotter-leque',
    title: 'Plotar Leque (Riscado ou Taqueado)',
    tag: '5 Etapas + Arte nos Gomos',
    icon: PenTool,
    steps: [
      '1 · Medidas · 2 · Taqueamento (Taqueado ou Liso) · 3 · Cones',
      '4 · Leque (Real ou Reto) + Imagem normal ou Leque pronto com grade livre',
      '5 · Impressão (Apenas traços vetorial, Folha A0–A4 ou Escala Real 1:1)',
    ],
  },
  {
    id: 'projetos-balao',
    title: 'Projetos de Balão (Estúdio + Molde + 3D)',
    tag: 'Taco cm · Placas · Criar Molde',
    icon: Palette,
    steps: [
      'Tamanho do balão (5m+), gomos, tacos/gomo, taco cm, Corrido ou Repetição',
      'Pincel (1×–5×), Balde, Espelhos, Zoom Scroll e Arraste Botão Direito',
      'Dividido/Espaçado, Prévia 3D HD e Criar Molde já pronto direto do projeto',
    ],
  },
  {
    id: 'bandeiras',
    title: 'Bandeiras (Tacos)',
    tag: 'Recorte + Soma Total Tacos',
    icon: Flag,
    steps: [
      'Upload e Recorte livre · 1. Cores, Lápis, Conta-gotas e Moldura',
      '2. Numerar na grade · 3. Grades · 4. Folhas (70×50) + soma total de tacos',
      '5. Dividir PDF limpo sem logo (1, 2 ou 4 partes na linha do taco) ou E-mail',
    ],
    shot: '/landing/bandeira-numeracao.webp',
    shotTitle: 'Bandeiras — Pintura numerada na grade e legenda de cores',
  },
  {
    id: 'painel',
    title: 'Painel e Letreiros',
    tag: 'Quadrado ou Bolinha LED',
    icon: MonitorSmartphone,
    steps: [
      '1. Cores e malha (10–50 cm) com modo Quadrado ou Bolinha (LED)',
      '2. Numerar · 3. Grades · 4. Contagem e soma total exata de módulos por cor',
      '5. Exportar PDF limpo (sem logo), PNG ou enviar direto por E-mail',
    ],
    shot: '/landing/painel-led.webp',
    shotTitle: 'Painel e Letreiros — Modo Bolinha (LED)',
  },
  {
    id: 'lanternagem',
    title: 'Lanternagem de Bojo',
    tag: 'Grade + Soma Lanternas + LED 3D',
    icon: Hammer,
    steps: [
      'Configuração por gomos, lanternas/gomo, fileiras e distância (cm)',
      'Importar projeto pronto 1:1 ou pintar com Seleção, Copiar e Repetir',
      'Contagem por cor + soma total de lanternas no PDF + efeito aceso no 3D',
    ],
    shot: '/landing/lanterna-editor.webp',
    shotTitle: 'Lanternagem de Bojo — Editor ativo e contagem por cor',
  },
  {
    id: 'biscoito',
    title: 'Biscoito & Cesto de Golfier',
    tag: 'Tampo + Lateral + Cesto 3D',
    icon: Cookie,
    steps: [
      'Edite Biscoito (Tampo), Lateral e Cesto de Golfier (redondo, pontas ou formato desenhado)',
      'Desenho Geométrico + Balde de Tinta ou Taqueado Montado c/ prévia 3D ao vivo',
      'Exporte Projeto A4/A3, Molde 1:1 c/ Bainha e aplique no Balão em 3D',
    ],
    shot: '/landing/biscoito-cesto-3d.png',
    shotTitle: 'Biscoito & Cesto de Golfier — Estúdio Taqueado com 3D ao vivo',
  },
  {
    id: 'gaiolas-pratos',
    title: 'Gaiolas e Pratos',
    tag: 'Desenho + Taqueado + 3D 1:1',
    icon: Hexagon,
    steps: [
      'Crie Pratos (por dentro/em volta) ou Gaiolas + Chapéu com medidas reais em cm',
      'Geométrico c/ Balde de Tinta e modelos prontos ou Taqueado Montado c/ repetições',
      'Prévia 3D espaçada, uso direto no 3D e PDF Projeto A4/A3 + Molde 1:1 c/ Bainha',
    ],
    shot: '/landing/gaiolas-pratos-3d.png',
    shotTitle: 'Gaiolas e Pratos — Chapéu da 1ª Gaiola em Taqueado e 3D ao vivo',
  },
  {
    id: 'pipa-art',
    title: 'Pipa e Art (Pipas, Raias e Peixinhos)',
    tag: 'URL Vetorizada + Forma 1:1 MDF',
    icon: Wind,
    steps: [
      'Regule varetas Bambu/Fibra (mm), bico aberto só na linha e bainha externa + entre tacos',
      '12 taqueados + 20 geométricos ou cole URL de imagem e vetorize em Colorido ou Só Risco',
      'Baixe Projeto A4/A3, Molde do Papel 1:1 e Molde da Forma 1:1 (canaletas + preguinhos p/ MDF)',
    ],
    shot: '/landing/pipa-art-projeto.png',
    shotTitle: 'Pipa e Art — Projeto, Molde 1:1 c/ Bainha e Forma de Pipa p/ Madeira/MDF',
  },
  {
    id: '3d',
    title: '3D e Fotos (9 Abas)',
    tag: 'Cesto + Lanternas Acesas + Vídeo 10s',
    icon: Box,
    steps: [
      'Modelos · Imagem HD · Lek · Lanternagem (malha fina + lanternas acesas LED)',
      'Bandeira · Biscoito · nova aba Cesto (c/ ou s/ Biscoito) · Gaiolas/Pratos reais',
      'Cenário Dia/Tarde/Noite/Cidade/Nuvens + Baixar Foto HD e Vídeo 10s',
    ],
    shot: '/landing/3d-cesto-lanterna-acesa.png',
    shotTitle: '3D e Fotos — Malha fina, Lanternas acesas e Cesto de Golfier ativo',
  },
  {
    id: 'reduzir',
    title: 'Reduzir Imagem HD & Créditos',
    tag: 'Otimização + App + Avisos',
    icon: CreditCard,
    steps: [
      'Reduzir Imagem HD em 3 passos (presets Bandeira/3D/Super leve)',
      'Envio em 1 clique para Bandeira ou Painel + comparativo de peso',
      'Créditos via Pix/Cartão (acima R$ 5) para Minha Logo + App PWA c/ Push',
    ],
    shot: '/landing/reduzir-hd-2.webp',
    shotTitle: 'Reduzir Imagem HD — Comparativo real com redução de 82%',
  },
];

interface LandingShowcaseProps {
  publicPlanos: PlanoPublic[];
  publicProviders?: ServiceProviderProfile[];
  affiliateConfig?: AffiliateConfig | null;
  socialLinks?: PublicSocialLinksData | null;
  onGoRegister: () => void;
}

const PLANO_ABA_RICH_COPY: Record<string, { badge: string; accent: string; detail: string }> = {
  moldes: {
    badge: '+500 MODELOS',
    accent: '#38bdf8',
    detail:
      'Acesso liberado a mais de 500 moldes disponíveis no nosso banco de dados oficial (Pião, Modelado, Lapidado, Truff, Careca e Gotinha) + cadastro ilimitado da sua própria tabela.',
  },
  'plotter-tacos': {
    badge: 'CRIAÇÃO ILIMITADA',
    accent: '#2dd4bf',
    detail:
      'Crie e imprima moldes taqueados sem limite mensal: 6 etapas reais, módulos editáveis (M1..M20), cones, conferência 3D, Assistente IA Carla e PDF em escala real 1:1 para plotter.',
  },
  'plotter-riscado': {
    badge: 'ESCALA REAL 1:1',
    accent: '#a78bfa',
    detail:
      'Gere leque real ou leque reto (taqueado ou liso), encaixe leques prontos com grade curva livre, vetorize em Apenas Traços e exporte gomos separados 1:1 sem limites.',
  },
  bandeiras: {
    badge: 'IMPRESSÃO ILIMITADA',
    accent: '#f59e0b',
    detail:
      'Transforme qualquer foto ou escudo em bandeira taqueada pixelada com pintura numerada, cálculo exato de folhas (70×50 cm) por cor e PDF dividido certinho na linha do taco.',
  },
  'painel-letreiros': {
    badge: 'MODO LED + MALHA',
    accent: '#fb7185',
    detail:
      'Vetorize letreiros e painéis na malha ideal (10 a 50 cm), visualize em bloco Quadrado ou Bolinha (LED) e exporte contagem de módulos + PDF/PNG inteiro ou dividido.',
  },
  '3d-fotos': {
    badge: '9 ABAS + VÍDEO 10S',
    accent: '#60a5fa',
    detail:
      'Estúdio 3D em 360° com Modelos, Imagem, Lek, Lanternagem acesa c/ malha fina, Bandeira, Biscoito, Cesto de Golfier, Gaiolas/Pratos reais e cenários Dia/Noite + Foto HD e Vídeo 10s.',
  },
  'reduzir-imagem': {
    badge: 'OTIMIZAÇÃO HD',
    accent: '#34d399',
    detail:
      'Comprima fotos pesadas mantendo a nitidez para trabalhar mais rápido em Bandeiras, Painel ou 3D — comparação de peso em tempo real antes e depois.',
  },
  acabamentos: {
    badge: 'BOJO + GAIOLA + PIPA',
    accent: '#fbbf24',
    detail:
      'Libera todas as ferramentas de acabamentos e pipa: Lanternagem de Bojo (soma total de lanternas), Biscoito & Cesto de Golfier 3D, Gaiolas & Pratos (3D/1:1) e Pipa e Art c/ Forma 1:1.',
  },
};

export function LandingShowcase({
  publicPlanos,
  publicProviders = [],
  affiliateConfig = null,
  socialLinks,
  onGoRegister,
}: LandingShowcaseProps) {
  const [activeModId, setActiveModId] = useState<string>(LANDING_MODULES[0].id);
  const [shotIdx, setShotIdx] = useState(0);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);
  const providersTrackRef = useRef<HTMLDivElement | null>(null);

  const scrollProviders = (dir: -1 | 1) => {
    const el = providersTrackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 340, behavior: 'smooth' });
  };

  const activeMod = LANDING_MODULES.find((m) => m.id === activeModId) ?? LANDING_MODULES[0];
  const currentShot = activeMod.shots[shotIdx] ?? activeMod.shots[0] ?? null;

  const handleSelectMod = (id: string) => {
    setActiveModId(id);
    setShotIdx(0);
  };

  return (
    <>
      {/* SEÇÃO 1: EXPLORADOR INTERATIVO POR MÓDULO E ETAPAS */}
      <section id="ferramentas" className="lp-section">
        <div className="lp-wrap">
          <div className="lp-section-head">
            <span className="lp-section-kicker">
              <Sparkles size={13} /> Sistema Completo por Dentro
            </span>
            <h2>Explore cada aba e veja telas reais do sistema</h2>
            <p>
              Selecione uma ferramenta abaixo para ver todas as etapas reais de trabalho — do cálculo das medidas até a
              impressão 1:1 para plotter, bandeiras numeradas, lanternagem de bojo e estúdio 3D.
            </p>
          </div>

          <div className="lp-mod-tabs" role="tablist">
            {LANDING_MODULES.map((mod) => {
              const Icon = mod.icon;
              const isActive = mod.id === activeMod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`lp-mod-tab ${isActive ? 'active' : ''}`}
                  onClick={() => handleSelectMod(mod.id)}
                >
                  <Icon size={16} />
                  <span>{mod.tabLabel}</span>
                </button>
              );
            })}
          </div>

          <div className="lp-explorer-panel">
            <div className="lp-explorer-steps">
              <div className="lp-explorer-title">
                <h3>{activeMod.title}</h3>
                <p>{activeMod.subtitle}</p>
              </div>

              <div className="lp-step-list">
                {activeMod.steps.map((st, idx) => (
                  <div key={st.title} className="lp-step-item">
                    <span className="lp-step-num">{idx + 1}</span>
                    <div className="lp-step-text">
                      <strong>{st.title}</strong>
                      <span>{st.detail}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lp-explorer-media">
              {currentShot ? (
                <>
                  <div className="lp-browser-frame">
                    <div className="lp-browser-bar">
                      <span className="lp-browser-dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                      <span className="lp-browser-caption">{currentShot.caption}</span>
                      <button
                        type="button"
                        className="lp-zoom-btn"
                        onClick={() => setLightbox({ src: currentShot.src, title: currentShot.caption })}
                      >
                        <Maximize2 size={12} /> Ampliar
                      </button>
                    </div>
                    <div
                      className="lp-shot-stage"
                      onClick={() => setLightbox({ src: currentShot.src, title: currentShot.caption })}
                    >
                      <img src={currentShot.src} alt={currentShot.label} loading="lazy" />
                    </div>
                  </div>

                  {activeMod.shots.length > 1 && (
                    <div className="lp-shot-thumbs">
                      {activeMod.shots.map((sh, i) => (
                        <button
                          key={sh.src}
                          type="button"
                          className={`lp-shot-thumb ${i === shotIdx ? 'active' : ''}`}
                          onClick={() => setShotIdx(i)}
                        >
                          <img src={sh.src} alt={sh.label} loading="lazy" />
                          <span>{sh.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="lp-no-shot-panel">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                    <strong style={{ fontSize: '15px', color: '#f8fafc' }}>
                      Recursos incluídos nesta aba do sistema
                    </strong>
                    <span className="lp-section-kicker" style={{ margin: 0 }}>
                      100% Real
                    </span>
                  </div>
                  <div className="lp-no-shot-grid">
                    {(activeMod.highlights ?? []).map((item) => (
                      <div key={item.label} className="lp-no-shot-box">
                        <strong>{item.label}</strong>
                        <span>{item.text}</span>
                      </div>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="lp-btn-primary"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={onGoRegister}
                  >
                    Criar conta para usar esta ferramenta <ArrowRight size={15} />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* SEÇÃO 2: TODAS AS ABAS E ETAPAS EM VISÃO RÁPIDA */}
      <section id="etapas" className="lp-section">
        <div className="lp-wrap">
          <div className="lp-section-head">
            <span className="lp-section-kicker">Mapa Completo do Sistema</span>
            <h2>Todas as abas e etapas em um único lugar</h2>
            <p>
              Cada aba foi construída para facilitar todas as medidas e impressões da sua oficina no computador, tablet
              ou celular. Clique nas capturas reais abaixo para ampliar.
            </p>
          </div>

          <div className="lp-tabs-blueprint">
            {ALL_TABS_BLUEPRINT.map((card) => {
              const Icon = card.icon;
              return (
                <article key={card.id} className="lp-blueprint-card">
                  <div className="lp-bp-head">
                    <div className="lp-bp-icon">
                      <Icon size={20} />
                    </div>
                    <div>
                      <h3>{card.title}</h3>
                      <span>{card.tag}</span>
                    </div>
                  </div>

                  <ol className="lp-bp-steps">
                    {card.steps.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ol>

                  {card.shot && (
                    <div
                      className="lp-bp-preview"
                      onClick={() => setLightbox({ src: card.shot!, title: card.shotTitle ?? card.title })}
                    >
                      <img src={card.shot} alt={card.shotTitle ?? card.title} loading="lazy" />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* SEÇÃO 3: DESTAQUE INTELIGÊNCIA ARTIFICIAL — MEDIDA, LAUDO E COMPRA AVULSA */}
      <section id="ia-laudo" className="lp-section">
        <div className="lp-wrap">
          <div className="lp-ai-banner">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <span
                className="lp-section-kicker"
                style={{
                  background: 'rgba(139, 92, 246, 0.2)',
                  borderColor: 'rgba(167, 139, 250, 0.5)',
                  color: '#ddd6fe',
                }}
              >
                <Bot size={14} /> Inteligência Artificial Exclusiva
              </span>

              <div className="lp-ai-speech-wrap">
                <div className="lp-ai-avatar-ring" aria-hidden="true">
                  <Bot size={24} />
                </div>
                <div className="lp-ai-speech-bubble">
                  <strong>IA do Alisson Projetos falando:</strong> “Olá! Não quer assinar o sistema agora? Sem problema!
                  Clique no botão abaixo para conversar comigo — eu calculo as medidas, gero o <strong>laudo técnico</strong>{' '}
                  e você pode <strong>comprar apenas o seu molde separadamente</strong> na hora!”
                </div>
              </div>

              <h2 style={{ margin: 0, fontSize: 'clamp(1.45rem, 2.5vw, 2.05rem)', fontWeight: 900, color: '#fff' }}>
                Compre seu molde avulso e gere seu laudo com nossa IA
              </h2>

              <a href="/solicitar-molde" className="lp-ai-spotlight-btn">
                <span className="lp-ai-btn-left">
                  <span className="lp-ai-icon-orb">
                    <Bot size={24} />
                  </span>
                  <span className="lp-ai-btn-copy">
                    <span className="lp-ai-tag-row">
                      <span className="lp-ai-dot" />
                      Botão para Acessar a IA · Não precisa assinar plano
                    </span>
                    <strong>Acessar Inteligência Artificial e Gerar Laudo</strong>
                    <small>Clique aqui para calcular medidas, gerar laudo e comprar seu molde separado</small>
                  </span>
                </span>
                <span className="lp-ai-action-pill">
                  Abrir IA <ArrowRight size={15} />
                </span>
              </a>
            </div>

            <div className="lp-ai-steps-grid">
              <div className="lp-ai-mini-card">
                <strong>1. Escolha o Modelo Oficial</strong>
                <span>Selecione qualquer modelo disponível para iniciar seu pedido com a IA.</span>
              </div>
              <div className="lp-ai-mini-card">
                <strong>2. Converse com a IA</strong>
                <span>Informe altura, gomos e bainha para a nossa IA calcular tudo automaticamente.</span>
              </div>
              <div className="lp-ai-mini-card">
                <strong>3. Gere o Laudo de Medidas</strong>
                <span>Confira largura do gomo, boca, arame, área e volume antes de concluir.</span>
              </div>
              <div className="lp-ai-mini-card">
                <strong>4. Compre Só o Molde</strong>
                <span>Pague avulso sem assinar plano e receba o arquivo 1:1 + chave de acesso.</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SEÇÃO 4: PLANO E TODAS AS ABAS INCLUSAS */}
      {publicPlanos.length > 0 && (
        <section id="planos" className="lp-section lp-plans-section-glow">
          <div className="lp-wrap">
            <div className="lp-section-head">
              <span className="lp-section-kicker lp-kicker-vibrant">
                <Sparkles size={13} /> Plano Completo · Liberação Imediata
              </span>
              <h2>Criação e impressão de moldes ilimitadas em um único plano</h2>
              <p>
                Assine uma única vez por período e libere todo o sistema profissional: mais de 500 moldes disponíveis no banco de dados,
                Inteligência Artificial, Estúdio 3D e exportação em escala real 1:1 no computador, tablet e celular.
              </p>
            </div>

            <div className="lp-plans-grid">
              {publicPlanos.map((plano) => {
                const includedAbas = PLANO_ABA_GROUPS.filter(
                  (g) => plano.abas.length === 0 || plano.abas.includes(g.id)
                );
                return (
                  <div key={plano.id} className="lp-plan-card lp-plan-card-detailed">
                    <div className="lp-plan-top-row">
                      <div>
                        <span className="lp-plan-eyebrow">
                          <Sparkles size={12} /> Acesso Oficial Completo · Todos os Recursos Liberados
                        </span>
                        <h3>{plano.nome}</h3>
                        <p className="lp-plan-subheadline">
                          Ideal para projetistas, equipes e gráficas: produza sem travas, salve na nuvem e exporte arquivos prontos para plotagem.
                        </p>
                      </div>
                      <div className="lp-plan-price-box">
                        <span className="lp-plan-price-badge">Tudo incluso</span>
                        <div className="lp-plan-price">
                          R$ {Number(plano.valor).toFixed(2).replace('.', ',')}
                        </div>
                        <span className="lp-plan-days">
                          por {plano.dias_acesso} dias de acesso total
                        </span>
                      </div>
                    </div>

                    <div className="lp-plan-super-grid">
                      <div className="lp-plan-super-card is-cyan">
                        <InfinityIcon size={20} color="#38bdf8" />
                        <div>
                          <strong>Impressão de Moldes Ilimitada</strong>
                          <span>Gere e baixe quantos PDFs 1:1 em bobina ou economizando papel quiser.</span>
                        </div>
                      </div>
                      <div className="lp-plan-super-card is-emerald">
                        <Layers size={20} color="#34d399" />
                        <div>
                          <strong>Criação de Moldes &amp; Projetos Ilimitada</strong>
                          <span>Monte projetos taqueados, riscados, projetos de balão do zero, bandeiras e letreiros sem limites.</span>
                        </div>
                      </div>
                      <div className="lp-plan-super-card is-amber">
                        <Shapes size={20} color="#fbbf24" />
                        <div>
                          <strong>+500 Moldes no Banco de Dados</strong>
                          <span>Biblioteca oficial pronta + espaço para cadastrar suas próprias tabelas.</span>
                        </div>
                      </div>
                      <div className="lp-plan-super-card is-violet">
                        <Bot size={20} color="#c084fc" />
                        <div>
                          <strong>
                            {plano.carla_ia ? 'IA Carla + Estúdio 3D + App PWA' : 'Estúdio 3D + App PWA no Celular'}
                          </strong>
                          <span>
                            {plano.carla_ia
                              ? 'Assistente IA para montar tacos na conversa, 3D 360° e aplicativo mobile.'
                              : 'Conferência 3D 360° com corte de cones, fotos HD e aplicativo mobile.'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="lp-plan-highlights">
                      <span>
                        <CheckCircle2 size={14} color="#34d399" /> Acesso no computador, tablet e App no celular
                      </span>
                      <span>
                        <CheckCircle2 size={14} color="#34d399" /> {includedAbas.length} ferramentas oficiais inclusas abaixo
                      </span>
                      <span>
                        <CheckCircle2 size={14} color="#34d399" /> Ativação na hora via Pix ou Cartão de Crédito
                      </span>
                      {plano.carla_ia && (
                        <span style={{ color: '#e9d5ff' }}>
                          <Bot size={14} color="#c084fc" /> Assistente IA Carla liberada sem custo extra
                        </span>
                      )}
                    </div>

                    <div className="lp-plan-abas-section">
                      <div className="lp-plan-abas-heading">
                        <Sparkles size={15} color="#38bdf8" /> Veja tudo o que cada aba do sistema libera para você:
                      </div>
                      <div className="lp-plan-abas-grid">
                        {includedAbas.map((aba) => {
                          const Icon = aba.icon;
                          const rich = PLANO_ABA_RICH_COPY[aba.id];
                          const accent = rich?.accent ?? '#38bdf8';
                          return (
                            <div
                              key={aba.id}
                              className="lp-plan-aba-item"
                              style={{ ['--aba-accent' as string]: accent }}
                            >
                              <span
                                className="lp-plan-aba-icon"
                                style={{
                                  background: `${accent}1f`,
                                  borderColor: `${accent}55`,
                                  color: accent,
                                }}
                              >
                                <Icon size={18} />
                              </span>
                              <div className="lp-plan-aba-body">
                                <div className="lp-plan-aba-title-row">
                                  <strong>{aba.label}</strong>
                                  {rich?.badge && (
                                    <span
                                      className="lp-plan-aba-badge"
                                      style={{
                                        color: accent,
                                        background: `${accent}1a`,
                                        borderColor: `${accent}44`,
                                      }}
                                    >
                                      {rich.badge}
                                    </span>
                                  )}
                                </div>
                                <p>{rich?.detail ?? aba.description}</p>
                              </div>
                            </div>
                          );
                        })}
                        <div
                          className="lp-plan-aba-item"
                          style={{ ['--aba-accent' as string]: '#c084fc' }}
                        >
                          <span
                            className="lp-plan-aba-icon"
                            style={{
                              background: '#c084fc1f',
                              borderColor: '#c084fc55',
                              color: '#c084fc',
                            }}
                          >
                            <Palette size={18} />
                          </span>
                          <div className="lp-plan-aba-body">
                            <div className="lp-plan-aba-title-row">
                              <strong>Projetos de Balão (Estúdio + Molde + 3D)</strong>
                              <span
                                className="lp-plan-aba-badge"
                                style={{
                                  color: '#c084fc',
                                  background: '#c084fc1a',
                                  borderColor: '#c084fc44',
                                }}
                              >
                                ESTÚDIO + MOLDE + 3D
                              </span>
                            </div>
                            <p>
                              Crie projetos de balão do zero por tamanho (5m+), gomos, tacos por gomo, tamanho do taco (3 cm), placas customizadas (20×10), Dividido e Espaçado, Prévia 3D HD, Criar Molde pronto e envio por e-mail.
                            </p>
                          </div>
                        </div>
                        <div
                          className="lp-plan-aba-item"
                          style={{ ['--aba-accent' as string]: '#f59e0b' }}
                        >
                          <span
                            className="lp-plan-aba-icon"
                            style={{
                              background: '#f59e0b1f',
                              borderColor: '#f59e0b55',
                              color: '#f59e0b',
                            }}
                          >
                            <Cookie size={18} />
                          </span>
                          <div className="lp-plan-aba-body">
                            <div className="lp-plan-aba-title-row">
                              <strong>Biscoito &amp; Cesto de Golfier</strong>
                              <span
                                className="lp-plan-aba-badge"
                                style={{
                                  color: '#f59e0b',
                                  background: '#f59e0b1a',
                                  borderColor: '#f59e0b44',
                                }}
                              >
                                3D AO VIVO + 1:1
                              </span>
                            </div>
                            <p>
                              Crie Tampo, Lateral e Cesto de Golfier (redondo, pontas agudas ou formato desenhado) em Geométrico ou Taqueado Montado, visualize em 3D, use no Balão 3D e baixe Projeto A4/A3 ou Molde 1:1 c/ bainha.
                            </p>
                          </div>
                        </div>
                        <div
                          className="lp-plan-aba-item"
                          style={{ ['--aba-accent' as string]: '#2dd4bf' }}
                        >
                          <span
                            className="lp-plan-aba-icon"
                            style={{
                              background: '#2dd4bf1f',
                              borderColor: '#2dd4bf55',
                              color: '#2dd4bf',
                            }}
                          >
                            <Hexagon size={18} />
                          </span>
                          <div className="lp-plan-aba-body">
                            <div className="lp-plan-aba-title-row">
                              <strong>Gaiolas e Pratos (Escala Real)</strong>
                              <span
                                className="lp-plan-aba-badge"
                                style={{
                                  color: '#2dd4bf',
                                  background: '#2dd4bf1a',
                                  borderColor: '#2dd4bf44',
                                }}
                              >
                                NOVO · 3D + 1:1
                              </span>
                            </div>
                            <p>
                              Desenhe Pratos (por dentro e em volta) e Gaiolas + Chapéu em Geométrico (c/ balde e modelos prontos) ou Taqueado Montado, veja em 3D espaçado, aplique em escala real no 3D e baixe o Molde 1:1 c/ bainha.
                            </p>
                          </div>
                        </div>
                        <div
                          className="lp-plan-aba-item"
                          style={{ ['--aba-accent' as string]: '#38bdf8' }}
                        >
                          <span
                            className="lp-plan-aba-icon"
                            style={{
                              background: '#38bdf81f',
                              borderColor: '#38bdf855',
                              color: '#38bdf8',
                            }}
                          >
                            <Wind size={18} />
                          </span>
                          <div className="lp-plan-aba-body">
                            <div className="lp-plan-aba-title-row">
                              <strong>Pipa e Art (Armação + URL + Forma 1:1)</strong>
                              <span
                                className="lp-plan-aba-badge"
                                style={{
                                  color: '#38bdf8',
                                  background: '#38bdf81a',
                                  borderColor: '#38bdf844',
                                }}
                              >
                                NOVO · FORMA + MOLDE
                              </span>
                            </div>
                            <p>
                              Monte Pipas, Raias e Peixinhos regulando varetas de Bambu/Fibra em mm, 12 taqueados, 20 geométricos, Imagem por URL vetorizada (Colorido ou Linear Só Risco), Projeto A4/A3, Molde 1:1 c/ bainha externa + entre tacos e Molde da Forma p/ MDF!
                            </p>
                          </div>
                        </div>
                        <div
                          className="lp-plan-aba-item"
                          style={{ ['--aba-accent' as string]: '#34d399' }}
                        >
                          <span
                            className="lp-plan-aba-icon"
                            style={{
                              background: '#34d3991f',
                              borderColor: '#34d39955',
                              color: '#34d399',
                            }}
                          >
                            <Briefcase size={18} />
                          </span>
                          <div className="lp-plan-aba-body">
                            <div className="lp-plan-aba-title-row">
                              <strong>Seja um prestador de serviço</strong>
                              <span
                                className="lp-plan-aba-badge"
                                style={{
                                  color: '#34d399',
                                  background: '#34d3991a',
                                  borderColor: '#34d39944',
                                }}
                              >
                                VITRINE & RENDA
                              </span>
                            </div>
                            <p>
                              Divulgue seus serviços de projetos ou impressão com WhatsApp direto no carrossel inicial, na aba do usuário e para clientes de Moldes Avulsos.
                            </p>
                          </div>
                        </div>
                        <div
                          className="lp-plan-aba-item"
                          style={{ ['--aba-accent' as string]: '#fbbf24' }}
                        >
                          <span
                            className="lp-plan-aba-icon"
                            style={{
                              background: '#fbbf241f',
                              borderColor: '#fbbf2455',
                              color: '#fbbf24',
                            }}
                          >
                            <Gift size={18} />
                          </span>
                          <div className="lp-plan-aba-body">
                            <div className="lp-plan-aba-title-row">
                              <strong>Seja Afiliado</strong>
                              <span
                                className="lp-plan-aba-badge"
                                style={{
                                  color: '#fbbf24',
                                  background: '#fbbf241a',
                                  borderColor: '#fbbf2444',
                                }}
                              >
                                GANHE NO PIX
                              </span>
                            </div>
                            <p>
                              Compartilhe seu link exclusivo e ganhe comissão na ativação do plano de cada indicado, com painel de saldo, dados Pix e saque direto.
                            </p>
                          </div>
                        </div>
                        <div
                          className="lp-plan-aba-item"
                          style={{ ['--aba-accent' as string]: '#38bdf8' }}
                        >
                          <span
                            className="lp-plan-aba-icon"
                            style={{
                              background: '#38bdf81f',
                              borderColor: '#38bdf855',
                              color: '#38bdf8',
                            }}
                          >
                            <MonitorSmartphone size={18} />
                          </span>
                          <div className="lp-plan-aba-body">
                            <div className="lp-plan-aba-title-row">
                              <strong>Baixar App &amp; Avisos Push</strong>
                              <span
                                className="lp-plan-aba-badge"
                                style={{
                                  color: '#38bdf8',
                                  background: '#38bdf81a',
                                  borderColor: '#38bdf844',
                                }}
                              >
                                ANDROID / IOS / PC
                              </span>
                            </div>
                            <p>
                              Instale o aplicativo oficial na tela inicial do celular e receba notificações instantâneas de atualizações e avisos mesmo com o app fechado.
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="lp-btn-primary lp-plan-cta-btn"
                      onClick={onGoRegister}
                    >
                      Quero assinar agora por R$ {Number(plano.valor).toFixed(2).replace('.', ',')} · Acesso Ilimitado <ArrowRight size={17} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* SEÇÃO 5: CARROSSEL DE PRESTADORES DE SERVIÇO */}
      <section id="prestadores" className="lp-section">
        <div className="lp-wrap">
          <div className="lp-providers-head-row">
            <div className="lp-section-head" style={{ marginBottom: 0 }}>
              <span className="lp-section-kicker">
                <Briefcase size={13} /> Rede de Profissionais e Gráficas
              </span>
              <h2>Prestação de Serviços &amp; Profissionais Verificados</h2>
              <p>
                Precisa de ajuda ou quer faturar com projetos? Contrate quem já domina o sistema para criar seu projeto
                (taqueado ou riscado) ou imprimir seu molde em escala real 1:1 — ou divulgue seu próprio serviço no sistema.
              </p>
            </div>

            {publicProviders.length > 0 && (
              <div className="lp-carousel-arrows">
                <button type="button" onClick={() => scrollProviders(-1)} aria-label="Anterior">
                  <ChevronLeft size={18} />
                </button>
                <button type="button" onClick={() => scrollProviders(1)} aria-label="Próximo">
                  <ChevronRight size={18} />
                </button>
              </div>
            )}
          </div>

          {publicProviders.length === 0 ? (
            <div className="lp-providers-empty-cta">
              <div>
                <strong>Seja o primeiro prestador de serviço em destaque aqui!</strong>
                <p>
                  Crie sua conta, acesse a aba <strong>Seja um prestador de serviço</strong>, cadastre seus serviços, cidade e WhatsApp para aparecer neste carrossel e para quem comprar moldes avulsos.
                </p>
              </div>
              <button type="button" className="lp-btn-primary" onClick={onGoRegister}>
                Quero divulgar meus serviços <ArrowRight size={15} />
              </button>
            </div>
          ) : (
            <div ref={providersTrackRef} className="lp-providers-carousel">
              {publicProviders.map((prov) => {
                const waClean = prov.whatsapp_digits.startsWith('55') ? prov.whatsapp_digits : `55${prov.whatsapp_digits}`;
                const waMsg = `Olá ${prov.nome}! Vi seu perfil no carrossel do Alisson Projetos e gostaria de contratar um serviço.`;
                return (
                  <article key={prov.id} className="lp-provider-card">
                    <div className="lp-provider-top">
                      <div>
                        <h3>{prov.nome}</h3>
                        {prov.cidade_uf && (
                          <span className="lp-provider-city">
                            <MapPin size={12} /> {prov.cidade_uf}
                          </span>
                        )}
                      </div>
                      <div className="lp-provider-price">
                        <small>A partir de</small>
                        <strong>
                          {prov.valor_base > 0
                            ? `R$ ${Number(prov.valor_base).toFixed(2).replace('.', ',')}`
                            : 'A combinar'}
                        </strong>
                      </div>
                    </div>

                    <div className="lp-provider-tags">
                      {prov.servicos.map((s) => (
                        <span key={s}>{SERVICE_TYPE_LABELS[s] ?? s}</span>
                      ))}
                    </div>

                    {prov.descricao && <p className="lp-provider-desc">{prov.descricao}</p>}

                    <div className="lp-provider-contact">
                      <span><Mail size={12} /> {prov.email}</span>
                      <span><MessageCircle size={12} /> {prov.whatsapp}</span>
                    </div>

                    <a
                      href={`https://wa.me/${waClean}?text=${encodeURIComponent(waMsg)}`}
                      target="_blank"
                      rel="noreferrer"
                      className="lp-provider-wa-btn"
                    >
                      <MessageCircle size={15} /> Falar no WhatsApp
                    </a>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* SEÇÃO 6: PROGRAMA SEJA AFILIADO + PIONEIRISMO E ECONOMIA */}
      <section id="afiliados" className="lp-section lp-plans-section-glow">
        <div className="lp-wrap">
          <div className="lp-plan-card lp-plan-card-detailed">
            <div className="lp-plan-top-row">
              <div>
                <span className="lp-plan-eyebrow" style={{ color: '#6ee7b7' }}>
                  <Gift size={13} /> Programa Seja Afiliado · Indique e Ganhe no Pix
                </span>
                <h3>Ganhe dinheiro indicando o 1º sistema mais completo do mercado</h3>
                <p className="lp-plan-subheadline">
                  Fomos o <strong>primeiro sistema lançado no mercado</strong> para facilitar o dia a dia de quem trabalha
                  com projetos e também ajudar quem procura um <strong>projeto mais em conta</strong>. Agora você também
                  pode divulgar seu link exclusivo de afiliado e lucrar com cada novo assinante!
                </p>
              </div>
              <div className="lp-plan-price-box" style={{ borderColor: 'rgba(251, 191, 36, 0.45)' }}>
                <span className="lp-plan-price-badge" style={{ background: 'linear-gradient(135deg, #fbbf24, #f59e0b)', color: '#1e1b4b' }}>
                  Comissão por indicação
                </span>
                <div className="lp-plan-price" style={{ background: 'linear-gradient(135deg, #fbbf24, #34d399)', WebkitBackgroundClip: 'text', backgroundClip: 'text' }}>
                  {affiliateConfig
                    ? affiliateConfig.commission_type === 'percent'
                      ? `${affiliateConfig.commission_value.toLocaleString('pt-BR')}%`
                      : `R$ ${affiliateConfig.commission_value.toFixed(2).replace('.', ',')}`
                    : 'Comissão Pix'}
                </div>
                <span className="lp-plan-days">
                  na 1ª ativação de plano · saque mín.{' '}
                  {affiliateConfig
                    ? `R$ ${affiliateConfig.min_withdrawal.toFixed(2).replace('.', ',')}`
                    : 'no painel'}
                </span>
              </div>
            </div>

            <div className="lp-plan-super-grid">
              <div className="lp-plan-super-card is-cyan">
                <Sparkles size={20} color="#38bdf8" />
                <div>
                  <strong>1º Sistema Mais Completo e Pioneiro</strong>
                  <span>Primeiro sistema lançado no mercado reunindo tacos, leque, bandeiras, painéis LED, bojo, 3D e PDF 1:1.</span>
                </div>
              </div>
              <div className="lp-plan-super-card is-emerald">
                <Gift size={20} color="#34d399" />
                <div>
                  <strong>Seu Link Exclusivo de Afiliado</strong>
                  <span>Todo cliente cadastrado ganha seu link próprio na aba Seja Afiliado para compartilhar no WhatsApp.</span>
                </div>
              </div>
              <div className="lp-plan-super-card is-amber">
                <CreditCard size={20} color="#fbbf24" />
                <div>
                  <strong>Comissão Direta (Não Recorrente)</strong>
                  <span>Quando seu indicado cria a conta e ativa o plano pela primeira vez, sua comissão cai na hora no saldo.</span>
                </div>
              </div>
              <div className="lp-plan-super-card is-violet">
                <Briefcase size={20} color="#c084fc" />
                <div>
                  <strong>Projeto Mais em Conta + Serviços</strong>
                  <span>Ideal para quem quer economizar com moldes avulsos ou plano ilimitado, e ainda contratar/prestar serviços.</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              className="lp-btn-primary lp-plan-cta-btn"
              onClick={onGoRegister}
            >
              Criar minha conta e pegar meu link de afiliado <ArrowRight size={17} />
            </button>
          </div>
        </div>
      </section>

      {/* Rodapé da Landing */}
      <footer className="lp-wrap lp-footer">
        <EcoCommitmentBanner />
        <div className="lp-footer-bottom">
          <span>
            © {new Date().getFullYear()} Alisson Projetos — Plataforma profissional para projetos de balões ecológicos,
            bandeiras e painéis.
          </span>
          <SocialLinksRow socialLinks={socialLinks} showLabels />
        </div>
      </footer>

      {/* Lightbox para ampliar capturas reais */}
      {lightbox && (
        <div className="lp-lightbox" onClick={() => setLightbox(null)}>
          <div className="lp-lightbox-top" onClick={(e) => e.stopPropagation()}>
            <strong style={{ fontSize: '14px' }}>{lightbox.title}</strong>
            <button
              type="button"
              className="lp-lightbox-close"
              onClick={() => setLightbox(null)}
              aria-label="Fechar imagem ampliada"
            >
              <X size={18} />
            </button>
          </div>
          <img src={lightbox.src} alt={lightbox.title} onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </>
  );
}
