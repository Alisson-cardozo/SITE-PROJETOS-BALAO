<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\SecurityAiAssistantService;
use App\Services\SecurityShieldService;
use App\Services\UserService;
use App\Support\Db;
use PDO;
use Throwable;

/**
 * Controller do ALISSON SECURITY SHIELD.
 * Rotas /api/admin/security/* sao exclusivas do superadministrador ($adminOnly).
 */
final class SecurityShieldController
{
    private SecurityShieldService $shield;

    public function __construct()
    {
        $this->shield = new SecurityShieldService();
        $this->shield->ensureTables();
    }

    /** @return array{id:int,name:string,email:string,ip:string} */
    private function adminMeta(Request $request): array
    {
        $id = (int) $request->attribute('user_id', 0);
        $u = $id > 0 ? (new UserService())->findById($id) : null;
        return [
            'id' => $id,
            'name' => (string) ($u['name'] ?? 'Administrador'),
            'email' => (string) ($u['email'] ?? ''),
            'ip' => $this->shield->resolveClientIp($request),
        ];
    }

    /** Dashboard completo em tempo real do Security Shield. */
    public function overview(Request $request): Response
    {
        $pdo = Db::connection();
        $days = max(1, min(90, (int) ($request->query['days'] ?? 7)));

        $kpis = [
            'total_events' => 0,
            'events_24h' => 0,
            'invasion_attempts' => 0,
            'blocked_requests' => 0,
            'blocked_ips' => 0,
            'accounts_investigating' => 0,
            'critical_events' => 0,
            'high_events' => 0,
            'open_incidents' => 0,
            'honeypot_hits' => 0,
        ];

        try {
            $kpis['total_events'] = (int) $pdo->query("SELECT COUNT(*) FROM security_events WHERE is_false_positive = 0 AND created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY)")->fetchColumn();
            $kpis['events_24h'] = (int) $pdo->query("SELECT COUNT(*) FROM security_events WHERE is_false_positive = 0 AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)")->fetchColumn();
            $kpis['invasion_attempts'] = (int) $pdo->query("SELECT COUNT(*) FROM security_events WHERE is_false_positive = 0 AND category IN ('sql_injection','xss','sensitive_file','honeypot','brute_force','unauthorized_admin','cross_account_access') AND created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY)")->fetchColumn();
            $kpis['blocked_requests'] = (int) $pdo->query("SELECT COUNT(*) FROM security_events WHERE (action_taken LIKE 'blocked%' OR action_taken LIKE 'denied%' OR action_taken LIKE 'rate_limited%' OR action_taken LIKE 'temp_blocked%') AND created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY)")->fetchColumn();
            $kpis['blocked_ips'] = (int) $pdo->query("SELECT COUNT(*) FROM security_ip_blocks WHERE list_type = 'block' AND unblocked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())")->fetchColumn();
            $kpis['accounts_investigating'] = (int) $pdo->query("SELECT COUNT(DISTINCT user_id) FROM security_events WHERE user_id IS NOT NULL AND is_false_positive = 0 AND risk_level IN ('high','critical') AND created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY)")->fetchColumn();
            $kpis['critical_events'] = (int) $pdo->query("SELECT COUNT(*) FROM security_events WHERE is_false_positive = 0 AND risk_level = 'critical' AND created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY)")->fetchColumn();
            $kpis['high_events'] = (int) $pdo->query("SELECT COUNT(*) FROM security_events WHERE is_false_positive = 0 AND risk_level = 'high' AND created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY)")->fetchColumn();
            $kpis['open_incidents'] = (int) $pdo->query("SELECT COUNT(*) FROM security_incidents WHERE status IN ('open','investigating')")->fetchColumn();
            $kpis['honeypot_hits'] = (int) $pdo->query("SELECT COALESCE(SUM(hit_count), 0) FROM security_honeypots")->fetchColumn();
        } catch (Throwable) {
        }

        // Serie diaria de atividade
        $timeline = [];
        try {
            $rows = $pdo->query(
                "SELECT DATE(created_at) AS day_key,
                        COUNT(*) AS total,
                        SUM(CASE WHEN risk_level IN ('high','critical') THEN 1 ELSE 0 END) AS high_crit,
                        SUM(CASE WHEN action_taken LIKE 'blocked%' OR action_taken LIKE 'denied%' OR action_taken LIKE 'rate_limited%' THEN 1 ELSE 0 END) AS blocked
                 FROM security_events
                 WHERE is_false_positive = 0 AND created_at >= DATE_SUB(CURDATE(), INTERVAL " . min(30, $days) . " DAY)
                 GROUP BY DATE(created_at)
                 ORDER BY day_key ASC"
            )->fetchAll();
            $byDay = [];
            foreach ($rows as $r) {
                $byDay[(string) $r['day_key']] = [
                    'day' => (string) $r['day_key'],
                    'total' => (int) $r['total'],
                    'high_crit' => (int) $r['high_crit'],
                    'blocked' => (int) $r['blocked'],
                ];
            }
            $span = min(14, $days);
            for ($i = $span - 1; $i >= 0; $i--) {
                $d = date('Y-m-d', strtotime("-{$i} days"));
                $timeline[] = $byDay[$d] ?? ['day' => $d, 'total' => 0, 'high_crit' => 0, 'blocked' => 0];
            }
        } catch (Throwable) {
        }

        // Distribuicao por risco e categoria
        $byRisk = ['low' => 0, 'moderate' => 0, 'high' => 0, 'critical' => 0];
        $byCategory = [];
        $geoStats = [];
        $topRoutes = [];
        $topDownloaders = [];
        $recentCritical = [];

        try {
            foreach ($pdo->query("SELECT risk_level, COUNT(*) AS c FROM security_events WHERE is_false_positive = 0 AND created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY) GROUP BY risk_level")->fetchAll() as $r) {
                $byRisk[(string) $r['risk_level']] = (int) $r['c'];
            }
            $byCategory = $pdo->query(
                "SELECT category, COUNT(*) AS count, MAX(risk_score) AS max_risk
                 FROM security_events
                 WHERE is_false_positive = 0 AND created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY)
                 GROUP BY category ORDER BY count DESC LIMIT 12"
            )->fetchAll();

            $geoStats = $pdo->query(
                "SELECT COALESCE(country, 'Não identificada') AS country,
                        COALESCE(region, '-') AS region,
                        COALESCE(city, '-') AS city,
                        COUNT(*) AS events,
                        COUNT(DISTINCT ip_address) AS unique_ips,
                        MAX(risk_score) AS max_risk
                 FROM security_events
                 WHERE is_false_positive = 0 AND created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY)
                 GROUP BY country, region, city
                 ORDER BY events DESC LIMIT 15"
            )->fetchAll();

            $topRoutes = $pdo->query(
                "SELECT route, http_method, COUNT(*) AS hits, MAX(risk_score) AS max_risk
                 FROM security_events
                 WHERE is_false_positive = 0 AND created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY)
                 GROUP BY route, http_method
                 ORDER BY hits DESC LIMIT 10"
            )->fetchAll();

            $topDownloaders = $pdo->query(
                "SELECT u.id AS user_id, u.name, u.email,
                        COUNT(e.id) AS total_actions,
                        SUM(CASE WHEN e.created_at >= DATE_SUB(NOW(), INTERVAL 1 HOUR) THEN 1 ELSE 0 END) AS last_hour
                 FROM user_usage_events e
                 INNER JOIN users u ON u.id = e.user_id
                 WHERE e.created_at >= DATE_SUB(NOW(), INTERVAL {$days} DAY)
                 GROUP BY u.id, u.name, u.email
                 ORDER BY total_actions DESC LIMIT 10"
            )->fetchAll();

            $recentCritical = $pdo->query(
                "SELECT * FROM security_events
                 WHERE is_false_positive = 0 AND risk_level IN ('high','critical')
                 ORDER BY id DESC LIMIT 10"
            )->fetchAll();
            $recentCritical = array_map([$this, 'formatEvent'], $recentCritical);
        } catch (Throwable) {
        }

        return Response::json([
            'data' => [
                'kpis' => $kpis,
                'timeline' => $timeline,
                'by_risk' => $byRisk,
                'by_category' => $byCategory,
                'geo_stats' => $geoStats,
                'top_routes' => $topRoutes,
                'top_downloaders' => $topDownloaders,
                'recent_critical' => $recentCritical,
                'settings' => $this->shield->getSettings(true),
                'audit_report' => $this->shield->getSecurityAuditReport(),
            ],
        ]);
    }

    /** Lista paginada e filtravel de eventos de seguranca. */
    public function events(Request $request): Response
    {
        $pdo = Db::connection();
        $page = max(1, (int) ($request->query['page'] ?? 1));
        $limit = max(10, min(100, (int) ($request->query['limit'] ?? 30)));
        $offset = ($page - 1) * $limit;
        $risk = trim((string) ($request->query['risk_level'] ?? ''));
        $category = trim((string) ($request->query['category'] ?? ''));
        $ip = trim((string) ($request->query['ip'] ?? ''));
        $search = trim((string) ($request->query['search'] ?? ''));
        $includeFp = ($request->query['include_fp'] ?? '0') === '1';

        $where = [];
        $params = [];
        if (!$includeFp) {
            $where[] = 'is_false_positive = 0';
        }
        if (in_array($risk, ['low', 'moderate', 'high', 'critical'], true)) {
            $where[] = 'risk_level = :risk';
            $params['risk'] = $risk;
        }
        if ($category !== '') {
            $where[] = 'category = :cat';
            $params['cat'] = $category;
        }
        if ($ip !== '') {
            $where[] = 'ip_address LIKE :ip';
            $params['ip'] = '%' . $ip . '%';
        }
        if ($search !== '') {
            $where[] = '(title LIKE :q OR route LIKE :q2 OR ip_address LIKE :q3 OR user_email LIKE :q4 OR event_uid LIKE :q5)';
            $like = '%' . $search . '%';
            $params['q'] = $like;
            $params['q2'] = $like;
            $params['q3'] = $like;
            $params['q4'] = $like;
            $params['q5'] = $like;
        }

        $whereSql = $where !== [] ? 'WHERE ' . implode(' AND ', $where) : '';

        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM security_events {$whereSql}");
        $countStmt->execute($params);
        $total = (int) $countStmt->fetchColumn();

        $stmt = $pdo->prepare("SELECT * FROM security_events {$whereSql} ORDER BY id DESC LIMIT :lim OFFSET :off");
        foreach ($params as $k => $v) {
            $stmt->bindValue($k, $v);
        }
        $stmt->bindValue('lim', $limit, PDO::PARAM_INT);
        $stmt->bindValue('off', $offset, PDO::PARAM_INT);
        $stmt->execute();
        $rows = array_map([$this, 'formatEvent'], $stmt->fetchAll());

        return Response::json([
            'data' => $rows,
            'meta' => [
                'page' => $page,
                'limit' => $limit,
                'total' => $total,
                'pages' => max(1, (int) ceil($total / $limit)),
            ],
        ]);
    }

    public function markEventFalsePositive(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        $fp = (bool) ($request->input('is_false_positive') ?? true);
        $admin = $this->adminMeta($request);

        Db::connection()->prepare('UPDATE security_events SET is_false_positive = :fp WHERE id = :id')
            ->execute(['fp' => $fp ? 1 : 0, 'id' => $id]);

        $this->shield->recordAuditLog(
            $admin['id'],
            $admin['name'],
            $fp ? 'mark_false_positive' : 'unmark_false_positive',
            'security_events',
            (string) $id,
            ['is_false_positive' => $fp],
            $admin['ip']
        );

        return Response::json(['ok' => true]);
    }

    public function incidents(Request $request): Response
    {
        $rows = Db::connection()->query('SELECT * FROM security_incidents ORDER BY last_seen_at DESC, id DESC LIMIT 100')->fetchAll();
        return Response::json(['data' => $rows]);
    }

    public function updateIncident(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        $status = (string) ($request->input('status') ?? '');
        if (!in_array($status, ['open', 'investigating', 'resolved', 'false_positive'], true)) {
            return Response::json(['error' => 'Status de incidente inválido.'], 422);
        }
        $note = trim((string) ($request->input('resolution_note') ?? ''));
        $admin = $this->adminMeta($request);

        Db::connection()->prepare(
            'UPDATE security_incidents
             SET status = :st,
                 resolution_note = :note,
                 resolved_at = CASE WHEN :st2 IN ("resolved","false_positive") THEN NOW() ELSE NULL END
             WHERE id = :id'
        )->execute([
            'st' => $status,
            'st2' => $status,
            'note' => $note !== '' ? mb_strimwidth($note, 0, 500) : null,
            'id' => $id,
        ]);

        $this->shield->recordAuditLog(
            $admin['id'],
            $admin['name'],
            'update_incident',
            'security_incidents',
            (string) $id,
            ['status' => $status, 'note' => $note],
            $admin['ip']
        );

        return Response::json(['ok' => true]);
    }

    public function blocks(Request $request): Response
    {
        $rows = Db::connection()->query(
            'SELECT b.*, u.name AS created_by_name
             FROM security_ip_blocks b
             LEFT JOIN users u ON u.id = b.created_by
             ORDER BY b.unblocked_at IS NOT NULL ASC, b.id DESC
             LIMIT 150'
        )->fetchAll();
        return Response::json(['data' => $rows]);
    }

    public function createBlock(Request $request): Response
    {
        $ip = trim((string) ($request->input('ip_address') ?? ''));
        if ($ip === '' || filter_var($ip, FILTER_VALIDATE_IP) === false) {
            return Response::json(['error' => 'Informe um endereço IP válido (IPv4 ou IPv6).'], 422);
        }
        $listType = ((string) ($request->input('list_type') ?? 'block')) === 'allow' ? 'allow' : 'block';
        $reason = trim((string) ($request->input('reason') ?? ''));
        if ($reason === '') {
            $reason = $listType === 'allow' ? 'Liberado manualmente pelo administrador' : 'Bloqueado manualmente pelo administrador';
        }
        $isPermanent = (bool) ($request->input('is_permanent') ?? false);
        $durationMinutes = (int) ($request->input('duration_minutes') ?? 60);
        $admin = $this->adminMeta($request);

        // Protecao contra auto-bloqueio acidental do proprio admin
        if ($listType === 'block' && $ip === $admin['ip']) {
            return Response::json(['error' => 'Não é permitido bloquear o seu próprio IP atual (proteção contra auto-bloqueio).'], 422);
        }

        $id = $this->shield->addIpRule(
            $ip,
            $listType,
            $reason,
            $isPermanent,
            $isPermanent ? null : max(1, $durationMinutes),
            $admin['id'],
            $admin['name'],
            $admin['ip']
        );

        return Response::json(['data' => ['id' => $id, 'ip_address' => $ip, 'list_type' => $listType]], 201);
    }

    public function deleteBlock(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        $admin = $this->adminMeta($request);
        $ok = $this->shield->removeIpRule($id, $admin['id'], $admin['name'], $admin['ip']);
        if (!$ok) {
            return Response::json(['error' => 'Registro não encontrado.'], 404);
        }
        return Response::json(['ok' => true]);
    }

    public function sessions(Request $request): Response
    {
        $rows = Db::connection()->query(
            'SELECT s.id, s.token_hash_prefix, s.user_id, u.name AS user_name, u.email AS user_email, u.role AS user_role,
                    s.ip_address, s.browser, s.os, s.device_category, s.risk_score, s.revoked_at, s.last_seen_at, s.created_at
             FROM security_sessions s
             INNER JOIN users u ON u.id = s.user_id
             ORDER BY s.revoked_at IS NOT NULL ASC, s.last_seen_at DESC
             LIMIT 100'
        )->fetchAll();
        return Response::json(['data' => $rows]);
    }

    public function revokeSession(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        $admin = $this->adminMeta($request);
        $ok = $this->shield->revokeSessionById($id, $admin['id'], $admin['name'], $admin['ip']);
        if (!$ok) {
            return Response::json(['error' => 'Sessão não encontrada.'], 404);
        }
        return Response::json(['ok' => true]);
    }

    public function rules(Request $request): Response
    {
        return Response::json(['data' => array_values($this->shield->getRulesMap(true))]);
    }

    public function updateRule(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        $pdo = Db::connection();
        $stmt = $pdo->prepare('SELECT * FROM security_rules WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $id]);
        $existing = $stmt->fetch();
        if ($existing === false) {
            return Response::json(['error' => 'Regra não encontrada.'], 404);
        }

        $enabled = $request->input('enabled') !== null ? ((bool) $request->input('enabled') ? 1 : 0) : (int) $existing['enabled'];
        $mode = in_array($request->input('mode'), ['monitor', 'block', 'challenge'], true)
            ? (string) $request->input('mode')
            : (string) $existing['mode'];
        // DevTools nunca pode ser colocado em modo 'block' isoladamente (Secao 3 e 6)
        if ((string) $existing['code'] === 'devtools_signal') {
            $mode = 'monitor';
        }
        $weight = max(1, min(100, (int) ($request->input('risk_weight') ?? $existing['risk_weight'])));
        $threshold = max(1, min(5000, (int) ($request->input('threshold_count') ?? $existing['threshold_count'])));
        $blockMins = max(0, min(1440, (int) ($request->input('block_minutes') ?? $existing['block_minutes'])));

        $pdo->prepare(
            'UPDATE security_rules SET enabled = :en, mode = :m, risk_weight = :w, threshold_count = :th, block_minutes = :bm WHERE id = :id'
        )->execute([
            'en' => $enabled,
            'm' => $mode,
            'w' => $weight,
            'th' => $threshold,
            'bm' => $blockMins,
            'id' => $id,
        ]);

        $admin = $this->adminMeta($request);
        $this->shield->recordAuditLog(
            $admin['id'],
            $admin['name'],
            'update_rule',
            'security_rules',
            (string) $existing['code'],
            ['enabled' => (bool) $enabled, 'mode' => $mode, 'risk_weight' => $weight, 'threshold' => $threshold],
            $admin['ip']
        );

        return Response::json(['data' => array_values($this->shield->getRulesMap(true))]);
    }

    public function honeypots(Request $request): Response
    {
        $rows = Db::connection()->query('SELECT * FROM security_honeypots ORDER BY hit_count DESC, id ASC')->fetchAll();
        return Response::json(['data' => $rows]);
    }

    public function updateHoneypot(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        $enabled = (bool) ($request->input('enabled') ?? true);
        Db::connection()->prepare('UPDATE security_honeypots SET enabled = :en WHERE id = :id')
            ->execute(['en' => $enabled ? 1 : 0, 'id' => $id]);

        $admin = $this->adminMeta($request);
        $this->shield->recordAuditLog($admin['id'], $admin['name'], 'toggle_honeypot', 'security_honeypots', (string) $id, ['enabled' => $enabled], $admin['ip']);
        return Response::json(['ok' => true]);
    }

    public function settings(Request $request): Response
    {
        return Response::json(['data' => $this->shield->getSettings(true)]);
    }

    public function updateSettings(Request $request): Response
    {
        $admin = $this->adminMeta($request);
        $updated = $this->shield->updateSettings($request->body, $admin['id'], $admin['name'], $admin['ip']);
        return Response::json(['data' => $updated]);
    }

    public function auditLogs(Request $request): Response
    {
        $rows = Db::connection()->query('SELECT * FROM security_audit_logs ORDER BY id DESC LIMIT 120')->fetchAll();
        return Response::json(['data' => $rows]);
    }

    public function setup2fa(Request $request): Response
    {
        $admin = $this->adminMeta($request);
        $data = $this->shield->setupAdmin2fa($admin['email'], $admin['id'], $admin['name'], $admin['ip']);
        return Response::json(['data' => $data]);
    }

    public function confirm2fa(Request $request): Response
    {
        $code = trim((string) ($request->input('code') ?? ''));
        $admin = $this->adminMeta($request);
        $ok = $this->shield->confirmAdmin2fa($code, $admin['id'], $admin['name'], $admin['ip']);
        if (!$ok) {
            return Response::json(['error' => 'Código TOTP de 6 dígitos inválido. Confira no seu aplicativo autenticador e tente novamente.'], 422);
        }
        return Response::json(['ok' => true, 'data' => $this->shield->getSettings(true)]);
    }

    public function disable2fa(Request $request): Response
    {
        $admin = $this->adminMeta($request);
        $this->shield->disableAdmin2fa($admin['id'], $admin['name'], $admin['ip']);
        return Response::json(['ok' => true, 'data' => $this->shield->getSettings(true)]);
    }

    public function askAi(Request $request): Response
    {
        $question = trim((string) ($request->input('question') ?? ''));
        $result = (new SecurityAiAssistantService())->ask($question);
        return Response::json(['data' => $result]);
    }

    public function cleanup(Request $request): Response
    {
        $settings = $this->shield->getSettings(true);
        $days = max(7, min(365, (int) ($request->input('retention_days') ?? $settings['retention_days'] ?? 90)));
        $deleted = $this->shield->runRetentionCleanup($days);
        $admin = $this->adminMeta($request);
        $this->shield->recordAuditLog($admin['id'], $admin['name'], 'retention_cleanup', 'security_events', null, ['days' => $days, 'deleted' => $deleted], $admin['ip']);
        return Response::json(['data' => $deleted]);
    }

    /** Permite ao admin disparar um alerta de verificacao real para testar Pop-up + Notificacoes + Push + E-mail. */
    public function testAlert(Request $request): Response
    {
        $admin = $this->adminMeta($request);
        $res = $this->shield->logEvent($request, [
            'category' => 'security_test',
            'title' => 'Teste de Alerta — Alisson Security Shield Operacional',
            'risk_score' => 82,
            'response_code' => 200,
            'action_taken' => 'alert_test_dispatched',
            'force_alert' => true,
            'evidence' => ['triggered_by' => $admin['name'], 'purpose' => 'Validacao de pop-up, notificacoes, push e e-mail'],
        ]);
        $this->shield->recordAuditLog($admin['id'], $admin['name'], 'test_alert', 'security_alerts', (string) ($res['event_uid'] ?? ''), [], $admin['ip']);
        return Response::json(['ok' => true, 'data' => $res]);
    }

    public function exportCsv(Request $request): Response
    {
        $rows = Db::connection()->query('SELECT * FROM security_events ORDER BY id DESC LIMIT 1000')->fetchAll();
        $out = "\xEF\xBB\xBF" . "UID;Data/Hora;Risco;Score;Categoria;Evento;IP;Localizacao;Dispositivo;Conta;Rota;Metodo;HTTP;Acao;Falso Positivo\n";
        foreach ($rows as $r) {
            $loc = trim(implode(', ', array_filter([$r['city'] ?? null, $r['region'] ?? null, $r['country'] ?? null])));
            $dev = trim(((string) ($r['browser'] ?? '')) . ' / ' . ((string) ($r['os'] ?? '')));
            $cols = [
                $r['event_uid'],
                $r['created_at'],
                $r['risk_level'],
                $r['risk_score'],
                $r['category'],
                $r['title'],
                $r['ip_address'],
                $loc,
                $dev,
                $r['user_email'] ?? '',
                $r['route'],
                $r['http_method'],
                $r['response_code'],
                $r['action_taken'],
                !empty($r['is_false_positive']) ? 'Sim' : 'Nao',
            ];
            $escaped = array_map(static fn ($v) => '"' . str_replace('"', '""', (string) $v) . '"', $cols);
            $out .= implode(';', $escaped) . "\n";
        }

        return Response::json(['csv' => $out, 'filename' => 'security-shield-relatorio-' . date('Y-m-d_Hi') . '.csv']);
    }

    /** Endpoint leve de sinal comportamental passivo do frontend (baixa confianca, nunca bloqueia sozinho). */
    public function recordSignal(Request $request): Response
    {
        $signalType = trim((string) ($request->input('signal_type') ?? 'devtools_open'));
        $details = $request->input('details');
        $res = $this->shield->recordDeviceSignal($request, $signalType, is_array($details) ? $details : []);
        return Response::json(['ok' => true, 'data' => $res]);
    }

    /** Emite token HMAC invisivel para metadados de PDFs exportados (rastreio sem afetar escala 1:1). */
    public function exportTrace(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id', 0);
        $module = preg_replace('/[^a-z0-9_-]/i', '', (string) ($request->query['module'] ?? 'molde')) ?: 'molde';
        return Response::json(['data' => $this->shield->issueExportTraceToken($userId, $module)]);
    }

    /** Retorna aviso progressivo (1/3, 2/3, 3/3) pendente para exibicao na tela do usuario ou visitante. */
    public function pendingUserWarning(Request $request): Response
    {
        $userId = $this->shield->resolveUserIdFromBearer($request);
        $ip = $this->shield->resolveClientIp($request);
        $warning = $this->shield->getPendingUserWarning($userId > 0 ? $userId : null, $ip);
        return Response::json(['data' => $warning]);
    }

    /** Marca um alerta (1/3 ou 2/3) como ciente pelo usuario. Alertas 3/3 (bloqueio) permanecem ate revisao do ADM. */
    public function ackUserWarning(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        $userId = $this->shield->resolveUserIdFromBearer($request);
        $ip = $this->shield->resolveClientIp($request);
        $ok = $this->shield->acknowledgeUserWarning($id, $userId > 0 ? $userId : null, $ip);
        return Response::json(['ok' => $ok]);
    }

    /** Recebe a justificativa do usuario com acesso restrito (3/3) para analise e liberacao pelo ADM. */
    public function submitWarningAppeal(Request $request): Response
    {
        $id = (int) ($request->param('id') ?? 0);
        $userId = $this->shield->resolveUserIdFromBearer($request);
        $ip = $this->shield->resolveClientIp($request);
        $message = (string) ($request->input('appeal_message') ?? '');
        $res = $this->shield->submitUserWarningAppeal($id, $userId > 0 ? $userId : null, $ip, $message);
        if (!$res['ok']) {
            return Response::json(['error' => $res['error'] ?? 'Não foi possível enviar a justificativa.'], 422);
        }
        return Response::json(['ok' => true, 'data' => $res['warning'] ?? null]);
    }

    /** Lista todos os alertas progressivos (3-strikes) enviados para telas de usuarios/visitantes. */
    public function adminWarnings(Request $request): Response
    {
        return Response::json(['data' => $this->shield->listRecentWarnings(100)]);
    }

    /** Permite ao ADM zerar os alertas de um usuario/IP e opcionalmente desbloquear a conta/IP. */
    public function adminResetWarnings(Request $request): Response
    {
        $rawUid = $request->input('user_id');
        $userId = $rawUid !== null && (int) $rawUid > 0 ? (int) $rawUid : null;
        $ip = is_string($request->input('ip_address')) ? trim((string) $request->input('ip_address')) : null;
        $unblock = (bool) ($request->input('unblock_account') ?? true);
        if ($userId === null && ($ip === null || $ip === '')) {
            return Response::json(['error' => 'Informe o usuário ou o IP para zerar os alertas.'], 422);
        }
        $admin = $this->adminMeta($request);
        $deleted = $this->shield->resetUserWarnings($userId, $ip, $unblock, $admin['id'], $admin['name'], $admin['ip']);
        return Response::json(['ok' => true, 'deleted' => $deleted]);
    }

    /** @param array<string,mixed> $r @return array<string,mixed> */
    private function formatEvent(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'event_uid' => (string) $r['event_uid'],
            'ip_address' => (string) $r['ip_address'],
            'country' => $r['country'],
            'region' => $r['region'],
            'city' => $r['city'],
            'isp' => $r['isp'],
            'asn' => $r['asn'],
            'is_vpn_proxy' => (bool) $r['is_vpn_proxy'],
            'browser' => $r['browser'],
            'os' => $r['os'],
            'device_category' => $r['device_category'],
            'user_agent' => $r['user_agent'],
            'device_fingerprint_hash' => $r['device_fingerprint_hash'],
            'user_id' => $r['user_id'] !== null ? (int) $r['user_id'] : null,
            'user_name' => $r['user_name'],
            'user_email' => $r['user_email'],
            'route' => (string) $r['route'],
            'http_method' => (string) $r['http_method'],
            'request_count' => (int) $r['request_count'],
            'response_code' => (int) $r['response_code'],
            'category' => (string) $r['category'],
            'title' => (string) $r['title'],
            'evidence' => $r['evidence_json'] !== null ? json_decode((string) $r['evidence_json'], true) : null,
            'risk_score' => (int) $r['risk_score'],
            'risk_level' => (string) $r['risk_level'],
            'action_taken' => (string) $r['action_taken'],
            'is_false_positive' => (bool) $r['is_false_positive'],
            'created_at' => (string) $r['created_at'],
        ];
    }
}
