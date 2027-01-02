import type {
  AdminAffiliateOverview,
  AffiliateCommissionType,
  AffiliateConfig,
  AffiliateMeData,
  AuthResponse,
  RegisterPendingResponse,
  AutoDispatchOverview,
  AutoDispatchRule,
  AutoDispatchRulePayload,
  AutoDispatchRunResult,
  BandeiraPayload,
  BandeiraSummary,
  Comunicado,
  ComunicadoAudienceCounts,
  ComunicadoCreatePayload,
  CreditRuleKey,
  CreditRules,
  Cupom,
  CupomPayload,
  CupomValidacao,
  EmailBounceListData,
  EmailBounceSyncResult,
  GmailImapConfigPublic,
  SolicitacaoConfigPublic,
  SolicitacaoPedido,
  SolicitacaoChaveConsulta,
  SolicitacaoPedidoAdminRow,
  AdminSolicitacaoConfig,
  AdminDashboardData,
  AdminDashboardUsageTotals,
  AdminSupportTicketsData,
  Notificacao,
  SupportTicketCategory,
  SupportTicketDetail,
  SupportTicketStatus,
  SupportTicketSummary,
  ServiceProviderConfig,
  ServiceProviderPayment,
  ServiceProviderProfile,
  ServiceProviderType,
  ImportedMoldData,
  LanternaProject,
  LanternaProjectPayload,
  GaiolaPratoProject,
  GaiolaPratoProjectPayload,
  Modelo3D,
  Modelo3DPayload,
  MoldDetail,
  MoldPayload,
  MoldPlotterConfig,
  MoldProjectSummary,
  MoldSummary,
  Pagamento,
  Plano,
  PlanoPayload,
  PlanoPublic,
  Rifa,
  RifaComprador,
  RifaDetail,
  RifaPromocao,
  RifaReservaResponse,
  RiscadoProject,
  RiscadoProjectPayload,
  SystemSettings,
  TutorialConfig,
  User,
  UserStatus,
  SecurityAiResponse,
  SecurityAuditLogItem,
  SecurityEventItem,
  SecurityHoneypotItem,
  SecurityIncidentItem,
  SecurityIncidentStatus,
  SecurityIpBlockItem,
  SecurityOverviewData,
  SecurityRuleItem,
  SecuritySessionItem,
  SecuritySettingsData,
  SecurityUserWarning,
} from '../types';
import { getDeviceSignature } from './securitySensor';

const API_BASE = '/api';

export class ApiError extends Error {
  status: number;
  errors?: Record<string, string>;
  data?: Record<string, unknown>;

  constructor(message: string, status: number, errors?: Record<string, string>, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.errors = errors;
    this.data = data;
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: string | null;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, token } = options;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const dsig = getDeviceSignature();
  if (dsig) {
    headers['X-Device-Sig'] = dsig;
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  // Se o Security Shield emitiu um alerta 3-strikes nesta requisicao, dispara o modal na hora
  if (typeof window !== 'undefined') {
    const warnHeader = response.headers.get('X-Security-Warning');
    const payloadObj = (data ?? {}) as { code?: string; security_warning?: unknown };
    if (warnHeader === '1' || payloadObj.code === 'SECURITY_STRIKE_BLOCKED' || payloadObj.security_warning) {
      window.dispatchEvent(new CustomEvent('security-user-warning-check'));
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as Record<string, unknown> & { error?: string; errors?: Record<string, string> };
    throw new ApiError(payload.error ?? 'Nao foi possivel completar a operacao.', response.status, payload.errors, payload);
  }

  return data as T;
}

export const api = {
  register: (payload: { name: string; email: string; password: string; accepted_terms: boolean; referral_code?: string }) =>
    request<AuthResponse | RegisterPendingResponse>('/auth/register', { method: 'POST', body: payload }),
  confirmRegister: (payload: { email: string; code: string }) =>
    request<AuthResponse>('/auth/register/confirm', { method: 'POST', body: payload }),
  resendRegisterCode: (email: string) =>
    request<{ sent: boolean; expires_at: string; message?: string }>('/auth/register/resend', { method: 'POST', body: { email } }),
  login: (payload: { email: string; password: string; totp_code?: string }) =>
    request<AuthResponse>('/auth/login', { method: 'POST', body: payload }),
  forgotPassword: (email: string) =>
    request<{ ok: boolean; message?: string }>('/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (payload: { email: string; code: string; password: string }) =>
    request<{ ok: boolean; message?: string }>('/auth/reset-password', { method: 'POST', body: payload }),
  me: (token: string) => request<{ user: User }>('/auth/me', { token }),
  changePassword: (payload: { current_password: string; new_password: string }, token: string) =>
    request<{ ok: boolean }>('/auth/password', { method: 'PUT', body: payload, token }),
  changeEmail: (payload: { current_password: string; new_email: string }, token: string) =>
    request<{ ok: boolean; pending_email: string }>('/auth/email', { method: 'PUT', body: payload, token }),
  confirmEmailChange: (code: string, token: string) =>
    request<{ user: User }>('/auth/email/confirm', { method: 'POST', body: { code }, token }),
  reportActivity: (view: string, token: string) =>
    request<{ ok: boolean }>('/auth/activity', { method: 'POST', body: { view }, token }),
  deleteAccount: (password: string, token: string) =>
    request<{ ok: boolean }>('/auth/account', { method: 'DELETE', body: { password }, token }),
  logout: (token: string) => request<{ ok: boolean }>('/auth/logout', { method: 'POST', token }),
  emailVerificationStatus: (token: string) =>
    request<{ verified: boolean; email: string; deadline: string | null }>('/auth/email-verification', { token }),
  emailVerificationSend: (token: string) =>
    request<{ sent?: boolean; verified?: boolean; deadline?: string | null }>('/auth/email-verification/send', {
      method: 'POST',
      token,
    }),
  emailVerificationConfirm: (code: string, token: string) =>
    request<{ verified: boolean; user: User }>('/auth/email-verification/confirm', {
      method: 'POST',
      body: { code },
      token,
    }),
  adminDashboard: (token: string) =>
    request<{ data: AdminDashboardData }>('/admin/dashboard', { token }),
  publicProviders: (servico?: ServiceProviderType | '') =>
    request<{ data: ServiceProviderProfile[] }>(
      `/public/prestadores${servico ? `?servico=${encodeURIComponent(servico)}` : ''}`
    ),
  providerMe: (token: string) =>
    request<{
      data: {
        profile: ServiceProviderProfile | null;
        payments: ServiceProviderPayment[];
        config: ServiceProviderConfig;
        public_providers: ServiceProviderProfile[];
      };
    }>('/prestador-servico/me', { token }),
  providerSaveProfile: (
    payload: {
      nome: string;
      email: string;
      whatsapp: string;
      cidade_uf?: string;
      descricao?: string;
      valor_base: number;
      servicos: ServiceProviderType[];
    },
    token: string
  ) => request<{ data: ServiceProviderProfile }>('/prestador-servico/profile', { method: 'PUT', body: payload, token }),
  providerCreatePix: (token: string) =>
    request<{ data: ServiceProviderPayment }>('/prestador-servico/payments/pix', { method: 'POST', token }),
  providerCreateCard: (
    payload: {
      token: string;
      payment_method_id: string;
      installments: number;
      issuer_id: number | null;
      device_id: string | null;
      identification: { type: string; number: string } | null;
    },
    token: string
  ) =>
    request<{ data: ServiceProviderPayment; profile: ServiceProviderProfile | null }>(
      '/prestador-servico/payments/cartao',
      { method: 'POST', body: payload, token }
    ),
  providerCheckPayment: (id: number, token: string) =>
    request<{ data: ServiceProviderPayment; profile: ServiceProviderProfile | null }>(
      `/prestador-servico/payments/${id}`,
      { token }
    ),
  providerSimulatePayment: (id: number, token: string) =>
    request<{ data: ServiceProviderPayment; profile: ServiceProviderProfile | null }>(
      `/prestador-servico/payments/${id}/simular`,
      { method: 'POST', token }
    ),
  adminProvidersList: (token: string) =>
    request<{ data: ServiceProviderProfile[]; config: ServiceProviderConfig }>('/admin/prestadores', { token }),
  adminProvidersUpdateConfig: (valorMensal: number, token: string) =>
    request<{ data: ServiceProviderConfig }>('/admin/prestadores/config', {
      method: 'PUT',
      body: { valor_mensal: valorMensal },
      token,
    }),
  adminProvidersActivate: (id: number, payload: { days?: number; status?: string }, token: string) =>
    request<{ data: ServiceProviderProfile }>(`/admin/prestadores/${id}/ativar`, {
      method: 'PUT',
      body: payload,
      token,
    }),
  adminListUsers: (token: string) =>
    request<{
      data: User[];
      stats: {
        total: number;
        active: number;
        expired: number;
        pending: number;
        blocked: number;
        monthly_billing: number;
        molds_sold_total?: number;
        molds_billing?: number;
        total_billing?: number;
        uso_sistema?: AdminDashboardUsageTotals;
      };
    }>('/admin/users', { token }),
  adminUpdateUserStatus: (id: number, status: 'active' | 'blocked', token: string) =>
    request<{ data: User }>(`/admin/users/${id}/status`, { method: 'PUT', body: { status }, token }),
  adminListBlockedEmails: (token: string) =>
    request<{ data: Array<{ id: number; email: string; motivo: string | null; created_at: string }> }>('/admin/blocklist', { token }),
  adminBlockEmail: (email: string, token: string, motivo?: string) =>
    request<{ ok: boolean }>('/admin/blocklist', { method: 'POST', body: { email, motivo }, token }),
  adminUnblockEmail: (email: string, token: string) =>
    request<{ ok: boolean }>('/admin/blocklist', { method: 'DELETE', body: { email }, token }),
  adminGrantAccess: (
    id: number,
    days: number,
    token: string,
    planoId?: number | null,
    options?: { unit?: 'days' | 'hours'; hours?: number }
  ) =>
    request<{ data: User }>(`/admin/users/${id}/grant-access`, {
      method: 'PUT',
      body: {
        days,
        ...(options?.unit === 'hours' ? { unit: 'hours', hours: options.hours ?? days } : { unit: 'days' }),
        ...(planoId !== undefined ? { plano_id: planoId } : {}),
      },
      token,
    }),
  adminRevokeAccess: (id: number, token: string) =>
    request<{ data: User }>(`/admin/users/${id}/revoke-access`, { method: 'PUT', token }),
  adminDeleteUser: (id: number, token: string) =>
    request<{ ok: boolean }>(`/admin/users/${id}`, { method: 'DELETE', token }),
  adminUpdateUserPassword: (id: number, payload: { password: string; password_confirmation: string }, token: string) =>
    request<{ ok: boolean }>(`/admin/users/${id}/password`, { method: 'PUT', body: payload, token }),
  heartbeat: (token: string) =>
    request<{ ok: boolean }>('/auth/heartbeat', { method: 'POST', token }),
  adminRevokeSession: (id: number, token: string) =>
    request<{ ok: boolean }>(`/admin/users/${id}/revoke-session`, { method: 'POST', token }),
  getPublicSocialLinks: () =>
    request<{
      data: {
        telegram: string | null;
        instagram: string | null;
        whatsapp: string | null;
        github: string | null;
        youtube: string | null;
      };
    }>('/public/social-links'),
  getSystemSettings: (token: string) => request<{ data: SystemSettings }>('/system-settings', { token }),
  adminUpdateSystemSettings: (
    payload: Partial<{
      telegram: string;
      instagram: string;
      whatsapp: string;
      github: string;
      youtube: string;
      phone_validation_required: boolean;
      hidden_nav_items: string[];
      nav_item_labels: Record<string, string>;
      mercado_pago_public_key: string;
      mercado_pago_access_token: string;
      tutorials: Record<string, TutorialConfig>;
      no_plan_msg_enabled: boolean;
      no_plan_msg_text: string;
      no_plan_msg_delay_min: number;
      no_plan_msg_repeat_min: number;
      credit_rules: Partial<CreditRules>;
    }>,
    token: string
  ) => request<{ data: SystemSettings }>('/admin/system-settings', { method: 'PUT', body: payload, token }),
  adminListPlanos: (token: string) => request<{ data: Plano[] }>('/admin/planos', { token }),
  adminCreatePlano: (payload: PlanoPayload, token: string) =>
    request<{ data: Plano }>('/admin/planos', { method: 'POST', body: payload, token }),
  adminUpdatePlano: (id: number, payload: PlanoPayload, token: string) =>
    request<{ data: Plano }>(`/admin/planos/${id}`, { method: 'PUT', body: payload, token }),
  adminSetPlanoAtivo: (id: number, ativo: boolean, token: string) =>
    request<{ data: Plano }>(`/admin/planos/${id}/ativo`, { method: 'PUT', body: { ativo }, token }),
  adminDeletePlano: (id: number, token: string) =>
    request<{ ok: boolean }>(`/admin/planos/${id}`, { method: 'DELETE', token }),
  listPlanos: (token: string) => request<{ data: PlanoPublic[] }>('/planos', { token }),
  listPublicPlanos: () => request<{ data: PlanoPublic[] }>('/public/planos'),
  createPagamento: (planoId: number, token: string, codigoCupom?: string | null) =>
    request<{ data: Pagamento }>('/plano/pagamentos', {
      method: 'POST',
      body: { plano_id: planoId, codigo_cupom: codigoCupom ?? undefined },
      token,
    }),
  validarCupom: (codigo: string, planoId: number, token: string) =>
    request<{ data: CupomValidacao }>('/cupons/validar', {
      method: 'POST',
      body: { codigo, plano_id: planoId },
      token,
    }),
  adminListCupons: (token: string) => request<{ data: Cupom[] }>('/admin/cupons', { token }),
  adminCreateCupom: (payload: CupomPayload, token: string) =>
    request<{ data: Cupom }>('/admin/cupons', { method: 'POST', body: payload, token }),
  adminUpdateCupom: (id: number, payload: CupomPayload, token: string) =>
    request<{ data: Cupom }>(`/admin/cupons/${id}`, { method: 'PUT', body: payload, token }),
  adminSetCupomCampanha: (id: number, token: string) =>
    request<{ ok: boolean }>(`/admin/cupons/${id}/campanha`, { method: 'PUT', token }),
  adminDeleteCupom: (id: number, token: string) =>
    request<{ ok: boolean }>(`/admin/cupons/${id}`, { method: 'DELETE', token }),
  createPagamentoCartao: (
    payload: {
      plano_id: number;
      token: string;
      payment_method_id: string;
      installments: number;
      issuer_id?: number | null;
      device_id?: string | null;
      identification?: { type: string; number: string } | null;
      codigo_cupom?: string | null;
    },
    token: string
  ) =>
    request<{ data: Pagamento; user: { status: UserStatus; access_expires_at: string | null } | null }>(
      '/plano/pagamentos/cartao',
      { method: 'POST', body: payload, token }
    ),
  getPagamento: (id: number, token: string) =>
    request<{ data: Pagamento; user: { status: UserStatus; access_expires_at: string | null } | null }>(
      `/plano/pagamentos/${id}`,
      { token }
    ),
  listMolds: (token: string) => request<{ data: MoldSummary[] }>('/molds', { token }),
  getMold: (id: number, token: string) => request<{ data: MoldDetail }>(`/molds/${id}`, { token }),
  createMold: (payload: MoldPayload, token: string) =>
    request<{ data: MoldDetail }>('/molds', { method: 'POST', body: payload, token }),
  updateMold: (id: number, payload: MoldPayload, token: string) =>
    request<{ data: MoldDetail }>(`/molds/${id}`, { method: 'PUT', body: payload, token }),
  copyMold: (id: number, token: string) =>
    request<{ data: MoldDetail }>(`/molds/${id}/copy`, { method: 'POST', token }),
  deleteMold: (id: number, token: string) =>
    request<{ ok: boolean }>(`/molds/${id}`, { method: 'DELETE', token }),
  listModelos3D: (token: string) => request<{ data: Modelo3D[] }>('/modelos-3d', { token }),
  createModelo3D: (payload: Modelo3DPayload, token: string) =>
    request<{ data: Modelo3D }>('/modelos-3d', { method: 'POST', body: payload, token }),
  renameModelo3D: (id: number, nome: string, token: string) =>
    request<{ data: Modelo3D }>(`/modelos-3d/${id}`, { method: 'PUT', body: { nome }, token }),
  setModelo3DHidden: (id: number, hidden: boolean, token: string) =>
    request<{ data: Modelo3D }>(`/modelos-3d/${id}/hidden`, { method: 'PUT', body: { hidden }, token }),
  deleteModelo3D: (id: number, token: string) =>
    request<{ ok: boolean }>(`/modelos-3d/${id}`, { method: 'DELETE', token }),
  listProjects: (token: string) => request<{ data: MoldProjectSummary[] }>('/projects', { token }),
  getProject: (id: number, token: string) => request<{ data: MoldProjectSummary }>(`/projects/${id}`, { token }),
  createProject: (moldId: number, payload: MoldPlotterConfig, token: string) =>
    request<{ data: MoldProjectSummary }>(`/molds/${moldId}/projects`, { method: 'POST', body: payload, token }),
  updateProject: (id: number, payload: MoldPlotterConfig, token: string) =>
    request<{ data: MoldProjectSummary }>(`/projects/${id}`, { method: 'PUT', body: payload, token }),
  deleteProject: (id: number, token: string) =>
    request<{ ok: boolean }>(`/projects/${id}`, { method: 'DELETE', token }),
  listRiscadoProjects: (token: string) =>
    request<{ data: RiscadoProject[] }>('/riscado-projects', { token }),
  getRiscadoProject: (id: number, token: string) =>
    request<{ data: RiscadoProject }>(`/riscado-projects/${id}`, { token }),
  createRiscadoProject: (payload: RiscadoProjectPayload, token: string) =>
    request<{ data: RiscadoProject }>('/riscado-projects', { method: 'POST', body: payload, token }),
  updateRiscadoProject: (id: number, payload: Partial<RiscadoProjectPayload> & { state: RiscadoProject['state'] }, token: string) =>
    request<{ data: RiscadoProject }>(`/riscado-projects/${id}`, { method: 'PUT', body: payload, token }),
  deleteRiscadoProject: (id: number, token: string) =>
    request<{ ok: boolean }>(`/riscado-projects/${id}`, { method: 'DELETE', token }),

  listLanternaProjects: (token: string) =>
    request<{ data: LanternaProject[] }>('/lanterna-projects', { token }),
  getLanternaProject: (id: number, token: string) =>
    request<{ data: LanternaProject }>(`/lanterna-projects/${id}`, { token }),
  createLanternaProject: (payload: LanternaProjectPayload, token: string) =>
    request<{ data: LanternaProject }>('/lanterna-projects', { method: 'POST', body: payload, token }),
  updateLanternaProject: (id: number, payload: Partial<LanternaProjectPayload> & { state: LanternaProject['state'] }, token: string) =>
    request<{ data: LanternaProject }>(`/lanterna-projects/${id}`, { method: 'PUT', body: payload, token }),
  deleteLanternaProject: (id: number, token: string) =>
    request<{ ok: boolean }>(`/lanterna-projects/${id}`, { method: 'DELETE', token }),

  listGaiolaPratoProjects: (token: string) =>
    request<{ data: GaiolaPratoProject[] }>('/gaiola-prato-projects', { token }),
  getGaiolaPratoProject: (id: number, token: string) =>
    request<{ data: GaiolaPratoProject }>(`/gaiola-prato-projects/${id}`, { token }),
  createGaiolaPratoProject: (payload: GaiolaPratoProjectPayload, token: string) =>
    request<{ data: GaiolaPratoProject }>('/gaiola-prato-projects', { method: 'POST', body: payload, token }),
  updateGaiolaPratoProject: (
    id: number,
    payload: Partial<GaiolaPratoProjectPayload> & { state: GaiolaPratoProject['state'] },
    token: string
  ) =>
    request<{ data: GaiolaPratoProject }>(`/gaiola-prato-projects/${id}`, { method: 'PUT', body: payload, token }),
  deleteGaiolaPratoProject: (id: number, token: string) =>
    request<{ ok: boolean }>(`/gaiola-prato-projects/${id}`, { method: 'DELETE', token }),
  listBandeiras: (token: string) => request<{ data: BandeiraSummary[] }>('/bandeiras', { token }),
  getBandeira: (id: number, token: string) => request<{ data: BandeiraSummary }>(`/bandeiras/${id}`, { token }),
  createBandeira: (payload: BandeiraPayload, token: string) =>
    request<{ data: BandeiraSummary }>('/bandeiras', { method: 'POST', body: payload, token }),
  updateBandeira: (id: number, payload: BandeiraPayload, token: string) =>
    request<{ data: BandeiraSummary }>(`/bandeiras/${id}`, { method: 'PUT', body: payload, token }),
  deleteBandeira: (id: number, token: string) =>
    request<{ ok: boolean }>(`/bandeiras/${id}`, { method: 'DELETE', token }),
  listRifas: (token: string) => request<{ data: Rifa[] }>('/rifas', { token }),
  getRifa: (id: number, token: string) => request<{ data: RifaDetail }>(`/rifas/${id}`, { token }),
  updateRifa: (
    id: number,
    payload: {
      nome: string;
      descricao: string;
      valor_numero: number;
      modo_sorteio: string;
      modo_termino: string;
      data_termino: string | null;
      whatsapp_contato: string;
      chave_pix: string;
    },
    token: string
  ) => request<{ data: Rifa }>(`/rifas/${id}`, { method: 'PUT', body: payload, token }),
  deleteRifa: (id: number, token: string) => request<{ ok: boolean }>(`/rifas/${id}`, { method: 'DELETE', token }),
  confirmarPagamentoManual: (rifaId: number, compradorId: number, token: string) =>
    request<{ data: RifaComprador }>(`/rifas/${rifaId}/compradores/${compradorId}/confirmar`, {
      method: 'PUT',
      token,
    }),
  recusarPagamento: (rifaId: number, compradorId: number, token: string) =>
    request<{ data: RifaComprador }>(`/rifas/${rifaId}/compradores/${compradorId}/recusar`, {
      method: 'PUT',
      token,
    }),
  criarVendaManual: (
    rifaId: number,
    payload: { nome: string; whatsapp: string; email?: string; numeros: number[]; ja_pago: boolean },
    token: string
  ) => request<{ data: RifaComprador }>(`/rifas/${rifaId}/vendas`, { method: 'POST', body: payload, token }),
  sortear: (rifaId: number, token: string) => request<{ data: Rifa }>(`/rifas/${rifaId}/sortear`, { method: 'POST', token }),
  listPromocoes: (rifaId: number, token: string) => request<{ data: RifaPromocao[] }>(`/rifas/${rifaId}/promocoes`, { token }),
  createPromocao: (
    rifaId: number,
    payload: { tipo: 'pacote' | 'faixa'; quantidade: number; valor_total?: number; valor_unidade?: number; ativo: boolean },
    token: string
  ) => request<{ data: RifaPromocao }>(`/rifas/${rifaId}/promocoes`, { method: 'POST', body: payload, token }),
  updatePromocao: (
    rifaId: number,
    promocaoId: number,
    payload: { tipo: 'pacote' | 'faixa'; quantidade: number; valor_total?: number; valor_unidade?: number; ativo: boolean },
    token: string
  ) =>
    request<{ data: RifaPromocao }>(`/rifas/${rifaId}/promocoes/${promocaoId}`, { method: 'PUT', body: payload, token }),
  deletePromocao: (rifaId: number, promocaoId: number, token: string) =>
    request<{ ok: boolean }>(`/rifas/${rifaId}/promocoes/${promocaoId}`, { method: 'DELETE', token }),
  // Pagina publica da rifa — sem token, quem abre o link nunca fez login.
  getRifaPublica: (slug: string) => request<{ data: Rifa }>(`/public/rifas/${slug}`),
  reservarNumeros: (slug: string, payload: { nome: string; whatsapp: string; email?: string; numeros: number[] }) =>
    request<{ data: RifaReservaResponse }>(`/public/rifas/${slug}/reservar`, { method: 'POST', body: payload }),
  getStatusComprador: (compradorId: number) =>
    request<{ data: { status: string; numeros: number[] } }>(`/public/rifas/compradores/${compradorId}/status`),
  getMeusNumeros: (slug: string, whatsapp: string) =>
    request<{ data: { numeros: number[] } }>(`/public/rifas/${slug}/meus-numeros?whatsapp=${encodeURIComponent(whatsapp)}`),

  // Comunicados / Comunicação
  adminListComunicados: (token: string) =>
    request<{ data: Comunicado[] }>('/admin/comunicados', { token }),
  adminComunicadoAudienceCounts: (
    expiringDays: number,
    excludeInvalid: boolean,
    token: string,
    expiredMinDays = 1,
    expiredMaxDays = 10
  ) =>
    request<{ data: ComunicadoAudienceCounts }>(
      `/admin/comunicados/audience-counts?expiring_days=${encodeURIComponent(String(expiringDays))}&expired_min_days=${encodeURIComponent(String(expiredMinDays))}&expired_max_days=${encodeURIComponent(String(expiredMaxDays))}&exclude_invalid=${excludeInvalid ? '1' : '0'}`,
      { token }
    ),
  adminCreateComunicado: (payload: ComunicadoCreatePayload, token: string) =>
    request<{
      data: Comunicado;
      target_count: number;
      coupon?: { id: number; codigo: string; nome: string; percentual: number; valido_ate: string | null } | null;
      email_stats: { sent: number; failed: number };
      push_stats?: { sent: number; failed: number; total: number };
    }>('/admin/comunicados', {
      method: 'POST',
      body: payload,
      token,
    }),
  getPendingComunicado: (token: string) =>
    request<{ data: Comunicado | null; unread_count?: number }>('/comunicados/pending', { token }),
  markComunicadoAsRead: (id: number, token: string, dismissOlderPopups = true) =>
    request<{ ok: boolean }>(`/comunicados/${id}/read`, {
      method: 'POST',
      body: { dismiss_older_popups: dismissOlderPopups },
      token,
    }),
  listMyComunicados: (token: string) =>
    request<{ data: import('../types').ClientComunicadoItem[]; unread_count: number }>('/comunicados/me', { token }),
  markAllMyComunicadosRead: (token: string) =>
    request<{ ok: boolean; marked?: number }>('/comunicados/read-all', { method: 'POST', token }),
  getPublicLatestComunicado: () =>
    request<{ data: Comunicado | null }>('/public/comunicados/latest'),
  getPublicComunicadoById: (id: number) =>
    request<{ data: Comunicado | null }>(`/public/comunicados/${id}`),

  // E-mails inválidos / Retornos do Gmail (IMAP)
  adminListEmailBounces: (token: string) =>
    request<{ data: EmailBounceListData }>('/admin/email-bounces', { token }),
  adminSaveGmailBounceConfig: (payload: { email: string; app_password: string }, token: string) =>
    request<{ data: GmailImapConfigPublic }>('/admin/email-bounces/config', {
      method: 'POST',
      body: payload,
      token,
    }),
  adminTestGmailBounceConfig: (payload: { email?: string; app_password?: string }, token: string) =>
    request<{ data: { ok: boolean; mailbox: string; message: string } }>('/admin/email-bounces/test', {
      method: 'POST',
      body: payload,
      token,
    }),
  adminSyncEmailBounces: (payload: { days: number; check_dns: boolean }, token: string) =>
    request<{ data: EmailBounceSyncResult }>('/admin/email-bounces/sync', {
      method: 'POST',
      body: payload,
      token,
    }),
  adminToggleIgnoreBounce: (bounceId: number, ignored: boolean, token: string) =>
    request<{ ok: boolean }>(`/admin/email-bounces/${bounceId}/ignore`, {
      method: 'PUT',
      body: { ignored },
      token,
    }),
  adminDeleteBouncedUsers: (payload: { user_ids: number[]; block_emails?: boolean }, token: string) =>
    request<{ data: { deleted: number; failed: number; errors: string[] } }>('/admin/email-bounces/delete-users', {
      method: 'POST',
      body: payload,
      token,
    }),

  // Disparos automáticos (régua de vencimento)
  adminListAutoDispatchRules: (token: string) =>
    request<{ data: AutoDispatchOverview }>('/admin/auto-dispatch/rules', { token }),
  adminCreateAutoDispatchRule: (payload: AutoDispatchRulePayload, token: string) =>
    request<{ data: AutoDispatchRule }>('/admin/auto-dispatch/rules', {
      method: 'POST',
      body: payload,
      token,
    }),
  adminUpdateAutoDispatchRule: (id: number, payload: AutoDispatchRulePayload, token: string) =>
    request<{ data: AutoDispatchRule }>(`/admin/auto-dispatch/rules/${id}`, {
      method: 'PUT',
      body: payload,
      token,
    }),
  adminDeleteAutoDispatchRule: (id: number, token: string) =>
    request<{ ok: boolean }>(`/admin/auto-dispatch/rules/${id}`, {
      method: 'DELETE',
      token,
    }),
  adminRunAutoDispatchRule: (id: number, token: string) =>
    request<{ data: AutoDispatchRunResult }>(`/admin/auto-dispatch/rules/${id}/run`, {
      method: 'POST',
      token,
    }),
  adminRunAllAutoDispatchRules: (token: string) =>
    request<{
      data: {
        rules_executed: number;
        total_matched: number;
        total_emails_sent: number;
        total_emails_failed: number;
        total_popups: number;
        details: AutoDispatchRunResult[];
      };
    }>('/admin/auto-dispatch/run-all', { method: 'POST', token }),

  // Suporte (chamados do cliente + fila do ADM)
  listMySupportTickets: (token: string) =>
    request<{ data: SupportTicketSummary[] }>('/suporte/chamados', { token }),
  createSupportTicket: (
    payload: { categoria: SupportTicketCategory; assunto: string; mensagem: string },
    token: string
  ) => request<{ data: SupportTicketDetail }>('/suporte/chamados', { method: 'POST', body: payload, token }),
  getMySupportTicket: (id: number, token: string) =>
    request<{ data: SupportTicketDetail }>(`/suporte/chamados/${id}`, { token }),
  replyMySupportTicket: (id: number, mensagem: string, token: string) =>
    request<{ data: SupportTicketDetail }>(`/suporte/chamados/${id}/responder`, {
      method: 'POST',
      body: { mensagem },
      token,
    }),

  adminListSupportTickets: (token: string) =>
    request<{ data: AdminSupportTicketsData }>('/admin/suporte/chamados', { token }),
  adminGetSupportTicket: (id: number, token: string) =>
    request<{ data: SupportTicketDetail }>(`/admin/suporte/chamados/${id}`, { token }),
  adminReplySupportTicket: (
    id: number,
    payload: { mensagem: string; status?: SupportTicketStatus },
    token: string
  ) =>
    request<{ data: SupportTicketDetail }>(`/admin/suporte/chamados/${id}/responder`, {
      method: 'POST',
      body: payload,
      token,
    }),
  adminUpdateSupportTicketStatus: (id: number, status: SupportTicketStatus, token: string) =>
    request<{ data: SupportTicketDetail }>(`/admin/suporte/chamados/${id}/status`, {
      method: 'PUT',
      body: { status },
      token,
    }),
  adminSyncUsageGmail: (token: string) =>
    request<{
      data: {
        scanned_with_attachment: number;
        matched_system_emails: number;
        imported: number;
        skipped_duplicate: number;
        unmatched_user: number;
      };
    }>('/admin/usage/sync-gmail', {
      method: 'POST',
      token,
    }),

  // Armazenamento e limpeza de imagens da VPS (admin)
  adminGetStorage: (token: string) =>
    request<{ data: import('../types').AdminStorageOverview }>('/admin/storage', { token }),
  adminDeleteStorageFiles: (paths: string[], token: string) =>
    request<{ data: { deleted_count: number; freed_bytes: number } }>('/admin/storage/delete-files', {
      method: 'POST',
      body: { paths },
      token,
    }),
  adminDeleteStorageDbItems: (
    items: Array<{ kind: 'user_logo' | 'riscado' | 'gaiola_prato' | 'bandeira' | 'lanterna'; id: number }>,
    token: string
  ) =>
    request<{ data: { deleted_count: number; freed_bytes: number } }>('/admin/storage/delete-db-items', {
      method: 'POST',
      body: { items },
      token,
    }),
  adminCleanupStorage: (
    payload: {
      action: 'orphans' | 'older_than' | 'clear_logs' | 'clear_db_qr' | 'clear_inactive_logos';
      days?: number;
    },
    token: string
  ) =>
    request<{ data: { deleted_count: number; freed_bytes: number } }>('/admin/storage/cleanup', {
      method: 'POST',
      body: payload,
      token,
    }),

  // Avaliações dos usuários sobre o sistema (público p/ Landing + cliente + curadoria ADM)
  listPublicSystemReviews: () =>
    request<{ data: import('../types').PublicSystemReviewsData }>('/public/avaliacoes'),
  getMySystemReview: (token: string) =>
    request<{ data: import('../types').UserSystemReview | null }>('/avaliacoes/minha', { token }),
  saveMySystemReview: (
    payload: { rating: number; display_name: string; cidade_uf?: string | null; comment: string },
    token: string
  ) =>
    request<{ data: import('../types').UserSystemReview; message?: string }>('/avaliacoes/minha', {
      method: 'POST',
      body: payload,
      token,
    }),
  adminListSystemReviews: (token: string) =>
    request<{ data: import('../types').AdminSystemReviewsData }>('/admin/avaliacoes', { token }),
  adminSetReviewLanding: (id: number, showOnLanding: boolean, token: string) =>
    request<{ data: import('../types').AdminSystemReview }>(`/admin/avaliacoes/${id}/landing`, {
      method: 'PUT',
      body: { show_on_landing: showOnLanding },
      token,
    }),
  adminDeleteSystemReview: (id: number, token: string) =>
    request<{ ok: boolean }>(`/admin/avaliacoes/${id}`, {
      method: 'DELETE',
      token,
    }),

  // Notificações do admin (histórico de vendas) + Web Push
  adminListNotificacoes: (token: string) =>
    request<{ data: Notificacao[] }>('/admin/notificacoes', { token }),
  adminGetPendingNotificacoes: (token: string) =>
    request<{ data: Notificacao[]; count: number }>('/admin/notificacoes/pending', { token }),
  adminMarkNotificacaoRead: (id: number, token: string) =>
    request<{ ok: boolean }>(`/admin/notificacoes/${id}/read`, { method: 'POST', token }),
  adminMarkAllNotificacoesRead: (token: string) =>
    request<{ ok: boolean }>('/admin/notificacoes/read-all', { method: 'POST', token }),
  adminGetVapidPublicKey: (token: string) =>
    request<{ data: { public_key: string } }>('/admin/push/vapid-public-key', { token }),
  adminSubscribePush: (
    payload: { endpoint: string; keys: { p256dh: string; auth: string } },
    token: string
  ) => request<{ ok: boolean }>('/admin/push/subscribe', { method: 'POST', body: payload, token }),
  adminUnsubscribePush: (endpoint: string, token: string) =>
    request<{ ok: boolean }>('/admin/push/unsubscribe', { method: 'POST', body: { endpoint }, token }),

  // ===== Solicitação de molde sob encomenda =====
  // Público (sem login):
  solicitacaoConfig: () =>
    request<{ data: SolicitacaoConfigPublic }>('/public/solicitacao-molde/config'),
  solicitacaoCriar: (payload: { modelo_key: string; categoria: string; modelo_nome: string; tamanho_cm: number; gomos: number; bainha_cm: number; email: string }) =>
    request<{ data: SolicitacaoPedido }>('/public/solicitacao-molde', { method: 'POST', body: payload }),
  solicitacaoCriarCartao: (payload: {
    modelo_key: string; categoria: string; modelo_nome: string; tamanho_cm: number; gomos: number; bainha_cm: number; email: string;
    token: string; payment_method_id: string; installments: number; issuer_id: number | null; device_id: string | null; identification: { type: string; number: string };
  }) => request<{ data: SolicitacaoPedido }>('/public/solicitacao-molde/cartao', { method: 'POST', body: payload }),
  solicitacaoStatus: (id: number, token: string) =>
    request<{ data: SolicitacaoPedido }>(`/public/solicitacao-molde/${id}/status`, { method: 'POST', body: { token } }),
  solicitacaoCancelar: (id: number, token: string) =>
    request<{ ok: boolean }>(`/public/solicitacao-molde/${id}/cancelar`, { method: 'POST', body: { token } }),
  solicitacaoRecuperar: (chave: string) =>
    request<{ data: SolicitacaoPedido }>('/public/solicitacao-molde/recuperar', { method: 'POST', body: { chave } }),
  solicitacaoSimularPago: (id: number, token: string) =>
    request<{ data: SolicitacaoPedido }>(`/public/solicitacao-molde/${id}/simular-pago`, { method: 'POST', body: { token } }),
  solicitacaoAtualizarDados: (id: number, token: string, dados: { modelo_key: string; categoria: string; modelo_nome: string; gomos: number; bainha_cm: number }) =>
    request<{ data: SolicitacaoPedido }>(`/public/solicitacao-molde/${id}/dados`, { method: 'POST', body: { token, ...dados } }),
  solicitacaoSalvarTacos: (id: number, token: string, config: unknown) =>
    request<{ ok: boolean }>(`/public/solicitacao-molde/${id}/tacos`, { method: 'POST', body: { token, config } }),
  solicitacaoEntregar: (
    id: number,
    token: string,
    pdfBase64: string,
    filename: string,
    resumo?: string,
    tiled?: { a4?: { base64: string; filename: string }; a3?: { base64: string; filename: string } }
  ) =>
    request<{ data: SolicitacaoPedido }>(`/public/solicitacao-molde/${id}/entregar`, {
      method: 'POST',
      body: {
        token,
        pdf_base64: pdfBase64,
        filename,
        resumo,
        pdf_a4_base64: tiled?.a4?.base64,
        filename_a4: tiled?.a4?.filename,
        pdf_a3_base64: tiled?.a3?.base64,
        filename_a3: tiled?.a3?.filename,
      },
    }),
  // Admin:
  adminSolicitacaoConfig: (token: string) =>
    request<{ data: AdminSolicitacaoConfig }>('/admin/solicitacao-molde/config', { token }),
  adminSolicitacaoUpdateConfig: (payload: { valor_metro: number; video_url: string; ativo: boolean }, token: string) =>
    request<{ ok: boolean }>('/admin/solicitacao-molde/config', { method: 'PUT', body: payload, token }),
  adminSolicitacaoEnviarChave: (payload: { email: string }, token: string) =>
    request<{ ok: boolean; chave: string | null }>('/admin/solicitacao-molde/enviar-chave', { method: 'POST', body: payload, token }),
  adminSolicitacaoConsultarChave: (chave: string, token: string) =>
    request<{ data: SolicitacaoChaveConsulta }>('/admin/solicitacao-molde/consultar-chave', { method: 'POST', body: { chave }, token }),
  adminSolicitacaoListPedidos: (token: string) =>
    request<{ data: SolicitacaoPedidoAdminRow[] }>('/admin/solicitacao-molde/pedidos', { token }),
  solicitacaoDefinirDados: (id: number, token: string, dados: { modelo_key: string; categoria: string; modelo_nome: string; tamanho_cm: number; gomos: number; bainha_cm: number }) =>
    request<{ data: SolicitacaoPedido }>(`/public/solicitacao-molde/${id}/definir-dados`, { method: 'POST', body: { token, ...dados } }),
  // Push do USUARIO (logado ou dispositivo com app instalado sem login)
  getPublicVapidPublicKey: () =>
    request<{ data: { public_key: string } }>('/public/push/vapid-public-key'),
  subscribePublicPush: (payload: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    request<{ ok: boolean }>('/public/push/subscribe', { method: 'POST', body: payload }),
  unsubscribePublicPush: (endpoint: string) =>
    request<{ ok: boolean }>('/public/push/unsubscribe', { method: 'POST', body: { endpoint } }),
  getVapidPublicKey: (token: string) =>
    request<{ data: { public_key: string } }>('/push/vapid-public-key', { token }),
  subscribePush: (
    payload: { endpoint: string; keys: { p256dh: string; auth: string } },
    token: string
  ) => request<{ ok: boolean }>('/push/subscribe', { method: 'POST', body: payload, token }),
  unsubscribePush: (endpoint: string, token: string) =>
    request<{ ok: boolean }>('/push/unsubscribe', { method: 'POST', body: { endpoint }, token }),

  // Creditos de logo propria nos moldes e imagem nos gomos
  getLogoCreditsMe: (token: string) =>
    request<{
      data: {
        credits: number;
        fan_artwork_free_remaining: number;
        custom_logo_data: string | null;
        packages: Array<{ id: number; nome: string; creditos: number; valor: number; ativo: boolean }>;
      };
    }>('/logo-credits/me', { token }),
  saveUserCustomLogo: (customLogoData: string | null, token: string) =>
    request<{
      data: {
        credits: number;
        fan_artwork_free_remaining: number;
        custom_logo_data: string | null;
        packages: Array<{ id: number; nome: string; creditos: number; valor: number; ativo: boolean }>;
      };
    }>('/logo-credits/logo', { method: 'PUT', body: { custom_logo_data: customLogoData }, token }),
  fetchImageUrl: (url: string, token: string) =>
    request<{ dataUrl: string; mime: string }>('/pattern/fetch-image-url', {
      method: 'POST',
      body: { url },
      token,
    }),
  consumeLogoCredit: (token: string, feature?: CreditRuleKey) =>
    request<{ data: { credits: number; admin_free: boolean; feature_free?: boolean } }>('/logo-credits/consume', {
      method: 'POST',
      body: feature ? { feature } : undefined,
      token,
    }),
  consumeFanArtworkCredit: (token: string) =>
    request<{
      data: {
        credits: number;
        fan_artwork_free_remaining: number;
        used_free: boolean;
        admin_free: boolean;
      };
    }>('/logo-credits/consume-fan-artwork', {
      method: 'POST',
      token,
    }),
  createLogoCreditPayment: (
    selection: number | { package_id?: number; custom_credits?: number },
    token: string
  ) =>
    request<{
      data: {
        id: number;
        package_id: number;
        creditos: number;
        valor: number;
        metodo: string;
        status: string;
        qr_code: string | null;
        qr_code_base64: string | null;
        user_credits: number;
      };
    }>('/logo-credits/payments', {
      method: 'POST',
      body: typeof selection === 'number' ? { package_id: selection } : selection,
      token,
    }),
  createLogoCreditCardPayment: (
    payload: {
      package_id?: number;
      custom_credits?: number;
      token: string;
      payment_method_id: string;
      installments: number;
      issuer_id: number | null;
      device_id: string | null;
      identification: { type: string; number: string };
    },
    token: string
  ) =>
    request<{
      data: {
        id: number;
        package_id: number;
        creditos: number;
        valor: number;
        metodo: string;
        status: string;
        qr_code: string | null;
        qr_code_base64: string | null;
        user_credits: number;
      };
    }>('/logo-credits/payments/cartao', { method: 'POST', body: payload, token }),
  getLogoCreditPayment: (paymentId: number, token: string) =>
    request<{
      data: {
        id: number;
        package_id: number;
        creditos: number;
        valor: number;
        metodo: string;
        status: string;
        qr_code: string | null;
        qr_code_base64: string | null;
        user_credits: number;
      };
    }>(`/logo-credits/payments/${paymentId}`, { token }),

  // Admin: pacotes de creditos de logo propria
  adminListLogoCreditPackages: (token: string) =>
    request<{
      data: Array<{ id: number; nome: string; creditos: number; valor: number; ativo: boolean }>;
    }>('/admin/logo-credit-packages', { token }),
  adminCreateLogoCreditPackage: (
    payload: { nome: string; creditos: number; valor: number; ativo?: boolean },
    token: string
  ) =>
    request<{
      data: { id: number; nome: string; creditos: number; valor: number; ativo: boolean };
    }>('/admin/logo-credit-packages', { method: 'POST', body: payload, token }),
  adminUpdateLogoCreditPackage: (
    id: number,
    payload: { nome: string; creditos: number; valor: number; ativo: boolean },
    token: string
  ) =>
    request<{
      data: { id: number; nome: string; creditos: number; valor: number; ativo: boolean };
    }>(`/admin/logo-credit-packages/${id}`, { method: 'PUT', body: payload, token }),
  adminDeleteLogoCreditPackage: (id: number, token: string) =>
    request<{ deleted: boolean }>(`/admin/logo-credit-packages/${id}`, { method: 'DELETE', token }),
  adminGrantLogoCredits: (userId: number, delta: number, token: string) =>
    request<{ data: { user_id: number; credits: number } }>('/admin/logo-credits/grant', {
      method: 'POST',
      body: { user_id: userId, delta },
      token,
    }),

  // Programa de Afiliados
  publicAffiliateConfig: () =>
    request<{ data: AffiliateConfig }>('/public/afiliados-config'),
  affiliateMe: (token: string) =>
    request<{ data: AffiliateMeData }>('/afiliado/me', { token }),
  affiliateSavePayout: (
    payload: {
      pix_type: string;
      pix_key: string;
      holder_name: string;
      holder_document?: string;
      whatsapp?: string;
    },
    token: string
  ) => request<{ data: AffiliateMeData }>('/afiliado/payout', { method: 'PUT', body: payload, token }),
  affiliateRequestWithdrawal: (token: string) =>
    request<{ data: AffiliateMeData }>('/afiliado/withdraw', { method: 'POST', token }),
  adminAffiliateOverview: (token: string) =>
    request<{ data: AdminAffiliateOverview }>('/admin/afiliados', { token }),
  adminAffiliateUpdateConfig: (
    payload: { commission_type: AffiliateCommissionType; commission_value: number; min_withdrawal: number },
    token: string
  ) => request<{ data: AffiliateConfig }>('/admin/afiliados/config', { method: 'PUT', body: payload, token }),
  adminAffiliateUpdateWithdrawalStatus: (
    id: number,
    payload: { status: 'paid' | 'rejected'; admin_note?: string; receipt_data?: string | null },
    token: string
  ) => request<{ ok: boolean }>(`/admin/afiliados/withdrawals/${id}/status`, { method: 'PUT', body: payload, token }),

  // ALISSON SECURITY SHIELD (exclusivo do superadministrador)
  adminSecurityOverview: (token: string, days = 7) =>
    request<{ data: SecurityOverviewData }>(`/admin/security/overview?days=${days}`, { token }),
  adminSecurityEvents: (
    token: string,
    params: {
      page?: number;
      limit?: number;
      risk_level?: string;
      category?: string;
      ip?: string;
      search?: string;
      include_fp?: boolean;
    } = {}
  ) => {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.risk_level) qs.set('risk_level', params.risk_level);
    if (params.category) qs.set('category', params.category);
    if (params.ip) qs.set('ip', params.ip);
    if (params.search) qs.set('search', params.search);
    if (params.include_fp) qs.set('include_fp', '1');
    const q = qs.toString();
    return request<{
      data: SecurityEventItem[];
      meta: { page: number; limit: number; total: number; pages: number };
    }>(`/admin/security/events${q ? `?${q}` : ''}`, { token });
  },
  adminSecurityMarkFalsePositive: (id: number, isFalsePositive: boolean, token: string) =>
    request<{ ok: boolean }>(`/admin/security/events/${id}/false-positive`, {
      method: 'PUT',
      body: { is_false_positive: isFalsePositive },
      token,
    }),
  adminSecurityIncidents: (token: string) =>
    request<{ data: SecurityIncidentItem[] }>('/admin/security/incidents', { token }),
  adminSecurityUpdateIncident: (
    id: number,
    payload: { status: SecurityIncidentStatus; resolution_note?: string },
    token: string
  ) => request<{ ok: boolean }>(`/admin/security/incidents/${id}`, { method: 'PUT', body: payload, token }),
  adminSecurityBlocks: (token: string) =>
    request<{ data: SecurityIpBlockItem[] }>('/admin/security/blocks', { token }),
  adminSecurityCreateBlock: (
    payload: {
      ip_address: string;
      list_type: 'block' | 'allow';
      reason?: string;
      is_permanent?: boolean;
      duration_minutes?: number;
    },
    token: string
  ) => request<{ data: { id: number; ip_address: string; list_type: string } }>('/admin/security/blocks', {
    method: 'POST',
    body: payload,
    token,
  }),
  adminSecurityDeleteBlock: (id: number, token: string) =>
    request<{ ok: boolean }>(`/admin/security/blocks/${id}`, { method: 'DELETE', token }),
  adminSecuritySessions: (token: string) =>
    request<{ data: SecuritySessionItem[] }>('/admin/security/sessions', { token }),
  adminSecurityRevokeSession: (id: number, token: string) =>
    request<{ ok: boolean }>(`/admin/security/sessions/${id}/revoke`, { method: 'POST', token }),
  adminSecurityRules: (token: string) =>
    request<{ data: SecurityRuleItem[] }>('/admin/security/rules', { token }),
  adminSecurityUpdateRule: (
    id: number,
    payload: Partial<Pick<SecurityRuleItem, 'enabled' | 'mode' | 'risk_weight' | 'threshold_count' | 'block_minutes'>>,
    token: string
  ) => request<{ data: SecurityRuleItem[] }>(`/admin/security/rules/${id}`, { method: 'PUT', body: payload, token }),
  adminSecurityHoneypots: (token: string) =>
    request<{ data: SecurityHoneypotItem[] }>('/admin/security/honeypots', { token }),
  adminSecurityUpdateHoneypot: (id: number, enabled: boolean, token: string) =>
    request<{ ok: boolean }>(`/admin/security/honeypots/${id}`, { method: 'PUT', body: { enabled }, token }),
  adminSecuritySettings: (token: string) =>
    request<{ data: SecuritySettingsData }>('/admin/security/settings', { token }),
  adminSecurityUpdateSettings: (payload: Partial<SecuritySettingsData>, token: string) =>
    request<{ data: SecuritySettingsData }>('/admin/security/settings', { method: 'PUT', body: payload, token }),
  adminSecurityAuditLogs: (token: string) =>
    request<{ data: SecurityAuditLogItem[] }>('/admin/security/audit-logs', { token }),
  adminSecuritySetup2fa: (token: string) =>
    request<{ data: { secret: string; otpauth_url: string } }>('/admin/security/2fa/setup', { method: 'POST', token }),
  adminSecurityConfirm2fa: (code: string, token: string) =>
    request<{ ok: boolean; data: SecuritySettingsData }>('/admin/security/2fa/confirm', {
      method: 'POST',
      body: { code },
      token,
    }),
  adminSecurityDisable2fa: (token: string) =>
    request<{ ok: boolean; data: SecuritySettingsData }>('/admin/security/2fa/disable', { method: 'POST', token }),
  adminSecurityAskAi: (question: string, token: string) =>
    request<{ data: SecurityAiResponse }>('/admin/security/ai/ask', {
      method: 'POST',
      body: { question },
      token,
    }),
  adminSecurityCleanup: (retentionDays: number | undefined, token: string) =>
    request<{ data: { events: number; signals: number; alerts: number; expired_blocks: number } }>(
      '/admin/security/cleanup',
      { method: 'POST', body: retentionDays ? { retention_days: retentionDays } : {}, token }
    ),
  adminSecurityTestAlert: (token: string) =>
    request<{ ok: boolean; data: Record<string, unknown> }>('/admin/security/test-alert', { method: 'POST', token }),
  adminSecurityExportCsv: (token: string) =>
    request<{ csv: string; filename: string }>('/admin/security/export-csv', { token }),
  adminSecurityWarnings: (token: string) =>
    request<{ data: SecurityUserWarning[] }>('/admin/security/warnings', { token }),
  adminSecurityResetWarnings: (
    payload: { user_id?: number | null; ip_address?: string | null; unblock_account?: boolean },
    token: string
  ) =>
    request<{ ok: boolean; deleted: number }>('/admin/security/warnings/reset', {
      method: 'POST',
      body: payload,
      token,
    }),
  getPendingSecurityWarning: (token?: string | null) =>
    request<{ data: SecurityUserWarning | null }>('/security/warnings/pending', { token }),
  ackSecurityWarning: (id: number, token?: string | null) =>
    request<{ ok: boolean }>(`/security/warnings/${id}/ack`, { method: 'POST', token }),
  submitSecurityWarningAppeal: (id: number, appealMessage: string, token?: string | null) =>
    request<{ ok: boolean; data: SecurityUserWarning | null }>(`/security/warnings/${id}/appeal`, {
      method: 'POST',
      body: { appeal_message: appealMessage },
      token,
    }),
};

/** Criacao de rifa manda texto + as 3 fotos juntos (multipart) — primeiro form
 * do sistema que faz upload de arquivo persistido de verdade. */
export async function createRifa(formData: FormData, token: string): Promise<Rifa> {
  const response = await fetch(`${API_BASE}/rifas`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  // Se o Security Shield emitiu um alerta 3-strikes nesta requisicao, dispara o modal na hora
  if (typeof window !== 'undefined') {
    const warnHeader = response.headers.get('X-Security-Warning');
    const payloadObj = (data ?? {}) as { code?: string; security_warning?: unknown };
    if (warnHeader === '1' || payloadObj.code === 'SECURITY_STRIKE_BLOCKED' || payloadObj.security_warning) {
      window.dispatchEvent(new CustomEvent('security-user-warning-check'));
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string; errors?: Record<string, string> };
    throw new ApiError(payload.error ?? 'Nao foi possivel criar a rifa.', response.status, payload.errors);
  }

  return (data as { data: Rifa }).data;
}

export async function importMoldPdf(file: File, token: string): Promise<ImportedMoldData> {
  const formData = new FormData();
  formData.append('pdf', file);

  const response = await fetch(`${API_BASE}/pattern/import-pdf`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  // Se o Security Shield emitiu um alerta 3-strikes nesta requisicao, dispara o modal na hora
  if (typeof window !== 'undefined') {
    const warnHeader = response.headers.get('X-Security-Warning');
    const payloadObj = (data ?? {}) as { code?: string; security_warning?: unknown };
    if (warnHeader === '1' || payloadObj.code === 'SECURITY_STRIKE_BLOCKED' || payloadObj.security_warning) {
      window.dispatchEvent(new CustomEvent('security-user-warning-check'));
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string };
    throw new ApiError(payload.error ?? 'Nao foi possivel importar o PDF.', response.status);
  }

  return (data as { data: ImportedMoldData }).data;
}

export async function sendProjectEmail(
  projectId: number,
  formData: FormData,
  token: string
): Promise<{ ok: boolean }> {
  const response = await fetch(`${API_BASE}/projects/${projectId}/send-email`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  // Se o Security Shield emitiu um alerta 3-strikes nesta requisicao, dispara o modal na hora
  if (typeof window !== 'undefined') {
    const warnHeader = response.headers.get('X-Security-Warning');
    const payloadObj = (data ?? {}) as { code?: string; security_warning?: unknown };
    if (warnHeader === '1' || payloadObj.code === 'SECURITY_STRIKE_BLOCKED' || payloadObj.security_warning) {
      window.dispatchEvent(new CustomEvent('security-user-warning-check'));
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string };
    throw new ApiError(payload.error ?? 'Nao foi possivel enviar o email.', response.status);
  }

  return data as { ok: boolean };
}

/** Nao depende de a bandeira ja estar salva — o PDF vem pronto (gerado no
 * navegador, igual ao "Baixar PDF") dentro do FormData. */
export async function sendBandeiraEmail(formData: FormData, token: string): Promise<{ ok: boolean }> {
  const response = await fetch(`${API_BASE}/bandeiras/send-email`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  // Se o Security Shield emitiu um alerta 3-strikes nesta requisicao, dispara o modal na hora
  if (typeof window !== 'undefined') {
    const warnHeader = response.headers.get('X-Security-Warning');
    const payloadObj = (data ?? {}) as { code?: string; security_warning?: unknown };
    if (warnHeader === '1' || payloadObj.code === 'SECURITY_STRIKE_BLOCKED' || payloadObj.security_warning) {
      window.dispatchEvent(new CustomEvent('security-user-warning-check'));
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string };
    throw new ApiError(payload.error ?? 'Nao foi possivel enviar o email.', response.status);
  }

  return data as { ok: boolean };
}

/** Nao depende de o painel ja estar salvo — o PDF vem pronto (gerado no
 * navegador, igual ao "Baixar PDF") dentro do FormData. */
export async function sendPainelEmail(formData: FormData, token: string): Promise<{ ok: boolean }> {
  const response = await fetch(`${API_BASE}/paineis/send-email`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  // Se o Security Shield emitiu um alerta 3-strikes nesta requisicao, dispara o modal na hora
  if (typeof window !== 'undefined') {
    const warnHeader = response.headers.get('X-Security-Warning');
    const payloadObj = (data ?? {}) as { code?: string; security_warning?: unknown };
    if (warnHeader === '1' || payloadObj.code === 'SECURITY_STRIKE_BLOCKED' || payloadObj.security_warning) {
      window.dispatchEvent(new CustomEvent('security-user-warning-check'));
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string };
    throw new ApiError(payload.error ?? 'Nao foi possivel enviar o email.', response.status);
  }

  return data as { ok: boolean };
}

/** Envia o PDF 1:1 gerado no editor de gomo por e-mail (para grafica ou cliente). */
export async function sendPlotterEmail(formData: FormData, token: string): Promise<{ ok: boolean }> {
  const response = await fetch(`${API_BASE}/plotter/send-email`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  // Se o Security Shield emitiu um alerta 3-strikes nesta requisicao, dispara o modal na hora
  if (typeof window !== 'undefined') {
    const warnHeader = response.headers.get('X-Security-Warning');
    const payloadObj = (data ?? {}) as { code?: string; security_warning?: unknown };
    if (warnHeader === '1' || payloadObj.code === 'SECURITY_STRIKE_BLOCKED' || payloadObj.security_warning) {
      window.dispatchEvent(new CustomEvent('security-user-warning-check'));
    }
  }

  if (!response.ok) {
    const payload = (data ?? {}) as { error?: string };
    throw new ApiError(payload.error ?? 'Nao foi possivel enviar o e-mail.', response.status);
  }

  return data as { ok: boolean };
}
