<?php

declare(strict_types=1);

use App\Core\Request;
use App\Core\Response;
use App\Http\Controllers\Api\AdminDashboardController;
use App\Http\Controllers\Api\AdminStorageController;
use App\Http\Controllers\Api\AdminUserController;
use App\Http\Controllers\Api\AffiliateController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\EmailVerificationController;
use App\Http\Controllers\Api\BandeiraController;
use App\Http\Controllers\Api\MercadoPagoWebhookController;
use App\Http\Controllers\Api\MoldAlignmentController;
use App\Http\Controllers\Api\MoldController;
use App\Http\Controllers\Api\Modelo3DController;
use App\Http\Controllers\Api\MoldImportController;
use App\Http\Controllers\Api\MoldProjectController;
use App\Http\Controllers\Api\GaiolaPratoController;
use App\Http\Controllers\Api\LanternaProjectController;
use App\Http\Controllers\Api\LogoCreditController;
use App\Http\Controllers\Api\RiscadoProjectController;
use App\Http\Controllers\Api\PagamentoController;
use App\Http\Controllers\Api\PainelController;
use App\Http\Controllers\Api\PlanoController;
use App\Http\Controllers\Api\PlanoPublicController;
use App\Http\Controllers\Api\RifaController;
use App\Http\Controllers\Api\RifaPublicController;
use App\Http\Controllers\Api\SystemSettingsController;
use App\Http\Controllers\Api\AutoDispatchController;
use App\Http\Controllers\Api\ComunicadoController;
use App\Http\Controllers\Api\CupomController;
use App\Http\Controllers\Api\EmailBounceController;
use App\Http\Controllers\Api\SolicitacaoPublicController;
use App\Http\Controllers\Api\SolicitacaoAdminController;
use App\Http\Controllers\Api\ServiceProviderController;
use App\Http\Controllers\Api\SupportTicketController;
use App\Http\Controllers\Api\SystemReviewController;
use App\Http\Controllers\Api\UsageController;
use App\Http\Controllers\Api\NotificacaoController;
use App\Http\Controllers\Api\LineArtController;
use App\Http\Controllers\Api\SecurityShieldController;
use App\Http\Middleware\AbaAccessMiddleware;
use App\Http\Middleware\AdminMiddleware;
use App\Http\Middleware\AuthMiddleware;
use App\Http\Middleware\EmailVerifiedMiddleware;
use App\Http\Middleware\PaidAccessMiddleware;

$router = app()->router;
$auth = [[AuthMiddleware::class, 'handle']];
// Autenticado + e-mail confirmado (mas sem exigir plano) — usado nas rotas de
// pagamento: o cliente so gera um Pix depois de validar o e-mail.
$authVerified = [[AuthMiddleware::class, 'handle'], [EmailVerifiedMiddleware::class, 'handle']];
$adminOnly = [[AuthMiddleware::class, 'handle'], [AdminMiddleware::class, 'handle']];
// Alem de autenticado, exige plano pago ativo (ou ser admin) -- ver
// PaidAccessMiddleware. Usado em toda rota de funcionalidade; NAO usado nas
// rotas de auth, configuracoes do sistema, ou nas de plano/pagamento (que
// sao exatamente a saida do bloqueio).
$paid = [[AuthMiddleware::class, 'handle'], [EmailVerifiedMiddleware::class, 'handle'], [PaidAccessMiddleware::class, 'handle']];

/**
 * Alem de $paid, exige que o PLANO do usuario inclua essa aba especifica
 * (ver AbaAccessMiddleware/PlanoService::ALL_ABAS). Uma closure porque o
 * Router so aceita [Classe, 'metodo'] OU Closure(Request) como middleware —
 * precisamos fechar sobre `$abaKey`, que muda por grupo de rotas.
 */
function paidAba(array $paid, string $abaKey): array
{
    return [
        ...$paid,
        static function (Request $request) use ($abaKey): ?Response {
            return (new AbaAccessMiddleware())->handleFor($request, $abaKey);
        },
    ];
}

$paidMoldes = paidAba($paid, 'moldes');
$paidPlotterTacos = paidAba($paid, 'plotter-tacos');
$paidPlotterRiscado = paidAba($paid, 'plotter-riscado');
$paidBandeiras = paidAba($paid, 'bandeiras');
$paidPainel = paidAba($paid, 'painel-letreiros');
$paidModelo3d = paidAba($paid, '3d-fotos');
$paidRifas = $paid;
$paidLanternagem = paidAba($paid, 'acabamento-lanternagem-bojo');
$paidGaiolasPratos = paidAba($paid, 'gaiolas-pratos');

$router->add('GET', '/api/health', static function () {
    return Response::json(['ok' => true, 'service' => 'sistema-novo-api']);
});

$router->add('POST', '/api/auth/register', [AuthController::class, 'register']);
$router->add('POST', '/api/auth/register/confirm', [AuthController::class, 'confirmRegister']);
$router->add('POST', '/api/auth/register/resend', [AuthController::class, 'resendRegisterCode']);
$router->add('POST', '/api/auth/login', [AuthController::class, 'login']);
$router->add('POST', '/api/auth/forgot-password', [AuthController::class, 'forgotPassword']);
$router->add('POST', '/api/auth/reset-password', [AuthController::class, 'resetPassword']);
$router->add('GET', '/api/public/planos', [PlanoPublicController::class, 'index']);

// Solicitacao de molde sob encomenda — pagina PUBLICA (sem login).
$router->add('GET', '/api/public/solicitacao-molde/config', [SolicitacaoPublicController::class, 'config']);
$router->add('POST', '/api/public/solicitacao-molde', [SolicitacaoPublicController::class, 'criar']);
$router->add('POST', '/api/public/solicitacao-molde/cartao', [SolicitacaoPublicController::class, 'criarCartao']);
$router->add('POST', '/api/public/solicitacao-molde/{id}/status', [SolicitacaoPublicController::class, 'status']);
$router->add('POST', '/api/public/solicitacao-molde/{id}/cancelar', [SolicitacaoPublicController::class, 'cancelar']);
$router->add('POST', '/api/public/solicitacao-molde/recuperar', [SolicitacaoPublicController::class, 'recuperar']);
$router->add('POST', '/api/public/solicitacao-molde/{id}/simular-pago', [SolicitacaoPublicController::class, 'simularPago']);
$router->add('POST', '/api/public/solicitacao-molde/{id}/definir-dados', [SolicitacaoPublicController::class, 'definirDados']);
$router->add('POST', '/api/public/solicitacao-molde/{id}/dados', [SolicitacaoPublicController::class, 'atualizarDados']);
$router->add('POST', '/api/public/solicitacao-molde/{id}/tacos', [SolicitacaoPublicController::class, 'salvarTacos']);
$router->add('POST', '/api/public/solicitacao-molde/{id}/entregar', [SolicitacaoPublicController::class, 'entregar']);
$router->add('GET', '/api/public/prestadores', [ServiceProviderController::class, 'publicIndex']);
// Config do admin da solicitacao de molde.
$router->add('GET', '/api/admin/solicitacao-molde/config', [SolicitacaoAdminController::class, 'config'], $adminOnly);
$router->add('PUT', '/api/admin/solicitacao-molde/config', [SolicitacaoAdminController::class, 'updateConfig'], $adminOnly);
$router->add('PUT', '/api/admin/solicitacao-molde/molds/{id}', [SolicitacaoAdminController::class, 'setMoldDisponivel'], $adminOnly);
$router->add('GET', '/api/admin/solicitacao-molde/pedidos', [SolicitacaoAdminController::class, 'listPedidos'], $adminOnly);
$router->add('POST', '/api/admin/solicitacao-molde/enviar-chave', [SolicitacaoAdminController::class, 'enviarChave'], $adminOnly);
$router->add('POST', '/api/admin/solicitacao-molde/consultar-chave', [SolicitacaoAdminController::class, 'consultarChave'], $adminOnly);
$router->add('GET', '/api/auth/me', [AuthController::class, 'me'], $auth);
$router->add('PUT', '/api/auth/password', [AuthController::class, 'changePassword'], $auth);
$router->add('PUT', '/api/auth/email', [AuthController::class, 'changeEmail'], $auth);
$router->add('POST', '/api/auth/email/confirm', [AuthController::class, 'confirmEmailChange'], $auth);
$router->add('POST', '/api/auth/activity', [AuthController::class, 'reportActivity'], $auth);
$router->add('DELETE', '/api/auth/account', [AuthController::class, 'deleteAccount'], $auth);
$router->add('POST', '/api/auth/logout', [AuthController::class, 'logout'], $auth);
$router->add('POST', '/api/auth/heartbeat', [AuthController::class, 'heartbeat'], $auth);

// Confirmacao de e-mail por codigo de 6 digitos. So autenticado (NAO exige
// e-mail verificado — e a propria saida do bloqueio).
$router->add('GET', '/api/auth/email-verification', [EmailVerificationController::class, 'status'], $auth);
$router->add('POST', '/api/auth/email-verification/send', [EmailVerificationController::class, 'send'], $auth);
$router->add('POST', '/api/auth/email-verification/confirm', [EmailVerificationController::class, 'confirm'], $auth);

// Administracao — restrito a usuarios com role 'admin'.
$router->add('GET', '/api/admin/dashboard', [AdminDashboardController::class, 'index'], $adminOnly);
$router->add('GET', '/api/admin/storage', [AdminStorageController::class, 'overview'], $adminOnly);
$router->add('POST', '/api/admin/storage/delete-files', [AdminStorageController::class, 'deleteFiles'], $adminOnly);
$router->add('POST', '/api/admin/storage/delete-db-items', [AdminStorageController::class, 'deleteDbItems'], $adminOnly);
$router->add('POST', '/api/admin/storage/cleanup', [AdminStorageController::class, 'cleanup'], $adminOnly);
$router->add('GET', '/api/admin/users', [AdminUserController::class, 'index'], $adminOnly);
$router->add('PUT', '/api/admin/users/{id}/status', [AdminUserController::class, 'updateStatus'], $adminOnly);
$router->add('PUT', '/api/admin/users/{id}/grant-access', [AdminUserController::class, 'grantAccess'], $adminOnly);
$router->add('PUT', '/api/admin/users/{id}/revoke-access', [AdminUserController::class, 'revokeAccess'], $adminOnly);
$router->add('PUT', '/api/admin/users/{id}/password', [AdminUserController::class, 'updatePassword'], $adminOnly);
$router->add('POST', '/api/admin/users/{id}/revoke-session', [AdminUserController::class, 'revokeSession'], $adminOnly);
$router->add('DELETE', '/api/admin/users/{id}', [AdminUserController::class, 'destroy'], $adminOnly);
$router->add('GET', '/api/admin/blocklist', [AdminUserController::class, 'listBlockedEmails'], $adminOnly);
$router->add('POST', '/api/admin/blocklist', [AdminUserController::class, 'blockEmail'], $adminOnly);
$router->add('DELETE', '/api/admin/blocklist', [AdminUserController::class, 'unblockEmail'], $adminOnly);

// Config global do sistema — redes sociais (rodape) e abas ocultas do menu.
// Leitura liberada pra qualquer logado (o rodape aparece pra todo mundo);
// so o admin pode alterar.
$router->add('GET', '/api/public/social-links', [SystemSettingsController::class, 'publicSocials']);
$router->add('GET', '/api/system-settings', [SystemSettingsController::class, 'show'], $auth);
$router->add('PUT', '/api/admin/system-settings', [SystemSettingsController::class, 'update'], $adminOnly);

$router->add('POST', '/api/pattern/import-pdf', [MoldImportController::class, 'importPdf'], $paidMoldes);
$router->add('POST', '/api/pattern/detect-landmarks', [MoldAlignmentController::class, 'detectLandmarks'], $paidPlotterRiscado);
$router->add('POST', '/api/pattern/lineart', [LineArtController::class, 'generate'], $paidPlotterRiscado);
$router->add('POST', '/api/pattern/fetch-image-url', [LineArtController::class, 'fetchImageUrl'], $paid);

$router->add('GET', '/api/molds', [MoldController::class, 'index'], $paidMoldes);
$router->add('POST', '/api/molds', [MoldController::class, 'store'], $paidMoldes);
$router->add('GET', '/api/molds/{id}', [MoldController::class, 'show'], $paidMoldes);
$router->add('PUT', '/api/molds/{id}', [MoldController::class, 'update'], $paidMoldes);
$router->add('POST', '/api/molds/{id}/copy', [MoldController::class, 'copy'], $paidMoldes);
$router->add('DELETE', '/api/molds/{id}', [MoldController::class, 'destroy'], $paidMoldes);

// Projetos: cada molde pode ter varios projetos plotados (configuracoes de
// taco diferentes) — plotar de novo sempre cria um projeto novo, nunca
// sobrescreve um existente. Mesma aba do Plotter Tacos (a galeria "Meus
// Projetos > Moldes Taqueados" e so outra tela pra essa mesma API).
$router->add('GET', '/api/projects', [MoldProjectController::class, 'index'], $paidPlotterTacos);
$router->add('GET', '/api/projects/{id}', [MoldProjectController::class, 'show'], $paidPlotterTacos);
$router->add('POST', '/api/molds/{moldId}/projects', [MoldProjectController::class, 'store'], $paidPlotterTacos);
$router->add('PUT', '/api/projects/{id}', [MoldProjectController::class, 'update'], $paidPlotterTacos);
$router->add('DELETE', '/api/projects/{id}', [MoldProjectController::class, 'destroy'], $paidPlotterTacos);
$router->add('POST', '/api/projects/{id}/send-email', [MoldProjectController::class, 'sendEmail'], $paidPlotterTacos);
$router->add('POST', '/api/plotter/send-email', [MoldProjectController::class, 'sendPlotterEmail'], $paid);

// Projetos do Plotter Riscado (Lek + Criar) — listados em Meus Projetos > Moldes Riscados.
$router->add('GET', '/api/riscado-projects', [RiscadoProjectController::class, 'index'], $paidPlotterRiscado);
$router->add('POST', '/api/riscado-projects', [RiscadoProjectController::class, 'store'], $paidPlotterRiscado);
$router->add('GET', '/api/riscado-projects/{id}', [RiscadoProjectController::class, 'show'], $paidPlotterRiscado);
$router->add('PUT', '/api/riscado-projects/{id}', [RiscadoProjectController::class, 'update'], $paidPlotterRiscado);
$router->add('DELETE', '/api/riscado-projects/{id}', [RiscadoProjectController::class, 'destroy'], $paidPlotterRiscado);

// Projetos de Lanternagem de Bojo — listados em Meus Projetos > Lanternagem de Bojo.
$router->add('GET', '/api/lanterna-projects', [LanternaProjectController::class, 'index'], $paidLanternagem);
$router->add('POST', '/api/lanterna-projects', [LanternaProjectController::class, 'store'], $paidLanternagem);
$router->add('GET', '/api/lanterna-projects/{id}', [LanternaProjectController::class, 'show'], $paidLanternagem);
$router->add('PUT', '/api/lanterna-projects/{id}', [LanternaProjectController::class, 'update'], $paidLanternagem);
$router->add('DELETE', '/api/lanterna-projects/{id}', [LanternaProjectController::class, 'destroy'], $paidLanternagem);

// Gaiolas e Pratos (desenhos geométricos + escala real -> 3D e Fotos).
$router->add('GET', '/api/gaiola-prato-projects', [GaiolaPratoController::class, 'index'], $paid);
$router->add('POST', '/api/gaiola-prato-projects', [GaiolaPratoController::class, 'store'], $paidGaiolasPratos);
$router->add('GET', '/api/gaiola-prato-projects/{id}', [GaiolaPratoController::class, 'show'], $paid);
$router->add('PUT', '/api/gaiola-prato-projects/{id}', [GaiolaPratoController::class, 'update'], $paidGaiolasPratos);
$router->add('DELETE', '/api/gaiola-prato-projects/{id}', [GaiolaPratoController::class, 'destroy'], $paidGaiolasPratos);

// Bandeiras: imagem taqueada (pixelada) numa grade com tamanho real fisico.
$router->add('GET', '/api/bandeiras', [BandeiraController::class, 'index'], $paidBandeiras);
$router->add('POST', '/api/bandeiras', [BandeiraController::class, 'store'], $paidBandeiras);
$router->add('POST', '/api/bandeiras/send-email', [BandeiraController::class, 'sendEmail'], $paidBandeiras);
$router->add('GET', '/api/bandeiras/{id}', [BandeiraController::class, 'show'], $paidBandeiras);
$router->add('PUT', '/api/bandeiras/{id}', [BandeiraController::class, 'update'], $paidBandeiras);
$router->add('DELETE', '/api/bandeiras/{id}', [BandeiraController::class, 'destroy'], $paidBandeiras);

// Painel (LED/malha): so envio por email, sem CRUD/tabela no banco — o PDF e
// gerado no navegador, igual ao "Baixar PDF".
$router->add('POST', '/api/paineis/send-email', [PainelController::class, 'sendEmail'], $paidPainel);

// "3D e Fotos": modelos de referencia so pra preview 3D — tabela separada de
// `molds` de proposito (ver comentario em database/schema.sql).
$router->add('GET', '/api/modelos-3d', [Modelo3DController::class, 'index'], $paidModelo3d);
$router->add('POST', '/api/modelos-3d', [Modelo3DController::class, 'store'], $paidModelo3d);
$router->add('PUT', '/api/modelos-3d/{id}', [Modelo3DController::class, 'update'], $paidModelo3d);
$router->add('PUT', '/api/modelos-3d/{id}/hidden', [Modelo3DController::class, 'setHidden'], $paidModelo3d);
$router->add('DELETE', '/api/modelos-3d/{id}', [Modelo3DController::class, 'destroy'], $paidModelo3d);

// Rifas — lado do dono (autenticado + plano pago ativo).
$router->add('GET', '/api/rifas', [RifaController::class, 'index'], $paidRifas);
$router->add('POST', '/api/rifas', [RifaController::class, 'store'], $paidRifas);
$router->add('GET', '/api/rifas/{id}', [RifaController::class, 'show'], $paidRifas);
$router->add('PUT', '/api/rifas/{id}', [RifaController::class, 'update'], $paidRifas);
$router->add('DELETE', '/api/rifas/{id}', [RifaController::class, 'destroy'], $paidRifas);
$router->add('POST', '/api/rifas/{id}/vendas', [RifaController::class, 'criarVendaManual'], $paidRifas);
$router->add('POST', '/api/rifas/{id}/sortear', [RifaController::class, 'sortear'], $paidRifas);
$router->add('PUT', '/api/rifas/{id}/compradores/{compradorId}/confirmar', [RifaController::class, 'confirmarPagamento'], $paidRifas);
$router->add('PUT', '/api/rifas/{id}/compradores/{compradorId}/recusar', [RifaController::class, 'recusarPagamento'], $paidRifas);
$router->add('GET', '/api/rifas/{id}/promocoes', [RifaController::class, 'listPromocoes'], $paidRifas);
$router->add('POST', '/api/rifas/{id}/promocoes', [RifaController::class, 'createPromocao'], $paidRifas);
$router->add('PUT', '/api/rifas/{id}/promocoes/{promocaoId}', [RifaController::class, 'updatePromocao'], $paidRifas);
$router->add('DELETE', '/api/rifas/{id}/promocoes/{promocaoId}', [RifaController::class, 'deletePromocao'], $paidRifas);

// Planos pagos — CRUD do admin, lista publica (autenticado) e cobranca Pix.
// Nao usam $paid de proposito: sao a propria saida do bloqueio de pagamento.
$router->add('GET', '/api/admin/planos', [PlanoController::class, 'index'], $adminOnly);
$router->add('POST', '/api/admin/planos', [PlanoController::class, 'store'], $adminOnly);
$router->add('PUT', '/api/admin/planos/{id}', [PlanoController::class, 'update'], $adminOnly);
$router->add('PUT', '/api/admin/planos/{id}/ativo', [PlanoController::class, 'setAtivo'], $adminOnly);
$router->add('DELETE', '/api/admin/planos/{id}', [PlanoController::class, 'destroy'], $adminOnly);

$router->add('GET', '/api/planos', [PlanoPublicController::class, 'index'], $auth);

// Cupons de desconto — CRUD do admin + validacao (preview) pro usuario na hora
// de pagar. A aplicacao real do desconto acontece no PagamentoController.
$router->add('GET', '/api/admin/cupons', [CupomController::class, 'index'], $adminOnly);
$router->add('POST', '/api/admin/cupons', [CupomController::class, 'store'], $adminOnly);
$router->add('PUT', '/api/admin/cupons/{id}', [CupomController::class, 'update'], $adminOnly);
$router->add('PUT', '/api/admin/cupons/{id}/campanha', [CupomController::class, 'setCampanha'], $adminOnly);
$router->add('DELETE', '/api/admin/cupons/{id}', [CupomController::class, 'destroy'], $adminOnly);
$router->add('POST', '/api/cupons/validar', [CupomController::class, 'validar'], $authVerified);

$router->add('POST', '/api/plano/pagamentos', [PagamentoController::class, 'store'], $authVerified);
$router->add('POST', '/api/plano/pagamentos/cartao', [PagamentoController::class, 'storeCartao'], $authVerified);
$router->add('GET', '/api/plano/pagamentos/{id}', [PagamentoController::class, 'show'], $auth);

// Creditos de logo propria nos moldes (pacotes, saldo, upload da logo e Pix Mercado Pago)
$router->add('GET', '/api/logo-credits/me', [LogoCreditController::class, 'me'], $auth);
$router->add('PUT', '/api/logo-credits/logo', [LogoCreditController::class, 'saveLogo'], $auth);
$router->add('POST', '/api/logo-credits/consume', [LogoCreditController::class, 'consume'], $auth);
$router->add('POST', '/api/logo-credits/consume-fan-artwork', [LogoCreditController::class, 'consumeFanArtwork'], $auth);
$router->add('POST', '/api/logo-credits/payments', [LogoCreditController::class, 'createPayment'], $auth);
$router->add('POST', '/api/logo-credits/payments/cartao', [LogoCreditController::class, 'createCardPayment'], $auth);
$router->add('GET', '/api/logo-credits/payments/{id}', [LogoCreditController::class, 'showPayment'], $auth);

$router->add('GET', '/api/admin/logo-credit-packages', [LogoCreditController::class, 'adminIndex'], $adminOnly);
$router->add('POST', '/api/admin/logo-credit-packages', [LogoCreditController::class, 'adminStore'], $adminOnly);
$router->add('PUT', '/api/admin/logo-credit-packages/{id}', [LogoCreditController::class, 'adminUpdate'], $adminOnly);
$router->add('DELETE', '/api/admin/logo-credit-packages/{id}', [LogoCreditController::class, 'adminDestroy'], $adminOnly);
$router->add('POST', '/api/admin/logo-credits/grant', [LogoCreditController::class, 'adminGrant'], $adminOnly);

// Prestadores de servico (aba "Seja um prestador de servico" + taxa mensal + vitrine publica)
$router->add('GET', '/api/prestador-servico/me', [ServiceProviderController::class, 'me'], $auth);
$router->add('PUT', '/api/prestador-servico/profile', [ServiceProviderController::class, 'saveProfile'], $auth);
$router->add('POST', '/api/prestador-servico/payments/pix', [ServiceProviderController::class, 'createPixPayment'], $authVerified);
$router->add('POST', '/api/prestador-servico/payments/cartao', [ServiceProviderController::class, 'createCardPayment'], $authVerified);
$router->add('GET', '/api/prestador-servico/payments/{id}', [ServiceProviderController::class, 'showPayment'], $auth);
$router->add('POST', '/api/prestador-servico/payments/{id}/simular', [ServiceProviderController::class, 'simulatePayment'], $auth);

$router->add('GET', '/api/admin/prestadores', [ServiceProviderController::class, 'adminIndex'], $adminOnly);
$router->add('PUT', '/api/admin/prestadores/config', [ServiceProviderController::class, 'adminUpdateConfig'], $adminOnly);
$router->add('PUT', '/api/admin/prestadores/{id}/ativar', [ServiceProviderController::class, 'adminActivate'], $adminOnly);

// Programa de Afiliados (aba "Seja Afiliado", saque Pix e gestao ADM)
$router->add('GET', '/api/public/afiliados-config', [AffiliateController::class, 'publicConfig']);
$router->add('GET', '/api/afiliado/me', [AffiliateController::class, 'me'], $auth);
$router->add('PUT', '/api/afiliado/payout', [AffiliateController::class, 'savePayout'], $auth);
$router->add('POST', '/api/afiliado/withdraw', [AffiliateController::class, 'requestWithdrawal'], $auth);

$router->add('GET', '/api/admin/afiliados', [AffiliateController::class, 'adminOverview'], $adminOnly);
$router->add('PUT', '/api/admin/afiliados/config', [AffiliateController::class, 'adminUpdateConfig'], $adminOnly);
$router->add('PUT', '/api/admin/afiliados/withdrawals/{id}/status', [AffiliateController::class, 'adminUpdateWithdrawalStatus'], $adminOnly);

// Webhook do Mercado Pago — sem middleware de proposito, o MP nunca tem um
// token nosso. O handler sempre re-consulta a API do MP antes de confiar em
// qualquer coisa (ver MercadoPagoWebhookController).
$router->add('POST', '/api/public/mercado-pago/webhook', [MercadoPagoWebhookController::class, 'handle']);

// Rifas — pagina publica (link que o dono manda pro cliente). Sem middleware
// de auth de proposito — quem abre o link nunca fez login nesse sistema.
$router->add('GET', '/api/public/rifas/{slug}', [RifaPublicController::class, 'show']);
$router->add('GET', '/api/public/rifas/{slug}/meus-numeros', [RifaPublicController::class, 'meusNumeros']);
$router->add('POST', '/api/public/rifas/{slug}/reservar', [RifaPublicController::class, 'reservar']);
$router->add('GET', '/api/public/rifas/compradores/{compradorId}/status', [RifaPublicController::class, 'statusComprador']);

// Comunicação
$router->add('GET', '/api/admin/comunicados', [ComunicadoController::class, 'index'], $adminOnly);
$router->add('GET', '/api/admin/comunicados/audience-counts', [ComunicadoController::class, 'audienceCounts'], $adminOnly);
$router->add('POST', '/api/admin/comunicados', [ComunicadoController::class, 'store'], $adminOnly);
$router->add('GET', '/api/comunicados/pending', [ComunicadoController::class, 'getPending'], $auth);
$router->add('GET', '/api/comunicados/me', [ComunicadoController::class, 'listForUser'], $auth);
$router->add('POST', '/api/comunicados/read-all', [ComunicadoController::class, 'markAllAsReadForUser'], $auth);
$router->add('POST', '/api/comunicados/{id}/read', [ComunicadoController::class, 'markAsRead'], $auth);
$router->add('GET', '/api/public/comunicados/latest', [ComunicadoController::class, 'latestPublic']);
$router->add('GET', '/api/public/comunicados/{id}', [ComunicadoController::class, 'showPublic']);

// Verificação de e-mails inválidos / retornos do Gmail (IMAP) — revisao antes de excluir
$router->add('GET', '/api/admin/email-bounces', [EmailBounceController::class, 'index'], $adminOnly);
$router->add('POST', '/api/admin/email-bounces/config', [EmailBounceController::class, 'saveConfig'], $adminOnly);
$router->add('POST', '/api/admin/email-bounces/test', [EmailBounceController::class, 'testConnection'], $adminOnly);
$router->add('POST', '/api/admin/email-bounces/sync', [EmailBounceController::class, 'sync'], $adminOnly);
$router->add('PUT', '/api/admin/email-bounces/{id}/ignore', [EmailBounceController::class, 'toggleIgnore'], $adminOnly);
$router->add('POST', '/api/admin/email-bounces/delete-users', [EmailBounceController::class, 'deleteUsers'], $adminOnly);

// Disparos automáticos (régua de vencimento: X dias antes / X dias vencido)
$router->add('GET', '/api/admin/auto-dispatch/rules', [AutoDispatchController::class, 'index'], $adminOnly);
$router->add('POST', '/api/admin/auto-dispatch/rules', [AutoDispatchController::class, 'store'], $adminOnly);
$router->add('PUT', '/api/admin/auto-dispatch/rules/{id}', [AutoDispatchController::class, 'update'], $adminOnly);
$router->add('DELETE', '/api/admin/auto-dispatch/rules/{id}', [AutoDispatchController::class, 'destroy'], $adminOnly);
$router->add('POST', '/api/admin/auto-dispatch/rules/{id}/run', [AutoDispatchController::class, 'runRule'], $adminOnly);
$router->add('POST', '/api/admin/auto-dispatch/run-all', [AutoDispatchController::class, 'runAll'], $adminOnly);

// Suporte (chamados do cliente + fila do ADM)
$router->add('GET', '/api/suporte/chamados', [SupportTicketController::class, 'userIndex'], $auth);
$router->add('POST', '/api/suporte/chamados', [SupportTicketController::class, 'userStore'], $auth);
$router->add('GET', '/api/suporte/chamados/{id}', [SupportTicketController::class, 'userShow'], $auth);
$router->add('POST', '/api/suporte/chamados/{id}/responder', [SupportTicketController::class, 'userReply'], $auth);

// Telemetria de uso (downloads/impressoes de moldes, bandeiras, paineis, etc.)
$router->add('POST', '/api/usage/track', [UsageController::class, 'track'], $auth);
$router->add('POST', '/api/admin/usage/sync-gmail', [UsageController::class, 'syncGmailHistory'], $adminOnly);

$router->add('GET', '/api/admin/suporte/chamados', [SupportTicketController::class, 'adminIndex'], $adminOnly);
$router->add('GET', '/api/admin/suporte/chamados/{id}', [SupportTicketController::class, 'adminShow'], $adminOnly);
$router->add('POST', '/api/admin/suporte/chamados/{id}/responder', [SupportTicketController::class, 'adminReply'], $adminOnly);
$router->add('PUT', '/api/admin/suporte/chamados/{id}/status', [SupportTicketController::class, 'adminUpdateStatus'], $adminOnly);

// Web Push publico (dispositivo com app instalado antes/sem login)
$router->add('GET', '/api/public/push/vapid-public-key', [NotificacaoController::class, 'vapidPublicKey']);
$router->add('POST', '/api/public/push/subscribe', [NotificacaoController::class, 'subscribe']);
$router->add('POST', '/api/public/push/unsubscribe', [NotificacaoController::class, 'unsubscribe']);

// Web Push do USUARIO — deixa qualquer logado ativar notificacoes no seu
// dispositivo pra receber os comunicados. Reaproveita o NotificacaoController
// (subscribe/unsubscribe/vapidPublicKey ja usam o user_id do token).
$router->add('GET', '/api/push/vapid-public-key', [NotificacaoController::class, 'vapidPublicKey'], $auth);
$router->add('POST', '/api/push/subscribe', [NotificacaoController::class, 'subscribe'], $auth);
$router->add('POST', '/api/push/unsubscribe', [NotificacaoController::class, 'unsubscribe'], $auth);

// Avaliacoes dos usuarios sobre o sistema (publico p/ Landing + envio do cliente + curadoria ADM)
$router->add('GET', '/api/public/avaliacoes', [SystemReviewController::class, 'publicIndex']);
$router->add('GET', '/api/avaliacoes/minha', [SystemReviewController::class, 'userShow'], $auth);
$router->add('POST', '/api/avaliacoes/minha', [SystemReviewController::class, 'userUpsert'], $auth);
$router->add('GET', '/api/admin/avaliacoes', [SystemReviewController::class, 'adminIndex'], $adminOnly);
$router->add('PUT', '/api/admin/avaliacoes/{id}/landing', [SystemReviewController::class, 'adminToggleLanding'], $adminOnly);
$router->add('DELETE', '/api/admin/avaliacoes/{id}', [SystemReviewController::class, 'adminDestroy'], $adminOnly);

// Notificações do admin (histórico das vendas) + Web Push
$router->add('GET', '/api/admin/notificacoes', [NotificacaoController::class, 'index'], $adminOnly);
$router->add('GET', '/api/admin/notificacoes/pending', [NotificacaoController::class, 'pending'], $adminOnly);
$router->add('POST', '/api/admin/notificacoes/read-all', [NotificacaoController::class, 'markAllAsRead'], $adminOnly);
$router->add('POST', '/api/admin/notificacoes/{id}/read', [NotificacaoController::class, 'markAsRead'], $adminOnly);
$router->add('GET', '/api/admin/push/vapid-public-key', [NotificacaoController::class, 'vapidPublicKey'], $adminOnly);
$router->add('POST', '/api/admin/push/subscribe', [NotificacaoController::class, 'subscribe'], $adminOnly);
$router->add('POST', '/api/admin/push/unsubscribe', [NotificacaoController::class, 'unsubscribe'], $adminOnly);

// ALISSON SECURITY SHIELD — Central de Seguranca Avancada (exclusiva do superadmin)
$router->add('GET', '/api/admin/security/overview', [SecurityShieldController::class, 'overview'], $adminOnly);
$router->add('GET', '/api/admin/security/events', [SecurityShieldController::class, 'events'], $adminOnly);
$router->add('PUT', '/api/admin/security/events/{id}/false-positive', [SecurityShieldController::class, 'markEventFalsePositive'], $adminOnly);
$router->add('GET', '/api/admin/security/incidents', [SecurityShieldController::class, 'incidents'], $adminOnly);
$router->add('PUT', '/api/admin/security/incidents/{id}', [SecurityShieldController::class, 'updateIncident'], $adminOnly);
$router->add('GET', '/api/admin/security/blocks', [SecurityShieldController::class, 'blocks'], $adminOnly);
$router->add('POST', '/api/admin/security/blocks', [SecurityShieldController::class, 'createBlock'], $adminOnly);
$router->add('DELETE', '/api/admin/security/blocks/{id}', [SecurityShieldController::class, 'deleteBlock'], $adminOnly);
$router->add('GET', '/api/admin/security/sessions', [SecurityShieldController::class, 'sessions'], $adminOnly);
$router->add('POST', '/api/admin/security/sessions/{id}/revoke', [SecurityShieldController::class, 'revokeSession'], $adminOnly);
$router->add('GET', '/api/admin/security/rules', [SecurityShieldController::class, 'rules'], $adminOnly);
$router->add('PUT', '/api/admin/security/rules/{id}', [SecurityShieldController::class, 'updateRule'], $adminOnly);
$router->add('GET', '/api/admin/security/honeypots', [SecurityShieldController::class, 'honeypots'], $adminOnly);
$router->add('PUT', '/api/admin/security/honeypots/{id}', [SecurityShieldController::class, 'updateHoneypot'], $adminOnly);
$router->add('GET', '/api/admin/security/settings', [SecurityShieldController::class, 'settings'], $adminOnly);
$router->add('PUT', '/api/admin/security/settings', [SecurityShieldController::class, 'updateSettings'], $adminOnly);
$router->add('GET', '/api/admin/security/audit-logs', [SecurityShieldController::class, 'auditLogs'], $adminOnly);
$router->add('POST', '/api/admin/security/2fa/setup', [SecurityShieldController::class, 'setup2fa'], $adminOnly);
$router->add('POST', '/api/admin/security/2fa/confirm', [SecurityShieldController::class, 'confirm2fa'], $adminOnly);
$router->add('POST', '/api/admin/security/2fa/disable', [SecurityShieldController::class, 'disable2fa'], $adminOnly);
$router->add('POST', '/api/admin/security/ai/ask', [SecurityShieldController::class, 'askAi'], $adminOnly);
$router->add('POST', '/api/admin/security/cleanup', [SecurityShieldController::class, 'cleanup'], $adminOnly);
$router->add('POST', '/api/admin/security/test-alert', [SecurityShieldController::class, 'testAlert'], $adminOnly);
$router->add('GET', '/api/admin/security/export-csv', [SecurityShieldController::class, 'exportCsv'], $adminOnly);
$router->add('GET', '/api/admin/security/warnings', [SecurityShieldController::class, 'adminWarnings'], $adminOnly);
$router->add('POST', '/api/admin/security/warnings/reset', [SecurityShieldController::class, 'adminResetWarnings'], $adminOnly);

// Telemetria passiva, rastreio invisivel de PDFs e avisos progressivos (3 alertas) na tela do usuario
$router->add('POST', '/api/security/signal', [SecurityShieldController::class, 'recordSignal'], $auth);
$router->add('GET', '/api/security/export-trace', [SecurityShieldController::class, 'exportTrace'], $auth);
$router->add('GET', '/api/security/warnings/pending', [SecurityShieldController::class, 'pendingUserWarning']);
$router->add('POST', '/api/security/warnings/{id}/ack', [SecurityShieldController::class, 'ackUserWarning']);
$router->add('POST', '/api/security/warnings/{id}/appeal', [SecurityShieldController::class, 'submitWarningAppeal']);
