<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Core\Request;
use App\Core\Response;
use App\Services\SecurityShieldService;
use Throwable;

/**
 * Interceptor global leve do ALISSON SECURITY SHIELD.
 *
 * Roda em Application::run() ANTES e DEPOIS do Router::dispatch($request):
 * 1. Verifica IP blocklist / allowlist
 * 2. Verifica armadilhas Honeypot (sem dados reais)
 * 3. Inspeciona SQLi, XSS, Path Traversal, sondagem de arquivos sensiveis e scanners/clonadores
 * 4. Aplica rate limiting leve em memoria de arquivo (/tmp) por IP para proteger CPU e MySQL
 * 5. Apos o dispatch, observa respostas 401/403 (forca bruta, acesso admin indevido, bypass premium)
 *
 * Nunca bloqueia clientes legitimos por falsos positivos: ignora campos grandes de imagem/PDF/canvas
 * e respeita o modo configurado (monitor / balanced / strict).
 */
final class SecurityWafMiddleware
{
    private const SKIP_INSPECT_FIELDS = [
        'pdf_base64', 'pdf_a4_base64', 'pdf_a3_base64', 'image', 'imagem',
        'state_json', 'state', 'custom_logo_data', 'receipt_data', 'wizard_config',
        'pontos', 'grid', 'conteudo', 'mensagem', 'message', 'descricao', 'description',
    ];

    private const SQLI_PATTERNS = [
        '/\bunion\s+(all\s+)?select\b/i',
        '/\bselect\b.{1,60}\bfrom\b\s+information_schema\b/i',
        '/\b(sleep|benchmark|waitfor\s+delay)\s*\(/i',
        '/(?:\'|"|%27|%22)\s*(?:or|and)\s+(?:\d+\s*=\s*\d+|\'[^\']*\'\s*=\s*\'[^\']*\')/i',
        '/\b(?:drop|truncate|alter)\s+table\b/i',
        '/\binto\s+(?:outfile|dumpfile)\b/i',
        '/\bload_file\s*\(/i',
    ];

    private const XSS_PATTERNS = [
        '/<\s*script\b/i',
        '/javascript\s*:/i',
        '/\bon(?:error|load|mouseover|click|focus)\s*=\s*["\']?[^"\'>\s]/i',
        '/document\.(?:cookie|domain|location)/i',
        '/<\s*(?:iframe|object|embed)\b[^>]*src\s*=/i',
    ];

    private const SENSITIVE_PATH_PATTERNS = [
        '#(?:\.\./|%2e%2e|%252e%252e)#i',
        '#(?:/\.env\b|/\.git/|/etc/passwd|/proc/self|composer\.(?:json|lock)|schema\.sql|config\.php\b|wp-config\.php|backup\.sql)#i',
    ];

    private const SCANNER_UA_PATTERN = '/\b(sqlmap|nikto|nmap|masscan|gobuster|dirbuster|wfuzz|hydra|acunetix|nuclei|nessus|openvas|scrapy|httrack|havij|zgrab|wpscan)\b/i';

    private SecurityShieldService $shield;

    public function __construct()
    {
        $this->shield = new SecurityShieldService();
    }

    /** Executa ANTES do roteamento. Retorna Response se a requisicao for bloqueada/interceptada. */
    public function before(Request $request): ?Response
    {
        try {
            $path = $request->path;
            // Nunca interfere em health check, webhook oficial do Mercado Pago ou leitura do proprio aviso na tela
            if (
                $path === '/api/health'
                || $path === '/api/public/mercado-pago/webhook'
                || str_starts_with($path, '/api/security/warnings')
            ) {
                return null;
            }

            $settings = $this->shield->getSettings();
            if (empty($settings['shield_enabled'])) {
                return null;
            }

            $ip = $this->shield->resolveClientIp($request);
            $ipStatus = $this->shield->checkIpStatus($ip);

            // Allowlist sempre passa sem bloqueio
            if ($ipStatus['status'] === 'allowed') {
                return null;
            }

            // Bloqueio ativo de IP (manual ou temporario)
            if ($ipStatus['status'] === 'blocked') {
                $row = $ipStatus['row'];
                $expires = !empty($row['expires_at']) ? ' até ' . (string) $row['expires_at'] : '';
                $pendingWarn = $this->shield->getPendingUserWarning(null, $ip);
                return Response::json([
                    'error' => 'Acesso temporariamente bloqueado por medidas de segurança' . $expires . '.',
                    'code' => $pendingWarn && !empty($pendingWarn['blocked_account']) ? 'SECURITY_STRIKE_BLOCKED' : 'SECURITY_IP_BLOCKED',
                    'security_warning' => $pendingWarn,
                ], 403);
            }

            $mode = (string) ($settings['enforcement_mode'] ?? 'monitor');
            $rules = $this->shield->getRulesMap();

            // 1. Honeypots controlados (rotas-isca sem nenhum dado real)
            $hp = $this->shield->matchHoneypot($path);
            if ($hp !== null) {
                $rule = $rules['honeypot_trap'] ?? null;
                $shouldBlock = $this->shouldBlockRule($mode, $rule);
                $action = $shouldBlock ? 'blocked_honeypot' : 'monitored_honeypot';
                $this->shield->logEvent($request, [
                    'category' => 'honeypot',
                    'title' => 'Interação com Armadilha Digital (Honeypot: ' . (string) $hp['slug'] . ')',
                    'risk_weight' => (int) ($rule['risk_weight'] ?? 92),
                    'response_code' => 404,
                    'action_taken' => $action,
                    'evidence' => [
                        'honeypot_slug' => (string) $hp['slug'],
                        'resource_type' => (string) $hp['resource_type'],
                        'path' => $path,
                    ],
                ]);
                if ($shouldBlock && $mode === 'strict') {
                    $this->shield->addIpRule(
                        $ip,
                        'block',
                        'Bloqueio temporário automático: acesso a Honeypot (' . (string) $hp['slug'] . ')',
                        false,
                        (int) ($rule['block_minutes'] ?? $settings['auto_temp_block_minutes'] ?? 30),
                        null
                    );
                }
                return Response::json(['error' => 'Recurso não encontrado.'], 404);
            }

            // 2. Sondagem de arquivos sensiveis / Path Traversal na URL
            $rawUri = (string) ($_SERVER['REQUEST_URI'] ?? $path);
            foreach (self::SENSITIVE_PATH_PATTERNS as $pat) {
                if (preg_match($pat, $rawUri) === 1) {
                    $rule = $rules['sensitive_file_probe'] ?? null;
                    if ($rule === null || !empty($rule['enabled'])) {
                        $shouldBlock = $this->shouldBlockRule($mode, $rule);
                        $this->shield->logEvent($request, [
                            'category' => 'sensitive_file',
                            'title' => 'Tentativa de acesso a arquivo confidencial / Path Traversal',
                            'risk_weight' => (int) ($rule['risk_weight'] ?? 90),
                            'response_code' => $shouldBlock ? 403 : 404,
                            'action_taken' => $shouldBlock ? 'blocked_waf' : 'monitored',
                            'evidence' => ['uri' => $rawUri],
                        ]);
                        if ($shouldBlock) {
                            return Response::json(['error' => 'Requisição bloqueada por segurança.'], 403);
                        }
                    }
                    break;
                }
            }

            // 3. Scanners / Clonadores automatizados pelo User-Agent
            $ua = (string) ($request->headers['user-agent'] ?? '');
            if ($ua !== '' && preg_match(self::SCANNER_UA_PATTERN, $ua, $m) === 1) {
                $rule = $rules['automated_scanner'] ?? null;
                if ($rule === null || !empty($rule['enabled'])) {
                    $shouldBlock = $this->shouldBlockRule($mode, $rule);
                    $this->shield->logEvent($request, [
                        'category' => 'automated_scraping',
                        'title' => 'Ferramenta automatizada de varredura/clonagem detectada (' . $m[1] . ')',
                        'risk_weight' => (int) ($rule['risk_weight'] ?? 80),
                        'response_code' => $shouldBlock ? 403 : 200,
                        'action_taken' => $shouldBlock ? 'blocked_scanner' : 'monitored',
                        'evidence' => ['scanner' => $m[1], 'user_agent' => $ua],
                    ]);
                    if ($shouldBlock) {
                        return Response::json(['error' => 'Acesso automatizado não autorizado.'], 403);
                    }
                }
            }

            // 4. Inspecao WAF de SQLi e XSS (pula campos de imagem/base64/texto longo do editor)
            if (!str_starts_with($path, '/api/admin/security/')) {
                $wafHit = $this->inspectRequestPayload($request);
                if ($wafHit !== null) {
                    $ruleCode = $wafHit['type'] === 'sql_injection' ? 'sqli_detection' : 'xss_detection';
                    $rule = $rules[$ruleCode] ?? null;
                    if ($rule === null || !empty($rule['enabled'])) {
                        $shouldBlock = $this->shouldBlockRule($mode, $rule);
                        $this->shield->logEvent($request, [
                            'category' => $wafHit['type'],
                            'title' => $wafHit['type'] === 'sql_injection'
                                ? 'Tentativa de SQL Injection identificada'
                                : 'Tentativa de XSS / Injeção de Script identificada',
                            'risk_weight' => (int) ($rule['risk_weight'] ?? 80),
                            'response_code' => $shouldBlock ? 403 : 200,
                            'action_taken' => $shouldBlock ? 'blocked_waf' : 'monitored',
                            'evidence' => [
                                'field' => $wafHit['field'],
                                'sample' => $wafHit['sample'],
                                'rule' => $ruleCode,
                            ],
                        ]);
                        if ($shouldBlock) {
                            return Response::json(['error' => 'Conteúdo bloqueado pelo filtro de segurança.'], 403);
                        }
                    }
                }
            }

            // 5. Rate Limiting leve por IP (janela de 60s em arquivo temporario — 0 queries no MySQL em uso normal)
            $rateLimit = max(30, (int) ($settings['api_rate_limit_per_min'] ?? 180));
            $reqCount = $this->hitRateWindow('api_' . $ip, 60);
            if ($reqCount > $rateLimit) {
                $rule = $rules['api_rate_abuse'] ?? null;
                if ($rule === null || !empty($rule['enabled'])) {
                    $shouldBlock = $this->shouldBlockRule($mode, $rule);
                    // Evita logar a cada requisicao da mesma rajada (loga no estouro e a cada 25 hits)
                    if ($reqCount === $rateLimit + 1 || $reqCount % 25 === 0) {
                        $this->shield->logEvent($request, [
                            'category' => 'api_abuse',
                            'title' => "Rajada excessiva de requisições na API ({$reqCount} req/min)",
                            'risk_weight' => (int) ($rule['risk_weight'] ?? 52),
                            'request_count' => $reqCount,
                            'response_code' => $shouldBlock ? 429 : 200,
                            'action_taken' => $shouldBlock ? 'rate_limited_429' : 'monitored',
                            'evidence' => ['requests_per_min' => $reqCount, 'limit' => $rateLimit],
                        ]);
                    }
                    if ($shouldBlock) {
                        return Response::json([
                            'error' => 'Muitas requisições em pouco tempo. Aguarde alguns segundos e tente novamente.',
                            'code' => 'RATE_LIMITED',
                        ], 429);
                    }
                }
            }
        } catch (Throwable) {
            // Segurança nunca pode derrubar a disponibilidade da aplicacao
        }

        return null;
    }

    /** Executa DEPOIS do roteamento para observar respostas 401/403 (brute-force, acesso admin/premium indevido). */
    public function after(Request $request, Response $response): void
    {
        try {
            $status = $response->status;
            if ($status < 400 || $status === 404 || $status === 422) {
                return;
            }
            $settings = $this->shield->getSettings();
            if (empty($settings['shield_enabled'])) {
                return;
            }
            $path = $request->path;
            $ip = $this->shield->resolveClientIp($request);
            $rules = $this->shield->getRulesMap();
            $mode = (string) ($settings['enforcement_mode'] ?? 'monitor');

            // 1. Forca bruta em login / recuperacao de senha / confirmacao de codigo
            if (
                $status === 401
                && in_array($path, ['/api/auth/login', '/api/auth/reset-password', '/api/auth/register/confirm'], true)
            ) {
                $maxAttempts = max(3, (int) ($settings['login_max_attempts_15m'] ?? 10));
                $failCount = $this->hitRateWindow('authfail_' . $ip, 900);
                if ($failCount >= $maxAttempts) {
                    $rule = $rules['brute_force_login'] ?? null;
                    $shouldBlock = $this->shouldBlockRule($mode, $rule);
                    $action = $shouldBlock ? 'temp_blocked_ip' : 'monitored_bruteforce';
                    if ($failCount === $maxAttempts || $failCount % 5 === 0) {
                        $this->shield->logEvent($request, [
                            'category' => 'brute_force',
                            'title' => "Possível ataque de força bruta no login ({$failCount} falhas em 15 min)",
                            'risk_weight' => (int) ($rule['risk_weight'] ?? 68),
                            'request_count' => $failCount,
                            'response_code' => 401,
                            'action_taken' => $action,
                            'evidence' => [
                                'failed_attempts_15m' => $failCount,
                                'email_tried' => is_string($request->input('email')) ? (string) $request->input('email') : null,
                            ],
                        ]);
                    }
                    if ($shouldBlock && $failCount >= $maxAttempts) {
                        $ipStatus = $this->shield->checkIpStatus($ip);
                        if ($ipStatus['status'] === 'none') {
                            $this->shield->addIpRule(
                                $ip,
                                'block',
                                "Bloqueio temporário automático: {$failCount} tentativas falhas de login em 15 min",
                                false,
                                (int) ($rule['block_minutes'] ?? $settings['auto_temp_block_minutes'] ?? 20),
                                null
                            );
                        }
                    }
                }
                return;
            }

            // 2. Tentativa de acesso administrativo por conta comum
            if ($status === 403 && str_starts_with($path, '/api/admin/')) {
                $rule = $rules['admin_unauthorized'] ?? null;
                if ($rule === null || !empty($rule['enabled'])) {
                    $this->shield->logEvent($request, [
                        'category' => 'unauthorized_admin',
                        'title' => 'Tentativa de acesso não autorizado ao painel administrativo',
                        'risk_weight' => (int) ($rule['risk_weight'] ?? 85),
                        'response_code' => 403,
                        'action_taken' => 'denied_403',
                        'evidence' => ['route' => $path, 'method' => $request->method],
                    ]);
                }
                return;
            }

            // 3. Tentativa repetida de acessar recurso premium sem assinatura ou fora do plano
            if ($status === 403 && !str_starts_with($path, '/api/admin/') && !str_starts_with($path, '/api/auth/')) {
                $decoded = json_decode($response->body, true);
                $errMsg = is_array($decoded) ? (string) ($decoded['error'] ?? '') : '';
                if (
                    str_contains(strtolower($errMsg), 'plano')
                    || str_contains(strtolower($errMsg), 'expirou')
                    || (is_array($decoded) && isset($decoded['locked_aba']))
                ) {
                    $hits = $this->hitRateWindow('unpaid_' . $ip, 600);
                    $rule = $rules['unpaid_premium_bypass'] ?? null;
                    $threshold = max(2, (int) ($rule['threshold_count'] ?? 4));
                    if ($hits >= $threshold && ($hits === $threshold || $hits % 5 === 0)) {
                        $this->shield->logEvent($request, [
                            'category' => 'unauthorized_premium',
                            'title' => "Tentativa repetida de acessar funcionalidade paga sem assinatura ({$hits}×)",
                            'risk_weight' => (int) ($rule['risk_weight'] ?? 55),
                            'request_count' => $hits,
                            'response_code' => 403,
                            'action_taken' => 'denied_403',
                            'evidence' => [
                                'route' => $path,
                                'locked_aba' => is_array($decoded) ? ($decoded['locked_aba'] ?? null) : null,
                                'error' => $errMsg,
                            ],
                        ]);
                    }
                }
            }
        } catch (Throwable) {
        }
    }

    /** @param array<string,mixed>|null $rule */
    private function shouldBlockRule(string $globalMode, ?array $rule): bool
    {
        // Em modo 'monitor', o Shield registra e alerta tudo sem bloqueios automaticos agressivos (Secao 15)
        if ($globalMode === 'monitor') {
            return false;
        }
        if ($globalMode === 'strict') {
            return true;
        }
        // Modo 'balanced': respeita o modo configurado em cada regra individual
        return ($rule['mode'] ?? 'monitor') === 'block';
    }

    /** @return array{type:string,field:string,sample:string}|null */
    private function inspectRequestPayload(Request $request): ?array
    {
        $checkString = function (string $field, string $val): ?array {
            if (strlen($val) < 4 || strlen($val) > 8000) {
                return null;
            }
            foreach (self::SQLI_PATTERNS as $p) {
                if (preg_match($p, $val) === 1) {
                    return ['type' => 'sql_injection', 'field' => $field, 'sample' => mb_strimwidth($val, 0, 140, '…')];
                }
            }
            foreach (self::XSS_PATTERNS as $p) {
                if (preg_match($p, $val) === 1) {
                    return ['type' => 'xss', 'field' => $field, 'sample' => mb_strimwidth($val, 0, 140, '…')];
                }
            }
            return null;
        };

        $walk = function (array $arr, string $prefix, int $depth) use (&$walk, $checkString): ?array {
            if ($depth > 3) {
                return null;
            }
            $n = 0;
            foreach ($arr as $k => $v) {
                if (++$n > 40) {
                    break;
                }
                $keyLow = strtolower((string) $k);
                if (in_array($keyLow, self::SKIP_INSPECT_FIELDS, true)) {
                    continue;
                }
                $fullKey = $prefix === '' ? (string) $k : $prefix . '.' . $k;
                if (is_string($v)) {
                    $hit = $checkString($fullKey, $v);
                    if ($hit !== null) {
                        return $hit;
                    }
                } elseif (is_array($v)) {
                    $hit = $walk($v, $fullKey, $depth + 1);
                    if ($hit !== null) {
                        return $hit;
                    }
                }
            }
            return null;
        };

        $qHit = $walk($request->query, 'query', 0);
        if ($qHit !== null) {
            return $qHit;
        }
        return $walk($request->body, 'body', 0);
    }

    /** Contador deslizante leve em arquivo temporario (zero carga no banco em uso normal). */
    public function hitRateWindow(string $bucketKey, int $windowSec): int
    {
        $dir = sys_get_temp_dir() . DIRECTORY_SEPARATOR . 'alisson_shield_rl';
        if (!is_dir($dir)) {
            @mkdir($dir, 0750, true);
        }
        $file = $dir . DIRECTORY_SEPARATOR . hash('sha256', $bucketKey) . '.json';
        $now = time();
        $count = 1;

        $fp = @fopen($file, 'c+');
        if ($fp === false) {
            return 1;
        }
        if (@flock($fp, LOCK_EX)) {
            $raw = stream_get_contents($fp);
            $data = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
            if (is_array($data) && isset($data['start'], $data['count']) && ($now - (int) $data['start']) < $windowSec) {
                $count = (int) $data['count'] + 1;
                $start = (int) $data['start'];
            } else {
                $count = 1;
                $start = $now;
            }
            rewind($fp);
            ftruncate($fp, 0);
            fwrite($fp, json_encode(['start' => $start, 'count' => $count]));
            fflush($fp);
            flock($fp, LOCK_UN);
        }
        fclose($fp);
        return $count;
    }
}
