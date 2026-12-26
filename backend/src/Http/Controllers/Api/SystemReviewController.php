<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\SystemReviewService;
use App\Services\UserService;
use RuntimeException;

final class SystemReviewController
{
    private SystemReviewService $service;

    public function __construct()
    {
        $this->service = new SystemReviewService();
    }

    /** GET /api/public/avaliacoes — avaliacoes escolhidas pelo ADM para o carrossel da Landing Page. */
    public function publicIndex(): Response
    {
        return Response::json(['data' => $this->service->listPublicForLanding()]);
    }

    /** GET /api/avaliacoes/minha — avaliacao do usuario logado. */
    public function userShow(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        if ($userId <= 0) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        return Response::json(['data' => $this->service->getForUser($userId)]);
    }

    /** POST /api/avaliacoes/minha — cliente cria ou edita sua avaliacao do sistema. */
    public function userUpsert(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        if ($userId <= 0) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        $user = (new UserService())->findById($userId);
        $accountName = $user !== null ? trim((string) ($user['name'] ?? '')) : '';

        // Aceita o nome da conta (fixo) ou nome de turma/equipe quando o usuario escolher ocultar o proprio nome.
        $customName = trim((string) $request->input('display_name', ''));
        $displayName = $customName !== '' ? $customName : $accountName;

        $rating = (int) $request->input('rating', 5);
        $cidadeUfRaw = $request->input('cidade_uf');
        $cidadeUf = is_string($cidadeUfRaw) ? trim($cidadeUfRaw) : '';
        $comment = (string) $request->input('comment', '');

        try {
            $saved = $this->service->upsertForUser($userId, $rating, $displayName, $cidadeUf, $comment);
            return Response::json([
                'data' => $saved,
                'message' => 'Avaliação enviada com sucesso! Obrigado pelo seu feedback.',
            ]);
        } catch (RuntimeException $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    /** GET /api/admin/avaliacoes — lista todas as avaliacoes para o ADM moderar. */
    public function adminIndex(): Response
    {
        return Response::json(['data' => $this->service->listAllForAdmin()]);
    }

    /** PUT /api/admin/avaliacoes/{id}/landing — ADM escolhe se aparece no carrossel da Landing Page. */
    public function adminToggleLanding(Request $request): Response
    {
        $id = (int) $request->routeParam('id', '0');
        if ($id <= 0) {
            return Response::json(['error' => 'Avaliacao invalida.'], 400);
        }

        $show = (bool) $request->input('show_on_landing', false);
        $updated = $this->service->setShowOnLanding($id, $show);
        if ($updated === null) {
            return Response::json(['error' => 'Avaliacao nao encontrada.'], 404);
        }

        return Response::json(['data' => $updated]);
    }

    /** DELETE /api/admin/avaliacoes/{id} — ADM remove uma avaliacao. */
    public function adminDestroy(Request $request): Response
    {
        $id = (int) $request->routeParam('id', '0');
        if ($id <= 0) {
            return Response::json(['error' => 'Avaliacao invalida.'], 400);
        }

        $deleted = $this->service->delete($id);
        if (!$deleted) {
            return Response::json(['error' => 'Avaliacao nao encontrada.'], 404);
        }

        return Response::json(['ok' => true]);
    }
}
