<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Support\Db;
use RecursiveDirectoryIterator;
use RecursiveIteratorIterator;
use SplFileInfo;
use Throwable;

/**
 * Painel de Armazenamento & Limpeza de Imagens da VPS (admin only).
 *
 * ISOLAMENTO TOTAL: opera ESTRITAMENTE dentro da pasta deste projeto
 * (`backend/public/uploads` e `backend/storage/logs`) e do banco MySQL
 * configurado no `.env` deste sistema. Nunca acessa nem apaga arquivos
 * de outros sistemas hospedados na mesma VPS.
 */
final class AdminStorageController
{
    private function uploadsRoot(): string
    {
        return realpath(__DIR__ . '/../../../../public') ?: (__DIR__ . '/../../../../public');
    }

    private function storageRoot(): string
    {
        return realpath(__DIR__ . '/../../../../storage') ?: (__DIR__ . '/../../../../storage');
    }

    /**
     * Mapeia cada caminho relativo em `public/uploads/...` para o dono (cliente) e origem (Rifa / Loja).
     *
     * @return array<string, array{owner_id:?int, owner_name:string, owner_email:string, source_type:string, source_label:string, source_id:int}>
     */
    private function referencedUploadOwners(\PDO $pdo): array
    {
        $refs = [];
        $add = static function (?string $raw, array $meta) use (&$refs): void {
            if ($raw === null) {
                return;
            }
            $clean = ltrim(trim(str_replace('\\', '/', $raw)), '/');
            if ($clean !== '') {
                $refs[strtolower($clean)] = $meta;
            }
        };

        // Rifas (foto1_path, foto2_path)
        try {
            $rows = $pdo->query("
                SELECT r.id, r.nome, r.foto1_path, r.foto2_path, r.created_by,
                       u.name AS owner_name, u.email AS owner_email
                FROM rifas r
                LEFT JOIN users u ON u.id = r.created_by
            ")->fetchAll();
            foreach ($rows as $r) {
                $meta = [
                    'owner_id' => isset($r['created_by']) ? (int) $r['created_by'] : null,
                    'owner_name' => (string) ($r['owner_name'] ?? 'Cliente'),
                    'owner_email' => (string) ($r['owner_email'] ?? ''),
                    'source_type' => 'rifa',
                    'source_label' => 'Rifa: ' . (string) ($r['nome'] ?? ('#' . $r['id'])),
                    'source_id' => (int) $r['id'],
                ];
                $add($r['foto1_path'] ?? null, $meta);
                $add($r['foto2_path'] ?? null, $meta);
            }
        } catch (Throwable) {
        }

        // Loja (imagem1_path .. imagem4_path)
        try {
            $rows = $pdo->query("
                SELECT p.id, p.nome, p.imagem1_path, p.imagem2_path, p.imagem3_path, p.imagem4_path, p.created_by,
                       u.name AS owner_name, u.email AS owner_email
                FROM loja_produtos p
                LEFT JOIN users u ON u.id = p.created_by
            ")->fetchAll();
            foreach ($rows as $r) {
                $meta = [
                    'owner_id' => isset($r['created_by']) ? (int) $r['created_by'] : null,
                    'owner_name' => (string) ($r['owner_name'] ?? 'Admin'),
                    'owner_email' => (string) ($r['owner_email'] ?? ''),
                    'source_type' => 'loja',
                    'source_label' => 'Loja: ' . (string) ($r['nome'] ?? ('#' . $r['id'])),
                    'source_id' => (int) $r['id'],
                ];
                $add($r['imagem1_path'] ?? null, $meta);
                $add($r['imagem2_path'] ?? null, $meta);
                $add($r['imagem3_path'] ?? null, $meta);
                $add($r['imagem4_path'] ?? null, $meta);
            }
        } catch (Throwable) {
        }

        return $refs;
    }

    /** Limpa referencia no banco quando um arquivo em public/uploads e apagado manualmente. */
    private function clearUploadReferenceInDb(\PDO $pdo, string $relPath): void
    {
        $clean = ltrim(str_replace('\\', '/', $relPath), '/');
        $withSlash = '/' . $clean;

        foreach (['foto1_path', 'foto2_path'] as $col) {
            try {
                $stmt = $pdo->prepare("UPDATE rifas SET {$col} = NULL WHERE {$col} = :p1 OR {$col} = :p2");
                $stmt->execute(['p1' => $clean, 'p2' => $withSlash]);
            } catch (Throwable) {
            }
        }
        foreach (['imagem1_path', 'imagem2_path', 'imagem3_path', 'imagem4_path'] as $col) {
            try {
                $stmt = $pdo->prepare("UPDATE loja_produtos SET {$col} = NULL WHERE {$col} = :p1 OR {$col} = :p2");
                $stmt->execute(['p1' => $clean, 'p2' => $withSlash]);
            } catch (Throwable) {
            }
        }
    }

    /** Escaneia todos os arquivos dentro de backend/public/uploads/ DESTE sistema. */
    private function scanUploadFiles(\PDO $pdo): array
    {
        $publicRoot = $this->uploadsRoot();
        $uploadsDir = $publicRoot . DIRECTORY_SEPARATOR . 'uploads';
        $refs = $this->referencedUploadOwners($pdo);
        $files = [];
        $now = time();

        if (!is_dir($uploadsDir)) {
            return $files;
        }

        $imageExts = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg', 'bmp', 'avif'];
        $iter = new RecursiveIteratorIterator(
            new RecursiveDirectoryIterator($uploadsDir, RecursiveDirectoryIterator::SKIP_DOTS)
        );

        /** @var SplFileInfo $fileInfo */
        foreach ($iter as $fileInfo) {
            if (!$fileInfo->isFile()) {
                continue;
            }
            $abs = $fileInfo->getPathname();
            $rel = ltrim(str_replace('\\', '/', substr($abs, strlen($publicRoot))), '/');
            $ext = strtolower($fileInfo->getExtension());
            $size = (int) $fileInfo->getSize();
            $mtime = (int) $fileInfo->getMTime();
            $ageDays = max(0, (int) floor(($now - $mtime) / 86400));

            $parts = explode('/', $rel);
            $folder = isset($parts[1]) ? $parts[1] : 'outros';
            $owner = $refs[strtolower($rel)] ?? null;
            $isOrphan = $owner === null;

            $files[] = [
                'path' => $rel,
                'url' => '/' . $rel,
                'name' => $fileInfo->getFilename(),
                'folder' => $folder,
                'ext' => $ext,
                'is_image' => in_array($ext, $imageExts, true),
                'size_bytes' => $size,
                'modified_at' => date('Y-m-d H:i:s', $mtime),
                'age_days' => $ageDays,
                'is_orphan' => $isOrphan,
                'owner_id' => $owner['owner_id'] ?? null,
                'owner_name' => $owner['owner_name'] ?? null,
                'owner_email' => $owner['owner_email'] ?? null,
                'source_type' => $owner['source_type'] ?? null,
                'source_label' => $owner['source_label'] ?? null,
            ];
        }

        usort($files, static fn (array $a, array $b): int => strcmp($b['modified_at'], $a['modified_at']));
        return $files;
    }

    /** Calcula tamanho total dos logs em backend/storage/logs/ DESTE sistema. */
    private function scanLogStats(): array
    {
        $logsDir = $this->storageRoot() . DIRECTORY_SEPARATOR . 'logs';
        $count = 0;
        $bytes = 0;
        if (is_dir($logsDir)) {
            foreach (scandir($logsDir) ?: [] as $entry) {
                if ($entry === '.' || $entry === '..') {
                    continue;
                }
                $p = $logsDir . DIRECTORY_SEPARATOR . $entry;
                if (is_file($p)) {
                    $count++;
                    $bytes += (int) filesize($p);
                }
            }
        }
        return ['count' => $count, 'size_bytes' => $bytes];
    }

    /** Lista logos enviadas pelos clientes (com previa, nome e e-mail do dono). */
    private function scanUserLogos(\PDO $pdo): array
    {
        try {
            $rows = $pdo->query("
                SELECT id, name, email, status, access_expires_at, updated_at,
                       OCTET_LENGTH(custom_logo_data) AS size_bytes,
                       custom_logo_data
                FROM users
                WHERE custom_logo_data IS NOT NULL AND custom_logo_data <> ''
                ORDER BY size_bytes DESC
                LIMIT 300
            ")->fetchAll();
            $out = [];
            $now = time();
            foreach ($rows as $r) {
                $exp = $r['access_expires_at'] ?? null;
                $isExpired = $exp !== null && strtotime((string) $exp) !== false && strtotime((string) $exp) < $now;
                $out[] = [
                    'id' => (int) $r['id'],
                    'owner_name' => (string) ($r['name'] ?? 'Cliente'),
                    'owner_email' => (string) ($r['email'] ?? ''),
                    'account_status' => (string) ($r['status'] ?? 'active'),
                    'is_expired' => $isExpired,
                    'size_bytes' => (int) ($r['size_bytes'] ?? 0),
                    'updated_at' => (string) ($r['updated_at'] ?? ''),
                    'preview_data' => (string) ($r['custom_logo_data'] ?? ''),
                ];
            }
            return $out;
        } catch (Throwable) {
            return [];
        }
    }

    /** Lista projetos salvos no banco (Bandeiras, Riscado/Leque, Biscoito/Gaiola, Lanternagem) com dono e tamanho. */
    private function scanDbProjects(\PDO $pdo): array
    {
        $projects = [];
        $sources = [
            [
                'kind' => 'riscado',
                'kind_label' => 'Riscado / Leque',
                'sql' => "SELECT p.id, p.nome, p.updated_at, OCTET_LENGTH(p.state_json) AS size_bytes, u.id AS owner_id, u.name AS owner_name, u.email AS owner_email FROM riscado_projects p LEFT JOIN users u ON u.id = p.created_by",
            ],
            [
                'kind' => 'gaiola_prato',
                'kind_label' => 'Biscoito / Gaiola / Pipa',
                'sql' => "SELECT p.id, p.nome, p.updated_at, OCTET_LENGTH(p.state_json) AS size_bytes, u.id AS owner_id, u.name AS owner_name, u.email AS owner_email FROM gaiola_prato_projects p LEFT JOIN users u ON u.id = p.created_by",
            ],
            [
                'kind' => 'bandeira',
                'kind_label' => 'Bandeira (Tacos)',
                'sql' => "SELECT p.id, p.nome, p.updated_at, (COALESCE(OCTET_LENGTH(p.grid_json), 0) + COALESCE(OCTET_LENGTH(p.color_table_json), 0)) AS size_bytes, u.id AS owner_id, u.name AS owner_name, u.email AS owner_email FROM bandeiras p LEFT JOIN users u ON u.id = p.created_by",
            ],
            [
                'kind' => 'lanterna',
                'kind_label' => 'Lanternagem de Bojo',
                'sql' => "SELECT p.id, p.nome, p.updated_at, OCTET_LENGTH(p.state_json) AS size_bytes, u.id AS owner_id, u.name AS owner_name, u.email AS owner_email FROM lanterna_projects p LEFT JOIN users u ON u.id = p.created_by",
            ],
        ];

        foreach ($sources as $src) {
            try {
                $rows = $pdo->query($src['sql'])->fetchAll();
                foreach ($rows as $r) {
                    $projects[] = [
                        'key' => $src['kind'] . ':' . (int) $r['id'],
                        'kind' => $src['kind'],
                        'kind_label' => $src['kind_label'],
                        'id' => (int) $r['id'],
                        'nome' => (string) ($r['nome'] ?? ('Projeto #' . $r['id'])),
                        'owner_id' => isset($r['owner_id']) ? (int) $r['owner_id'] : null,
                        'owner_name' => (string) ($r['owner_name'] ?? 'Usuário removido'),
                        'owner_email' => (string) ($r['owner_email'] ?? ''),
                        'size_bytes' => (int) ($r['size_bytes'] ?? 0),
                        'updated_at' => (string) ($r['updated_at'] ?? ''),
                    ];
                }
            } catch (Throwable) {
            }
        }

        usort($projects, static fn (array $a, array $b): int => $b['size_bytes'] <=> $a['size_bytes']);
        return array_slice($projects, 0, 400);
    }

    /** Calcula uso aproximado de imagens armazenadas no banco de dados (MySQL). */
    private function scanDbImageStats(\PDO $pdo): array
    {
        $stats = [
            'expired_qr_count' => 0,
            'expired_qr_bytes' => 0,
            'inactive_logos_count' => 0,
            'inactive_logos_bytes' => 0,
            'tables' => [],
            'user_logos' => [],
            'projects' => [],
        ];

        $queries = [
            ['key' => 'bandeiras', 'label' => 'Projetos de Bandeiras (banco)', 'sql' => 'SELECT COUNT(*) AS cnt, COALESCE(SUM(COALESCE(OCTET_LENGTH(grid_json), 0) + COALESCE(OCTET_LENGTH(color_table_json), 0)), 0) AS bytes FROM bandeiras'],
            ['key' => 'riscado_projects', 'label' => 'Projetos Riscado / Leque (banco)', 'sql' => 'SELECT COUNT(*) AS cnt, COALESCE(SUM(OCTET_LENGTH(state_json)), 0) AS bytes FROM riscado_projects'],
            ['key' => 'gaiola_prato_projects', 'label' => 'Biscoitos, Cestos e Gaiolas (banco)', 'sql' => 'SELECT COUNT(*) AS cnt, COALESCE(SUM(OCTET_LENGTH(state_json)), 0) AS bytes FROM gaiola_prato_projects'],
            ['key' => 'lanterna_projects', 'label' => 'Lanternagem de Bojo (banco)', 'sql' => 'SELECT COUNT(*) AS cnt, COALESCE(SUM(OCTET_LENGTH(state_json)), 0) AS bytes FROM lanterna_projects'],
            ['key' => 'user_logos', 'label' => 'Logos próprias dos clientes (banco)', 'sql' => "SELECT COUNT(*) AS cnt, COALESCE(SUM(OCTET_LENGTH(custom_logo_data)), 0) AS bytes FROM users WHERE custom_logo_data IS NOT NULL AND custom_logo_data <> ''"],
        ];

        foreach ($queries as $q) {
            try {
                $row = $pdo->query($q['sql'])->fetch();
                if (is_array($row)) {
                    $stats['tables'][] = [
                        'key' => $q['key'],
                        'label' => $q['label'],
                        'count' => (int) ($row['cnt'] ?? 0),
                        'size_bytes' => (int) ($row['bytes'] ?? 0),
                    ];
                }
            } catch (Throwable) {
            }
        }

        // QR Codes de Pix antigos (> 15 dias) acumulados no banco
        foreach (['pagamentos', 'loja_pagamentos', 'solicitacoes_molde'] as $tbl) {
            try {
                $row = $pdo->query("
                    SELECT COUNT(*) AS cnt, COALESCE(SUM(OCTET_LENGTH(qr_code_base64)), 0) AS bytes
                    FROM {$tbl}
                    WHERE qr_code_base64 IS NOT NULL AND qr_code_base64 <> ''
                      AND created_at < DATE_SUB(NOW(), INTERVAL 15 DAY)
                ")->fetch();
                if (is_array($row)) {
                    $stats['expired_qr_count'] += (int) ($row['cnt'] ?? 0);
                    $stats['expired_qr_bytes'] += (int) ($row['bytes'] ?? 0);
                }
            } catch (Throwable) {
            }
        }

        // Logos de contas bloqueadas ou vencidas ha mais de 60 dias
        try {
            $row = $pdo->query("
                SELECT COUNT(*) AS cnt, COALESCE(SUM(OCTET_LENGTH(custom_logo_data)), 0) AS bytes
                FROM users
                WHERE role = 'user'
                  AND custom_logo_data IS NOT NULL AND custom_logo_data <> ''
                  AND (status = 'blocked' OR (access_expires_at IS NOT NULL AND access_expires_at < DATE_SUB(NOW(), INTERVAL 60 DAY)))
            ")->fetch();
            if (is_array($row)) {
                $stats['inactive_logos_count'] = (int) ($row['cnt'] ?? 0);
                $stats['inactive_logos_bytes'] = (int) ($row['bytes'] ?? 0);
            }
        } catch (Throwable) {
        }

        $stats['user_logos'] = $this->scanUserLogos($pdo);
        $stats['projects'] = $this->scanDbProjects($pdo);

        return $stats;
    }

    /** Remove diretorios vazios deixados apos apagar arquivos em public/uploads/. */
    private function pruneEmptyDirs(string $dir, string $stopRoot): void
    {
        if (!is_dir($dir)) {
            return;
        }
        $entries = scandir($dir);
        if ($entries === false) {
            return;
        }
        foreach ($entries as $e) {
            if ($e === '.' || $e === '..') {
                continue;
            }
            $child = $dir . DIRECTORY_SEPARATOR . $e;
            if (is_dir($child)) {
                $this->pruneEmptyDirs($child, $stopRoot);
            }
        }
        if (realpath($dir) !== realpath($stopRoot)) {
            $remaining = array_diff(scandir($dir) ?: [], ['.', '..']);
            if ($remaining === []) {
                @rmdir($dir);
            }
        }
    }

    /** GET /api/admin/storage */
    public function overview(Request $request): Response
    {
        $pdo = Db::connection();
        $files = $this->scanUploadFiles($pdo);
        $logs = $this->scanLogStats();
        $dbStats = $this->scanDbImageStats($pdo);

        $totalUploadBytes = 0;
        $orphanCount = 0;
        $orphanBytes = 0;
        $folderTotals = [];

        foreach ($files as $f) {
            $totalUploadBytes += $f['size_bytes'];
            if ($f['is_orphan']) {
                $orphanCount++;
                $orphanBytes += $f['size_bytes'];
            }
            $folder = $f['folder'];
            if (!isset($folderTotals[$folder])) {
                $folderTotals[$folder] = ['folder' => $folder, 'count' => 0, 'size_bytes' => 0, 'orphan_count' => 0];
            }
            $folderTotals[$folder]['count']++;
            $folderTotals[$folder]['size_bytes'] += $f['size_bytes'];
            if ($f['is_orphan']) {
                $folderTotals[$folder]['orphan_count']++;
            }
        }

        $diskPath = $this->uploadsRoot();
        $diskTotal = @disk_total_space($diskPath) ?: 0;
        $diskFree = @disk_free_space($diskPath) ?: 0;
        $diskUsed = max(0, $diskTotal - $diskFree);

        $dbName = '';
        try {
            $dbName = (string) ($pdo->query('SELECT DATABASE()')->fetchColumn() ?: '');
        } catch (Throwable) {
        }

        return Response::json([
            'data' => [
                'scope' => [
                    'uploads_dir' => str_replace('\\', '/', $this->uploadsRoot() . DIRECTORY_SEPARATOR . 'uploads'),
                    'logs_dir' => str_replace('\\', '/', $this->storageRoot() . DIRECTORY_SEPARATOR . 'logs'),
                    'database_name' => $dbName,
                ],
                'disk' => [
                    'total_bytes' => (int) $diskTotal,
                    'free_bytes' => (int) $diskFree,
                    'used_bytes' => (int) $diskUsed,
                    'used_pct' => $diskTotal > 0 ? round(($diskUsed / $diskTotal) * 100, 1) : 0,
                ],
                'uploads' => [
                    'total_files' => count($files),
                    'total_bytes' => $totalUploadBytes,
                    'orphan_count' => $orphanCount,
                    'orphan_bytes' => $orphanBytes,
                    'folders' => array_values($folderTotals),
                    'files' => array_slice($files, 0, 500),
                ],
                'logs' => $logs,
                'database' => $dbStats,
            ],
        ]);
    }

    /** POST /api/admin/storage/delete-files — apaga lista especifica de arquivos dentro de public/uploads/ DESTE sistema */
    public function deleteFiles(Request $request): Response
    {
        $paths = $request->input('paths');
        if (!is_array($paths) || $paths === []) {
            return Response::json(['error' => 'Selecione pelo menos um arquivo para apagar.'], 422);
        }

        $pdo = Db::connection();
        $publicRoot = $this->uploadsRoot();
        $uploadsBase = realpath($publicRoot . DIRECTORY_SEPARATOR . 'uploads');
        if ($uploadsBase === false) {
            return Response::json(['data' => ['deleted_count' => 0, 'freed_bytes' => 0]]);
        }

        $deleted = 0;
        $freed = 0;

        foreach ($paths as $rawPath) {
            $rel = ltrim(str_replace('\\', '/', trim((string) $rawPath)), '/');
            if ($rel === '' || str_contains($rel, '..') || !str_starts_with($rel, 'uploads/')) {
                continue;
            }
            $abs = realpath($publicRoot . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $rel));
            if ($abs === false || !is_file($abs)) {
                continue;
            }
            // Garantia absoluta: o arquivo TEM que estar dentro de backend/public/uploads DESTE sistema
            if (!str_starts_with($abs, $uploadsBase . DIRECTORY_SEPARATOR)) {
                continue;
            }
            $sz = (int) (@filesize($abs) ?: 0);
            if (@unlink($abs)) {
                $deleted++;
                $freed += $sz;
                $this->clearUploadReferenceInDb($pdo, $rel);
            }
        }

        $this->pruneEmptyDirs($uploadsBase, $uploadsBase);

        return Response::json([
            'data' => [
                'deleted_count' => $deleted,
                'freed_bytes' => $freed,
            ],
        ]);
    }

    /** POST /api/admin/storage/delete-db-items — apaga logos ou projetos selecionados do banco DESTE sistema */
    public function deleteDbItems(Request $request): Response
    {
        $items = $request->input('items');
        if (!is_array($items) || $items === []) {
            return Response::json(['error' => 'Selecione pelo menos um item para apagar.'], 422);
        }

        $pdo = Db::connection();
        $deleted = 0;
        $freed = 0;

        $tableMap = [
            'riscado' => ['table' => 'riscado_projects', 'sizeExpr' => 'OCTET_LENGTH(state_json)'],
            'gaiola_prato' => ['table' => 'gaiola_prato_projects', 'sizeExpr' => 'OCTET_LENGTH(state_json)'],
            'bandeira' => ['table' => 'bandeiras', 'sizeExpr' => '(COALESCE(OCTET_LENGTH(grid_json), 0) + COALESCE(OCTET_LENGTH(color_table_json), 0))'],
            'lanterna' => ['table' => 'lanterna_projects', 'sizeExpr' => 'OCTET_LENGTH(state_json)'],
        ];

        foreach ($items as $it) {
            if (!is_array($it)) {
                continue;
            }
            $kind = (string) ($it['kind'] ?? '');
            $id = (int) ($it['id'] ?? 0);
            if ($id <= 0) {
                continue;
            }

            if ($kind === 'user_logo') {
                try {
                    $szStmt = $pdo->prepare("SELECT COALESCE(OCTET_LENGTH(custom_logo_data), 0) FROM users WHERE id = :id AND custom_logo_data IS NOT NULL AND custom_logo_data <> ''");
                    $szStmt->execute(['id' => $id]);
                    $sz = (int) ($szStmt->fetchColumn() ?: 0);
                    if ($sz > 0) {
                        $pdo->prepare('UPDATE users SET custom_logo_data = NULL WHERE id = :id')->execute(['id' => $id]);
                        $deleted++;
                        $freed += $sz;
                    }
                } catch (Throwable) {
                }
                continue;
            }

            if (isset($tableMap[$kind])) {
                $tbl = $tableMap[$kind]['table'];
                $sizeExpr = $tableMap[$kind]['sizeExpr'];
                try {
                    $szStmt = $pdo->prepare("SELECT COALESCE({$sizeExpr}, 0) FROM {$tbl} WHERE id = :id");
                    $szStmt->execute(['id' => $id]);
                    $row = $szStmt->fetchColumn();
                    if ($row !== false) {
                        $delStmt = $pdo->prepare("DELETE FROM {$tbl} WHERE id = :id");
                        $delStmt->execute(['id' => $id]);
                        if ($delStmt->rowCount() > 0) {
                            $deleted++;
                            $freed += (int) $row;
                        }
                    }
                } catch (Throwable) {
                }
            }
        }

        return Response::json([
            'data' => [
                'deleted_count' => $deleted,
                'freed_bytes' => $freed,
            ],
        ]);
    }

    /** POST /api/admin/storage/cleanup — limpezas rapidas (orfaos, arquivos antigos, logs, QR antigo, logos inativas) */
    public function cleanup(Request $request): Response
    {
        $action = trim((string) $request->input('action', ''));
        $days = max(1, min(3650, (int) ($request->input('days') ?? 30)));
        $onlyOrphans = (bool) ($request->input('only_orphans') ?? false);
        $pdo = Db::connection();

        $publicRoot = $this->uploadsRoot();
        $uploadsBase = realpath($publicRoot . DIRECTORY_SEPARATOR . 'uploads');

        if ($action === 'orphans' || $action === 'older_than') {
            $files = $this->scanUploadFiles($pdo);
            $deleted = 0;
            $freed = 0;

            foreach ($files as $f) {
                $shouldDelete = false;
                if ($action === 'orphans') {
                    $shouldDelete = (bool) $f['is_orphan'];
                } else {
                    $shouldDelete = $f['age_days'] >= $days && (!$onlyOrphans || $f['is_orphan']);
                }
                if (!$shouldDelete || $uploadsBase === false) {
                    continue;
                }
                $abs = realpath($publicRoot . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $f['path']));
                if ($abs !== false && is_file($abs) && str_starts_with($abs, $uploadsBase . DIRECTORY_SEPARATOR)) {
                    $sz = (int) (@filesize($abs) ?: 0);
                    if (@unlink($abs)) {
                        $deleted++;
                        $freed += $sz;
                        $this->clearUploadReferenceInDb($pdo, $f['path']);
                    }
                }
            }

            if ($uploadsBase !== false) {
                $this->pruneEmptyDirs($uploadsBase, $uploadsBase);
            }

            return Response::json([
                'data' => [
                    'action' => $action,
                    'deleted_count' => $deleted,
                    'freed_bytes' => $freed,
                ],
            ]);
        }

        if ($action === 'clear_logs') {
            $logsDir = $this->storageRoot() . DIRECTORY_SEPARATOR . 'logs';
            $deleted = 0;
            $freed = 0;
            if (is_dir($logsDir)) {
                foreach (scandir($logsDir) ?: [] as $entry) {
                    if ($entry === '.' || $entry === '..') {
                        continue;
                    }
                    $p = $logsDir . DIRECTORY_SEPARATOR . $entry;
                    if (is_file($p)) {
                        $sz = (int) (@filesize($p) ?: 0);
                        if (@unlink($p)) {
                            $deleted++;
                            $freed += $sz;
                        }
                    }
                }
            }
            return Response::json([
                'data' => [
                    'action' => $action,
                    'deleted_count' => $deleted,
                    'freed_bytes' => $freed,
                ],
            ]);
        }

        if ($action === 'clear_db_qr') {
            $cleared = 0;
            $freed = 0;
            foreach (['pagamentos', 'loja_pagamentos', 'solicitacoes_molde'] as $tbl) {
                try {
                    $row = $pdo->query("
                        SELECT COUNT(*) AS cnt, COALESCE(SUM(OCTET_LENGTH(qr_code_base64)), 0) AS bytes
                        FROM {$tbl}
                        WHERE qr_code_base64 IS NOT NULL AND qr_code_base64 <> ''
                          AND created_at < DATE_SUB(NOW(), INTERVAL 15 DAY)
                    ")->fetch();
                    $cnt = (int) ($row['cnt'] ?? 0);
                    $bytes = (int) ($row['bytes'] ?? 0);
                    if ($cnt > 0) {
                        $pdo->exec("
                            UPDATE {$tbl}
                            SET qr_code_base64 = NULL
                            WHERE qr_code_base64 IS NOT NULL AND qr_code_base64 <> ''
                              AND created_at < DATE_SUB(NOW(), INTERVAL 15 DAY)
                        ");
                        $cleared += $cnt;
                        $freed += $bytes;
                    }
                } catch (Throwable) {
                }
            }
            return Response::json([
                'data' => [
                    'action' => $action,
                    'deleted_count' => $cleared,
                    'freed_bytes' => $freed,
                ],
            ]);
        }

        if ($action === 'clear_inactive_logos') {
            $cleared = 0;
            $freed = 0;
            try {
                $row = $pdo->query("
                    SELECT COUNT(*) AS cnt, COALESCE(SUM(OCTET_LENGTH(custom_logo_data)), 0) AS bytes
                    FROM users
                    WHERE role = 'user'
                      AND custom_logo_data IS NOT NULL AND custom_logo_data <> ''
                      AND (status = 'blocked' OR (access_expires_at IS NOT NULL AND access_expires_at < DATE_SUB(NOW(), INTERVAL 60 DAY)))
                ")->fetch();
                $cleared = (int) ($row['cnt'] ?? 0);
                $freed = (int) ($row['bytes'] ?? 0);
                if ($cleared > 0) {
                    $pdo->exec("
                        UPDATE users
                        SET custom_logo_data = NULL
                        WHERE role = 'user'
                          AND custom_logo_data IS NOT NULL AND custom_logo_data <> ''
                          AND (status = 'blocked' OR (access_expires_at IS NOT NULL AND access_expires_at < DATE_SUB(NOW(), INTERVAL 60 DAY)))
                    ");
                }
            } catch (Throwable) {
            }
            return Response::json([
                'data' => [
                    'action' => $action,
                    'deleted_count' => $cleared,
                    'freed_bytes' => $freed,
                ],
            ]);
        }

        return Response::json(['error' => 'Ação de limpeza inválida.'], 422);
    }
}
