import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Clock, Loader2, Lock, MapPin, Send, Sparkles, Star } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  BRAZIL_UF_LIST,
  RATING_LABELS,
  REVIEW_SUGGESTIONS_BY_RATING,
  hasReviewSuggestion,
  toggleReviewSuggestion,
} from '../config/reviewSuggestions';
import type { UserSystemReview } from '../types';

export function AvaliarSistemaPage() {
  const { token, user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [existing, setExisting] = useState<UserSystemReview | null>(null);
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [useTeamName, setUseTeamName] = useState(false);
  const [teamName, setTeamName] = useState('');
  const [cidadeUf, setCidadeUf] = useState('');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const accountName = (user?.name ?? '').trim() || 'Cliente';
  const finalDisplayName = useTeamName ? teamName.trim() : accountName;

  const loadMine = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getMySystemReview(token);
      if (res.data) {
        setExisting(res.data);
        setRating(res.data.rating);
        setCidadeUf(res.data.cidade_uf ?? '');
        setComment(res.data.comment);
        if (res.data.display_name && res.data.display_name.trim() !== accountName) {
          setUseTeamName(true);
          setTeamName(res.data.display_name);
        } else {
          setUseTeamName(false);
          setTeamName('');
        }
      } else {
        setExisting(null);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar sua avaliação.');
    } finally {
      setLoading(false);
    }
  }, [token, accountName]);

  useEffect(() => {
    void loadMine();
  }, [loadMine]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setError(null);
    setSuccess(null);

    const cleanCity = cidadeUf.trim().toUpperCase();
    const cleanComment = comment.trim();
    if (rating < 1 || rating > 5) {
      setError('Escolha de 1 a 5 estrelas para avaliar o sistema.');
      return;
    }
    if (useTeamName && teamName.trim().length < 2) {
      setError('Informe o nome da sua turma ou equipe (campo obrigatório).');
      return;
    }
    if (!cleanCity) {
      setError('Selecione seu Estado (UF) — campo obrigatório.');
      return;
    }
    if (cleanComment.length < 8) {
      setError('Escreva um comentário com pelo menos 8 caracteres ou escolha uma das sugestões abaixo.');
      return;
    }

    setSaving(true);
    try {
      const res = await api.saveMySystemReview(
        {
          rating,
          display_name: finalDisplayName,
          cidade_uf: cleanCity,
          comment: cleanComment,
        },
        token
      );
      setExisting(res.data);
      setSuccess(
        res.message ??
          'Avaliação enviada com sucesso! O administrador pode destacá-la no carrossel da página inicial.'
      );
      window.dispatchEvent(new CustomEvent('user-review-submitted'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível enviar sua avaliação.');
    } finally {
      setSaving(false);
    }
  };

  const activeStars = hoverRating ?? rating;
  const suggestions = REVIEW_SUGGESTIONS_BY_RATING[rating] ?? REVIEW_SUGGESTIONS_BY_RATING[5];

  return (
    <section className="mold-catalog-section" style={{ maxWidth: 920, margin: '0 auto' }}>
      <header className="mold-catalog-header" style={{ marginBottom: 18 }}>
        <div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Star size={22} color="#facc15" fill="#facc15" /> Avaliar o Sistema
          </h2>
          <p className="bandeira-size-hint" style={{ marginTop: 4 }}>
            Conte o que você acha do Alisson Projetos! As avaliações selecionadas pelo ADM aparecem no carrossel da nossa página inicial.
          </p>
        </div>
      </header>

      {loading ? (
        <div className="admin-section-card" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Loader2 size={18} className="mold-import-spinner" /> Carregando sua avaliação...
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 18, alignItems: 'start' }}>
          {/* Formulário */}
          <form onSubmit={handleSubmit} className="admin-section-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {existing && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: existing.show_on_landing ? 'rgba(34,197,94,0.14)' : 'rgba(56,189,248,0.12)',
                  border: `1px solid ${existing.show_on_landing ? 'rgba(34,197,94,0.4)' : 'rgba(56,189,248,0.35)'}`,
                  color: existing.show_on_landing ? '#86efac' : '#bae6fd',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                {existing.show_on_landing ? (
                  <>
                    <CheckCircle2 size={16} /> Sua avaliação está em destaque no carrossel da página inicial!
                  </>
                ) : (
                  <>
                    <Clock size={16} /> Avaliação enviada! Aguardando seleção do ADM para aparecer na página inicial.
                  </>
                )}
              </div>
            )}

            <div>
              <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: '#e2e8f0', marginBottom: 8 }}>
                Qual sua nota para o sistema? *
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
                        background: filled ? 'rgba(250, 204, 21, 0.14)' : 'rgba(15, 23, 42, 0.8)',
                        border: `1px solid ${filled ? 'rgba(250, 204, 21, 0.65)' : '#263349'}`,
                        borderRadius: 10,
                        width: 44,
                        height: 44,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        transition: 'transform 0.12s ease',
                        transform: filled ? 'scale(1.04)' : 'scale(1)',
                      }}
                    >
                      <Star
                        size={22}
                        color={filled ? '#facc15' : '#64748b'}
                        fill={filled ? '#facc15' : 'none'}
                      />
                    </button>
                  );
                })}
                <span style={{ marginLeft: 6, fontSize: 13, fontWeight: 700, color: '#fde047' }}>
                  {activeStars}/5 · {RATING_LABELS[activeStars]}
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>
                Como deseja aparecer na avaliação? *
              </span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => setUseTeamName(false)}
                  className={!useTeamName ? 'mold-save-button' : 'mold-secondary-button'}
                  style={{ flex: '1 1 150px', justifyContent: 'center', fontSize: 12.5, padding: '8px 12px' }}
                >
                  Meu nome ({accountName})
                </button>
                <button
                  type="button"
                  onClick={() => setUseTeamName(true)}
                  className={useTeamName ? 'mold-save-button' : 'mold-secondary-button'}
                  style={{ flex: '1 1 150px', justifyContent: 'center', fontSize: 12.5, padding: '8px 12px' }}
                >
                  Nome da turma / equipe
                </button>
              </div>

              {useTeamName ? (
                <label className="auth-field" style={{ margin: 0 }}>
                  <span>Nome da turma ou equipe *</span>
                  <input
                    type="text"
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    maxLength={120}
                    placeholder="Ex: Turma do Céu, Equipe Estrela..."
                    required
                  />
                </label>
              ) : (
                <label className="auth-field" style={{ margin: 0 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    Seu nome <small style={{ color: '#94a3b8', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: 3 }}><Lock size={11} /> fixo da conta</small>
                  </span>
                  <input
                    type="text"
                    value={accountName}
                    readOnly
                    disabled
                    style={{ opacity: 0.78, cursor: 'not-allowed', background: 'rgba(15, 23, 42, 0.6)' }}
                  />
                </label>
              )}
            </div>

            <label className="auth-field">
              <span>Estado (UF) *</span>
              <select
                value={cidadeUf}
                onChange={(e) => setCidadeUf(e.target.value)}
                required
              >
                <option value="">Selecione seu estado...</option>
                {BRAZIL_UF_LIST.map((uf) => (
                  <option key={uf} value={uf}>
                    {uf}
                  </option>
                ))}
              </select>
            </label>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: '#7dd3fc' }}>
                Sugestões para {rating} estrela{rating > 1 ? 's' : ''} (clique para adicionar ou remover — pode escolher mais de uma):
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 210, overflowY: 'auto', paddingRight: 4 }}>
                {suggestions.map((sug) => {
                  const selected = hasReviewSuggestion(comment, sug);
                  return (
                    <button
                      key={sug}
                      type="button"
                      onClick={() => setComment((prev) => toggleReviewSuggestion(prev, sug))}
                      style={{
                        textAlign: 'left',
                        fontSize: 12,
                        lineHeight: 1.35,
                        padding: '7px 10px',
                        borderRadius: 10,
                        border: `1px solid ${selected ? '#7cf51a' : 'rgba(56, 189, 248, 0.35)'}`,
                        background: selected ? 'rgba(124, 245, 26, 0.14)' : 'rgba(15, 23, 42, 0.78)',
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

            <label className="auth-field">
              <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Seu comentário sobre o sistema *</span>
                <small style={{ color: '#94a3b8', fontWeight: 500 }}>{comment.length}/600</small>
              </span>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                rows={4}
                maxLength={600}
                placeholder="Escolha uma sugestão acima ou escreva com suas palavras..."
                required
                style={{
                  width: '100%',
                  borderRadius: 10,
                  border: '1px solid #2a3750',
                  background: '#0f1726',
                  color: '#e6edf5',
                  padding: '10px 12px',
                  resize: 'vertical',
                  font: 'inherit',
                }}
              />
            </label>

            {error && <p className="auth-form-error" style={{ margin: 0 }}>{error}</p>}
            {success && (
              <p
                style={{
                  margin: 0,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'rgba(34,197,94,0.15)',
                  border: '1px solid rgba(34,197,94,0.4)',
                  color: '#86efac',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                {success}
              </p>
            )}

            <button
              type="submit"
              className="mold-save-button"
              disabled={saving}
              style={{ justifyContent: 'center', padding: '12px 18px' }}
            >
              {saving ? <Loader2 size={16} className="mold-import-spinner" /> : <Send size={16} />}
              {existing ? 'Atualizar minha avaliação' : 'Enviar avaliação'}
            </button>
          </form>

          {/* Prévia ao vivo de como fica no carrossel */}
          <div className="admin-section-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#befa86', fontSize: 12, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              <Sparkles size={14} /> Prévia no carrossel da Landing Page
            </div>

            <article
              style={{
                padding: 20,
                borderRadius: 16,
                background: '#0b0f14',
                border: '1px solid rgba(124, 245, 26, 0.3)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'inline-flex', gap: 3 }}>
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star
                      key={s}
                      size={15}
                      color={s <= rating ? '#7cf51a' : '#334155'}
                      fill={s <= rating ? '#7cf51a' : 'none'}
                    />
                  ))}
                </div>
                <span style={{ fontSize: 11, fontWeight: 800, color: '#befa86' }}>{rating}.0 / 5.0</span>
              </div>

              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.65, color: '#e2e8f0', minHeight: 54, whiteSpace: 'pre-line' }}>
                {comment.trim() || 'Seu comentário aparecerá aqui exatamente assim para novos visitantes da plataforma!'}
              </p>

              <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingTop: 10, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: '50%',
                    background: 'rgba(124,245,26,0.16)',
                    border: '1px solid rgba(124,245,26,0.45)',
                    color: '#7cf51a',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 900,
                    fontSize: 14,
                    flexShrink: 0,
                  }}
                >
                  {(finalDisplayName || accountName).slice(0, 1).toUpperCase()}
                </div>
                <div style={{ minWidth: 0 }}>
                  <strong style={{ display: 'block', fontSize: 13.5, color: '#fff' }}>
                    {finalDisplayName || (useTeamName ? 'Nome da Turma / Equipe' : accountName)}
                  </strong>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: '#94a3b8' }}>
                    <MapPin size={11} /> {cidadeUf.trim() || 'UF'}
                  </span>
                </div>
              </div>
            </article>

            <p className="bandeira-size-hint" style={{ margin: 0 }}>
              Todos os campos com * são obrigatórios. O administrador analisa e escolhe quais avaliações entram no carrossel público.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
