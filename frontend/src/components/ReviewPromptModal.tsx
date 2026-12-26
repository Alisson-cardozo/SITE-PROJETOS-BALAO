import { useState, type FormEvent } from 'react';
import { Loader2, Lock, Send, Star, X } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  BRAZIL_UF_LIST,
  RATING_LABELS,
  REVIEW_SUGGESTIONS_BY_RATING,
  hasReviewSuggestion,
  toggleReviewSuggestion,
} from '../config/reviewSuggestions';

interface ReviewPromptModalProps {
  token: string;
  userName: string;
  onSubmitted: () => void;
  onDismissToday: () => void;
}

export function ReviewPromptModal({
  token,
  userName,
  onSubmitted,
  onDismissToday,
}: ReviewPromptModalProps) {
  const [rating, setRating] = useState(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [useTeamName, setUseTeamName] = useState(false);
  const [teamName, setTeamName] = useState('');
  const [cidadeUf, setCidadeUf] = useState('');
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accountName = userName.trim() || 'Cliente';
  const finalDisplayName = useTeamName ? teamName.trim() : accountName;
  const activeStars = hoverRating ?? rating;
  const suggestions = REVIEW_SUGGESTIONS_BY_RATING[rating] ?? REVIEW_SUGGESTIONS_BY_RATING[5];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanCity = cidadeUf.trim().toUpperCase();
    const cleanComment = comment.trim();
    if (useTeamName && teamName.trim().length < 2) {
      setError('Informe o nome da sua turma ou equipe (obrigatório).');
      return;
    }
    if (!cleanCity) {
      setError('Selecione seu Estado (UF) — campo obrigatório.');
      return;
    }
    if (cleanComment.length < 8) {
      setError('Escolha uma sugestão ou escreva um comentário com pelo menos 8 caracteres.');
      return;
    }

    setSaving(true);
    try {
      await api.saveMySystemReview(
        {
          rating,
          display_name: finalDisplayName,
          cidade_uf: cleanCity,
          comment: cleanComment,
        },
        token
      );
      onSubmitted();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível enviar sua avaliação.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Avalie o Alisson Projetos"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9600,
        background: 'rgba(2, 6, 14, 0.82)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        overflowY: 'auto',
      }}
      onClick={onDismissToday}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 500,
          maxHeight: '92vh',
          overflowY: 'auto',
          borderRadius: 18,
          background: '#0d1320',
          border: '1px solid rgba(124, 245, 26, 0.35)',
          boxShadow: '0 24px 60px rgba(0, 0, 0, 0.7)',
          padding: 22,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          color: '#f1f5f9',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
          <div>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 11,
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: '#befa86',
                marginBottom: 4,
              }}
            >
              <Star size={12} color="#7cf51a" fill="#7cf51a" /> Sua opinião importa muito
            </span>
            <h3 style={{ margin: 0, fontSize: 18.5, fontWeight: 900, color: '#fff' }}>
              O que você está achando do sistema?
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#94a3b8', lineHeight: 1.45 }}>
              Leva menos de 15 segundos! Avalie com estrelas e ajude outros projetistas.
            </p>
          </div>
          <button
            type="button"
            onClick={onDismissToday}
            aria-label="Fechar e lembrar amanhã"
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              border: '1px solid #334155',
              background: '#111a2e',
              color: '#cbd5e1',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Estrelas */}
        <div>
          <span style={{ display: 'block', fontSize: 12.5, fontWeight: 700, color: '#e2e8f0', marginBottom: 7 }}>
            Sua nota *
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {[1, 2, 3, 4, 5].map((star) => {
              const filled = star <= activeStars;
              return (
                <button
                  key={star}
                  type="button"
                  onClick={() => setRating(star)}
                  onMouseEnter={() => setHoverRating(star)}
                  onMouseLeave={() => setHoverRating(null)}
                  aria-label={`${star} estrela${star > 1 ? 's' : ''}`}
                  style={{
                    width: 42,
                    height: 42,
                    borderRadius: 10,
                    background: filled ? 'rgba(250, 204, 21, 0.14)' : '#111827',
                    border: `1px solid ${filled ? 'rgba(250, 204, 21, 0.65)' : '#263349'}`,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Star size={21} color={filled ? '#facc15' : '#64748b'} fill={filled ? '#facc15' : 'none'} />
                </button>
              );
            })}
            <span style={{ marginLeft: 4, fontSize: 12.5, fontWeight: 700, color: '#fde047' }}>
              {activeStars}/5 · {RATING_LABELS[activeStars]}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setUseTeamName(false)}
              className={!useTeamName ? 'mold-save-button' : 'mold-secondary-button'}
              style={{ flex: '1 1 130px', justifyContent: 'center', fontSize: 12, padding: '7px 10px' }}
            >
              Meu nome ({accountName})
            </button>
            <button
              type="button"
              onClick={() => setUseTeamName(true)}
              className={useTeamName ? 'mold-save-button' : 'mold-secondary-button'}
              style={{ flex: '1 1 130px', justifyContent: 'center', fontSize: 12, padding: '7px 10px' }}
            >
              Nome da turma / equipe
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            {useTeamName ? (
              <label className="auth-field" style={{ margin: 0 }}>
                <span>Nome da turma / equipe *</span>
                <input
                  type="text"
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  maxLength={120}
                  placeholder="Ex: Turma do Céu..."
                  required
                />
              </label>
            ) : (
              <label className="auth-field" style={{ margin: 0 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  Seu nome <Lock size={11} color="#94a3b8" />
                </span>
                <input
                  type="text"
                  value={accountName}
                  readOnly
                  disabled
                  style={{ opacity: 0.78, cursor: 'not-allowed', background: 'rgba(15,23,42,0.6)' }}
                />
              </label>
            )}

            <label className="auth-field" style={{ margin: 0 }}>
              <span>Estado (UF) *</span>
              <select
                value={cidadeUf}
                onChange={(e) => setCidadeUf(e.target.value)}
                required
              >
                <option value="">Selecione...</option>
                {BRAZIL_UF_LIST.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Sugestões conforme a estrela */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: '#7dd3fc' }}>
            Sugestões rápidas para {rating} estrela{rating > 1 ? 's' : ''} (pode escolher mais de uma):
          </span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 155, overflowY: 'auto', paddingRight: 4 }}>
            {suggestions.map((sug) => {
              const selected = hasReviewSuggestion(comment, sug);
              return (
                <button
                  key={sug}
                  type="button"
                  onClick={() => setComment((prev) => toggleReviewSuggestion(prev, sug))}
                  style={{
                    textAlign: 'left',
                    fontSize: 11.5,
                    lineHeight: 1.35,
                    padding: '6px 9px',
                    borderRadius: 9,
                    border: `1px solid ${selected ? '#7cf51a' : 'rgba(56, 189, 248, 0.32)'}`,
                    background: selected ? 'rgba(124, 245, 26, 0.14)' : 'rgba(15, 23, 42, 0.85)',
                    color: selected ? '#e2f9cc' : '#cbd5e1',
                    cursor: 'pointer',
                  }}
                >
                  {selected ? '✓ ' : '+ '}{sug}
                </button>
              );
            })}
          </div>
        </div>

        <label className="auth-field" style={{ margin: 0 }}>
          <span style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Seu comentário *</span>
            <small style={{ color: '#94a3b8', fontWeight: 500 }}>{comment.length}/600</small>
          </span>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            maxLength={600}
            placeholder="Escolha uma sugestão acima ou escreva sua opinião..."
            required
            style={{
              width: '100%',
              borderRadius: 10,
              border: '1px solid #2a3750',
              background: '#0f1726',
              color: '#e6edf5',
              padding: '9px 11px',
              resize: 'vertical',
              font: 'inherit',
            }}
          />
        </label>

        {error && <p className="auth-form-error" style={{ margin: 0 }}>{error}</p>}

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', paddingTop: 2 }}>
          <button
            type="button"
            className="mold-secondary-button"
            onClick={onDismissToday}
            disabled={saving}
            style={{ fontSize: 12.5, padding: '9px 13px' }}
          >
            Lembrar amanhã
          </button>
          <button
            type="submit"
            className="mold-save-button"
            disabled={saving}
            style={{ flex: 1, justifyContent: 'center', padding: '10px 16px' }}
          >
            {saving ? <Loader2 size={15} className="mold-import-spinner" /> : <Send size={15} />}
            Enviar avaliação
          </button>
        </div>
      </form>
    </div>
  );
}
