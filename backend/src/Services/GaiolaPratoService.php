<?php

declare(strict_types=1);

namespace App\Services;

use App\Support\Db;

/**
 * Persistência dos projetos desenhados na aba "Gaiolas e Pratos".
 * Cada item salvo pode ser reaberto no editor, exportado em PDF/SVG e acoplado no 3D em Fotos.
 */
final class GaiolaPratoService
{
    private static bool $tableChecked = false;

    private function ensureTable(): void
    {
        if (self::$tableChecked) {
            return;
        }
        self::$tableChecked = true;
        Db::connection()->exec(
            "CREATE TABLE IF NOT EXISTS gaiola_prato_projects (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                nome VARCHAR(180) NOT NULL,
                tipo ENUM('prato', 'gaiola', 'biscoito', 'pipa') NOT NULL DEFAULT 'prato',
                lados INT NOT NULL DEFAULT 6,
                largura_cm DECIMAL(8, 2) NOT NULL DEFAULT 60.00,
                altura_cm DECIMAL(8, 2) NOT NULL DEFAULT 15.00,
                state_json MEDIUMTEXT NOT NULL,
                created_by BIGINT UNSIGNED NOT NULL,
                updated_by BIGINT UNSIGNED NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_gaiola_prato_created_by (created_by),
                KEY idx_gaiola_prato_tipo (tipo),
                KEY idx_gaiola_prato_updated_at (updated_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci"
        );
        try {
            $col = Db::connection()->query("SHOW COLUMNS FROM gaiola_prato_projects LIKE 'tipo'")->fetch();
            if ($col && isset($col['Type']) && !str_contains((string) $col['Type'], 'pipa')) {
                Db::connection()->exec("ALTER TABLE gaiola_prato_projects MODIFY COLUMN tipo ENUM('prato', 'gaiola', 'biscoito', 'pipa') NOT NULL DEFAULT 'prato'");
            }
        } catch (\Throwable $e) {
        }
    }

    public function listByUserId(int $userId): array
    {
        $this->ensureTable();
        $sql = <<<'SQL'
            SELECT
              gp.*,
              creator.name AS created_by_name,
              updater.name AS updated_by_name
            FROM gaiola_prato_projects gp
            INNER JOIN users creator ON creator.id = gp.created_by
            INNER JOIN users updater ON updater.id = gp.updated_by
            WHERE gp.created_by = :user_id
            ORDER BY gp.updated_at DESC, gp.id DESC
        SQL;

        $stmt = Db::connection()->prepare($sql);
        $stmt->execute(['user_id' => $userId]);
        $rows = $stmt->fetchAll();

        return array_map(fn (array $row) => $this->toPublicArray($row), $rows);
    }

    public function findById(int $id): ?array
    {
        $this->ensureTable();
        $sql = <<<'SQL'
            SELECT
              gp.*,
              creator.name AS created_by_name,
              updater.name AS updated_by_name
            FROM gaiola_prato_projects gp
            INNER JOIN users creator ON creator.id = gp.created_by
            INNER JOIN users updater ON updater.id = gp.updated_by
            WHERE gp.id = :id
            LIMIT 1
        SQL;

        $stmt = Db::connection()->prepare($sql);
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch();

        return $row === false ? null : $this->toPublicArray($row);
    }

    public function findRawById(int $id): ?array
    {
        $this->ensureTable();
        $stmt = Db::connection()->prepare('SELECT * FROM gaiola_prato_projects WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch();

        return $row === false ? null : $row;
    }

    public function create(array $data, int $userId): array
    {
        $this->ensureTable();
        $stateJson = json_encode($data['state'], JSON_UNESCAPED_UNICODE);
        if ($stateJson === false) {
            throw new \RuntimeException('Nao foi possivel serializar o estado do modelo.');
        }

        $stmt = Db::connection()->prepare(
            'INSERT INTO gaiola_prato_projects
              (nome, tipo, lados, largura_cm, altura_cm, state_json, created_by, updated_by)
             VALUES
              (:nome, :tipo, :lados, :largura_cm, :altura_cm, :state_json, :created_by, :updated_by)'
        );
        $stmt->execute([
            'nome' => $data['nome'],
            'tipo' => $data['tipo'],
            'lados' => $data['lados'],
            'largura_cm' => $data['largura_cm'],
            'altura_cm' => $data['altura_cm'],
            'state_json' => $stateJson,
            'created_by' => $userId,
            'updated_by' => $userId,
        ]);

        $id = (int) Db::connection()->lastInsertId();

        return $this->findById($id) ?? [];
    }

    public function update(int $id, array $data, int $userId): ?array
    {
        $existing = $this->findRawById($id);
        if ($existing === null) {
            return null;
        }

        $stateJson = json_encode($data['state'], JSON_UNESCAPED_UNICODE);
        if ($stateJson === false) {
            throw new \RuntimeException('Nao foi possivel serializar o estado do modelo.');
        }

        $nome = array_key_exists('nome', $data) ? (string) $data['nome'] : (string) $existing['nome'];
        $tipo = array_key_exists('tipo', $data) ? (string) $data['tipo'] : (string) $existing['tipo'];
        $lados = array_key_exists('lados', $data) ? (int) $data['lados'] : (int) $existing['lados'];
        $larguraCm = array_key_exists('largura_cm', $data) ? (float) $data['largura_cm'] : (float) $existing['largura_cm'];
        $alturaCm = array_key_exists('altura_cm', $data) ? (float) $data['altura_cm'] : (float) $existing['altura_cm'];

        $stmt = Db::connection()->prepare(
            'UPDATE gaiola_prato_projects SET
              nome = :nome,
              tipo = :tipo,
              lados = :lados,
              largura_cm = :largura_cm,
              altura_cm = :altura_cm,
              state_json = :state_json,
              updated_by = :updated_by
             WHERE id = :id'
        );
        $stmt->execute([
            'id' => $id,
            'nome' => $nome,
            'tipo' => $tipo,
            'lados' => $lados,
            'largura_cm' => $larguraCm,
            'altura_cm' => $alturaCm,
            'state_json' => $stateJson,
            'updated_by' => $userId,
        ]);

        return $this->findById($id);
    }

    public function delete(int $id): bool
    {
        $this->ensureTable();
        $stmt = Db::connection()->prepare('DELETE FROM gaiola_prato_projects WHERE id = :id');
        $stmt->execute(['id' => $id]);

        return $stmt->rowCount() > 0;
    }

    private function toPublicArray(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'nome' => (string) $row['nome'],
            'tipo' => (string) $row['tipo'],
            'lados' => (int) $row['lados'],
            'largura_cm' => (float) $row['largura_cm'],
            'altura_cm' => (float) $row['altura_cm'],
            'state' => $this->decodeState($row['state_json'] ?? '{}'),
            'created_by' => [
                'id' => (int) $row['created_by'],
                'name' => (string) ($row['created_by_name'] ?? ''),
            ],
            'updated_by' => [
                'id' => (int) $row['updated_by'],
                'name' => (string) ($row['updated_by_name'] ?? ''),
            ],
            'created_at' => (string) $row['created_at'],
            'updated_at' => (string) $row['updated_at'],
        ];
    }

    private function decodeState(mixed $raw): array
    {
        if (is_array($raw)) {
            return $raw;
        }
        $decoded = json_decode((string) $raw, true);

        return is_array($decoded) ? $decoded : [];
    }
}
