export type UserRole = 'admin' | 'user';
export type UserStatus = 'active' | 'blocked' | 'pending_payment';

export interface User {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  access_expires_at?: string | null;
  /** Inicio do periodo de acesso atual ("assinou em"). */
  access_started_at?: string | null;
  plano_id?: number | null;
  plano_nome?: string | null;
  plano_valor?: number | null;
  /** Valor REALMENTE pago no periodo atual (ultimo pagamento aprovado). Null = liberacao manual. */
  valor_pago?: number | null;
  /** Data do ultimo pagamento aprovado. */
  data_pagamento?: string | null;
  /** Ids de aba que o plano atual libera. null = sem restricao (admin, ou
   * plano que libera tudo) -- ver PlanoService::abasForPlanoId no backend. */
  allowed_abas?: string[] | null;
  /** Assistente-IA Carla liberada pra esse usuário (plano com carla_ia, ou admin). */
  carla_ia_disponivel?: boolean;
  created_at?: string | null;
  active_session_id?: string | null;
  session_device?: string | null;
  session_created_at?: string | null;
  last_activity?: string | null;
  is_online?: boolean;
  /** Último IP (rede/wifi) do cliente, capturado no login. */
  last_ip?: string | null;
  /** Telefone (WhatsApp) e se já foi validado por código. */
  phone?: string | null;
  phone_verified?: boolean;
  /** true = o admin exige validação de telefone (portão). */
  phone_validation_required?: boolean;
  /** Aba/ferramenta que o cliente está usando agora (pro admin ver). */
  current_view?: string | null;
  /** E-mail confirmado por codigo. Admin sempre true. */
  email_verified?: boolean;
  /** Prazo (1h) pra confirmar antes da conta ser excluida. */
  email_verification_deadline?: string | null;
  /** So no painel do admin: gerou pagamento (Pix) mas nunca efetuou. */
  has_pending_payment?: boolean;
  /** Resumo de disparos recebidos pelo cliente (e-mail, pop-up, com/sem desconto). */
  dispatch_info?: UserDispatchInfo | null;
  /** Estatisticas de uso/producao do cliente no sistema (moldes, bandeiras, paineis). */
  usage_stats?: UserUsageStats | null;
}

export interface UserUsageStats {
  moldes_criados: number;
  moldes_baixados: number;
  moldes_enviados_email: number;
  bandeiras_criadas: number;
  bandeiras_baixadas: number;
  bandeiras_enviadas_email: number;
  paineis_baixados: number;
  paineis_enviados_email: number;
  lanternagem_criadas?: number;
  lanternagem_baixadas?: number;
  lanternagem_enviadas_email?: number;
  gaiola_prato_criados?: number;
  outros_criados: number;
  outros_baixados: number;
  outros_enviados_email: number;
  total_criados: number;
  total_baixados: number;
  total_enviados_email: number;
  total_acoes: number;
  last_usage_at?: string | null;
}

export interface AdminDashboardUsageTotals extends Omit<UserUsageStats, 'last_usage_at'> {
  usuarios_com_uso: number;
}

export interface UserDispatchInfo {
  total_envios: number;
  email_count: number;
  popup_count: number;
  discount_count: number;
  last_source: 'comunicado' | 'campanha' | 'automatico' | string;
  last_titulo: string;
  last_sent_email: boolean;
  last_sent_popup: boolean;
  last_has_discount: boolean;
  last_cupom_codigo: string | null;
  last_cupom_percentual: number | null;
  last_sent_at: string | null;
  last_popup_viewed: boolean;
}

export interface TutorialConfig {
  show: boolean;
  video_url: string;
}

export type CreditRuleKey =
  | 'logo_molde_tacos'
  | 'logo_molde_leque'
  | 'logo_bandeiras'
  | 'logo_painel'
  | 'logo_lanternagem'
  | 'logo_biscoito'
  | 'fan_artwork';

export type CreditRules = Record<CreditRuleKey, boolean>;

export const DEFAULT_CREDIT_RULES: CreditRules = {
  logo_molde_tacos: true,
  logo_molde_leque: true,
  logo_bandeiras: true,
  logo_painel: true,
  logo_lanternagem: true,
  logo_biscoito: true,
  fan_artwork: false,
};

export interface SystemSettings {
  telegram: string | null;
  instagram: string | null;
  whatsapp: string | null;
  github?: string | null;
  /** Link do canal do YouTube (mostrado pros clientes verem as funcionalidades). */
  youtube: string | null;
  /** Exigir validação de telefone (portão obrigatório) — só se o admin ligar. */
  phone_validation_required?: boolean;
  hidden_nav_items: string[];
  /** Rotulo opcional por aba escondida (ex.: {"profissionais":"Em breve"}) —
   * so faz sentido pra ids que tambem estao em hidden_nav_items. */
  nav_item_labels: Record<string, string>;
  mercado_pago_public_key: string | null;
  mercado_pago_access_token_configured: boolean;
  tutorials?: Record<string, TutorialConfig> | null;
  /** Mensagem automatica por WhatsApp pra quem se cadastrou e nao ativou plano. */
  no_plan_msg_enabled: boolean;
  no_plan_msg_text: string | null;
  no_plan_msg_delay_min: number;
  no_plan_msg_repeat_min: number;
  /** Regras configuraveis de cobranca de creditos por funcionalidade/aba. */
  credit_rules?: CreditRules;
}

export interface Plano {
  id: number;
  nome: string;
  valor: number;
  dias_acesso: number;
  ativo: boolean;
  /** Ids de aba (PLANO_ABA_GROUPS) que esse plano libera. Sempre uma lista
   * concreta -- o backend ja resolve "sem abas_json" pra lista completa. */
  abas: string[];
  created_by: { id: number; name: string };
  updated_by: { id: number; name: string };
  created_at: string;
  updated_at: string;
  show_in_ranking?: boolean;
  sales_override_count?: number;
  /** Assistente-IA Carla disponível neste plano. */
  carla_ia?: boolean;
}

export interface PlanoPublic {
  id: number;
  nome: string;
  valor: number;
  dias_acesso: number;
  abas: string[];
  show_in_ranking?: boolean;
  sales_override_count?: number;
  /** Assistente-IA Carla disponível neste plano (efeito no card). */
  carla_ia?: boolean;
}

export interface PlanoPayload {
  nome: string;
  valor: number;
  dias_acesso: number;
  abas?: string[] | null;
  show_in_ranking: boolean;
  sales_override_count: number;
  carla_ia: boolean;
}

export type PagamentoStatus = 'pendente' | 'aprovado' | 'rejeitado';

export type PagamentoMetodo = 'pix' | 'cartao';

export interface Pagamento {
  id: number;
  plano_id: number | null;
  valor: number;
  status: PagamentoStatus;
  /** Como foi cobrado. Pix gera qr_code; cartao resolve na hora (sem QR). */
  metodo?: PagamentoMetodo;
  /** Numero de parcelas do cartao (Pix e sempre 1). */
  parcelas?: number;
  qr_code: string | null;
  qr_code_base64: string | null;
  created_at: string;
  paid_at: string | null;
}

export interface RegisterPendingResponse {
  requires_verification: true;
  email: string;
  expires_at: string;
  message?: string;
}

export interface AuthResponse {
  user: User;
  token: string;
}

export interface ImportedMoldPoint {
  altura_cm: number;
  largura_meia_cm: number;
}

export interface ImportedMoldData {
  nome_molde: string;
  modelo: string;
  quantidade_gomos: number;
  bainha_cm: number;
  pontos: ImportedMoldPoint[];
}

export interface MoldUserRef {
  id: number;
  name: string;
}

export interface MoldPoint {
  altura_cm: number;
  largura_meia_cm: number;
}

export interface MoldTacoPartitionData {
  id: string;
  tacosPorGomo: number;
  alturaTacoCm: number;
  tacosSubindo?: number;
  peso: number;
  cor: string;
  corDivisao: string;
}

export interface MoldPlotterConfig {
  section_colors: Record<'boca' | 'bojo' | 'bico', string>;
  section_ratios: { boca: number; bojo: number; bico: number };
  taco_configs: Record<'boca' | 'bojo' | 'bico', { partitions: MoldTacoPartitionData[] }>;
}

export interface SavedMoldWizardConfig {
  taqSettings: import('./lib/gomoWizardEngine').TaqueamentoSettings;
  coneHeights: number[];
  printByModules: boolean;
  rollWidthCm: number;
  joinAllowanceCm: number;
  printMode: import('./lib/gomoWizardEngine').PlotPrintMode;
  thumb?: {
    perimeter: number[];
    heightAcum: number[];
  };
  summary: {
    totalTacosPerGomo: number;
    totalTacosAllGomos: number;
    rowsCount: number;
    effectiveMouthCols: number;
    effectiveBellyCols: number;
    effectiveTipCols: number;
    larguraMaxGomoCm: number;
    alturaCheioCm: number;
    diametroBocaCm: number;
    totalLengthCm: number;
    piecesCount: number;
  };
}

export interface MoldSummary {
  id: number;
  nome: string;
  modelo: string;
  quantidade_gomos: number;
  bainha_cm: number;
  altura_total_cm: number;
  pontos_count: number;
  pontos: MoldPoint[];
  wizard_config?: SavedMoldWizardConfig | null;
  created_by: MoldUserRef;
  updated_by: MoldUserRef;
  created_at: string;
  updated_at: string;
  can_delete: boolean;
  can_edit: boolean;
  can_copy: boolean;
}

export interface MoldDetail extends MoldSummary {}

export interface MoldPayload {
  nome: string;
  modelo: string;
  quantidade_gomos: number;
  bainha_cm: number;
  pontos: MoldPoint[];
  wizard_config?: SavedMoldWizardConfig | null;
}

/** Modelo de referencia so pra preview 3D (aba "3D e Fotos") — separado dos
 * moldes de corte/plotagem, ver comentario em database/schema.sql. */
export interface Modelo3D {
  id: number;
  nome: string;
  quantidade_gomos: number;
  altura_total_cm: number;
  pontos: MoldPoint[];
  hidden: boolean;
  can_edit: boolean;
  can_delete: boolean;
  created_by: MoldUserRef;
  updated_by: MoldUserRef;
  created_at: string;
  updated_at: string;
}

export interface Modelo3DPayload {
  nome: string;
  quantidade_gomos: number;
  pontos: MoldPoint[];
}

export type RifaModoSorteio = 'caixa_federal' | 'sistema';
export type RifaModoTermino = 'data' | 'vender_tudo';
export type RifaFormaRecebimento = 'manual' | 'mercado_pago';
export type RifaStatus = 'ativa' | 'finalizada' | 'cancelada';
export type RifaCompradorStatus = 'aguardando_pagamento' | 'pago' | 'expirado' | 'cancelado';

export interface Rifa {
  id: number;
  nome: string;
  slug: string;
  descricao: string;
  fotos: Array<string | null>;
  valor_numero: number;
  quantidade_numeros: number;
  modo_sorteio: RifaModoSorteio;
  modo_termino: RifaModoTermino;
  data_termino: string | null;
  forma_recebimento: RifaFormaRecebimento;
  whatsapp_contato: string | null;
  chave_pix: string | null;
  status: RifaStatus;
  numero_sorteado: number | null;
  vencedor_nome: string | null;
  /** So vem preenchido pro dono (rotas autenticadas) — nunca no endpoint publico. */
  vencedor_whatsapp?: string | null;
  sorteado_em: string | null;
  disponiveis: number;
  reservados: number;
  vendidos: number;
  percentual_vendido: number;
  numeros_ocupados: number[];
  promocoes: RifaPromocao[];
  valor_arrecadado?: number;
  created_at: string;
  updated_at: string;
}

export type RifaPromocaoTipo = 'pacote' | 'faixa';

export interface RifaPromocao {
  id: number;
  tipo: RifaPromocaoTipo;
  quantidade: number;
  valor_total: number | null;
  valor_unidade: number | null;
  ativo: boolean;
}

export interface RifaComprador {
  id: number;
  rifa_id: number;
  nome: string;
  whatsapp: string;
  email: string | null;
  quantidade_numeros: number;
  valor_total: string | number;
  forma_pagamento: RifaFormaRecebimento;
  status: RifaCompradorStatus;
  mp_payment_id: string | null;
  expira_em: string | null;
  pago_em: string | null;
  created_at: string;
  updated_at: string;
}

export interface RifaCompradorDetail extends RifaComprador {
  numeros: number[];
}

export interface RifaDetail extends Rifa {
  compradores: RifaCompradorDetail[];
}

export interface RifaReservaResponse {
  comprador_id: number;
  numeros: number[];
  expira_em: string | null;
  whatsapp_contato: string | null;
  chave_pix: string | null;
}

/**
 * Um projeto = uma configuracao de plotter (cores, tacos, reparticoes,
 * proporcoes) salva pra um molde. Um molde pode ter varios projetos —
 * plotar de novo sempre cria um projeto novo, nunca sobrescreve um existente.
 */
export interface MoldProjectSummary {
  id: number;
  mold_id: number;
  project_number: number;
  /** Nome do molde + numero se nao for o 1o projeto desse molde (ex: "JZ10 (2)"). */
  display_nome: string;
  nome: string;
  modelo: string;
  quantidade_gomos: number;
  bainha_cm: number;
  altura_total_cm: number;
  pontos: MoldPoint[];
  plotter_config: MoldPlotterConfig;
  created_by: MoldUserRef;
  updated_by: MoldUserRef;
  created_at: string;
  updated_at: string;
  can_edit: boolean;
  can_delete: boolean;
}

/** Poligonos + linhas do molde (cm) + bounds do PNG — recorte/wrap/linhas na aba Criar. */
export interface MoldMaskData {
  export_min_x: number;
  export_min_y: number;
  export_w: number;
  export_h: number;
  content_min_x: number;
  content_max_x: number;
  content_min_y: number;
  content_max_y: number;
  paths: number[][][];
  /** Costuras entre gomos [[x,y],[x,y]] */
  seams?: number[][][];
  /** Estacoes horizontais do perfil */
  stations?: number[][][];
  /** Linhas de guia/grade */
  guides?: number[][][];
  /** Contorno da boca */
  mouth_edges?: number[][][];
  equator_y?: number | null;
  /** Silhueta continua precomputada */
  silhouette?: { left: number[][]; right: number[][] };
}

/** Cores das linhas desenhadas por cima da arte. */
export interface MoldLineColors {
  gomo: string;
  guide: string;
  equator: string;
  mouth: string;
  outline: string;
}

/** Estado serializado do Lek + canvas da aba Criar. */
export interface RiscadoProjectState {
  lek?: Record<string, unknown>;
  canvas?: {
    objects?: unknown[];
    bgColor?: string;
    showGrid?: boolean;
    line_colors?: MoldLineColors;
    show_mold_lines?: boolean;
  };
  snapshot_svg?: string;
  mold_image_png?: string;
  mold_image_filename?: string;
  mold_mask?: MoldMaskData | null;
  [key: string]: unknown;
}

/** Projeto do Plotter Riscado (Meus Projetos > Moldes Riscados). */
export interface RiscadoProject {
  id: number;
  nome: string;
  modelo_key: string;
  modelo_nome: string;
  altura_cm: number;
  quantidade_gomos: number;
  bainha_cm: number;
  state: RiscadoProjectState;
  created_by: MoldUserRef;
  updated_by: MoldUserRef;
  created_at: string;
  updated_at: string;
  can_edit: boolean;
  can_delete: boolean;
}

export interface RiscadoProjectPayload {
  nome: string;
  modelo_key: string;
  modelo_nome: string;
  altura_cm: number;
  quantidade_gomos: number;
  bainha_cm: number;
  state: RiscadoProjectState;
}

/** Estado serializado da grade de Lanternagem de Bojo — nao e imagem, e o
 * arquivo editavel que reabre na mesma tela pra continuar o desenho. */
export interface LanternaProjectState {
  colors: string[];
  gridWidth: number;
  gridHeight: number;
  gridGomos: number;
  gridLanternasPorGomo: number;
  gridLanternasSubindo: number;
  /** Distancia vertical real (cm) entre uma lanterna e outra subindo/descendo (ex: 30 cm), usada em escala real no 3D. */
  distanciaVerticalCm?: number;
  bolinha?: boolean;
  showFineGrid?: boolean;
  fineGridColor?: string;
  showGomoLines?: boolean;
  gomoLineColor?: string;
  showDivisaoLines?: boolean;
  divisaoCount?: number;
  divisaoLineColor?: string;
  showNumbers?: boolean;
  [key: string]: unknown;
}

/** Projeto de Lanternagem de Bojo (Meus Projetos > Lanternagem de Bojo). */
export interface LanternaProject {
  id: number;
  nome: string;
  gomos: number;
  lanternas_por_gomo: number;
  lanternas_subindo: number;
  state: LanternaProjectState;
  created_by: MoldUserRef;
  updated_by: MoldUserRef;
  created_at: string;
  updated_at: string;
  can_edit: boolean;
  can_delete: boolean;
}

export interface LanternaProjectPayload {
  nome: string;
  gomos: number;
  lanternas_por_gomo: number;
  lanternas_subindo: number;
  state: LanternaProjectState;
}

export interface BandeiraColorEntry {
  hex: string;
  name: string;
  count: number;
}

/** [cor, quantas vezes seguidas] — grade comprimida (RLE), linha a linha. */
export type BandeiraGridRun = [string, number];

export interface BandeiraSummary {
  id: number;
  nome: string;
  largura_cm: number;
  altura_cm: number;
  largura_px: number;
  altura_px: number;
  grid_runs: BandeiraGridRun[];
  color_table: BandeiraColorEntry[];
  created_by: MoldUserRef;
  updated_by: MoldUserRef;
  created_at: string;
  updated_at: string;
  can_edit: boolean;
  can_delete: boolean;
}

export interface BandeiraPayload {
  nome: string;
  largura_cm: number;
  altura_cm: number;
  largura_px: number;
  altura_px: number;
  grid_runs: BandeiraGridRun[];
  color_table: BandeiraColorEntry[];
}

export interface CupomPlanoRegra {
  plano_id: number;
  percentual: number;
}

export interface Cupom {
  id: number;
  codigo: string;
  nome: string;
  percentual: number;
  valido_ate: string | null;
  ativo: boolean;
  is_campanha: boolean;
  /** true = vale pra todos os planos; false = só pros planos em `planos`. */
  aplica_todos: boolean;
  planos: CupomPlanoRegra[];
  /** Quantas vezes o cupom já foi usado. */
  usos: number;
  /** Limite total de usos (null = ilimitado). */
  max_usos: number | null;
  created_at?: string | null;
}

export interface CupomPayload {
  codigo: string;
  nome: string;
  percentual: number;
  valido_ate: string;
  ativo: boolean;
  /** Limite total de usos (null/0 = ilimitado). */
  max_usos: number | null;
  /** Vazio = todos os planos. Com itens = só esses planos (% por plano). */
  planos: CupomPlanoRegra[];
}

/** Resultado da validacao de cupom no checkout (preview do desconto). */
export interface CupomValidacao {
  codigo: string;
  percentual: number;
  desconto: number;
  valor_original: number;
  valor_final: number;
}

// ===== Solicitação de molde sob encomenda (página pública) =====
export interface SolicitacaoConfigPublic {
  valor_metro: number;
  video_url: string | null;
  whatsapp?: string | null;
  mp_public_key?: string | null;
  /** false = admin desligou a página de solicitação de molde. */
  ativo?: boolean;
  /** Só true em ambiente local: habilita o botão de simular pagamento. */
  dev_mode?: boolean;
}

export type SolicitacaoStatus = 'aguardando_pagamento' | 'pago' | 'entregue';

export interface SolicitacaoPedido {
  id: number;
  modelo_key: string | null;
  categoria: string | null;
  modelo_nome: string;
  tamanho_cm: number;
  gomos: number;
  bainha_cm: number;
  valor: number;
  email: string;
  status: SolicitacaoStatus;
  public_token: string;
  chave_unica: string | null;
  qr_code: string | null;
  qr_code_base64: string | null;
  created_at?: string | null;
  paid_at?: string | null;
  entregue_at?: string | null;
  taco_config_json?: {
    tipo: 'unico' | 'progressivo';
    tamanho_unico: number;
    partes: Array<{ tacosPorGomo: number; tacosSubindo: number; tamanhoTaco?: number }>;
    print_settings?: {
      formato?: 'plotter' | 'a4' | 'a3';
      roll_width_cm?: number;
      print_mode?: 'economy' | 'whole';
      join_allowance_cm?: number;
      incluir_fatiados?: boolean;
    };
  } | null;
}

export interface AdminSolicitacaoConfig {
  valor_metro: number;
  video_url: string | null;
  ativo?: boolean;
}

export interface SolicitacaoPedidoAdminRow {
  id: number;
  modelo_nome: string;
  tamanho_cm: number;
  gomos: number;
  bainha_cm: number;
  valor: number;
  email: string;
  status: SolicitacaoStatus;
  chave_unica: string | null;
  created_at: string | null;
  paid_at: string | null;
}

/** Consulta de chave pelo admin: mostra se o molde foi entregue e qual é. */
export interface SolicitacaoChaveConsulta {
  chave: string;
  status: SolicitacaoStatus;
  entregue: boolean;
  modelo_nome: string;
  categoria: string | null;
  tamanho_cm: number;
  gomos: number;
  bainha_cm: number;
  valor: number;
  email: string;
  created_at?: string | null;
  paid_at?: string | null;
  entregue_at?: string | null;
}

export type ComunicadoAudienceType =
  | 'all'
  | 'expired'
  | 'expiring_soon'
  | 'never_bought'
  | 'expired_or_pending'
  | 'selected';

export interface ComunicadoCouponPlanPrice {
  plano_id: number;
  nome: string;
  dias_acesso: number;
  valor_original: number;
  percentual: number;
  valor_final: number;
  economia: number;
}

export interface Comunicado {
  id: number;
  titulo: string;
  conteudo: string;
  created_at: string;
  total_views?: number;
  audience_type?: ComunicadoAudienceType;
  show_popup?: boolean;
  send_email?: boolean;
  cupom_codigo?: string | null;
  cupom_percentual?: number | null;
  cupom_valido_ate?: string | null;
  cupom_precos?: ComunicadoCouponPlanPrice[];
  target_count?: number;
}

export interface ComunicadoAudienceCounts {
  all: number;
  expired: number;
  expired_all?: number;
  expiring_soon: number;
  never_bought?: number;
  expired_or_pending: number;
  expiring_days: number;
  expired_min_days?: number;
  expired_max_days?: number;
  invalid_emails_count: number;
}

export interface ComunicadoCreatePayload {
  titulo: string;
  conteudo: string;
  audience_type: ComunicadoAudienceType;
  expiring_days?: number;
  expired_min_days?: number;
  expired_max_days?: number;
  send_email: boolean;
  show_popup: boolean;
  exclude_invalid_emails?: boolean;
  emails?: string[];
  coupon_mode?: 'none' | 'existing' | 'quick';
  coupon_id?: number | null;
  coupon_percentual?: number | null;
  coupon_codigo?: string | null;
  coupon_valid_days?: number | null;
  coupon_nome?: string | null;
}

export interface GmailImapConfigPublic {
  configured: boolean;
  source: 'settings' | 'env' | 'none';
  email: string | null;
  host: string;
  port: number;
  last_sync_at: string | null;
}

export interface EmailBounceItem {
  bounce_id: number;
  user_id: number;
  name: string;
  email: string;
  status: string;
  email_verified: boolean;
  approved_payments: number;
  total_paid: number;
  user_created_at: string | null;
  last_activity: string | null;
  bounce_type: 'inexistente' | 'dominio_invalido' | 'erro_entrega';
  reason: string;
  smtp_code: string | null;
  source: 'gmail_imap' | 'dns_check' | 'smtp_send';
  gmail_subject: string | null;
  bounced_at: string | null;
  ignored: boolean;
}

export interface EmailBounceListData {
  config: GmailImapConfigPublic;
  summary: {
    total_active: number;
    total_all: number;
    unverified_count: number;
    never_paid_count: number;
    paid_warning_count: number;
  };
  items: EmailBounceItem[];
}

export interface EmailBounceSyncResult {
  mailbox: string;
  messages_scanned: number;
  bounces_found_in_gmail: number;
  matched_users_from_gmail: number;
  dns_invalid_detected: number;
  list: EmailBounceListData;
}

export type AutoDispatchTriggerType = 'before_expiry' | 'after_expiry' | 'never_subscribed';

export interface AutoDispatchRule {
  id: number;
  name: string;
  trigger_type: AutoDispatchTriggerType;
  days_offset: number;
  days_max: number | null;
  enabled: boolean;
  send_email: boolean;
  show_popup: boolean;
  titulo: string;
  conteudo: string;
  coupon_enabled: boolean;
  coupon_percentual: number | null;
  coupon_codigo: string | null;
  coupon_valid_days: number | null;
  last_run_at: string | null;
  total_sent: number;
  pending_now: number;
}

export interface AutoDispatchRulePayload {
  name: string;
  trigger_type: AutoDispatchTriggerType;
  days_offset: number;
  days_max: number | null;
  enabled: boolean;
  send_email: boolean;
  show_popup: boolean;
  titulo: string;
  conteudo: string;
  coupon_enabled: boolean;
  coupon_percentual: number | null;
  coupon_codigo: string | null;
  coupon_valid_days: number | null;
}

export interface AutoDispatchLogItem {
  id: number;
  rule_id: number;
  rule_name: string;
  user_id: number;
  user_name: string;
  user_email: string;
  email_sent: boolean;
  popup_created: boolean;
  cupom_codigo: string | null;
  sent_at: string;
}

export interface AutoDispatchOverview {
  rules: AutoDispatchRule[];
  recent_logs: AutoDispatchLogItem[];
}

export interface AutoDispatchRunResult {
  rule_id: number;
  rule_name: string;
  matched: number;
  remaining?: number;
  emails_sent: number;
  emails_failed: number;
  popups_scheduled: number;
  cupom_codigo: string | null;
}

export type SupportTicketCategory =
  | 'ajuda_configuracao'
  | 'sugestao'
  | 'melhoria'
  | 'duvida_ferramenta'
  | 'problema_tecnico'
  | 'pagamento_plano'
  | 'outro';

export type SupportTicketStatus = 'na_fila' | 'em_andamento' | 'concluido';

export interface SupportTicketMessage {
  id: number;
  ticket_id: number;
  sender_role: 'user' | 'admin';
  sender_name: string;
  message: string;
  created_at: string;
}

export interface SupportTicketSummary {
  id: number;
  user_id: number;
  user_name?: string | null;
  user_email?: string | null;
  user_plano_nome?: string | null;
  categoria: SupportTicketCategory;
  categoria_label: string;
  assunto: string;
  status: SupportTicketStatus;
  queue_position: number | null;
  unread_for_admin: boolean;
  unread_for_user: boolean;
  messages_count: number | null;
  last_message_preview: string | null;
  last_sender_role: 'user' | 'admin' | null;
  last_message_at: string | null;
  closed_at: string | null;
  created_at: string | null;
}

export interface SupportTicketDetail extends SupportTicketSummary {
  messages: SupportTicketMessage[];
}

export interface AdminSupportTicketsData {
  summary: {
    total: number;
    na_fila: number;
    em_andamento: number;
    concluido: number;
    nao_lidos: number;
  };
  items: SupportTicketSummary[];
}

export interface NotificacaoDados {
  cliente_nome?: string;
  cliente_email?: string;
  plano_nome?: string;
  valor?: number;
  metodo?: string;
  metodo_label?: string;
  pagamento_id?: number;
  // Campos de alertas do ALISSON SECURITY SHIELD
  event_uid?: string;
  event_id?: number;
  incident_id?: number | null;
  category?: string;
  ip_address?: string;
  location?: string;
  device?: string;
  route?: string;
  http_method?: string;
  risk_score?: number;
  risk_level?: SecurityRiskLevel;
  action_taken?: string;
  show_popup?: boolean;
}

export interface Notificacao {
  id: number;
  tipo: string;
  titulo: string;
  mensagem: string;
  dados: NotificacaoDados | null;
  lida: boolean;
  created_at: string;
}

export interface AdminDashboardResumo {
  planos_mes: number;
  planos_total: number;
  planos_qtd_mes: number;
  planos_qtd_total: number;
  creditos_mes: number;
  creditos_total: number;
  creditos_pacotes_total: number;
  creditos_unidades_total: number;
  moldes_mes: number;
  moldes_total: number;
  moldes_qtd_mes: number;
  moldes_qtd_total: number;
  loja_mes: number;
  loja_total: number;
  loja_qtd_total: number;
  prestadores_mes?: number;
  prestadores_total?: number;
  prestadores_qtd_total?: number;
  faturamento_mes: number;
  faturamento_total: number;
  clientes_total: number;
  clientes_ativos: number;
  clientes_comprando: number;
  clientes_nao_comprando: number;
  uso_sistema?: AdminDashboardUsageTotals;
}

export interface AdminDashboardBuyer {
  user_id: number | null;
  name: string;
  email: string;
  cadastrado: boolean;
  status: string;
  plano_nome: string | null;
  logo_credits: number;
  planos_valor: number;
  creditos_valor: number;
  moldes_valor: number;
  loja_valor: number;
  total_gasto: number;
  total_compras: number;
  ultima_compra_at: string | null;
  tipos: string[];
  dispatch_info?: UserDispatchInfo | null;
  usage_stats?: UserUsageStats | null;
}

export interface AdminDashboardNonBuyer {
  user_id: number;
  name: string;
  email: string;
  status: string;
  email_verified: boolean;
  has_pending_payment: boolean;
  is_online: boolean;
  plano_nome: string | null;
  access_expires_at: string | null;
  created_at: string | null;
  last_activity: string | null;
  dispatch_info?: UserDispatchInfo | null;
  usage_stats?: UserUsageStats | null;
}

export interface AdminDashboardData {
  resumo: AdminDashboardResumo;
  comprando: AdminDashboardBuyer[];
  nao_comprando: AdminDashboardNonBuyer[];
}

export type ServiceProviderType =
  | 'projeto_taqueado'
  | 'projeto_riscado'
  | 'impressao_molde_taqueado'
  | 'impressao_molde_riscado';

export interface ServiceProviderProfile {
  id: number;
  user_id: number;
  user_name?: string | null;
  nome: string;
  email: string;
  whatsapp: string;
  whatsapp_digits: string;
  cidade_uf: string | null;
  descricao: string | null;
  valor_base: number;
  servicos: ServiceProviderType[];
  status: 'pending_payment' | 'active' | 'expired' | 'inactive';
  is_active_monthly: boolean;
  monthly_expires_at: string | null;
  created_at: string | null;
}

export interface ServiceProviderPayment {
  id: number;
  provider_id: number;
  valor: number;
  dias_acesso: number;
  metodo: string;
  status: string;
  qr_code: string | null;
  qr_code_base64: string | null;
  paid_at: string | null;
  created_at: string | null;
}

export interface ServiceProviderConfig {
  valor_mensal: number;
  dias_ciclo: number;
  mp_public_key: string | null;
  dev_mode: boolean;
}

export type AffiliateCommissionType = 'percent' | 'fixed';

export interface AffiliateConfig {
  commission_type: AffiliateCommissionType;
  commission_value: number;
  min_withdrawal: number;
}

export interface AffiliateReferral {
  id: number;
  name: string;
  email_masked: string;
  status: string;
  plano_ativado: boolean;
  plano_nome: string | null;
  plano_valor: number | null;
  commission_amount: number;
  created_at: string;
  activated_at: string | null;
}

export interface AffiliateWithdrawal {
  id: number;
  amount: number;
  pix_type: string | null;
  pix_key: string;
  holder_name: string;
  whatsapp?: string | null;
  receipt_data?: string | null;
  status: 'pending' | 'paid' | 'rejected';
  admin_note: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface AffiliateMeData {
  config: AffiliateConfig;
  profile: {
    affiliate_code: string;
    referral_link: string;
    affiliate_registered_at: string | null;
    pix_type: string;
    pix_key: string;
    holder_name: string;
    holder_document: string;
    whatsapp: string;
    stats: {
      total_referrals: number;
      activated_referrals: number;
      total_earned: number;
      total_pending: number;
      total_paid: number;
      available_balance: number;
    };
  };
  referrals: AffiliateReferral[];
  withdrawals: AffiliateWithdrawal[];
}

export interface AdminAffiliateRow {
  user_id: number;
  name: string;
  email: string;
  affiliate_code: string;
  affiliate_registered_at: string | null;
  pix_type: string | null;
  pix_key: string | null;
  holder_name: string | null;
  holder_document: string | null;
  whatsapp: string | null;
  total_referrals: number;
  activated_referrals: number;
  total_earned: number;
  total_pending: number;
  total_paid: number;
  available_balance: number;
}

export interface AdminAffiliateWithdrawal {
  id: number;
  affiliate_user_id: number;
  affiliate_name: string;
  affiliate_email: string;
  affiliate_whatsapp: string | null;
  amount: number;
  pix_type: string | null;
  pix_key: string;
  holder_name: string;
  holder_document: string | null;
  receipt_data?: string | null;
  status: 'pending' | 'paid' | 'rejected';
  admin_note: string | null;
  paid_at: string | null;
  created_at: string;
}

export interface AdminAffiliateCommission {
  id: number;
  affiliate_user_id: number;
  affiliate_name: string;
  referred_user_id: number;
  referred_name: string;
  referred_email: string;
  plano_nome: string;
  plano_valor: number;
  commission_type: AffiliateCommissionType;
  commission_rate: number;
  commission_amount: number;
  created_at: string;
}

export interface AdminAffiliateOverview {
  config: AffiliateConfig;
  summary: {
    total_affiliates: number;
    total_referrals: number;
    total_activated: number;
    total_commissions: number;
    total_pending_withdrawals: number;
    total_paid_withdrawals: number;
  };
  affiliates: AdminAffiliateRow[];
  withdrawals: AdminAffiliateWithdrawal[];
  commissions: AdminAffiliateCommission[];
}

export type GaiolaPratoTipo = 'prato' | 'gaiola' | 'biscoito' | 'pipa';

export type PipaModelType = 'pipa' | 'raia' | 'peixinho';
export type VaretaMaterial = 'bambu' | 'fibra';

export interface PipaRodSpec {
  material: VaretaMaterial;
  thicknessMm: number;
  lengthCm: number;
}

export interface PipaTaqueadoConfig {
  cols: number;
  rows: number;
  cells: string[];
  mirrorSymmetry: boolean;
  showGrid: boolean;
  showNumbers: boolean;
  keepBicoSolid: boolean;
  bicoColor: string;
}

export interface PipaArtworkOverlay {
  sourceUrl: string;
  originalDataUrl: string;
  displayDataUrl: string;
  styleMode: 'original' | 'vector_color' | 'vector_linear';
  colorCount: number;
  showContours: boolean;
  outlineWidth: number;
  scale: number;
  offsetX: number;
  offsetY: number;
  rotationDeg: number;
  opacity: number;
  palette: string[];
  aspectRatio?: number;
  vectorPaths?: Array<{ points: Array<[number, number]>; closed: boolean }>;
}

export interface PipaConfig {
  modelType: PipaModelType;
  presetId: string;
  centralRod: PipaRodSpec;
  topRod: PipaRodSpec;
  topSpanCm: number;
  topCurveCm: number;
  bicoCm: number;
  bottomRod: PipaRodSpec;
  bottomSpanCm: number;
  bottomCurveCm: number;
  caixaCm: number;
  tailCurveCm: number;
  artMode: 'geometric' | 'taqueado';
  mirrorSymmetry: boolean;
  strokes: GaiolaPratoStroke[];
  fills: GaiolaPratoFill[];
  taqueado: PipaTaqueadoConfig;
  artworkOverlay?: PipaArtworkOverlay | null;
  baseColor: string;
  strokeColor: string;
  strokeWidth: number;
  bainhaCm: number;
  tacoSeamCm?: number;
  paperOnlyBelowTopRod?: boolean;
  showRodsInPreview: boolean;
  showRabiolaPreview: boolean;
  paperSheetSize?: '50x50' | '70x50';
}

export interface TaqueadoSurfaceGrid {
  repeats: number;
  tacosPorRep: number;
  tacosAltura: number;
  cells: string[];
  showGrid?: boolean;
  showNumbers?: boolean;
  mirrorRepeats?: boolean;
  mirrorWithinRep?: boolean;
  cutoutEmpty?: boolean;
}

export type BiscoitoLateralModelType =
  | 'reto'
  | 'faixa_arte_3d'
  | 'estrela_3d'
  | 'coroa_3d'
  | 'arcos_3d'
  | 'medalhao_3d'
  | 'chamas_3d'
  | 'livre_recorte';

export interface SurfaceUrlOverlayConfig {
  /** Apenas a URL externa da imagem (nenhum base64 e salvo no banco). */
  sourceUrl: string;
  styleMode: 'original' | 'vector_color' | 'vector_linear';
  colorCount: number;
  showContours: boolean;
  outlineWidth: number;
  removeWhiteBg?: boolean;
  bgTolerance?: number;
  /** Ordem da camada: na frente de todos os tracos/desenhos ou no fundo (atras dos tracos). */
  layerOrder?: 'front' | 'back';
  /** Contorno externo ao redor do recorte da imagem (estilo adesivo/borda). */
  contourEnabled?: boolean;
  contourColor?: string;
  contourWidth?: number;
  /** Corte das bordas da imagem em fracoes [0..0.45]. */
  crop?: {
    top: number;
    right: number;
    bottom: number;
    left: number;
  };
  scale: number;
  /** Multiplicadores independentes de largura/altura (1 = proporcional). */
  scaleX?: number;
  scaleY?: number;
  /** 'free' mantem proporcao base; 'fill' preenche 100% da largura e altura da faixa/superficie. */
  fitMode?: 'free' | 'fill';
  offsetX: number;
  offsetY: number;
  rotationDeg: number;
  aspectRatio?: number;
}

export interface BiscoitoCestoConfig {
  diametroBocaCm: number;
  diametroBiscoitoCm: number;
  alturaBiscoitoCm: number;
  biscoitoRepeats: number;
  biscoitoBaseColor: string;
  biscoitoTopBaseColor?: string;
  biscoitoVisible?: boolean;
  biscoitoShape?: 'round' | 'polygon';
  biscoitoSides?: number;
  /** Modelo 3D recortado da lateral do biscoito (ex: Estrela 3D saindo da faixa). */
  biscoitoLateralModel?: BiscoitoLateralModelType;
  biscoitoProtrudeRatio?: number;
  topArtMode?: 'geometric' | 'taqueado';
  sideArtMode?: 'geometric' | 'taqueado';
  cestoArtMode?: 'geometric' | 'taqueado';
  topTaqueado?: TaqueadoSurfaceGrid;
  sideTaqueado?: TaqueadoSurfaceGrid;
  cestoTaqueado?: TaqueadoSurfaceGrid;
  cestoEnabled: boolean;
  cestoShape?: 'round' | 'polygon' | 'pointed' | 'custom';
  cestoSides?: number;
  cestoPontaCm?: number;
  cestoTopDiametroCm: number;
  cestoBottomDiametroCm: number;
  cestoAlturaCm: number;
  cestoGapCm: number;
  cestoRepeats: number;
  cestoBaseColor: string;
  cestoStrokes: GaiolaPratoStroke[];
  cestoFills: GaiolaPratoFill[];
}

export type GaiolaPratoTool =
  | 'line'
  | 'rect'
  | 'curve'
  | 'circle'
  | 'half_circle'
  | 'dot'
  | 'freehand'
  | 'bucket'
  | 'erase';

export interface GaiolaPratoStroke {
  id: string;
  tool: Exclude<GaiolaPratoTool, 'bucket' | 'erase'>;
  /** Coordenadas normalizadas: [-1..1] para Prato/Chapéu (polar), [0..1] para Lado da Gaiola. */
  points: Array<[number, number]>;
  color: string;
  width: number;
  /** Em modo polar, replica automaticamente nos N lados do polígono. */
  radialSymmetry?: boolean;
  /** Em modo polar, espelha também dentro do setor (efeito leque). */
  mirrorSector?: boolean;
  /** Em modo quadrado (lado da gaiola), espelha H/V. */
  mirrorH?: boolean;
  mirrorV?: boolean;
  /** Raio normalizado para bolinha/círculo rápido. */
  radius?: number;
  /** Inverte o arco do meio-círculo. */
  flip?: boolean;
  /** Estilo do traço: sólido, tracejado ou pontilhado. */
  lineStyle?: 'solid' | 'dashed' | 'dotted';
}

export interface GaiolaPratoFill {
  id: string;
  point: [number, number];
  color: string;
  radialSymmetry?: boolean;
  mirrorSector?: boolean;
  mirrorH?: boolean;
  mirrorV?: boolean;
}

export interface GaiolaPratoTaqueadoConfig {
  pratoArtMode?: 'geometric' | 'taqueado';
  sideArtMode?: 'geometric' | 'taqueado';
  hatArtMode?: 'geometric' | 'taqueado';
  pratoTaqueado?: TaqueadoSurfaceGrid;
  sideTaqueado?: TaqueadoSurfaceGrid;
  hatTaqueado?: TaqueadoSurfaceGrid;
}

export interface GaiolaPratoState {
  version: 1;
  tipo: GaiolaPratoTipo;
  sides: number;
  baseColor: string;
  strokeColor: string;
  strokeWidth: number;
  vectorOnly: boolean;
  showStructuralGrid: boolean;
  bainhaCm?: number;
  /** Medidas em escala real (cm). */
  pratoDiametroCm: number;
  pratoBordaRatio: number;
  pratoAlturaCm: number;
  gaiolaLarguraCm: number;
  gaiolaAlturaCm: number;
  gaiolaDivisoes: number;
  chapeuAlturaCm: number;
  /** Desenho do Prato ([-1..1] radial: centro = dentro, anel externo = por fora/em volta). */
  pratoStrokes: GaiolaPratoStroke[];
  pratoFills: GaiolaPratoFill[];
  /** Desenho lateral da Gaiola ([0..1] x [0..1], replicado em cada um dos N lados). */
  sideStrokes: GaiolaPratoStroke[];
  sideFills: GaiolaPratoFill[];
  /** Desenho do Chapéu da 1ª Gaiola (círculo [-1..1] dividido em N fatias). */
  hatStrokes: GaiolaPratoStroke[];
  hatFills: GaiolaPratoFill[];
  /** Configuração extra quando tipo === 'biscoito' (Biscoito + Cesto em copo). */
  biscoitoConfig?: BiscoitoCestoConfig;
  /** Configuração de Projeto Taqueado (tacos montados) para Prato, Lateral e Chapéu da Gaiola. */
  taqueadoConfig?: GaiolaPratoTaqueadoConfig;
  /** Imagens externas vetorizadas por URL (leves: apenas a URL + posição/estilo sao salvos). */
  surfaceOverlays?: Partial<Record<'prato' | 'gaiola_side' | 'gaiola_hat' | 'cesto_cup', SurfaceUrlOverlayConfig>>;
  /** Configuração completa da aba Arte Artes e Pipa (Pipa, Raia, Peixinho). */
  pipaConfig?: PipaConfig;
}

export interface GaiolaPratoProject {
  id: number;
  nome: string;
  tipo: GaiolaPratoTipo;
  lados: number;
  largura_cm: number;
  altura_cm: number;
  state: GaiolaPratoState;
  created_by: { id: number; name: string };
  updated_by: { id: number; name: string };
  created_at: string;
  updated_at: string;
  can_edit?: boolean;
  can_delete?: boolean;
}

export interface GaiolaPratoProjectPayload {
  nome: string;
  tipo: GaiolaPratoTipo;
  lados: number;
  largura_cm: number;
  altura_cm: number;
  state: GaiolaPratoState;
}

export interface ClientComunicadoItem extends Comunicado {
  is_read: boolean;
  read_at: string | null;
}

export interface AdminStorageFileItem {
  path: string;
  url: string;
  name: string;
  folder: string;
  ext: string;
  is_image: boolean;
  size_bytes: number;
  modified_at: string;
  age_days: number;
  is_orphan: boolean;
  owner_id: number | null;
  owner_name: string | null;
  owner_email: string | null;
  source_type: string | null;
  source_label: string | null;
}

export interface AdminStorageUserLogoItem {
  id: number;
  owner_name: string;
  owner_email: string;
  account_status: string;
  is_expired: boolean;
  size_bytes: number;
  updated_at: string;
  preview_data: string;
}

export interface AdminStorageDbProjectItem {
  key: string;
  kind: 'riscado' | 'gaiola_prato' | 'bandeira' | 'lanterna';
  kind_label: string;
  id: number;
  nome: string;
  owner_id: number | null;
  owner_name: string;
  owner_email: string;
  size_bytes: number;
  updated_at: string;
}

export interface AdminStorageFolderSummary {
  folder: string;
  count: number;
  size_bytes: number;
  orphan_count: number;
}

export interface AdminStorageDbTableStat {
  key: string;
  label: string;
  count: number;
  size_bytes: number;
}

export interface AdminStorageOverview {
  scope: {
    uploads_dir: string;
    logs_dir: string;
    database_name: string;
  };
  disk: {
    total_bytes: number;
    free_bytes: number;
    used_bytes: number;
    used_pct: number;
  };
  uploads: {
    total_files: number;
    total_bytes: number;
    orphan_count: number;
    orphan_bytes: number;
    folders: AdminStorageFolderSummary[];
    files: AdminStorageFileItem[];
  };
  logs: {
    count: number;
    size_bytes: number;
  };
  database: {
    expired_qr_count: number;
    expired_qr_bytes: number;
    inactive_logos_count: number;
    inactive_logos_bytes: number;
    tables: AdminStorageDbTableStat[];
    user_logos: AdminStorageUserLogoItem[];
    projects: AdminStorageDbProjectItem[];
  };
}

export interface PublicSystemReview {
  id: number;
  display_name: string;
  cidade_uf: string | null;
  rating: number;
  comment: string;
  created_at: string;
}

export interface PublicSystemReviewsData {
  reviews: PublicSystemReview[];
  stats: {
    total_reviews: number;
    total_approved: number;
    average_rating: number;
  };
}

export interface UserSystemReview {
  id: number;
  user_id: number;
  display_name: string;
  cidade_uf: string | null;
  rating: number;
  comment: string;
  show_on_landing: boolean;
  created_at: string;
  updated_at: string;
}

export interface AdminSystemReview extends UserSystemReview {
  user_name: string;
  user_email: string;
  plano_nome: string | null;
}

export interface AdminSystemReviewsData {
  reviews: AdminSystemReview[];
  stats: {
    total: number;
    approved: number;
    pending: number;
    average_rating: number;
  };
}

// ==================== ALISSON SECURITY SHIELD ====================

export type SecurityRiskLevel = 'low' | 'moderate' | 'high' | 'critical';
export type SecurityEnforcementMode = 'monitor' | 'balanced' | 'strict';
export type SecurityIncidentStatus = 'open' | 'investigating' | 'resolved' | 'false_positive';

export interface SecurityEventItem {
  id: number;
  event_uid: string;
  ip_address: string;
  country: string | null;
  region: string | null;
  city: string | null;
  isp: string | null;
  asn: string | null;
  is_vpn_proxy: boolean;
  browser: string | null;
  os: string | null;
  device_category: string | null;
  user_agent: string | null;
  device_fingerprint_hash: string | null;
  user_id: number | null;
  user_name: string | null;
  user_email: string | null;
  route: string;
  http_method: string;
  request_count: number;
  response_code: number;
  category: string;
  title: string;
  evidence: Record<string, unknown> | null;
  risk_score: number;
  risk_level: SecurityRiskLevel;
  action_taken: string;
  is_false_positive: boolean;
  created_at: string;
}

export interface SecurityRuleItem {
  id: number;
  code: string;
  name: string;
  category: string;
  enabled: boolean;
  mode: 'monitor' | 'block' | 'challenge';
  risk_weight: number;
  threshold_count: number;
  window_seconds: number;
  block_minutes: number;
  description: string | null;
}

export interface SecurityIncidentItem {
  id: number;
  incident_uid: string;
  title: string;
  category: string;
  severity: SecurityRiskLevel;
  status: SecurityIncidentStatus;
  ip_address: string | null;
  user_id: number | null;
  user_email: string | null;
  events_count: number;
  max_risk_score: number;
  summary: string | null;
  resolution_note: string | null;
  first_seen_at: string;
  last_seen_at: string;
  resolved_at: string | null;
}

export interface SecurityIpBlockItem {
  id: number;
  ip_address: string;
  list_type: 'block' | 'allow';
  reason: string;
  is_permanent: boolean | number;
  expires_at: string | null;
  created_by: number | null;
  created_by_name?: string | null;
  unblocked_at: string | null;
  created_at: string;
}

export interface SecuritySessionItem {
  id: number;
  token_hash_prefix: string;
  user_id: number;
  user_name: string;
  user_email: string;
  user_role: string;
  ip_address: string;
  browser: string | null;
  os: string | null;
  device_category: string | null;
  risk_score: number;
  revoked_at: string | null;
  last_seen_at: string;
  created_at: string;
}

export interface SecurityHoneypotItem {
  id: number;
  slug: string;
  path_pattern: string;
  resource_type: string;
  enabled: boolean | number;
  hit_count: number;
  last_hit_at: string | null;
  description: string | null;
}

export interface SecurityAuditLogItem {
  id: number;
  admin_user_id: number;
  admin_name: string;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details_json: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface SecuritySettingsData {
  shield_enabled: boolean;
  enforcement_mode: SecurityEnforcementMode;
  alert_min_level?: SecurityRiskLevel;
  alert_min_risk: SecurityRiskLevel;
  notify_panel: boolean;
  notify_popup: boolean;
  notify_push: boolean;
  notify_email: boolean;
  notify_email_to: string | null;
  notify_whatsapp_webhook: string | null;
  alert_group_window_sec: number;
  retention_days: number;
  download_limit_per_hour: number;
  api_rate_limit_per_min: number;
  admin_2fa_enabled: boolean;
  has_2fa_secret: boolean;
  user_warning_enabled: boolean;
  user_warning_max_strikes: number;
  user_warning_auto_block: boolean;
}

export interface SecurityUserWarning {
  id: number;
  user_id: number | null;
  ip_address: string;
  strike_number: number;
  max_strikes: number;
  category: string;
  event_uid: string;
  title: string;
  message: string;
  blocked_account: boolean;
  appeal_message?: string | null;
  appeal_status?: 'none' | 'pending' | 'approved' | 'rejected';
  appeal_submitted_at?: string | null;
  acknowledged_at: string | null;
  created_at: string;
  admin_contact?: {
    whatsapp?: string | null;
    instagram?: string | null;
    telegram?: string | null;
    email?: string | null;
  };
  user_name?: string | null;
  user_email?: string | null;
  user_status?: string | null;
}

export interface SecurityAuditCheck {
  id?: string;
  code?: string;
  title: string;
  status: 'ok' | 'warning' | 'info' | 'critical';
  severity?: string;
  detail: string;
}

export interface SecurityOpenSourceTool {
  name: string;
  license: string;
  recommendation: string;
  footprint?: string;
  resource_impact?: string;
  status?: string;
  notes?: string;
  reason?: string;
}

export interface SecurityAuditReport {
  generated_at?: string;
  checks: SecurityAuditCheck[];
  opensource_analysis?: SecurityOpenSourceTool[];
  open_source_tools?: SecurityOpenSourceTool[];
}

export interface SecurityOverviewData {
  kpis: {
    total_events: number;
    events_24h: number;
    invasion_attempts: number;
    blocked_requests: number;
    blocked_ips: number;
    accounts_investigating: number;
    critical_events: number;
    high_events: number;
    open_incidents: number;
    honeypot_hits: number;
  };
  timeline: Array<{ day: string; total: number; high_crit: number; blocked: number }>;
  by_risk: Record<SecurityRiskLevel, number>;
  by_category: Array<{ category: string; count: number; max_risk: number }>;
  geo_stats: Array<{
    country: string;
    region: string;
    city: string;
    events: number;
    unique_ips: number;
    max_risk: number;
  }>;
  top_routes: Array<{ route: string; http_method: string; hits: number; max_risk: number }>;
  top_downloaders: Array<{
    user_id: number;
    name: string;
    email: string;
    total_actions: number;
    last_hour: number;
  }>;
  recent_critical: SecurityEventItem[];
  settings: SecuritySettingsData;
  audit_report: SecurityAuditReport;
}

export interface SecurityAiResponse {
  answer: string;
  engine: string;
  generated_at: string;
}
