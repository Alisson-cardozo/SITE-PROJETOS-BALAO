<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\SecurityShieldService;
use App\Services\UserService;
use App\Services\UserUsageService;
use App\Support\Db;
use Throwable;

final class UsageController
{
    /**
     * Registra um evento de uso (download/impressao de PDF/PNG) do usuario logado.
     * Endpoint leve, chamado em background pelo navegador ao baixar um molde, bandeira, painel, etc.
     */
    public function track(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        if ($userId <= 0) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        $module = (string) $request->input('module', 'outro');
        $action = (string) $request->input('action', 'download');
        $filename = $request->input('filename');
        $filenameStr = is_string($filename) ? $filename : null;

        UserUsageService::record($userId, $module, $action, $filenameStr);

        // Monitoramento do Security Shield contra downloads excessivos / extracao em massa
        try {
            $user = (new UserService())->findById($userId);
            if ($user !== null && ($user['role'] ?? '') !== 'admin') {
                $shield = new SecurityShieldService();
                $settings = $shield->getSettings();
                if (!empty($settings['shield_enabled'])) {
                    $limitPerHour = max(10, (int) ($settings['download_limit_per_hour'] ?? 60));
                    $stmt = Db::connection()->prepare(
                        'SELECT COUNT(*) FROM user_usage_events
                         WHERE user_id = :uid AND created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR)'
                    );
                    $stmt->execute(['uid' => $userId]);
                    $countHour = (int) $stmt->fetchColumn();
                    if ($countHour >= $limitPerHour && ($countHour === $limitPerHour || $countHour % 15 === 0)) {
                        $shield->logEvent($request, [
                            'category' => 'excessive_downloads',
                            'title' => "Downloads excessivos detectados ({$countHour}/h — limite {$limitPerHour}/h)",
                            'risk_weight' => 65,
                            'response_code' => 200,
                            'action_taken' => 'monitored_download_spike',
                            'user_id' => $userId,
                            'request_count' => $countHour,
                            'evidence' => [
                                'module' => $module,
                                'action' => $action,
                                'downloads_last_hour' => $countHour,
                                'limit_per_hour' => $limitPerHour,
                            ],
                        ]);
                    }
                }
            }
        } catch (Throwable) {
        }

        return Response::json(['ok' => true]);
    }

    /**
     * Sincroniza os e-mails historicos de moldes/bandeiras/paineis enviados pelo sistema
     * na pasta [Gmail]/E-mails enviados (idempotente, sem duplicar).
     */
    public function syncGmailHistory(Request $request): Response
    {
        try {
            $result = UserUsageService::importHistoricalEmailsFromGmail();
            return Response::json(['data' => $result]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 500);
        }
    }
}
