<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Support\Db;
use RuntimeException;
use Throwable;

final class ServiceProviderService
{
    public const ALL_SERVICES = [
        'projeto_taqueado' => 'Projeto Taqueado',
        'projeto_riscado' => 'Projeto Riscado',
        'impressao_molde_taqueado' => 'Impressão de Molde Taqueado',
        'impressao_molde_riscado' => 'Impressão de Molde Riscado',
    ];

    public const DEFAULT_MONTHLY_FEE = 29.90;
    public const MONTHLY_DAYS = 30;

    private MercadoPagoService $mercadoPago;

    public function __construct()
    {
        $this->mercadoPago = new MercadoPagoService();
    }

    public function ensureSchema(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;

        try {
            $pdo = Db::connection();
            $col = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'prestador_mensal_valor'");
            if ($col && $col->fetch() === false) {
                $pdo->exec('ALTER TABLE system_settings ADD COLUMN prestador_mensal_valor DECIMAL(10,2) NOT NULL DEFAULT 29.90');
            }

            $pdo->exec(
                "CREATE TABLE IF NOT EXISTS service_providers (
                    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                    user_id BIGINT UNSIGNED NOT NULL,
                    nome VARCHAR(140) NOT NULL,
                    email VARCHAR(180) NOT NULL,
                    whatsapp VARCHAR(40) NOT NULL,
                    cidade_uf VARCHAR(120) NULL,
                    descricao VARCHAR(500) NULL,
                    valor_base DECIMAL(10,2) NOT NULL DEFAULT 0.00,
                    servicos_json TEXT NOT NULL,
                    status ENUM('pending_payment','active','expired','inactive') NOT NULL DEFAULT 'pending_payment',
                    monthly_expires_at DATETIME NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    UNIQUE KEY uq_service_providers_user (user_id),
                    INDEX idx_service_providers_status_exp (status, monthly_expires_at)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
            );

            $pdo->exec(
                "CREATE TABLE IF NOT EXISTS service_provider_payments (
                    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
                    provider_id BIGINT UNSIGNED NOT NULL,
                    user_id BIGINT UNSIGNED NOT NULL,
                    valor DECIMAL(10,2) NOT NULL,
                    dias_acesso INT UNSIGNED NOT NULL DEFAULT 30,
                    metodo VARCHAR(20) NOT NULL DEFAULT 'pix',
                    status VARCHAR(30) NOT NULL DEFAULT 'pending',
                    mp_payment_id VARCHAR(80) NULL,
                    qr_code TEXT NULL,
                    qr_code_base64 LONGTEXT NULL,
                    paid_at DATETIME NULL,
                    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                    INDEX idx_sp_pay_provider (provider_id),
                    INDEX idx_sp_pay_user (user_id),
                    INDEX idx_sp_pay_mp (mp_payment_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
            );
        } catch (Throwable) {
        }
    }

    public function isLocalDev(): bool
    {
        return Application::instance()->env('APP_ENV', 'production') === 'local';
    }

    public function getConfig(): array
    {
        $this->ensureSchema();
        $row = Db::connection()->query('SELECT prestador_mensal_valor, mercado_pago_public_key FROM system_settings WHERE id = 1')->fetch();
        $valorMensal = $row ? (float) ($row['prestador_mensal_valor'] ?? self::DEFAULT_MONTHLY_FEE) : self::DEFAULT_MONTHLY_FEE;
        return [
            'valor_mensal' => max(0.0, round($valorMensal, 2)),
            'dias_ciclo' => self::MONTHLY_DAYS,
            'mp_public_key' => $row['mercado_pago_public_key'] ?? null,
            'dev_mode' => $this->isLocalDev(),
        ];
    }

    public function updateMonthlyFee(float $valor): array
    {
        $this->ensureSchema();
        $safe = max(0.50, round($valor, 2));
        Db::connection()
            ->prepare('UPDATE system_settings SET prestador_mensal_valor = :v WHERE id = 1')
            ->execute(['v' => $safe]);
        return $this->getConfig();
    }

    public function findByUserId(int $userId): ?array
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare('SELECT * FROM service_providers WHERE user_id = :uid LIMIT 1');
        $stmt->execute(['uid' => $userId]);
        $row = $stmt->fetch();
        return $row === false ? null : $this->toPublicArray($row);
    }

    public function findById(int $id): ?array
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare('SELECT * FROM service_providers WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch();
        return $row === false ? null : $this->toPublicArray($row);
    }

    /**
     * @param array{nome:string, email:string, whatsapp:string, cidade_uf?:?string, descricao?:?string, valor_base:float, servicos:string[]} $data
     */
    public function upsertProfile(int $userId, array $data): array
    {
        $this->ensureSchema();
        $pdo = Db::connection();

        $servicos = array_values(array_unique(array_filter(
            $data['servicos'],
            static fn ($s) => is_string($s) && array_key_exists($s, self::ALL_SERVICES)
        )));

        $existing = $this->findByUserId($userId);
        if ($existing === null) {
            $stmt = $pdo->prepare(
                "INSERT INTO service_providers (user_id, nome, email, whatsapp, cidade_uf, descricao, valor_base, servicos_json, status)
                 VALUES (:uid, :nome, :email, :wa, :cidade, :desc, :valor, :servicos, 'pending_payment')"
            );
            $stmt->execute([
                'uid' => $userId,
                'nome' => $data['nome'],
                'email' => $data['email'],
                'wa' => $data['whatsapp'],
                'cidade' => $data['cidade_uf'] ?: null,
                'desc' => $data['descricao'] ?: null,
                'valor' => max(0.0, round((float) $data['valor_base'], 2)),
                'servicos' => json_encode($servicos, JSON_UNESCAPED_UNICODE),
            ]);
        } else {
            $stmt = $pdo->prepare(
                'UPDATE service_providers
                 SET nome = :nome, email = :email, whatsapp = :wa, cidade_uf = :cidade, descricao = :desc, valor_base = :valor, servicos_json = :servicos
                 WHERE user_id = :uid'
            );
            $stmt->execute([
                'uid' => $userId,
                'nome' => $data['nome'],
                'email' => $data['email'],
                'wa' => $data['whatsapp'],
                'cidade' => $data['cidade_uf'] ?: null,
                'desc' => $data['descricao'] ?: null,
                'valor' => max(0.0, round((float) $data['valor_base'], 2)),
                'servicos' => json_encode($servicos, JSON_UNESCAPED_UNICODE),
            ]);
        }

        return $this->findByUserId($userId) ?? [];
    }

    /**
     * Lista todos os prestadores com assinatura mensal ATIVA e dentro do prazo.
     * Se `$serviceFilter` for informado, filtra quem presta aquele serviço.
     */
    public function listActivePublic(?string $serviceFilter = null): array
    {
        $this->ensureSchema();
        $stmt = Db::connection()->query(
            "SELECT * FROM service_providers
             WHERE status = 'active'
               AND monthly_expires_at IS NOT NULL
               AND monthly_expires_at > NOW()
             ORDER BY valor_base ASC, id DESC"
        );
        $rows = $stmt->fetchAll();
        $list = [];
        foreach ($rows as $r) {
            $pub = $this->toPublicArray($r);
            if ($serviceFilter !== null && $serviceFilter !== '' && !in_array($serviceFilter, $pub['servicos'], true)) {
                continue;
            }
            $list[] = $pub;
        }
        return $list;
    }

    public function listAllAdmin(): array
    {
        $this->ensureSchema();
        $rows = Db::connection()->query(
            'SELECT sp.*, u.name AS user_name
             FROM service_providers sp
             LEFT JOIN users u ON u.id = sp.user_id
             ORDER BY sp.created_at DESC'
        )->fetchAll();

        return array_map(function (array $r): array {
            $item = $this->toPublicArray($r);
            $item['user_name'] = $r['user_name'] ?? null;
            return $item;
        }, $rows);
    }

    public function adminActivateDays(int $providerId, int $days = 30): ?array
    {
        $this->ensureSchema();
        $safeDays = max(1, min(365, $days));
        Db::connection()->prepare(
            "UPDATE service_providers
             SET status = 'active',
                 monthly_expires_at = DATE_ADD(GREATEST(NOW(), COALESCE(monthly_expires_at, NOW())), INTERVAL :dias DAY)
             WHERE id = :id"
        )->execute(['id' => $providerId, 'dias' => $safeDays]);
        return $this->findById($providerId);
    }

    public function adminSetStatus(int $providerId, string $status): ?array
    {
        $this->ensureSchema();
        if (!in_array($status, ['active', 'inactive', 'pending_payment'], true)) {
            return null;
        }
        Db::connection()->prepare('UPDATE service_providers SET status = :st WHERE id = :id')
            ->execute(['id' => $providerId, 'st' => $status]);
        return $this->findById($providerId);
    }

    public function listUserPayments(int $userId): array
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare(
            'SELECT * FROM service_provider_payments WHERE user_id = :uid ORDER BY id DESC LIMIT 10'
        );
        $stmt->execute(['uid' => $userId]);
        return array_map(fn (array $r) => $this->toPublicPayment($r), $stmt->fetchAll());
    }

    public function findPaymentRaw(int $paymentId): ?array
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare('SELECT * FROM service_provider_payments WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $paymentId]);
        $row = $stmt->fetch();
        return $row === false ? null : $row;
    }

    public function createPixPayment(int $userId, string $userEmail, string $notificationUrl): array
    {
        $this->ensureSchema();
        $provider = $this->findByUserId($userId);
        if ($provider === null) {
            throw new RuntimeException('Salve seu cadastro de prestador antes de pagar a taxa mensal.');
        }

        $cfg = $this->getConfig();
        $valor = max(0.50, (float) $cfg['valor_mensal']);
        $pdo = Db::connection();

        $stmt = $pdo->prepare(
            "INSERT INTO service_provider_payments (provider_id, user_id, valor, dias_acesso, metodo, status)
             VALUES (:pid, :uid, :valor, :dias, 'pix', 'pending')"
        );
        $stmt->execute([
            'pid' => $provider['id'],
            'uid' => $userId,
            'valor' => $valor,
            'dias' => self::MONTHLY_DAYS,
        ]);
        $paymentId = (int) $pdo->lastInsertId();

        try {
            $pix = $this->mercadoPago->createPixPayment(
                $valor,
                'Prestador de Serviço Mensal (30 dias) - Alisson Projetos',
                'prestador-' . $paymentId,
                $userEmail,
                $notificationUrl
            );
        } catch (Throwable $e) {
            $pdo->prepare("UPDATE service_provider_payments SET status = 'rejected' WHERE id = :id")
                ->execute(['id' => $paymentId]);
            throw $e;
        }

        $pdo->prepare(
            'UPDATE service_provider_payments SET mp_payment_id = :mp_id, qr_code = :qr, qr_code_base64 = :qr64 WHERE id = :id'
        )->execute([
            'id' => $paymentId,
            'mp_id' => $pix['id'],
            'qr' => $pix['qr_code'],
            'qr64' => $pix['qr_code_base64'],
        ]);

        return $this->toPublicPayment($this->findPaymentRaw($paymentId) ?? []);
    }

    /**
     * @param array{token:string, payment_method_id:string, installments:int, issuer_id:?int, identification:?array{type:string, number:string}, device_id:?string} $card
     */
    public function createCardPayment(int $userId, string $userEmail, string $notificationUrl, array $card): array
    {
        $this->ensureSchema();
        $provider = $this->findByUserId($userId);
        if ($provider === null) {
            throw new RuntimeException('Salve seu cadastro de prestador antes de pagar a taxa mensal.');
        }

        $cfg = $this->getConfig();
        $valor = (float) $cfg['valor_mensal'];
        if ($valor < 5.0) {
            throw new RuntimeException('Pagamento por cartão liberado apenas para valores a partir de R$ 5,00. Utilize o Pix.');
        }
        $pdo = Db::connection();

        $stmt = $pdo->prepare(
            "INSERT INTO service_provider_payments (provider_id, user_id, valor, dias_acesso, metodo, status)
             VALUES (:pid, :uid, :valor, :dias, 'cartao', 'pending')"
        );
        $stmt->execute([
            'pid' => $provider['id'],
            'uid' => $userId,
            'valor' => $valor,
            'dias' => self::MONTHLY_DAYS,
        ]);
        $paymentId = (int) $pdo->lastInsertId();

        try {
            $resp = $this->mercadoPago->createCardPayment(
                $valor,
                'Prestador de Serviço Mensal (30 dias) - Alisson Projetos',
                'prestador-' . $paymentId,
                $userEmail,
                $notificationUrl,
                $card['token'],
                $card['payment_method_id'],
                1,
                $card['issuer_id'],
                $card['identification'],
                $card['device_id']
            );
        } catch (Throwable $e) {
            $pdo->prepare("UPDATE service_provider_payments SET status = 'rejected' WHERE id = :id")
                ->execute(['id' => $paymentId]);
            throw $e;
        }

        $pdo->prepare('UPDATE service_provider_payments SET mp_payment_id = :mp_id WHERE id = :id')
            ->execute(['id' => $paymentId, 'mp_id' => $resp['id']]);

        $fresh = $this->findPaymentRaw($paymentId);
        if ($fresh !== null && ($resp['status'] ?? '') === 'approved') {
            $this->approvePaymentRow($fresh);
            $fresh = $this->findPaymentRaw($paymentId);
        } elseif (($resp['status'] ?? '') === 'rejected' || ($resp['status'] ?? '') === 'cancelled') {
            $pdo->prepare("UPDATE service_provider_payments SET status = 'rejected' WHERE id = :id")
                ->execute(['id' => $paymentId]);
            $fresh = $this->findPaymentRaw($paymentId);
        }

        return $this->toPublicPayment($fresh ?? []);
    }

    public function reconcilePayment(int $paymentId): ?array
    {
        $row = $this->findPaymentRaw($paymentId);
        if ($row === null) {
            return null;
        }
        if (($row['status'] ?? '') === 'approved') {
            return $this->toPublicPayment($row);
        }
        if (!empty($row['mp_payment_id'])) {
            try {
                $mp = $this->mercadoPago->fetchPayment((string) $row['mp_payment_id']);
                if (($mp['status'] ?? '') === 'approved') {
                    $this->approvePaymentRow($row);
                    $row = $this->findPaymentRaw($paymentId) ?? $row;
                } elseif (in_array($mp['status'] ?? '', ['rejected', 'cancelled'], true)) {
                    Db::connection()->prepare("UPDATE service_provider_payments SET status = 'rejected' WHERE id = :id")
                        ->execute(['id' => $paymentId]);
                    $row = $this->findPaymentRaw($paymentId) ?? $row;
                }
            } catch (Throwable) {
                // não trava polling
            }
        }
        return $this->toPublicPayment($row);
    }

    public function reconcileByMpPaymentId(string $mpPaymentId): void
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare('SELECT id FROM service_provider_payments WHERE mp_payment_id = :mp LIMIT 1');
        $stmt->execute(['mp' => $mpPaymentId]);
        $id = $stmt->fetchColumn();
        if ($id !== false) {
            $this->reconcilePayment((int) $id);
        }
    }

    public function simulateApproved(int $userId, int $paymentId): ?array
    {
        if (!$this->isLocalDev()) {
            return null;
        }
        $row = $this->findPaymentRaw($paymentId);
        if ($row === null || (int) $row['user_id'] !== $userId) {
            return null;
        }
        $this->approvePaymentRow($row);
        $fresh = $this->findPaymentRaw($paymentId);
        return $fresh ? $this->toPublicPayment($fresh) : null;
    }

    private function approvePaymentRow(array $row): void
    {
        $pdo = Db::connection();
        $id = (int) $row['id'];
        $providerId = (int) $row['provider_id'];
        $dias = max(1, (int) ($row['dias_acesso'] ?? self::MONTHLY_DAYS));

        $pdo->beginTransaction();
        $justApproved = false;
        try {
            $lock = $pdo->prepare('SELECT status FROM service_provider_payments WHERE id = :id FOR UPDATE');
            $lock->execute(['id' => $id]);
            $st = $lock->fetchColumn();
            if ($st !== 'approved') {
                $pdo->prepare("UPDATE service_provider_payments SET status = 'approved', paid_at = NOW() WHERE id = :id")
                    ->execute(['id' => $id]);
                $pdo->prepare(
                    "UPDATE service_providers
                     SET status = 'active',
                         monthly_expires_at = DATE_ADD(GREATEST(NOW(), COALESCE(monthly_expires_at, NOW())), INTERVAL :dias DAY)
                     WHERE id = :pid"
                )->execute(['pid' => $providerId, 'dias' => $dias]);
                $justApproved = true;
            }
            $pdo->commit();
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) {
                $pdo->rollBack();
            }
            throw $e;
        }

        if ($justApproved) {
            try {
                $prov = $this->findById($providerId);
                (new NotificacaoService())->criarPrestadorNotificacao(
                    (int) $row['user_id'],
                    (string) ($prov['nome'] ?? 'Prestador'),
                    (float) ($row['valor'] ?? 0),
                    (string) ($row['metodo'] ?? 'pix'),
                    $id
                );
            } catch (Throwable) {
            }
        }
    }

    public function toPublicArray(array $row): array
    {
        $servicos = json_decode((string) ($row['servicos_json'] ?? '[]'), true);
        if (!is_array($servicos)) {
            $servicos = [];
        }
        $expiresAt = $row['monthly_expires_at'] ?? null;
        $status = (string) ($row['status'] ?? 'pending_payment');
        $isActive = $status === 'active' && !empty($expiresAt) && strtotime((string) $expiresAt) > time();
        if ($status === 'active' && !$isActive) {
            $status = 'expired';
        }
        $waDigits = preg_replace('/\D/', '', (string) ($row['whatsapp'] ?? '')) ?? '';

        return [
            'id' => (int) ($row['id'] ?? 0),
            'user_id' => (int) ($row['user_id'] ?? 0),
            'nome' => (string) ($row['nome'] ?? ''),
            'email' => (string) ($row['email'] ?? ''),
            'whatsapp' => (string) ($row['whatsapp'] ?? ''),
            'whatsapp_digits' => $waDigits,
            'cidade_uf' => $row['cidade_uf'] ?? null,
            'descricao' => $row['descricao'] ?? null,
            'valor_base' => (float) ($row['valor_base'] ?? 0),
            'servicos' => array_values($servicos),
            'status' => $status,
            'is_active_monthly' => $isActive,
            'monthly_expires_at' => $expiresAt,
            'created_at' => $row['created_at'] ?? null,
        ];
    }

    public function toPublicPayment(array $row): array
    {
        return [
            'id' => (int) ($row['id'] ?? 0),
            'provider_id' => (int) ($row['provider_id'] ?? 0),
            'valor' => (float) ($row['valor'] ?? 0),
            'dias_acesso' => (int) ($row['dias_acesso'] ?? self::MONTHLY_DAYS),
            'metodo' => (string) ($row['metodo'] ?? 'pix'),
            'status' => (string) ($row['status'] ?? 'pending'),
            'qr_code' => $row['qr_code'] ?? null,
            'qr_code_base64' => $row['qr_code_base64'] ?? null,
            'paid_at' => $row['paid_at'] ?? null,
            'created_at' => $row['created_at'] ?? null,
        ];
    }
}
