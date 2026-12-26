import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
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
  Star,
  Wind,
  X,
} from 'lucide-react';
import { PLANO_ABA_GROUPS, normalizePlanAbas } from '../config/userNavigation';
import { SERVICE_TYPE_LABELS } from './ServiceProvidersList';
import type {
  AffiliateConfig,
  PlanoPublic,
  PublicSystemReviewsData,
  ServiceProviderProfile,
} from '../types';
import { EcoCommitmentBanner, SocialLinksRow, type PublicSocialLinksData } from './EcoCommitmentFooter';
import { AiHologramSpotlight } from './AiHologramSpotlight';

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
      { title: '5 - Conferência 3D (Cheio / Silhueta)', detail: 'Gire o balão 360°, alterne entre Cheio (Persp.) e Silhueta (Orto), confira os cortes dos cones em laranja e posicione a logo.' },
      { title: '6 - Impressão 1:1', detail: 'Configure a largura da bobina, Gomo inteiro ou Economizar papel, soma total de tacos por gomo, escolha Sem Logo / Minha Logo / Sistema, baixe o PDF 1:1 ou envie por e-mail.' },
    ],
    shots: [
      { src: '/landing/plotter-tacos-zoom-novo.png', label: 'Zoom nos Tacos e Boca', caption: 'Etapa 3 — Detalhe da boca com módulos editáveis (M1, M2, M3), bainha lateral 1,0 cm, bainha dos tacos 0,5 cm e total de tacos.' },
      { src: '/landing/plotter-tacos-modulos-completo.jpg', label: 'Módulos M1 ao M20', caption: 'Etapa 3 — Taqueamento Progressivo completo (M1 Boca ao M20 Bico) com ajuste individual de fileiras e Assistente IA Carla.' },
      { src: '/landing/plotter-tacos-conferencia-3d.jpg', label: 'Conferência 3D + Cones', caption: 'Etapa 5 — Conferência 3D com projeção Cheio (Persp.) ou Silhueta (Orto), cortes dos cones em laranja e logo.' },
      { src: '/landing/plotter-tacos-impressao-1x1.png', label: 'Impressão 1:1 Plotter', caption: 'Etapa 6 — Prévia em escala real 1:1 na bobina de 90 cm (10,06 m), marca d’água, PDF 1:1 e envio para gráfica ou cliente.' },
      { src: '/landing/catalogo-moldes.webp', label: '500 Modelos Reais', caption: 'Catálogo com 500 modelos disponíveis dentro da aba Plotar (Moldes Tacos).' },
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
      { title: '5. Separar Placas & Dividir PDF (até 8+ pág.)', detail: 'Ative Separar Placas com contorno colorido e espaçamento entre placas, baixe Inteira ou dividida em 2, 4, 6, 8 ou mais páginas alinhadas na linha do taco, PNG ou E-mail.' },
    ],
    shots: [
      { src: '/landing/bandeira-separar-placas.jpg', label: 'Separar Placas c/ Contorno', caption: 'Divisória de placas com contorno colorido, espaçamento limpo e números em alto contraste até no preto.' },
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
      { title: '5. Separar Placas & Exportar PDF (até 8+ pág.)', detail: 'Separe placas com contorno colorido e espaçamento, exporte PDF inteiro ou dividido (2, 4, 6, 8 ou personalizado) alinhado na grade, PNG ou envie por e-mail.' },
    ],
    shots: [
      { src: '/landing/painel-led.webp', label: 'Modo Bolinha (LED)', caption: 'Painel em Malha 20 cm no modo Bolinha (LED) com barra de ferramentas completa.' },
      { src: '/landing/bandeira-separar-placas.jpg', label: 'Divisória de Placas', caption: 'Separação de placas com espaçamento e contorno colorido para imprimir ou enviar por e-mail.' },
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
      { src: '/landing/3d-lanternagem-bojo-acesa-cesto.jpg', label: 'Bojo Aceso + Cesto 3D', caption: 'Lanternagem de bojo acesa em 3D com balão taqueado e Cesto de Golfier integrado.' },
      { src: '/landing/3d-lanternagem-bojo-vista-baixo.jpg', label: 'Vista Inferior Noturna', caption: 'Conferência realista da lanternagem de bojo iluminada vista de baixo no estúdio 3D.' },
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
      { title: '5. Bandeira · 6. Biscoito & Fitas no Bojo · 7. Cesto', detail: 'Adicione Bandeira, Biscoito e Cesto de Golfier + Fitas no Bojo (presas na boca/biscoito em curva U ou soltas caindo para baixo, com quantidade, caída, cor e largura reguláveis).' },
      { title: '8. Fogos / Gaiolas e Pratos em Escala Real', detail: 'Use suas Gaiolas (com chapéu) e Pratos desenhados no sistema em escala real ou simule fogos espaçados abaixo do balão.' },
      { title: '9. Câmera Cheio/Silhueta, Cenário, Foto HD e Vídeo', detail: 'Alterne câmera Cheio (Persp.) / Silhueta (Orto), cenários Dia/Tarde/Noite/Cidade/Nuvens ou Cor Sólida — baixe Foto HD ou grave Vídeo 10s.' },
    ],
    shots: [
      { src: '/landing/3d-fitas-soltas-bojo.jpg', label: 'Fitas Soltas no Bojo', caption: 'Fitas caídas do bojo (Soltas p/ Baixo ou Presas na Boca em U) com espessura regulável e modo Cheio/Silhueta.' },
      { src: '/landing/3d-golfier-taqueado-biscoito-cesto.jpg', label: 'Golfier + Biscoito + Fitas U', caption: 'Modelo Golfier taqueado em 3D com Biscoito, Cesto e 26 linhas caídas em U no bojo.' },
      { src: '/landing/3d-lanternagem-bojo-acesa-cesto.jpg', label: 'Lanternagem de Bojo Acesa', caption: 'Lanternagem de bojo toda acesa com malha fina, balão taqueado e Cesto de Golfier.' },
      { src: '/landing/3d-golfier-biscoito-cesto-linhas.jpg', label: 'Golfier Biscoito & Cesto', caption: 'Modelo de Golfier em 3D com Biscoito acoplado, Cesto e linhas caídas do bojo.' },
      { src: '/landing/3d-lanternagem-bojo-vista-baixo.jpg', label: 'Bojo Aceso — Vista Inferior', caption: 'Visualização noturna por baixo conferindo todas as cores da lanternagem e o cesto.' },
      { src: '/landing/3d-cenarios.webp', label: 'Cenário Noite e Vídeo 10s', caption: 'Cenário Noite (Lua e Estrelas) com Cidade + Céu e opções de baixar foto HD ou gravar vídeo 10s.' },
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
      { src: '/landing/3d-golfier-taqueado-biscoito-cesto.jpg', label: 'Golfier + Biscoito + Cesto', caption: 'Modelo de Golfier em 3D com Biscoito, Cesto e linhas caídas do bojo em escala real.' },
      { src: '/landing/biscoito-cesto-pontas-agudas.jpg', label: 'Cesto Pontas Agudas 3D', caption: 'Cesto de Golfier com 8 pontas agudas, paleta baloeira e molde taqueado 1:1 com bainha.' },
      { src: '/landing/3d-golfier-biscoito-cesto-linhas.jpg', label: 'Biscoito + Cesto + Linhas', caption: 'Conjunto completo de Biscoito e Cesto de Golfier acoplados com linhas em curva U no bojo.' },
      { src: '/landing/biscoito-cesto-3d.png', label: 'Estúdio 3D ao Vivo', caption: 'Estúdio Biscoito & Cesto de Golfier no modo Taqueado com prévia 3D ao vivo e molde 1:1 c/ bainha.' },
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
    shot: '/landing/plotter-tacos-conferencia-3d.jpg',
    shotTitle: 'Plotar Tacos — Conferência 3D com projeção Cheio/Silhueta e cortes dos cones',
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
    tag: 'Divisória de Placas + Até 8+ Pág.',
    icon: Flag,
    steps: [
      'Upload e Recorte livre · 1. Cores, Lápis, Conta-gotas e Moldura',
      '2. Numerar na grade (alto contraste até no preto) · 4. Folhas (70×50) + soma de tacos',
      '5. Separar placas c/ contorno colorido e espaçamento + dividir PDF em até 8+ páginas',
    ],
    shot: '/landing/bandeira-separar-placas.jpg',
    shotTitle: 'Bandeiras & Painel — Separação de placas com contorno colorido e espaçamento',
  },
  {
    id: 'painel',
    title: 'Painel e Letreiros',
    tag: 'LED + Divisória de Placas',
    icon: MonitorSmartphone,
    steps: [
      '1. Cores e malha (10–50 cm) com modo Quadrado ou Bolinha (LED)',
      '2. Numerar · 3. Grades · 4. Contagem e soma total exata de módulos por cor',
      '5. Separar placas c/ contorno e dividir PDF em 2, 4, 6, 8 ou personalizado',
    ],
    shot: '/landing/painel-led.webp',
    shotTitle: 'Painel e Letreiros — Modo Bolinha (LED)',
  },
  {
    id: 'lanternagem',
    title: 'Lanternagem de Bojo',
    tag: 'Bojo Aceso + Cesto 3D',
    icon: Hammer,
    steps: [
      'Configuração por gomos, lanternas/gomo, fileiras e distância (cm)',
      'Importar projeto pronto 1:1 ou pintar com Seleção, Copiar e Repetir',
      'Contagem por cor + soma de lanternas + visualização acesa em 3D com Cesto',
    ],
    shot: '/landing/3d-lanternagem-bojo-acesa-cesto.jpg',
    shotTitle: 'Lanternagem de Bojo Acesa em 3D com balão taqueado e Cesto de Golfier',
  },
  {
    id: 'biscoito',
    title: 'Biscoito & Cesto de Golfier',
    tag: 'Golfier 3D + Pontas Agudas',
    icon: Cookie,
    steps: [
      'Modelos de Golfier: Biscoito (Tampo + Lateral 100%) e Cesto (redondo, poligonal ou pontas agudas)',
      'Desenho Geométrico + Balde de Tinta ou Taqueado Montado c/ prévia 3D ao vivo',
      'Exporte Projeto A4/A3, Molde 1:1 c/ Bainha e acople no Balão 3D com fitas',
    ],
    shot: '/landing/3d-golfier-taqueado-biscoito-cesto.jpg',
    shotTitle: 'Golfier 3D com Biscoito, Cesto e Fitas caídas em U no bojo',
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
    tag: 'Fitas no Bojo + Cheio/Silhueta',
    icon: Box,
    steps: [
      'Modelos · Imagem HD · Lek · Lanternagem de bojo acesa c/ malha fina',
      'Bandeira · Biscoito & Cesto de Golfier · Fitas no Bojo (presas em U ou soltas p/ baixo)',
      'Câmera Cheio (Persp.) / Silhueta (Orto) + Cenários Dia/Noite + Foto HD e Vídeo 10s',
    ],
    shot: '/landing/3d-fitas-soltas-bojo.jpg',
    shotTitle: '3D e Fotos — Fitas soltas no bojo com espessura regulável e câmera Cheio/Silhueta',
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
  publicReviewsData?: PublicSystemReviewsData | null;
  affiliateConfig?: AffiliateConfig | null;
  socialLinks?: PublicSocialLinksData | null;
  onGoRegister: () => void;
}

type FeatureCategory = 'all' | 'moldes' | 'bandeiras' | '3d' | 'extras';

interface StandardizedFeatureCard {
  id: string;
  category: Exclude<FeatureCategory, 'all'>;
  categoryLabel: string;
  title: string;
  summary: string;
  icon: typeof Shapes;
}

const STANDARDIZED_SYSTEM_FEATURES: StandardizedFeatureCard[] = [
  {
    id: 'moldes',
    category: 'moldes',
    categoryLabel: 'Catálogo',
    title: '+500 Moldes Oficiais',
    summary: 'Pião, Modelado, Lapidado, Truff, Careca e Gotinha prontos, além de cadastrar sua própria tabela.',
    icon: Shapes,
  },
  {
    id: 'plotter-tacos',
    category: 'moldes',
    categoryLabel: 'Moldes Tacos',
    title: 'Plotar Moldes Taqueados',
    summary: 'Fluxo em 6 etapas com módulos editáveis, IA Carla, conferência 3D e PDF 1:1 para plotter.',
    icon: Printer,
  },
  {
    id: 'plotter-riscado',
    category: 'moldes',
    categoryLabel: 'Leque 1:1',
    title: 'Plotar Leque Riscado',
    summary: 'Leque Real ou Reto com vetorização lado a lado, conferência de cones e gomos em escala real.',
    icon: PenTool,
  },
  {
    id: 'projetos-balao',
    category: 'moldes',
    categoryLabel: 'Estúdio',
    title: 'Projetos de Balão do Zero',
    summary: 'Desenhe por gomos e placas customizadas, veja no 3D HD e gere o molde taqueado pronto.',
    icon: Palette,
  },
  {
    id: 'bandeiras',
    category: 'bandeiras',
    categoryLabel: 'Placas & Tacos',
    title: 'Bandeiras + Divisória de Placas',
    summary: 'Separe placas com contorno colorido e espaçamento, numere até no preto e divida em até 8+ páginas.',
    icon: Flag,
  },
  {
    id: 'painel-letreiros',
    category: 'bandeiras',
    categoryLabel: 'LED & Placas',
    title: 'Painel e Letreiros',
    summary: 'Malha de 10 a 50 cm, modo Bolinha LED, divisória de placas e PDF dividido sem cortes errados.',
    icon: MonitorSmartphone,
  },
  {
    id: '3d-fotos',
    category: '3d',
    categoryLabel: '3D + Fitas',
    title: 'Estúdio 3D + Fitas no Bojo',
    summary: 'Fitas presas na boca (U) ou soltas p/ baixo c/ largura regulável, câmera Cheio/Silhueta e Vídeo 10s.',
    icon: Box,
  },
  {
    id: 'lanternagem',
    category: '3d',
    categoryLabel: 'Bojo Aceso',
    title: 'Lanternagem de Bojo 3D',
    summary: 'Grade guiada por gomo com contagem total de lanternas e visualização acesa realista no 3D.',
    icon: Hammer,
  },
  {
    id: 'biscoito-cesto',
    category: '3d',
    categoryLabel: 'Golfier 3D',
    title: 'Golfier: Biscoito & Cesto',
    summary: 'Modelos de Golfier com Biscoito, Cesto (redondo ou pontas agudas), 3D ao vivo e molde 1:1.',
    icon: Cookie,
  },
  {
    id: 'gaiolas-pipa',
    category: '3d',
    categoryLabel: 'Escala Real',
    title: 'Gaiolas, Pratos & Pipa e Art',
    summary: 'Crie pratos, gaiolas com chapéu e pipas/raias com vetorização por URL e molde 1:1 p/ MDF.',
    icon: Hexagon,
  },
  {
    id: 'reduzir-app',
    category: 'extras',
    categoryLabel: 'Produtividade',
    title: 'Reduzir HD + App Celular',
    summary: 'Otimize fotos pesadas em 1 clique e instale o App oficial no Android, iOS ou computador.',
    icon: ImageDown,
  },
  {
    id: 'servicos-afiliado',
    category: 'extras',
    categoryLabel: 'Renda Extra',
    title: 'Prestadores & Afiliados',
    summary: 'Divulgue seu serviço de projeto/impressão na vitrine e ganhe comissão no Pix por indicação.',
    icon: Gift,
  },
];

const FEATURE_CATEGORY_TABS: Array<{ id: FeatureCategory; label: string }> = [
  { id: 'all', label: 'Todas (12)' },
  { id: 'moldes', label: 'Moldes & Projetos' },
  { id: 'bandeiras', label: 'Bandeiras & Painéis' },
  { id: '3d', label: '3D & Acabamentos' },
  { id: 'extras', label: 'App & Renda Extra' },
];

const FEATURED_VISUAL_GALLERY: Array<{
  id: string;
  badge: string;
  title: string;
  caption: string;
  src: string;
}> = [
  {
    id: 'placas',
    badge: 'Bandeiras & Painel',
    title: 'Divisória de Placas com Contorno',
    caption: 'Separe cada placa com espaçamento limpo, cor de contorno e números visíveis até no preto — pronto para PDF em até 8+ páginas.',
    src: '/landing/bandeira-separar-placas.jpg',
  },
  {
    id: 'fitas-bojo',
    badge: '3D · Novidade',
    title: 'Fitas no Bojo (Soltas ou Presas na Boca)',
    caption: 'Escolha fitas soltas caindo do bojo ou presas em curva U, regule largura, caída e cor — sem precisar ativar biscoito.',
    src: '/landing/3d-fitas-soltas-bojo.jpg',
  },
  {
    id: 'golfier-taqueado',
    badge: 'Golfier 3D',
    title: 'Modelos de Golfier com Biscoito, Cesto e Fitas',
    caption: 'Acopla Biscoito de Golfier, Cesto e linhas caídas em U diretamente na boca do balão 3D em escala real.',
    src: '/landing/3d-golfier-taqueado-biscoito-cesto.jpg',
  },
  {
    id: 'bojo-aceso',
    badge: 'Lanternagem 3D',
    title: 'Lanternagem de Bojo Acesa + Cesto',
    caption: 'Confira o efeito luminoso das lanterninhas no bojo junto do balão taqueado e do Cesto de Golfier em 360°.',
    src: '/landing/3d-lanternagem-bojo-acesa-cesto.jpg',
  },
  {
    id: 'golfier-biscoito',
    badge: 'Biscoito & Cesto',
    title: 'Estúdio de Cesto (Redondo e Pontas Agudas)',
    caption: 'Crie Cestos de Golfier com pontas agudas, poligonais ou redondos em Taqueado e baixe o Molde 1:1 com bainha.',
    src: '/landing/biscoito-cesto-pontas-agudas.jpg',
  },
  {
    id: 'bojo-vista-baixo',
    badge: 'Conferência Noturna',
    title: 'Lanternagem de Bojo — Vista Inferior 3D',
    caption: 'Gire livremente por baixo do balão para validar cada fileira de lanterna acesa e o acabamento do cesto.',
    src: '/landing/3d-lanternagem-bojo-vista-baixo.jpg',
  },
  {
    id: 'plotter-modulos',
    badge: 'Plotar Tacos · Etapa 3',
    title: 'Taqueamento por Módulos (M1 ao M20) + IA Carla',
    caption: 'Controle individual de fileiras e tacos por módulo (Progressivo, Variável, Geométricos ou Livre) com bainha automática.',
    src: '/landing/plotter-tacos-modulos-completo.jpg',
  },
  {
    id: 'plotter-3d-cones',
    badge: 'Conferência 3D · Etapa 5',
    title: 'Conferência 3D — Cheio / Silhueta + Cones',
    caption: 'Alterne entre câmera Cheio (Persp.) e Silhueta (Orto), confira os cortes dos cones em laranja e personalize a logo.',
    src: '/landing/plotter-tacos-conferencia-3d.jpg',
  },
  {
    id: 'plotter-impressao-1x1',
    badge: 'Plotter 1:1 · Etapa 6',
    title: 'Impressão 1:1 na Bobina + Envio p/ Gráfica',
    caption: 'Configure largura da bobina (ex.: 90 cm), confira o comprimento real em metros, salve em PDF 1:1 ou envie direto para a gráfica.',
    src: '/landing/plotter-tacos-impressao-1x1.png',
  },
];

const MARQUEE_ITEMS = [
  'MOLDES 1:1 PLOTTER',
  'DIVISÓRIA DE PLACAS',
  'GOLFIER 3D (BISCOITO + CESTO)',
  'LANTERNAGEM ACESA',
  'FITAS NO BOJO',
  'LEQUE RISCADO',
  'PIPA E ART',
  'IA CARLA',
];

const KONTOUR_STEPS: Array<{
  num: string;
  title: string;
  headline: string;
  detail: string;
  ctaLabel: string;
}> = [
  {
    num: '[01]',
    title: 'CRIE SUA CONTA GRÁTIS',
    headline: 'Acesso imediato no celular, tablet ou PC',
    detail:
      'Cadastre-se em menos de 1 minuto com confirmação por e-mail. Nada para instalar, sem precisar de computador potente nem conhecimento em CAD.',
    ctaLabel: 'Criar minha conta agora',
  },
  {
    num: '[02]',
    title: 'ESCOLHA SEU PLANO OU MOLDE AVULSO',
    headline: 'Flexível do jeito que você trabalha',
    detail:
      'Ative planos a partir de 1 dia (diária, semanal ou mensal) com liberação instantânea via Pix ou Cartão — ou converse com nossa IA para comprar só 1 molde separado.',
    ctaLabel: 'Ver planos disponíveis',
  },
  {
    num: '[03]',
    title: 'CRIE, VEJA EM 3D E BAIXE EM 1:1',
    headline: 'Do desenho ao corte real sem erro',
    detail:
      'Monte moldes taqueados, leques riscados, bandeiras c/ divisória de placas, Golfier 3D, lanternagem acesa e fitas no bojo — e exporte tudo em PDF escala real.',
    ctaLabel: 'Começar a criar',
  },
];

const FLOATING_CTA_PILLS: Array<{ label: string; accent: boolean; tilt: number }> = [
  { label: 'Moldes 1:1', accent: false, tilt: -5 },
  { label: 'Divisória de Placas', accent: true, tilt: 4 },
  { label: 'Golfier 3D', accent: false, tilt: -3 },
  { label: 'Fitas no Bojo', accent: true, tilt: -7 },
  { label: 'Lanternagem Acesa', accent: false, tilt: 3 },
  { label: 'Leque Riscado', accent: true, tilt: -4 },
  { label: 'Biscoito & Cesto', accent: false, tilt: 6 },
  { label: 'IA Carla', accent: true, tilt: -3 },
  { label: 'Pipa e Art', accent: false, tilt: 4 },
  { label: 'App PWA', accent: true, tilt: -5 },
];

function MarqueeRibbon() {
  return (
    <div className="lp-marquee" aria-hidden="true">
      <div className="lp-marquee-track">
        {[0, 1].map((dup) => (
          <div key={dup} className="lp-marquee-group">
            {MARQUEE_ITEMS.map((text) => (
              <span key={`${dup}-${text}`} className="lp-marquee-item">
                {text}
                <i className="lp-marquee-star">✳</i>
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function formatBrl(value: number): string {
  return Number(value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatPlanDuration(days: number): string {
  if (days === 1) return '1 dia de acesso';
  return `${days} dias de acesso`;
}

function getPlanTag(plano: PlanoPublic, isFeatured: boolean, totalPlans: number): { label: string; tone: 'emerald' | 'cyan' | 'amber' } {
  if (isFeatured && totalPlans > 1) return { label: 'Mais vantajoso', tone: 'emerald' };
  if (plano.dias_acesso === 1) return { label: 'Diária · Teste rápido', tone: 'cyan' };
  if (plano.dias_acesso <= 7) return { label: 'Curta duração', tone: 'cyan' };
  if (plano.dias_acesso >= 90) return { label: 'Maior economia', tone: 'amber' };
  return { label: 'Acesso completo', tone: 'emerald' };
}

export function LandingShowcase({
  publicPlanos,
  publicProviders = [],
  publicReviewsData = null,
  affiliateConfig = null,
  socialLinks,
  onGoRegister,
}: LandingShowcaseProps) {
  const [activeModId, setActiveModId] = useState<string>(LANDING_MODULES[0].id);
  const [shotIdx, setShotIdx] = useState(0);
  const [lightbox, setLightbox] = useState<{ src: string; title: string } | null>(null);
  const [featureCat, setFeatureCat] = useState<FeatureCategory>('all');
  const [activeKontourIdx, setActiveKontourIdx] = useState<number>(1);
  const providersTrackRef = useRef<HTMLDivElement | null>(null);
  const reviewsTrackRef = useRef<HTMLDivElement | null>(null);

  const approvedReviews = publicReviewsData?.reviews ?? [];

  useEffect(() => {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('[data-lp-reveal]:not(.is-revealed)'));
    if (nodes.length === 0) return;
    if (typeof IntersectionObserver === 'undefined') {
      nodes.forEach((n) => n.classList.add('is-revealed'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.05, rootMargin: '0px 0px -20px 0px' }
    );
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [publicPlanos.length, approvedReviews.length]);

  const sortedPublicPlanos = [...publicPlanos].sort(
    (a, b) => a.dias_acesso - b.dias_acesso || a.valor - b.valor
  );
  const featuredPlanoId = (() => {
    if (sortedPublicPlanos.length === 0) return null;
    const monthly = sortedPublicPlanos.find((p) => p.dias_acesso === 30);
    if (monthly) return monthly.id;
    const withCarla = [...sortedPublicPlanos].reverse().find((p) => p.carla_ia);
    return (withCarla ?? sortedPublicPlanos[sortedPublicPlanos.length - 1]).id;
  })();

  const visibleSystemFeatures =
    featureCat === 'all'
      ? STANDARDIZED_SYSTEM_FEATURES
      : STANDARDIZED_SYSTEM_FEATURES.filter((f) => f.category === featureCat);

  const scrollProviders = (dir: -1 | 1) => {
    const el = providersTrackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 340, behavior: 'smooth' });
  };

  const scrollReviews = (dir: -1 | 1) => {
    const el = reviewsTrackRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * 360, behavior: 'smooth' });
  };

  const activeMod = LANDING_MODULES.find((m) => m.id === activeModId) ?? LANDING_MODULES[0];
  const currentShot = activeMod.shots[shotIdx] ?? activeMod.shots[0] ?? null;

  const handleSelectMod = (id: string) => {
    setActiveModId(id);
    setShotIdx(0);
  };

  return (
    <>
      {/* FAIXA MARQUEE NEON ANIMADA (REFERÊNCIA OLIVER) */}
      <MarqueeRibbon />

      {/* SEÇÃO 0: COMO FUNCIONA — LISTA EDITORIAL INTERATIVA [01][02][03] (REFERÊNCIA KONTOUR) */}
      <section id="como-funciona" className="lp-section lp-how-section" data-lp-reveal>
        <div className="lp-wrap">
          <div className="lp-section-head lp-head-editorial">
            <span className="lp-watermark" aria-hidden="true">PROCESSO</span>
            <span className="lp-kicker-frame">
              <i className="lp-dot-tl" /><i className="lp-dot-tr" /><i className="lp-dot-bl" /><i className="lp-dot-br" />
              Simples de Começar
            </span>
            <h2>
              Clareza primeiro. <span>Resultado em 3 passos.</span>
            </h2>
            <p>
              Clique em cada etapa para ver como funciona do zero até o arquivo pronto para plotagem.
            </p>
          </div>

          <div className="lp-kontour-list">
            {KONTOUR_STEPS.map((st, idx) => {
              const isOpen = activeKontourIdx === idx;
              return (
                <div
                  key={st.num}
                  className={`lp-kontour-row${isOpen ? ' is-open' : ''}`}
                  onClick={() => setActiveKontourIdx(idx)}
                >
                  <span className="lp-kontour-num">{st.num}</span>
                  <div className="lp-kontour-main">
                    <h3>{st.title}</h3>
                    {isOpen && (
                      <div className="lp-kontour-cta-row">
                        <span className="lp-kontour-sub">{st.headline}</span>
                        <button
                          type="button"
                          className="lp-kontour-pill-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (idx === 1 && sortedPublicPlanos.length > 0) {
                              document.getElementById('planos')?.scrollIntoView({ behavior: 'smooth' });
                            } else {
                              onGoRegister();
                            }
                          }}
                        >
                          <span>{st.ctaLabel}</span>
                          <span className="lp-circle-arrow" aria-hidden="true">
                            <ArrowUpRight size={14} />
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                  <p className="lp-kontour-desc">{st.detail}</p>
                  <button
                    type="button"
                    className={`lp-kontour-orb${isOpen ? ' is-active' : ''}`}
                    aria-label={st.title}
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveKontourIdx(idx);
                    }}
                  >
                    <ArrowUpRight size={18} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* SEÇÃO 1: EXPLORADOR INTERATIVO POR MÓDULO E ETAPAS */}
      <section id="ferramentas" className="lp-section" data-lp-reveal>
        <div className="lp-wrap">
          <div className="lp-section-head lp-head-editorial">
            <span className="lp-watermark" aria-hidden="true">SISTEMA</span>
            <span className="lp-kicker-frame">
              <i className="lp-dot-tl" /><i className="lp-dot-tr" /><i className="lp-dot-bl" /><i className="lp-dot-br" />
              Sistema Completo por Dentro
            </span>
            <h2>
              Explore cada aba e veja <span>telas reais</span>
            </h2>
            <p>
              Selecione uma ferramenta abaixo para ver todas as etapas reais de trabalho — do cálculo das medidas até a
              impressão 1:1 para plotter, bandeiras c/ divisória de placas, lanternagem acesa e estúdio 3D.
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

      {/* SEÇÃO 1B: GALERIA VISUAL DE DESTAQUES REAIS — ESTILO NEXUS COLLECTION */}
      <section id="destaques" className="lp-section lp-highlights-section" data-lp-reveal>
        <div className="lp-wrap">
          <div className="lp-section-head lp-head-editorial">
            <span className="lp-watermark" aria-hidden="true">DESTAQUES</span>
            <span className="lp-kicker-frame">
              <i className="lp-dot-tl" /><i className="lp-dot-tr" /><i className="lp-dot-bl" /><i className="lp-dot-br" />
              Recursos Exclusivos na Prática
            </span>
            <h2>
              Divisória de placas, <span>Golfier 3D</span>, bojo aceso e <span>fitas no bojo</span>
            </h2>
            <p>
              Capturas reais geradas dentro do Alisson Projetos. Clique em qualquer card para ampliar em alta resolução.
            </p>
          </div>

          <div className="lp-visual-gallery-grid">
            {FEATURED_VISUAL_GALLERY.map((item, idx) => (
              <article
                key={item.id}
                className="lp-visual-gallery-card"
                onClick={() => setLightbox({ src: item.src, title: `${item.title} — ${item.caption}` })}
              >
                <div className="lp-visual-gallery-media">
                  <img src={item.src} alt={item.title} loading="lazy" />
                  <div className="lp-visual-gallery-scrim" aria-hidden="true" />
                  <span className="lp-visual-gallery-badge">{item.badge}</span>
                  <span className="lp-visual-gallery-index">0{idx + 1}</span>
                  <span className="lp-visual-gallery-orb" aria-hidden="true">
                    <ArrowUpRight size={17} />
                  </span>
                </div>
                <div className="lp-visual-gallery-body">
                  <h3>{item.title}</h3>
                  <p>{item.caption}</p>
                </div>
              </article>
            ))}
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

              <h2 style={{ margin: 0, fontSize: 'clamp(1.45rem, 2.5vw, 2.05rem)', fontWeight: 900, color: '#fff' }}>
                Compre seu molde avulso e gere seu laudo com nossa IA
              </h2>

              <AiHologramSpotlight compact />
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

      {/* SEÇÃO 4: PLANOS FLEXÍVEIS + VITRINE PADRONIZADA DE FERRAMENTAS */}
      {sortedPublicPlanos.length > 0 && (
        <section id="planos" className="lp-section lp-plans-section-glow" data-lp-reveal>
          <div className="lp-wrap">
            <div className="lp-section-head lp-head-editorial">
              <span className="lp-watermark" aria-hidden="true">PLANOS</span>
              <span className="lp-kicker-frame">
                <i className="lp-dot-tl" /><i className="lp-dot-tr" /><i className="lp-dot-bl" /><i className="lp-dot-br" />
                Planos Flexíveis · Liberação na Hora
              </span>
              <h2>
                {sortedPublicPlanos.length > 1 ? (
                  <>
                    Escolha o plano ideal para o <span>seu tempo de uso</span>
                  </>
                ) : (
                  <>
                    Criação e impressão <span>ilimitadas</span> no sistema
                  </>
                )}
              </h2>
              <p>
                Pague apenas pelo período que precisar — ativação automática na hora via Pix ou Cartão de Crédito, sem renovação automática surpresa.
              </p>
            </div>

            {/* Cards comparativos dos planos ativos criados pelo ADM */}
            <div
              className={`lp-pricing-grid ${
                sortedPublicPlanos.length === 1
                  ? 'is-single'
                  : sortedPublicPlanos.length === 2
                    ? 'is-two'
                    : 'is-multi'
              }`}
            >
              {sortedPublicPlanos.map((plano) => {
                const isFeatured = plano.id === featuredPlanoId;
                const tag = getPlanTag(plano, isFeatured, sortedPublicPlanos.length);
                const normAbas = normalizePlanAbas(plano.abas);
                const includedAbas = PLANO_ABA_GROUPS.filter((g) => normAbas.includes(g.id));
                const isAllAbas = includedAbas.length >= PLANO_ABA_GROUPS.length;
                const pricePerDay = plano.dias_acesso > 1 ? plano.valor / plano.dias_acesso : null;

                return (
                  <article
                    key={plano.id}
                    className={`lp-pricing-card${isFeatured ? ' is-featured' : ''}`}
                  >
                    <div className="lp-pricing-card-head">
                      <span className={`lp-pricing-pill is-${tag.tone}`}>{tag.label}</span>
                      <h3>{plano.nome}</h3>
                      <span className="lp-pricing-duration">{formatPlanDuration(plano.dias_acesso)}</span>
                    </div>

                    <div className="lp-pricing-price-row">
                      <strong className="lp-pricing-value">{formatBrl(plano.valor)}</strong>
                      {pricePerDay !== null ? (
                        <span className="lp-pricing-perday">equivale a {formatBrl(pricePerDay)}/dia</span>
                      ) : (
                        <span className="lp-pricing-perday">acesso completo por 24 horas</span>
                      )}
                    </div>

                    <ul className="lp-pricing-checklist">
                      <li>
                        <CheckCircle2 size={15} color="#34d399" />
                        <span>
                          {isAllAbas
                            ? 'Todas as ferramentas do sistema liberadas'
                            : `${includedAbas.length} módulos oficiais inclusos`}
                        </span>
                      </li>
                      <li>
                        <CheckCircle2 size={15} color="#34d399" />
                        <span>Criação e impressão 1:1 ilimitadas no período</span>
                      </li>
                      <li>
                        <CheckCircle2 size={15} color="#34d399" />
                        <span>+500 moldes no catálogo + cadastro da sua tabela</span>
                      </li>
                      <li>
                        <CheckCircle2 size={15} color={plano.carla_ia ? '#c084fc' : '#34d399'} />
                        <span>
                          {plano.carla_ia
                            ? 'Assistente IA Carla + Estúdio 3D 360° inclusos'
                            : 'Estúdio 3D 360° + fotos HD e vídeo inclusos'}
                        </span>
                      </li>
                      <li>
                        <CheckCircle2 size={15} color="#34d399" />
                        <span>Computador, tablet e App no celular · Pix ou Cartão</span>
                      </li>
                    </ul>

                    <button
                      type="button"
                      className={`lp-pricing-cta${isFeatured ? ' is-featured' : ''}`}
                      onClick={onGoRegister}
                    >
                      Assinar por {formatBrl(plano.valor)} <ArrowRight size={16} />
                    </button>
                  </article>
                );
              })}
            </div>

            {/* Faixa de benefícios unificada */}
            <div className="lp-plan-pillars-bar">
              <div className="lp-plan-pillar">
                <InfinityIcon size={18} color="#38bdf8" />
                <div>
                  <strong>Impressão 1:1 Ilimitada</strong>
                  <span>Baixe quantos PDFs de bobina ou folha precisar</span>
                </div>
              </div>
              <div className="lp-plan-pillar">
                <Layers size={18} color="#34d399" />
                <div>
                  <strong>Projetos na Nuvem</strong>
                  <span>Salve e abra do celular, tablet ou PC</span>
                </div>
              </div>
              <div className="lp-plan-pillar">
                <Shapes size={18} color="#fbbf24" />
                <div>
                  <strong>+500 Moldes Prontos</strong>
                  <span>Catálogo oficial + suas próprias tabelas</span>
                </div>
              </div>
              <div className="lp-plan-pillar">
                <Bot size={18} color="#c084fc" />
                <div>
                  <strong>IA Carla + 3D + App</strong>
                  <span>Assistente inteligente e prévia 360° real</span>
                </div>
              </div>
            </div>

            {/* Vitrine Padronizada 3×4 (12 módulos organizados e filtráveis) */}
            <div className="lp-included-box">
              <div className="lp-included-head">
                <div>
                  <h3>O que você libera dentro do sistema</h3>
                  <p>Todas as ferramentas organizadas por categoria — clique para filtrar:</p>
                </div>
                <div className="lp-included-filters" role="tablist" aria-label="Filtrar ferramentas por categoria">
                  {FEATURE_CATEGORY_TABS.map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={featureCat === tab.id}
                      className={`lp-included-filter-btn${featureCat === tab.id ? ' active' : ''}`}
                      onClick={() => setFeatureCat(tab.id)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lp-included-grid">
                {visibleSystemFeatures.map((feat) => {
                  const Icon = feat.icon;
                  return (
                    <article key={feat.id} className="lp-included-card" onClick={onGoRegister}>
                      <span className="lp-included-accent-bar" aria-hidden="true" />
                      <div className="lp-included-card-top">
                        <span className="lp-included-card-icon">
                          <Icon size={18} />
                        </span>
                        <span className="lp-included-card-cat">{feat.categoryLabel}</span>
                      </div>
                      <h4>{feat.title}</h4>
                      <p>{feat.summary}</p>
                      <span className="lp-included-more">
                        Usar no sistema <ArrowRight size={13} />
                      </span>
                    </article>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* SEÇÃO 4B: CARROSSEL DE AVALIAÇÕES REAIS ESCOLHIDAS PELO ADM */}
      {approvedReviews.length > 0 && (
        <section id="avaliacoes" className="lp-section lp-reviews-section" data-lp-reveal>
          <div className="lp-wrap">
            <div className="lp-section-head lp-head-editorial">
              <span className="lp-watermark" aria-hidden="true">AVALIAÇÕES</span>
              <span className="lp-kicker-frame">
                <i className="lp-dot-tl" /><i className="lp-dot-tr" /><i className="lp-dot-bl" /><i className="lp-dot-br" />
                Opinião de Quem Usa
              </span>
              <h2>
                Avaliações reais de quem cria no <span>Alisson Projetos</span>
              </h2>
              <p>
                Feedback direto de clientes que usam o sistema todos os dias para moldes 1:1, bandeiras, painéis e 3D.
              </p>
            </div>

            <div className="lp-reviews-bar">
              <div className="lp-reviews-rating-pill">
                <div className="lp-review-stars" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star key={s} size={15} color="#7cf51a" fill="#7cf51a" />
                  ))}
                </div>
                <strong>{(publicReviewsData?.stats.average_rating ?? 5).toFixed(1)} / 5.0</strong>
                <span>
                  · {approvedReviews.length}{' '}
                  {approvedReviews.length === 1 ? 'avaliação em destaque' : 'avaliações em destaque'}
                </span>
              </div>

              {approvedReviews.length > 1 && (
                <div className="lp-carousel-arrows">
                  <button type="button" onClick={() => scrollReviews(-1)} aria-label="Avaliação anterior">
                    <ChevronLeft size={18} />
                  </button>
                  <button type="button" onClick={() => scrollReviews(1)} aria-label="Próxima avaliação">
                    <ChevronRight size={18} />
                  </button>
                </div>
              )}
            </div>

            <div ref={reviewsTrackRef} className="lp-reviews-carousel">
              {approvedReviews.map((rev) => {
                const initial = (rev.display_name || 'C').trim().slice(0, 1).toUpperCase();
                return (
                  <article key={rev.id} className="lp-review-card">
                    <span className="lp-review-accent" aria-hidden="true" />
                    <div className="lp-review-card-top">
                      <div className="lp-review-stars" aria-label={`Nota ${rev.rating} de 5`}>
                        {[1, 2, 3, 4, 5].map((s) => (
                          <Star
                            key={s}
                            size={15}
                            color={s <= rev.rating ? '#7cf51a' : '#334155'}
                            fill={s <= rev.rating ? '#7cf51a' : 'none'}
                          />
                        ))}
                      </div>
                      <span className="lp-review-score">{rev.rating}.0</span>
                    </div>

                    <p className="lp-review-quote">{rev.comment}</p>

                    <div className="lp-review-author">
                      <span className="lp-review-avatar" aria-hidden="true">{initial}</span>
                      <div className="lp-review-author-info">
                        <strong>{rev.display_name}</strong>
                        <span>
                          {rev.cidade_uf ? (
                            <>
                              <MapPin size={11} /> {rev.cidade_uf}
                            </>
                          ) : (
                            'Cliente verificado'
                          )}
                        </span>
                      </div>
                    </div>
                  </article>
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

      {/* SEÇÃO 7: CTA FINAL EDITORIAL COM PÍLULAS FLUTUANTES + MARQUEE (REFERÊNCIA OLIVER) */}
      <section className="lp-final-cta-section" data-lp-reveal>
        <div className="lp-wrap lp-final-cta-inner">
          <span className="lp-kicker-frame">
            <i className="lp-dot-tl" /><i className="lp-dot-tr" /><i className="lp-dot-bl" /><i className="lp-dot-br" />
            Comece Agora
          </span>
          <h2>
            Vamos criar seu próximo <span>projeto incrível</span> juntos!
          </h2>
          <p>
            Crie sua conta grátis agora, escolha seu plano a partir de 1 dia ou gere um laudo com nossa Inteligência Artificial.
          </p>
          <div className="lp-final-cta-actions">
            <button type="button" className="lp-btn-neon" onClick={onGoRegister}>
              <span>Criar minha conta grátis</span>
              <span className="lp-circle-arrow" aria-hidden="true">
                <ArrowUpRight size={15} />
              </span>
            </button>
            <a href="/solicitar-molde" className="lp-btn-ghost">
              <Bot size={15} /> Comprar só 1 molde com IA
            </a>
          </div>

          <div className="lp-floating-pills" aria-hidden="true">
            {FLOATING_CTA_PILLS.map((pill) => (
              <span
                key={pill.label}
                className={`lp-float-pill${pill.accent ? ' is-accent' : ''}`}
                style={{ ['--tilt' as string]: `${pill.tilt}deg` }}
              >
                {pill.label}
              </span>
            ))}
          </div>
        </div>
        <MarqueeRibbon />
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
