<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\UserDispatchLogService;
use App\Services\UserUsageService;
use App\Support\Db;

final class AdminDashboardController
{
    public function index(Request $request): Response
    {
        $pdo = Db::connection();

        // 1. Planos / Assinaturas (tabela pagamentos)
        $planosMes = 0.0;
        $planosTotal = 0.0;
        $planosQtdMes = 0;
        $planosQtdTotal = 0;
        $planosByUser = [];
        $pendingByUser = [];

        try {
            $row = $pdo->query("
                SELECT
                    COALESCE(SUM(CASE WHEN status = 'aprovado' THEN valor ELSE 0 END), 0) AS total_val,
                    COALESCE(SUM(CASE WHEN status = 'aprovado' AND MONTH(COALESCE(paid_at, created_at)) = MONTH(CURRENT_DATE()) AND YEAR(COALESCE(paid_at, created_at)) = YEAR(CURRENT_DATE()) THEN valor ELSE 0 END), 0) AS mes_val,
                    SUM(CASE WHEN status = 'aprovado' THEN 1 ELSE 0 END) AS total_qtd,
                    SUM(CASE WHEN status = 'aprovado' AND MONTH(COALESCE(paid_at, created_at)) = MONTH(CURRENT_DATE()) AND YEAR(COALESCE(paid_at, created_at)) = YEAR(CURRENT_DATE()) THEN 1 ELSE 0 END) AS mes_qtd
                FROM pagamentos
            ")->fetch();
            if ($row) {
                $planosTotal = (float) ($row['total_val'] ?? 0);
                $planosMes = (float) ($row['mes_val'] ?? 0);
                $planosQtdTotal = (int) ($row['total_qtd'] ?? 0);
                $planosQtdMes = (int) ($row['mes_qtd'] ?? 0);
            }

            $rows = $pdo->query("
                SELECT user_id,
                       COALESCE(SUM(valor), 0) AS valor,
                       COUNT(*) AS qtd,
                       MAX(COALESCE(paid_at, created_at)) AS last_at
                FROM pagamentos
                WHERE status = 'aprovado'
                GROUP BY user_id
            ")->fetchAll();
            foreach ($rows as $r) {
                $planosByUser[(int) $r['user_id']] = [
                    'valor' => (float) $r['valor'],
                    'qtd' => (int) $r['qtd'],
                    'last_at' => $r['last_at'],
                ];
            }

            $pendRows = $pdo->query("SELECT DISTINCT user_id FROM pagamentos WHERE status = 'pendente'")->fetchAll();
            foreach ($pendRows as $pr) {
                $pendingByUser[(int) $pr['user_id']] = true;
            }
        } catch (\Throwable) {
            // mantém zeros se tabela não existir
        }

        // 2. Créditos de logo (tabela logo_credit_payments)
        $creditosMes = 0.0;
        $creditosTotal = 0.0;
        $creditosPacotesTotal = 0;
        $creditosUnidadesTotal = 0;
        $creditosByUser = [];

        try {
            $row = $pdo->query("
                SELECT
                    COALESCE(SUM(CASE WHEN status = 'approved' THEN valor ELSE 0 END), 0) AS total_val,
                    COALESCE(SUM(CASE WHEN status = 'approved' AND MONTH(COALESCE(credited_at, created_at)) = MONTH(CURRENT_DATE()) AND YEAR(COALESCE(credited_at, created_at)) = YEAR(CURRENT_DATE()) THEN valor ELSE 0 END), 0) AS mes_val,
                    SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS pacotes_qtd,
                    COALESCE(SUM(CASE WHEN status = 'approved' THEN creditos ELSE 0 END), 0) AS unidades_qtd
                FROM logo_credit_payments
            ")->fetch();
            if ($row) {
                $creditosTotal = (float) ($row['total_val'] ?? 0);
                $creditosMes = (float) ($row['mes_val'] ?? 0);
                $creditosPacotesTotal = (int) ($row['pacotes_qtd'] ?? 0);
                $creditosUnidadesTotal = (int) ($row['unidades_qtd'] ?? 0);
            }

            $rows = $pdo->query("
                SELECT user_id,
                       COALESCE(SUM(valor), 0) AS valor,
                       COUNT(*) AS qtd,
                       MAX(COALESCE(credited_at, created_at)) AS last_at
                FROM logo_credit_payments
                WHERE status = 'approved'
                GROUP BY user_id
            ")->fetchAll();
            foreach ($rows as $r) {
                $creditosByUser[(int) $r['user_id']] = [
                    'valor' => (float) $r['valor'],
                    'qtd' => (int) $r['qtd'],
                    'last_at' => $r['last_at'],
                ];
            }

            $pendCredRows = $pdo->query("SELECT DISTINCT user_id FROM logo_credit_payments WHERE status = 'pending'")->fetchAll();
            foreach ($pendCredRows as $pr) {
                $pendingByUser[(int) $pr['user_id']] = true;
            }
        } catch (\Throwable) {
            // mantém zeros se tabela não existir
        }

        // 3. Moldes avulsos sob encomenda (tabela solicitacoes_molde)
        $moldesMes = 0.0;
        $moldesTotal = 0.0;
        $moldesQtdMes = 0;
        $moldesQtdTotal = 0;
        $moldesByEmail = [];

        try {
            $row = $pdo->query("
                SELECT
                    COALESCE(SUM(CASE WHEN status IN ('pago','entregue') AND valor > 0 THEN valor ELSE 0 END), 0) AS total_val,
                    COALESCE(SUM(CASE WHEN status IN ('pago','entregue') AND valor > 0 AND MONTH(COALESCE(paid_at, created_at)) = MONTH(CURRENT_DATE()) AND YEAR(COALESCE(paid_at, created_at)) = YEAR(CURRENT_DATE()) THEN valor ELSE 0 END), 0) AS mes_val,
                    SUM(CASE WHEN status IN ('pago','entregue') AND valor > 0 THEN 1 ELSE 0 END) AS total_qtd,
                    SUM(CASE WHEN status IN ('pago','entregue') AND valor > 0 AND MONTH(COALESCE(paid_at, created_at)) = MONTH(CURRENT_DATE()) AND YEAR(COALESCE(paid_at, created_at)) = YEAR(CURRENT_DATE()) THEN 1 ELSE 0 END) AS mes_qtd
                FROM solicitacoes_molde
            ")->fetch();
            if ($row) {
                $moldesTotal = (float) ($row['total_val'] ?? 0);
                $moldesMes = (float) ($row['mes_val'] ?? 0);
                $moldesQtdTotal = (int) ($row['total_qtd'] ?? 0);
                $moldesQtdMes = (int) ($row['mes_qtd'] ?? 0);
            }

            $rows = $pdo->query("
                SELECT LOWER(TRIM(email)) AS email_key,
                       COALESCE(SUM(valor), 0) AS valor,
                       COUNT(*) AS qtd,
                       MAX(COALESCE(paid_at, created_at)) AS last_at
                FROM solicitacoes_molde
                WHERE status IN ('pago','entregue') AND valor > 0
                GROUP BY LOWER(TRIM(email))
            ")->fetchAll();
            foreach ($rows as $r) {
                $ek = (string) ($r['email_key'] ?? '');
                if ($ek === '') {
                    continue;
                }
                $moldesByEmail[$ek] = [
                    'valor' => (float) $r['valor'],
                    'qtd' => (int) $r['qtd'],
                    'last_at' => $r['last_at'],
                ];
            }
        } catch (\Throwable) {
            // mantém zeros se tabela não existir
        }

        // 4. Vendas da Loja (tabela loja_pagamentos)
        $lojaMes = 0.0;
        $lojaTotal = 0.0;
        $lojaQtdTotal = 0;
        $lojaByEmail = [];

        try {
            $row = $pdo->query("
                SELECT
                    COALESCE(SUM(CASE WHEN status = 'aprovado' THEN valor ELSE 0 END), 0) AS total_val,
                    COALESCE(SUM(CASE WHEN status = 'aprovado' AND MONTH(COALESCE(paid_at, created_at)) = MONTH(CURRENT_DATE()) AND YEAR(COALESCE(paid_at, created_at)) = YEAR(CURRENT_DATE()) THEN valor ELSE 0 END), 0) AS mes_val,
                    SUM(CASE WHEN status = 'aprovado' THEN 1 ELSE 0 END) AS total_qtd
                FROM loja_pagamentos
            ")->fetch();
            if ($row) {
                $lojaTotal = (float) ($row['total_val'] ?? 0);
                $lojaMes = (float) ($row['mes_val'] ?? 0);
                $lojaQtdTotal = (int) ($row['total_qtd'] ?? 0);
            }

            $rows = $pdo->query("
                SELECT LOWER(TRIM(email)) AS email_key,
                       COALESCE(SUM(valor), 0) AS valor,
                       COUNT(*) AS qtd,
                       MAX(COALESCE(paid_at, created_at)) AS last_at
                FROM loja_pagamentos
                WHERE status = 'aprovado'
                GROUP BY LOWER(TRIM(email))
            ")->fetchAll();
            foreach ($rows as $r) {
                $ek = (string) ($r['email_key'] ?? '');
                if ($ek === '') {
                    continue;
                }
                $lojaByEmail[$ek] = [
                    'valor' => (float) $r['valor'],
                    'qtd' => (int) $r['qtd'],
                    'last_at' => $r['last_at'],
                ];
            }
        } catch (\Throwable) {
            // mantém zeros se tabela não existir
        }

        // 4b. Assinaturas mensais de Prestadores de Serviço (tabela service_provider_payments)
        $prestadoresMes = 0.0;
        $prestadoresTotal = 0.0;
        $prestadoresQtdTotal = 0;
        $prestadoresByUser = [];

        try {
            $row = $pdo->query("
                SELECT
                    COALESCE(SUM(CASE WHEN status = 'approved' THEN valor ELSE 0 END), 0) AS total_val,
                    COALESCE(SUM(CASE WHEN status = 'approved' AND MONTH(COALESCE(paid_at, created_at)) = MONTH(CURRENT_DATE()) AND YEAR(COALESCE(paid_at, created_at)) = YEAR(CURRENT_DATE()) THEN valor ELSE 0 END), 0) AS mes_val,
                    SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS total_qtd
                FROM service_provider_payments
            ")->fetch();
            if ($row) {
                $prestadoresTotal = (float) ($row['total_val'] ?? 0);
                $prestadoresMes = (float) ($row['mes_val'] ?? 0);
                $prestadoresQtdTotal = (int) ($row['total_qtd'] ?? 0);
            }

            $rows = $pdo->query("
                SELECT user_id,
                       COALESCE(SUM(valor), 0) AS valor,
                       COUNT(*) AS qtd,
                       MAX(COALESCE(paid_at, created_at)) AS last_at
                FROM service_provider_payments
                WHERE status = 'approved'
                GROUP BY user_id
            ")->fetchAll();
            foreach ($rows as $r) {
                $prestadoresByUser[(int) $r['user_id']] = [
                    'valor' => (float) $r['valor'],
                    'qtd' => (int) $r['qtd'],
                    'last_at' => $r['last_at'],
                ];
            }
        } catch (\Throwable) {
            // tabela opcional ainda não criada
        }

        // 5. Lista todos os clientes (role = 'user') e separa quem está comprando x quem não está
        $usersStmt = $pdo->query("
            SELECT u.id, u.name, u.email, u.status, u.access_expires_at, u.email_verified_at,
                   u.logo_credits, u.last_activity, u.created_at,
                   p.nome AS plano_nome,
                   (u.active_session_id IS NOT NULL AND u.last_activity IS NOT NULL AND u.last_activity >= DATE_SUB(NOW(), INTERVAL 2 MINUTE)) AS is_online
            FROM users u
            LEFT JOIN planos p ON p.id = u.plano_id
            WHERE u.role = 'user'
            ORDER BY u.created_at DESC
        ");
        $usersRows = $usersStmt->fetchAll();

        $comprando = [];
        $naoComprando = [];
        $matchedEmails = [];
        $clientesAtivos = 0;
        $dispatchMap = UserDispatchLogService::summaryByUser();
        $usageMap = UserUsageService::statsByUser();
        $clientUserIds = [];

        foreach ($usersRows as $u) {
            $uid = (int) $u['id'];
            $clientUserIds[] = $uid;
            $emailLower = strtolower(trim((string) $u['email']));
            $matchedEmails[$emailLower] = true;

            $isExpired = !empty($u['access_expires_at']) && strtotime((string) $u['access_expires_at']) <= time();
            $computedStatus = (string) $u['status'];
            if ($computedStatus === 'active' && $isExpired) {
                $computedStatus = 'expired';
            }
            if ($computedStatus === 'active') {
                $clientesAtivos++;
            }

            $pInfo = $planosByUser[$uid] ?? ['valor' => 0.0, 'qtd' => 0, 'last_at' => null];
            $cInfo = $creditosByUser[$uid] ?? ['valor' => 0.0, 'qtd' => 0, 'last_at' => null];
            $mInfo = $moldesByEmail[$emailLower] ?? ['valor' => 0.0, 'qtd' => 0, 'last_at' => null];
            $lInfo = $lojaByEmail[$emailLower] ?? ['valor' => 0.0, 'qtd' => 0, 'last_at' => null];
            $spInfo = $prestadoresByUser[$uid] ?? ['valor' => 0.0, 'qtd' => 0, 'last_at' => null];

            $totalCompras = $pInfo['qtd'] + $cInfo['qtd'] + $mInfo['qtd'] + $lInfo['qtd'] + $spInfo['qtd'];
            $totalGasto = $pInfo['valor'] + $cInfo['valor'] + $mInfo['valor'] + $lInfo['valor'] + $spInfo['valor'];

            if ($totalCompras > 0) {
                $dates = array_filter([$pInfo['last_at'], $cInfo['last_at'], $mInfo['last_at'], $lInfo['last_at'], $spInfo['last_at']]);
                rsort($dates);
                $tipos = [];
                if ($pInfo['qtd'] > 0) $tipos[] = 'Plano';
                if ($cInfo['qtd'] > 0) $tipos[] = 'Créditos';
                if ($mInfo['qtd'] > 0) $tipos[] = 'Molde Avulso';
                if ($lInfo['qtd'] > 0) $tipos[] = 'Loja';
                if ($spInfo['qtd'] > 0) $tipos[] = 'Prestador';

                $comprando[] = [
                    'user_id' => $uid,
                    'name' => (string) $u['name'],
                    'email' => (string) $u['email'],
                    'cadastrado' => true,
                    'status' => $computedStatus,
                    'plano_nome' => $u['plano_nome'] ?? null,
                    'logo_credits' => (int) ($u['logo_credits'] ?? 0),
                    'planos_valor' => $pInfo['valor'],
                    'creditos_valor' => $cInfo['valor'],
                    'moldes_valor' => $mInfo['valor'],
                    'loja_valor' => $lInfo['valor'],
                    'prestadores_valor' => $spInfo['valor'],
                    'total_gasto' => $totalGasto,
                    'total_compras' => $totalCompras,
                    'ultima_compra_at' => $dates[0] ?? null,
                    'tipos' => $tipos,
                    'dispatch_info' => $dispatchMap[$uid] ?? null,
                    'usage_stats' => $usageMap[$uid] ?? UserUsageService::emptyUserStats(),
                ];
            } else {
                $naoComprando[] = [
                    'user_id' => $uid,
                    'name' => (string) $u['name'],
                    'email' => (string) $u['email'],
                    'status' => $computedStatus,
                    'email_verified' => !empty($u['email_verified_at']),
                    'has_pending_payment' => isset($pendingByUser[$uid]),
                    'is_online' => !empty($u['is_online']),
                    'plano_nome' => $u['plano_nome'] ?? null,
                    'access_expires_at' => $u['access_expires_at'] ?? null,
                    'created_at' => $u['created_at'] ?? null,
                    'last_activity' => $u['last_activity'] ?? null,
                    'dispatch_info' => $dispatchMap[$uid] ?? null,
                    'usage_stats' => $usageMap[$uid] ?? UserUsageService::emptyUserStats(),
                ];
            }
        }

        // Compradores avulsos (fizeram molde avulso ou compra na loja sem cadastro no sistema)
        $guestEmails = array_unique(array_merge(array_keys($moldesByEmail), array_keys($lojaByEmail)));
        foreach ($guestEmails as $ek) {
            if (isset($matchedEmails[$ek])) {
                continue;
            }
            $mInfo = $moldesByEmail[$ek] ?? ['valor' => 0.0, 'qtd' => 0, 'last_at' => null];
            $lInfo = $lojaByEmail[$ek] ?? ['valor' => 0.0, 'qtd' => 0, 'last_at' => null];
            $totalCompras = $mInfo['qtd'] + $lInfo['qtd'];
            $totalGasto = $mInfo['valor'] + $lInfo['valor'];
            if ($totalCompras <= 0) {
                continue;
            }
            $dates = array_filter([$mInfo['last_at'], $lInfo['last_at']]);
            rsort($dates);
            $tipos = [];
            if ($mInfo['qtd'] > 0) $tipos[] = 'Molde Avulso';
            if ($lInfo['qtd'] > 0) $tipos[] = 'Loja';

            $comprando[] = [
                'user_id' => null,
                'name' => 'Cliente Avulso',
                'email' => $ek,
                'cadastrado' => false,
                'status' => 'avulso',
                'plano_nome' => null,
                'logo_credits' => 0,
                'planos_valor' => 0.0,
                'creditos_valor' => 0.0,
                'moldes_valor' => $mInfo['valor'],
                'loja_valor' => $lInfo['valor'],
                'total_gasto' => $totalGasto,
                'total_compras' => $totalCompras,
                'ultima_compra_at' => $dates[0] ?? null,
                'tipos' => $tipos,
            ];
        }

        usort($comprando, static function (array $a, array $b): int {
            $da = (string) ($a['ultima_compra_at'] ?? '');
            $db = (string) ($b['ultima_compra_at'] ?? '');
            if ($da !== $db) {
                return strcmp($db, $da);
            }
            return ($b['total_gasto'] <=> $a['total_gasto']);
        });

        return Response::json([
            'data' => [
                'resumo' => [
                    'planos_mes' => $planosMes,
                    'planos_total' => $planosTotal,
                    'planos_qtd_mes' => $planosQtdMes,
                    'planos_qtd_total' => $planosQtdTotal,
                    'creditos_mes' => $creditosMes,
                    'creditos_total' => $creditosTotal,
                    'creditos_pacotes_total' => $creditosPacotesTotal,
                    'creditos_unidades_total' => $creditosUnidadesTotal,
                    'moldes_mes' => $moldesMes,
                    'moldes_total' => $moldesTotal,
                    'moldes_qtd_mes' => $moldesQtdMes,
                    'moldes_qtd_total' => $moldesQtdTotal,
                    'loja_mes' => $lojaMes,
                    'loja_total' => $lojaTotal,
                    'loja_qtd_total' => $lojaQtdTotal,
                    'prestadores_mes' => $prestadoresMes,
                    'prestadores_total' => $prestadoresTotal,
                    'prestadores_qtd_total' => $prestadoresQtdTotal,
                    'faturamento_mes' => $planosMes + $creditosMes + $moldesMes + $lojaMes + $prestadoresMes,
                    'faturamento_total' => $planosTotal + $creditosTotal + $moldesTotal + $lojaTotal + $prestadoresTotal,
                    'clientes_total' => count($usersRows),
                    'clientes_ativos' => $clientesAtivos,
                    'clientes_comprando' => count($comprando),
                    'clientes_nao_comprando' => count($naoComprando),
                    'uso_sistema' => UserUsageService::globalTotalsForUsers($usageMap, $clientUserIds),
                ],
                'comprando' => $comprando,
                'nao_comprando' => $naoComprando,
            ],
        ]);
    }
}
