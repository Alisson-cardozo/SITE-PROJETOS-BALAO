<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\UserUsageService;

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

        return Response::json(['ok' => true]);
    }
}
