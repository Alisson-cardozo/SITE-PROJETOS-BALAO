<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\LogoCreditService;
use App\Services\SystemSettingsService;
use App\Services\UserService;
use App\Support\Env;
use Throwable;

final class LogoCreditController
{
    private LogoCreditService $service;
    private UserService $users;

    public function __construct()
    {
        $this->service = new LogoCreditService();
        $this->users = new UserService();
    }

    private function currentUser(Request $request): ?array
    {
        $userId = (int) $request->attribute('user_id', 0);
        if ($userId <= 0) {
            return null;
        }

        return $this->users->findById($userId);
    }

    public function me(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        return Response::json([
            'data' => $this->service->getUserState((int) $user['id']),
        ]);
    }

    public function saveLogo(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        $logo = $request->input('custom_logo_data');
        if ($logo !== null && $logo !== '') {
            if (!is_string($logo) || !preg_match('/^data:image\/(png|jpeg|jpg|webp);base64,/i', $logo)) {
                return Response::json(['error' => 'Envie uma imagem PNG, JPG ou WebP valida.'], 422);
            }
            if (strlen($logo) > 2_200_000) {
                return Response::json(['error' => 'A imagem da logo esta muito grande. Use um arquivo menor.'], 422);
            }
            $this->service->saveUserLogo((int) $user['id'], $logo);
        } else {
            $this->service->saveUserLogo((int) $user['id'], null);
        }

        return Response::json([
            'data' => $this->service->getUserState((int) $user['id']),
        ]);
    }

    public function consume(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        // Admin (dono do sistema) pode testar/usar livremente mesmo com saldo 0
        if (($user['role'] ?? 'user') === 'admin') {
            $state = $this->service->getUserState((int) $user['id']);
            return Response::json([
                'data' => [
                    'credits' => $state['credits'],
                    'admin_free' => true,
                ],
            ]);
        }

        $feature = trim((string) ($request->input('feature') ?? ''));
        if ($feature !== '') {
            $rules = (new SystemSettingsService())->get()['credit_rules'] ?? [];
            if (array_key_exists($feature, $rules) && $rules[$feature] === false) {
                $state = $this->service->getUserState((int) $user['id']);
                return Response::json([
                    'data' => [
                        'credits' => $state['credits'],
                        'admin_free' => false,
                        'feature_free' => true,
                    ],
                ]);
            }
        }

        $remaining = $this->service->consumeOneCredit((int) $user['id']);
        if ($remaining === null) {
            return Response::json([
                'error' => 'Voce nao tem creditos suficientes para imprimir com sua logo propria. Adquira um pacote de creditos.',
                'code' => 'INSUFFICIENT_LOGO_CREDITS',
            ], 402);
        }

        return Response::json([
            'data' => [
                'credits' => $remaining,
                'admin_free' => false,
            ],
        ]);
    }

    public function consumeFanArtwork(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        if (($user['role'] ?? 'user') === 'admin') {
            $state = $this->service->getUserState((int) $user['id']);
            return Response::json([
                'data' => [
                    'credits' => $state['credits'],
                    'fan_artwork_free_remaining' => $state['fan_artwork_free_remaining'],
                    'used_free' => false,
                    'admin_free' => true,
                ],
            ]);
        }

        $rules = (new SystemSettingsService())->get()['credit_rules'] ?? [];
        if (empty($rules['fan_artwork'])) {
            $state = $this->service->getUserState((int) $user['id']);
            return Response::json([
                'data' => [
                    'credits' => $state['credits'],
                    'fan_artwork_free_remaining' => 1,
                    'used_free' => false,
                    'admin_free' => false,
                    'feature_free' => true,
                ],
            ]);
        }

        $result = $this->service->consumeFanArtworkCredit((int) $user['id']);
        if ($result === null) {
            return Response::json([
                'error' => 'Seu 1 crédito grátis de imagem nos gomos já foi utilizado. Adquira créditos para colocar novas imagens nos gomos.',
                'code' => 'INSUFFICIENT_CREDITS',
            ], 402);
        }

        return Response::json([
            'data' => [
                'credits' => $result['credits'],
                'fan_artwork_free_remaining' => $result['fan_artwork_free_remaining'],
                'used_free' => $result['used_free'],
                'admin_free' => false,
            ],
        ]);
    }

    private function resolveCheckoutPackage(Request $request): ?array
    {
        $customCredits = (int) $request->input('custom_credits', 0);
        if ($customCredits >= 1 && $customCredits <= 500) {
            return $this->service->buildCustomPackage($customCredits);
        }
        $packageId = (int) $request->input('package_id', 0);
        $package = $packageId > 0 ? $this->service->findPackage($packageId) : null;
        if ($package === null || !$package['ativo']) {
            return null;
        }
        return $package;
    }

    public function createPayment(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        $package = $this->resolveCheckoutPackage($request);
        if ($package === null) {
            return Response::json(['error' => 'Pacote ou quantidade de creditos invalida.'], 422);
        }

        $appUrl = rtrim((string) Env::get('APP_URL', 'http://127.0.0.1:8080'), '/');
        $notificationUrl = $appUrl . '/api/public/mercado-pago/webhook';

        try {
            $payment = $this->service->createPixPayment(
                (int) $user['id'],
                (string) ($user['email'] ?? 'cliente@alissonprojetos.com'),
                $package,
                $notificationUrl
            );
            return Response::json(['data' => $payment], 201);
        } catch (Throwable $e) {
            return Response::json([
                'error' => $e->getMessage() !== '' ? $e->getMessage() : 'Nao foi possivel gerar o Pix no Mercado Pago.',
            ], 502);
        }
    }

    public function createCardPayment(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        $package = $this->resolveCheckoutPackage($request);
        if ($package === null) {
            return Response::json(['error' => 'Pacote ou quantidade de creditos invalida.'], 422);
        }
        if ((float) ($package['valor'] ?? 0) < 5.0) {
            return Response::json(['error' => 'Pagamento por cartao de credito liberado somente para valores a partir de R$ 5,00. Utilize o Pix.'], 422);
        }

        $token = trim((string) $request->input('token', ''));
        $paymentMethodId = trim((string) $request->input('payment_method_id', ''));
        $installments = (int) $request->input('installments', 1);
        if ($installments !== 1) {
            return Response::json(['error' => 'Pagamento no cartao permitido apenas em 1x (a vista).'], 422);
        }
        $issuerRaw = $request->input('issuer_id');
        $issuerId = $issuerRaw !== null && $issuerRaw !== '' ? (int) $issuerRaw : null;
        $deviceIdRaw = $request->input('device_id');
        $deviceId = is_string($deviceIdRaw) && trim($deviceIdRaw) !== '' ? trim($deviceIdRaw) : null;
        $identificationRaw = $request->input('identification');
        $identification = null;
        if (is_array($identificationRaw) && !empty($identificationRaw['number'])) {
            $identification = [
                'type' => (string) ($identificationRaw['type'] ?? 'CPF'),
                'number' => preg_replace('/\D+/', '', (string) $identificationRaw['number']) ?: '',
            ];
        }

        if ($token === '' || $paymentMethodId === '') {
            return Response::json(['error' => 'Dados do cartao invalidos. Tente novamente.'], 422);
        }

        $appUrl = rtrim((string) Env::get('APP_URL', 'http://127.0.0.1:8080'), '/');
        $notificationUrl = $appUrl . '/api/public/mercado-pago/webhook';

        try {
            $payment = $this->service->createCardPayment(
                (int) $user['id'],
                (string) ($user['email'] ?? 'cliente@alissonprojetos.com'),
                $package,
                $notificationUrl,
                [
                    'token' => $token,
                    'payment_method_id' => $paymentMethodId,
                    'installments' => 1,
                    'issuer_id' => $issuerId,
                    'identification' => $identification,
                    'device_id' => $deviceId,
                ]
            );
            return Response::json(['data' => $payment], 201);
        } catch (Throwable $e) {
            return Response::json([
                'error' => $e->getMessage() !== '' ? $e->getMessage() : 'Nao foi possivel processar o pagamento no cartao.',
            ], 502);
        }
    }

    public function showPayment(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        $id = (int) $request->param('id', '0');
        try {
            $payment = $this->service->reconcileByLocalId($id, (int) $user['id']);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 502);
        }

        if ($payment === null) {
            return Response::json(['error' => 'Pagamento nao encontrado.'], 404);
        }

        return Response::json(['data' => $payment]);
    }

    // --- Admin CRUD de pacotes de creditos ---

    public function adminIndex(): Response
    {
        return Response::json([
            'data' => $this->service->listPackages(false),
        ]);
    }

    public function adminStore(Request $request): Response
    {
        $nome = trim((string) $request->input('nome', ''));
        $creditos = (int) $request->input('creditos', 0);
        $valor = (float) $request->input('valor', 0);
        $ativo = (bool) $request->input('ativo', true);

        if ($nome === '' || $creditos < 1 || $valor <= 0) {
            return Response::json([
                'error' => 'Informe nome, quantidade de creditos (>= 1) e valor (> 0).',
            ], 422);
        }

        $pkg = $this->service->createPackage($nome, $creditos, round($valor, 2), $ativo);
        return Response::json(['data' => $pkg], 201);
    }

    public function adminUpdate(Request $request): Response
    {
        $id = (int) $request->param('id', '0');
        $nome = trim((string) $request->input('nome', ''));
        $creditos = (int) $request->input('creditos', 0);
        $valor = (float) $request->input('valor', 0);
        $ativo = (bool) $request->input('ativo', true);

        if ($nome === '' || $creditos < 1 || $valor <= 0) {
            return Response::json([
                'error' => 'Informe nome, quantidade de creditos (>= 1) e valor (> 0).',
            ], 422);
        }

        $pkg = $this->service->updatePackage($id, $nome, $creditos, round($valor, 2), $ativo);
        if ($pkg === null) {
            return Response::json(['error' => 'Pacote nao encontrado.'], 404);
        }

        return Response::json(['data' => $pkg]);
    }

    public function adminDestroy(Request $request): Response
    {
        $id = (int) $request->param('id', '0');
        if (!$this->service->deletePackage($id)) {
            return Response::json(['error' => 'Pacote nao encontrado.'], 404);
        }

        return Response::json(['deleted' => true]);
    }

    public function adminGrant(Request $request): Response
    {
        $userId = (int) $request->input('user_id', 0);
        $delta = (int) $request->input('delta', 0);
        if ($userId <= 0 || $delta === 0) {
            return Response::json(['error' => 'Informe o usuario e a quantidade de creditos.'], 422);
        }

        $balance = $this->service->grantCredits($userId, $delta);
        return Response::json(['data' => ['user_id' => $userId, 'credits' => $balance]]);
    }
}
