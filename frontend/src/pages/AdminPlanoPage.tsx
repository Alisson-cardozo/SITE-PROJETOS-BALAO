import { useCallback, useEffect, useState } from 'react';
import {
  Briefcase,
  Check,
  CreditCard,
  Hammer,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Wallet,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import { useAuth } from '../lib/auth';
import { numericFieldProps } from '../lib/numericInput';
import { PLANO_ABA_GROUPS, normalizePlanAbas } from '../config/userNavigation';
import { AdminSolicitacaoMoldePage } from './AdminSolicitacaoMoldePage';
import { DEFAULT_CREDIT_RULES, type CreditRuleKey, type CreditRules, type Plano, type ServiceProviderProfile } from '../types';
import { SERVICE_TYPE_LABELS } from '../components/ServiceProvidersList';

const ALL_ABA_IDS = PLANO_ABA_GROUPS.map((g) => g.id);

type AdminPlanoTab = 'plano' | 'creditos' | 'encomenda' | 'prestadores' | 'mercadopago';

const CREDIT_RULE_ITEMS: Array<{
  key: CreditRuleKey;
  title: string;
  description: string;
}> = [
  {
    key: 'logo_molde_tacos',
    title: 'Plotar (Moldes Tacos) — Minha Logo',
    description: 'Cobra 1 crédito quando o cliente baixa ou envia o PDF com a logo própria (logo do sistema continua grátis).',
  },
  {
    key: 'logo_molde_leque',
    title: 'Plotar Leque (Riscado ou Taqueado) — Minha Logo',
    description: 'Cobra 1 crédito ao baixar ou enviar o PDF do leque / 1:1 com a logo própria.',
  },
  {
    key: 'fan_artwork',
    title: 'Colocar imagem no Leque (para criar riscado)',
    description: 'Recomendado desligado (Grátis). Só ligue se quiser cobrar crédito para subir imagem nos gomos.',
  },
];

function formatMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function AdminPlanoPage() {
  const { token } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminPlanoTab>('plano');

  // --- Credenciais Mercado Pago + Regras de Crédito ---
  const [mercadoPagoPublicKey, setMercadoPagoPublicKey] = useState('');
  const [mercadoPagoAccessToken, setMercadoPagoAccessToken] = useState('');
  const [accessTokenConfigured, setAccessTokenConfigured] = useState(false);
  const [creditRules, setCreditRules] = useState<CreditRules>({ ...DEFAULT_CREDIT_RULES });
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [savingRules, setSavingRules] = useState(false);
  const [removingToken, setRemovingToken] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [settingsSuccess, setSettingsSuccess] = useState(false);
  const [rulesSuccess, setRulesSuccess] = useState(false);
  const [rulesError, setRulesError] = useState<string | null>(null);

  const [hiddenAbaIds, setHiddenAbaIds] = useState<Set<string>>(new Set());
  const [abaLabels, setAbaLabels] = useState<Record<string, string>>({});

  const loadSettings = useCallback(async () => {
    if (!token) return;
    setLoadingSettings(true);
    setSettingsError(null);
    try {
      const response = await api.getSystemSettings(token);
      setMercadoPagoPublicKey(response.data.mercado_pago_public_key ?? '');
      setAccessTokenConfigured(response.data.mercado_pago_access_token_configured);
      setMercadoPagoAccessToken('');
      setHiddenAbaIds(new Set(response.data.hidden_nav_items));
      setAbaLabels(response.data.nav_item_labels);
      setCreditRules({
        ...DEFAULT_CREDIT_RULES,
        ...(response.data.credit_rules ?? {}),
      });
    } catch (err) {
      setSettingsError(err instanceof ApiError ? err.message : 'Não foi possível carregar as configurações.');
    } finally {
      setLoadingSettings(false);
    }
  }, [token]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSaveSettings = async () => {
    if (!token) return;
    setSettingsError(null);
    setSettingsSuccess(false);
    setSavingSettings(true);
    try {
      const response = await api.adminUpdateSystemSettings(
        {
          mercado_pago_public_key: mercadoPagoPublicKey.trim(),
          ...(mercadoPagoAccessToken.trim() !== '' ? { mercado_pago_access_token: mercadoPagoAccessToken.trim() } : {}),
        },
        token
      );
      setAccessTokenConfigured(response.data.mercado_pago_access_token_configured);
      setMercadoPagoAccessToken('');
      setSettingsSuccess(true);
      setTimeout(() => setSettingsSuccess(false), 3000);
    } catch (err) {
      setSettingsError(err instanceof ApiError ? err.message : 'Não foi possível salvar.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveCreditRules = async () => {
    if (!token) return;
    setRulesError(null);
    setRulesSuccess(false);
    setSavingRules(true);
    try {
      const response = await api.adminUpdateSystemSettings({ credit_rules: creditRules }, token);
      setCreditRules({
        ...DEFAULT_CREDIT_RULES,
        ...(response.data.credit_rules ?? {}),
      });
      setRulesSuccess(true);
      setTimeout(() => setRulesSuccess(false), 3000);
    } catch (err) {
      setRulesError(err instanceof ApiError ? err.message : 'Não foi possível salvar as regras de crédito.');
    } finally {
      setSavingRules(false);
    }
  };

  const handleRemoveToken = async () => {
    if (!token) return;
    if (!window.confirm('Remover o Access Token do Mercado Pago salvo? Os pagamentos param de funcionar até você colocar um novo.')) {
      return;
    }
    setSettingsError(null);
    setSettingsSuccess(false);
    setRemovingToken(true);
    try {
      const response = await api.adminUpdateSystemSettings({ mercado_pago_access_token: '' }, token);
      setAccessTokenConfigured(response.data.mercado_pago_access_token_configured);
      setMercadoPagoAccessToken('');
      setSettingsSuccess(true);
    } catch (err) {
      setSettingsError(err instanceof ApiError ? err.message : 'Não foi possível remover o token.');
    } finally {
      setRemovingToken(false);
    }
  };

  // --- Planos de Acesso (Múltiplos Planos: diária, semanal, mensal, etc.) ---
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [loadingPlanos, setLoadingPlanos] = useState(true);
  const [planosError, setPlanosError] = useState<string | null>(null);
  const [planoSuccess, setPlanoSuccess] = useState<string | null>(null);
  const [busyPlanoId, setBusyPlanoId] = useState<number | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [formNome, setFormNome] = useState('');
  const [formValor, setFormValor] = useState('');
  const [formDias, setFormDias] = useState(30);
  const [formAtivo, setFormAtivo] = useState(true);
  const [formAbas, setFormAbas] = useState<Set<string>>(new Set(ALL_ABA_IDS));
  const [formCarlaIa, setFormCarlaIa] = useState(true);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [savingPlano, setSavingPlano] = useState(false);

  const startNewPlano = useCallback(
    (preset?: { nome: string; valor: string; dias: number; carlaIa?: boolean }) => {
      setEditingId(null);
      setFormNome(preset?.nome ?? '');
      setFormValor(preset?.valor ?? '');
      setFormDias(preset?.dias ?? 1);
      setFormAtivo(true);
      setFormAbas(new Set(ALL_ABA_IDS));
      setFormCarlaIa(preset?.carlaIa ?? true);
      setFormErrors({});
      setPlanoSuccess(null);
      setPlanosError(null);
    },
    []
  );

  const hydratePlanoForm = useCallback((plano: Plano) => {
    setEditingId(plano.id);
    setFormNome(plano.nome);
    setFormValor(String(plano.valor));
    setFormDias(plano.dias_acesso);
    setFormAtivo(plano.ativo);
    setFormAbas(new Set(normalizePlanAbas(plano.abas)));
    setFormCarlaIa(plano.carla_ia ?? false);
    setFormErrors({});
    setPlanoSuccess(null);
  }, []);

  const loadPlanos = useCallback(async (selectId?: number | null) => {
    if (!token) return;
    setLoadingPlanos(true);
    setPlanosError(null);
    try {
      const response = await api.adminListPlanos(token);
      const list = [...response.data].sort((a, b) => a.dias_acesso - b.dias_acesso || a.valor - b.valor);
      setPlanos(list);
      if (selectId === null) {
        return;
      }
      if (typeof selectId === 'number') {
        const found = list.find((p) => p.id === selectId);
        if (found) {
          hydratePlanoForm(found);
          return;
        }
      }
      if (list.length > 0) {
        const preferred = list.find((p) => p.ativo) ?? list[0];
        hydratePlanoForm(preferred);
      } else {
        startNewPlano({ nome: 'Acesso Completo 30 Dias', valor: '64.99', dias: 30, carlaIa: true });
      }
    } catch (err) {
      setPlanosError(err instanceof ApiError ? err.message : 'Não foi possível carregar os planos.');
    } finally {
      setLoadingPlanos(false);
    }
  }, [token, hydratePlanoForm, startNewPlano]);

  useEffect(() => {
    void loadPlanos();
  }, [loadPlanos]);

  const toggleAba = (id: string) => {
    setFormAbas((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSavePlano = async () => {
    if (!token) return;
    setPlanoSuccess(null);
    setPlanosError(null);

    const errors: Record<string, string> = {};
    const nome = formNome.trim();
    const valor = Number(formValor.replace(',', '.'));
    if (nome === '') errors.nome = 'Informe o nome do plano.';
    if (formValor.trim() === '' || Number.isNaN(valor) || valor < 0) errors.valor = 'Informe um valor válido.';
    if (formDias < 1) errors.dias_acesso = 'Informe a quantidade de dias.';
    if (Object.keys(errors).length > 0) {
      setFormErrors(errors);
      return;
    }

    setSavingPlano(true);
    setFormErrors({});
    try {
      const allSelected = ALL_ABA_IDS.every((id) => formAbas.has(id));
      const payload = {
        nome,
        valor: round2(valor),
        dias_acesso: formDias,
        ...(allSelected ? {} : { abas: [...formAbas] }),
        show_in_ranking: false,
        sales_override_count: 0,
        carla_ia: formCarlaIa,
      };
      let savedId = editingId;
      if (editingId !== null) {
        await api.adminUpdatePlano(editingId, payload, token);
      } else {
        const created = await api.adminCreatePlano(payload, token);
        savedId = created.data.id;
      }
      if (savedId !== null) {
        await api.adminSetPlanoAtivo(savedId, formAtivo, token);
      }
      const wasCreating = editingId === null;
      await loadPlanos(savedId ?? undefined);
      setPlanoSuccess(wasCreating ? `Plano "${nome}" criado com sucesso!` : `Plano "${nome}" atualizado com sucesso!`);
      setTimeout(() => setPlanoSuccess(null), 3500);
    } catch (err) {
      setFormErrors({ nome: err instanceof ApiError ? err.message : 'Não foi possível salvar o plano.' });
    } finally {
      setSavingPlano(false);
    }
  };

  const handleToggleAtivo = async (plano: Plano) => {
    if (!token) return;
    setBusyPlanoId(plano.id);
    setPlanosError(null);
    try {
      await api.adminSetPlanoAtivo(plano.id, !plano.ativo, token);
      await loadPlanos();
    } catch (err) {
      setPlanosError(err instanceof ApiError ? err.message : 'Não foi possível atualizar o plano.');
    } finally {
      setBusyPlanoId(null);
    }
  };

  const handleDelete = async (plano: Plano) => {
    if (!token) return;
    if (!window.confirm(`Excluir o plano "${plano.nome}" para sempre? O histórico financeiro dos pagamentos será mantido.`)) {
      return;
    }
    setBusyPlanoId(plano.id);
    setPlanosError(null);
    try {
      await api.adminDeletePlano(plano.id, token);
      await loadPlanos();
      setPlanoSuccess(`Plano "${plano.nome}" excluído com sucesso.`);
      setTimeout(() => setPlanoSuccess(null), 3000);
    } catch (err) {
      setPlanosError(err instanceof ApiError ? err.message : 'Não foi possível excluir o plano.');
    } finally {
      setBusyPlanoId(null);
    }
  };

  // --- Pacotes de Créditos ---
  type LogoPkg = { id: number; nome: string; creditos: number; valor: number; ativo: boolean };
  const [logoPkgs, setLogoPkgs] = useState<LogoPkg[]>([]);
  const [loadingLogoPkgs, setLoadingLogoPkgs] = useState(true);
  const [logoPkgError, setLogoPkgError] = useState<string | null>(null);
  const [showLogoPkgForm, setShowLogoPkgForm] = useState(false);
  const [editingLogoPkgId, setEditingLogoPkgId] = useState<number | null>(null);
  const [logoPkgNome, setLogoPkgNome] = useState('');
  const [logoPkgCreditos, setLogoPkgCreditos] = useState(10);
  const [logoPkgValor, setLogoPkgValor] = useState('');
  const [logoPkgAtivo, setLogoPkgAtivo] = useState(true);
  const [savingLogoPkg, setSavingLogoPkg] = useState(false);

  const loadLogoPackages = useCallback(async () => {
    if (!token) return;
    setLoadingLogoPkgs(true);
    setLogoPkgError(null);
    try {
      const res = await api.adminListLogoCreditPackages(token);
      setLogoPkgs(res.data);
    } catch (err) {
      setLogoPkgError(err instanceof ApiError ? err.message : 'Não foi possível carregar os pacotes de créditos.');
    } finally {
      setLoadingLogoPkgs(false);
    }
  }, [token]);

  useEffect(() => {
    void loadLogoPackages();
  }, [loadLogoPackages]);

  // --- Prestadores de Serviço (Taxa Mensal) ---
  const [providersList, setProvidersList] = useState<ServiceProviderProfile[]>([]);
  const [providerMonthlyFee, setProviderMonthlyFee] = useState('29.90');
  const [loadingProviders, setLoadingProviders] = useState(false);
  const [savingProviderFee, setSavingProviderFee] = useState(false);
  const [providerMsg, setProviderMsg] = useState<string | null>(null);
  const [providerErr, setProviderErr] = useState<string | null>(null);
  const [busyProviderId, setBusyProviderId] = useState<number | null>(null);

  const loadProvidersAdmin = useCallback(async () => {
    if (!token) return;
    setLoadingProviders(true);
    try {
      const res = await api.adminProvidersList(token);
      setProvidersList(res.data);
      setProviderMonthlyFee(String(res.config.valor_mensal ?? 29.9));
    } catch {
      // silencioso
    } finally {
      setLoadingProviders(false);
    }
  }, [token]);

  useEffect(() => {
    void loadProvidersAdmin();
  }, [loadProvidersAdmin]);

  const handleSaveProviderFee = async () => {
    if (!token) return;
    const val = Number(providerMonthlyFee.replace(',', '.'));
    if (!Number.isFinite(val) || val < 0.5) {
      setProviderErr('Informe uma taxa mensal válida (mínimo R$ 0,50).');
      return;
    }
    setSavingProviderFee(true);
    setProviderErr(null);
    setProviderMsg(null);
    try {
      const res = await api.adminProvidersUpdateConfig(val, token);
      setProviderMonthlyFee(String(res.data.valor_mensal));
      setProviderMsg('Taxa mensal dos prestadores salva com sucesso!');
    } catch (err) {
      setProviderErr(err instanceof ApiError ? err.message : 'Não foi possível salvar.');
    } finally {
      setSavingProviderFee(false);
    }
  };

  const handleToggleProviderAdmin = async (p: ServiceProviderProfile, action: 'activate30' | 'deactivate') => {
    if (!token) return;
    setBusyProviderId(p.id);
    setProviderErr(null);
    try {
      const res = await api.adminProvidersActivate(
        p.id,
        action === 'activate30' ? { days: 30 } : { status: 'inactive' },
        token
      );
      setProvidersList((prev) => prev.map((x) => (x.id === p.id ? res.data : x)));
    } catch (err) {
      setProviderErr(err instanceof ApiError ? err.message : 'Falha ao atualizar prestador.');
    } finally {
      setBusyProviderId(null);
    }
  };

  const handleStartCreateLogoPkg = () => {
    setEditingLogoPkgId(null);
    setLogoPkgNome('');
    setLogoPkgCreditos(10);
    setLogoPkgValor('');
    setLogoPkgAtivo(true);
    setLogoPkgError(null);
    setShowLogoPkgForm(true);
  };

  const handleStartEditLogoPkg = (pkg: LogoPkg) => {
    setEditingLogoPkgId(pkg.id);
    setLogoPkgNome(pkg.nome);
    setLogoPkgCreditos(pkg.creditos);
    setLogoPkgValor(String(pkg.valor));
    setLogoPkgAtivo(pkg.ativo);
    setLogoPkgError(null);
    setShowLogoPkgForm(true);
  };

  const handleSaveLogoPkg = async () => {
    if (!token || savingLogoPkg) return;
    const valorNum = Number(logoPkgValor.replace(',', '.'));
    if (!logoPkgNome.trim() || logoPkgCreditos < 1 || !Number.isFinite(valorNum) || valorNum <= 0) {
      setLogoPkgError('Preencha o nome do pacote, quantidade de créditos (>= 1) e valor (> 0).');
      return;
    }
    setSavingLogoPkg(true);
    setLogoPkgError(null);
    try {
      if (editingLogoPkgId != null) {
        await api.adminUpdateLogoCreditPackage(
          editingLogoPkgId,
          { nome: logoPkgNome.trim(), creditos: Math.round(logoPkgCreditos), valor: round2(valorNum), ativo: logoPkgAtivo },
          token
        );
      } else {
        await api.adminCreateLogoCreditPackage(
          { nome: logoPkgNome.trim(), creditos: Math.round(logoPkgCreditos), valor: round2(valorNum), ativo: logoPkgAtivo },
          token
        );
      }
      setShowLogoPkgForm(false);
      await loadLogoPackages();
    } catch (err) {
      setLogoPkgError(err instanceof ApiError ? err.message : 'Não foi possível salvar o pacote.');
    } finally {
      setSavingLogoPkg(false);
    }
  };

  const handleToggleLogoPkgActive = async (pkg: LogoPkg) => {
    if (!token) return;
    setLogoPkgError(null);
    try {
      await api.adminUpdateLogoCreditPackage(
        pkg.id,
        { nome: pkg.nome, creditos: pkg.creditos, valor: pkg.valor, ativo: !pkg.ativo },
        token
      );
      await loadLogoPackages();
    } catch (err) {
      setLogoPkgError(err instanceof ApiError ? err.message : 'Não foi possível atualizar o pacote.');
    }
  };

  const handleDeleteLogoPkg = async (pkg: LogoPkg) => {
    if (!token) return;
    if (!window.confirm(`Excluir o pacote "${pkg.nome}"?`)) return;
    setLogoPkgError(null);
    try {
      await api.adminDeleteLogoCreditPackage(pkg.id, token);
      await loadLogoPackages();
    } catch (err) {
      setLogoPkgError(err instanceof ApiError ? err.message : 'Não foi possível excluir o pacote.');
    }
  };

  const currentEditingPlano = planos.find((p) => p.id === editingId) ?? null;

  return (
    <div className="bandeira-workspace">
      <div className="admin-plano-shell">
        <div className="bandeira-panel-header" style={{ marginBottom: 0 }}>
          <h2>Planos, Créditos &amp; Encomendas</h2>
          <p>
            Crie quantos planos de acesso quiser (1 dia, 7 dias, 30 dias, 90 dias...), defina valores e abas liberadas,
            gerencie créditos, moldes sob encomenda e Mercado Pago.
          </p>
        </div>

        {/* Navegação interna organizada */}
        <div className="admin-plano-subtabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'plano'}
            className={`admin-plano-subtab${activeTab === 'plano' ? ' active' : ''}`}
            onClick={() => setActiveTab('plano')}
          >
            <Wallet size={16} />
            Planos ({planos.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'creditos'}
            className={`admin-plano-subtab${activeTab === 'creditos' ? ' active' : ''}`}
            onClick={() => setActiveTab('creditos')}
          >
            <CreditCard size={16} />
            Créditos e Cobranças
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'encomenda'}
            className={`admin-plano-subtab${activeTab === 'encomenda' ? ' active' : ''}`}
            onClick={() => setActiveTab('encomenda')}
          >
            <Hammer size={16} />
            Molde sob Encomenda
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'prestadores'}
            className={`admin-plano-subtab${activeTab === 'prestadores' ? ' active' : ''}`}
            onClick={() => setActiveTab('prestadores')}
          >
            <Briefcase size={16} />
            Prestadores (Mensal)
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'mercadopago'}
            className={`admin-plano-subtab${activeTab === 'mercadopago' ? ' active' : ''}`}
            onClick={() => setActiveTab('mercadopago')}
          >
            <KeyRound size={16} />
            Mercado Pago
          </button>
        </div>

        {/* SUB-ABA 1: PLANOS DE ACESSO (MÚLTIPLOS PLANOS) */}
        {activeTab === 'plano' && (
          <>
            {planosError ? <p className="mold-import-error" style={{ margin: 0 }}>{planosError}</p> : null}
            {planoSuccess ? <p className="mold-form-success" style={{ margin: 0 }}>{planoSuccess}</p> : null}

            {/* Lista de todos os planos cadastrados */}
            <div className="admin-section-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <h3>
                    <Wallet size={18} color="#38bdf8" /> Planos de Acesso Cadastrados ({planos.length})
                  </h3>
                  <p className="bandeira-size-hint" style={{ margin: '4px 0 0' }}>
                    Crie vários planos com diferentes durações e preços (ex.: 1 dia por R$ 10,00, 7 dias, 30 dias...).
                    Todos os planos <strong>Ativos</strong> aparecem automaticamente na Landing Page e em &quot;Solicitar Acesso&quot;.
                  </p>
                </div>
                <button
                  type="button"
                  className="mold-save-button"
                  onClick={() => startNewPlano({ nome: 'Passe 1 Dia', valor: '10.00', dias: 1, carlaIa: true })}
                >
                  <Plus size={16} /> Novo Plano
                </button>
              </div>

              {loadingPlanos ? (
                <p className="bandeira-size-hint">
                  <Loader2 size={14} className="mold-import-spinner" /> Carregando planos...
                </p>
              ) : planos.length === 0 ? (
                <p className="bandeira-size-hint" style={{ margin: 0 }}>
                  Nenhum plano cadastrado ainda. Use o formulário abaixo para criar o primeiro plano.
                </p>
              ) : (
                <div className="table-scroll">
                  <table className="rifa-compradores-table">
                    <thead>
                      <tr>
                        <th>Nome do plano</th>
                        <th>Duração</th>
                        <th>Valor</th>
                        <th>Abas / IA</th>
                        <th>Status</th>
                        <th>Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {planos.map((plano) => {
                        const perDay = plano.dias_acesso > 0 ? plano.valor / plano.dias_acesso : plano.valor;
                        return (
                          <tr
                            key={plano.id}
                            style={
                              editingId === plano.id
                                ? { background: 'rgba(56, 189, 248, 0.08)' }
                                : undefined
                            }
                          >
                            <td>
                              <strong>{plano.nome}</strong>
                              {editingId === plano.id && (
                                <span
                                  style={{
                                    marginLeft: 8,
                                    fontSize: 11,
                                    fontWeight: 700,
                                    color: '#38bdf8',
                                    background: 'rgba(56,189,248,0.14)',
                                    padding: '2px 7px',
                                    borderRadius: 999,
                                  }}
                                >
                                  Editando
                                </span>
                              )}
                            </td>
                            <td>
                              <strong>{plano.dias_acesso === 1 ? '1 dia' : `${plano.dias_acesso} dias`}</strong>
                            </td>
                            <td>
                              <strong>{formatMoeda(plano.valor)}</strong>
                              {plano.dias_acesso > 1 && (
                                <div style={{ fontSize: 11, color: '#94a3b8' }}>
                                  {formatMoeda(perDay)}/dia
                                </div>
                              )}
                            </td>
                            <td>
                              <span style={{ fontSize: 12, color: '#cbd5e1' }}>
                                {(() => {
                                  const norm = normalizePlanAbas(plano.abas);
                                  return norm.length >= ALL_ABA_IDS.length
                                    ? `Todas (${ALL_ABA_IDS.length})`
                                    : `${norm.length} aba(s)`;
                                })()}
                              </span>
                              {plano.carla_ia && (
                                <span
                                  style={{
                                    marginLeft: 6,
                                    fontSize: 10.5,
                                    fontWeight: 700,
                                    color: '#d8b4fe',
                                    background: 'rgba(168,85,247,0.18)',
                                    padding: '2px 6px',
                                    borderRadius: 999,
                                  }}
                                >
                                  + IA Carla
                                </span>
                              )}
                            </td>
                            <td>
                              <span
                                style={{
                                  fontSize: 11.5,
                                  fontWeight: 700,
                                  padding: '3px 8px',
                                  borderRadius: 999,
                                  background: plano.ativo ? 'rgba(34,197,94,0.15)' : 'rgba(148,163,184,0.14)',
                                  color: plano.ativo ? '#4ade80' : '#94a3b8',
                                }}
                              >
                                {plano.ativo ? 'Ativo' : 'Inativo'}
                              </span>
                            </td>
                            <td className="rifa-compradores-actions">
                              <button
                                type="button"
                                className="mold-secondary-button"
                                onClick={() => hydratePlanoForm(plano)}
                              >
                                <Pencil size={14} /> Editar
                              </button>
                              <button
                                type="button"
                                className="mold-secondary-button"
                                onClick={() => void handleToggleAtivo(plano)}
                                disabled={busyPlanoId === plano.id}
                              >
                                {plano.ativo ? 'Desativar' : 'Ativar'}
                              </button>
                              <button
                                type="button"
                                className="mold-secondary-button rifa-recusar-button"
                                onClick={() => void handleDelete(plano)}
                                disabled={busyPlanoId === plano.id}
                              >
                                {busyPlanoId === plano.id ? (
                                  <Loader2 size={14} className="mold-import-spinner" />
                                ) : (
                                  <Trash2 size={14} />
                                )}
                                Excluir
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Formulário de Criação / Edição */}
            <div className="admin-section-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <h3>
                    {editingId !== null ? (
                      <>
                        <Pencil size={17} color="#38bdf8" /> Editando plano: {currentEditingPlano?.nome ?? ''}
                      </>
                    ) : (
                      <>
                        <Plus size={18} color="#34d399" /> Criar Novo Plano de Acesso
                      </>
                    )}
                  </h3>
                  <p className="bandeira-size-hint" style={{ margin: '4px 0 0' }}>
                    Defina o nome, valor, quantidade de dias (a partir de 1 dia) e quais ferramentas este plano libera.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {editingId !== null && (
                    <button
                      type="button"
                      className="mold-secondary-button"
                      onClick={() => startNewPlano({ nome: '', valor: '', dias: 1, carlaIa: true })}
                    >
                      <Plus size={14} /> Criar outro plano
                    </button>
                  )}
                  {currentEditingPlano && (
                    <button
                      type="button"
                      className="mold-secondary-button rifa-recusar-button"
                      onClick={() => void handleDelete(currentEditingPlano)}
                      disabled={busyPlanoId === currentEditingPlano.id}
                    >
                      {busyPlanoId === currentEditingPlano.id ? (
                        <Loader2 size={14} className="mold-import-spinner" />
                      ) : (
                        <Trash2 size={14} />
                      )}
                      Excluir este plano
                    </button>
                  )}
                </div>
              </div>

              {/* Atalhos rápidos de duração/preço */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12, color: '#94a3b8', fontWeight: 600 }}>
                  Modelos rápidos (clique para preencher e ajuste como quiser):
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {[
                    { label: '1 dia · R$ 10,00', nome: 'Passe 1 Dia', valor: '10.00', dias: 1 },
                    { label: '3 dias · R$ 20,00', nome: 'Passe 3 Dias', valor: '20.00', dias: 3 },
                    { label: '7 dias · R$ 30,00', nome: 'Semanal (7 dias)', valor: '30.00', dias: 7 },
                    { label: '15 dias · R$ 45,00', nome: 'Quinzenal (15 dias)', valor: '45.00', dias: 15 },
                    { label: '30 dias · R$ 64,99', nome: 'Mensal Completo', valor: '64.99', dias: 30 },
                    { label: '90 dias · R$ 169,90', nome: 'Trimestral (90 dias)', valor: '169.90', dias: 90 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className="mold-secondary-button"
                      style={{ fontSize: 12, padding: '6px 10px' }}
                      onClick={() => {
                        setFormNome(preset.nome);
                        setFormValor(preset.valor);
                        setFormDias(preset.dias);
                        setFormErrors({});
                      }}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {loadingPlanos ? (
                <p className="bandeira-size-hint">
                  <Loader2 size={14} className="mold-import-spinner" /> Carregando plano...
                </p>
              ) : (
                <>
                  <div className="admin-plano-form-row">
                    <label className="auth-field">
                      <span>Nome do plano</span>
                      <input
                        type="text"
                        value={formNome}
                        onChange={(e) => setFormNome(e.target.value)}
                        placeholder="Ex: Passe 1 Dia, Semanal, Mensal Completo..."
                      />
                      {formErrors.nome ? <small className="auth-error">{formErrors.nome}</small> : null}
                    </label>

                    <label className="auth-field">
                      <span>Valor (R$)</span>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={formValor}
                        onChange={(e) => setFormValor(e.target.value)}
                        placeholder="Ex: 10.00"
                      />
                      {formErrors.valor ? <small className="auth-error">{formErrors.valor}</small> : null}
                    </label>

                    <label className="auth-field">
                      <span>Dias de acesso (1 a 3650)</span>
                      <input type="number" min={1} max={3650} {...numericFieldProps(formDias, setFormDias, 1)} placeholder="Ex: 1" />
                      {formErrors.dias_acesso ? <small className="auth-error">{formErrors.dias_acesso}</small> : null}
                    </label>
                  </div>

                  <div className="admin-plano-form-row" style={{ alignItems: 'center' }}>
                    <label className="rifa-checkbox-row" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={formAtivo}
                        onChange={(e) => setFormAtivo(e.target.checked)}
                      />
                      <span>Plano ativo (visível na Landing Page e para novos pagamentos)</span>
                    </label>

                    <label className="rifa-checkbox-row" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={formCarlaIa}
                        onChange={(e) => setFormCarlaIa(e.target.checked)}
                      />
                      <span>🤖 Assistente-IA Carla disponível</span>
                    </label>
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                      marginTop: 4,
                    }}
                  >
                    <div className="auth-field" style={{ margin: 0 }}>
                      <span>Abas liberadas no plano ({formAbas.size}/{ALL_ABA_IDS.length})</span>
                      <small className="bandeira-size-hint">
                        Marque todas as ferramentas que fazem parte deste plano.
                      </small>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="mold-secondary-button"
                        style={{ fontSize: 12, padding: '5px 10px' }}
                        onClick={() => setFormAbas(new Set(ALL_ABA_IDS))}
                      >
                        Marcar todas
                      </button>
                      <button
                        type="button"
                        className="mold-secondary-button"
                        style={{ fontSize: 12, padding: '5px 10px' }}
                        onClick={() => setFormAbas(new Set())}
                      >
                        Desmarcar todas
                      </button>
                    </div>
                  </div>
                  <div className="admin-tabs-list">
                    {PLANO_ABA_GROUPS.map((group) => {
                      const Icon = group.icon;
                      const checked = formAbas.has(group.id);
                      const isHiddenSystemWide = hiddenAbaIds.has(group.id);
                      const aviso = isHiddenSystemWide ? abaLabels[group.id] : undefined;
                      return (
                        <label key={group.id} className={`admin-tabs-row${checked ? '' : ' is-hidden'}`}>
                          <div className="admin-tabs-row-info">
                            <Icon size={18} />
                            <div>
                              <strong>
                                {group.label}
                                {isHiddenSystemWide ? (
                                  <em className="solicitar-acesso-aba-aviso admin-tabs-aba-aviso">
                                    {aviso || 'aba oculta no sistema'}
                                  </em>
                                ) : null}
                              </strong>
                              <span>{group.description}</span>
                            </div>
                          </div>
                          <span className="rifa-checkbox-row admin-tabs-toggle">
                            <input type="checkbox" checked={checked} onChange={() => toggleAba(group.id)} />
                            <span>{checked ? 'Liberada' : 'Bloqueada'}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="admin-plano-form-actions">
                    <button
                      type="button"
                      className="mold-save-button"
                      onClick={() => void handleSavePlano()}
                      disabled={savingPlano}
                    >
                      {savingPlano ? <Loader2 size={16} className="mold-import-spinner" /> : <Check size={16} />}
                      {editingId !== null ? 'Salvar alterações do plano' : 'Criar novo plano'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {/* SUB-ABA 2: CRÉDITOS E COBRANÇAS */}
        {activeTab === 'creditos' && (
          <>
            {/* O que consome créditos (selecionar o que cobrar a mais ou deixar grátis) */}
            <div className="admin-section-card">
              <div>
                <h3>
                  <Sparkles size={18} color="#38bdf8" /> O que é cobrado por crédito no sistema
                </h3>
                <p className="bandeira-size-hint" style={{ margin: '4px 0 0' }}>
                  Escolha em quais partes do sistema o cliente usa <strong>1 crédito para colocar a logo própria</strong>{' '}
                  ao baixar/enviar o PDF (a logo do sistema continua sempre grátis), ou se algum recurso extra cobra
                  crédito.
                </p>
              </div>

              {loadingSettings ? (
                <p className="bandeira-size-hint">
                  <Loader2 size={14} className="mold-import-spinner" /> Carregando regras...
                </p>
              ) : (
                <>
                  <div className="admin-credit-rules-grid">
                    {CREDIT_RULE_ITEMS.map((item) => {
                      const paid = Boolean(creditRules[item.key]);
                      return (
                        <label
                          key={item.key}
                          className={`admin-credit-rule-card${paid ? ' is-paid' : ''}`}
                          onClick={(e) => {
                            e.preventDefault();
                            setCreditRules((prev) => ({ ...prev, [item.key]: !prev[item.key] }));
                          }}
                        >
                          <div className="admin-credit-rule-info">
                            <strong>{item.title}</strong>
                            <span>{item.description}</span>
                          </div>
                          <span className={`admin-switch-pill ${paid ? 'paid' : 'free'}`}>
                            {paid ? '1 crédito' : 'Grátis'}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  {rulesError ? <p className="mold-import-error" style={{ margin: 0 }}>{rulesError}</p> : null}
                  {rulesSuccess ? <p className="mold-form-success" style={{ margin: 0 }}>Regras de créditos salvas!</p> : null}

                  <div className="admin-plano-form-actions">
                    <button
                      type="button"
                      className="mold-save-button"
                      onClick={() => void handleSaveCreditRules()}
                      disabled={savingRules}
                    >
                      {savingRules ? <Loader2 size={16} className="mold-import-spinner" /> : <Check size={16} />}
                      Salvar regras de créditos
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Pacotes de Créditos */}
            <div className="admin-section-card">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div>
                  <h3>
                    <CreditCard size={18} color="#fbbf24" /> Pacotes de Créditos
                  </h3>
                  <p className="bandeira-size-hint" style={{ margin: '4px 0 0' }}>
                    Defina os pacotes e preços exibidos para compra. O pacote de 1 crédito também define o valor da
                    quantidade avulsa.
                  </p>
                </div>
                {!showLogoPkgForm && (
                  <button type="button" className="mold-save-button" onClick={handleStartCreateLogoPkg}>
                    <Plus size={16} />
                    Novo pacote
                  </button>
                )}
              </div>

              {logoPkgError ? <p className="mold-import-error" style={{ margin: 0 }}>{logoPkgError}</p> : null}

              {loadingLogoPkgs ? (
                <p className="bandeira-size-hint">
                  <Loader2 size={14} className="mold-import-spinner" /> Carregando pacotes...
                </p>
              ) : (
                <>
                  {logoPkgs.length === 0 ? (
                    <p className="bandeira-size-hint" style={{ margin: 0 }}>
                      Nenhum pacote de créditos cadastrado ainda.
                    </p>
                  ) : (
                    <div className="admin-planos-list">
                      {logoPkgs.map((pkg) => {
                        const unitPrice = pkg.creditos > 0 ? pkg.valor / pkg.creditos : pkg.valor;
                        return (
                          <div key={pkg.id} className={`admin-plano-item${pkg.ativo ? '' : ' is-inactive'}`}>
                            <div className="admin-plano-item-main">
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                                <strong>{pkg.nome}</strong>
                                <span
                                  className={`admin-switch-pill ${pkg.ativo ? 'free' : 'paid'}`}
                                  style={{ fontSize: 10.5 }}
                                >
                                  {pkg.ativo ? 'Ativo' : 'Inativo'}
                                </span>
                              </div>
                              <div style={{ color: '#38bdf8', fontWeight: 700, fontSize: 13.5, marginTop: 2 }}>
                                {pkg.creditos} {pkg.creditos === 1 ? 'crédito' : 'créditos'} · {formatMoeda(pkg.valor)}
                              </div>
                              <span>
                                Sai a <strong>{formatMoeda(unitPrice)}</strong> por molde com logo própria
                              </span>
                            </div>
                            <div className="admin-plano-item-actions">
                              <button
                                type="button"
                                className="mold-secondary-button"
                                onClick={() => void handleToggleLogoPkgActive(pkg)}
                              >
                                {pkg.ativo ? 'Desativar' : 'Ativar'}
                              </button>
                              <button
                                type="button"
                                className="mold-secondary-button"
                                onClick={() => handleStartEditLogoPkg(pkg)}
                              >
                                <Pencil size={14} /> Editar
                              </button>
                              <button
                                type="button"
                                className="mold-secondary-button rifa-recusar-button"
                                onClick={() => void handleDeleteLogoPkg(pkg)}
                              >
                                <Trash2 size={14} /> Excluir
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {showLogoPkgForm && (
                    <div className="admin-plano-form">
                      <h4>{editingLogoPkgId != null ? 'Editar pacote de créditos' : 'Novo pacote de créditos'}</h4>
                      <div className="admin-plano-form-row">
                        <label className="auth-field">
                          <span>Nome do pacote</span>
                          <input
                            type="text"
                            value={logoPkgNome}
                            onChange={(e) => setLogoPkgNome(e.target.value)}
                            placeholder="Ex: Pacote 10 Créditos"
                          />
                        </label>
                        <label className="auth-field">
                          <span>Quantidade de créditos</span>
                          <input
                            type="number"
                            min={1}
                            {...numericFieldProps(logoPkgCreditos, setLogoPkgCreditos, 1)}
                            placeholder="Ex: 10"
                          />
                        </label>
                        <label className="auth-field">
                          <span>Valor total do pacote (R$)</span>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={logoPkgValor}
                            onChange={(e) => setLogoPkgValor(e.target.value)}
                            placeholder="Ex: 69,90"
                          />
                        </label>
                      </div>
                      {Number(logoPkgValor.replace(',', '.')) > 0 && logoPkgCreditos > 0 && (
                        <p className="bandeira-size-hint" style={{ margin: 0 }}>
                          Sai a{' '}
                          <strong>{formatMoeda(Number(logoPkgValor.replace(',', '.')) / logoPkgCreditos)}</strong> por
                          crédito/molde.
                        </p>
                      )}
                      <label className="rifa-checkbox-row" style={{ marginBottom: 4 }}>
                        <input
                          type="checkbox"
                          checked={logoPkgAtivo}
                          onChange={(e) => setLogoPkgAtivo(e.target.checked)}
                        />
                        <span>Pacote ativo (visível para os clientes comprarem)</span>
                      </label>
                      <div className="admin-plano-form-actions">
                        <button
                          type="button"
                          className="mold-save-button"
                          onClick={() => void handleSaveLogoPkg()}
                          disabled={savingLogoPkg}
                        >
                          {savingLogoPkg ? <Loader2 size={16} className="mold-import-spinner" /> : <Check size={16} />}
                          Salvar pacote
                        </button>
                        <button
                          type="button"
                          className="mold-secondary-button"
                          onClick={() => setShowLogoPkgForm(false)}
                          disabled={savingLogoPkg}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </>
        )}

        {/* SUB-ABA 3: MOLDE SOB ENCOMENDA (integrado aqui!) */}
        {activeTab === 'encomenda' && <AdminSolicitacaoMoldePage embedded />}

        {/* SUB-ABA 4: PRESTADORES DE SERVIÇO (TAXA MENSAL) */}
        {activeTab === 'prestadores' && (
          <>
            <div className="admin-section-card">
              <h3>
                <Briefcase size={18} /> Taxa Mensal — Seja um Prestador de Serviço
              </h3>
              <p className="admin-section-sub">
                Valor cobrado a cada 30 dias para que projetistas e gráficas apareçam na aba de serviços e para clientes do Projeto Avulso.
              </p>

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label className="auth-field" style={{ maxWidth: '220px', flex: '1 1 180px' }}>
                  <span>Valor mensal (R$)</span>
                  <input
                    type="number"
                    min={0.5}
                    step="0.50"
                    value={providerMonthlyFee}
                    onChange={(e) => setProviderMonthlyFee(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="mold-save-button"
                  onClick={() => void handleSaveProviderFee()}
                  disabled={savingProviderFee}
                >
                  {savingProviderFee ? <Loader2 size={15} className="mold-import-spinner" /> : <Check size={15} />}
                  Salvar taxa mensal
                </button>
              </div>
              {providerErr && <p className="mold-import-error" style={{ margin: 0 }}>{providerErr}</p>}
              {providerMsg && <p className="mold-form-success" style={{ margin: 0 }}>{providerMsg}</p>}
            </div>

            <div className="admin-section-card">
              <h3>Prestadores Cadastrados ({providersList.length})</h3>
              {loadingProviders ? (
                <p className="loading-text">Carregando prestadores...</p>
              ) : providersList.length === 0 ? (
                <p style={{ color: '#94a3b8', fontSize: '13.5px', margin: 0 }}>
                  Nenhum prestador cadastrado ainda.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {providersList.map((p) => (
                    <div
                      key={p.id}
                      style={{
                        background: '#0b0f18',
                        border: '1px solid #23304d',
                        borderRadius: '10px',
                        padding: '12px 14px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '12px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div style={{ minWidth: '220px', flex: 1 }}>
                        <div style={{ fontWeight: 700, color: '#f8fafc', fontSize: '14.5px' }}>
                          {p.nome}{' '}
                          <span style={{ fontSize: '11.5px', padding: '2px 8px', borderRadius: '999px', marginLeft: '6px', background: p.is_active_monthly ? 'rgba(72,187,120,0.16)' : 'rgba(236,201,75,0.16)', color: p.is_active_monthly ? '#68d391' : '#faf089' }}>
                            {p.is_active_monthly ? 'Ativo' : p.status}
                          </span>
                        </div>
                        <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '3px' }}>
                          {p.email} · WhatsApp: {p.whatsapp} · Base: {formatMoeda(p.valor_base)}
                        </div>
                        <div style={{ fontSize: '11.5px', color: '#7dd3fc', marginTop: '3px' }}>
                          {p.servicos.map((s) => SERVICE_TYPE_LABELS[s] ?? s).join(' · ')}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="mold-save-button"
                          disabled={busyProviderId === p.id}
                          onClick={() => void handleToggleProviderAdmin(p, 'activate30')}
                        >
                          Liberar +30 dias
                        </button>
                        {p.is_active_monthly && (
                          <button
                            type="button"
                            className="mold-secondary-button rifa-recusar-button"
                            disabled={busyProviderId === p.id}
                            onClick={() => void handleToggleProviderAdmin(p, 'deactivate')}
                          >
                            Desativar
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* SUB-ABA 5: MERCADO PAGO */}
        {activeTab === 'mercadopago' && (
          <div className="admin-section-card">
            <h3>
              <KeyRound size={18} color="#38bdf8" /> Credenciais do Mercado Pago
            </h3>
            <p className="bandeira-size-hint" style={{ margin: 0 }}>
              Usadas para cobrar a assinatura do plano, os pacotes de créditos e os moldes sob encomenda via Pix e
              Cartão.
            </p>

            {loadingSettings ? (
              <p className="bandeira-size-hint">
                <Loader2 size={14} className="mold-import-spinner" /> Carregando...
              </p>
            ) : (
              <>
                <label className="auth-field">
                  <span>Public Key</span>
                  <input
                    type="text"
                    value={mercadoPagoPublicKey}
                    onChange={(e) => setMercadoPagoPublicKey(e.target.value)}
                    placeholder="APP_USR-xxxxxxxx-xxxxxx-xxxxxxxxxxxxxxxxxxxxxxxx-xxxxxxxxx"
                  />
                </label>

                <label className="auth-field">
                  <span>
                    Access Token{' '}
                    {accessTokenConfigured ? (
                      <span className="admin-plano-token-status configured">
                        <Check size={12} /> configurado
                      </span>
                    ) : (
                      <span className="admin-plano-token-status">não configurado</span>
                    )}
                  </span>
                  <input
                    type="password"
                    value={mercadoPagoAccessToken}
                    onChange={(e) => setMercadoPagoAccessToken(e.target.value)}
                    placeholder={accessTokenConfigured ? 'Deixe em branco pra manter o atual' : 'Cole o Access Token aqui'}
                    autoComplete="off"
                  />
                </label>

                {settingsError ? <p className="mold-import-error" style={{ margin: 0 }}>{settingsError}</p> : null}
                {settingsSuccess ? <p className="mold-form-success" style={{ margin: 0 }}>Credenciais salvas com sucesso.</p> : null}

                <div className="admin-plano-form-actions" style={{ flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="mold-save-button"
                    onClick={() => void handleSaveSettings()}
                    disabled={savingSettings}
                  >
                    {savingSettings ? <Loader2 size={16} className="mold-import-spinner" /> : <Check size={16} />}
                    Salvar credenciais
                  </button>
                  {accessTokenConfigured && (
                    <button
                      type="button"
                      className="mold-secondary-button rifa-recusar-button"
                      onClick={() => void handleRemoveToken()}
                      disabled={removingToken}
                    >
                      {removingToken ? <Loader2 size={14} className="mold-import-spinner" /> : null}
                      Remover token salvo
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
