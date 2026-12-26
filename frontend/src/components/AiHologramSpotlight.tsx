import { useEffect, useState } from 'react';
import { ArrowUpRight, Sparkles } from 'lucide-react';

interface AiPopupMessage {
  tag: string;
  text: string;
  highlight: string;
}

const AI_POPUP_MESSAGES: AiPopupMessage[] = [
  {
    tag: 'Sem cadastro',
    text: 'Aqui você cria seu molde',
    highlight: 'sem precisar ter conta!',
  },
  {
    tag: 'Guia completo',
    text: 'Aqui eu te ajudo',
    highlight: 'passo a passo nas medidas e no laudo!',
  },
  {
    tag: 'Cálculo instantâneo',
    text: 'Calculo gomo, boca, arame, área e volume',
    highlight: 'automaticamente na hora.',
  },
  {
    tag: 'Compra avulsa',
    text: 'Não quer assinar plano agora?',
    highlight: 'Compre só 1 molde separado em 1:1!',
  },
  {
    tag: 'Pronto p/ plotter',
    text: 'Você escolhe o modelo oficial e recebe',
    highlight: 'o laudo + PDF 1:1 pronto para imprimir.',
  },
];

const MINI_POPUP_CHIPS = [
  'Sem precisar ter conta',
  'Ajuda passo a passo',
  'Laudo técnico automático',
  'Molde avulso 1:1',
];

interface AiHologramSpotlightProps {
  compact?: boolean;
}

export function AiHologramSpotlight({ compact = false }: AiHologramSpotlightProps) {
  const [msgIdx, setMsgIdx] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setMsgIdx((prev) => (prev + 1) % AI_POPUP_MESSAGES.length);
    }, 3800);
    return () => window.clearInterval(timer);
  }, []);

  const current = AI_POPUP_MESSAGES[msgIdx];
  const next = AI_POPUP_MESSAGES[(msgIdx + 1) % AI_POPUP_MESSAGES.length];

  return (
    <a
      href="/solicitar-molde"
      className={`lp-ai-holo-card${compact ? ' is-compact' : ''}`}
      aria-label="Acessar Inteligência Artificial para criar molde e gerar laudo sem precisar ter conta"
    >
      <div className="lp-ai-holo-top">
        {/* Holograma animado da IA */}
        <div className="lp-ai-holo-stage" aria-hidden="true">
          <span className="lp-ai-holo-ring" />
          <span className="lp-ai-holo-ring is-outer" />
          <div className="lp-ai-holo-orb">
            <img
              src="/landing/ia-holograma.gif"
              alt="Assistente Inteligência Artificial"
              className="lp-ai-holo-gif"
            />
          </div>
          <span className="lp-ai-holo-live">
            <i /> IA ONLINE
          </span>
        </div>

        {/* Pop-ups animados saindo da IA */}
        <div className="lp-ai-holo-popups">
          <div className="lp-ai-holo-eyebrow">
            <span className="lp-ai-dot" />
            <span>Inteligência Artificial · Alisson Projetos</span>
            <span className="lp-ai-voice-bars" aria-hidden="true">
              <i /><i /><i /><i />
            </span>
          </div>

          <div key={msgIdx} className="lp-ai-popup-bubble is-primary">
            <span className="lp-ai-popup-tag">
              <Sparkles size={11} /> {current.tag}
            </span>
            <p>
              “{current.text} <strong>{current.highlight}</strong>”
            </p>
          </div>

          {!compact && (
            <div className="lp-ai-popup-bubble is-ghost" aria-hidden="true">
              <span>Próximo passo:</span> {next.text} {next.highlight}
            </div>
          )}

          <div className="lp-ai-popup-chips" aria-hidden="true">
            {MINI_POPUP_CHIPS.map((chip, i) => (
              <span
                key={chip}
                className={`lp-ai-mini-chip${i === msgIdx % MINI_POPUP_CHIPS.length ? ' is-lit' : ''}`}
                style={{ ['--chip-delay' as string]: `${i * 0.45}s` }}
              >
                {chip}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Rodapé CTA do botão da IA */}
      <div className="lp-ai-holo-footer">
        <div className="lp-ai-holo-cta-copy">
          <strong>Medida, Laudo e Molde Avulso com nossa IA</strong>
          <small>Clique para conversar agora — não precisa criar conta nem assinar plano</small>
        </div>
        <span className="lp-ai-holo-btn">
          <span>Acessar IA</span>
          <span className="lp-circle-arrow" aria-hidden="true">
            <ArrowUpRight size={14} />
          </span>
        </span>
      </div>
    </a>
  );
}
