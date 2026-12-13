import { ShieldCheck } from 'lucide-react';
import { GitHubIcon, InstagramIcon, TelegramIcon, WhatsAppIcon } from './BrandIcons';
import { buildSocialUrl, type SocialPlatform } from '../lib/socialLinks';

export interface PublicSocialLinksData {
  telegram?: string | null;
  instagram?: string | null;
  whatsapp?: string | null;
  github?: string | null;
  youtube?: string | null;
}

const SOCIAL_META: Record<SocialPlatform, { label: string; Icon: typeof GitHubIcon }> = {
  github: { label: 'GitHub', Icon: GitHubIcon },
  whatsapp: { label: 'WhatsApp', Icon: WhatsAppIcon },
  telegram: { label: 'Telegram', Icon: TelegramIcon },
  instagram: { label: 'Instagram', Icon: InstagramIcon },
};

export function SocialLinksRow({
  socialLinks,
  showLabels = false,
}: {
  socialLinks?: PublicSocialLinksData | null;
  showLabels?: boolean;
}) {
  const entries: Array<{ platform: SocialPlatform; value: string }> = (
    ['github', 'whatsapp', 'telegram', 'instagram'] as SocialPlatform[]
  )
    .map((platform) => ({ platform, value: socialLinks?.[platform]?.trim() || '' }))
    .filter((entry) => entry.value !== '');

  if (entries.length === 0) return null;

  return (
    <div className="app-footer-socials">
      {entries.map(({ platform, value }) => {
        const { label, Icon } = SOCIAL_META[platform];
        return (
          <a
            key={platform}
            className={`${showLabels ? 'lp-social-pill' : 'app-footer-social-link'} ${platform}`}
            href={buildSocialUrl(platform, value)}
            target="_blank"
            rel="noreferrer"
            title={label}
          >
            <Icon size={17} />
            {showLabels && <span>{label}</span>}
          </a>
        );
      })}
    </div>
  );
}

/**
 * Aviso oficial de compromisso com a segurança e o meio ambiente (Lei nº 9.605/1998, Art. 42).
 * Exibido tanto no rodapé do sistema logado quanto no rodapé da landing page.
 */
export function EcoCommitmentBanner() {
  return (
    <div className="eco-commitment-box">
      <div className="eco-commitment-head">
        <ShieldCheck size={16} className="eco-commitment-icon" />
        <strong>ALISSON PROJETOS — COMPROMISSO COM A SEGURANÇA E O MEIO AMBIENTE</strong>
      </div>
      <p>
        O <strong>ALISSON PROJETOS</strong> apoia e valoriza exclusivamente a cultura do balão ecológico, sem fogo ou
        dispositivos incendiários, promovendo a arte, a criatividade e a preservação ambiental.
      </p>
      <p>Não incentivamos práticas que coloquem em risco vidas, propriedades ou a natureza.</p>
      <p>
        Nosso compromisso está alinhado à <strong>Lei Federal nº 9.605/1998, Art. 42 (Lei de Crimes Ambientais)</strong>,
        que estabelece penalidades para atividades envolvendo balões que possam provocar incêndios.
      </p>
      <p className="eco-commitment-closing">
        <strong>ALISSON PROJETOS — Nossa arte respeita a vida e o meio ambiente.</strong>
      </p>
    </div>
  );
}
