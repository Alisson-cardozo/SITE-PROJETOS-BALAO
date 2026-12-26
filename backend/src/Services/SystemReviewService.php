<?php

declare(strict_types=1);

namespace App\Services;

use App\Support\Db;
use RuntimeException;
use Throwable;

final class SystemReviewService
{
    public function ensureTable(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;
        try {
            $pdo = Db::connection();
            $pdo->exec("CREATE TABLE IF NOT EXISTS system_reviews (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                user_id BIGINT UNSIGNED NOT NULL,
                display_name VARCHAR(120) NOT NULL,
                cidade_uf VARCHAR(100) NULL,
                rating TINYINT UNSIGNED NOT NULL DEFAULT 5,
                comment TEXT NOT NULL,
                show_on_landing TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_system_reviews_user (user_id),
                KEY idx_system_reviews_landing (show_on_landing, rating, updated_at),
                CONSTRAINT fk_system_reviews_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        } catch (Throwable) {
        }
    }

    /** Retorna a avaliacao atual do usuario logado (ou null se ainda nao avaliou). */
    public function getForUser(int $userId): ?array
    {
        $this->ensureTable();
        $stmt = Db::connection()->prepare(
            'SELECT r.*, u.name AS user_name, u.email AS user_email
             FROM system_reviews r
             INNER JOIN users u ON u.id = r.user_id
             WHERE r.user_id = :uid
             LIMIT 1'
        );
        $stmt->execute(['uid' => $userId]);
        $row = $stmt->fetch();

        return $row === false ? null : $this->formatRow($row, false);
    }

    /** Cria ou atualiza a avaliacao do usuario (1 avaliacao por conta). */
    public function upsertForUser(int $userId, int $rating, string $displayName, ?string $cidadeUf, string $comment): array
    {
        $this->ensureTable();

        $rating = max(1, min(5, $rating));
        $displayName = trim($displayName);
        $cidadeUf = $cidadeUf !== null ? strtoupper(trim($cidadeUf)) : '';
        $comment = trim($comment);

        $validUfs = [
            'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
            'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
            'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
        ];

        if ($displayName === '') {
            throw new RuntimeException('Não foi possível identificar o nome da sua conta.');
        }
        if (mb_strlen($displayName) > 120) {
            $displayName = mb_substr($displayName, 0, 120);
        }
        if (!in_array($cidadeUf, $validUfs, true)) {
            throw new RuntimeException('Selecione um Estado (UF) válido.');
        }
        if (mb_strlen($comment) < 8) {
            throw new RuntimeException('Escreva um comentário com pelo menos 8 caracteres.');
        }
        if (mb_strlen($comment) > 600) {
            throw new RuntimeException('O comentário pode ter no máximo 600 caracteres.');
        }

        $pdo = Db::connection();
        $stmt = $pdo->prepare(
            'INSERT INTO system_reviews (user_id, display_name, cidade_uf, rating, comment, show_on_landing)
             VALUES (:uid, :display_name, :cidade_uf, :rating, :comment, 0)
             ON DUPLICATE KEY UPDATE
               display_name = VALUES(display_name),
               cidade_uf = VALUES(cidade_uf),
               rating = VALUES(rating),
               comment = VALUES(comment)'
        );
        $stmt->execute([
            'uid' => $userId,
            'display_name' => $displayName,
            'cidade_uf' => $cidadeUf,
            'rating' => $rating,
            'comment' => $comment,
        ]);

        return $this->getForUser($userId) ?? [];
    }

    /** Avaliacoes selecionadas pelo ADM para aparecerem no carrossel da Landing Page. */
    public function listPublicForLanding(): array
    {
        $this->ensureTable();
        $pdo = Db::connection();

        $rows = $pdo->query(
            'SELECT r.id, r.display_name, r.cidade_uf, r.rating, r.comment, r.created_at, r.updated_at
             FROM system_reviews r
             WHERE r.show_on_landing = 1
             ORDER BY r.rating DESC, r.updated_at DESC, r.id DESC
             LIMIT 40'
        )->fetchAll();

        $statsRow = $pdo->query(
            'SELECT
                COUNT(*) AS total_reviews,
                SUM(CASE WHEN show_on_landing = 1 THEN 1 ELSE 0 END) AS total_approved,
                AVG(rating) AS avg_rating
             FROM system_reviews'
        )->fetch();

        return [
            'reviews' => array_map(static fn (array $r): array => [
                'id' => (int) $r['id'],
                'display_name' => (string) $r['display_name'],
                'cidade_uf' => $r['cidade_uf'] !== null && $r['cidade_uf'] !== '' ? (string) $r['cidade_uf'] : null,
                'rating' => (int) $r['rating'],
                'comment' => (string) $r['comment'],
                'created_at' => (string) $r['created_at'],
            ], $rows),
            'stats' => [
                'total_reviews' => (int) ($statsRow['total_reviews'] ?? 0),
                'total_approved' => (int) ($statsRow['total_approved'] ?? 0),
                'average_rating' => $statsRow && $statsRow['avg_rating'] !== null
                    ? round((float) $statsRow['avg_rating'], 1)
                    : 5.0,
            ],
        ];
    }

    /** Lista completa para o painel ADM escolher quais aparecem na Landing Page. */
    public function listAllForAdmin(): array
    {
        $this->ensureTable();
        $pdo = Db::connection();

        $rows = $pdo->query(
            'SELECT
                r.*,
                u.name AS user_name,
                u.email AS user_email,
                p.nome AS plano_nome
             FROM system_reviews r
             INNER JOIN users u ON u.id = r.user_id
             LEFT JOIN planos p ON p.id = u.plano_id
             ORDER BY r.show_on_landing DESC, r.updated_at DESC, r.id DESC'
        )->fetchAll();

        $total = count($rows);
        $approved = 0;
        $sumRating = 0;
        foreach ($rows as $row) {
            if (((int) $row['show_on_landing']) === 1) {
                $approved++;
            }
            $sumRating += (int) $row['rating'];
        }

        return [
            'reviews' => array_map(fn (array $r): array => $this->formatRow($r, true), $rows),
            'stats' => [
                'total' => $total,
                'approved' => $approved,
                'pending' => max(0, $total - $approved),
                'average_rating' => $total > 0 ? round($sumRating / $total, 1) : 0.0,
            ],
        ];
    }

    public function setShowOnLanding(int $id, bool $show): ?array
    {
        $this->ensureTable();
        $pdo = Db::connection();

        $stmt = $pdo->prepare('UPDATE system_reviews SET show_on_landing = :show WHERE id = :id');
        $stmt->execute([
            'id' => $id,
            'show' => $show ? 1 : 0,
        ]);

        $fetch = $pdo->prepare(
            'SELECT r.*, u.name AS user_name, u.email AS user_email, p.nome AS plano_nome
             FROM system_reviews r
             INNER JOIN users u ON u.id = r.user_id
             LEFT JOIN planos p ON p.id = u.plano_id
             WHERE r.id = :id
             LIMIT 1'
        );
        $fetch->execute(['id' => $id]);
        $row = $fetch->fetch();

        return $row === false ? null : $this->formatRow($row, true);
    }

    public function delete(int $id): bool
    {
        $this->ensureTable();
        $stmt = Db::connection()->prepare('DELETE FROM system_reviews WHERE id = :id');
        $stmt->execute(['id' => $id]);

        return $stmt->rowCount() > 0;
    }

    private function formatRow(array $row, bool $includeAdminMeta): array
    {
        $out = [
            'id' => (int) $row['id'],
            'user_id' => (int) $row['user_id'],
            'display_name' => (string) $row['display_name'],
            'cidade_uf' => $row['cidade_uf'] !== null && $row['cidade_uf'] !== '' ? (string) $row['cidade_uf'] : null,
            'rating' => (int) $row['rating'],
            'comment' => (string) $row['comment'],
            'show_on_landing' => ((int) ($row['show_on_landing'] ?? 0)) === 1,
            'created_at' => (string) $row['created_at'],
            'updated_at' => (string) $row['updated_at'],
        ];

        if ($includeAdminMeta) {
            $out['user_name'] = (string) ($row['user_name'] ?? '');
            $out['user_email'] = (string) ($row['user_email'] ?? '');
            $out['plano_nome'] = isset($row['plano_nome']) && $row['plano_nome'] !== null ? (string) $row['plano_nome'] : null;
        }

        return $out;
    }
}
