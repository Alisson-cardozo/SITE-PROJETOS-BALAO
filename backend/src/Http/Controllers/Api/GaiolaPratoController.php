<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\GaiolaPratoService;
use App\Services\UserService;

final class GaiolaPratoController
{
    private const MAX_STATE_JSON_BYTES = 12 * 1024 * 1024;

    private GaiolaPratoService $projects;
    private UserService $users;

    public function __construct()
    {
        $this->projects = new GaiolaPratoService();
        $this->users = new UserService();
    }

    public function index(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Usuario nao encontrado.'], 404);
        }

        $items = $this->projects->listByUserId((int) $user['id']);
        $data = array_map(fn (array $project) => $this->withPermissions($project, $user), $items);

        return Response::json(['data' => $data]);
    }

    public function show(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Usuario nao encontrado.'], 404);
        }

        $id = (int) ($request->param('id') ?? 0);
        $project = $this->projects->findById($id);
        if ($project === null) {
            return Response::json(['error' => 'Modelo de gaiola/prato nao encontrado.'], 404);
        }

        if (!$this->canViewExisting($project, $user)) {
            return Response::json(['error' => 'Sem permissao para visualizar este modelo.'], 403);
        }

        return Response::json(['data' => $this->withPermissions($project, $user)]);
    }

    public function store(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Usuario nao encontrado.'], 404);
        }

        $payload = $this->validatePayload($request, true);
        if (isset($payload['error'])) {
            return Response::json(['error' => $payload['error']], 422);
        }

        $project = $this->projects->create($payload['data'], (int) $user['id']);

        return Response::json(['data' => $this->withPermissions($project, $user)], 201);
    }

    public function update(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Usuario nao encontrado.'], 404);
        }

        $id = (int) ($request->param('id') ?? 0);
        $existing = $this->projects->findRawById($id);
        if ($existing === null) {
            return Response::json(['error' => 'Modelo de gaiola/prato nao encontrado.'], 404);
        }

        if (!$this->canEditExisting($existing, $user)) {
            return Response::json(['error' => 'Apenas quem criou o modelo pode editar.'], 403);
        }

        $payload = $this->validatePayload($request, false);
        if (isset($payload['error'])) {
            return Response::json(['error' => $payload['error']], 422);
        }

        $project = $this->projects->update($id, $payload['data'], (int) $user['id']);
        if ($project === null) {
            return Response::json(['error' => 'Modelo de gaiola/prato nao encontrado.'], 404);
        }

        return Response::json(['data' => $this->withPermissions($project, $user)]);
    }

    public function destroy(Request $request): Response
    {
        $user = $this->currentUser($request);
        if ($user === null) {
            return Response::json(['error' => 'Usuario nao encontrado.'], 404);
        }

        $id = (int) ($request->param('id') ?? 0);
        $existing = $this->projects->findRawById($id);
        if ($existing === null) {
            return Response::json(['error' => 'Modelo de gaiola/prato nao encontrado.'], 404);
        }

        if (!$this->canEditExisting($existing, $user)) {
            return Response::json(['error' => 'Apenas quem criou o modelo ou um administrador pode excluir.'], 403);
        }

        $this->projects->delete($id);

        return Response::json(['ok' => true]);
    }

    /**
     * @return array{error:string}|array{data:array}
     */
    private function validatePayload(Request $request, bool $requireMeta): array
    {
        $nome = trim((string) $request->input('nome', ''));
        $tipo = trim((string) $request->input('tipo', 'prato'));
        $lados = (int) $request->input('lados', 6);
        $larguraCm = (float) $request->input('largura_cm', 60);
        $alturaCm = (float) $request->input('altura_cm', 15);
        $state = $request->input('state', null);

        if (!in_array($tipo, ['prato', 'gaiola', 'biscoito', 'pipa'], true)) {
            return ['error' => 'Tipo invalido (use prato, gaiola, biscoito ou pipa).'];
        }

        if ($requireMeta) {
            if ($nome === '') {
                return ['error' => 'Informe o nome do modelo.'];
            }
            if ($lados < 3 || $lados > 64) {
                return ['error' => 'Quantidade de lados invalida (entre 3 e 64).'];
            }
            if ($larguraCm <= 0 || $alturaCm <= 0) {
                return ['error' => 'Informe medidas reais maiores que zero em cm.'];
            }
        }

        if ($nome !== '' && mb_strlen($nome) > 180) {
            return ['error' => 'Nome muito longo (max 180).'];
        }

        if (!is_array($state)) {
            return ['error' => 'Estado do modelo (state) invalido.'];
        }

        $encoded = json_encode($state, JSON_UNESCAPED_UNICODE);
        if ($encoded === false || strlen($encoded) > self::MAX_STATE_JSON_BYTES) {
            return ['error' => 'Estado do modelo muito grande (limite ~12MB).'];
        }

        $data = [
            'state' => $state,
        ];
        if ($nome !== '' || $requireMeta) {
            $data['nome'] = $nome !== '' ? $nome : ($tipo === 'gaiola' ? 'Gaiola Personalizada' : 'Prato Personalizado');
        }
        if ($requireMeta || $request->input('tipo') !== null) {
            $data['tipo'] = $tipo;
        }
        if ($lados >= 3 || $requireMeta) {
            $data['lados'] = max(3, min(64, $lados));
        }
        if ($larguraCm > 0 || $requireMeta) {
            $data['largura_cm'] = max(1.0, round($larguraCm, 2));
        }
        if ($alturaCm > 0 || $requireMeta) {
            $data['altura_cm'] = max(0.5, round($alturaCm, 2));
        }

        return ['data' => $data];
    }

    private function canViewExisting(array $project, array $user): bool
    {
        if (($user['role'] ?? '') === 'admin') {
            return true;
        }

        return (int) ($project['created_by']['id'] ?? 0) === (int) $user['id'];
    }

    private function withPermissions(array $project, array $user): array
    {
        $ownerId = (int) ($project['created_by']['id'] ?? 0);
        $isOwner = $ownerId === (int) $user['id'];
        $isAdmin = ($user['role'] ?? '') === 'admin';

        $project['can_edit'] = $isOwner || $isAdmin;
        $project['can_delete'] = $isOwner || $isAdmin;

        return $project;
    }

    private function canEditExisting(array $raw, array $user): bool
    {
        if (($user['role'] ?? '') === 'admin') {
            return true;
        }

        return (int) ($raw['created_by'] ?? 0) === (int) $user['id'];
    }

    private function currentUser(Request $request): ?array
    {
        $userId = (int) ($request->attribute('user_id') ?? 0);
        if ($userId <= 0) {
            return null;
        }

        return $this->users->findById($userId);
    }
}
