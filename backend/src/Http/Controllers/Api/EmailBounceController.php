<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\EmailBounceService;
use Throwable;

final class EmailBounceController
{
    private EmailBounceService $service;

    public function __construct()
    {
        $this->service = new EmailBounceService();
    }

    /** Lista e-mails invalidos/bounces detectados e status da conexao Gmail. */
    public function index(Request $request): Response
    {
        return Response::json(['data' => $this->service->listDetected()]);
    }

    /** Salva (ou limpa) a conta Gmail dedicada para leitura IMAP de bounces. */
    public function saveConfig(Request $request): Response
    {
        $adminId = (int) $request->attribute('user_id', 0);
        $email = $request->input('email');
        $password = $request->input('app_password');

        try {
            $config = $this->service->saveCustomConfig(
                is_string($email) ? $email : null,
                is_string($password) ? $password : null,
                $adminId
            );
            return Response::json(['data' => $config]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    /** Testa a conexao IMAP com o Gmail. */
    public function testConnection(Request $request): Response
    {
        $email = $request->input('email');
        $password = $request->input('app_password');

        try {
            $result = $this->service->testConnection(
                is_string($email) ? $email : null,
                is_string($password) ? $password : null
            );
            return Response::json(['data' => $result]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    /** Sincroniza bounces do Gmail e retorna a lista para revisao (sem excluir nada). */
    public function sync(Request $request): Response
    {
        @set_time_limit(240);
        $days = (int) ($request->input('days') ?? 90);
        $checkDns = $request->input('check_dns') === null ? true : (bool) $request->input('check_dns');

        try {
            $result = $this->service->syncFromGmail($days, $checkDns);
            return Response::json(['data' => $result]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    /** Marca ou desmarca um bounce como ignorado (mantem a conta). */
    public function toggleIgnore(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        if ($id <= 0) {
            return Response::json(['error' => 'Registro inválido.'], 422);
        }
        $ignored = (bool) $request->input('ignored', true);
        $this->service->setIgnored($id, $ignored);
        return Response::json(['ok' => true]);
    }

    /** Exclui em lote as contas explicitamente escolhidas pelo admin apos revisao. */
    public function deleteUsers(Request $request): Response
    {
        $adminId = (int) $request->attribute('user_id', 0);
        $userIds = $request->input('user_ids');
        $alsoBlock = (bool) $request->input('block_emails', false);

        if (!is_array($userIds) || $userIds === []) {
            return Response::json(['error' => 'Selecione ao menos uma conta para excluir.'], 422);
        }

        $result = $this->service->deleteSelectedUsers($userIds, $adminId, $alsoBlock);
        return Response::json(['data' => $result]);
    }
}
