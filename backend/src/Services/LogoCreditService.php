<?php

declare(strict_types=1);

namespace App\Services;

use App\Support\Db;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Gerencia pacotes de creditos de logo propria nos moldes, saldo/logo do usuario,
 * consumo atomico de 1 credito por molde impresso e cobranca Pix via Mercado Pago.
 */
final class LogoCreditService
{
    private MercadoPagoService $mercadoPago;

    public function __construct()
    {
        $this->mercadoPago = new MercadoPagoService();
    }

    /**
     * Garante que colunas/tabelas existam mesmo se migrate.php ainda nao rodou.
     */
    private function ensureSchema(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;

        $pdo = Db::connection();
        try {
            $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'logo_credits'");
            if ($stmt && $stmt->fetch() === false) {
                $pdo->exec("ALTER TABLE users
                    ADD COLUMN logo_credits INT UNSIGNED NOT NULL DEFAULT 0,
                    ADD COLUMN custom_logo_data LONGTEXT NULL");
            }
            $stmtFree = $pdo->query("SHOW COLUMNS FROM users LIKE 'fan_artwork_free_used'");
            if ($stmtFree && $stmtFree->fetch() === false) {
                $pdo->exec("ALTER TABLE users
                    ADD COLUMN fan_artwork_free_used TINYINT(1) NOT NULL DEFAULT 0");
            }
        } catch (Throwable) {
        }

        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS logo_credit_packages (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                nome VARCHAR(120) NOT NULL,
                creditos INT UNSIGNED NOT NULL,
                valor DECIMAL(10,2) NOT NULL,
                ativo TINYINT(1) NOT NULL DEFAULT 1,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $count = (int) $pdo->query("SELECT COUNT(*) FROM logo_credit_packages")->fetchColumn();
            if ($count === 0) {
                $pdo->exec("INSERT INTO logo_credit_packages (nome, creditos, valor, ativo) VALUES
                    ('1 Crédito Avulso', 1, 9.90, 1),
                    ('Pacote 5 Créditos', 5, 39.90, 1),
                    ('Pacote 10 Créditos', 10, 69.90, 1)");
            }

            $pdo->exec("CREATE TABLE IF NOT EXISTS logo_credit_payments (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                user_id BIGINT UNSIGNED NOT NULL,
                package_id BIGINT UNSIGNED NOT NULL,
                creditos INT UNSIGNED NOT NULL,
                valor DECIMAL(10,2) NOT NULL,
                metodo VARCHAR(20) NOT NULL DEFAULT 'pix',
                status VARCHAR(30) NOT NULL DEFAULT 'pending',
                mp_payment_id VARCHAR(80) NULL,
                qr_code TEXT NULL,
                qr_code_base64 LONGTEXT NULL,
                credited_at DATETIME NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_logo_credit_payments_user (user_id),
                KEY idx_logo_credit_payments_mp (mp_payment_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $colMetodo = $pdo->query("SHOW COLUMNS FROM logo_credit_payments LIKE 'metodo'");
            if ($colMetodo && $colMetodo->fetch() === false) {
                $pdo->exec("ALTER TABLE logo_credit_payments ADD COLUMN metodo VARCHAR(20) NOT NULL DEFAULT 'pix' AFTER valor");
            }
        } catch (Throwable) {
        }
    }

    /**
     * @return array<int, array{id:int, nome:string, creditos:int, valor:float, ativo:bool}>
     */
    public function listPackages(bool $onlyActive = false): array
    {
        $this->ensureSchema();
        $sql = $onlyActive
            ? 'SELECT id, nome, creditos, valor, ativo FROM logo_credit_packages WHERE ativo = 1 ORDER BY creditos ASC, valor ASC'
            : 'SELECT id, nome, creditos, valor, ativo FROM logo_credit_packages ORDER BY creditos ASC, valor ASC';
        $rows = Db::connection()->query($sql)->fetchAll(PDO::FETCH_ASSOC);

        return array_map(static fn (array $r): array => [
            'id' => (int) $r['id'],
            'nome' => (string) $r['nome'],
            'creditos' => (int) $r['creditos'],
            'valor' => (float) $r['valor'],
            'ativo' => (bool) ((int) $r['ativo']),
        ], $rows ?: []);
    }

    /**
     * Retorna o valor unitario de 1 credito (usa o pacote ativo de 1 credito,
     * ou o menor pacote ativo dividido pela quantidade de creditos).
     */
    public function getUnitCreditPrice(): float
    {
        $packages = $this->listPackages(true);
        foreach ($packages as $p) {
            if ($p['creditos'] === 1 && $p['valor'] > 0) {
                return (float) $p['valor'];
            }
        }
        if (count($packages) > 0 && $packages[0]['creditos'] > 0) {
            return round($packages[0]['valor'] / $packages[0]['creditos'], 2);
        }
        return 9.90;
    }

    public function buildCustomPackage(int $creditos): array
    {
        $qty = max(1, min(500, $creditos));
        $unit = $this->getUnitCreditPrice();
        return [
            'id' => 0,
            'nome' => sprintf('%d %s Avulso%s', $qty, $qty === 1 ? 'Crédito' : 'Créditos', $qty === 1 ? '' : 's'),
            'creditos' => $qty,
            'valor' => round($qty * $unit, 2),
            'ativo' => true,
        ];
    }

    public function findPackage(int $id): ?array
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare(
            'SELECT id, nome, creditos, valor, ativo FROM logo_credit_packages WHERE id = :id LIMIT 1'
        );
        $stmt->execute(['id' => $id]);
        $r = $stmt->fetch(PDO::FETCH_ASSOC);
        if (!$r) {
            return null;
        }

        return [
            'id' => (int) $r['id'],
            'nome' => (string) $r['nome'],
            'creditos' => (int) $r['creditos'],
            'valor' => (float) $r['valor'],
            'ativo' => (bool) ((int) $r['ativo']),
        ];
    }

    public function createPackage(string $nome, int $creditos, float $valor, bool $ativo = true): array
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare(
            'INSERT INTO logo_credit_packages (nome, creditos, valor, ativo) VALUES (:nome, :creditos, :valor, :ativo)'
        );
        $stmt->execute([
            'nome' => $nome,
            'creditos' => $creditos,
            'valor' => $valor,
            'ativo' => $ativo ? 1 : 0,
        ]);
        $id = (int) Db::connection()->lastInsertId();

        return $this->findPackage($id) ?? [
            'id' => $id,
            'nome' => $nome,
            'creditos' => $creditos,
            'valor' => $valor,
            'ativo' => $ativo,
        ];
    }

    public function updatePackage(int $id, string $nome, int $creditos, float $valor, bool $ativo): ?array
    {
        $this->ensureSchema();
        if ($this->findPackage($id) === null) {
            return null;
        }
        $stmt = Db::connection()->prepare(
            'UPDATE logo_credit_packages SET nome = :nome, creditos = :creditos, valor = :valor, ativo = :ativo WHERE id = :id'
        );
        $stmt->execute([
            'id' => $id,
            'nome' => $nome,
            'creditos' => $creditos,
            'valor' => $valor,
            'ativo' => $ativo ? 1 : 0,
        ]);

        return $this->findPackage($id);
    }

    public function deletePackage(int $id): bool
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare('DELETE FROM logo_credit_packages WHERE id = :id');
        $stmt->execute(['id' => $id]);

        return $stmt->rowCount() > 0;
    }

    /**
     * @return array{credits:int, fan_artwork_free_remaining:int, custom_logo_data:?string, packages:array<int,array<string,mixed>>}
     */
    public function getUserState(int $userId): array
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare(
            'SELECT logo_credits, custom_logo_data, fan_artwork_free_used FROM users WHERE id = :id LIMIT 1'
        );
        $stmt->execute(['id' => $userId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return [
            'credits' => (int) ($row['logo_credits'] ?? 0),
            'fan_artwork_free_remaining' => ((int) ($row['fan_artwork_free_used'] ?? 0) === 0) ? 1 : 0,
            'custom_logo_data' => isset($row['custom_logo_data']) && $row['custom_logo_data'] !== ''
                ? (string) $row['custom_logo_data']
                : null,
            'packages' => $this->listPackages(true),
        ];
    }

    public function saveUserLogo(int $userId, ?string $logoDataUrl): void
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare(
            'UPDATE users SET custom_logo_data = :logo WHERE id = :id'
        );
        $stmt->execute([
            'id' => $userId,
            'logo' => ($logoDataUrl !== null && $logoDataUrl !== '') ? $logoDataUrl : null,
        ]);
    }

    /**
     * Consome 1 credito atomicamente (protegido contra concorrencia).
     * Retorna o novo saldo ou null se nao houver saldo suficiente.
     */
    public function consumeOneCredit(int $userId): ?int
    {
        $this->ensureSchema();
        $pdo = Db::connection();
        $stmt = $pdo->prepare(
            'UPDATE users SET logo_credits = logo_credits - 1 WHERE id = :id AND logo_credits > 0'
        );
        $stmt->execute(['id' => $userId]);
        if ($stmt->rowCount() === 0) {
            return null;
        }
        $sel = $pdo->prepare('SELECT logo_credits FROM users WHERE id = :id LIMIT 1');
        $sel->execute(['id' => $userId]);

        return (int) $sel->fetchColumn();
    }

    /**
     * Autoriza o uso de imagem nos gomos (arte no leque):
     * - 1o uso do cliente e gratuito (marca fan_artwork_free_used = 1).
     * - A partir do 2o uso, consome 1 credito do saldo logo_credits atomicamente.
     * Retorna array com novo saldo ou null se nao houver credito.
     *
     * @return ?array{credits:int, fan_artwork_free_remaining:int, used_free:bool}
     */
    public function consumeFanArtworkCredit(int $userId): ?array
    {
        $this->ensureSchema();
        $pdo = Db::connection();

        // 1) Tenta consumir o 1 credito gratis (teste unico)
        $freeStmt = $pdo->prepare(
            'UPDATE users SET fan_artwork_free_used = 1 WHERE id = :id AND fan_artwork_free_used = 0'
        );
        $freeStmt->execute(['id' => $userId]);
        if ($freeStmt->rowCount() > 0) {
            $sel = $pdo->prepare('SELECT logo_credits FROM users WHERE id = :id LIMIT 1');
            $sel->execute(['id' => $userId]);
            return [
                'credits' => (int) $sel->fetchColumn(),
                'fan_artwork_free_remaining' => 0,
                'used_free' => true,
            ];
        }

        // 2) Ja usou o gratis -> exige e consome 1 credito pago
        $paidStmt = $pdo->prepare(
            'UPDATE users SET logo_credits = logo_credits - 1 WHERE id = :id AND logo_credits > 0'
        );
        $paidStmt->execute(['id' => $userId]);
        if ($paidStmt->rowCount() === 0) {
            return null;
        }
        $sel = $pdo->prepare('SELECT logo_credits FROM users WHERE id = :id LIMIT 1');
        $sel->execute(['id' => $userId]);

        return [
            'credits' => (int) $sel->fetchColumn(),
            'fan_artwork_free_remaining' => 0,
            'used_free' => false,
        ];
    }

    public function grantCredits(int $userId, int $delta): int
    {
        $this->ensureSchema();
        $pdo = Db::connection();
        $stmt = $pdo->prepare(
            'UPDATE users SET logo_credits = GREATEST(0, CAST(logo_credits AS SIGNED) + :delta) WHERE id = :id'
        );
        $stmt->execute(['id' => $userId, 'delta' => $delta]);
        $sel = $pdo->prepare('SELECT logo_credits FROM users WHERE id = :id LIMIT 1');
        $sel->execute(['id' => $userId]);

        return (int) $sel->fetchColumn();
    }

    /**
     * Cria cobranca Pix via Mercado Pago para um pacote de creditos de logo.
     */
    public function createPixPayment(int $userId, string $userEmail, array $package, string $notificationUrl): array
    {
        $this->ensureSchema();
        $pdo = Db::connection();
        $stmt = $pdo->prepare(
            "INSERT INTO logo_credit_payments (user_id, package_id, creditos, valor, metodo, status)
             VALUES (:user_id, :package_id, :creditos, :valor, 'pix', 'pending')"
        );
        $stmt->execute([
            'user_id' => $userId,
            'package_id' => $package['id'],
            'creditos' => $package['creditos'],
            'valor' => $package['valor'],
        ]);
        $id = (int) $pdo->lastInsertId();

        try {
            $pix = $this->mercadoPago->createPixPayment(
                (float) $package['valor'],
                sprintf('%s (%d créditos logo) - Alisson Projetos', $package['nome'], $package['creditos']),
                'logo-credit-' . $id,
                $userEmail,
                $notificationUrl
            );
        } catch (Throwable $e) {
            $pdo->prepare("UPDATE logo_credit_payments SET status = 'rejected' WHERE id = :id")
                ->execute(['id' => $id]);
            throw $e;
        }

        $pdo->prepare(
            'UPDATE logo_credit_payments SET mp_payment_id = :mp_id, qr_code = :qr, qr_code_base64 = :qr64 WHERE id = :id'
        )->execute([
            'id' => $id,
            'mp_id' => $pix['id'],
            'qr' => $pix['qr_code'],
            'qr64' => $pix['qr_code_base64'],
        ]);

        return $this->toPublicPayment($this->findPaymentRaw($id) ?? []);
    }

    /**
     * Cria cobranca por cartao de credito via Mercado Pago para um pacote de creditos de logo.
     *
     * @param array{token:string, payment_method_id:string, installments:int, issuer_id:?int, identification:?array{type:string, number:string}, device_id:?string} $card
     */
    public function createCardPayment(
        int $userId,
        string $userEmail,
        array $package,
        string $notificationUrl,
        array $card
    ): array {
        $this->ensureSchema();
        $pdo = Db::connection();
        $stmt = $pdo->prepare(
            "INSERT INTO logo_credit_payments (user_id, package_id, creditos, valor, metodo, status)
             VALUES (:user_id, :package_id, :creditos, :valor, 'cartao', 'pending')"
        );
        $stmt->execute([
            'user_id' => $userId,
            'package_id' => $package['id'],
            'creditos' => $package['creditos'],
            'valor' => $package['valor'],
        ]);
        $id = (int) $pdo->lastInsertId();

        try {
            $resp = $this->mercadoPago->createCardPayment(
                (float) $package['valor'],
                sprintf('%s (%d créditos logo) - Alisson Projetos', $package['nome'], $package['creditos']),
                'logo-credit-' . $id,
                $userEmail,
                $notificationUrl,
                $card['token'],
                $card['payment_method_id'],
                max(1, min(4, $card['installments'])),
                $card['issuer_id'],
                $card['identification'],
                $card['device_id']
            );
        } catch (Throwable $e) {
            $pdo->prepare("UPDATE logo_credit_payments SET status = 'rejected' WHERE id = :id")
                ->execute(['id' => $id]);
            throw $e;
        }

        $pdo->prepare('UPDATE logo_credit_payments SET mp_payment_id = :mp_id WHERE id = :id')
            ->execute(['id' => $id, 'mp_id' => $resp['id']]);

        $fresh = $this->findPaymentRaw($id);
        return $fresh ? $this->reconcileRow($fresh) : $this->toPublicPayment([]);
    }

    public function reconcileByLocalId(int $paymentId, int $userId): ?array
    {
        $this->ensureSchema();
        $row = $this->findPaymentRaw($paymentId);
        if (!$row || (int) $row['user_id'] !== $userId) {
            return null;
        }

        return $this->reconcileRow($row);
    }

    public function reconcileByMpPaymentId(string $mpPaymentId): void
    {
        $this->ensureSchema();
        $stmt = Db::connection()->prepare(
            'SELECT * FROM logo_credit_payments WHERE mp_payment_id = :mp_id LIMIT 1'
        );
        $stmt->execute(['mp_id' => $mpPaymentId]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);
        if ($row) {
            $this->reconcileRow($row);
        }
    }

    private function reconcileRow(array $row): array
    {
        $status = (string) ($row['status'] ?? 'pending');
        if ($status === 'approved' && !empty($row['credited_at'])) {
            return $this->toPublicPayment($row);
        }

        $mpId = (string) ($row['mp_payment_id'] ?? '');
        if ($mpId === '') {
            return $this->toPublicPayment($row);
        }

        $mp = $this->mercadoPago->fetchPayment($mpId);
        $mpStatus = (string) ($mp['status'] ?? 'pending');

        $newStatus = match ($mpStatus) {
            'approved' => 'approved',
            'rejected' => 'rejected',
            'cancelled', 'refunded', 'charged_back' => 'cancelled',
            default => 'pending',
        };

        $pdo = Db::connection();
        $justCredited = false;
        $creditedUserId = 0;
        $creditedAmount = 0;
        if ($newStatus === 'approved') {
            $pdo->beginTransaction();
            try {
                // Lock row to guarantee idempotent single crediting
                $lock = $pdo->prepare('SELECT status, credited_at, user_id, creditos FROM logo_credit_payments WHERE id = :id FOR UPDATE');
                $lock->execute(['id' => (int) $row['id']]);
                $locked = $lock->fetch(PDO::FETCH_ASSOC);
                if ($locked && empty($locked['credited_at'])) {
                    $pdo->prepare(
                        "UPDATE logo_credit_payments SET status = 'approved', credited_at = NOW() WHERE id = :id"
                    )->execute(['id' => (int) $row['id']]);
                    $pdo->prepare(
                        'UPDATE users SET logo_credits = logo_credits + :c WHERE id = :uid'
                    )->execute([
                        'c' => (int) $locked['creditos'],
                        'uid' => (int) $locked['user_id'],
                    ]);
                    $justCredited = true;
                    $creditedUserId = (int) $locked['user_id'];
                    $creditedAmount = (int) $locked['creditos'];
                }
                $pdo->commit();
            } catch (Throwable $e) {
                if ($pdo->inTransaction()) {
                    $pdo->rollBack();
                }
                throw new RuntimeException('Erro ao creditar saldo de logo: ' . $e->getMessage(), 0, $e);
            }

            if ($justCredited && $creditedUserId > 0) {
                try {
                    $pkg = $this->findPackage((int) ($row['package_id'] ?? 0));
                    $pkgLabel = $pkg
                        ? sprintf('%s (%d %s de logo)', $pkg['nome'], $creditedAmount, $creditedAmount === 1 ? 'crédito' : 'créditos')
                        : sprintf('Créditos de Logo (%d %s)', $creditedAmount, $creditedAmount === 1 ? 'crédito' : 'créditos');
                    (new NotificacaoService())->criarCreditoNotificacao(
                        $creditedUserId,
                        $pkgLabel,
                        (float) ($row['valor'] ?? 0),
                        $creditedAmount,
                        (string) ($row['metodo'] ?? 'pix'),
                        (int) $row['id']
                    );
                } catch (Throwable) {
                    // Best-effort: nunca desfaz a liberacao de creditos
                }
            }
        } elseif ($newStatus !== $status) {
            $pdo->prepare('UPDATE logo_credit_payments SET status = :st WHERE id = :id')
                ->execute(['st' => $newStatus, 'id' => (int) $row['id']]);
        }

        $fresh = $this->findPaymentRaw((int) $row['id']) ?? $row;
        return $this->toPublicPayment($fresh);
    }

    private function findPaymentRaw(int $id): ?array
    {
        $stmt = Db::connection()->prepare('SELECT * FROM logo_credit_payments WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch(PDO::FETCH_ASSOC);

        return $row ?: null;
    }

    private function toPublicPayment(array $row): array
    {
        $userId = (int) ($row['user_id'] ?? 0);
        $currentCredits = 0;
        if ($userId > 0) {
            $stmt = Db::connection()->prepare('SELECT logo_credits FROM users WHERE id = :id LIMIT 1');
            $stmt->execute(['id' => $userId]);
            $currentCredits = (int) $stmt->fetchColumn();
        }

        return [
            'id' => (int) ($row['id'] ?? 0),
            'package_id' => (int) ($row['package_id'] ?? 0),
            'creditos' => (int) ($row['creditos'] ?? 0),
            'valor' => (float) ($row['valor'] ?? 0),
            'metodo' => (string) ($row['metodo'] ?? 'pix'),
            'status' => (string) ($row['status'] ?? 'pending'),
            'qr_code' => $row['qr_code'] ?? null,
            'qr_code_base64' => $row['qr_code_base64'] ?? null,
            'user_credits' => $currentCredits,
        ];
    }
}
