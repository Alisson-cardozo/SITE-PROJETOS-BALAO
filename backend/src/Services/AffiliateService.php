<?php

declare(strict_types=1);

namespace App\Services;

use App\Support\Db;
use App\Support\Mailer;
use PDO;
use RuntimeException;
use Throwable;

final class AffiliateService
{
    public const VALID_PIX_TYPES = ['cpf', 'cnpj', 'email', 'telefone', 'aleatoria'];

    public function ensureSchema(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;

        try {
            $pdo = Db::connection();
            $colRef = $pdo->query("SHOW COLUMNS FROM users LIKE 'affiliate_code'");
            if ($colRef && $colRef->fetch() === false) {
                $pdo->exec(
                    "ALTER TABLE users
                     ADD COLUMN affiliate_code VARCHAR(24) NULL AFTER phone_verified_at,
                     ADD COLUMN referred_by_user_id BIGINT UNSIGNED NULL AFTER affiliate_code,
                     ADD COLUMN affiliate_registered_at DATETIME NULL AFTER referred_by_user_id,
                     ADD COLUMN affiliate_pix_type VARCHAR(30) NULL AFTER affiliate_registered_at,
                     ADD COLUMN affiliate_pix_key VARCHAR(180) NULL AFTER affiliate_pix_type,
                     ADD COLUMN affiliate_holder_name VARCHAR(140) NULL AFTER affiliate_pix_key,
                     ADD COLUMN affiliate_holder_document VARCHAR(40) NULL AFTER affiliate_holder_name,
                     ADD COLUMN affiliate_whatsapp VARCHAR(40) NULL AFTER affiliate_holder_document,
                     ADD UNIQUE KEY uq_users_affiliate_code (affiliate_code),
                     ADD KEY idx_users_referred_by (referred_by_user_id)"
                );
            }

            $colSys = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'affiliate_commission_type'");
            if ($colSys && $colSys->fetch() === false) {
                $pdo->exec(
                    "ALTER TABLE system_settings
                     ADD COLUMN affiliate_commission_type ENUM('percent','fixed') NOT NULL DEFAULT 'percent',
                     ADD COLUMN affiliate_commission_value DECIMAL(10,2) NOT NULL DEFAULT 10.00,
                     ADD COLUMN affiliate_min_withdrawal DECIMAL(10,2) NOT NULL DEFAULT 20.00"
                );
            }

            $pdo->exec(
                "CREATE TABLE IF NOT EXISTS affiliate_commissions (
                    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                    affiliate_user_id BIGINT UNSIGNED NOT NULL,
                    referred_user_id BIGINT UNSIGNED NOT NULL,
                    pagamento_id BIGINT UNSIGNED NULL,
                    plano_id BIGINT UNSIGNED NULL,
                    plano_nome VARCHAR(120) NULL,
                    plano_valor DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    commission_type ENUM('percent','fixed') NOT NULL DEFAULT 'percent',
                    commission_rate DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    commission_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    UNIQUE KEY uq_aff_comm_referred (referred_user_id),
                    KEY idx_aff_comm_affiliate (affiliate_user_id),
                    KEY idx_aff_comm_pagamento (pagamento_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
            );

            $pdo->exec(
                "CREATE TABLE IF NOT EXISTS affiliate_withdrawals (
                    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                    affiliate_user_id BIGINT UNSIGNED NOT NULL,
                    amount DECIMAL(10,2) NOT NULL,
                    pix_type VARCHAR(30) NULL,
                    pix_key VARCHAR(180) NOT NULL,
                    holder_name VARCHAR(140) NOT NULL,
                    holder_document VARCHAR(40) NULL,
                    whatsapp VARCHAR(40) NULL,
                    receipt_data MEDIUMTEXT NULL,
                    status ENUM('pending','paid','rejected') NOT NULL DEFAULT 'pending',
                    admin_note VARCHAR(255) NULL,
                    paid_at DATETIME NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    KEY idx_aff_wd_affiliate (affiliate_user_id),
                    KEY idx_aff_wd_status (status)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
            );

            $colWdWa = $pdo->query("SHOW COLUMNS FROM affiliate_withdrawals LIKE 'whatsapp'");
            if ($colWdWa && $colWdWa->fetch() === false) {
                $pdo->exec(
                    "ALTER TABLE affiliate_withdrawals
                     ADD COLUMN whatsapp VARCHAR(40) NULL AFTER holder_document,
                     ADD COLUMN receipt_data MEDIUMTEXT NULL AFTER whatsapp"
                );
            }
        } catch (Throwable) {
        }
    }

    /** @return array{commission_type:string, commission_value:float, min_withdrawal:float} */
    public function getConfig(): array
    {
        $this->ensureSchema();
        $row = Db::connection()
            ->query('SELECT affiliate_commission_type, affiliate_commission_value, affiliate_min_withdrawal FROM system_settings WHERE id = 1')
            ->fetch(PDO::FETCH_ASSOC);

        $type = ($row['affiliate_commission_type'] ?? 'percent') === 'fixed' ? 'fixed' : 'percent';
        $val = isset($row['affiliate_commission_value']) ? (float) $row['affiliate_commission_value'] : 10.0;
        $min = isset($row['affiliate_min_withdrawal']) ? (float) $row['affiliate_min_withdrawal'] : 20.0;

        return [
            'commission_type' => $type,
            'commission_value' => max(0.0, round($val, 2)),
            'min_withdrawal' => max(1.0, round($min, 2)),
        ];
    }

    /** @return array{commission_type:string, commission_value:float, min_withdrawal:float} */
    public function updateConfig(string $type, float $value, float $minWithdrawal): array
    {
        $this->ensureSchema();
        $cleanType = $type === 'fixed' ? 'fixed' : 'percent';
        $cleanVal = round($value, 2);
        $cleanMin = round($minWithdrawal, 2);

        if ($cleanType === 'percent' && ($cleanVal <= 0 || $cleanVal > 95)) {
            throw new RuntimeException('Informe uma porcentagem válida entre 0,01% e 95%.');
        }
        if ($cleanType === 'fixed' && ($cleanVal <= 0 || $cleanVal > 50000)) {
            throw new RuntimeException('Informe um valor fixo válido maior que zero.');
        }
        if ($cleanMin < 1) {
            throw new RuntimeException('O valor mínimo para saque deve ser de pelo menos R$ 1,00.');
        }

        Db::connection()->prepare(
            'UPDATE system_settings
             SET affiliate_commission_type = :t,
                 affiliate_commission_value = :v,
                 affiliate_min_withdrawal = :m
             WHERE id = 1'
        )->execute([
            't' => $cleanType,
            'v' => $cleanVal,
            'm' => $cleanMin,
        ]);

        return $this->getConfig();
    }

    public function ensureUserAffiliateCode(int $userId): string
    {
        $this->ensureSchema();
        $pdo = Db::connection();
        $stmt = $pdo->prepare('SELECT affiliate_code FROM users WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $userId]);
        $existing = (string) ($stmt->fetchColumn() ?: '');
        if ($existing !== '') {
            return $existing;
        }

        for ($i = 0; $i < 6; $i++) {
            $suffix = strtoupper(substr(bin2hex(random_bytes(3)), 0, 4));
            $code = 'AP' . $userId . $suffix;
            try {
                $pdo->prepare('UPDATE users SET affiliate_code = :c WHERE id = :id AND affiliate_code IS NULL')
                    ->execute(['c' => $code, 'id' => $userId]);
                return $code;
            } catch (Throwable) {
                // Retry on rare collision
            }
        }

        throw new RuntimeException('Não foi possível gerar seu código de afiliado.');
    }

    /** @return array{id:int, name:string, email:string, affiliate_code:string}|null */
    public function resolveAffiliateByCode(string $rawCode): ?array
    {
        $this->ensureSchema();
        $code = strtoupper(trim($rawCode));
        if ($code === '') {
            return null;
        }
        $stmt = Db::connection()->prepare(
            'SELECT id, name, email, affiliate_code FROM users WHERE UPPER(affiliate_code) = :c LIMIT 1'
        );
        $stmt->execute(['c' => $code]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$row) {
            return null;
        }

        return [
            'id' => (int) $row['id'],
            'name' => (string) $row['name'],
            'email' => (string) $row['email'],
            'affiliate_code' => (string) $row['affiliate_code'],
        ];
    }

    /**
     * Marca que o afiliado está ativo no programa caso ainda não tenha sido
     * registrado e envia notificação para o admin na primeira vez.
     */
    public function activateAffiliateIfNeeded(int $userId): void
    {
        $this->ensureSchema();
        $pdo = Db::connection();
        $stmt = $pdo->prepare('SELECT id, name, email, role, affiliate_code, affiliate_registered_at FROM users WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $userId]);
        $user = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$user || ($user['role'] ?? '') === 'admin') {
            return;
        }
        $code = $this->ensureUserAffiliateCode($userId);

        if (empty($user['affiliate_registered_at'])) {
            $upd = $pdo->prepare('UPDATE users SET affiliate_registered_at = NOW() WHERE id = :id AND affiliate_registered_at IS NULL');
            $upd->execute(['id' => $userId]);
            if ($upd->rowCount() > 0) {
                try {
                    (new NotificacaoService())->criarAfiliadoNotificacao(
                        $userId,
                        (string) $user['name'],
                        (string) $user['email'],
                        $code
                    );
                } catch (Throwable) {
                }
            }
        }
    }

    /**
     * Registra comissao NAO RECORRENTE apenas na primeira ativacao/compra de plano do cliente indicado.
     *
     * @param array{id:int, nome:string, valor:float, dias_acesso:int} $plano
     */
    public function recordPlanActivationCommission(
        int $referredUserId,
        array $plano,
        float $valorPago,
        int $pagamentoId
    ): void {
        $this->ensureSchema();
        $pdo = Db::connection();

        $uStmt = $pdo->prepare('SELECT referred_by_user_id FROM users WHERE id = :id LIMIT 1');
        $uStmt->execute(['id' => $referredUserId]);
        $affId = (int) ($uStmt->fetchColumn() ?: 0);

        if ($affId <= 0 || $affId === $referredUserId) {
            return;
        }

        // Verifica se o afiliado ainda existe
        $affStmt = $pdo->prepare('SELECT id FROM users WHERE id = :id LIMIT 1');
        $affStmt->execute(['id' => $affId]);
        if (!$affStmt->fetchColumn()) {
            return;
        }

        // Nao recorrente: apenas 1 comissao por cliente indicado (primeira ativacao de plano)
        $existsStmt = $pdo->prepare('SELECT id FROM affiliate_commissions WHERE referred_user_id = :rid LIMIT 1');
        $existsStmt->execute(['rid' => $referredUserId]);
        if ($existsStmt->fetchColumn()) {
            return;
        }

        $cfg = $this->getConfig();
        $baseValor = max(0.0, round($valorPago, 2));
        if ($baseValor <= 0) {
            return;
        }

        $amount = $cfg['commission_type'] === 'fixed'
            ? round($cfg['commission_value'], 2)
            : round($baseValor * ($cfg['commission_value'] / 100), 2);

        if ($amount <= 0) {
            return;
        }

        try {
            $pdo->prepare(
                'INSERT INTO affiliate_commissions
                 (affiliate_user_id, referred_user_id, pagamento_id, plano_id, plano_nome, plano_valor, commission_type, commission_rate, commission_amount)
                 VALUES (:aff_id, :ref_id, :pag_id, :plano_id, :plano_nome, :plano_valor, :c_type, :c_rate, :c_amt)'
            )->execute([
                'aff_id' => $affId,
                'ref_id' => $referredUserId,
                'pag_id' => $pagamentoId,
                'plano_id' => (int) ($plano['id'] ?? 0) ?: null,
                'plano_nome' => mb_strimwidth((string) ($plano['nome'] ?? 'Plano'), 0, 120),
                'plano_valor' => $baseValor,
                'c_type' => $cfg['commission_type'],
                'c_rate' => $cfg['commission_value'],
                'c_amt' => $amount,
            ]);

            $this->activateAffiliateIfNeeded($affId);
        } catch (Throwable) {
            // Duplicate unique key = ja premiado na 1a ativacao
        }
    }

    /** @return array{total_earned:float, total_pending:float, total_paid:float, available_balance:float} */
    public function getBalancesForUser(int $userId): array
    {
        $pdo = Db::connection();
        $earnedStmt = $pdo->prepare('SELECT COALESCE(SUM(commission_amount), 0) FROM affiliate_commissions WHERE affiliate_user_id = :uid');
        $earnedStmt->execute(['uid' => $userId]);
        $earned = round((float) $earnedStmt->fetchColumn(), 2);

        $pendStmt = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM affiliate_withdrawals WHERE affiliate_user_id = :uid AND status = 'pending'");
        $pendStmt->execute(['uid' => $userId]);
        $pending = round((float) $pendStmt->fetchColumn(), 2);

        $paidStmt = $pdo->prepare("SELECT COALESCE(SUM(amount), 0) FROM affiliate_withdrawals WHERE affiliate_user_id = :uid AND status = 'paid'");
        $paidStmt->execute(['uid' => $userId]);
        $paid = round((float) $paidStmt->fetchColumn(), 2);

        $available = max(0.0, round($earned - $pending - $paid, 2));

        return [
            'total_earned' => $earned,
            'total_pending' => $pending,
            'total_paid' => $paid,
            'available_balance' => $available,
        ];
    }

    public function getMe(int $userId, string $origin): array
    {
        $this->ensureSchema();
        $code = $this->ensureUserAffiliateCode($userId);
        $pdo = Db::connection();

        $uStmt = $pdo->prepare(
            'SELECT id, name, email, affiliate_code, affiliate_registered_at,
                    affiliate_pix_type, affiliate_pix_key, affiliate_holder_name,
                    affiliate_holder_document, affiliate_whatsapp
             FROM users WHERE id = :id LIMIT 1'
        );
        $uStmt->execute(['id' => $userId]);
        $user = $uStmt->fetch(PDO::FETCH_ASSOC) ?: [];

        $cfg = $this->getConfig();
        $balances = $this->getBalancesForUser($userId);

        $refStmt = $pdo->prepare(
            'SELECT u.id, u.name, u.email, u.status, u.created_at,
                    ac.plano_nome, ac.plano_valor, ac.commission_amount, ac.created_at AS activated_at
             FROM users u
             LEFT JOIN affiliate_commissions ac ON ac.referred_user_id = u.id
             WHERE u.referred_by_user_id = :uid
             ORDER BY u.created_at DESC'
        );
        $refStmt->execute(['uid' => $userId]);
        $referralsRaw = $refStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $referrals = array_map(static function (array $r): array {
            $activated = !empty($r['commission_amount']);
            return [
                'id' => (int) $r['id'],
                'name' => (string) $r['name'],
                'email_masked' => self::maskEmail((string) $r['email']),
                'status' => (string) $r['status'],
                'plano_ativado' => $activated,
                'plano_nome' => $r['plano_nome'] ?? null,
                'plano_valor' => $r['plano_valor'] !== null ? (float) $r['plano_valor'] : null,
                'commission_amount' => $r['commission_amount'] !== null ? (float) $r['commission_amount'] : 0.0,
                'created_at' => (string) $r['created_at'],
                'activated_at' => $r['activated_at'] ?? null,
            ];
        }, $referralsRaw);

        $wdStmt = $pdo->prepare(
            'SELECT id, amount, pix_type, pix_key, holder_name, whatsapp, receipt_data, status, admin_note, paid_at, created_at
             FROM affiliate_withdrawals
             WHERE affiliate_user_id = :uid
             ORDER BY id DESC LIMIT 50'
        );
        $wdStmt->execute(['uid' => $userId]);
        $withdrawals = array_map(static fn (array $w): array => [
            'id' => (int) $w['id'],
            'amount' => (float) $w['amount'],
            'pix_type' => $w['pix_type'] ?? null,
            'pix_key' => (string) $w['pix_key'],
            'holder_name' => (string) $w['holder_name'],
            'whatsapp' => $w['whatsapp'] ?? null,
            'receipt_data' => $w['receipt_data'] ?? null,
            'status' => (string) $w['status'],
            'admin_note' => $w['admin_note'] ?? null,
            'paid_at' => $w['paid_at'] ?? null,
            'created_at' => (string) $w['created_at'],
        ], $wdStmt->fetchAll(PDO::FETCH_ASSOC) ?: []);

        $cleanOrigin = rtrim($origin, '/');
        $refLink = ($cleanOrigin !== '' ? $cleanOrigin : '') . '/?ref=' . rawurlencode($code);
        $activatedCount = count(array_filter($referrals, static fn (array $r) => $r['plano_ativado']));

        return [
            'config' => $cfg,
            'profile' => [
                'affiliate_code' => $code,
                'referral_link' => $refLink,
                'affiliate_registered_at' => $user['affiliate_registered_at'] ?? null,
                'pix_type' => $user['affiliate_pix_type'] ?? 'cpf',
                'pix_key' => $user['affiliate_pix_key'] ?? '',
                'holder_name' => $user['affiliate_holder_name'] ?? '',
                'holder_document' => $user['affiliate_holder_document'] ?? '',
                'whatsapp' => $user['affiliate_whatsapp'] ?? '',
                'stats' => [
                    'total_referrals' => count($referrals),
                    'activated_referrals' => $activatedCount,
                    'total_earned' => $balances['total_earned'],
                    'total_pending' => $balances['total_pending'],
                    'total_paid' => $balances['total_paid'],
                    'available_balance' => $balances['available_balance'],
                ],
            ],
            'referrals' => $referrals,
            'withdrawals' => $withdrawals,
        ];
    }

    /** @param array<string,mixed> $input */
    public function savePayoutData(int $userId, array $input, string $origin): array
    {
        $this->ensureSchema();
        $this->ensureUserAffiliateCode($userId);

        $pixType = strtolower(trim((string) ($input['pix_type'] ?? 'cpf')));
        if (!in_array($pixType, self::VALID_PIX_TYPES, true)) {
            $pixType = 'cpf';
        }
        $pixKey = trim((string) ($input['pix_key'] ?? ''));
        $holderName = trim((string) ($input['holder_name'] ?? ''));
        $holderDoc = trim((string) ($input['holder_document'] ?? ''));
        $whatsapp = trim((string) ($input['whatsapp'] ?? ''));

        if ($pixKey === '' || mb_strlen($pixKey) < 3) {
            throw new RuntimeException('Informe sua Chave Pix válida para receber as comissões.');
        }
        if ($holderName === '' || mb_strlen($holderName) < 3) {
            throw new RuntimeException('Informe o nome completo do titular da conta Pix.');
        }
        $waDigits = preg_replace('/\D/', '', $whatsapp) ?? '';
        if (mb_strlen($waDigits) < 10) {
            throw new RuntimeException('Informe um WhatsApp válido com DDD para receber o comprovante do pagamento.');
        }

        $pdo = Db::connection();
        $prevStmt = $pdo->prepare('SELECT affiliate_registered_at, name, email, role, affiliate_code FROM users WHERE id = :id LIMIT 1');
        $prevStmt->execute(['id' => $userId]);
        $prev = $prevStmt->fetch(PDO::FETCH_ASSOC);
        $wasRegistered = !empty($prev['affiliate_registered_at']);

        $pdo->prepare(
            'UPDATE users
             SET affiliate_registered_at = COALESCE(affiliate_registered_at, NOW()),
                 affiliate_pix_type = :pt,
                 affiliate_pix_key = :pk,
                 affiliate_holder_name = :hn,
                 affiliate_holder_document = :hd,
                 affiliate_whatsapp = :wa
             WHERE id = :id'
        )->execute([
            'pt' => $pixType,
            'pk' => mb_strimwidth($pixKey, 0, 180),
            'hn' => mb_strimwidth($holderName, 0, 140),
            'hd' => $holderDoc !== '' ? mb_strimwidth($holderDoc, 0, 40) : null,
            'wa' => $whatsapp !== '' ? mb_strimwidth($whatsapp, 0, 40) : null,
            'id' => $userId,
        ]);

        if (!$wasRegistered && $prev && ($prev['role'] ?? '') !== 'admin') {
            try {
                (new NotificacaoService())->criarAfiliadoNotificacao(
                    $userId,
                    (string) $prev['name'],
                    (string) $prev['email'],
                    (string) ($prev['affiliate_code'] ?? '')
                );
            } catch (Throwable) {
            }
        }

        return $this->getMe($userId, $origin);
    }

    public function requestWithdrawal(int $userId, string $origin): array
    {
        $this->ensureSchema();
        $cfg = $this->getConfig();
        $pdo = Db::connection();

        $pdo->beginTransaction();
        try {
            $uStmt = $pdo->prepare(
                'SELECT id, name, email, affiliate_pix_type, affiliate_pix_key, affiliate_holder_name, affiliate_holder_document, affiliate_whatsapp
                 FROM users WHERE id = :id FOR UPDATE'
            );
            $uStmt->execute(['id' => $userId]);
            $user = $uStmt->fetch(PDO::FETCH_ASSOC);
            if (!$user) {
                throw new RuntimeException('Usuário não encontrado.');
            }

            $pixKey = trim((string) ($user['affiliate_pix_key'] ?? ''));
            $holderName = trim((string) ($user['affiliate_holder_name'] ?? ''));
            $whatsapp = trim((string) ($user['affiliate_whatsapp'] ?? ''));
            $waDigits = preg_replace('/\D/', '', $whatsapp) ?? '';
            if ($pixKey === '' || $holderName === '' || mb_strlen($waDigits) < 10) {
                throw new RuntimeException('Salve sua Chave Pix, Titular e WhatsApp para receber o comprovante antes de solicitar o saque.');
            }

            $balances = $this->getBalancesForUser($userId);
            $available = $balances['available_balance'];
            if ($available < $cfg['min_withdrawal']) {
                throw new RuntimeException(
                    sprintf(
                        'Saldo disponível (R$ %s) abaixo do mínimo para retirada (R$ %s).',
                        number_format($available, 2, ',', '.'),
                        number_format($cfg['min_withdrawal'], 2, ',', '.')
                    )
                );
            }

            $pdo->prepare(
                "INSERT INTO affiliate_withdrawals
                 (affiliate_user_id, amount, pix_type, pix_key, holder_name, holder_document, whatsapp, status)
                 VALUES (:uid, :amt, :pt, :pk, :hn, :hd, :wa, 'pending')"
            )->execute([
                'uid' => $userId,
                'amt' => $available,
                'pt' => $user['affiliate_pix_type'] ?? null,
                'pk' => $pixKey,
                'hn' => $holderName,
                'hd' => $user['affiliate_holder_document'] ?? null,
                'wa' => $whatsapp,
            ]);

            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            if ($e instanceof RuntimeException) {
                throw $e;
            }
            throw new RuntimeException('Não foi possível solicitar o saque: ' . $e->getMessage(), 0, $e);
        }

        try {
            $uInfo = (new UserService())->findById($userId);
            if ($uInfo) {
                (new NotificacaoService())->criarSaqueAfiliadoNotificacao(
                    $userId,
                    (string) $uInfo['name'],
                    (string) $uInfo['email'],
                    (float) ($balances['available_balance'] ?? 0),
                    (string) ($uInfo['affiliate_pix_key'] ?? '')
                );
            }
        } catch (Throwable) {
        }

        return $this->getMe($userId, $origin);
    }

    public function getAdminOverview(): array
    {
        $this->ensureSchema();
        $pdo = Db::connection();
        $cfg = $this->getConfig();

        $affStmt = $pdo->query(
            "SELECT u.id, u.name, u.email, u.affiliate_code, u.affiliate_registered_at,
                    u.affiliate_pix_type, u.affiliate_pix_key, u.affiliate_holder_name,
                    u.affiliate_holder_document, u.affiliate_whatsapp,
                    (SELECT COUNT(*) FROM users r WHERE r.referred_by_user_id = u.id) AS total_referrals,
                    (SELECT COUNT(*) FROM affiliate_commissions ac WHERE ac.affiliate_user_id = u.id) AS activated_referrals,
                    (SELECT COALESCE(SUM(ac.commission_amount), 0) FROM affiliate_commissions ac WHERE ac.affiliate_user_id = u.id) AS total_earned,
                    (SELECT COALESCE(SUM(aw.amount), 0) FROM affiliate_withdrawals aw WHERE aw.affiliate_user_id = u.id AND aw.status = 'pending') AS total_pending,
                    (SELECT COALESCE(SUM(aw.amount), 0) FROM affiliate_withdrawals aw WHERE aw.affiliate_user_id = u.id AND aw.status = 'paid') AS total_paid
             FROM users u
             WHERE u.affiliate_registered_at IS NOT NULL
                OR EXISTS (SELECT 1 FROM users r WHERE r.referred_by_user_id = u.id)
                OR EXISTS (SELECT 1 FROM affiliate_commissions ac WHERE ac.affiliate_user_id = u.id)
             ORDER BY COALESCE(u.affiliate_registered_at, u.created_at) DESC"
        );
        $affRows = $affStmt->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $affiliates = array_map(static function (array $r): array {
            $earned = round((float) ($r['total_earned'] ?? 0), 2);
            $pending = round((float) ($r['total_pending'] ?? 0), 2);
            $paid = round((float) ($r['total_paid'] ?? 0), 2);
            return [
                'user_id' => (int) $r['id'],
                'name' => (string) $r['name'],
                'email' => (string) $r['email'],
                'affiliate_code' => (string) ($r['affiliate_code'] ?? ''),
                'affiliate_registered_at' => $r['affiliate_registered_at'] ?? null,
                'pix_type' => $r['affiliate_pix_type'] ?? null,
                'pix_key' => $r['affiliate_pix_key'] ?? null,
                'holder_name' => $r['affiliate_holder_name'] ?? null,
                'holder_document' => $r['affiliate_holder_document'] ?? null,
                'whatsapp' => $r['affiliate_whatsapp'] ?? null,
                'total_referrals' => (int) ($r['total_referrals'] ?? 0),
                'activated_referrals' => (int) ($r['activated_referrals'] ?? 0),
                'total_earned' => $earned,
                'total_pending' => $pending,
                'total_paid' => $paid,
                'available_balance' => max(0.0, round($earned - $pending - $paid, 2)),
            ];
        }, $affRows);

        $wdRows = $pdo->query(
            "SELECT w.*, u.name AS affiliate_name, u.email AS affiliate_email, u.affiliate_whatsapp AS affiliate_whatsapp
             FROM affiliate_withdrawals w
             JOIN users u ON u.id = w.affiliate_user_id
             ORDER BY FIELD(w.status, 'pending', 'paid', 'rejected'), w.id DESC
             LIMIT 150"
        )->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $withdrawals = array_map(static fn (array $w): array => [
            'id' => (int) $w['id'],
            'affiliate_user_id' => (int) $w['affiliate_user_id'],
            'affiliate_name' => (string) $w['affiliate_name'],
            'affiliate_email' => (string) $w['affiliate_email'],
            'affiliate_whatsapp' => $w['whatsapp'] ?: ($w['affiliate_whatsapp'] ?? null),
            'amount' => (float) $w['amount'],
            'pix_type' => $w['pix_type'] ?? null,
            'pix_key' => (string) $w['pix_key'],
            'holder_name' => (string) $w['holder_name'],
            'holder_document' => $w['holder_document'] ?? null,
            'receipt_data' => $w['receipt_data'] ?? null,
            'status' => (string) $w['status'],
            'admin_note' => $w['admin_note'] ?? null,
            'paid_at' => $w['paid_at'] ?? null,
            'created_at' => (string) $w['created_at'],
        ], $wdRows);

        $commRows = $pdo->query(
            "SELECT ac.*, aff.name AS affiliate_name, u_ref.name AS referred_name, u_ref.email AS referred_email
             FROM affiliate_commissions ac
             JOIN users aff ON aff.id = ac.affiliate_user_id
             JOIN users u_ref ON u_ref.id = ac.referred_user_id
             ORDER BY ac.id DESC LIMIT 100"
        )->fetchAll(PDO::FETCH_ASSOC) ?: [];

        $commissions = array_map(static fn (array $c): array => [
            'id' => (int) $c['id'],
            'affiliate_user_id' => (int) $c['affiliate_user_id'],
            'affiliate_name' => (string) $c['affiliate_name'],
            'referred_user_id' => (int) $c['referred_user_id'],
            'referred_name' => (string) $c['referred_name'],
            'referred_email' => (string) $c['referred_email'],
            'plano_nome' => (string) ($c['plano_nome'] ?? 'Plano'),
            'plano_valor' => (float) $c['plano_valor'],
            'commission_type' => (string) $c['commission_type'],
            'commission_rate' => (float) $c['commission_rate'],
            'commission_amount' => (float) $c['commission_amount'],
            'created_at' => (string) $c['created_at'],
        ], $commRows);

        $summary = [
            'total_affiliates' => count($affiliates),
            'total_referrals' => array_sum(array_column($affiliates, 'total_referrals')),
            'total_activated' => array_sum(array_column($affiliates, 'activated_referrals')),
            'total_commissions' => round(array_sum(array_column($affiliates, 'total_earned')), 2),
            'total_pending_withdrawals' => round(array_sum(array_column($affiliates, 'total_pending')), 2),
            'total_paid_withdrawals' => round(array_sum(array_column($affiliates, 'total_paid')), 2),
        ];

        return [
            'config' => $cfg,
            'summary' => $summary,
            'affiliates' => $affiliates,
            'withdrawals' => $withdrawals,
            'commissions' => $commissions,
        ];
    }

    public function updateWithdrawalStatus(int $id, string $status, ?string $note = null, ?string $receiptData = null): void
    {
        $this->ensureSchema();
        if (!in_array($status, ['paid', 'rejected'], true)) {
            throw new RuntimeException('Status inválido.');
        }
        $pdo = Db::connection();
        $cleanNote = $note !== null && trim($note) !== '' ? mb_strimwidth(trim($note), 0, 255) : null;
        $cleanReceipt = $receiptData !== null && trim($receiptData) !== '' ? trim($receiptData) : null;

        if ($status === 'paid') {
            $pdo->prepare(
                "UPDATE affiliate_withdrawals
                 SET status = 'paid',
                     paid_at = NOW(),
                     admin_note = :note,
                     receipt_data = COALESCE(:receipt, receipt_data)
                 WHERE id = :id"
            )->execute([
                'id' => $id,
                'note' => $cleanNote,
                'receipt' => $cleanReceipt,
            ]);

            // Notifica o afiliado por e-mail com comprovante / detalhes do pagamento (best-effort)
            try {
                $stmt = $pdo->prepare(
                    'SELECT w.*, u.name AS affiliate_name, u.email AS affiliate_email
                     FROM affiliate_withdrawals w
                     JOIN users u ON u.id = w.affiliate_user_id
                     WHERE w.id = :id LIMIT 1'
                );
                $stmt->execute(['id' => $id]);
                $wd = $stmt->fetch(PDO::FETCH_ASSOC);
                if ($wd && !empty($wd['affiliate_email'])) {
                    $valorFmt = 'R$ ' . number_format((float) $wd['amount'], 2, ',', '.');
                    $nome = (string) $wd['affiliate_name'];
                    $pix = (string) $wd['pix_key'];
                    $obs = $cleanNote ? "\nObservação: {$cleanNote}" : '';
                    $body = "Olá {$nome},\n\n"
                        . "Seu pagamento de comissão de afiliado no Alisson Projetos foi realizado via Pix!\n\n"
                        . "Valor pago: {$valorFmt}\n"
                        . "Chave Pix: {$pix}\n"
                        . "Titular: {$wd['holder_name']}{$obs}\n\n"
                        . "Você também pode conferir o histórico e comprovante diretamente na aba Seja Afiliado dentro do sistema.\n";

                    $html = '<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#1e293b">'
                        . '<h2 style="color:#059669">Pagamento de Afiliado Realizado!</h2>'
                        . '<p>Olá <strong>' . htmlspecialchars($nome, ENT_QUOTES) . '</strong>, sua solicitação de saque foi paga via Pix.</p>'
                        . '<div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:14px;margin:12px 0">'
                        . '<p style="margin:4px 0"><strong>Valor pago:</strong> ' . htmlspecialchars($valorFmt, ENT_QUOTES) . '</p>'
                        . '<p style="margin:4px 0"><strong>Chave Pix:</strong> ' . htmlspecialchars($pix, ENT_QUOTES) . '</p>'
                        . '<p style="margin:4px 0"><strong>Titular:</strong> ' . htmlspecialchars((string) $wd['holder_name'], ENT_QUOTES) . '</p>'
                        . ($cleanNote ? '<p style="margin:4px 0"><strong>Observação:</strong> ' . htmlspecialchars($cleanNote, ENT_QUOTES) . '</p>' : '')
                        . '</div>'
                        . '<p style="font-size:12px;color:#475569">Consulte o valor já pago e o comprovante na aba <strong>Seja Afiliado</strong> do seu painel.</p>'
                        . '</div>';

                    $mailOpts = ['body' => $body, 'html' => $html];
                    if ($cleanReceipt && preg_match('#^data:([^;]+);base64,(.+)$#s', $cleanReceipt, $m)) {
                        $bin = base64_decode($m[2], true);
                        if ($bin !== false) {
                            $ext = str_contains($m[1], 'pdf') ? 'pdf' : (str_contains($m[1], 'png') ? 'png' : 'jpg');
                            $mailOpts['attachments'] = [[
                                'filename' => 'comprovante-afiliado-' . $id . '.' . $ext,
                                'mime' => $m[1],
                                'content' => $bin,
                            ]];
                        }
                    }
                    Mailer::send((string) $wd['affiliate_email'], "Comprovante de Pagamento Pix - {$valorFmt}", $mailOpts);
                }
            } catch (Throwable) {
            }
        } else {
            $pdo->prepare("UPDATE affiliate_withdrawals SET status = 'rejected', paid_at = NULL, admin_note = :note WHERE id = :id")
                ->execute(['id' => $id, 'note' => $cleanNote]);
        }
    }

    private static function maskEmail(string $email): string
    {
        if (!str_contains($email, '@')) {
            return $email;
        }
        [$local, $domain] = explode('@', $email, 2);
        $len = mb_strlen($local);
        if ($len <= 2) {
            return mb_substr($local, 0, 1) . '***@' . $domain;
        }
        return mb_substr($local, 0, 2) . str_repeat('*', min(5, $len - 2)) . '@' . $domain;
    }
}
