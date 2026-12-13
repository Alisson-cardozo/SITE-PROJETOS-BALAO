import { useMemo, useState } from 'react';
import { ChevronLeft, Search, X } from 'lucide-react';
import { BalloonThumbSvg } from './BalloonThumbSvg';
import {
  MOLD_CATEGORY_ORDER,
  type MoldDataEntry,
  type MoldOption,
} from '../lib/moldCatalog';

interface MoldCatalogPickerModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  modelsData: Record<string, MoldDataEntry> | null;
  modelsList: MoldOption[];
  modelsByCategory: Record<string, MoldOption[]>;
  selectedMoldKey: string;
  onSelect: (key: string) => void;
  onClose: () => void;
}

/** Modal visual de seleção de modelos de balão por categoria e silhueta SVG. */
export function MoldCatalogPickerModal({
  open,
  title,
  subtitle,
  modelsData,
  modelsList,
  modelsByCategory,
  selectedMoldKey,
  onSelect,
  onClose,
}: MoldCatalogPickerModalProps) {
  const [currentCategory, setCurrentCategory] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  const filteredModels = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (q) {
      const pool = currentCategory ? modelsByCategory[currentCategory] || [] : modelsList;
      return pool.filter((m) => m.name.toLowerCase().includes(q) || m.key.toLowerCase().includes(q));
    }
    if (!currentCategory) return [];
    return modelsByCategory[currentCategory] || [];
  }, [modelsList, modelsByCategory, currentCategory, searchTerm]);

  if (!open) return null;

  return (
    <div className="bp-3d-picker-backdrop" style={{ zIndex: 140 }} onClick={onClose}>
      <div className="bp-3d-picker-modal" onClick={(e) => e.stopPropagation()}>
        <div className="bp-3d-picker-header">
          <div>
            <h3 style={{ margin: 0, color: '#f8fafc', fontSize: '1.05rem' }}>{title}</h3>
            <p style={{ margin: '3px 0 0', color: '#94a3b8', fontSize: '0.78rem' }}>
              {subtitle ||
                `Todos os ${modelsList.length} modelos disponíveis organizados por categoria — clique para selecionar.`}
            </p>
          </div>
          <button type="button" className="mold-import-button" onClick={onClose}>
            <X size={15} />
            Fechar
          </button>
        </div>

        <div className="bp-3d-picker-toolbar">
          {currentCategory !== null || searchTerm.trim() !== '' ? (
            <button
              type="button"
              className="modelo3d-back-btn"
              onClick={() => {
                setCurrentCategory(null);
                setSearchTerm('');
              }}
            >
              <ChevronLeft size={16} />
              <span>Todas Categorias</span>
            </button>
          ) : null}
          {currentCategory && !searchTerm.trim() ? (
            <span className="modelo3d-category-title">{currentCategory}</span>
          ) : null}
          <div className="bp-3d-search-wrap" style={{ flex: 1, minWidth: 180 }}>
            <Search size={14} color="#64748b" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por nome do modelo (ex.: Piao, Bagda, Truffy...)"
              className="bp-3d-search"
              style={{ padding: '7px 0', fontSize: '0.82rem' }}
            />
            {searchTerm ? (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer' }}
              >
                <X size={14} />
              </button>
            ) : null}
          </div>
        </div>

        <div className="bp-3d-picker-body">
          {currentCategory !== null || searchTerm.trim() !== '' ? (
            <div className="modelo3d-mold-grid bp-3d-mold-grid">
              {filteredModels.length === 0 ? (
                <div className="modelo3d-empty-state">Nenhum modelo encontrado.</div>
              ) : (
                filteredModels.map((m) => {
                  const isSelected = m.key === selectedMoldKey;
                  const g = modelsData?.[m.key];
                  return (
                    <button
                      key={m.key}
                      type="button"
                      className={`modelo3d-mold-item-card${isSelected ? ' selected' : ''}`}
                      onClick={() => {
                        onSelect(m.key);
                        onClose();
                      }}
                    >
                      <div
                        className="modelo3d-mold-preview-wrap"
                        style={{
                          width: '100%',
                          height: 118,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {g ? (
                          <BalloonThumbSvg
                            id={`bp-pick-${m.key}`}
                            perimeter={g.perimeter}
                            heightAcum={g.heightAcum}
                          />
                        ) : null}
                      </div>
                      <span
                        className="modelo3d-mold-name"
                        title={m.name}
                        style={{ color: '#f59e0b', fontWeight: 700 }}
                      >
                        {m.name}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <div className="modelo3d-categories-grid">
              {MOLD_CATEGORY_ORDER.map((cat) => {
                const items = modelsByCategory[cat];
                if (!items || items.length === 0) return null;
                return (
                  <button
                    key={cat}
                    type="button"
                    className="modelo3d-category-card"
                    onClick={() => setCurrentCategory(cat)}
                  >
                    <span className="modelo3d-category-name">{cat}</span>
                    <span className="modelo3d-category-badge">{items.length}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
