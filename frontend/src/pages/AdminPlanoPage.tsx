import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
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
import { PLANO_ABA_GROUPS } from '../config/userNavigation';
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
    key: 'logo_bandeiras',
    title: 'Bandeiras (Tacos) — Minha Logo',
    description: 'Cobra 1 crédito ao baixar ou enviar o PDF da bandeira com a logo própria.',
  },
  {
    key: 'logo_painel',
    title: 'Painel e Letreiros — Minha Logo',
    description: 'Cobra 1 crédito ao baixar ou enviar o PDF do painel com a logo própria.',
  },
  {
    key: 'logo_lanternagem',
    title: 'Lanternagem de Bojo — Minha Logo',
    description: 'Cobra 1 crédito ao baixar ou enviar o PDF da lanternagem com a logo própria.',
  },
  {
    key: 'logo_biscoito',
    title: 'Biscoito de Golfier — Minha Logo',
    description: 'Cobra 1 crédito ao baixar o PDF do biscoito com a logo própria.',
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

  // --- Plano Único ---
  const [planos, setPlanos] = useState<Plano[]>([]);
  const [loadingPlanos, setLoadingPlanos] = useState(true);
  const [planosError, setPlanosError] = useState<string | null>(null);
  const [planoSuccess, setPlanoSuccess] = useState<string | null>(null);
  const [busyPlanoId, setBusyPlanoId] = useState<number | null>(null);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [formNome, setFormNome] = useState('Acesso Completo');
  const [formValor, setFormValor] = useState('');
  const [formDias, setFormDias] = useState(30);
  const [formAtivo, setFormAtivo] = useState(true);
  const [formAbas, setFormAbas] = useState<Set<string>>(new Set(ALL_ABA_IDS));
  const [formCarlaIa, setFormCarlaIa] = useState(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [savingPlano, setSavingPlano] = useState(false);

  const hydratePlanoForm = useCallback((plano: Plano) => {
    setEditingId(plano.id);
    setFormNome(plano.nome);
    setFormValor(String(plano.valor));
    setFormDias(plano.dias_acesso);
    setFormAtivo(plano.ativo);
    setFormAbas(new Set(plano.abas));
    setFormCarlaIa(plano.carla_ia ?? false);
    setFormErrors({});
  }, []);

  const loadPlanos = useCallback(async () => {
    if (!token) return;
    setLoadingPlanos(true);
    setPlanosError(null);
    try {
      const response = await api.adminListPlanos(token);
      const list = response.data;
      setPlanos(list);
      if (list.length > 0) {
        const preferred = list.find((p) => p.ativo) ?? list[0];
        hydratePlanoForm(preferred);
      } else {
        setEditingId(null);
        setFormNome('Acesso Completo');
        setFormValor('');
        setFormDias(30);
        setFormAtivo(true);
        setFormAbas(new Set(ALL_ABA_IDS));
        setFormCarlaIa(false);
      }
    } catch (err) {
      setPlanosError(err instanceof ApiError ? err.message : 'Não foi possível carregar os planos.');
    } finally {
      setLoadingPlanos(false);
    }
  }, [token, hydratePlanoForm]);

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
      const payload = {
        nome,
        valor: round2(valor),
        dias_acesso: formDias,
        abas: [...formAbas],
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
      await loadPlanos();
      setPlanoSuccess('Plano salvo com sucesso!');
      setTimeout(() => setPlanoSuccess(null), 3000);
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
          <h2>Plano, Créditos &amp; Encomendas</h2>
          <p>
            Configure o plano único do sistema, defina o que consome créditos, gerencie pacotes, moldes sob encomenda e
            Mercado Pago.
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
            Plano Único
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

        {/* SUB-ABA 1: PLANO ÚNICO */}
        {activeTab === 'plano' && (
          <>
            {planosError ? <p className="mold-import-error" style={{ margin: 0 }}>{planosError}</p> : null}
            {planoSuccess ? <p className="mold-form-success" style={{ margin: 0 }}>{planoSuccess}</p> : null}

            {/* Lista de limpeza caso ainda exista mais de 1 plano (ex: planos antigos de teste) */}
            {planos.length > 1 && (
              <div
                className="admin-section-card"
                style={{
                  borderColor: 'rgba(245, 158, 11, 0.45)',
                  background: 'rgba(245, 158, 11, 0.06)',
                }}
              >
                <h3 style={{ color: '#fbbf24' }}>
                  <AlertTriangle size={18} /> Existem {planos.length} planos cadastrados — deixe apenas 1 plano
                </h3>
                <p className="bandeira-size-hint" style={{ margin: 0 }}>
                  Você pode excluir os planos antigos ou de teste abaixo (o histórico de pagamentos dos clientes será
                  preservado normalmente).
                </p>
                <div className="table-scroll">
                  <table className="rifa-compradores-table">
                    <thead>
                      <tr>
                        <th>Nome</th>
                        <th>Valor</th>
                        <th>Dias</th>
                        <th>Status</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {planos.map((plano) => (
                        <tr key={plano.id}>
                          <td>
                            <strong>{plano.nome}</strong>
                            {editingId === plano.id && (
                              <span style={{ marginLeft: 8, fontSize: 11, color: '#38bdf8' }}>(editando)</span>
                            )}
                          </td>
                          <td>{formatMoeda(plano.valor)}</td>
                          <td>{plano.dias_acesso} dias</td>
                          <td>{plano.ativo ? 'Ativo' : 'Inativo'}</td>
                          <td className="rifa-compradores-actions">
                            <button
                              type="button"
                              className="mold-secondary-button"
                              onClick={() => hydratePlanoForm(plano)}
                            >
                              <Pencil size={14} /> Selecionar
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
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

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
                    <Wallet size={18} color="#38bdf8" />
                    {editingId !== null ? 'Plano Único do Sistema' : 'Configurar Plano Único do Sistema'}
                  </h3>
                  <p className="bandeira-size-hint" style={{ margin: '4px 0 0' }}>
                    É esse plano único com um valor só que o cliente vê ao clicar em &quot;Solicitar Acesso&quot;.
                  </p>
                </div>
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
                        placeholder="Ex: Acesso Completo Mensal"
                      />
                      {formErrors.nome ? <small className="auth-error">{formErrors.nome}</small> : null}
                    </label>

                    <label className="auth-field">
                      <span>Valor único (R$)</span>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={formValor}
                        onChange={(e) => setFormValor(e.target.value)}
                        placeholder="Ex: 49.90"
                      />
                      {formErrors.valor ? <small className="auth-error">{formErrors.valor}</small> : null}
                    </label>

                    <label className="auth-field">
                      <span>Dias de acesso</span>
                      <input type="number" min={1} {...numericFieldProps(formDias, setFormDias, 1)} placeholder="Ex: 30" />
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
                      <span>Plano ativo (visível para novos pagamentos)</span>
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

                  <div className="auth-field" style={{ marginTop: 4 }}>
                    <span>Abas liberadas no plano</span>
                    <small className="bandeira-size-hint">
                      Marque todas as ferramentas que fazem parte da assinatura.
                    </small>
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
                      {editingId !== null ? 'Salvar alterações do plano' : 'Criar plano único'}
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
