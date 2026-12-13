<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\ServiceProviderService;
use Throwable;

final class ServiceProviderController
{
    private ServiceProviderService $service;

    public function __construct()
    {
        $this->service = new ServiceProviderService();
    }

    /** Lista pública de prestadores mensais ativos (usada na aba de serviços e no Projeto Avulso). */
    public function publicIndex(Request $request): Response
    {
        $servico = trim((string) ($request->query['servico'] ?? ''));
        $items = $this->service->listActivePublic($servico !== '' ? $servico : null);
        return Response::json(['data' => $items]);
    }

    /** Perfil do usuário logado + histórico de pagamentos + valor da taxa mensal. */
    public function me(Request $request): Response
    {
        $user = $request->attribute('user');
        $userId = (int) ($user['id'] ?? 0);

        return Response::json([
            'data' => [
                'profile' => $this->service->findByUserId($userId),
                'payments' => $this->service->listUserPayments($userId),
                'config' => $this->service->getConfig(),
                'public_providers' => $this->service->listActivePublic(),
            ],
        ]);
    }

    /** Salva / atualiza dados do prestador (WhatsApp obrigatório + serviços + valor base). */
    public function saveProfile(Request $request): Response
    {
        $user = $request->attribute('user');
        $userId = (int) ($user['id'] ?? 0);

        $nome = trim((string) ($request->input('nome') ?? ($user['name'] ?? '')));
        $email = strtolower(trim((string) ($request->input('email') ?? ($user['email'] ?? ''))));
        $whatsapp = trim((string) ($request->input('whatsapp') ?? ''));
        $cidadeUf = trim((string) ($request->input('cidade_uf') ?? ''));
        $descricao = trim((string) ($request->input('descricao') ?? ''));
        $valorBase = (float) ($request->input('valor_base') ?? 0);
        $servicosRaw = $request->input('servicos');
        $servicos = is_array($servicosRaw) ? $servicosRaw : [];

        $waDigits = preg_replace('/\D/', '', $whatsapp) ?? '';

        $errors = [];
        if (mb_strlen($nome) < 2) {
            $errors['nome'] = 'Informe seu nome profissional ou gráfica.';
        }
        if ($email === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $errors['email'] = 'Informe um e-mail válido.';
        }
        if (strlen($waDigits) < 10) {
            $errors['whatsapp'] = 'WhatsApp é obrigatório (informe com DDD, ex: 11 99999-9999).';
        }
        if (mb_strlen($cidadeUf) < 3) {
            $errors['cidade_uf'] = 'Cidade / UF é obrigatória (ex: São Paulo - SP).';
        }
        if (mb_strlen($descricao) < 50) {
            $errors['descricao'] = 'Descreva seus serviços com no mínimo 50 caracteres para explicar bem ao cliente.';
        }
        if ($valorBase < 0) {
            $errors['valor_base'] = 'Valor base inválido.';
        }
        $validServicos = array_values(array_filter(
            $servicos,
            static fn ($s) => is_string($s) && array_key_exists($s, ServiceProviderService::ALL_SERVICES)
        ));
        if ($validServicos === []) {
            $errors['servicos'] = 'Selecione pelo menos um tipo de serviço que você presta.';
        }

        if ($errors !== []) {
            return Response::json(['errors' => $errors, 'error' => reset($errors)], 422);
        }

        $profile = $this->service->upsertProfile($userId, [
            'nome' => $nome,
            'email' => $email,
            'whatsapp' => $whatsapp,
            'cidade_uf' => mb_strimwidth($cidadeUf, 0, 120),
            'descricao' => mb_strimwidth($descricao, 0, 500),
            'valor_base' => $valorBase,
            'servicos' => $validServicos,
        ]);

        return Response::json(['data' => $profile]);
    }

    public function createPixPayment(Request $request): Response
    {
        $user = $request->attribute('user');
        $userId = (int) ($user['id'] ?? 0);
        $userEmail = (string) ($user['email'] ?? '');

        try {
            $payment = $this->service->createPixPayment($userId, $userEmail, $this->notificationUrl($request));
            return Response::json(['data' => $payment], 201);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    public function createCardPayment(Request $request): Response
    {
        $user = $request->attribute('user');
        $userId = (int) ($user['id'] ?? 0);
        $userEmail = (string) ($user['email'] ?? '');

        $token = trim((string) ($request->input('token') ?? ''));
        $paymentMethodId = trim((string) ($request->input('payment_method_id') ?? ''));
        $installments = (int) ($request->input('installments') ?? 1);
        if ($installments !== 1) {
            return Response::json(['error' => 'Pagamento no cartão permitido apenas em 1x (à vista).'], 422);
        }
        $issuerRaw = $request->input('issuer_id');
        $issuerId = ($issuerRaw !== null && $issuerRaw !== '' && is_numeric($issuerRaw)) ? (int) $issuerRaw : null;
        $deviceIdRaw = trim((string) ($request->input('device_id') ?? ''));
        $deviceId = $deviceIdRaw !== '' ? $deviceIdRaw : null;

        if ($token === '' || $paymentMethodId === '') {
            return Response::json(['error' => 'Dados do cartão inválidos.'], 422);
        }

        $identRaw = $request->input('identification');
        $identification = null;
        if (is_array($identRaw)) {
            $number = preg_replace('/\D/', '', (string) ($identRaw['number'] ?? '')) ?? '';
            $type = trim((string) ($identRaw['type'] ?? 'CPF'));
            if ($number !== '') {
                $identification = ['type' => $type !== '' ? $type : 'CPF', 'number' => $number];
            }
        }

        try {
            $payment = $this->service->createCardPayment($userId, $userEmail, $this->notificationUrl($request), [
                'token' => $token,
                'payment_method_id' => $paymentMethodId,
                'installments' => $installments,
                'issuer_id' => $issuerId,
                'device_id' => $deviceId,
                'identification' => $identification,
            ]);
            return Response::json([
                'data' => $payment,
                'profile' => $this->service->findByUserId($userId),
            ], 201);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 502);
        }
    }

    public function showPayment(Request $request): Response
    {
        $user = $request->attribute('user');
        $userId = (int) ($user['id'] ?? 0);
        $id = (int) ($request->param('id') ?? 0);

        $raw = $this->service->findPaymentRaw($id);
        if ($raw === null || (int) $raw['user_id'] !== $userId) {
            return Response::json(['error' => 'Pagamento não encontrado.'], 404);
        }

        $payment = $this->service->reconcilePayment($id);
        return Response::json([
            'data' => $payment,
            'profile' => $this->service->findByUserId($userId),
        ]);
    }

    public function simulatePayment(Request $request): Response
    {
        $user = $request->attribute('user');
        $userId = (int) ($user['id'] ?? 0);
        $id = (int) ($request->param('id') ?? 0);

        $payment = $this->service->simulateApproved($userId, $id);
        if ($payment === null) {
            return Response::json(['error' => 'Simulação indisponível.'], 403);
        }

        return Response::json([
            'data' => $payment,
            'profile' => $this->service->findByUserId($userId),
        ]);
    }

    public function adminIndex(Request $request): Response
    {
        return Response::json([
            'data' => $this->service->listAllAdmin(),
            'config' => $this->service->getConfig(),
        ]);
    }

    public function adminUpdateConfig(Request $request): Response
    {
        $valor = (float) ($request->input('valor_mensal') ?? 0);
        if ($valor < 0.5) {
            return Response::json(['error' => 'Valor mensal mínimo é R$ 0,50.'], 422);
        }
        return Response::json(['data' => $this->service->updateMonthlyFee($valor)]);
    }

    public function adminActivate(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        $days = (int) ($request->input('days') ?? 30);
        $status = $request->input('status');

        if (is_string($status) && $status !== '') {
            $updated = $this->service->adminSetStatus($id, $status);
        } else {
            $updated = $this->service->adminActivateDays($id, $days);
        }

        if ($updated === null) {
            return Response::json(['error' => 'Prestador não encontrado.'], 404);
        }
        return Response::json(['data' => $updated]);
    }

    private function notificationUrl(Request $request): string
    {
        $scheme = ($request->headers['x-forwarded-proto'] ?? '') === 'https' || !empty($_SERVER['HTTPS']) ? 'https' : 'http';
        $host = (string) ($request->headers['host'] ?? ($_SERVER['HTTP_HOST'] ?? 'localhost'));
        return "{$scheme}://{$host}/api/public/mercado-pago/webhook";
    }
}
