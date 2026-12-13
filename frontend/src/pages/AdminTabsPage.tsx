import { useCallback, useEffect, useState } from 'react';
import { Loader2, Play } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { hideableNavItems } from '../config/userNavigation';
import type { TutorialConfig } from '../types';

export function AdminTabsPage() {
  const { token } = useAuth();
  const [tutorials, setTutorials] = useState<Record<string, TutorialConfig>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api.getSystemSettings(token);
      setTutorials(response.data.tutorials || {});
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel carregar os tutoriais.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const setTutorialShow = (id: string, show: boolean) => {
    setTutorials((prev) => ({
      ...prev,
      [id]: {
        ...(prev[id] || { video_url: '' }),
        show,
      },
    }));
  };

  const setTutorialVideoUrl = (id: string, video_url: string) => {
    setTutorials((prev) => {
      const current = prev[id];
      const hasUrl = video_url.trim() !== '';
      return {
        ...prev,
        [id]: {
          show: current ? current.show : hasUrl,
          video_url,
        },
      };
    });
  };

  const handleSave = async () => {
    if (!token) return;
    setError(null);
    setSuccess(false);
    setSaving(true);
    try {
      await api.adminUpdateSystemSettings({ tutorials }, token);
      setSuccess(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Nao foi possivel salvar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bandeira-workspace">
      <div className="bandeira-main-panel">
        <div className="bandeira-panel-header">
          <h2>Abas — Links de Tutorial</h2>
          <p>
            Configure apenas o link do vídeo tutorial (YouTube) para cada aba do sistema. Quando ativado, o botão de
            tutorial aparece no topo da respectiva tela para os usuários.
          </p>
        </div>

        {loading ? (
          <p className="bandeira-size-hint">
            <Loader2 size={14} className="mold-import-spinner" /> Carregando...
          </p>
        ) : (
          <div className="bandeira-create-panel">
            <div className="admin-tabs-list">
              {hideableNavItems.map((item) => {
                const Icon = item.icon;
                const config = tutorials[item.id];
                return (
                  <div key={item.id} className="admin-tabs-row-wrap">
                    <div className="admin-tabs-row" style={{ cursor: 'default' }}>
                      <div className="admin-tabs-row-info">
                        <Icon size={18} />
                        <div>
                          <strong>{item.label}</strong>
                          <span>{item.description}</span>
                        </div>
                      </div>
                      <label className="rifa-checkbox-row admin-tabs-toggle" style={{ margin: 0, userSelect: 'none' }}>
                        <input
                          type="checkbox"
                          checked={config?.show ?? false}
                          onChange={(e) => setTutorialShow(item.id, e.target.checked)}
                        />
                        <Play size={13} />
                        <span>Botão de Tutorial</span>
                      </label>
                    </div>

                    <div className="admin-tabs-tutorial-row">
                      <div className="admin-tabs-tutorial-input-row">
                        <input
                          type="text"
                          value={config?.video_url ?? ''}
                          onChange={(e) => setTutorialVideoUrl(item.id, e.target.value)}
                          placeholder="Cole o link do vídeo tutorial (ex: https://www.youtube.com/watch?v=xxxx)"
                          maxLength={255}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {error ? <p className="mold-import-error">{error}</p> : null}
            {success ? <p className="mold-form-success">Links de tutorial salvos com sucesso.</p> : null}

            <button type="button" className="mold-save-button" onClick={() => void handleSave()} disabled={saving}>
              {saving ? <Loader2 size={16} className="mold-import-spinner" /> : null}
              Salvar Tutoriais
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
