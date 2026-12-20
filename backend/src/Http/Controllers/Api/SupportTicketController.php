<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\SupportTicketService;
use Throwable;

final class SupportTicketController
{
    private SupportTicketService $service;

    public function __construct()
    {
        $this->service = new SupportTicketService();
    }

    /** Cliente: lista seus chamados */
    public function userIndex(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        return Response::json(['data' => $this->service->listForUser($userId)]);
    }

    /** Cliente: abre um novo chamado */
    public function userStore(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        $categoria = (string) $request->input('categoria', 'ajuda_configuracao');
        $assunto = (string) $request->input('assunto', '');
        $mensagem = (string) $request->input('mensagem', '');

        try {
            $ticket = $this->service->createForUser($userId, $categoria, $assunto, $mensagem);
            return Response::json(['data' => $ticket], 201);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    /** Cliente: abre detalhes e mensagens do seu chamado */
    public function userShow(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        $id = (int) ($request->param('id') ?? 0);

        try {
            return Response::json(['data' => $this->service->getDetail($id, $userId, false)]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 404);
        }
    }

    /** Cliente: envia nova mensagem no chamado */
    public function userReply(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        $id = (int) ($request->param('id') ?? 0);
        $mensagem = (string) $request->input('mensagem', '');

        try {
            return Response::json(['data' => $this->service->replyAsUser($id, $userId, $mensagem)]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    /** ADM: lista fila de todos os chamados + contadores */
    public function adminIndex(Request $request): Response
    {
        return Response::json(['data' => $this->service->listAllForAdmin()]);
    }

    /** ADM: abre detalhes e mensagens de qualquer chamado */
    public function adminShow(Request $request): Response
    {
        $adminId = (int) $request->attribute('user_id', 0);
        $id = (int) ($request->param('id') ?? 0);

        try {
            return Response::json(['data' => $this->service->getDetail($id, $adminId, true)]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 404);
        }
    }

    /** ADM: responde ao chamado e opcionalmente ja define status */
    public function adminReply(Request $request): Response
    {
        $adminId = (int) $request->attribute('user_id', 0);
        $id = (int) ($request->param('id') ?? 0);
        $mensagem = (string) $request->input('mensagem', '');
        $statusRaw = $request->input('status');
        $status = is_string($statusRaw) && trim($statusRaw) !== '' ? trim($statusRaw) : null;

        try {
            return Response::json(['data' => $this->service->replyAsAdmin($id, $adminId, $mensagem, $status)]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    /** ADM: altera status do chamado (na_fila | em_andamento | concluido) */
    public function adminUpdateStatus(Request $request): Response
    {
        $adminId = (int) $request->attribute('user_id', 0);
        $id = (int) ($request->param('id') ?? 0);
        $status = trim((string) $request->input('status', ''));

        try {
            return Response::json(['data' => $this->service->updateStatusAsAdmin($id, $adminId, $status)]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }
}
