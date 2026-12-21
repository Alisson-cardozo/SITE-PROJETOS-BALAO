<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\AutoDispatchService;
use Throwable;

final class AutoDispatchController
{
    private AutoDispatchService $service;

    public function __construct()
    {
        $this->service = new AutoDispatchService();
    }

    public function index(Request $request): Response
    {
        return Response::json(['data' => $this->service->listOverview()]);
    }

    public function store(Request $request): Response
    {
        try {
            $rule = $this->service->create($request->body);
            return Response::json(['data' => $rule], 201);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    public function update(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        if ($id <= 0) {
            return Response::json(['error' => 'Regra inválida.'], 422);
        }
        try {
            $rule = $this->service->update($id, $request->body);
            return Response::json(['data' => $rule]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    public function destroy(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        if ($id <= 0) {
            return Response::json(['error' => 'Regra inválida.'], 422);
        }
        $this->service->delete($id);
        return Response::json(['ok' => true]);
    }

    public function runRule(Request $request): Response
    {
        @set_time_limit(240);
        $id = (int) ($request->param('id') ?? 0);
        if ($id <= 0) {
            return Response::json(['error' => 'Regra inválida.'], 422);
        }
        try {
            // Lote seguro de 25 por clique (evita timeout de 60s do Nginx e conta em tempo real)
            $result = $this->service->runRuleById($id, 25);
            return Response::json(['data' => $result]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 422);
        }
    }

    public function runAll(Request $request): Response
    {
        @set_time_limit(240);
        try {
            $result = $this->service->runAllEnabled(25);
            return Response::json(['data' => $result]);
        } catch (Throwable $e) {
            return Response::json(['error' => $e->getMessage()], 500);
        }
    }
}
