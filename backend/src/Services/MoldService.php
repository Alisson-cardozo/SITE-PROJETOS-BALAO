<?php

declare(strict_types=1);

namespace App\Services;

use App\Support\Db;

final class MoldService
{
    private static bool $schemaChecked = false;

    private function ensureWizardConfigColumn(): void
    {
        if (self::$schemaChecked) {
            return;
        }
        self::$schemaChecked = true;
        try {
            $pdo = Db::connection();
            $check = $pdo->query("SHOW COLUMNS FROM molds LIKE 'wizard_config_json'");
            if ($check !== false && $check->fetch() === false) {
                $pdo->exec('ALTER TABLE molds ADD COLUMN wizard_config_json LONGTEXT NULL AFTER pontos_json');
            }
        } catch (\Throwable) {
            // Best-effort auto-migration; ignore if already exists or insufficient DDL privilege.
        }
    }

    public function listAll(): array
    {
        $this->ensureWizardConfigColumn();
        $sql = <<<'SQL'
            SELECT
              m.*,
              creator.name AS created_by_name,
              updater.name AS updated_by_name
            FROM molds m
            INNER JOIN users creator ON creator.id = m.created_by
            INNER JOIN users updater ON updater.id = m.updated_by
            ORDER BY m.updated_at DESC, m.id DESC
        SQL;

        $rows = Db::connection()->query($sql)->fetchAll();

        return array_map(fn (array $row) => $this->toPublicArray($row, true), $rows);
    }

    public function findById(int $id): ?array
    {
        $sql = <<<'SQL'
            SELECT
              m.*,
              creator.name AS created_by_name,
              updater.name AS updated_by_name
            FROM molds m
            INNER JOIN users creator ON creator.id = m.created_by
            INNER JOIN users updater ON updater.id = m.updated_by
            WHERE m.id = :id
            LIMIT 1
        SQL;

        $stmt = Db::connection()->prepare($sql);
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch();

        return $row === false ? null : $this->toPublicArray($row, true);
    }

    /**
     * @param array{nome:string,modelo:string,quantidade_gomos:int,bainha_cm:float,pontos:array<int,array{altura_cm:float,largura_meia_cm:float}>} $data
     */
    public function create(array $data, int $userId): array
    {
        $this->ensureWizardConfigColumn();
        $alturaTotal = $this->computeAlturaTotal($data['pontos']);
        $pontosJson = json_encode($data['pontos'], JSON_UNESCAPED_UNICODE);
        if ($pontosJson === false) {
            throw new \RuntimeException('Nao foi possivel serializar os pontos do molde.');
        }

        $wizardConfigJson = null;
        if (isset($data['wizard_config']) && is_array($data['wizard_config'])) {
            $encoded = json_encode($data['wizard_config'], JSON_UNESCAPED_UNICODE);
            if ($encoded !== false) {
                $wizardConfigJson = $encoded;
            }
        }

        $stmt = Db::connection()->prepare(
            'INSERT INTO molds
              (nome, modelo, quantidade_gomos, bainha_cm, altura_total_cm, pontos_json, wizard_config_json, created_by, updated_by)
             VALUES
              (:nome, :modelo, :quantidade_gomos, :bainha_cm, :altura_total_cm, :pontos_json, :wizard_config_json, :created_by, :updated_by)'
        );
        $stmt->execute([
            'nome' => $data['nome'],
            'modelo' => $data['modelo'],
            'quantidade_gomos' => $data['quantidade_gomos'],
            'bainha_cm' => $data['bainha_cm'],
            'altura_total_cm' => $alturaTotal,
            'pontos_json' => $pontosJson,
            'wizard_config_json' => $wizardConfigJson,
            'created_by' => $userId,
            'updated_by' => $userId,
        ]);

        $id = (int) Db::connection()->lastInsertId();

        return $this->findById($id) ?? [];
    }

    /**
     * @param array{nome:string,modelo:string,quantidade_gomos:int,bainha_cm:float,pontos:array<int,array{altura_cm:float,largura_meia_cm:float}>} $data
     */
    public function update(int $id, array $data, int $userId): ?array
    {
        $existing = $this->findRawById($id);
        if ($existing === null) {
            return null;
        }

        $alturaTotal = $this->computeAlturaTotal($data['pontos']);
        $pontosJson = json_encode($data['pontos'], JSON_UNESCAPED_UNICODE);
        if ($pontosJson === false) {
            throw new \RuntimeException('Nao foi possivel serializar os pontos do molde.');
        }

        $stmt = Db::connection()->prepare(
            'UPDATE molds SET
              nome = :nome,
              modelo = :modelo,
              quantidade_gomos = :quantidade_gomos,
              bainha_cm = :bainha_cm,
              altura_total_cm = :altura_total_cm,
              pontos_json = :pontos_json,
              updated_by = :updated_by
             WHERE id = :id'
        );
        $stmt->execute([
            'id' => $id,
            'nome' => $data['nome'],
            'modelo' => $data['modelo'],
            'quantidade_gomos' => $data['quantidade_gomos'],
            'bainha_cm' => $data['bainha_cm'],
            'altura_total_cm' => $alturaTotal,
            'pontos_json' => $pontosJson,
            'updated_by' => $userId,
        ]);

        return $this->findById($id);
    }

    public function delete(int $id): bool
    {
        $stmt = Db::connection()->prepare('DELETE FROM molds WHERE id = :id');
        $stmt->execute(['id' => $id]);

        return $stmt->rowCount() > 0;
    }

    public function copy(int $id, int $userId): ?array
    {
        $source = $this->findById($id);
        if ($source === null) {
            return null;
        }

        $nome = (string) $source['nome'];
        if (!str_ends_with(mb_strtolower($nome), '(copia)')) {
            $nome = trim($nome) . ' (copia)';
        }
        if (mb_strlen($nome) > 180) {
            $nome = mb_substr($nome, 0, 180);
        }

        return $this->create([
            'nome' => $nome,
            'modelo' => (string) $source['modelo'],
            'quantidade_gomos' => (int) $source['quantidade_gomos'],
            'bainha_cm' => (float) $source['bainha_cm'],
            'pontos' => is_array($source['pontos'] ?? null) ? $source['pontos'] : [],
        ], $userId);
    }

    public function findRawById(int $id): ?array
    {
        $stmt = Db::connection()->prepare('SELECT * FROM molds WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch();

        return $row === false ? null : $row;
    }

    /**
     * @param array<int, array{altura_cm:float|int|string, largura_meia_cm:float|int|string}> $pontos
     */
    public function computeAlturaTotal(array $pontos): float
    {
        $total = 0.0;
        foreach ($pontos as $ponto) {
            $total += (float) ($ponto['altura_cm'] ?? 0);
        }

        return round($total, 2);
    }

    private function toPublicArray(array $row, bool $includePontos): array
    {
        $pontos = $this->decodePontos($row['pontos_json'] ?? '[]');

        $wizardConfig = null;
        if (!empty($row['wizard_config_json'])) {
            $decodedCfg = json_decode((string) $row['wizard_config_json'], true);
            if (is_array($decodedCfg)) {
                $wizardConfig = $decodedCfg;
            }
        }

        $data = [
            'id' => (int) $row['id'],
            'nome' => (string) $row['nome'],
            'modelo' => (string) $row['modelo'],
            'quantidade_gomos' => (int) $row['quantidade_gomos'],
            'bainha_cm' => (float) $row['bainha_cm'],
            'altura_total_cm' => (float) $row['altura_total_cm'],
            'pontos_count' => count($pontos),
            'wizard_config' => $wizardConfig,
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

        if ($includePontos) {
            $data['pontos'] = $pontos;
        }

        return $data;
    }

    /**
     * @return array<int, array{altura_cm: float, largura_meia_cm: float}>
     */
    private function decodePontos(mixed $raw): array
    {
        if (is_array($raw)) {
            $decoded = $raw;
        } else {
            $decoded = json_decode((string) $raw, true);
        }

        if (!is_array($decoded)) {
            return [];
        }

        $pontos = [];
        foreach ($decoded as $item) {
            if (!is_array($item)) {
                continue;
            }
            $pontos[] = [
                'altura_cm' => (float) ($item['altura_cm'] ?? 0),
                'largura_meia_cm' => (float) ($item['largura_meia_cm'] ?? 0),
            ];
        }

        return $pontos;
    }
}
