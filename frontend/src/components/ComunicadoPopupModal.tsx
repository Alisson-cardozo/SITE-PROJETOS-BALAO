import type { Comunicado } from '../types';

interface Props {
  comunicado: Pick<Comunicado, 'id' | 'titulo' | 'conteudo'>;
  onClose: () => void;
}

/** Pop-up centralizado de comunicado oficial do ADM (funciona logado ou deslogado). */
export function ComunicadoPopupModal({ comunicado, onClose }: Props) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.8)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '20px',
        backdropFilter: 'blur(4px)',
      }}
    >
      <div
        style={{
          background: '#111622',
          border: '2px solid #3182ce',
          borderRadius: '14px',
          padding: '24px',
          maxWidth: '520px',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 10px 10px -5px rgba(0, 0, 0, 0.4)',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            borderBottom: '1px solid #1f293d',
            paddingBottom: '12px',
          }}
        >
          <div style={{ background: 'rgba(49,130,206,0.12)', padding: '8px', borderRadius: '8px' }}>
            <span style={{ fontSize: '20px' }}>📢</span>
          </div>
          <div>
            <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#fff', margin: 0 }}>Aviso Importante</h3>
            <span style={{ fontSize: '11px', color: '#718096' }}>Comunicado oficial</span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <h4 style={{ fontSize: '16px', fontWeight: 600, color: '#38bdf8', margin: 0 }}>{comunicado.titulo}</h4>
          <p
            style={{
              color: '#cbd5e0',
              fontSize: '14px',
              lineHeight: 1.55,
              whiteSpace: 'pre-wrap',
              margin: '4px 0 0 0',
              maxHeight: '260px',
              overflowY: 'auto',
              paddingRight: '6px',
            }}
          >
            {comunicado.conteudo}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          style={{
            background: '#3182ce',
            color: '#fff',
            border: 'none',
            padding: '12px',
            borderRadius: '8px',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '14px',
            marginTop: '4px',
            textAlign: 'center',
            boxShadow: '0 4px 6px rgba(0, 0, 0, 0.2)',
          }}
        >
          Entendi / Fechar
        </button>
      </div>
    </div>
  );
}
