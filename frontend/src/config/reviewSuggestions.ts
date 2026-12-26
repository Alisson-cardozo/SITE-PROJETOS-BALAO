export const BRAZIL_UF_LIST = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

export const RATING_LABELS: Record<number, string> = {
  1: 'Precisa melhorar',
  2: 'Regular',
  3: 'Bom',
  4: 'Muito bom!',
  5: 'Excelente! Recomendo demais',
};

export const REVIEW_SUGGESTIONS_BY_RATING: Record<number, string[]> = {
  5: [
    'Moldes em escala 1:1 e estúdio 3D muito precisos.',
    'Divisória de placas nas bandeiras e taqueamento perfeitos.',
    'Prático no celular e no PC, economiza horas de trabalho.',
    'Atendimento rápido e sistema sempre recebendo novidades.',
    'Melhor plataforma de projetos que já usei, vale muito a pena!',
    'Leque riscado e taqueado super fáceis de configurar e imprimir.',
    'O estúdio 3D com fitas no bojo e lanternagem acesa ficou sensacional.',
    'Modelos de Golfier (biscoito e cesto) com molde 1:1 prontinho.',
    'Mais de 500 moldes prontos facilitam demais para começar rápido.',
    'A contagem automática de folhas e tacos evita qualquer desperdício.',
    'Gaiolas, Pratos e Pipa e Art completam tudo em um só lugar.',
    'Impressão na bobina 1:1 e envio direto para a gráfica sem erro.',
  ],
  4: [
    'Sistema muito bom para moldes 1:1, bandeiras e visualização 3D.',
    'Fácil de gerar PDF pronto para plotter sem complicação.',
    'Bem organizado no celular e no computador.',
    'Economiza bastante tempo na criação e contagem dos tacos.',
    'Ótimo custo-benefício, ainda mais com os planos flexíveis.',
    'Gostei muito das novas ferramentas de Golfier e divisória de placas.',
    'Suporte atencioso e sempre trazendo melhorias para a plataforma.',
    'Recomendo para quem faz projetos — só aguardando ainda mais modelos!',
  ],
  3: [
    'O sistema ajuda bastante nos projetos do dia a dia.',
    'Algumas opções ainda podem ficar mais simples e didáticas.',
    'Bom custo-benefício, aguardando mais melhorias nas próximas versões.',
    'As ferramentas principais funcionam bem, mas precisei de tempo para aprender.',
    'Gostei dos moldes e bandeiras, poderia ter mais vídeos tutoriais curtos.',
    'Quebra um galho grande na hora de calcular medidas e gerar PDF.',
  ],
  2: [
    'Achei algumas ferramentas um pouco confusas no começo.',
    'Tive dificuldade em algumas configurações do projeto.',
    'No celular alguns detalhes poderiam ficar ainda mais fáceis de mexer.',
    'Faltou um passo a passo mais direto em algumas abas.',
    'Espero melhorias de praticidade nas próximas atualizações.',
  ],
  1: [
    'Tive dificuldade para finalizar meu projeto no sistema.',
    'Precisa melhorar bastante a facilidade de uso e explicação das abas.',
    'Não encontrei facilmente o recurso que eu precisava.',
    'Tive erro ao tentar gerar/baixar meu arquivo e precisei de ajuda.',
    'Faltou mais clareza nas instruções para iniciantes.',
  ],
};

/**
 * Adiciona ou remove uma sugestao como linha organizada (`• texto`),
 * mantendo cada topico limpo e legivel no comentario, na previa e no carrossel.
 */
export function toggleReviewSuggestion(current: string, suggestion: string, maxLen = 600): string {
  const bulletLine = `• ${suggestion}`;
  const lines = current
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const alreadyIdx = lines.findIndex((l) => l === bulletLine || l === suggestion);
  if (alreadyIdx >= 0) {
    lines.splice(alreadyIdx, 1);
    return lines.join('\n');
  }

  const next = [...lines, bulletLine].join('\n');
  return next.length <= maxLen ? next : current;
}

export function hasReviewSuggestion(current: string, suggestion: string): boolean {
  const bulletLine = `• ${suggestion}`;
  return current
    .split('\n')
    .map((l) => l.trim())
    .some((l) => l === bulletLine || l === suggestion);
}
