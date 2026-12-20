<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Support\Crypto;
use App\Support\Db;
use App\Support\GmailImapScanner;
use RuntimeException;
use Throwable;

/**
 * Gerencia a conexao com o Gmail (IMAP) para identificar e-mails que retornaram
 * como inexistentes/invalidos, cruza com a tabela `users` e exibe no painel do
 * admin ANTES de qualquer exclusao.
 */
final class EmailBounceService
{
    public function ensureSchema(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;
        try {
            $pdo = Db::connection();
            $pdo->exec("CREATE TABLE IF NOT EXISTS email_bounces (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                user_id BIGINT UNSIGNED NULL,
                email VARCHAR(180) NOT NULL,
                bounce_type ENUM('inexistente', 'dominio_invalido', 'erro_entrega') NOT NULL DEFAULT 'inexistente',
                reason VARCHAR(500) NULL,
                smtp_code VARCHAR(30) NULL,
                source ENUM('gmail_imap', 'dns_check', 'smtp_send') NOT NULL DEFAULT 'gmail_imap',
                gmail_subject VARCHAR(255) NULL,
                bounced_at DATETIME NULL,
                ignored TINYINT(1) NOT NULL DEFAULT 0,
                detected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_email_bounces_email (email),
                KEY idx_email_bounces_user (user_id),
                KEY idx_email_bounces_ignored (ignored),
                CONSTRAINT fk_email_bounces_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $col = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'gmail_imap_user'");
            if ($col && $col->fetch() === false) {
                $pdo->exec("ALTER TABLE system_settings
                    ADD COLUMN gmail_imap_user VARCHAR(180) NULL AFTER vapid_private_key_encrypted,
                    ADD COLUMN gmail_imap_pass_encrypted TEXT NULL AFTER gmail_imap_user,
                    ADD COLUMN gmail_last_sync_at DATETIME NULL AFTER gmail_imap_pass_encrypted");
            }
        } catch (Throwable) {
        }
    }

    /**
     * Resolve as credenciais IMAP ativas:
     * 1) Se o admin salvou uma conta Gmail dedicada em system_settings, usa ela;
     * 2) Caso contrario, reaproveita MAIL_USER / MAIL_PASS ja configurados no .env.
     *
     * @return array{configured:bool, source:'settings'|'env'|'none', host:string, port:int, email:?string, password:?string, last_sync_at:?string}
     */
    public function resolveImapConfig(): array
    {
        $this->ensureSchema();
        $pdo = Db::connection();
        $row = null;
        try {
            $fetched = $pdo->query('SELECT gmail_imap_user, gmail_imap_pass_encrypted, gmail_last_sync_at FROM system_settings WHERE id = 1')->fetch();
            $row = $fetched !== false ? $fetched : null;
        } catch (Throwable) {
            $row = null;
        }

        $lastSyncAt = is_array($row) ? ($row['gmail_last_sync_at'] ?? null) : null;
        $customUser = is_array($row) ? trim((string) ($row['gmail_imap_user'] ?? '')) : '';
        $customPassEnc = is_array($row) ? (string) ($row['gmail_imap_pass_encrypted'] ?? '') : '';

        if ($customUser !== '' && $customPassEnc !== '') {
            try {
                $customPass = Crypto::decrypt($customPassEnc);
                if ($customPass !== null && $customPass !== '') {
                    return [
                        'configured' => true,
                        'source' => 'settings',
                        'host' => 'imap.gmail.com',
                        'port' => 993,
                        'email' => $customUser,
                        'password' => $customPass,
                        'last_sync_at' => $lastSyncAt,
                    ];
                }
            } catch (Throwable) {
            }
        }

        $app = Application::instance();
        $envUser = trim((string) ($app->env('IMAP_USER', '') ?? ''));
        $envPass = trim((string) ($app->env('IMAP_PASS', '') ?? ''));
        if ($envUser === '' || $envPass === '') {
            $envUser = trim((string) ($app->env('MAIL_USER', '') ?? ''));
            $envPass = trim((string) ($app->env('MAIL_PASS', '') ?? ''));
        }
        $envHost = trim((string) ($app->env('IMAP_HOST', 'imap.gmail.com') ?? 'imap.gmail.com'));
        $envPort = (int) ($app->env('IMAP_PORT', '993') ?? '993');

        if ($envUser !== '' && $envPass !== '') {
            return [
                'configured' => true,
                'source' => 'env',
                'host' => $envHost !== '' ? $envHost : 'imap.gmail.com',
                'port' => $envPort > 0 ? $envPort : 993,
                'email' => $envUser,
                'password' => $envPass,
                'last_sync_at' => $lastSyncAt,
            ];
        }

        return [
            'configured' => false,
            'source' => 'none',
            'host' => 'imap.gmail.com',
            'port' => 993,
            'email' => null,
            'password' => null,
            'last_sync_at' => $lastSyncAt,
        ];
    }

    /** Versao publica da configuracao (NUNCA devolve a senha). */
    public function publicConfig(): array
    {
        $cfg = $this->resolveImapConfig();
        return [
            'configured' => $cfg['configured'],
            'source' => $cfg['source'],
            'email' => $cfg['email'],
            'host' => $cfg['host'],
            'port' => $cfg['port'],
            'last_sync_at' => $cfg['last_sync_at'],
        ];
    }

    /** Salva ou limpa a configuracao dedicada do Gmail no painel (criptografada). */
    public function saveCustomConfig(?string $email, ?string $appPassword, int $adminUserId): array
    {
        $this->ensureSchema();
        $pdo = Db::connection();
        $pdo->exec('INSERT IGNORE INTO system_settings (id) VALUES (1)');

        $cleanEmail = trim((string) ($email ?? ''));
        $cleanPass = preg_replace('/\s+/', '', trim((string) ($appPassword ?? ''))) ?? '';

        if ($cleanEmail === '' && $cleanPass === '') {
            // Limpa configuracao dedicada -> volta a usar o MAIL_USER/MAIL_PASS do .env
            $pdo->prepare('
                UPDATE system_settings
                SET gmail_imap_user = NULL, gmail_imap_pass_encrypted = NULL, updated_by = :uid
                WHERE id = 1
            ')->execute(['uid' => $adminUserId]);
            return $this->publicConfig();
        }

        if (filter_var($cleanEmail, FILTER_VALIDATE_EMAIL) === false) {
            throw new RuntimeException('Informe um endereço do Gmail válido.');
        }

        // Se nao mandou senha nova, mantem a senha ja salva se existir
        $existing = $pdo->query('SELECT gmail_imap_pass_encrypted FROM system_settings WHERE id = 1')->fetch();
        $passEncrypted = is_array($existing) ? ($existing['gmail_imap_pass_encrypted'] ?? null) : null;

        if ($cleanPass !== '') {
            $passEncrypted = Crypto::encrypt($cleanPass);
        } elseif (empty($passEncrypted)) {
            throw new RuntimeException('Informe a Senha de App do Gmail (16 caracteres).');
        }

        $pdo->prepare('
            UPDATE system_settings
            SET gmail_imap_user = :email, gmail_imap_pass_encrypted = :pass, updated_by = :uid
            WHERE id = 1
        ')->execute([
            'email' => strtolower($cleanEmail),
            'pass' => $passEncrypted,
            'uid' => $adminUserId,
        ]);

        return $this->publicConfig();
    }

    /** Testa a conexao IMAP com a conta configurada (ou credenciais temporarias). */
    public function testConnection(?string $emailOverride = null, ?string $passOverride = null): array
    {
        $cfg = $this->resolveImapConfig();
        $user = trim((string) ($emailOverride ?? '')) ?: (string) ($cfg['email'] ?? '');
        $pass = preg_replace('/\s+/', '', trim((string) ($passOverride ?? ''))) ?? '';
        if ($pass === '') {
            $pass = (string) ($cfg['password'] ?? '');
        }
        if ($user === '' || $pass === '') {
            throw new RuntimeException('Nenhum Gmail configurado. Informe o e-mail e a Senha de App ou configure MAIL_USER/MAIL_PASS no servidor.');
        }

        $scanner = new GmailImapScanner($cfg['host'], $cfg['port'], $user, $pass);
        return $scanner->testConnection();
    }

    /**
     * Conecta no Gmail via IMAP, le os retornos de e-mail inexistente/invalido,
     * cruza com a tabela `users` e salva em `email_bounces`.
     * NUNCA exclui nenhuma conta automaticamente — apenas lista para o admin revisar.
     */
    public function syncFromGmail(int $days = 90, bool $checkDns = true): array
    {
        $this->ensureSchema();
        $cfg = $this->resolveImapConfig();
        if (!$cfg['configured'] || empty($cfg['email']) || empty($cfg['password'])) {
            throw new RuntimeException('Conta do Gmail não configurada. Conecte seu Gmail (e-mail + Senha de App) para sincronizar os retornos.');
        }

        $safeDays = $days <= 0 ? 0 : min(3650, $days);
        $scanner = new GmailImapScanner($cfg['host'], $cfg['port'], (string) $cfg['email'], (string) $cfg['password']);
        $scan = $scanner->scanBounces($safeDays, 250);

        $pdo = Db::connection();

        // Carrega mapa email -> user_id de todos os usuarios (role='user')
        $usersRows = $pdo->query("SELECT id, email, email_verified_at FROM users WHERE role = 'user'")->fetchAll();
        $userIdByEmail = [];
        foreach ($usersRows as $u) {
            $em = strtolower(trim((string) ($u['email'] ?? '')));
            if ($em !== '') {
                $userIdByEmail[$em] = (int) $u['id'];
            }
        }

        $upsert = $pdo->prepare("
            INSERT INTO email_bounces
                (user_id, email, bounce_type, reason, smtp_code, source, gmail_subject, bounced_at, ignored)
            VALUES
                (:user_id, :email, :bounce_type, :reason, :smtp_code, :source, :gmail_subject, :bounced_at, 0)
            ON DUPLICATE KEY UPDATE
                user_id = VALUES(user_id),
                bounce_type = VALUES(bounce_type),
                reason = VALUES(reason),
                smtp_code = VALUES(smtp_code),
                source = VALUES(source),
                gmail_subject = VALUES(gmail_subject),
                bounced_at = COALESCE(VALUES(bounced_at), bounced_at)
        ");

        $matchedGmail = 0;
        foreach ($scan['bounces'] as $b) {
            $em = strtolower(trim((string) $b['email']));
            if (!isset($userIdByEmail[$em])) {
                // So salva bounces que correspondam a contas reais cadastradas no sistema
                continue;
            }
            $matchedGmail++;
            $upsert->execute([
                'user_id' => $userIdByEmail[$em],
                'email' => $em,
                'bounce_type' => $b['bounce_type'],
                'reason' => $b['reason'],
                'smtp_code' => $b['smtp_code'],
                'source' => 'gmail_imap',
                'gmail_subject' => $b['gmail_subject'],
                'bounced_at' => $b['bounced_at'],
            ]);
        }

        // Opcional: checagem rapida de DNS/MX em contas nao verificadas para detectar
        // dominios claramente falsos/digitados errados (ex: @gmial.com, @gamil.com)
        $dnsInvalidCount = 0;
        if ($checkDns && function_exists('checkdnsrr')) {
            $knownValidDomains = [
                'gmail.com' => true, 'hotmail.com' => true, 'outlook.com' => true,
                'outlook.com.br' => true, 'hotmail.com.br' => true, 'live.com' => true,
                'yahoo.com' => true, 'yahoo.com.br' => true, 'icloud.com' => true,
                'uol.com.br' => true, 'bol.com.br' => true, 'terra.com.br' => true,
                'ig.com.br' => true, 'globo.com' => true, 'globomail.com' => true,
                'msn.com' => true, 'proton.me' => true, 'protonmail.com' => true,
                'me.com' => true, 'aol.com' => true,
            ];
            $domainCache = $knownValidDomains;
            $dnsLookups = 0;
            foreach ($usersRows as $u) {
                if (!empty($u['email_verified_at'])) {
                    continue;
                }
                $em = strtolower(trim((string) ($u['email'] ?? '')));
                $atPos = strrpos($em, '@');
                if ($atPos === false) {
                    continue;
                }
                $domain = substr($em, $atPos + 1);
                if ($domain === '') {
                    continue;
                }
                if (!array_key_exists($domain, $domainCache)) {
                    if ($dnsLookups >= 25) {
                        continue;
                    }
                    $dnsLookups++;
                    $hasMx = @checkdnsrr($domain, 'MX');
                    $hasA = $hasMx || @checkdnsrr($domain, 'A');
                    $domainCache[$domain] = $hasA;
                }
                if (!$domainCache[$domain]) {
                    $dnsInvalidCount++;
                    // Nao sobrescreve um bounce ja vindo do Gmail
                    $existsStmt = $pdo->prepare("SELECT source FROM email_bounces WHERE email = :email LIMIT 1");
                    $existsStmt->execute(['email' => $em]);
                    $existingSrc = $existsStmt->fetchColumn();
                    if ($existingSrc === 'gmail_imap') {
                        continue;
                    }
                    $upsert->execute([
                        'user_id' => (int) $u['id'],
                        'email' => $em,
                        'bounce_type' => 'dominio_invalido',
                        'reason' => "O domínio \"{$domain}\" não existe ou não recebe e-mails (verificação DNS).",
                        'smtp_code' => 'DNS_NXDOMAIN',
                        'source' => 'dns_check',
                        'gmail_subject' => null,
                        'bounced_at' => date('Y-m-d H:i:s'),
                    ]);
                }
            }
        }

        // Atualiza timestamp da ultima sincronizacao
        try {
            $pdo->exec('INSERT IGNORE INTO system_settings (id) VALUES (1)');
            $pdo->exec('UPDATE system_settings SET gmail_last_sync_at = NOW() WHERE id = 1');
        } catch (Throwable) {
        }

        return [
            'mailbox' => $scan['mailbox'],
            'messages_scanned' => $scan['messages_scanned'],
            'bounces_found_in_gmail' => count($scan['bounces']),
            'matched_users_from_gmail' => $matchedGmail,
            'dns_invalid_detected' => $dnsInvalidCount,
            'list' => $this->listDetected(),
        ];
    }

    /**
     * Lista todos os e-mails invalidos/bounces cruzados com as contas existentes no sistema,
     * incluindo historico de pagamentos para o admin decidir com seguranca antes de excluir.
     */
    public function listDetected(): array
    {
        $this->ensureSchema();
        $pdo = Db::connection();

        // Vincula qualquer bounce antigo cujo user_id esteja nulo
        try {
            $pdo->exec("
                UPDATE email_bounces eb
                JOIN users u ON LOWER(TRIM(u.email)) = LOWER(TRIM(eb.email))
                SET eb.user_id = u.id
                WHERE eb.user_id IS NULL AND u.role = 'user'
            ");
        } catch (Throwable) {
        }

        $rows = $pdo->query("
            SELECT
                eb.id AS bounce_id,
                eb.email,
                eb.bounce_type,
                eb.reason,
                eb.smtp_code,
                eb.source,
                eb.gmail_subject,
                eb.bounced_at,
                eb.ignored,
                eb.detected_at,
                u.id AS user_id,
                u.name AS user_name,
                u.status AS user_status,
                u.access_expires_at,
                u.email_verified_at,
                u.created_at AS user_created_at,
                u.last_activity,
                COALESCE(pg.approved_count, 0) AS approved_payments,
                COALESCE(pg.total_paid, 0) AS total_paid
            FROM email_bounces eb
            JOIN users u ON u.id = eb.user_id
            LEFT JOIN (
                SELECT user_id, COUNT(*) AS approved_count, COALESCE(SUM(valor), 0) AS total_paid
                FROM pagamentos
                WHERE status = 'aprovado'
                GROUP BY user_id
            ) pg ON pg.user_id = u.id
            WHERE u.role = 'user'
            ORDER BY eb.ignored ASC, COALESCE(eb.bounced_at, eb.detected_at) DESC
        ")->fetchAll();

        $items = [];
        $activeCount = 0;
        $unverifiedCount = 0;
        $neverPaidCount = 0;
        $paidWarningCount = 0;

        foreach ($rows as $r) {
            $ignored = ((int) ($r['ignored'] ?? 0)) === 1;
            $emailVerified = !empty($r['email_verified_at']);
            $approvedPayments = (int) ($r['approved_payments'] ?? 0);
            $totalPaid = (float) ($r['total_paid'] ?? 0);
            $isExp = !empty($r['access_expires_at']) && strtotime((string) $r['access_expires_at']) <= time();
            $computedStatus = (string) $r['user_status'];
            if ($computedStatus === 'active' && $isExp) {
                $computedStatus = 'expired';
            }

            if (!$ignored) {
                $activeCount++;
                if (!$emailVerified) {
                    $unverifiedCount++;
                }
                if ($approvedPayments === 0) {
                    $neverPaidCount++;
                } else {
                    $paidWarningCount++;
                }
            }

            $items[] = [
                'bounce_id' => (int) $r['bounce_id'],
                'user_id' => (int) $r['user_id'],
                'name' => (string) $r['user_name'],
                'email' => (string) $r['email'],
                'status' => $computedStatus,
                'email_verified' => $emailVerified,
                'approved_payments' => $approvedPayments,
                'total_paid' => $totalPaid,
                'user_created_at' => $r['user_created_at'] ?? null,
                'last_activity' => $r['last_activity'] ?? null,
                'bounce_type' => (string) $r['bounce_type'],
                'reason' => (string) ($r['reason'] ?? ''),
                'smtp_code' => $r['smtp_code'] ?? null,
                'source' => (string) $r['source'],
                'gmail_subject' => $r['gmail_subject'] ?? null,
                'bounced_at' => $r['bounced_at'] ?? $r['detected_at'] ?? null,
                'ignored' => $ignored,
            ];
        }

        return [
            'config' => $this->publicConfig(),
            'summary' => [
                'total_active' => $activeCount,
                'total_all' => count($items),
                'unverified_count' => $unverifiedCount,
                'never_paid_count' => $neverPaidCount,
                'paid_warning_count' => $paidWarningCount,
            ],
            'items' => $items,
        ];
    }

    public function setIgnored(int $bounceId, bool $ignored): void
    {
        $this->ensureSchema();
        Db::connection()
            ->prepare('UPDATE email_bounces SET ignored = :ignored WHERE id = :id')
            ->execute(['ignored' => $ignored ? 1 : 0, 'id' => $bounceId]);
    }

    /**
     * Exclui em lote APENAS as contas explicitamente selecionadas pelo admin.
     * Nunca exclui administradores nem a propria conta do admin.
     *
     * @param array<int,int> $userIds
     * @return array{deleted:int, failed:int, errors:array<int,string>}
     */
    public function deleteSelectedUsers(array $userIds, int $adminUserId, bool $alsoBlockEmails = false): array
    {
        $userService = new UserService();
        $deleted = 0;
        $failed = 0;
        $errors = [];

        foreach (array_values(array_unique(array_map('intval', $userIds))) as $uid) {
            if ($uid <= 0 || $uid === $adminUserId) {
                continue;
            }
            $user = $userService->findById($uid);
            if ($user === null) {
                continue;
            }
            if (($user['role'] ?? '') === 'admin') {
                $failed++;
                $errors[] = "Conta administrativa ({$user['email']}) não pode ser excluída.";
                continue;
            }
            try {
                $email = (string) ($user['email'] ?? '');
                $userService->delete($uid, $adminUserId);
                if ($alsoBlockEmails && $email !== '') {
                    $userService->blockEmail($email, 'E-mail inexistente / bounce detectado no Gmail');
                }
                $deleted++;
            } catch (Throwable $e) {
                $failed++;
                $errors[] = "{$user['email']}: " . $e->getMessage();
            }
        }

        return [
            'deleted' => $deleted,
            'failed' => $failed,
            'errors' => $errors,
        ];
    }
}
