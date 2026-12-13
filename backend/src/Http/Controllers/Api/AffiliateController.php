<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\AffiliateService;
use RuntimeException;

final class AffiliateController
{
    private AffiliateService $affiliates;

    public function __construct()
    {
        $this->affiliates = new AffiliateService();
    }

    public function publicConfig(Request $request): Response
    {
        return Response::json(['data' => $this->affiliates->getConfig()]);
    }

    public function me(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        return Response::json(['data' => $this->affiliates->getMe($userId, $this->origin($request))]);
    }

    public function savePayout(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        try {
            $data = $this->affiliates->savePayoutData($userId, [
                'pix_type' => $request->input('pix_type', 'cpf'),
                'pix_key' => $request->input('pix_key', ''),
                'holder_name' => $request->input('holder_name', ''),
                'holder_document' => $request->input('holder_document', ''),
                'whatsapp' => $request->input('whatsapp', ''),
            ], $this->origin($request));

            return Response::json(['data' => $data]);
        } catch (RuntimeException $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    public function requestWithdrawal(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        try {
            $data = $this->affiliates->requestWithdrawal($userId, $this->origin($request));
            return Response::json(['data' => $data], 201);
        } catch (RuntimeException $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    public function adminOverview(Request $request): Response
    {
        return Response::json(['data' => $this->affiliates->getAdminOverview()]);
    }

    public function adminUpdateConfig(Request $request): Response
    {
        $type = (string) $request->input('commission_type', 'percent');
        $value = (float) str_replace(',', '.', (string) $request->input('commission_value', 10));
        $minWithdrawal = (float) str_replace(',', '.', (string) $request->input('min_withdrawal', 20));

        try {
            $cfg = $this->affiliates->updateConfig($type, $value, $minWithdrawal);
            return Response::json(['data' => $cfg]);
        } catch (RuntimeException $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    public function adminUpdateWithdrawalStatus(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        $status = (string) $request->input('status', '');
        $note = $request->input('admin_note');
        $receiptData = $request->input('receipt_data');

        if ($id <= 0) {
            return Response::json(['error' => 'Solicitação inválida.'], 422);
        }

        try {
            $this->affiliates->updateWithdrawalStatus(
                $id,
                $status,
                is_string($note) ? $note : null,
                is_string($receiptData) ? $receiptData : null
            );
            return Response::json(['ok' => true]);
        } catch (RuntimeException $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    private function origin(Request $request): string
    {
        $origin = trim((string) ($request->headers['origin'] ?? ''));
        if ($origin !== '') {
            return $origin;
        }
        $referer = trim((string) ($request->headers['referer'] ?? ''));
        if ($referer !== '') {
            $parts = parse_url($referer);
            if (!empty($parts['scheme']) && !empty($parts['host'])) {
                $port = !empty($parts['port']) ? ':' . $parts['port'] : '';
                return $parts['scheme'] . '://' . $parts['host'] . $port;
            }
        }
        return '';
    }
}
