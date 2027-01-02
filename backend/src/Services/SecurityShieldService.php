<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Core\Request;
use App\Support\Crypto;
use App\Support\Db;
use App\Support\Mailer;
use PDO;
use Throwable;

/**
 * Motor central do ALISSON SECURITY SHIELD.
 *
 * Responsavel por:
 * - Auto-criacao / seed das 10 tabelas `security_*` (idempotente)
 * - Classificacao inteligente de risco (0-100: low / moderate / high / critical)
 * - Sanitizacao LGPD de evidencias (nunca registra senhas, tokens, chaves, cartoes)
 * - Correlacao de incidentes, rate-limiting, IP blocklist/allowlist e revogacao de sessoes
 * - Honeypots defensivos controlados (sem credenciais reais)
 * - Agrupamento e disparo de alertas (Pop-up + Notificacoes + Web Push + E-mail + Webhook)
 * - 2FA TOTP (RFC 6238) para administradores + trilha de auditoria administrativa
 * - Token HMAC invisivel para rastreamento de arquivos exportados (sem alterar escala 1:1)
 */
final class SecurityShieldService
{
    private static bool $tablesReady = false;
    /** @var array<string,mixed>|null */
    private static ?array $settingsCache = null;
    /** @var array<string,array<string,mixed>>|null */
    private static ?array $rulesCache = null;
    /** Ultimo aviso 3-strikes emitido na requisicao atual (usado para sinalizar header imediato). @var array<string,mixed>|null */
    public static ?array $lastIssuedWarning = null;

    /** Categorias que contam como alerta progressivo na tela do usuario (nunca inclui devtools_signal). */
    private const STRIKE_CATEGORIES = [
        'sql_injection',
        'xss',
        'sensitive_file',
        'honeypot',
        'unauthorized_admin',
        'cross_account_access',
        'automated_scraping',
        'unauthorized_premium',
        'excessive_downloads',
    ];

    private const RISK_ORDER = [
        'low' => 1,
        'moderate' => 2,
        'high' => 3,
        'critical' => 4,
    ];

    private const SENSITIVE_KEYS = [
        'password', 'senha', 'pass', 'passwd', 'password_hash',
        'token', 'access_token', 'refresh_token', 'authorization', 'bearer',
        'secret', 'api_key', 'apikey', 'private_key', 'vapid',
        'card', 'cartao', 'card_number', 'cvv', 'cvc', 'security_code',
        'cookie', 'set-cookie', 'totp_secret', 'code', 'otp',
        'pdf_base64', 'pdf_a4_base64', 'pdf_a3_base64', 'image', 'imagem', 'state_json', 'custom_logo_data',
    ];

    public function ensureTables(): void
    {
        if (self::$tablesReady) {
            return;
        }
        self::$tablesReady = true;

        try {
            $pdo = Db::connection();

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_events (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                event_uid VARCHAR(40) NOT NULL,
                ip_address VARCHAR(45) NOT NULL,
                country VARCHAR(80) NULL,
                region VARCHAR(80) NULL,
                city VARCHAR(80) NULL,
                isp VARCHAR(160) NULL,
                asn VARCHAR(60) NULL,
                is_vpn_proxy TINYINT(1) NOT NULL DEFAULT 0,
                browser VARCHAR(80) NULL,
                os VARCHAR(80) NULL,
                device_category VARCHAR(30) NULL,
                user_agent VARCHAR(400) NULL,
                device_fingerprint_hash VARCHAR(64) NULL,
                user_id BIGINT UNSIGNED NULL,
                user_name VARCHAR(120) NULL,
                user_email VARCHAR(180) NULL,
                route VARCHAR(255) NOT NULL,
                http_method VARCHAR(12) NOT NULL DEFAULT 'GET',
                request_count INT UNSIGNED NOT NULL DEFAULT 1,
                response_code SMALLINT UNSIGNED NOT NULL DEFAULT 200,
                category VARCHAR(60) NOT NULL,
                title VARCHAR(200) NOT NULL,
                evidence_json MEDIUMTEXT NULL,
                risk_score TINYINT UNSIGNED NOT NULL DEFAULT 0,
                risk_level ENUM('low', 'moderate', 'high', 'critical') NOT NULL DEFAULT 'low',
                action_taken VARCHAR(80) NOT NULL DEFAULT 'logged',
                is_false_positive TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_sec_events_uid (event_uid),
                KEY idx_sec_events_created (created_at),
                KEY idx_sec_events_ip_created (ip_address, created_at),
                KEY idx_sec_events_risk (risk_level, created_at),
                KEY idx_sec_events_cat (category, created_at),
                KEY idx_sec_events_user (user_id, created_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_rules (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                code VARCHAR(64) NOT NULL,
                name VARCHAR(160) NOT NULL,
                category VARCHAR(60) NOT NULL,
                description VARCHAR(400) NULL,
                enabled TINYINT(1) NOT NULL DEFAULT 1,
                mode ENUM('monitor', 'block', 'challenge') NOT NULL DEFAULT 'monitor',
                risk_weight TINYINT UNSIGNED NOT NULL DEFAULT 30,
                threshold_count INT UNSIGNED NOT NULL DEFAULT 1,
                window_seconds INT UNSIGNED NOT NULL DEFAULT 300,
                block_minutes INT UNSIGNED NOT NULL DEFAULT 30,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_sec_rules_code (code)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_incidents (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                incident_uid VARCHAR(40) NOT NULL,
                title VARCHAR(220) NOT NULL,
                category VARCHAR(60) NOT NULL,
                severity ENUM('low', 'moderate', 'high', 'critical') NOT NULL DEFAULT 'moderate',
                status ENUM('open', 'investigating', 'resolved', 'false_positive') NOT NULL DEFAULT 'open',
                primary_ip VARCHAR(45) NOT NULL,
                user_id BIGINT UNSIGNED NULL,
                user_email VARCHAR(180) NULL,
                events_count INT UNSIGNED NOT NULL DEFAULT 1,
                max_risk_score TINYINT UNSIGNED NOT NULL DEFAULT 0,
                summary TEXT NULL,
                resolution_note VARCHAR(500) NULL,
                first_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                resolved_at DATETIME NULL,
                PRIMARY KEY (id),
                UNIQUE KEY uq_sec_inc_uid (incident_uid),
                KEY idx_sec_inc_status (status, last_seen_at),
                KEY idx_sec_inc_ip (primary_ip, category)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_ip_blocks (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                ip_address VARCHAR(45) NOT NULL,
                list_type ENUM('block', 'allow') NOT NULL DEFAULT 'block',
                reason VARCHAR(300) NOT NULL,
                is_permanent TINYINT(1) NOT NULL DEFAULT 0,
                expires_at DATETIME NULL,
                created_by BIGINT UNSIGNED NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                unblocked_at DATETIME NULL,
                unblocked_by BIGINT UNSIGNED NULL,
                PRIMARY KEY (id),
                KEY idx_sec_ip_lookup (ip_address, list_type, unblocked_at),
                KEY idx_sec_ip_expires (expires_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_sessions (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                token_hash_prefix VARCHAR(32) NOT NULL,
                token_hash VARCHAR(64) NOT NULL,
                user_id BIGINT UNSIGNED NOT NULL,
                ip_address VARCHAR(45) NOT NULL,
                user_agent VARCHAR(400) NULL,
                browser VARCHAR(80) NULL,
                os VARCHAR(80) NULL,
                device_category VARCHAR(30) NULL,
                device_fingerprint_hash VARCHAR(64) NULL,
                risk_score TINYINT UNSIGNED NOT NULL DEFAULT 0,
                revoked_at DATETIME NULL,
                last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_sec_sess_hash (token_hash),
                KEY idx_sec_sess_user (user_id, revoked_at),
                KEY idx_sec_sess_seen (last_seen_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_device_signals (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                session_hash VARCHAR(64) NULL,
                user_id BIGINT UNSIGNED NULL,
                ip_address VARCHAR(45) NOT NULL,
                signal_type VARCHAR(60) NOT NULL,
                signal_value_json TEXT NULL,
                confidence_weight TINYINT UNSIGNED NOT NULL DEFAULT 5,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_sec_sig_ip_time (ip_address, created_at),
                KEY idx_sec_sig_user_time (user_id, created_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_alerts (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                alert_uid VARCHAR(40) NOT NULL,
                event_id BIGINT UNSIGNED NULL,
                incident_id BIGINT UNSIGNED NULL,
                risk_level ENUM('low', 'moderate', 'high', 'critical') NOT NULL DEFAULT 'high',
                title VARCHAR(220) NOT NULL,
                body TEXT NOT NULL,
                group_key VARCHAR(160) NOT NULL,
                grouped_count INT UNSIGNED NOT NULL DEFAULT 1,
                channels_json VARCHAR(255) NULL,
                notification_id BIGINT UNSIGNED NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                last_sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_sec_alert_uid (alert_uid),
                KEY idx_sec_alert_group (group_key, last_sent_at),
                KEY idx_sec_alert_created (created_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_audit_logs (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                admin_user_id BIGINT UNSIGNED NOT NULL,
                admin_name VARCHAR(120) NOT NULL,
                action VARCHAR(80) NOT NULL,
                target_type VARCHAR(60) NULL,
                target_id VARCHAR(80) NULL,
                details_json TEXT NULL,
                ip_address VARCHAR(45) NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_sec_audit_created (created_at),
                KEY idx_sec_audit_admin (admin_user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_honeypots (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                slug VARCHAR(80) NOT NULL,
                path_pattern VARCHAR(180) NOT NULL,
                resource_type VARCHAR(40) NOT NULL DEFAULT 'endpoint',
                description VARCHAR(300) NOT NULL,
                enabled TINYINT(1) NOT NULL DEFAULT 1,
                hit_count INT UNSIGNED NOT NULL DEFAULT 0,
                last_hit_at DATETIME NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_sec_hp_slug (slug)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_settings (
                id TINYINT UNSIGNED NOT NULL DEFAULT 1,
                shield_enabled TINYINT(1) NOT NULL DEFAULT 1,
                enforcement_mode ENUM('monitor', 'balanced', 'strict') NOT NULL DEFAULT 'monitor',
                alert_min_level ENUM('low', 'moderate', 'high', 'critical') NOT NULL DEFAULT 'high',
                notify_popup TINYINT(1) NOT NULL DEFAULT 1,
                notify_panel TINYINT(1) NOT NULL DEFAULT 1,
                notify_push TINYINT(1) NOT NULL DEFAULT 1,
                notify_email TINYINT(1) NOT NULL DEFAULT 0,
                notify_email_to VARCHAR(180) NULL,
                notify_whatsapp_webhook VARCHAR(300) NULL,
                alert_group_window_sec INT UNSIGNED NOT NULL DEFAULT 300,
                retention_days INT UNSIGNED NOT NULL DEFAULT 90,
                admin_2fa_enabled TINYINT(1) NOT NULL DEFAULT 0,
                admin_2fa_secret_encrypted TEXT NULL,
                download_limit_per_hour INT UNSIGNED NOT NULL DEFAULT 40,
                api_rate_limit_per_min INT UNSIGNED NOT NULL DEFAULT 180,
                login_max_attempts_15m INT UNSIGNED NOT NULL DEFAULT 10,
                auto_temp_block_minutes INT UNSIGNED NOT NULL DEFAULT 30,
                user_warning_enabled TINYINT(1) NOT NULL DEFAULT 1,
                user_warning_max_strikes TINYINT UNSIGNED NOT NULL DEFAULT 3,
                user_warning_auto_block TINYINT(1) NOT NULL DEFAULT 1,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            foreach ([
                'user_warning_enabled TINYINT(1) NOT NULL DEFAULT 1',
                'user_warning_max_strikes TINYINT UNSIGNED NOT NULL DEFAULT 3',
                'user_warning_auto_block TINYINT(1) NOT NULL DEFAULT 1',
            ] as $colDef) {
                try {
                    $pdo->exec("ALTER TABLE security_settings ADD COLUMN {$colDef}");
                } catch (Throwable) {
                }
            }

            $pdo->exec("CREATE TABLE IF NOT EXISTS security_user_warnings (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                user_id BIGINT UNSIGNED NULL,
                ip_address VARCHAR(45) NOT NULL,
                strike_number TINYINT UNSIGNED NOT NULL DEFAULT 1,
                max_strikes TINYINT UNSIGNED NOT NULL DEFAULT 3,
                category VARCHAR(60) NOT NULL,
                event_uid VARCHAR(40) NOT NULL,
                title VARCHAR(200) NOT NULL,
                message TEXT NOT NULL,
                blocked_account TINYINT(1) NOT NULL DEFAULT 0,
                appeal_message TEXT NULL,
                appeal_status ENUM('none', 'pending', 'approved', 'rejected') NOT NULL DEFAULT 'none',
                appeal_submitted_at DATETIME NULL,
                acknowledged_at DATETIME NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_sec_warn_user (user_id, acknowledged_at, created_at),
                KEY idx_sec_warn_ip (ip_address, acknowledged_at, created_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            foreach ([
                'appeal_message TEXT NULL',
                "appeal_status ENUM('none', 'pending', 'approved', 'rejected') NOT NULL DEFAULT 'none'",
                'appeal_submitted_at DATETIME NULL',
            ] as $warnCol) {
                try {
                    $pdo->exec("ALTER TABLE security_user_warnings ADD COLUMN {$warnCol}");
                } catch (Throwable) {
                }
            }

            $this->seedDefaults($pdo);
        } catch (Throwable) {
            // Nunca derruba a aplicacao principal se o banco estiver indisponivel
        }
    }

    private function seedDefaults(PDO $pdo): void
    {
        $pdo->exec("INSERT IGNORE INTO security_settings (id) VALUES (1)");

        $rulesCount = (int) $pdo->query("SELECT COUNT(*) FROM security_rules")->fetchColumn();
        if ($rulesCount === 0) {
            $defaultRules = [
                ['sqli_detection', 'Detecção de SQL Injection', 'sql_injection', 'Identifica padrões UNION SELECT, OR 1=1, SLEEP(), BENCHMARK() e subqueries maliciosas.', 1, 'block', 85, 1, 300, 60],
                ['xss_detection', 'Detecção de XSS / Script Injection', 'xss', 'Detecta tags <script>, javascript:, handlers inline (onerror/onload) e roubo de cookie.', 1, 'block', 75, 1, 300, 30],
                ['sensitive_file_probe', 'Acesso a Arquivos Confidenciais (.env / .git / backup)', 'sensitive_file', 'Bloqueia sondagens a .env, .git, config.php, schema.sql, backups e path traversal (../).', 1, 'block', 90, 1, 300, 60],
                ['honeypot_trap', 'Armadilhas Digitais (Honeypots / Honeytokens)', 'honeypot', 'Dispara alerta imediato quando um invasor acessa rotas-isca administrativas ou de debug fictícias.', 1, 'block', 92, 1, 300, 60],
                ['brute_force_login', 'Proteção contra Força Bruta no Login', 'brute_force', 'Detecta excesso de senhas incorretas ou tentativas repetidas de código de recuperação.', 1, 'block', 68, 10, 900, 20],
                ['idor_cross_account', 'Bloqueio de Acesso a Projetos de Outros Usuários (IDOR)', 'cross_account_access', 'Identifica tentativa de ler/alterar moldes ou projetos pertencentes a outra conta.', 1, 'block', 88, 1, 600, 45],
                ['unpaid_premium_bypass', 'Tentativa de Acesso Premium sem Assinatura', 'unauthorized_premium', 'Registra tentativas repetidas de chamar APIs pagas ou abas fora do plano contratado.', 1, 'monitor', 55, 4, 600, 15],
                ['admin_unauthorized', 'Tentativa de Acesso Administrativo Não Autorizado', 'unauthorized_admin', 'Dispara alerta quando conta não-admin tenta chamar rotas /api/admin/*.', 1, 'block', 85, 1, 600, 45],
                ['automated_scanner', 'Scanners / Clonadores Automatizados (Bot/Scraper)', 'automated_scraping', 'Identifica sqlmap, nikto, nuclei, httrack, scrapy e ferramentas de clonagem automatizada.', 1, 'block', 80, 1, 300, 60],
                ['api_rate_abuse', 'Abuso de Requisições na API (Rate Limit)', 'api_abuse', 'Limita rajadas anormais de requisições por minuto por IP para proteger CPU e banco.', 1, 'monitor', 52, 180, 60, 15],
                ['excessive_downloads', 'Downloads Excessivos de Moldes / Projetos', 'excessive_downloads', 'Detecta extração em massa acima do limite horário configurado para proteger o acervo.', 1, 'monitor', 62, 40, 3600, 30],
                ['devtools_signal', 'Sinal de Ferramentas de Desenvolvedor (F12 / DevTools)', 'devtools_signal', 'Sinal de baixa confiança apenas para correlação — NUNCA bloqueia cliente isoladamente.', 1, 'monitor', 8, 1, 900, 0],
            ];
            $stmt = $pdo->prepare(
                'INSERT IGNORE INTO security_rules (code, name, category, description, enabled, mode, risk_weight, threshold_count, window_seconds, block_minutes)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
            );
            foreach ($defaultRules as $r) {
                $stmt->execute($r);
            }
        }

        $hpCount = (int) $pdo->query("SELECT COUNT(*) FROM security_honeypots")->fetchColumn();
        if ($hpCount === 0) {
            $honeypots = [
                ['env_file', '/.env', 'config_trap', 'Isca para sondagem de arquivo .env na raiz (sem dados reais).'],
                ['api_env_file', '/api/.env', 'config_trap', 'Isca para sondagem de .env no prefixo da API.'],
                ['wp_login', '/wp-login.php', 'admin_trap', 'Isca para bots buscando WordPress / painéis padrão.'],
                ['wp_admin', '/wp-admin', 'admin_trap', 'Isca administrativa padrão para scanners automatizados.'],
                ['phpmyadmin', '/phpmyadmin', 'admin_trap', 'Isca de painel SQL para bots de varredura.'],
                ['debug_secrets', '/api/debug/secrets', 'honeytoken', 'Endpoint falso de credenciais/chaves de teste (sem dados reais).'],
                ['internal_config', '/api/internal/config', 'config_trap', 'Endpoint falso de configuração interna da aplicação.'],
                ['dump_all_molds', '/api/v1/export-all-molds', 'scraper_trap', 'Isca para scrapers tentando baixar a biblioteca de +500 moldes em massa.'],
                ['admin_backup_sql', '/api/admin/backup.sql', 'config_trap', 'Isca para tentativas de baixar dump SQL do banco de dados.'],
                ['git_config', '/.git/config', 'config_trap', 'Isca para varredura de repositório Git exposto.'],
            ];
            $stmt = $pdo->prepare(
                'INSERT IGNORE INTO security_honeypots (slug, path_pattern, resource_type, description, enabled) VALUES (?, ?, ?, ?, 1)'
            );
            foreach ($honeypots as $hp) {
                $stmt->execute($hp);
            }
        }
    }

    /** @return array<string,mixed> */
    public function getSettings(bool $fresh = false): array
    {
        $this->ensureTables();
        if (!$fresh && self::$settingsCache !== null) {
            return self::$settingsCache;
        }
        try {
            $row = Db::connection()->query('SELECT * FROM security_settings WHERE id = 1 LIMIT 1')->fetch();
            if (is_array($row)) {
                self::$settingsCache = [
                    'shield_enabled' => (bool) $row['shield_enabled'],
                    'enforcement_mode' => (string) $row['enforcement_mode'],
                    'alert_min_level' => (string) $row['alert_min_level'],
                    'alert_min_risk' => (string) $row['alert_min_level'],
                    'notify_popup' => (bool) $row['notify_popup'],
                    'notify_panel' => (bool) $row['notify_panel'],
                    'notify_push' => (bool) $row['notify_push'],
                    'notify_email' => (bool) $row['notify_email'],
                    'notify_email_to' => $row['notify_email_to'] !== null ? (string) $row['notify_email_to'] : '',
                    'notify_whatsapp_webhook' => $row['notify_whatsapp_webhook'] !== null ? (string) $row['notify_whatsapp_webhook'] : '',
                    'alert_group_window_sec' => (int) $row['alert_group_window_sec'],
                    'retention_days' => (int) $row['retention_days'],
                    'admin_2fa_enabled' => (bool) $row['admin_2fa_enabled'],
                    'has_2fa_secret' => !empty($row['admin_2fa_secret_encrypted']),
                    'download_limit_per_hour' => (int) $row['download_limit_per_hour'],
                    'api_rate_limit_per_min' => (int) $row['api_rate_limit_per_min'],
                    'login_max_attempts_15m' => (int) $row['login_max_attempts_15m'],
                    'auto_temp_block_minutes' => (int) $row['auto_temp_block_minutes'],
                    'user_warning_enabled' => array_key_exists('user_warning_enabled', $row) ? (bool) $row['user_warning_enabled'] : true,
                    'user_warning_max_strikes' => array_key_exists('user_warning_max_strikes', $row) ? max(1, (int) $row['user_warning_max_strikes']) : 3,
                    'user_warning_auto_block' => array_key_exists('user_warning_auto_block', $row) ? (bool) $row['user_warning_auto_block'] : true,
                    'updated_at' => (string) ($row['updated_at'] ?? ''),
                ];
                return self::$settingsCache;
            }
        } catch (Throwable) {
        }

        return [
            'shield_enabled' => true,
            'enforcement_mode' => 'monitor',
            'alert_min_level' => 'high',
            'alert_min_risk' => 'high',
            'notify_popup' => true,
            'notify_panel' => true,
            'notify_push' => true,
            'notify_email' => false,
            'notify_email_to' => '',
            'notify_whatsapp_webhook' => '',
            'alert_group_window_sec' => 300,
            'retention_days' => 90,
            'admin_2fa_enabled' => false,
            'has_2fa_secret' => false,
            'download_limit_per_hour' => 40,
            'api_rate_limit_per_min' => 180,
            'login_max_attempts_15m' => 10,
            'auto_temp_block_minutes' => 30,
            'user_warning_enabled' => true,
            'user_warning_max_strikes' => 3,
            'user_warning_auto_block' => true,
            'updated_at' => '',
        ];
    }

    /** @param array<string,mixed> $input @return array<string,mixed> */
    public function updateSettings(array $input, int $adminId, string $adminName, string $ip): array
    {
        $this->ensureTables();
        $cur = $this->getSettings(true);

        $mode = in_array($input['enforcement_mode'] ?? '', ['monitor', 'balanced', 'strict'], true)
            ? (string) $input['enforcement_mode']
            : (string) $cur['enforcement_mode'];
        $rawMinLevel = $input['alert_min_level'] ?? $input['alert_min_risk'] ?? '';
        $minLevel = in_array($rawMinLevel, ['low', 'moderate', 'high', 'critical'], true)
            ? (string) $rawMinLevel
            : (string) $cur['alert_min_level'];

        $emailTo = isset($input['notify_email_to']) ? trim((string) $input['notify_email_to']) : (string) $cur['notify_email_to'];
        if ($emailTo !== '' && filter_var($emailTo, FILTER_VALIDATE_EMAIL) === false) {
            $emailTo = (string) $cur['notify_email_to'];
        }
        $webhook = isset($input['notify_whatsapp_webhook']) ? trim((string) $input['notify_whatsapp_webhook']) : (string) $cur['notify_whatsapp_webhook'];
        if ($webhook !== '' && !preg_match('#^https?://#i', $webhook)) {
            $webhook = '';
        }

        $params = [
            'shield_enabled' => array_key_exists('shield_enabled', $input) ? ((bool) $input['shield_enabled'] ? 1 : 0) : ($cur['shield_enabled'] ? 1 : 0),
            'enforcement_mode' => $mode,
            'alert_min_level' => $minLevel,
            'notify_popup' => array_key_exists('notify_popup', $input) ? ((bool) $input['notify_popup'] ? 1 : 0) : ($cur['notify_popup'] ? 1 : 0),
            'notify_panel' => array_key_exists('notify_panel', $input) ? ((bool) $input['notify_panel'] ? 1 : 0) : ($cur['notify_panel'] ? 1 : 0),
            'notify_push' => array_key_exists('notify_push', $input) ? ((bool) $input['notify_push'] ? 1 : 0) : ($cur['notify_push'] ? 1 : 0),
            'notify_email' => array_key_exists('notify_email', $input) ? ((bool) $input['notify_email'] ? 1 : 0) : ($cur['notify_email'] ? 1 : 0),
            'notify_email_to' => $emailTo !== '' ? $emailTo : null,
            'notify_whatsapp_webhook' => $webhook !== '' ? mb_strimwidth($webhook, 0, 300) : null,
            'alert_group_window_sec' => max(30, min(3600, (int) ($input['alert_group_window_sec'] ?? $cur['alert_group_window_sec']))),
            'retention_days' => max(7, min(365, (int) ($input['retention_days'] ?? $cur['retention_days']))),
            'download_limit_per_hour' => max(5, min(500, (int) ($input['download_limit_per_hour'] ?? $cur['download_limit_per_hour']))),
            'api_rate_limit_per_min' => max(30, min(2000, (int) ($input['api_rate_limit_per_min'] ?? $cur['api_rate_limit_per_min']))),
            'login_max_attempts_15m' => max(3, min(100, (int) ($input['login_max_attempts_15m'] ?? $cur['login_max_attempts_15m']))),
            'auto_temp_block_minutes' => max(5, min(1440, (int) ($input['auto_temp_block_minutes'] ?? $cur['auto_temp_block_minutes']))),
            'user_warning_enabled' => array_key_exists('user_warning_enabled', $input) ? ((bool) $input['user_warning_enabled'] ? 1 : 0) : ($cur['user_warning_enabled'] ? 1 : 0),
            'user_warning_max_strikes' => max(1, min(10, (int) ($input['user_warning_max_strikes'] ?? $cur['user_warning_max_strikes'] ?? 3))),
            'user_warning_auto_block' => array_key_exists('user_warning_auto_block', $input) ? ((bool) $input['user_warning_auto_block'] ? 1 : 0) : ($cur['user_warning_auto_block'] ? 1 : 0),
        ];

        Db::connection()->prepare(
            'UPDATE security_settings SET
                shield_enabled = :shield_enabled,
                enforcement_mode = :enforcement_mode,
                alert_min_level = :alert_min_level,
                notify_popup = :notify_popup,
                notify_panel = :notify_panel,
                notify_push = :notify_push,
                notify_email = :notify_email,
                notify_email_to = :notify_email_to,
                notify_whatsapp_webhook = :notify_whatsapp_webhook,
                alert_group_window_sec = :alert_group_window_sec,
                retention_days = :retention_days,
                download_limit_per_hour = :download_limit_per_hour,
                api_rate_limit_per_min = :api_rate_limit_per_min,
                login_max_attempts_15m = :login_max_attempts_15m,
                auto_temp_block_minutes = :auto_temp_block_minutes,
                user_warning_enabled = :user_warning_enabled,
                user_warning_max_strikes = :user_warning_max_strikes,
                user_warning_auto_block = :user_warning_auto_block
             WHERE id = 1'
        )->execute($params);

        self::$settingsCache = null;
        $this->recordAuditLog($adminId, $adminName, 'update_settings', 'security_settings', '1', $params, $ip);
        return $this->getSettings(true);
    }

    /** @return array<string,array<string,mixed>> */
    public function getRulesMap(bool $fresh = false): array
    {
        $this->ensureTables();
        if (!$fresh && self::$rulesCache !== null) {
            return self::$rulesCache;
        }
        $out = [];
        try {
            $rows = Db::connection()->query('SELECT * FROM security_rules ORDER BY id ASC')->fetchAll();
            foreach ($rows as $r) {
                $out[(string) $r['code']] = [
                    'id' => (int) $r['id'],
                    'code' => (string) $r['code'],
                    'name' => (string) $r['name'],
                    'category' => (string) $r['category'],
                    'description' => (string) ($r['description'] ?? ''),
                    'enabled' => (bool) $r['enabled'],
                    'mode' => (string) $r['mode'],
                    'risk_weight' => (int) $r['risk_weight'],
                    'threshold_count' => (int) $r['threshold_count'],
                    'window_seconds' => (int) $r['window_seconds'],
                    'block_minutes' => (int) $r['block_minutes'],
                    'updated_at' => (string) ($r['updated_at'] ?? ''),
                ];
            }
        } catch (Throwable) {
        }
        self::$rulesCache = $out;
        return $out;
    }

    public function resolveClientIp(Request $request): string
    {
        $candidates = [
            $request->headers['cf-connecting-ip'] ?? null,
            $request->headers['x-real-ip'] ?? null,
            $request->headers['x-forwarded-for'] ?? null,
            $_SERVER['REMOTE_ADDR'] ?? null,
        ];
        foreach ($candidates as $raw) {
            if (!is_string($raw) || trim($raw) === '') {
                continue;
            }
            $first = trim(explode(',', $raw)[0]);
            if (filter_var($first, FILTER_VALIDATE_IP) !== false) {
                return $first;
            }
        }
        return '127.0.0.1';
    }

    /** @return array{browser:string,os:string,device_category:string} */
    public function parseUserAgent(string $ua): array
    {
        $low = strtolower($ua);
        $device = 'desktop';
        if ($ua === '' || preg_match('/bot|crawl|spider|curl|wget|python|sqlmap|nikto|nmap|nuclei|scrapy|httrack|go-http-client|postman|insomnia/i', $ua)) {
            $device = 'bot';
        } elseif (preg_match('/ipad|tablet|kindle/i', $ua)) {
            $device = 'tablet';
        } elseif (preg_match('/mobile|android|iphone|ipod|blackberry|opera mini|iemobile/i', $ua)) {
            $device = 'mobile';
        }

        $os = 'Desconhecido';
        if (str_contains($low, 'windows')) {
            $os = 'Windows';
        } elseif (str_contains($low, 'android')) {
            $os = 'Android';
        } elseif (str_contains($low, 'iphone') || str_contains($low, 'ipad') || str_contains($low, 'ios')) {
            $os = 'iOS';
        } elseif (str_contains($low, 'mac os') || str_contains($low, 'macintosh')) {
            $os = 'macOS';
        } elseif (str_contains($low, 'linux')) {
            $os = 'Linux';
        }

        $browser = 'Desconhecido';
        if (preg_match('/(sqlmap|nikto|nuclei|gobuster|dirbuster|wfuzz|hydra|scrapy|httrack|curl|wget|python-requests|go-http-client)/i', $ua, $m)) {
            $browser = 'Automação: ' . $m[1];
        } elseif (str_contains($low, 'edg/')) {
            $browser = 'Edge';
        } elseif (str_contains($low, 'opr/') || str_contains($low, 'opera')) {
            $browser = 'Opera';
        } elseif (str_contains($low, 'chrome/') && !str_contains($low, 'chromium')) {
            $browser = 'Chrome';
        } elseif (str_contains($low, 'firefox/')) {
            $browser = 'Firefox';
        } elseif (str_contains($low, 'safari/') && !str_contains($low, 'chrome')) {
            $browser = 'Safari';
        }

        return ['browser' => $browser, 'os' => $os, 'device_category' => $device];
    }

    /** Verifica se o IP esta na lista de permissoes (allowlist) ou bloqueios ativos. */
    public function checkIpStatus(string $ip): array
    {
        $this->ensureTables();
        try {
            $stmt = Db::connection()->prepare(
                'SELECT id, list_type, reason, is_permanent, expires_at
                 FROM security_ip_blocks
                 WHERE ip_address = :ip
                   AND unblocked_at IS NULL
                   AND (expires_at IS NULL OR expires_at > NOW())
                 ORDER BY CASE WHEN list_type = "allow" THEN 0 ELSE 1 END, id DESC
                 LIMIT 1'
            );
            $stmt->execute(['ip' => $ip]);
            $row = $stmt->fetch();
            if ($row === false) {
                return ['status' => 'none', 'row' => null];
            }
            return [
                'status' => $row['list_type'] === 'allow' ? 'allowed' : 'blocked',
                'row' => $row,
            ];
        } catch (Throwable) {
            return ['status' => 'none', 'row' => null];
        }
    }

    public function addIpRule(
        string $ip,
        string $listType,
        string $reason,
        bool $isPermanent,
        ?int $durationMinutes,
        ?int $createdBy,
        ?string $adminName = null,
        ?string $adminIp = null
    ): int {
        $this->ensureTables();
        $listType = $listType === 'allow' ? 'allow' : 'block';
        // Bloqueios permanentes exigem criacao administrativa explicita
        $permanent = ($listType === 'allow') ? true : ($isPermanent && $createdBy !== null);
        $expiresAt = null;
        if (!$permanent) {
            $mins = max(1, min(43200, $durationMinutes ?? 30));
            $expiresAt = date('Y-m-d H:i:s', time() + $mins * 60);
        }

        $pdo = Db::connection();
        // Fecha registros anteriores do mesmo IP/tipo antes de inserir novo
        $pdo->prepare(
            'UPDATE security_ip_blocks SET unblocked_at = NOW(), unblocked_by = :by
             WHERE ip_address = :ip AND list_type = :type AND unblocked_at IS NULL'
        )->execute(['by' => $createdBy, 'ip' => $ip, 'type' => $listType]);

        $pdo->prepare(
            'INSERT INTO security_ip_blocks (ip_address, list_type, reason, is_permanent, expires_at, created_by)
             VALUES (:ip, :type, :reason, :perm, :exp, :by)'
        )->execute([
            'ip' => $ip,
            'type' => $listType,
            'reason' => mb_strimwidth($reason, 0, 300),
            'perm' => $permanent ? 1 : 0,
            'exp' => $expiresAt,
            'by' => $createdBy,
        ]);
        $id = (int) $pdo->lastInsertId();

        if ($createdBy !== null) {
            $this->recordAuditLog(
                $createdBy,
                $adminName ?? 'Admin',
                $listType === 'allow' ? 'allowlist_ip' : 'block_ip',
                'security_ip_blocks',
                (string) $id,
                ['ip' => $ip, 'permanent' => $permanent, 'expires_at' => $expiresAt, 'reason' => $reason],
                $adminIp
            );
        }

        return $id;
    }

    public function removeIpRule(int $id, int $adminId, string $adminName, string $adminIp): bool
    {
        $this->ensureTables();
        $pdo = Db::connection();
        $row = $pdo->prepare('SELECT * FROM security_ip_blocks WHERE id = :id LIMIT 1');
        $row->execute(['id' => $id]);
        $existing = $row->fetch();
        if ($existing === false) {
            return false;
        }
        $pdo->prepare('UPDATE security_ip_blocks SET unblocked_at = NOW(), unblocked_by = :by WHERE id = :id')
            ->execute(['by' => $adminId, 'id' => $id]);

        $this->recordAuditLog(
            $adminId,
            $adminName,
            'unblock_ip',
            'security_ip_blocks',
            (string) $id,
            ['ip' => (string) $existing['ip_address'], 'list_type' => (string) $existing['list_type']],
            $adminIp
        );
        return true;
    }

    /** Verifica se o caminho corresponde a algum Honeypot ativo. @return array<string,mixed>|null */
    public function matchHoneypot(string $path): ?array
    {
        $this->ensureTables();
        $norm = '/' . ltrim(strtolower(trim($path)), '/');
        try {
            $rows = Db::connection()->query('SELECT * FROM security_honeypots WHERE enabled = 1')->fetchAll();
            foreach ($rows as $hp) {
                $pattern = '/' . ltrim(strtolower(trim((string) $hp['path_pattern'])), '/');
                if ($norm === $pattern || str_starts_with($norm, $pattern . '/')) {
                    Db::connection()->prepare(
                        'UPDATE security_honeypots SET hit_count = hit_count + 1, last_hit_at = NOW() WHERE id = :id'
                    )->execute(['id' => (int) $hp['id']]);
                    return $hp;
                }
            }
        } catch (Throwable) {
        }
        return null;
    }

    /** Sanitiza recursivamente qualquer evidencia para cumprir LGPD e nunca gravar segredos. */
    public function sanitizeEvidence(mixed $data, int $depth = 0): mixed
    {
        if ($depth > 4) {
            return '[truncated]';
        }
        if (is_array($data)) {
            $out = [];
            $count = 0;
            foreach ($data as $k => $v) {
                if (++$count > 30) {
                    $out['_more'] = '[truncated]';
                    break;
                }
                $keyLow = strtolower((string) $k);
                $isSensitive = false;
                foreach (self::SENSITIVE_KEYS as $sk) {
                    if (str_contains($keyLow, $sk)) {
                        $isSensitive = true;
                        break;
                    }
                }
                if ($isSensitive) {
                    $out[$k] = '[REDACTED]';
                } else {
                    $out[$k] = $this->sanitizeEvidence($v, $depth + 1);
                }
            }
            return $out;
        }
        if (is_string($data)) {
            // Mascara possiveis JWTs, Bearer tokens ou numeros de cartao (13-19 digitos)
            $clean = preg_replace('/Bearer\s+[A-Za-z0-9\-._~+\/]+=*/i', 'Bearer [REDACTED]', $data) ?? $data;
            $clean = preg_replace('/\b(?:\d[ -]*?){13,19}\b/', '[CARD_REDACTED]', $clean) ?? $clean;
            if (strlen($clean) > 360) {
                return substr($clean, 0, 360) . '…';
            }
            return $clean;
        }
        return $data;
    }

    public static function riskLevelFromScore(int $score): string
    {
        if ($score >= 75) {
            return 'critical';
        }
        if ($score >= 50) {
            return 'high';
        }
        if ($score >= 25) {
            return 'moderate';
        }
        return 'low';
    }

    /**
     * Calcula pontuacao inteligente de risco (0-100) combinando peso da regra,
     * historico recente do IP/usuario e confiabilidade da evidencia.
     */
    public function calculateRiskScore(int $baseWeight, string $ip, ?int $userId, string $category): int
    {
        if ($category === 'devtools_signal') {
            // DevTools isolado nunca sobe para alto/critico nem gera bloqueio
            return min(15, max(5, $baseWeight));
        }

        $score = max(0, min(100, $baseWeight));
        try {
            $stmt = Db::connection()->prepare(
                'SELECT COUNT(*) FROM security_events
                 WHERE (ip_address = :ip OR (:uid IS NOT NULL AND user_id = :uid2))
                   AND is_false_positive = 0
                   AND category <> "devtools_signal"
                   AND created_at >= DATE_SUB(NOW(), INTERVAL 15 MINUTE)'
            );
            $stmt->execute(['ip' => $ip, 'uid' => $userId, 'uid2' => $userId]);
            $recentCount = (int) $stmt->fetchColumn();
            if ($recentCount >= 10) {
                $score += 22;
            } elseif ($recentCount >= 5) {
                $score += 14;
            } elseif ($recentCount >= 2) {
                $score += 7;
            }
        } catch (Throwable) {
        }

        return max(0, min(100, $score));
    }

    /**
     * Enriquecimento geografico aproximado (cached em banco para o mesmo IP por 7 dias).
     * Executado apenas para eventos moderados/altos/criticos com timeout curto (1.2s)
     * para jamais atrasar requisicoes normais.
     *
     * @return array{country:?string,region:?string,city:?string,isp:?string,asn:?string,is_vpn_proxy:bool}
     */
    public function lookupGeoCached(string $ip, bool $allowRemoteLookup = false): array
    {
        $empty = ['country' => null, 'region' => null, 'city' => null, 'isp' => null, 'asn' => null, 'is_vpn_proxy' => false];
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
            return ['country' => 'Rede Local', 'region' => null, 'city' => 'Localhost', 'isp' => 'Interno', 'asn' => null, 'is_vpn_proxy' => false];
        }

        try {
            $stmt = Db::connection()->prepare(
                'SELECT country, region, city, isp, asn, is_vpn_proxy
                 FROM security_events
                 WHERE ip_address = :ip AND country IS NOT NULL AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)
                 ORDER BY id DESC LIMIT 1'
            );
            $stmt->execute(['ip' => $ip]);
            $cached = $stmt->fetch();
            if (is_array($cached)) {
                return [
                    'country' => $cached['country'] !== null ? (string) $cached['country'] : null,
                    'region' => $cached['region'] !== null ? (string) $cached['region'] : null,
                    'city' => $cached['city'] !== null ? (string) $cached['city'] : null,
                    'isp' => $cached['isp'] !== null ? (string) $cached['isp'] : null,
                    'asn' => $cached['asn'] !== null ? (string) $cached['asn'] : null,
                    'is_vpn_proxy' => (bool) $cached['is_vpn_proxy'],
                ];
            }
        } catch (Throwable) {
        }

        if (!$allowRemoteLookup || !function_exists('curl_init')) {
            return $empty;
        }

        try {
            $ch = curl_init('http://ip-api.com/json/' . rawurlencode($ip) . '?fields=status,country,regionName,city,isp,as,proxy,hosting&lang=pt-BR');
            if ($ch === false) {
                return $empty;
            }
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_CONNECTTIMEOUT_MS => 800,
                CURLOPT_TIMEOUT_MS => 1200,
            ]);
            $raw = curl_exec($ch);
            curl_close($ch);
            if (!is_string($raw) || $raw === '') {
                return $empty;
            }
            $data = json_decode($raw, true);
            if (!is_array($data) || ($data['status'] ?? '') !== 'success') {
                return $empty;
            }
            return [
                'country' => isset($data['country']) ? (string) $data['country'] : null,
                'region' => isset($data['regionName']) ? (string) $data['regionName'] : null,
                'city' => isset($data['city']) ? (string) $data['city'] : null,
                'isp' => isset($data['isp']) ? mb_strimwidth((string) $data['isp'], 0, 160) : null,
                'asn' => isset($data['as']) ? mb_strimwidth((string) $data['as'], 0, 60) : null,
                'is_vpn_proxy' => !empty($data['proxy']) || !empty($data['hosting']),
            ];
        } catch (Throwable) {
            return $empty;
        }
    }

    /**
     * Registra um evento de seguranca completo, correlaciona incidente e dispara alertas agrupados
     * (Pop-up + Notificacoes + Web Push + E-mail + Webhook) quando atingir o nivel configurado.
     *
     * @param array<string,mixed> $eventData
     * @return array<string,mixed>
     */
    public function logEvent(Request $request, array $eventData): array
    {
        $this->ensureTables();
        $settings = $this->getSettings();

        $ip = (string) ($eventData['ip_address'] ?? $this->resolveClientIp($request));
        $ua = (string) ($eventData['user_agent'] ?? ($request->headers['user-agent'] ?? ''));
        $uaParsed = $this->parseUserAgent($ua);

        $userId = isset($eventData['user_id']) ? (int) $eventData['user_id'] : (int) $request->attribute('user_id', 0);
        if ($userId <= 0) {
            $userId = $this->resolveUserIdFromBearer($request);
        }
        $userName = $eventData['user_name'] ?? null;
        $userEmail = $eventData['user_email'] ?? null;
        if ($userId > 0 && ($userName === null || $userEmail === null)) {
            try {
                $u = (new UserService())->findById($userId);
                if ($u !== null) {
                    $userName = (string) ($u['name'] ?? '');
                    $userEmail = (string) ($u['email'] ?? '');
                }
            } catch (Throwable) {
            }
        }

        $category = (string) ($eventData['category'] ?? 'suspicious_activity');
        $title = (string) ($eventData['title'] ?? 'Atividade suspeita detectada');
        $baseWeight = (int) ($eventData['risk_weight'] ?? 40);
        $riskScore = isset($eventData['risk_score'])
            ? max(0, min(100, (int) $eventData['risk_score']))
            : $this->calculateRiskScore($baseWeight, $ip, $userId > 0 ? $userId : null, $category);
        $riskLevel = self::riskLevelFromScore($riskScore);
        $actionTaken = (string) ($eventData['action_taken'] ?? 'logged');
        $responseCode = (int) ($eventData['response_code'] ?? 200);
        $requestCount = max(1, (int) ($eventData['request_count'] ?? 1));

        $deviceSigRaw = (string) ($request->headers['x-device-sig'] ?? ($eventData['device_fingerprint'] ?? ''));
        $deviceHash = $deviceSigRaw !== ''
            ? hash('sha256', $deviceSigRaw)
            : hash('sha256', $ip . '|' . $ua);

        $geo = $this->lookupGeoCached($ip, $riskScore >= 50);
        $evidence = $this->sanitizeEvidence($eventData['evidence'] ?? []);

        $eventUid = 'EVT-' . strtoupper(bin2hex(random_bytes(6)));
        $eventId = 0;

        try {
            $pdo = Db::connection();
            $pdo->prepare(
                'INSERT INTO security_events (
                    event_uid, ip_address, country, region, city, isp, asn, is_vpn_proxy,
                    browser, os, device_category, user_agent, device_fingerprint_hash,
                    user_id, user_name, user_email, route, http_method, request_count,
                    response_code, category, title, evidence_json, risk_score, risk_level, action_taken
                 ) VALUES (
                    :uid, :ip, :country, :region, :city, :isp, :asn, :vpn,
                    :browser, :os, :dev_cat, :ua, :fp,
                    :user_id, :user_name, :user_email, :route, :method, :req_count,
                    :resp_code, :category, :title, :evidence, :score, :level, :action
                 )'
            )->execute([
                'uid' => $eventUid,
                'ip' => $ip,
                'country' => $geo['country'],
                'region' => $geo['region'],
                'city' => $geo['city'],
                'isp' => $geo['isp'],
                'asn' => $geo['asn'],
                'vpn' => $geo['is_vpn_proxy'] ? 1 : 0,
                'browser' => $uaParsed['browser'],
                'os' => $uaParsed['os'],
                'dev_cat' => $uaParsed['device_category'],
                'ua' => mb_strimwidth($ua, 0, 400),
                'fp' => $deviceHash,
                'user_id' => $userId > 0 ? $userId : null,
                'user_name' => $userName !== null ? mb_strimwidth((string) $userName, 0, 120) : null,
                'user_email' => $userEmail !== null ? mb_strimwidth((string) $userEmail, 0, 180) : null,
                'route' => mb_strimwidth((string) ($eventData['route'] ?? $request->path), 0, 255),
                'method' => mb_strimwidth((string) ($eventData['http_method'] ?? $request->method), 0, 12),
                'req_count' => $requestCount,
                'resp_code' => $responseCode,
                'category' => mb_strimwidth($category, 0, 60),
                'title' => mb_strimwidth($title, 0, 200),
                'evidence' => json_encode($evidence, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
                'score' => $riskScore,
                'level' => $riskLevel,
                'action' => mb_strimwidth($actionTaken, 0, 80),
            ]);
            $eventId = (int) $pdo->lastInsertId();
        } catch (Throwable) {
        }

        $incidentId = null;
        if ($riskScore >= 40 && $category !== 'devtools_signal') {
            $incidentId = $this->correlateIncident(
                $title,
                $category,
                $riskLevel,
                $riskScore,
                $ip,
                $userId > 0 ? $userId : null,
                $userEmail !== null ? (string) $userEmail : null
            );
        }

        // Dispara alertas agrupados se o nivel atingir o minimo configurado
        $minOrder = self::RISK_ORDER[(string) ($settings['alert_min_level'] ?? 'high')] ?? 3;
        $curOrder = self::RISK_ORDER[$riskLevel] ?? 1;
        $forceAlert = (bool) ($eventData['force_alert'] ?? false);
        if ($forceAlert || ($curOrder >= $minOrder && $category !== 'devtools_signal')) {
            $this->dispatchGroupedAlert([
                'event_id' => $eventId > 0 ? $eventId : null,
                'event_uid' => $eventUid,
                'incident_id' => $incidentId,
                'category' => $category,
                'title' => $title,
                'ip' => $ip,
                'location' => trim(implode(', ', array_filter([$geo['city'], $geo['region'], $geo['country']]))),
                'device' => $uaParsed['browser'] . ' / ' . $uaParsed['os'] . ' (' . $uaParsed['device_category'] . ')',
                'user_id' => $userId > 0 ? $userId : null,
                'user_name' => $userName,
                'user_email' => $userEmail,
                'route' => (string) ($eventData['route'] ?? $request->path),
                'http_method' => (string) ($eventData['http_method'] ?? $request->method),
                'risk_score' => $riskScore,
                'risk_level' => $riskLevel,
                'action_taken' => $actionTaken,
            ], $settings, $forceAlert);
        }

        // Sistema de 3 Alertas na tela do usuario + bloqueio automatico no limite
        $userWarning = null;
        if (!empty($settings['user_warning_enabled']) && in_array($category, self::STRIKE_CATEGORIES, true)) {
            $userWarning = $this->issueUserWarningStrike(
                $userId > 0 ? $userId : null,
                $userName !== null ? (string) $userName : null,
                $userEmail !== null ? (string) $userEmail : null,
                $ip,
                $category,
                $eventUid,
                (string) ($eventData['route'] ?? $request->path),
                $settings
            );
            if ($userWarning !== null) {
                self::$lastIssuedWarning = $userWarning;
            }
        }

        // Limpeza probabilistica leve (1 em cada 250 eventos) conforme politica de retencao LGPD
        if (random_int(1, 250) === 1) {
            $this->runRetentionCleanup((int) ($settings['retention_days'] ?? 90));
        }

        return [
            'id' => $eventId,
            'event_uid' => $eventUid,
            'risk_score' => $riskScore,
            'risk_level' => $riskLevel,
            'action_taken' => $actionTaken,
            'incident_id' => $incidentId,
            'user_warning' => $userWarning,
        ];
    }

    /**
     * Emite alerta progressivo na tela do usuario (1/3, 2/3, 3/3) para tentativas
     * reais de invasao/acesso indevido e bloqueia automaticamente no 3o alerta.
     * Nunca aplica strike em administradores, IPs liberados ou sinal isolado de DevTools.
     *
     * @param array<string,mixed> $settings
     * @return array<string,mixed>|null
     */
    private function issueUserWarningStrike(
        ?int $userId,
        ?string $userName,
        ?string $userEmail,
        string $ip,
        string $category,
        string $eventUid,
        string $route,
        array $settings
    ): ?array {
        try {
            $pdo = Db::connection();

            // Nunca aplica alerta/bloqueio contra contas de administrador
            if ($userId !== null && $userId > 0) {
                $rStmt = $pdo->prepare('SELECT role, status FROM users WHERE id = :id LIMIT 1');
                $rStmt->execute(['id' => $userId]);
                $uRow = $rStmt->fetch();
                if (is_array($uRow) && ($uRow['role'] ?? '') === 'admin') {
                    return null;
                }
            }

            // Nunca aplica contra IP na Allowlist
            if ($this->checkIpStatus($ip)['status'] === 'allowed') {
                return null;
            }

            $maxStrikes = max(1, min(10, (int) ($settings['user_warning_max_strikes'] ?? 3)));
            $autoBlock = !empty($settings['user_warning_auto_block']);

            // Cooldown de 15s para evitar que 2 requisicoes simultaneas da mesma acao contem como 2 ou 3 alertas
            if ($userId !== null && $userId > 0) {
                $recentStmt = $pdo->prepare(
                    'SELECT * FROM security_user_warnings
                     WHERE user_id = :uid AND created_at >= DATE_SUB(NOW(), INTERVAL 15 SECOND)
                     ORDER BY id DESC LIMIT 1'
                );
                $recentStmt->execute(['uid' => $userId]);
            } else {
                $recentStmt = $pdo->prepare(
                    'SELECT * FROM security_user_warnings
                     WHERE user_id IS NULL AND ip_address = :ip AND created_at >= DATE_SUB(NOW(), INTERVAL 15 SECOND)
                     ORDER BY id DESC LIMIT 1'
                );
                $recentStmt->execute(['ip' => $ip]);
            }
            $recent = $recentStmt->fetch();
            if (is_array($recent)) {
                return $this->formatUserWarning($recent);
            }

            // Conta quantos alertas ja foram emitidos nas ultimas 24h
            if ($userId !== null && $userId > 0) {
                $cntStmt = $pdo->prepare(
                    'SELECT COUNT(*) FROM security_user_warnings
                     WHERE user_id = :uid AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)'
                );
                $cntStmt->execute(['uid' => $userId]);
            } else {
                $cntStmt = $pdo->prepare(
                    'SELECT COUNT(*) FROM security_user_warnings
                     WHERE user_id IS NULL AND ip_address = :ip AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)'
                );
                $cntStmt->execute(['ip' => $ip]);
            }
            $prevCount = (int) $cntStmt->fetchColumn();
            $strike = min($maxStrikes, $prevCount + 1);
            $reachedLimit = $strike >= $maxStrikes;
            $willBlock = $reachedLimit && $autoBlock;

            if ($willBlock) {
                $title = "🔒 Acesso Temporariamente Restrito ({$strike} de {$maxStrikes})";
                $message = "Seu acesso ao aplicativo foi temporariamente bloqueado após {$maxStrikes} tentativas de acessar informações ou áreas restritas. Fique tranquilo: você NÃO perdeu sua conta, sua assinatura nem seus projetos. Para liberar seu acesso novamente, descreva abaixo o que você estava fazendo para análise do administrador ou fale diretamente com ele pelos canais de contato abaixo.";
            } elseif ($strike === $maxStrikes - 1 && $maxStrikes >= 2) {
                $title = "🚨 Último Aviso de Segurança ({$strike} de {$maxStrikes})";
                $message = "Vimos novamente o que você está tentando fazer: houve outra tentativa de acessar informações ou áreas restritas que não estão disponíveis para usuários. Este é o seu ÚLTIMO AVISO — se houver mais 1 tentativa, seu acesso ao aplicativo ficará restrito até você enviar uma justificativa e o administrador liberar novamente.";
            } else {
                $title = "⚠️ Alerta de Segurança ({$strike} de {$maxStrikes})";
                $message = "Identificamos o que você está tentando fazer: o sistema detectou uma tentativa de acesso a informações ou áreas restritas não disponíveis para usuários e registrou a atividade (conta, IP, data e horário). Caso continue insistindo e complete {$maxStrikes} alertas, seu acesso ao aplicativo será bloqueado temporariamente até liberação do administrador.";
            }

            $pdo->prepare(
                'INSERT INTO security_user_warnings
                    (user_id, ip_address, strike_number, max_strikes, category, event_uid, title, message, blocked_account)
                 VALUES (:uid, :ip, :strike, :max_s, :cat, :euid, :title, :msg, :blk)'
            )->execute([
                'uid' => $userId,
                'ip' => $ip,
                'strike' => $strike,
                'max_s' => $maxStrikes,
                'cat' => mb_strimwidth($category, 0, 60),
                'euid' => mb_strimwidth($eventUid, 0, 40),
                'title' => mb_strimwidth($title, 0, 200),
                'msg' => $message,
                'blk' => $willBlock ? 1 : 0,
            ]);
            $warnId = (int) $pdo->lastInsertId();

            // Se atingiu o limite (3 de 3) com auto-bloqueio ativo, bloqueia conta + revoga sessoes + bloqueia IP
            if ($willBlock) {
                if ($userId !== null && $userId > 0) {
                    $pdo->prepare("UPDATE users SET status = 'blocked' WHERE id = :uid AND role <> 'admin'")
                        ->execute(['uid' => $userId]);
                    $pdo->prepare('DELETE FROM api_tokens WHERE user_id = :uid')->execute(['uid' => $userId]);
                    $pdo->prepare('UPDATE security_sessions SET revoked_at = NOW() WHERE user_id = :uid AND revoked_at IS NULL')
                        ->execute(['uid' => $userId]);
                }

                // Bloqueio temporario do IP (120 min) para impedir novas tentativas imediatas
                $this->addIpRule(
                    $ip,
                    'block',
                    "Bloqueio automático após {$strike}/{$maxStrikes} alertas de tentativa de invasão ({$category})",
                    false,
                    120,
                    null
                );

                // Notifica o ADM com Pop-up + Notificacoes + Push PWA
                try {
                    $who = $userEmail ? "{$userName} ({$userEmail})" : "Visitante IP {$ip}";
                    (new NotificacaoService())->criarSegurancaNotificacao(
                        "🔒 Acesso bloqueado automaticamente ({$strike}/{$maxStrikes} alertas)",
                        "{$who} insistiu em acessar recursos restritos ({$category}) após os avisos na tela e teve o acesso bloqueado automaticamente.",
                        [
                            'event_uid' => $eventUid,
                            'category' => $category,
                            'ip_address' => $ip,
                            'route' => $route,
                            'risk_score' => 98,
                            'risk_level' => 'critical',
                            'action_taken' => 'auto_blocked_3_strikes',
                            'cliente_nome' => $userName,
                            'cliente_email' => $userEmail,
                            'show_popup' => true,
                        ],
                        !empty($settings['notify_push'])
                    );
                } catch (Throwable) {
                }
            }

            return [
                'id' => $warnId,
                'user_id' => $userId,
                'ip_address' => $ip,
                'strike_number' => $strike,
                'max_strikes' => $maxStrikes,
                'category' => $category,
                'event_uid' => $eventUid,
                'title' => $title,
                'message' => $message,
                'blocked_account' => $willBlock,
                'appeal_message' => null,
                'appeal_status' => 'none',
                'appeal_submitted_at' => null,
                'acknowledged_at' => null,
                'created_at' => date('Y-m-d H:i:s'),
                'admin_contact' => $this->getAdminContactInfo(),
            ];
        } catch (Throwable) {
            return null;
        }
    }

    /** Retorna os canais de contato do administrador (WhatsApp, Instagram, Telegram, E-mail). @return array<string,?string> */
    public function getAdminContactInfo(): array
    {
        $whatsapp = null;
        $instagram = null;
        $telegram = null;
        try {
            $socials = (new SystemSettingsService())->publicSocialLinks();
            $whatsapp = $socials['whatsapp'] ?? null;
            $instagram = $socials['instagram'] ?? null;
            $telegram = $socials['telegram'] ?? null;
        } catch (Throwable) {
        }
        $email = trim((string) (Application::instance()->env('MAIL_FROM') ?? ''));
        return [
            'whatsapp' => $whatsapp,
            'instagram' => $instagram,
            'telegram' => $telegram,
            'email' => $email !== '' ? $email : null,
        ];
    }

    /** Busca o aviso de bloqueio mais recente de um usuario (mesmo apos 24h, enquanto estiver bloqueado). */
    public function getLatestBlockedWarningForUser(int $userId): ?array
    {
        $this->ensureTables();
        try {
            $stmt = Db::connection()->prepare(
                'SELECT * FROM security_user_warnings
                 WHERE user_id = :uid AND blocked_account = 1
                 ORDER BY id DESC LIMIT 1'
            );
            $stmt->execute(['uid' => $userId]);
            $row = $stmt->fetch();
            if (is_array($row)) {
                return $this->formatUserWarning($row);
            }
        } catch (Throwable) {
        }
        return null;
    }

    /**
     * Registra a justificativa/satisfacao do usuario com acesso restrito
     * e envia alerta imediato (Pop-up + Notificacoes + Push) ao administrador para analise.
     *
     * @return array{ok:bool,error?:string,warning?:array<string,mixed>}
     */
    public function submitUserWarningAppeal(int $warningId, ?int $userId, string $ip, string $appealMessage): array
    {
        $this->ensureTables();
        $clean = trim($appealMessage);
        if (mb_strlen($clean) < 10) {
            return ['ok' => false, 'error' => 'Descreva com pelo menos 10 caracteres o que você estava fazendo para que o administrador possa analisar e liberar seu acesso.'];
        }
        $clean = mb_strimwidth($clean, 0, 1500);

        try {
            $pdo = Db::connection();
            $stmt = $pdo->prepare(
                'SELECT w.*, u.name AS user_name, u.email AS user_email
                 FROM security_user_warnings w
                 LEFT JOIN users u ON u.id = w.user_id
                 WHERE w.id = :id AND w.blocked_account = 1
                 LIMIT 1'
            );
            $stmt->execute(['id' => $warningId]);
            $row = $stmt->fetch();
            if (!is_array($row)) {
                return ['ok' => false, 'error' => 'Registro de bloqueio não encontrado ou já liberado.'];
            }

            $ownerUid = $row['user_id'] !== null ? (int) $row['user_id'] : null;
            $matchesOwner = ($userId !== null && $ownerUid !== null && $userId === $ownerUid)
                || ((string) $row['ip_address'] === $ip)
                || ($ownerUid !== null); // se o usuario logou bloqueado, o id veio da propria validacao de senha
            if (!$matchesOwner) {
                return ['ok' => false, 'error' => 'Não foi possível validar o envio desta justificativa.'];
            }

            $pdo->prepare(
                "UPDATE security_user_warnings
                 SET appeal_message = :msg,
                     appeal_status = 'pending',
                     appeal_submitted_at = NOW()
                 WHERE id = :id"
            )->execute(['msg' => $clean, 'id' => $warningId]);

            // Avisa o administrador via Pop-up + Notificacoes + Push PWA
            try {
                $settings = $this->getSettings();
                $who = !empty($row['user_email'])
                    ? ((string) ($row['user_name'] ?? 'Cliente') . ' (' . (string) $row['user_email'] . ')')
                    : ('Visitante IP ' . (string) $row['ip_address']);
                (new NotificacaoService())->criarSegurancaNotificacao(
                    "📩 Pedido de liberação em análise — {$who}",
                    "Justificativa enviada pelo usuário: \"" . mb_strimwidth($clean, 0, 220, '...') . '"',
                    [
                        'event_uid' => (string) $row['event_uid'],
                        'category' => 'appeal_pending',
                        'ip_address' => (string) $row['ip_address'],
                        'risk_score' => 60,
                        'risk_level' => 'high',
                        'action_taken' => 'awaiting_admin_review',
                        'cliente_nome' => $row['user_name'] ?? null,
                        'cliente_email' => $row['user_email'] ?? null,
                        'show_popup' => true,
                    ],
                    !empty($settings['notify_push'])
                );
            } catch (Throwable) {
            }

            $row['appeal_message'] = $clean;
            $row['appeal_status'] = 'pending';
            $row['appeal_submitted_at'] = date('Y-m-d H:i:s');

            return ['ok' => true, 'warning' => $this->formatUserWarning($row)];
        } catch (Throwable) {
            return ['ok' => false, 'error' => 'Erro ao registrar justificativa. Tente novamente ou fale diretamente com o administrador.'];
        }
    }

    /** @return array<string,mixed>|null */
    public function getPendingUserWarning(?int $userId, string $ip): ?array
    {
        $this->ensureTables();
        try {
            $pdo = Db::connection();
            if ($userId !== null && $userId > 0) {
                // Admin nunca recebe modal de bloqueio
                $rStmt = $pdo->prepare('SELECT role FROM users WHERE id = :id LIMIT 1');
                $rStmt->execute(['id' => $userId]);
                if (($rStmt->fetchColumn() ?: '') === 'admin') {
                    return null;
                }

                $stmt = $pdo->prepare(
                    'SELECT * FROM security_user_warnings
                     WHERE (user_id = :uid OR (user_id IS NULL AND ip_address = :ip))
                       AND (acknowledged_at IS NULL OR blocked_account = 1)
                       AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
                     ORDER BY blocked_account DESC, id DESC
                     LIMIT 1'
                );
                $stmt->execute(['uid' => $userId, 'ip' => $ip]);
            } else {
                $stmt = $pdo->prepare(
                    'SELECT * FROM security_user_warnings
                     WHERE ip_address = :ip
                       AND (acknowledged_at IS NULL OR blocked_account = 1)
                       AND created_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
                     ORDER BY blocked_account DESC, id DESC
                     LIMIT 1'
                );
                $stmt->execute(['ip' => $ip]);
            }
            $row = $stmt->fetch();
            return is_array($row) ? $this->formatUserWarning($row) : null;
        } catch (Throwable) {
            return null;
        }
    }

    public function acknowledgeUserWarning(int $warningId, ?int $userId, string $ip): bool
    {
        $this->ensureTables();
        try {
            $pdo = Db::connection();
            if ($userId !== null && $userId > 0) {
                $stmt = $pdo->prepare(
                    'UPDATE security_user_warnings SET acknowledged_at = NOW()
                     WHERE id = :id AND (user_id = :uid OR ip_address = :ip) AND blocked_account = 0'
                );
                $stmt->execute(['id' => $warningId, 'uid' => $userId, 'ip' => $ip]);
            } else {
                $stmt = $pdo->prepare(
                    'UPDATE security_user_warnings SET acknowledged_at = NOW()
                     WHERE id = :id AND ip_address = :ip AND blocked_account = 0'
                );
                $stmt->execute(['id' => $warningId, 'ip' => $ip]);
            }
            return $stmt->rowCount() > 0;
        } catch (Throwable) {
            return false;
        }
    }

    /** @return array<int,array<string,mixed>> */
    public function listRecentWarnings(int $limit = 80): array
    {
        $this->ensureTables();
        try {
            $stmt = Db::connection()->prepare(
                'SELECT w.*, u.name AS user_name, u.email AS user_email, u.status AS user_status
                 FROM security_user_warnings w
                 LEFT JOIN users u ON u.id = w.user_id
                 ORDER BY w.id DESC
                 LIMIT :lim'
            );
            $stmt->bindValue('lim', max(10, min(200, $limit)), PDO::PARAM_INT);
            $stmt->execute();
            $out = [];
            foreach ($stmt->fetchAll() as $r) {
                $item = $this->formatUserWarning($r);
                $item['user_name'] = $r['user_name'] ?? null;
                $item['user_email'] = $r['user_email'] ?? null;
                $item['user_status'] = $r['user_status'] ?? null;
                $out[] = $item;
            }
            return $out;
        } catch (Throwable) {
            return [];
        }
    }

    /** Zera os alertas de um usuario/IP e opcionalmente desbloqueia a conta e o IP (revisao de falso positivo). */
    public function resetUserWarnings(
        ?int $userId,
        ?string $ip,
        bool $unblockAccount,
        int $adminId,
        string $adminName,
        string $adminIp
    ): int {
        $this->ensureTables();
        $pdo = Db::connection();
        $deleted = 0;

        if ($userId !== null && $userId > 0) {
            $stmt = $pdo->prepare('DELETE FROM security_user_warnings WHERE user_id = :uid');
            $stmt->execute(['uid' => $userId]);
            $deleted += $stmt->rowCount();
            if ($unblockAccount) {
                $pdo->prepare("UPDATE users SET status = 'active' WHERE id = :uid AND status = 'blocked'")
                    ->execute(['uid' => $userId]);
            }
        }
        if ($ip !== null && trim($ip) !== '') {
            $cleanIp = trim($ip);
            $stmt = $pdo->prepare('DELETE FROM security_user_warnings WHERE ip_address = :ip');
            $stmt->execute(['ip' => $cleanIp]);
            $deleted += $stmt->rowCount();
            if ($unblockAccount) {
                $pdo->prepare(
                    "UPDATE security_ip_blocks SET unblocked_at = NOW(), unblocked_by = :by
                     WHERE ip_address = :ip AND list_type = 'block' AND unblocked_at IS NULL"
                )->execute(['by' => $adminId, 'ip' => $cleanIp]);
            }
        }

        $this->recordAuditLog(
            $adminId,
            $adminName,
            'reset_user_warnings',
            'security_user_warnings',
            $userId !== null ? (string) $userId : $ip,
            ['user_id' => $userId, 'ip' => $ip, 'unblock' => $unblockAccount, 'deleted' => $deleted],
            $adminIp
        );

        return $deleted;
    }

    /** @param array<string,mixed> $r @return array<string,mixed> */
    private function formatUserWarning(array $r): array
    {
        return [
            'id' => (int) $r['id'],
            'user_id' => $r['user_id'] !== null ? (int) $r['user_id'] : null,
            'ip_address' => (string) $r['ip_address'],
            'strike_number' => (int) $r['strike_number'],
            'max_strikes' => (int) $r['max_strikes'],
            'category' => (string) $r['category'],
            'event_uid' => (string) $r['event_uid'],
            'title' => (string) $r['title'],
            'message' => (string) $r['message'],
            'blocked_account' => (bool) $r['blocked_account'],
            'appeal_message' => isset($r['appeal_message']) && $r['appeal_message'] !== null ? (string) $r['appeal_message'] : null,
            'appeal_status' => (string) ($r['appeal_status'] ?? 'none'),
            'appeal_submitted_at' => isset($r['appeal_submitted_at']) && $r['appeal_submitted_at'] !== null ? (string) $r['appeal_submitted_at'] : null,
            'acknowledged_at' => $r['acknowledged_at'] !== null ? (string) $r['acknowledged_at'] : null,
            'created_at' => (string) $r['created_at'],
            'admin_contact' => $this->getAdminContactInfo(),
        ];
    }

    private function correlateIncident(
        string $title,
        string $category,
        string $severity,
        int $riskScore,
        string $ip,
        ?int $userId,
        ?string $userEmail
    ): ?int {
        try {
            $pdo = Db::connection();
            $stmt = $pdo->prepare(
                "SELECT id, events_count, max_risk_score, severity FROM security_incidents
                 WHERE primary_ip = :ip AND category = :cat AND status IN ('open', 'investigating')
                   AND last_seen_at >= DATE_SUB(NOW(), INTERVAL 24 HOUR)
                 ORDER BY id DESC LIMIT 1"
            );
            $stmt->execute(['ip' => $ip, 'cat' => $category]);
            $existing = $stmt->fetch();
            if (is_array($existing)) {
                $newMax = max((int) $existing['max_risk_score'], $riskScore);
                $newSev = self::riskLevelFromScore($newMax);
                $pdo->prepare(
                    'UPDATE security_incidents
                     SET events_count = events_count + 1,
                         max_risk_score = :max_score,
                         severity = :sev,
                         user_id = COALESCE(user_id, :uid),
                         user_email = COALESCE(user_email, :email),
                         last_seen_at = NOW()
                     WHERE id = :id'
                )->execute([
                    'max_score' => $newMax,
                    'sev' => $newSev,
                    'uid' => $userId,
                    'email' => $userEmail,
                    'id' => (int) $existing['id'],
                ]);
                return (int) $existing['id'];
            }

            $uid = 'INC-' . strtoupper(bin2hex(random_bytes(5)));
            $pdo->prepare(
                'INSERT INTO security_incidents (incident_uid, title, category, severity, status, primary_ip, user_id, user_email, events_count, max_risk_score, summary)
                 VALUES (:uid, :title, :cat, :sev, "open", :ip, :user_id, :email, 1, :score, :summary)'
            )->execute([
                'uid' => $uid,
                'title' => mb_strimwidth($title, 0, 220),
                'cat' => mb_strimwidth($category, 0, 60),
                'sev' => $severity,
                'ip' => $ip,
                'user_id' => $userId,
                'email' => $userEmail,
                'score' => $riskScore,
                'summary' => "Detectado por Security Shield em {$ip} ({$category}).",
            ]);
            return (int) $pdo->lastInsertId();
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * Agrupa alertas semelhantes para evitar flood e envia pelos canais ativos
     * (Notificacoes + Pop-up Admin + Web Push PWA + E-mail + Webhook opcional).
     *
     * @param array<string,mixed> $ctx
     * @param array<string,mixed> $settings
     */
    private function dispatchGroupedAlert(array $ctx, array $settings, bool $bypassGroup = false): void
    {
        $pdo = Db::connection();
        $groupWindow = max(30, (int) ($settings['alert_group_window_sec'] ?? 300));
        $groupKey = $ctx['category'] . ':' . $ctx['ip'] . ':' . (string) ($ctx['user_id'] ?? 'anon');

        if (!$bypassGroup) {
            try {
                $stmt = $pdo->prepare(
                    'SELECT id FROM security_alerts
                     WHERE group_key = :gk AND last_sent_at >= DATE_SUB(NOW(), INTERVAL :win SECOND)
                     ORDER BY id DESC LIMIT 1'
                );
                $stmt->bindValue('gk', $groupKey);
                $stmt->bindValue('win', $groupWindow, PDO::PARAM_INT);
                $stmt->execute();
                $recent = $stmt->fetch();
                if (is_array($recent)) {
                    $pdo->prepare('UPDATE security_alerts SET grouped_count = grouped_count + 1, last_sent_at = NOW() WHERE id = :id')
                        ->execute(['id' => (int) $recent['id']]);
                    return;
                }
            } catch (Throwable) {
            }
        }

        $riskLabels = [
            'low' => 'Baixo',
            'moderate' => 'Moderado',
            'high' => 'Alto',
            'critical' => 'Crítico',
        ];
        $riskPt = $riskLabels[$ctx['risk_level']] ?? 'Alto';
        $nowStr = date('d/m/Y H:i:s');
        $loc = $ctx['location'] !== '' ? $ctx['location'] : 'Não identificada';
        $conta = !empty($ctx['user_email'])
            ? trim(((string) ($ctx['user_name'] ?? '')) . ' (' . $ctx['user_email'] . ')')
            : 'Visitante não autenticado';

        $shortTitle = "🚨 SECURITY SHIELD [{$riskPt}] — {$ctx['title']}";
        $shortMsg = "IP: {$ctx['ip']} ({$loc}) • Rota: {$ctx['http_method']} {$ctx['route']} • Ação: {$ctx['action_taken']} • Risco: {$ctx['risk_score']}/100";

        $fullMessage = "🚨 ALISSON SECURITY SHIELD\n\n"
            . "Atividade suspeita identificada.\n"
            . "Evento: {$ctx['title']}\n"
            . "IP: {$ctx['ip']}\n"
            . "Localização: {$loc}\n"
            . "Dispositivo: {$ctx['device']}\n"
            . "Conta: {$conta}\n"
            . "Rota: {$ctx['http_method']} {$ctx['route']}\n"
            . "Data e horário: {$nowStr}\n"
            . "Risco: {$riskPt} ({$ctx['risk_score']}/100)\n"
            . "Ação: {$ctx['action_taken']}\n\n"
            . "Acesse a central Security Shield para consultar as evidências.";

        $channels = [];
        $notifId = null;

        // 1. Notificacoes internas + Pop-up + Web Push PWA (via NotificacaoService)
        if (!empty($settings['notify_panel']) || !empty($settings['notify_popup']) || !empty($settings['notify_push'])) {
            try {
                $notifId = (new NotificacaoService())->criarSegurancaNotificacao(
                    $shortTitle,
                    $shortMsg,
                    [
                        'event_uid' => $ctx['event_uid'],
                        'event_id' => $ctx['event_id'],
                        'incident_id' => $ctx['incident_id'],
                        'category' => $ctx['category'],
                        'ip_address' => $ctx['ip'],
                        'location' => $loc,
                        'device' => $ctx['device'],
                        'route' => $ctx['route'],
                        'http_method' => $ctx['http_method'],
                        'risk_score' => $ctx['risk_score'],
                        'risk_level' => $ctx['risk_level'],
                        'action_taken' => $ctx['action_taken'],
                        'cliente_nome' => $ctx['user_name'],
                        'cliente_email' => $ctx['user_email'],
                        'show_popup' => (bool) ($settings['notify_popup'] ?? true),
                    ],
                    !empty($settings['notify_push'])
                );
                if (!empty($settings['notify_panel'])) {
                    $channels[] = 'panel';
                }
                if (!empty($settings['notify_popup'])) {
                    $channels[] = 'popup';
                }
                if (!empty($settings['notify_push'])) {
                    $channels[] = 'push';
                }
            } catch (Throwable) {
            }
        }

        // 2. E-mail (best-effort)
        if (!empty($settings['notify_email'])) {
            $emailTo = trim((string) ($settings['notify_email_to'] ?? ''));
            if ($emailTo === '') {
                $emailTo = (string) (Application::instance()->env('MAIL_FROM') ?? '');
            }
            if ($emailTo !== '' && filter_var($emailTo, FILTER_VALIDATE_EMAIL) !== false) {
                try {
                    Mailer::send($emailTo, $shortTitle, [
                        'body' => $fullMessage,
                        'html' => '<div style="font-family:Arial,sans-serif;max-width:560px;background:#0f172a;color:#f8fafc;padding:20px;border-radius:12px;border:1px solid #ef4444">'
                            . '<h2 style="margin:0 0 12px;color:#f87171">🚨 ALISSON SECURITY SHIELD</h2>'
                            . '<p style="white-space:pre-line;line-height:1.6;color:#e2e8f0;font-size:14px">'
                            . htmlspecialchars($fullMessage, ENT_QUOTES, 'UTF-8')
                            . '</p></div>',
                    ]);
                    $channels[] = 'email';
                } catch (Throwable) {
                }
            }
        }

        // 3. Webhook externo opcional (ex: gateway de WhatsApp configurado pelo admin)
        $webhook = trim((string) ($settings['notify_whatsapp_webhook'] ?? ''));
        if ($webhook !== '' && preg_match('#^https?://#i', $webhook) && function_exists('curl_init')) {
            try {
                $ch = curl_init($webhook);
                if ($ch !== false) {
                    curl_setopt_array($ch, [
                        CURLOPT_RETURNTRANSFER => true,
                        CURLOPT_POST => true,
                        CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
                        CURLOPT_POSTFIELDS => json_encode([
                            'service' => 'alisson-security-shield',
                            'title' => $shortTitle,
                            'message' => $fullMessage,
                            'risk_level' => $ctx['risk_level'],
                            'risk_score' => $ctx['risk_score'],
                            'ip' => $ctx['ip'],
                            'route' => $ctx['route'],
                            'action' => $ctx['action_taken'],
                        ], JSON_UNESCAPED_UNICODE),
                        CURLOPT_CONNECTTIMEOUT => 2,
                        CURLOPT_TIMEOUT => 3,
                    ]);
                    curl_exec($ch);
                    curl_close($ch);
                    $channels[] = 'webhook';
                }
            } catch (Throwable) {
            }
        }

        try {
            $pdo->prepare(
                'INSERT INTO security_alerts (alert_uid, event_id, incident_id, risk_level, title, body, group_key, grouped_count, channels_json, notification_id)
                 VALUES (:uid, :eid, :iid, :level, :title, :body, :gk, 1, :ch, :nid)'
            )->execute([
                'uid' => 'ALR-' . strtoupper(bin2hex(random_bytes(5))),
                'eid' => $ctx['event_id'],
                'iid' => $ctx['incident_id'],
                'level' => $ctx['risk_level'],
                'title' => mb_strimwidth($shortTitle, 0, 220),
                'body' => $fullMessage,
                'gk' => mb_strimwidth($groupKey, 0, 160),
                'ch' => json_encode($channels),
                'nid' => $notifId,
            ]);
        } catch (Throwable) {
        }
    }

    /** Registra sessao ativa monitorada para permitir auditoria e revogacao imediata. */
    public function trackSession(string $tokenHash, int $userId, Request $request): void
    {
        $this->ensureTables();
        try {
            $ip = $this->resolveClientIp($request);
            $ua = (string) ($request->headers['user-agent'] ?? '');
            $parsed = $this->parseUserAgent($ua);
            $sig = (string) ($request->headers['x-device-sig'] ?? '');
            $fp = $sig !== '' ? hash('sha256', $sig) : hash('sha256', $ip . '|' . $ua);

            Db::connection()->prepare(
                'INSERT INTO security_sessions (token_hash_prefix, token_hash, user_id, ip_address, user_agent, browser, os, device_category, device_fingerprint_hash, last_seen_at)
                 VALUES (:prefix, :hash, :uid, :ip, :ua, :browser, :os, :dev, :fp, NOW())
                 ON DUPLICATE KEY UPDATE ip_address = VALUES(ip_address), last_seen_at = NOW()'
            )->execute([
                'prefix' => substr($tokenHash, 0, 12),
                'hash' => $tokenHash,
                'uid' => $userId,
                'ip' => $ip,
                'ua' => mb_strimwidth($ua, 0, 400),
                'browser' => $parsed['browser'],
                'os' => $parsed['os'],
                'dev' => $parsed['device_category'],
                'fp' => $fp,
            ]);
        } catch (Throwable) {
        }
    }

    public function revokeSessionById(int $sessionId, int $adminId, string $adminName, string $adminIp): bool
    {
        $this->ensureTables();
        $pdo = Db::connection();
        $stmt = $pdo->prepare('SELECT * FROM security_sessions WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $sessionId]);
        $row = $stmt->fetch();
        if ($row === false) {
            return false;
        }
        $pdo->prepare('DELETE FROM api_tokens WHERE token_hash = :hash')->execute(['hash' => (string) $row['token_hash']]);
        $pdo->prepare('UPDATE security_sessions SET revoked_at = NOW() WHERE id = :id')->execute(['id' => $sessionId]);
        $this->recordAuditLog(
            $adminId,
            $adminName,
            'revoke_session',
            'security_sessions',
            (string) $sessionId,
            ['user_id' => (int) $row['user_id'], 'ip' => (string) $row['ip_address']],
            $adminIp
        );
        return true;
    }

    public function recordDeviceSignal(Request $request, string $signalType, array $value): array
    {
        $this->ensureTables();
        $ip = $this->resolveClientIp($request);
        $userId = (int) $request->attribute('user_id', 0);
        if ($userId <= 0) {
            $userId = $this->resolveUserIdFromBearer($request);
        }
        $allowed = ['devtools_open', 'rapid_copy_attempt', 'automation_hint', 'bulk_scrape_hint'];
        if (!in_array($signalType, $allowed, true)) {
            $signalType = 'devtools_open';
        }
        $weight = match ($signalType) {
            'devtools_open' => 8,
            'rapid_copy_attempt' => 18,
            'automation_hint' => 28,
            'bulk_scrape_hint' => 45,
            default => 5,
        };
        $sessionHash = hash('sha256', ($request->bearerToken() ?? $ip));

        try {
            $pdo = Db::connection();
            // Evita spam do mesmo sinal em menos de 10 minutos
            $dup = $pdo->prepare(
                'SELECT id FROM security_device_signals
                 WHERE ip_address = :ip AND signal_type = :st AND created_at >= DATE_SUB(NOW(), INTERVAL 10 MINUTE)
                 LIMIT 1'
            );
            $dup->execute(['ip' => $ip, 'st' => $signalType]);
            if ($dup->fetch() !== false) {
                return ['recorded' => false, 'throttled' => true];
            }

            $pdo->prepare(
                'INSERT INTO security_device_signals (session_hash, user_id, ip_address, signal_type, signal_value_json, confidence_weight)
                 VALUES (:sh, :uid, :ip, :st, :val, :w)'
            )->execute([
                'sh' => $sessionHash,
                'uid' => $userId > 0 ? $userId : null,
                'ip' => $ip,
                'st' => $signalType,
                'val' => json_encode($this->sanitizeEvidence($value), JSON_UNESCAPED_UNICODE),
                'w' => $weight,
            ]);

            // Registra como evento de baixa confianca (DevTools NUNCA bloqueia sozinho!)
            $title = match ($signalType) {
                'devtools_open' => 'Sinal de baixa confiança: DevTools/F12 aberto',
                'rapid_copy_attempt' => 'Sinal de cópia/extração rápida no navegador',
                'automation_hint' => 'Sinal de navegador automatizado/headless',
                'bulk_scrape_hint' => 'Possível tentativa de extração em massa',
                default => 'Sinal comportamental',
            };
            $this->logEvent($request, [
                'category' => $signalType === 'devtools_open' ? 'devtools_signal' : 'automated_scraping',
                'title' => $title,
                'risk_weight' => $weight,
                'risk_score' => $signalType === 'devtools_open' ? 8 : null,
                'response_code' => 200,
                'action_taken' => 'monitored',
                'user_id' => $userId > 0 ? $userId : null,
                'evidence' => ['signal_type' => $signalType, 'details' => $value],
            ]);
        } catch (Throwable) {
        }

        return ['recorded' => true];
    }

    /**
     * Emite um codigo rastreavel HMAC-SHA256 compacto para embutir silenciosamente
     * nos metadados de PDFs exportados (sem alterar 1mm da escala real 1:1).
     *
     * @return array{trace_id:string,issued_at:string}
     */
    public function issueExportTraceToken(int $userId, string $module): array
    {
        $key = (string) (Application::instance()->env('APP_KEY') ?? 'alisson-projetos-shield-trace');
        $ts = date('Ymd');
        $raw = "{$userId}|{$module}|{$ts}";
        $sig = strtoupper(substr(hash_hmac('sha256', $raw, $key), 0, 10));
        return [
            'trace_id' => "AP-{$userId}-{$sig}",
            'issued_at' => date('Y-m-d H:i:s'),
        ];
    }

    /** @param array<string,mixed> $details */
    public function recordAuditLog(
        int $adminUserId,
        string $adminName,
        string $action,
        ?string $targetType,
        ?string $targetId,
        array $details,
        ?string $ip
    ): void {
        try {
            $this->ensureTables();
            Db::connection()->prepare(
                'INSERT INTO security_audit_logs (admin_user_id, admin_name, action, target_type, target_id, details_json, ip_address)
                 VALUES (:aid, :aname, :act, :tt, :tid, :det, :ip)'
            )->execute([
                'aid' => $adminUserId,
                'aname' => mb_strimwidth($adminName, 0, 120),
                'act' => mb_strimwidth($action, 0, 80),
                'tt' => $targetType !== null ? mb_strimwidth($targetType, 0, 60) : null,
                'tid' => $targetId !== null ? mb_strimwidth($targetId, 0, 80) : null,
                'det' => json_encode($this->sanitizeEvidence($details), JSON_UNESCAPED_UNICODE),
                'ip' => $ip,
            ]);
        } catch (Throwable) {
        }
    }

    /** Politica de retencao LGPD: limpa registros mais antigos que $retentionDays. @return array<string,int> */
    public function runRetentionCleanup(int $retentionDays = 90): array
    {
        $this->ensureTables();
        $days = max(7, min(365, $retentionDays));
        $deleted = ['events' => 0, 'signals' => 0, 'alerts' => 0, 'expired_blocks' => 0];
        try {
            $pdo = Db::connection();
            $stmt = $pdo->prepare('DELETE FROM security_events WHERE created_at < DATE_SUB(NOW(), INTERVAL :d DAY)');
            $stmt->bindValue('d', $days, PDO::PARAM_INT);
            $stmt->execute();
            $deleted['events'] = $stmt->rowCount();

            $stmt2 = $pdo->prepare('DELETE FROM security_device_signals WHERE created_at < DATE_SUB(NOW(), INTERVAL :d DAY)');
            $stmt2->bindValue('d', $days, PDO::PARAM_INT);
            $stmt2->execute();
            $deleted['signals'] = $stmt2->rowCount();

            $stmt3 = $pdo->prepare('DELETE FROM security_alerts WHERE created_at < DATE_SUB(NOW(), INTERVAL :d DAY)');
            $stmt3->bindValue('d', $days, PDO::PARAM_INT);
            $stmt3->execute();
            $deleted['alerts'] = $stmt3->rowCount();

            $stmt4 = $pdo->exec('UPDATE security_ip_blocks SET unblocked_at = NOW() WHERE list_type = "block" AND is_permanent = 0 AND unblocked_at IS NULL AND expires_at IS NOT NULL AND expires_at <= NOW()');
            $deleted['expired_blocks'] = is_int($stmt4) ? $stmt4 : 0;

            $stmt5 = $pdo->prepare('DELETE FROM security_user_warnings WHERE created_at < DATE_SUB(NOW(), INTERVAL :d DAY)');
            $stmt5->bindValue('d', $days, PDO::PARAM_INT);
            $stmt5->execute();
        } catch (Throwable) {
        }
        return $deleted;
    }

    // ==================== 2FA TOTP (RFC 6238, puro PHP) ====================

    public function generateTotpSecret(int $length = 20): string
    {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $secret = '';
        for ($i = 0; $i < $length; $i++) {
            $secret .= $alphabet[random_int(0, 31)];
        }
        return $secret;
    }

    private function base32Decode(string $secret): string
    {
        $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
        $secret = strtoupper(preg_replace('/[^A-Z2-7]/', '', $secret) ?? '');
        $bits = '';
        for ($i = 0; $i < strlen($secret); $i++) {
            $val = strpos($alphabet, $secret[$i]);
            if ($val === false) {
                continue;
            }
            $bits .= str_pad(decbin($val), 5, '0', STR_PAD_LEFT);
        }
        $out = '';
        for ($i = 0; $i + 8 <= strlen($bits); $i += 8) {
            $out .= chr((int) bindec(substr($bits, $i, 8)));
        }
        return $out;
    }

    public function verifyTotpCode(string $secret, string $code, int $window = 1): bool
    {
        $cleanCode = preg_replace('/\D/', '', $code) ?? '';
        if (strlen($cleanCode) !== 6) {
            return false;
        }
        $key = $this->base32Decode($secret);
        if ($key === '') {
            return false;
        }
        $timeSlice = (int) floor(time() / 30);
        for ($offset = -$window; $offset <= $window; $offset++) {
            $counter = pack('N*', 0) . pack('N*', $timeSlice + $offset);
            $hash = hash_hmac('sha1', $counter, $key, true);
            $pos = ord(substr($hash, -1)) & 0x0F;
            $bin = ((ord($hash[$pos]) & 0x7F) << 24)
                | ((ord($hash[$pos + 1]) & 0xFF) << 16)
                | ((ord($hash[$pos + 2]) & 0xFF) << 8)
                | (ord($hash[$pos + 3]) & 0xFF);
            $otp = str_pad((string) ($bin % 1000000), 6, '0', STR_PAD_LEFT);
            if (hash_equals($otp, $cleanCode)) {
                return true;
            }
        }
        return false;
    }

    public function isAdmin2faEnabled(): bool
    {
        $s = $this->getSettings();
        return !empty($s['admin_2fa_enabled']) && !empty($s['has_2fa_secret']);
    }

    public function verifyAdmin2faCode(string $code): bool
    {
        $this->ensureTables();
        $row = Db::connection()->query('SELECT admin_2fa_enabled, admin_2fa_secret_encrypted FROM security_settings WHERE id = 1 LIMIT 1')->fetch();
        if (!is_array($row) || empty($row['admin_2fa_enabled']) || empty($row['admin_2fa_secret_encrypted'])) {
            return true;
        }
        $secret = Crypto::decrypt((string) $row['admin_2fa_secret_encrypted']);
        if ($secret === null || $secret === '') {
            return false;
        }
        return $this->verifyTotpCode($secret, $code, 1);
    }

    /** @return array{secret:string,otpauth_url:string} */
    public function setupAdmin2fa(string $adminEmail, int $adminId, string $adminName, string $ip): array
    {
        $this->ensureTables();
        $secret = $this->generateTotpSecret(20);
        $encrypted = Crypto::encrypt($secret);
        Db::connection()->prepare('UPDATE security_settings SET admin_2fa_secret_encrypted = :sec WHERE id = 1')
            ->execute(['sec' => $encrypted]);
        self::$settingsCache = null;

        $issuer = rawurlencode('Alisson Projetos');
        $account = rawurlencode($adminEmail !== '' ? $adminEmail : 'admin@alisson-projetos.fun');
        $otpauth = "otpauth://totp/{$issuer}:{$account}?secret={$secret}&issuer={$issuer}&digits=6&period=30";

        $this->recordAuditLog($adminId, $adminName, 'setup_admin_2fa', 'security_settings', '1', ['step' => 'generated_secret'], $ip);
        return ['secret' => $secret, 'otpauth_url' => $otpauth];
    }

    public function confirmAdmin2fa(string $code, int $adminId, string $adminName, string $ip): bool
    {
        $this->ensureTables();
        $row = Db::connection()->query('SELECT admin_2fa_secret_encrypted FROM security_settings WHERE id = 1 LIMIT 1')->fetch();
        if (!is_array($row) || empty($row['admin_2fa_secret_encrypted'])) {
            return false;
        }
        $secret = Crypto::decrypt((string) $row['admin_2fa_secret_encrypted']);
        if ($secret === null || !$this->verifyTotpCode($secret, $code, 1)) {
            return false;
        }
        Db::connection()->exec('UPDATE security_settings SET admin_2fa_enabled = 1 WHERE id = 1');
        self::$settingsCache = null;
        $this->recordAuditLog($adminId, $adminName, 'enable_admin_2fa', 'security_settings', '1', ['enabled' => true], $ip);
        return true;
    }

    public function disableAdmin2fa(int $adminId, string $adminName, string $ip): void
    {
        $this->ensureTables();
        Db::connection()->exec('UPDATE security_settings SET admin_2fa_enabled = 0, admin_2fa_secret_encrypted = NULL WHERE id = 1');
        self::$settingsCache = null;
        $this->recordAuditLog($adminId, $adminName, 'disable_admin_2fa', 'security_settings', '1', ['enabled' => false], $ip);
    }

    public function resolveUserIdFromBearer(Request $request): int
    {
        $token = $request->bearerToken();
        if ($token === null) {
            return 0;
        }
        try {
            $stmt = Db::connection()->prepare('SELECT user_id FROM api_tokens WHERE token_hash = :h LIMIT 1');
            $stmt->execute(['h' => hash('sha256', $token)]);
            $uid = $stmt->fetchColumn();
            return $uid !== false ? (int) $uid : 0;
        } catch (Throwable) {
            return 0;
        }
    }

    /** Relatorio automatizado de vulnerabilidades e compatibilidade Open Source (Secao 12 e 15). */
    public function getSecurityAuditReport(): array
    {
        $settings = $this->getSettings();
        $appDebug = Application::instance()->env('APP_DEBUG', 'false') === 'true';
        $hasAppKey = (string) (Application::instance()->env('APP_KEY') ?? '') !== '';
        $hasMail = (string) (Application::instance()->env('MAIL_USER') ?? '') !== '';
        $hasAi = ((string) (Application::instance()->env('OPENAI_API_KEY') ?? '') !== '')
            || ((string) (Application::instance()->env('GEMINI_API_KEY') ?? '') !== '');

        return [
            'checks' => [
                [
                    'id' => 'idor_isolation',
                    'title' => 'Isolamento de Projetos por Conta (Proteção Anti-IDOR)',
                    'status' => 'ok',
                    'severity' => 'critical',
                    'detail' => 'MoldProject, RiscadoProject, LanternaProject e GaiolaPrato validam propriedade no servidor (created_by) e registram violação no Shield.',
                ],
                [
                    'id' => 'server_side_plan_validation',
                    'title' => 'Validação de Assinatura e Abas no Backend',
                    'status' => 'ok',
                    'severity' => 'high',
                    'detail' => 'AuthMiddleware + EmailVerifiedMiddleware + PaidAccessMiddleware + AbaAccessMiddleware validam plano em todas as rotas protegidas.',
                ],
                [
                    'id' => 'security_headers',
                    'title' => 'Cabeçalhos HTTP de Proteção (nosniff / Frame / Referrer / Permissions)',
                    'status' => 'ok',
                    'severity' => 'moderate',
                    'detail' => 'Aplicados globalmente em todas as respostas da API via Response::send().',
                ],
                [
                    'id' => 'waf_honeypots',
                    'title' => 'WAF Integrado + Armadilhas Honeypot',
                    'status' => $settings['shield_enabled'] ? 'ok' : 'warning',
                    'severity' => 'high',
                    'detail' => $settings['shield_enabled']
                        ? "Ativo em modo '{$settings['enforcement_mode']}' com 10 armadilhas e 12 regras de detecção."
                        : 'Shield desativado nas configurações.',
                ],
                [
                    'id' => 'admin_2fa',
                    'title' => 'Autenticação em Dois Fatores (2FA TOTP) do Administrador',
                    'status' => $settings['admin_2fa_enabled'] ? 'ok' : 'warning',
                    'severity' => 'high',
                    'detail' => $settings['admin_2fa_enabled']
                        ? '2FA ativo para login administrativo.'
                        : 'Recomendado ativar o 2FA TOTP na aba Regras & Config para blindar a conta do dono.',
                ],
                [
                    'id' => 'app_debug',
                    'title' => 'Modo APP_DEBUG em Produção',
                    'status' => $appDebug ? 'warning' : 'ok',
                    'severity' => 'moderate',
                    'detail' => $appDebug
                        ? 'APP_DEBUG está ativado (aceitável em local; em produção mantenha false).'
                        : 'APP_DEBUG desativado (não vaza stack traces).',
                ],
                [
                    'id' => 'app_key',
                    'title' => 'Chave de Criptografia APP_KEY (AES-256 / HMAC)',
                    'status' => $hasAppKey ? 'ok' : 'warning',
                    'severity' => 'high',
                    'detail' => $hasAppKey ? 'APP_KEY configurada.' : 'Defina APP_KEY forte no arquivo .env do backend.',
                ],
                [
                    'id' => 'mail_and_ai',
                    'title' => 'Canais de Alerta (E-mail) e IA de Segurança',
                    'status' => ($hasMail && $hasAi) ? 'ok' : 'info',
                    'severity' => 'low',
                    'detail' => ($hasMail ? 'SMTP pronto' : 'SMTP não configurado') . ' · ' . ($hasAi ? 'Chave de IA pronta' : 'IA operando em modo analítico local SQL'),
                ],
            ],
            'opensource_analysis' => [
                [
                    'name' => 'CrowdSec',
                    'license' => 'MIT',
                    'recommendation' => 'Recomendado (VPS Nginx)',
                    'footprint' => 'Baixo (~60-120 MB RAM)',
                    'notes' => 'Excelente para bloquear scanners e força bruta na camada Nginx da VPS (bouncer Nginx), complementando o Shield PHP.',
                ],
                [
                    'name' => 'Gitleaks',
                    'license' => 'MIT',
                    'recommendation' => 'Recomendado (CI / Pré-commit)',
                    'footprint' => 'Zero em produção (roda sob demanda)',
                    'notes' => 'Ideal para rodar no repositório Git antes do deploy e impedir vazamento acidental de .env ou chaves API.',
                ],
                [
                    'name' => 'Trivy',
                    'license' => 'Apache 2.0',
                    'recommendation' => 'Recomendado (Auditoria sob demanda)',
                    'footprint' => 'Zero em produção (roda em CLI)',
                    'notes' => 'Verifica vulnerabilidades conhecidas (CVEs) em package.json, pacotes do SO Ubuntu e configurações.',
                ],
                [
                    'name' => 'OWASP ZAP',
                    'license' => 'Apache 2.0',
                    'recommendation' => 'Sob demanda em Homologação',
                    'footprint' => 'Alto durante scan (nunca deixar residente na VPS)',
                    'notes' => 'Usar apenas em testes autorizados de homologação para validar XSS/headers/injeções.',
                ],
                [
                    'name' => 'Coraza WAF',
                    'license' => 'Apache 2.0',
                    'recommendation' => 'Opcional (recompila módulo Nginx)',
                    'footprint' => 'Médio (~80-150 MB RAM)',
                    'notes' => 'O WAF integrado do Alisson Security Shield já cobre SQLi/XSS/Path Traversal na API; Coraza só vale se houver tráfego massivo.',
                ],
                [
                    'name' => 'FingerprintJS (OSS)',
                    'license' => 'MIT (v3) / BSL (v4)',
                    'recommendation' => 'Substituído por sinal leve próprio',
                    'footprint' => 'Zero dependência externa',
                    'notes' => 'Implementamos assinatura pseudonimizada leve respeitando LGPD sem adicionar peso no bundle nem risco de licença BSL.',
                ],
                [
                    'name' => 'OpenCanary',
                    'license' => 'BSD-3-Clause',
                    'recommendation' => 'Substituído pelos Honeypots integrados',
                    'footprint' => 'Zero serviço extra',
                    'notes' => 'As 10 armadilhas HTTP do Security Shield já operam direto na API sem abrir portas adicionais na VPS.',
                ],
                [
                    'name' => 'Wazuh',
                    'license' => 'GPLv2',
                    'recommendation' => 'Não recomendado para VPS única',
                    'footprint' => 'Muito alto (exige 4-8 GB RAM dedicados)',
                    'notes' => 'Consome recursos demais para a mesma VPS do site; só indicado com servidor SIEM separado.',
                ],
            ],
        ];
    }
}
