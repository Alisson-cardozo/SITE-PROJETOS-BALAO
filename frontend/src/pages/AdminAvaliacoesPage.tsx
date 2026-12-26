import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { AdminSystemReview, AdminSystemReviewsData } from '../types';

type ReviewFilter = 'all' | 'landing' | 'hidden';

function formatDateBr(iso: string): string {
  const d = new Date(iso.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function AdminAvaliacoesPage() {
  const { token } = useAuth();
  const [data, setData] = useState<AdminSystemReviewsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.adminListSystemReviews(token);
      setData(res.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar as avaliações.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleToggleLanding = async (review: AdminSystemReview) => {
    if (!token) return;
    setBusyId(review.id);
    setError(null);
    try {
      const res = await api.adminSetReviewLanding(review.id, !review.show_on_landing, token);
      setData((prev) => {
        if (!prev) return prev;
        const reviews = prev.reviews.map((r) => (r.id === review.id ? res.data : r));
        const approved = reviews.filter((r) => r.show_on_landing).length;
        return {
          reviews,
          stats: {
            ...prev.stats,
            approved,
            pending: Math.max(0, reviews.length - approved),
          },
        };
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível atualizar a exibição.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (review: AdminSystemReview) => {
    if (!token) return;
    if (!window.confirm(`Excluir permanentemente a avaliação de "${review.display_name}"?`)) {
      return;
    }
    setBusyId(review.id);
    setError(null);
    try {
      await api.adminDeleteSystemReview(review.id, token);
      setData((prev) => {
        if (!prev) return prev;
        const reviews = prev.reviews.filter((r) => r.id !== review.id);
        const approved = reviews.filter((r) => r.show_on_landing).length;
        const sum = reviews.reduce((acc, r) => acc + r.rating, 0);
        return {
          reviews,
          stats: {
            total: reviews.length,
            approved,
            pending: Math.max(0, reviews.length - approved),
            average_rating: reviews.length > 0 ? Math.round((sum / reviews.length) * 10) / 10 : 0,
          },
        };
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível excluir a avaliação.');
    } finally {
      setBusyId(null);
    }
  };

  const filteredReviews = useMemo(() => {
    const list = data?.reviews ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((r) => {
      if (filter === 'landing' && !r.show_on_landing) return false;
      if (filter === 'hidden' && r.show_on_landing) return false;
      if (!q) return true;
      return (
        r.display_name.toLowerCase().includes(q) ||
        r.user_name.toLowerCase().includes(q) ||
        r.user_email.toLowerCase().includes(q) ||
        (r.cidade_uf ?? '').toLowerCase().includes(q) ||
        r.comment.toLowerCase().includes(q)
      );
    });
  }, [data?.reviews, filter, search]);

  return (
    <section className="mold-catalog-section" style={{ maxWidth: 1120, margin: '0 auto' }}>
      <header className="mold-catalog-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 18 }}>
        <div>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Star size={22} color="#facc15" fill="#facc15" /> Avaliações dos Usuários (Carrossel da Landing Page)
          </h2>
          <p className="bandeira-size-hint" style={{ marginTop: 4 }}>
            Escolha com 1 clique quais avaliações dos clientes aparecem no carrossel público da página inicial.
          </p>
        </div>
        <button type="button" className="mold-secondary-button" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={15} className={loading ? 'mold-import-spinner' : undefined} /> Atualizar
        </button>
      </header>

      {/* Cards de resumo */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12, marginBottom: 18 }}>
        <div className="admin-section-card" style={{ padding: 16 }}>
          <span style={{ fontSize: 12, color: '#94a3b8' }}>Total de avaliações</span>
          <strong style={{ display: 'block', fontSize: 24, marginTop: 4, color: '#f8fafc' }}>
            {data?.stats.total ?? 0}
          </strong>
        </div>
        <div className="admin-section-card" style={{ padding: 16, borderColor: 'rgba(34,197,94,0.38)' }}>
          <span style={{ fontSize: 12, color: '#86efac' }}>Ativas na Landing Page</span>
          <strong style={{ display: 'block', fontSize: 24, marginTop: 4, color: '#4ade80' }}>
            {data?.stats.approved ?? 0}
          </strong>
        </div>
        <div className="admin-section-card" style={{ padding: 16 }}>
          <span style={{ fontSize: 12, color: '#94a3b8' }}>Não exibidas / aguardando</span>
          <strong style={{ display: 'block', fontSize: 24, marginTop: 4, color: '#fbbf24' }}>
            {data?.stats.pending ?? 0}
          </strong>
        </div>
        <div className="admin-section-card" style={{ padding: 16 }}>
          <span style={{ fontSize: 12, color: '#94a3b8' }}>Nota média geral</span>
          <strong style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 24, marginTop: 4, color: '#fde047' }}>
            <Star size={20} color="#facc15" fill="#facc15" />
            {data && data.stats.total > 0 ? data.stats.average_rating.toFixed(1) : '—'}
          </strong>
        </div>
      </div>

      {/* Filtros e busca */}
      <div className="admin-section-card" style={{ padding: 14, marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {(
            [
              ['all', `Todas (${data?.stats.total ?? 0})`],
              ['landing', `Na Landing Page (${data?.stats.approved ?? 0})`],
              ['hidden', `Não exibidas (${data?.stats.pending ?? 0})`],
            ] as Array<[ReviewFilter, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={filter === key ? 'mold-save-button' : 'mold-secondary-button'}
              style={{ padding: '7px 12px', fontSize: 12.5 }}
              onClick={() => setFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 340 }}>
          <Search size={15} color="#94a3b8" style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, e-mail ou comentário..."
            style={{
              width: '100%',
              padding: '8px 12px 8px 34px',
              borderRadius: 9,
              border: '1px solid #2d3748',
              background: '#0f1726',
              color: '#f8fafc',
              fontSize: 13,
            }}
          />
        </div>
      </div>

      {error && <p className="auth-form-error" style={{ marginBottom: 14 }}>{error}</p>}

      {loading ? (
        <div className="admin-section-card" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Loader2 size={18} className="mold-import-spinner" /> Carregando avaliações...
        </div>
      ) : filteredReviews.length === 0 ? (
        <div className="admin-section-card" style={{ textAlign: 'center', padding: 34, color: '#94a3b8' }}>
          <Star size={30} color="#475569" style={{ marginBottom: 8 }} />
          <p style={{ margin: 0, fontSize: 14 }}>
            {(data?.stats.total ?? 0) === 0
              ? 'Ainda não há avaliações enviadas pelos usuários. Assim que eles avaliarem na aba "Avaliar Sistema", aparecerão aqui para você escolher.'
              : 'Nenhuma avaliação encontrada com este filtro.'}
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 14 }}>
          {filteredReviews.map((review) => {
            const isBusy = busyId === review.id;
            return (
              <article
                key={review.id}
                className="admin-section-card"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  borderColor: review.show_on_landing ? 'rgba(34, 197, 94, 0.55)' : undefined,
                  background: review.show_on_landing ? 'rgba(13, 28, 22, 0.82)' : undefined,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                  <div>
                    <div style={{ display: 'inline-flex', gap: 3, marginBottom: 4 }}>
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          size={15}
                          color={s <= review.rating ? '#facc15' : '#334155'}
                          fill={s <= review.rating ? '#facc15' : 'none'}
                        />
                      ))}
                      <strong style={{ marginLeft: 5, fontSize: 12.5, color: '#fde047' }}>{review.rating}/5</strong>
                    </div>
                    <h3 style={{ margin: 0, fontSize: 15.5, color: '#f8fafc' }}>{review.display_name}</h3>
                    {review.cidade_uf && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: '#7dd3fc', marginTop: 2 }}>
                        <MapPin size={11} /> {review.cidade_uf}
                      </span>
                    )}
                  </div>

                  <span
                    style={{
                      fontSize: 11,
                      fontWeight: 800,
                      padding: '4px 9px',
                      borderRadius: 999,
                      whiteSpace: 'nowrap',
                      background: review.show_on_landing ? 'rgba(34,197,94,0.18)' : 'rgba(148,163,184,0.14)',
                      color: review.show_on_landing ? '#4ade80' : '#94a3b8',
                      border: `1px solid ${review.show_on_landing ? 'rgba(34,197,94,0.4)' : 'rgba(148,163,184,0.22)'}`,
                    }}
                  >
                    {review.show_on_landing ? '✓ Na Landing' : 'Oculta'}
                  </span>
                </div>

                <p
                  style={{
                    margin: 0,
                    fontSize: 13.5,
                    lineHeight: 1.6,
                    color: '#e2e8f0',
                    background: 'rgba(7, 11, 20, 0.55)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    borderRadius: 10,
                    padding: '10px 12px',
                    flex: 1,
                    whiteSpace: 'pre-line',
                  }}
                >
                  {review.comment}
                </p>

                <div style={{ fontSize: 11.5, color: '#94a3b8', display: 'flex', flexWrap: 'wrap', gap: '4px 12px' }}>
                  <span>Conta: <strong style={{ color: '#cbd5e1' }}>{review.user_email}</strong></span>
                  {review.plano_nome && <span>Plano: <strong style={{ color: '#7dd3fc' }}>{review.plano_nome}</strong></span>}
                  <span>Data: {formatDateBr(review.updated_at)}</span>
                </div>

                <div style={{ display: 'flex', gap: 8, paddingTop: 4 }}>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleLanding(review)}
                    className={review.show_on_landing ? 'mold-secondary-button' : 'mold-save-button'}
                    style={{ flex: 1, justifyContent: 'center', fontSize: 12.5, padding: '9px 12px' }}
                  >
                    {isBusy ? (
                      <Loader2 size={14} className="mold-import-spinner" />
                    ) : review.show_on_landing ? (
                      <>
                        <EyeOff size={14} /> Tirar da Landing
                      </>
                    ) : (
                      <>
                        <Eye size={14} /> Mostrar na Landing
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDelete(review)}
                    className="mold-secondary-button rifa-recusar-button"
                    style={{ padding: '9px 11px' }}
                    title="Excluir avaliação"
                    aria-label="Excluir avaliação"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                {review.show_on_landing && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#86efac' }}>
                    <CheckCircle2 size={12} /> Visível no carrossel de avaliações da Landing Page
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
