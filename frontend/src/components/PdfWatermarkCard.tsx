import { CreditCard, ImagePlus, Loader2, Trash2 } from 'lucide-react';
import { LogoCreditsModal } from './LogoCreditsModal';
import type { LogoWatermarkController } from '../hooks/useLogoWatermark';

interface PdfWatermarkCardProps {
  wm: LogoWatermarkController;
  title?: string;
  compact?: boolean;
}

export function PdfWatermarkCard({ wm, title = "Marca d'água no PDF", compact = false }: PdfWatermarkCardProps) {
  return (
    <>
      <div
        style={{
          background: '#0d1422',
          border: '1px solid #243247',
          borderRadius: 10,
          padding: compact ? '10px 12px' : '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <strong style={{ fontSize: '0.82rem', color: '#f1f5f9' }}>{title}</strong>
          <span style={{ fontSize: '0.73rem', color: wm.chargesCredit ? '#38bdf8' : '#4ade80', fontWeight: 700 }}>
            {wm.isAdminUser
              ? 'Admin · Livre'
              : !wm.chargesCredit
              ? 'Logo própria grátis'
              : `Saldo: ${wm.logoCredits} ${wm.logoCredits === 1 ? 'crédito' : 'créditos'}`}
          </span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(94px, 1fr))',
            gap: 6,
          }}
        >
          <button
            type="button"
            className="mold-secondary-button"
            style={{
              minWidth: 0,
              whiteSpace: 'normal',
              textAlign: 'center',
              lineHeight: 1.25,
              padding: '8px 6px',
              fontSize: '0.73rem',
              justifyContent: 'center',
              ...(wm.watermarkMode === 'system'
                ? {
                    background: 'rgba(56, 189, 248, 0.16)',
                    borderColor: 'rgba(56, 189, 248, 0.55)',
                    color: '#f8fafc',
                  }
                : {}),
            }}
            onClick={() => {
              wm.setWatermarkMode('system');
              wm.setLogoActionError(null);
            }}
          >
            Logo do sistema (Grátis)
          </button>
          <button
            type="button"
            className="mold-secondary-button"
            style={{
              minWidth: 0,
              whiteSpace: 'normal',
              textAlign: 'center',
              lineHeight: 1.25,
              padding: '8px 6px',
              fontSize: '0.73rem',
              justifyContent: 'center',
              ...(wm.watermarkMode === 'none'
                ? {
                    background: 'rgba(56, 189, 248, 0.16)',
                    borderColor: 'rgba(56, 189, 248, 0.55)',
                    color: '#f8fafc',
                  }
                : {}),
            }}
            onClick={() => {
              wm.setWatermarkMode('none');
              wm.setLogoActionError(null);
            }}
          >
            Sem logo (Grátis)
          </button>
          <button
            type="button"
            className="mold-secondary-button"
            style={{
              minWidth: 0,
              whiteSpace: 'normal',
              textAlign: 'center',
              lineHeight: 1.25,
              padding: '8px 6px',
              fontSize: '0.73rem',
              justifyContent: 'center',
              ...(wm.watermarkMode === 'custom'
                ? {
                    background: 'rgba(56, 189, 248, 0.16)',
                    borderColor: 'rgba(56, 189, 248, 0.55)',
                    color: '#f8fafc',
                  }
                : {}),
            }}
            onClick={() => {
              wm.setWatermarkMode('custom');
              wm.setLogoActionError(null);
            }}
          >
            {wm.chargesCredit ? 'Minha logo (1 crédito)' : 'Minha logo (Grátis)'}
          </button>
        </div>

        {wm.useCustomLogo && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 2 }}>
            {wm.customLogoData ? (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '6px 8px',
                  borderRadius: 8,
                  background: '#0b1220',
                  border: '1px solid #243247',
                }}
              >
                <img
                  src={wm.customLogoData}
                  alt="Minha logo"
                  style={{ width: 38, height: 38, objectFit: 'contain', borderRadius: 4, background: '#fff' }}
                />
                <div style={{ flex: 1, fontSize: '0.74rem', color: '#cbd5e1' }}>
                  <strong>Logo carregada</strong>
                  <div style={{ color: '#94a3b8' }}>
                    {wm.chargesCredit
                      ? 'Consome 1 crédito ao baixar ou enviar PDF'
                      : 'Liberada grátis nesta ferramenta'}
                  </div>
                </div>
                <button
                  type="button"
                  title="Remover minha logo"
                  onClick={() => void wm.handleRemoveCustomLogo()}
                  disabled={wm.uploadingLogo}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#f87171',
                    cursor: 'pointer',
                    padding: 4,
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ) : (
              <small style={{ color: '#94a3b8', fontSize: '0.73rem' }}>
                Envie sua logo (PNG com fundo transparente fica melhor).
              </small>
            )}

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <label
                className="mold-secondary-button"
                style={{
                  flex: '1 1 120px',
                  minWidth: 0,
                  whiteSpace: 'normal',
                  textAlign: 'center',
                  lineHeight: 1.25,
                  cursor: 'pointer',
                  justifyContent: 'center',
                  margin: 0,
                }}
              >
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  style={{ display: 'none' }}
                  disabled={wm.uploadingLogo}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void wm.handleUploadCustomLogo(f);
                  }}
                />
                {wm.uploadingLogo ? <Loader2 size={14} className="mold-import-spinner" /> : <ImagePlus size={14} />}
                {wm.customLogoData ? 'Trocar logo' : 'Enviar minha logo'}
              </label>
              {wm.chargesCredit && (
                <button
                  type="button"
                  className="mold-secondary-button"
                  style={{
                    flex: '1 1 120px',
                    minWidth: 0,
                    whiteSpace: 'normal',
                    textAlign: 'center',
                    lineHeight: 1.25,
                    justifyContent: 'center',
                    borderColor: 'rgba(245, 158, 11, 0.5)',
                    color: '#fbbf24',
                  }}
                  onClick={() => wm.setLogoCreditsModalOpen(true)}
                >
                  <CreditCard size={14} />
                  Comprar créditos
                </button>
              )}
            </div>
          </div>
        )}

        {wm.logoActionError && (
          <small style={{ color: '#fca5a5', fontSize: '0.74rem', lineHeight: 1.35 }}>{wm.logoActionError}</small>
        )}
      </div>

      <LogoCreditsModal
        open={wm.logoCreditsModalOpen}
        token={wm.token}
        packages={wm.logoPackages}
        currentCredits={wm.logoCredits}
        onClose={() => wm.setLogoCreditsModalOpen(false)}
        onCredited={(newBalance) => {
          wm.setLogoCredits(newBalance);
          window.dispatchEvent(new CustomEvent('logo-credits-updated', { detail: newBalance }));
        }}
      />
    </>
  );
}
