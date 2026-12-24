import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  Database,
  FileImage,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { AdminStorageOverview } from '../types';

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : val >= 100 ? 1 : 2)} ${units[idx]}`;
}

function formatDateBr(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}`;
}

type StorageTab = 'uploads' | 'logos' | 'projects';

export function AdminStoragePage() {
  const { token } = useAuth();
  const [data, setData] = useState<AdminStorageOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<StorageTab>('uploads');
  const [searchQuery, setSearchQuery] = useState('');

  // Filtros e selecao: Pasta public/uploads
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [onlyOrphans, setOnlyOrphans] = useState<boolean>(false);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);

  // Selecao: Logos de clientes
  const [selectedLogoIds, setSelectedLogoIds] = useState<number[]>([]);

  // Filtros e selecao: Projetos no banco
  const [projectKindFilter, setProjectKindFilter] = useState<string>('all');
  const [selectedProjectKeys, setSelectedProjectKeys] = useState<string[]>([]);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.adminGetStorage(token);
      setData(res.data);
      setSelectedPaths([]);
      setSelectedLogoIds([]);
      setSelectedProjectKeys([]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível carregar os dados de armazenamento.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const normSearch = searchQuery.trim().toLowerCase();

  const filteredFiles = useMemo(() => {
    const files = data?.uploads.files ?? [];
    return files.filter((f) => {
      if (folderFilter !== 'all' && f.folder !== folderFilter) return false;
      if (onlyOrphans && !f.is_orphan) return false;
      if (normSearch) {
        const hay = `${f.name} ${f.folder} ${f.owner_name ?? ''} ${f.owner_email ?? ''} ${f.source_label ?? ''}`.toLowerCase();
        if (!hay.includes(normSearch)) return false;
      }
      return true;
    });
  }, [data, folderFilter, onlyOrphans, normSearch]);

  const filteredLogos = useMemo(() => {
    const logos = data?.database.user_logos ?? [];
    if (!normSearch) return logos;
    return logos.filter((l) => `${l.owner_name} ${l.owner_email}`.toLowerCase().includes(normSearch));
  }, [data, normSearch]);

  const filteredProjects = useMemo(() => {
    const projects = data?.database.projects ?? [];
    return projects.filter((p) => {
      if (projectKindFilter !== 'all' && p.kind !== projectKindFilter) return false;
      if (normSearch) {
        const hay = `${p.nome} ${p.kind_label} ${p.owner_name} ${p.owner_email}`.toLowerCase();
        if (!hay.includes(normSearch)) return false;
      }
      return true;
    });
  }, [data, projectKindFilter, normSearch]);

  const togglePath = (path: string) => {
    setSelectedPaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]
    );
  };

  const toggleAllFilteredFiles = () => {
    if (filteredFiles.length === 0) return;
    const allSelected = filteredFiles.every((f) => selectedPaths.includes(f.path));
    if (allSelected) {
      setSelectedPaths((prev) => prev.filter((p) => !filteredFiles.some((f) => f.path === p)));
    } else {
      setSelectedPaths(Array.from(new Set([...selectedPaths, ...filteredFiles.map((f) => f.path)])));
    }
  };

  const toggleLogoId = (id: number) => {
    setSelectedLogoIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleAllFilteredLogos = () => {
    if (filteredLogos.length === 0) return;
    const allSelected = filteredLogos.every((l) => selectedLogoIds.includes(l.id));
    if (allSelected) {
      setSelectedLogoIds((prev) => prev.filter((id) => !filteredLogos.some((l) => l.id === id)));
    } else {
      setSelectedLogoIds(Array.from(new Set([...selectedLogoIds, ...filteredLogos.map((l) => l.id)])));
    }
  };

  const toggleProjectKey = (key: string) => {
    setSelectedProjectKeys((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
  };

  const toggleAllFilteredProjects = () => {
    if (filteredProjects.length === 0) return;
    const allSelected = filteredProjects.every((p) => selectedProjectKeys.includes(p.key));
    if (allSelected) {
      setSelectedProjectKeys((prev) => prev.filter((k) => !filteredProjects.some((p) => p.key === k)));
    } else {
      setSelectedProjectKeys(Array.from(new Set([...selectedProjectKeys, ...filteredProjects.map((p) => p.key)])));
    }
  };

  const handleDeleteSelectedFiles = async () => {
    if (!token || selectedPaths.length === 0 || busy) return;
    const ok = window.confirm(
      `Apagar permanentemente ${selectedPaths.length} imagem(ns) selecionada(s) da pasta DESTE sistema na VPS?`
    );
    if (!ok) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.adminDeleteStorageFiles(selectedPaths, token);
      setNotice(
        `Apagado(s) ${res.data.deleted_count} arquivo(s) da pasta do sistema — liberados ${formatBytes(res.data.freed_bytes)}.`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao apagar arquivos.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSelectedLogos = async () => {
    if (!token || selectedLogoIds.length === 0 || busy) return;
    const ok = window.confirm(
      `Apagar permanentemente ${selectedLogoIds.length} logo(s) de cliente selecionada(s) do banco DESTE sistema?`
    );
    if (!ok) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.adminDeleteStorageDbItems(
        selectedLogoIds.map((id) => ({ kind: 'user_logo' as const, id })),
        token
      );
      setNotice(
        `Removida(s) ${res.data.deleted_count} logo(s) de cliente — liberados ${formatBytes(res.data.freed_bytes)}.`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao apagar logos.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSelectedProjects = async () => {
    if (!token || selectedProjectKeys.length === 0 || busy) return;
    const projectByKey = new Map((data?.database.projects ?? []).map((p) => [p.key, p]));
    const payload = selectedProjectKeys
      .map((k) => projectByKey.get(k))
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map((p) => ({ kind: p.kind, id: p.id }));
    if (payload.length === 0) return;

    const ok = window.confirm(
      `Apagar permanentemente ${payload.length} projeto(s) salvo(s) selecionado(s) do banco DESTE sistema? Essa ação não pode ser desfeita.`
    );
    if (!ok) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.adminDeleteStorageDbItems(payload, token);
      setNotice(
        `Apagado(s) ${res.data.deleted_count} projeto(s) — liberados ${formatBytes(res.data.freed_bytes)}.`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao apagar projetos.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuickCleanup = async (
    action: 'orphans' | 'older_than' | 'clear_logs' | 'clear_db_qr' | 'clear_inactive_logos',
    confirmMsg: string,
    days?: number
  ) => {
    if (!token || busy) return;
    if (!window.confirm(confirmMsg)) return;
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await api.adminCleanupStorage({ action, days }, token);
      setNotice(
        `Limpeza concluída: ${res.data.deleted_count} item(ns) removido(s) · liberados ${formatBytes(res.data.freed_bytes)}.`
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao executar limpeza.');
    } finally {
      setBusy(false);
    }
  };

  const dbTotalBytes = useMemo(
    () => (data?.database.tables ?? []).reduce((sum, t) => sum + t.size_bytes, 0),
    [data]
  );

  return (
    <div className="bandeira-workspace admin-page-shell">
      <div style={{ width: '100%', maxWidth: '1240px', minWidth: 0, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Header */}
        <div
          className="admin-sub-card"
          style={{
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: 42, height: 42, borderRadius: 11, background: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.4)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
              <HardDrive size={22} color="#f59e0b" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '21px', fontWeight: 700, color: '#f8fafc' }}>
                Armazenamento & Limpeza de Imagens (VPS)
              </h2>
              <p style={{ margin: '3px 0 0', fontSize: '13px', color: '#94a3b8' }}>
                Veja de quem é cada imagem/projeto salvo neste sistema, selecione tudo o que quiser e apague com segurança.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void load()}
            style={{
              background: '#161e2e',
              border: '1px solid #2b3a55',
              color: '#cbd5e1',
              borderRadius: '8px',
              padding: '9px 14px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <RefreshCw size={14} className={loading ? 'mold-import-spinner' : ''} />
            Atualizar
          </button>
        </div>

        {/* Garantia de isolamento de pasta/sistema */}
        {data?.scope && (
          <div
            style={{
              padding: '11px 14px',
              borderRadius: '10px',
              background: 'rgba(16, 185, 129, 0.1)',
              border: '1px solid rgba(16, 185, 129, 0.35)',
              color: '#a7f3d0',
              fontSize: '12.5px',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '10px',
              lineHeight: 1.5,
            }}
          >
            <ShieldCheck size={18} color="#34d399" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong>Isolado somente neste sistema:</strong> as exclusões atuam{' '}
              <u>exclusivamente</u> dentro da pasta{' '}
              <code style={{ background: 'rgba(0,0,0,0.35)', padding: '1px 5px', borderRadius: 4 }}>
                {data.scope.uploads_dir}
              </code>
              {data.scope.database_name ? (
                <>
                  {' '}e do banco{' '}
                  <code style={{ background: 'rgba(0,0,0,0.35)', padding: '1px 5px', borderRadius: 4 }}>
                    {data.scope.database_name}
                  </code>
                </>
              ) : null}
              . Nenhum outro site ou pasta da VPS pode ser acessado ou apagado por esta tela.
            </div>
          </div>
        )}

        {notice && (
          <div style={{ padding: '12px 14px', borderRadius: '10px', background: 'rgba(34,197,94,0.14)', border: '1px solid rgba(34,197,94,0.4)', color: '#86efac', fontSize: '13px', fontWeight: 600 }}>
            {notice}
          </div>
        )}
        {error && (
          <div style={{ padding: '12px 14px', borderRadius: '10px', background: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: '13px' }}>
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="admin-sub-card" style={{ textAlign: 'center', padding: '40px', color: '#94a3b8' }}>
            <Loader2 size={20} className="mold-import-spinner" /> Analisando pastas e banco de dados deste sistema...
          </div>
        ) : data ? (
          <>
            {/* Resumo Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
              <div className="admin-sub-card" style={{ gap: '6px' }}>
                <span style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 600 }}>DISCO DA VPS</span>
                <strong style={{ fontSize: '20px', color: '#f8fafc' }}>
                  {formatBytes(data.disk.free_bytes)} livres
                </strong>
                <div style={{ height: 7, borderRadius: 999, background: '#1e293b', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${Math.min(100, data.disk.used_pct)}%`,
                      height: '100%',
                      background: data.disk.used_pct > 85 ? '#ef4444' : data.disk.used_pct > 65 ? '#f59e0b' : '#22c55e',
                    }}
                  />
                </div>
                <span style={{ fontSize: '11.5px', color: '#94a3b8' }}>
                  Usado: {formatBytes(data.disk.used_bytes)} de {formatBytes(data.disk.total_bytes)} ({data.disk.used_pct}%)
                </span>
              </div>

              <div className="admin-sub-card" style={{ gap: '6px' }}>
                <span style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 600 }}>PASTA DE IMAGENS (UPLOADS)</span>
                <strong style={{ fontSize: '20px', color: '#38bdf8' }}>
                  {formatBytes(data.uploads.total_bytes)}
                </strong>
                <span style={{ fontSize: '12px', color: '#cbd5e1' }}>
                  {data.uploads.total_files} arquivo(s) ·{' '}
                  <strong style={{ color: data.uploads.orphan_count > 0 ? '#fbbf24' : '#4ade80' }}>
                    {data.uploads.orphan_count} órfão(s) ({formatBytes(data.uploads.orphan_bytes)})
                  </strong>
                </span>
              </div>

              <div className="admin-sub-card" style={{ gap: '6px' }}>
                <span style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 600 }}>LOGOS E PROJETOS NO BANCO</span>
                <strong style={{ fontSize: '20px', color: '#c084fc' }}>
                  {formatBytes(dbTotalBytes)}
                </strong>
                <span style={{ fontSize: '12px', color: '#cbd5e1' }}>
                  {data.database.user_logos.length} logo(s) · {data.database.projects.length} projeto(s) · QR Pix antigos: {data.database.expired_qr_count}
                </span>
              </div>

              <div className="admin-sub-card" style={{ gap: '6px' }}>
                <span style={{ fontSize: '12px', color: '#94a3b8', fontWeight: 600 }}>LOGS DESTE SISTEMA</span>
                <strong style={{ fontSize: '20px', color: '#94a3b8' }}>
                  {formatBytes(data.logs.size_bytes)}
                </strong>
                <span style={{ fontSize: '12px', color: '#cbd5e1' }}>
                  {data.logs.count} arquivo(s) em storage/logs
                </span>
              </div>
            </div>

            {/* Ações rápidas de limpeza */}
            <div className="admin-sub-card" style={{ gap: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Trash2 size={17} color="#f59e0b" />
                <strong style={{ fontSize: '15px', color: '#f8fafc' }}>Limpeza Rápida de Espaço (Somente Este Sistema)</strong>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  disabled={busy || data.uploads.orphan_count === 0}
                  onClick={() =>
                    void handleQuickCleanup(
                      'orphans',
                      `Apagar ${data.uploads.orphan_count} imagem(ns) órfã(s) sem vínculo no banco (${formatBytes(data.uploads.orphan_bytes)})?`
                    )
                  }
                  style={{
                    background: 'rgba(245, 158, 11, 0.16)',
                    border: '1px solid rgba(245, 158, 11, 0.45)',
                    color: '#fde68a',
                    borderRadius: '8px',
                    padding: '9px 13px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: busy || data.uploads.orphan_count === 0 ? 'not-allowed' : 'pointer',
                    opacity: data.uploads.orphan_count === 0 ? 0.5 : 1,
                  }}
                >
                  Apagar imagens órfãs ({data.uploads.orphan_count})
                </button>

                <button
                  type="button"
                  disabled={busy || data.uploads.total_files === 0}
                  onClick={() =>
                    void handleQuickCleanup(
                      'older_than',
                      'Apagar TODAS as imagens na pasta public/uploads DESTE sistema com mais de 30 dias?',
                      30
                    )
                  }
                  style={{
                    background: 'rgba(239, 68, 68, 0.14)',
                    border: '1px solid rgba(239, 68, 68, 0.42)',
                    color: '#fca5a5',
                    borderRadius: '8px',
                    padding: '9px 13px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: busy || data.uploads.total_files === 0 ? 'not-allowed' : 'pointer',
                    opacity: data.uploads.total_files === 0 ? 0.5 : 1,
                  }}
                >
                  Apagar uploads +30 dias
                </button>

                <button
                  type="button"
                  disabled={busy || data.database.expired_qr_count === 0}
                  onClick={() =>
                    void handleQuickCleanup(
                      'clear_db_qr',
                      `Limpar ${data.database.expired_qr_count} imagem(ns) de QR Code Pix expiradas (+15 dias) do banco (${formatBytes(data.database.expired_qr_bytes)})?`
                    )
                  }
                  style={{
                    background: 'rgba(168, 85, 247, 0.16)',
                    border: '1px solid rgba(168, 85, 247, 0.45)',
                    color: '#e9d5ff',
                    borderRadius: '8px',
                    padding: '9px 13px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: busy || data.database.expired_qr_count === 0 ? 'not-allowed' : 'pointer',
                    opacity: data.database.expired_qr_count === 0 ? 0.5 : 1,
                  }}
                >
                  Limpar QR Pix antigos ({data.database.expired_qr_count})
                </button>

                <button
                  type="button"
                  disabled={busy || data.database.inactive_logos_count === 0}
                  onClick={() =>
                    void handleQuickCleanup(
                      'clear_inactive_logos',
                      `Limpar ${data.database.inactive_logos_count} logo(s) de contas bloqueadas ou vencidas há +60 dias (${formatBytes(data.database.inactive_logos_bytes)})?`
                    )
                  }
                  style={{
                    background: 'rgba(168, 85, 247, 0.16)',
                    border: '1px solid rgba(168, 85, 247, 0.45)',
                    color: '#e9d5ff',
                    borderRadius: '8px',
                    padding: '9px 13px',
                    fontSize: '12.5px',
                    fontWeight: 700,
                    cursor: busy || data.database.inactive_logos_count === 0 ? 'not-allowed' : 'pointer',
                    opacity: data.database.inactive_logos_count === 0 ? 0.5 : 1,
                  }}
                >
                  Limpar logos de contas inativas ({data.database.inactive_logos_count})
                </button>

                <button
                  type="button"
                  disabled={busy || data.logs.count === 0}
                  onClick={() =>
                    void handleQuickCleanup(
                      'clear_logs',
                      `Limpar ${data.logs.count} arquivo(s) de log temporário (${formatBytes(data.logs.size_bytes)})?`
                    )
                  }
                  style={{
                    background: '#161e2e',
                    border: '1px solid #334155',
                    color: '#cbd5e1',
                    borderRadius: '8px',
                    padding: '9px 13px',
                    fontSize: '12.5px',
                    fontWeight: 600,
                    cursor: busy || data.logs.count === 0 ? 'not-allowed' : 'pointer',
                    opacity: data.logs.count === 0 ? 0.5 : 1,
                  }}
                >
                  Limpar logs ({data.logs.count})
                </button>
              </div>
            </div>

            {/* Navegação de abas + busca por cliente */}
            <div className="admin-sub-card" style={{ gap: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setActiveTab('uploads')}
                    style={{
                      background: activeTab === 'uploads' ? '#0284c7' : '#0b1220',
                      border: activeTab === 'uploads' ? '1px solid #38bdf8' : '1px solid #263349',
                      color: activeTab === 'uploads' ? '#fff' : '#cbd5e1',
                      borderRadius: '8px',
                      padding: '8px 13px',
                      fontSize: '13px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <FolderOpen size={15} />
                    Pasta do Sistema ({data.uploads.total_files})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('logos')}
                    style={{
                      background: activeTab === 'logos' ? '#7c3aed' : '#0b1220',
                      border: activeTab === 'logos' ? '1px solid #a78bfa' : '1px solid #263349',
                      color: activeTab === 'logos' ? '#fff' : '#cbd5e1',
                      borderRadius: '8px',
                      padding: '8px 13px',
                      fontSize: '13px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <ImageIcon size={15} />
                    Logos dos Clientes ({data.database.user_logos.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveTab('projects')}
                    style={{
                      background: activeTab === 'projects' ? '#0f766e' : '#0b1220',
                      border: activeTab === 'projects' ? '1px solid #2dd4bf' : '1px solid #263349',
                      color: activeTab === 'projects' ? '#fff' : '#cbd5e1',
                      borderRadius: '8px',
                      padding: '8px 13px',
                      fontSize: '13px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                    }}
                  >
                    <Layers size={15} />
                    Projetos Salvos no Banco ({data.database.projects.length})
                  </button>
                </div>

                <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: '340px' }}>
                  <Search size={14} color="#64748b" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    placeholder="Buscar por nome ou e-mail do cliente..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '8px 10px 8px 32px',
                      background: '#0b1220',
                      border: '1px solid #2b3a55',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12.5px',
                    }}
                  />
                </div>
              </div>

              {/* ABA 1: PASTA public/uploads */}
              {activeTab === 'uploads' && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <select
                        value={folderFilter}
                        onChange={(e) => setFolderFilter(e.target.value)}
                        style={{
                          background: '#0b1220',
                          border: '1px solid #2b3a55',
                          color: '#f8fafc',
                          borderRadius: '8px',
                          padding: '6px 10px',
                          fontSize: '12.5px',
                        }}
                      >
                        <option value="all">Todas as subpastas</option>
                        {data.uploads.folders.map((fld) => (
                          <option key={fld.folder} value={fld.folder}>
                            uploads/{fld.folder} ({fld.count} · {formatBytes(fld.size_bytes)})
                          </option>
                        ))}
                      </select>

                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: '#cbd5e1', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={onlyOrphans}
                          onChange={(e) => setOnlyOrphans(e.target.checked)}
                        />
                        Só órfãos (sem dono no banco)
                      </label>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      {filteredFiles.length > 0 && (
                        <button
                          type="button"
                          onClick={toggleAllFilteredFiles}
                          style={{
                            background: '#161e2e',
                            border: '1px solid #334155',
                            color: '#cbd5e1',
                            borderRadius: '8px',
                            padding: '6px 11px',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {filteredFiles.every((f) => selectedPaths.includes(f.path))
                            ? 'Desmarcar todos'
                            : `Selecionar todos (${filteredFiles.length})`}
                        </button>
                      )}

                      {selectedPaths.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteSelectedFiles()}
                          style={{
                            background: '#dc2626',
                            border: 'none',
                            color: '#fff',
                            borderRadius: '8px',
                            padding: '7px 13px',
                            fontSize: '12.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <Trash2 size={13} />
                          Apagar selecionados ({selectedPaths.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {filteredFiles.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '28px 12px', color: '#64748b', fontSize: '13.5px' }}>
                      Nenhuma imagem encontrada em <code style={{ color: '#94a3b8' }}>public/uploads</code> com esses filtros.
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(235px, 1fr))', gap: '10px', maxHeight: '540px', overflowY: 'auto', paddingRight: '4px' }}>
                      {filteredFiles.map((file) => {
                        const checked = selectedPaths.includes(file.path);
                        return (
                          <div
                            key={file.path}
                            onClick={() => togglePath(file.path)}
                            style={{
                              cursor: 'pointer',
                              background: checked ? 'rgba(220, 38, 38, 0.14)' : '#0b1220',
                              border: checked
                                ? '1.5px solid #ef4444'
                                : file.is_orphan
                                  ? '1px solid rgba(245, 158, 11, 0.45)'
                                  : '1px solid #1e293b',
                              borderRadius: '10px',
                              padding: '10px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '8px',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', color: checked ? '#fca5a5' : '#94a3b8' }}>
                                {checked ? <CheckSquare size={14} color="#ef4444" /> : <Square size={14} />}
                                uploads/{file.folder}
                              </span>
                              {file.is_orphan ? (
                                <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px', background: 'rgba(245,158,11,0.18)', color: '#fde68a', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                  <AlertTriangle size={10} /> Órfão
                                </span>
                              ) : (
                                <span style={{ fontSize: '10px', fontWeight: 700, padding: '2px 6px', borderRadius: '999px', background: 'rgba(34,197,94,0.14)', color: '#86efac' }}>
                                  Em uso
                                </span>
                              )}
                            </div>

                            <div
                              style={{
                                height: 105,
                                borderRadius: 7,
                                background: '#050811',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                              }}
                            >
                              {file.is_image ? (
                                <img
                                  src={file.url}
                                  alt={file.name}
                                  loading="lazy"
                                  style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                                />
                              ) : (
                                <FileImage size={28} color="#475569" />
                              )}
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '11.5px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', color: file.owner_name ? '#e2e8f0' : '#fbbf24', fontWeight: 700 }}>
                                <UserIcon size={12} style={{ flexShrink: 0 }} />
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {file.owner_name || 'Sem dono (órfão)'}
                                </span>
                              </div>
                              {file.owner_email && (
                                <span style={{ color: '#94a3b8', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {file.owner_email}
                                </span>
                              )}
                              {file.source_label && (
                                <span style={{ color: '#7dd3fc', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={file.source_label}>
                                  {file.source_label}
                                </span>
                              )}
                              <span style={{ color: '#64748b', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={file.path}>
                                {file.name} · {formatBytes(file.size_bytes)} · {formatDateBr(file.modified_at)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* ABA 2: LOGOS DOS CLIENTES NO BANCO */}
              {activeTab === 'logos' && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <span style={{ fontSize: '12.5px', color: '#94a3b8' }}>
                      Logos próprias enviadas pelos clientes para colocar nos moldes/bandeiras ({filteredLogos.length}).
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      {filteredLogos.length > 0 && (
                        <button
                          type="button"
                          onClick={toggleAllFilteredLogos}
                          style={{
                            background: '#161e2e',
                            border: '1px solid #334155',
                            color: '#cbd5e1',
                            borderRadius: '8px',
                            padding: '6px 11px',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {filteredLogos.every((l) => selectedLogoIds.includes(l.id))
                            ? 'Desmarcar todas'
                            : `Selecionar todas (${filteredLogos.length})`}
                        </button>
                      )}
                      {selectedLogoIds.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteSelectedLogos()}
                          style={{
                            background: '#dc2626',
                            border: 'none',
                            color: '#fff',
                            borderRadius: '8px',
                            padding: '7px 13px',
                            fontSize: '12.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <Trash2 size={13} />
                          Apagar logos selecionadas ({selectedLogoIds.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {filteredLogos.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '28px 12px', color: '#64748b', fontSize: '13.5px' }}>
                      Nenhuma logo de cliente encontrada.
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(235px, 1fr))', gap: '10px', maxHeight: '540px', overflowY: 'auto', paddingRight: '4px' }}>
                      {filteredLogos.map((logo) => {
                        const checked = selectedLogoIds.includes(logo.id);
                        return (
                          <div
                            key={logo.id}
                            onClick={() => toggleLogoId(logo.id)}
                            style={{
                              cursor: 'pointer',
                              background: checked ? 'rgba(220, 38, 38, 0.14)' : '#0b1220',
                              border: checked ? '1.5px solid #ef4444' : '1px solid #1e293b',
                              borderRadius: '10px',
                              padding: '10px',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '8px',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', color: checked ? '#fca5a5' : '#94a3b8' }}>
                                {checked ? <CheckSquare size={14} color="#ef4444" /> : <Square size={14} />}
                                {formatBytes(logo.size_bytes)}
                              </span>
                              <span
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 700,
                                  padding: '2px 7px',
                                  borderRadius: '999px',
                                  background: logo.account_status === 'blocked' || logo.is_expired
                                    ? 'rgba(239,68,68,0.16)'
                                    : 'rgba(34,197,94,0.14)',
                                  color: logo.account_status === 'blocked' || logo.is_expired ? '#fca5a5' : '#86efac',
                                }}
                              >
                                {logo.account_status === 'blocked' ? 'Bloqueado' : logo.is_expired ? 'Vencido' : 'Ativo'}
                              </span>
                            </div>

                            <div
                              style={{
                                height: 105,
                                borderRadius: 7,
                                background: '#050811',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                                padding: '6px',
                              }}
                            >
                              <img
                                src={logo.preview_data}
                                alt={logo.owner_name}
                                loading="lazy"
                                style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
                              />
                            </div>

                            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', fontSize: '11.5px' }}>
                              <strong style={{ color: '#f1f5f9', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {logo.owner_name}
                              </strong>
                              <span style={{ color: '#94a3b8', fontSize: '11px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {logo.owner_email}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}

              {/* ABA 3: PROJETOS PESADOS SALVOS NO BANCO */}
              {activeTab === 'projects' && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <select
                      value={projectKindFilter}
                      onChange={(e) => setProjectKindFilter(e.target.value)}
                      style={{
                        background: '#0b1220',
                        border: '1px solid #2b3a55',
                        color: '#f8fafc',
                        borderRadius: '8px',
                        padding: '6px 10px',
                        fontSize: '12.5px',
                      }}
                    >
                      <option value="all">Todos os tipos de projeto</option>
                      <option value="riscado">Riscado / Leque</option>
                      <option value="gaiola_prato">Biscoito / Gaiola / Pipa</option>
                      <option value="bandeira">Bandeira (Tacos)</option>
                      <option value="lanterna">Lanternagem de Bojo</option>
                    </select>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      {filteredProjects.length > 0 && (
                        <button
                          type="button"
                          onClick={toggleAllFilteredProjects}
                          style={{
                            background: '#161e2e',
                            border: '1px solid #334155',
                            color: '#cbd5e1',
                            borderRadius: '8px',
                            padding: '6px 11px',
                            fontSize: '12px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {filteredProjects.every((p) => selectedProjectKeys.includes(p.key))
                            ? 'Desmarcar todos'
                            : `Selecionar todos (${filteredProjects.length})`}
                        </button>
                      )}
                      {selectedProjectKeys.length > 0 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteSelectedProjects()}
                          style={{
                            background: '#dc2626',
                            border: 'none',
                            color: '#fff',
                            borderRadius: '8px',
                            padding: '7px 13px',
                            fontSize: '12.5px',
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '6px',
                          }}
                        >
                          <Trash2 size={13} />
                          Apagar projetos selecionados ({selectedProjectKeys.length})
                        </button>
                      )}
                    </div>
                  </div>

                  {filteredProjects.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '28px 12px', color: '#64748b', fontSize: '13.5px' }}>
                      Nenhum projeto salvo encontrado com esses filtros.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '520px', overflowY: 'auto', paddingRight: '4px' }}>
                      {filteredProjects.map((proj) => {
                        const checked = selectedProjectKeys.includes(proj.key);
                        return (
                          <div
                            key={proj.key}
                            onClick={() => toggleProjectKey(proj.key)}
                            style={{
                              cursor: 'pointer',
                              background: checked ? 'rgba(220, 38, 38, 0.14)' : '#0b1220',
                              border: checked ? '1.5px solid #ef4444' : '1px solid #1e293b',
                              borderRadius: '9px',
                              padding: '10px 12px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '12px',
                              flexWrap: 'wrap',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 260px' }}>
                              {checked ? <CheckSquare size={16} color="#ef4444" /> : <Square size={16} color="#64748b" />}
                              <div style={{ minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                                  <strong style={{ color: '#f8fafc', fontSize: '13.5px' }}>{proj.nome}</strong>
                                  <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: 'rgba(45, 212, 191, 0.14)', color: '#5eead4' }}>
                                    {proj.kind_label}
                                  </span>
                                </div>
                                <span style={{ fontSize: '12px', color: '#94a3b8' }}>
                                  Cliente: <strong style={{ color: '#cbd5e1' }}>{proj.owner_name}</strong>
                                  {proj.owner_email ? ` (${proj.owner_email})` : ''}
                                </span>
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', fontSize: '12px' }}>
                              <span style={{ color: '#64748b' }}>{formatDateBr(proj.updated_at)}</span>
                              <strong style={{ color: '#c084fc', fontSize: '13.5px', minWidth: '72px', textAlign: 'right' }}>
                                {formatBytes(proj.size_bytes)}
                              </strong>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Resumo por tabela no Banco */}
            <div className="admin-sub-card" style={{ gap: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Database size={16} color="#c084fc" />
                <strong style={{ fontSize: '14.5px', color: '#f8fafc' }}>
                  Resumo de Espaço no Banco de Dados (Somente Este Sistema)
                </strong>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '8px' }}>
                {data.database.tables.map((t) => (
                  <div
                    key={t.key}
                    style={{
                      background: '#0b1220',
                      border: '1px solid #1e293b',
                      borderRadius: '9px',
                      padding: '10px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '3px',
                    }}
                  >
                    <span style={{ fontSize: '12px', color: '#94a3b8' }}>{t.label}</span>
                    <strong style={{ fontSize: '15px', color: '#f8fafc' }}>{formatBytes(t.size_bytes)}</strong>
                    <span style={{ fontSize: '11.5px', color: '#64748b' }}>{t.count} registro(s)</span>
                  </div>
                ))}
              </div>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}
