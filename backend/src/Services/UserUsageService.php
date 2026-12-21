<?php

declare(strict_types=1);

namespace App\Services;

use App\Support\Db;
use Throwable;

/**
 * Rastreia e consolida a producao/uso de cada usuario no sistema:
 * - Moldes: criados/salvos, baixados/impressos (PDF) e enviados por e-mail
 * - Bandeiras: criadas/salvas, baixadas (PDF/PNG) e enviadas por e-mail
 * - Paineis: baixados (PDF/PNG) e enviados por e-mail
 * - Outros (Lanternagem, Gaiolas/Pratos, Biscoito, Pipa, etc.): criados e baixados
 */
final class UserUsageService
{
    public const VALID_MODULES = [
        'molde',
        'leque',
        'balao',
        'bandeira',
        'painel',
        'lanternagem',
        'gaiola_prato',
        'biscoito',
        'pipa',
        'outro',
    ];

    public const VALID_ACTIONS = ['download', 'email'];

    public static function ensureTable(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;
        try {
            Db::connection()->exec("CREATE TABLE IF NOT EXISTS user_usage_events (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                user_id BIGINT UNSIGNED NOT NULL,
                module VARCHAR(32) NOT NULL DEFAULT 'outro',
                action ENUM('download', 'email') NOT NULL DEFAULT 'download',
                filename VARCHAR(255) NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_uue_user_mod_act (user_id, module, action),
                KEY idx_uue_mod_act (module, action),
                KEY idx_uue_created (created_at),
                CONSTRAINT fk_uue_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        } catch (Throwable) {
        }
    }

    public static function record(int $userId, string $module, string $action, ?string $filename = null): void
    {
        if ($userId <= 0) {
            return;
        }
        $mod = strtolower(trim($module));
        if (!in_array($mod, self::VALID_MODULES, true)) {
            $mod = 'outro';
        }
        $act = strtolower(trim($action));
        if (!in_array($act, self::VALID_ACTIONS, true)) {
            $act = 'download';
        }
        $cleanFile = $filename !== null && trim($filename) !== ''
            ? mb_strimwidth(trim($filename), 0, 250)
            : null;

        try {
            self::ensureTable();
            Db::connection()->prepare("
                INSERT INTO user_usage_events (user_id, module, action, filename)
                VALUES (:uid, :module, :action, :filename)
            ")->execute([
                'uid' => $userId,
                'module' => $mod,
                'action' => $act,
                'filename' => $cleanFile,
            ]);
        } catch (Throwable) {
            // Nunca trava download ou envio de e-mail se falhar log de telemetria
        }
    }

    /** @return array<string, mixed> */
    public static function emptyUserStats(): array
    {
        return [
            'moldes_criados' => 0,
            'moldes_baixados' => 0,
            'moldes_enviados_email' => 0,
            'bandeiras_criadas' => 0,
            'bandeiras_baixadas' => 0,
            'bandeiras_enviadas_email' => 0,
            'paineis_baixados' => 0,
            'paineis_enviados_email' => 0,
            'outros_criados' => 0,
            'outros_baixados' => 0,
            'outros_enviados_email' => 0,
            'total_criados' => 0,
            'total_baixados' => 0,
            'total_enviados_email' => 0,
            'total_acoes' => 0,
            'last_usage_at' => null,
        ];
    }

    /**
     * Retorna um mapa user_id => estatisticas de uso completas.
     * @return array<int, array<string, mixed>>
     */
    public static function statsByUser(): array
    {
        self::ensureTable();
        $pdo = Db::connection();
        $map = [];

        $ensure = static function (int $uid) use (&$map): void {
            if (!isset($map[$uid])) {
                $map[$uid] = self::emptyUserStats();
            }
        };

        $updateLast = static function (int $uid, ?string $dt) use (&$map): void {
            if ($dt === null || $dt === '') {
                return;
            }
            if ($map[$uid]['last_usage_at'] === null || strcmp($dt, (string) $map[$uid]['last_usage_at']) > 0) {
                $map[$uid]['last_usage_at'] = $dt;
            }
        };

        // 1. Eventos de download e envio por e-mail (user_usage_events)
        try {
            $rows = $pdo->query("
                SELECT user_id, module, action, COUNT(*) AS qtd, MAX(created_at) AS last_at
                FROM user_usage_events
                GROUP BY user_id, module, action
            ")->fetchAll();

            foreach ($rows as $r) {
                $uid = (int) $r['user_id'];
                if ($uid <= 0) continue;
                $ensure($uid);
                $mod = (string) $r['module'];
                $act = (string) $r['action'];
                $qtd = (int) $r['qtd'];
                $updateLast($uid, $r['last_at'] ? (string) $r['last_at'] : null);

                if (in_array($mod, ['molde', 'leque', 'balao'], true)) {
                    if ($act === 'download') {
                        $map[$uid]['moldes_baixados'] += $qtd;
                    } else {
                        $map[$uid]['moldes_enviados_email'] += $qtd;
                    }
                } elseif ($mod === 'bandeira') {
                    if ($act === 'download') {
                        $map[$uid]['bandeiras_baixadas'] += $qtd;
                    } else {
                        $map[$uid]['bandeiras_enviadas_email'] += $qtd;
                    }
                } elseif ($mod === 'painel') {
                    if ($act === 'download') {
                        $map[$uid]['paineis_baixados'] += $qtd;
                    } else {
                        $map[$uid]['paineis_enviados_email'] += $qtd;
                    }
                } else {
                    if ($act === 'download') {
                        $map[$uid]['outros_baixados'] += $qtd;
                    } else {
                        $map[$uid]['outros_enviados_email'] += $qtd;
                    }
                }
            }
        } catch (Throwable) {
        }

        // 2. Moldes criados/salvos (molds + mold_projects + riscado_projects)
        foreach (['molds', 'mold_projects', 'riscado_projects'] as $tbl) {
            try {
                $rows = $pdo->query("
                    SELECT created_by AS uid, COUNT(*) AS qtd, MAX(created_at) AS last_at
                    FROM {$tbl}
                    GROUP BY created_by
                ")->fetchAll();
                foreach ($rows as $r) {
                    $uid = (int) ($r['uid'] ?? 0);
                    if ($uid <= 0) continue;
                    $ensure($uid);
                    $map[$uid]['moldes_criados'] += (int) $r['qtd'];
                    $updateLast($uid, $r['last_at'] ? (string) $r['last_at'] : null);
                }
            } catch (Throwable) {
            }
        }

        // 3. Bandeiras criadas/salvas
        try {
            $rows = $pdo->query("
                SELECT created_by AS uid, COUNT(*) AS qtd, MAX(created_at) AS last_at
                FROM bandeiras
                GROUP BY created_by
            ")->fetchAll();
            foreach ($rows as $r) {
                $uid = (int) ($r['uid'] ?? 0);
                if ($uid <= 0) continue;
                $ensure($uid);
                $map[$uid]['bandeiras_criadas'] += (int) $r['qtd'];
                $updateLast($uid, $r['last_at'] ? (string) $r['last_at'] : null);
            }
        } catch (Throwable) {
        }

        // 4. Outros projetos salvos (lanterna_projects + gaiola_prato_projects)
        foreach (['lanterna_projects', 'gaiola_prato_projects'] as $tbl) {
            try {
                $rows = $pdo->query("
                    SELECT created_by AS uid, COUNT(*) AS qtd, MAX(created_at) AS last_at
                    FROM {$tbl}
                    GROUP BY created_by
                ")->fetchAll();
                foreach ($rows as $r) {
                    $uid = (int) ($r['uid'] ?? 0);
                    if ($uid <= 0) continue;
                    $ensure($uid);
                    $map[$uid]['outros_criados'] += (int) $r['qtd'];
                    $updateLast($uid, $r['last_at'] ? (string) $r['last_at'] : null);
                }
            } catch (Throwable) {
            }
        }

        // Consolida totais por usuario
        foreach ($map as $uid => $st) {
            $totalCriados = $st['moldes_criados'] + $st['bandeiras_criadas'] + $st['outros_criados'];
            $totalBaixados = $st['moldes_baixados'] + $st['bandeiras_baixadas'] + $st['paineis_baixados'] + $st['outros_baixados'];
            $totalEmail = $st['moldes_enviados_email'] + $st['bandeiras_enviadas_email'] + $st['paineis_enviados_email'] + $st['outros_enviados_email'];

            $map[$uid]['total_criados'] = $totalCriados;
            $map[$uid]['total_baixados'] = $totalBaixados;
            $map[$uid]['total_enviados_email'] = $totalEmail;
            $map[$uid]['total_acoes'] = $totalCriados + $totalBaixados + $totalEmail;
        }

        return $map;
    }

    /**
     * Soma global de uso de todos os usuarios clientes (exclui contas admin).
     *
     * @param array<int, array<string, mixed>> $statsByUser
     * @param array<int, int> $clientUserIds
     * @return array<string, int>
     */
    public static function globalTotalsForUsers(array $statsByUser, array $clientUserIds): array
    {
        $totals = [
            'moldes_criados' => 0,
            'moldes_baixados' => 0,
            'moldes_enviados_email' => 0,
            'bandeiras_criadas' => 0,
            'bandeiras_baixadas' => 0,
            'bandeiras_enviadas_email' => 0,
            'paineis_baixados' => 0,
            'paineis_enviados_email' => 0,
            'outros_criados' => 0,
            'outros_baixados' => 0,
            'outros_enviados_email' => 0,
            'total_criados' => 0,
            'total_baixados' => 0,
            'total_enviados_email' => 0,
            'total_acoes' => 0,
            'usuarios_com_uso' => 0,
        ];

        $keys = [
            'moldes_criados',
            'moldes_baixados',
            'moldes_enviados_email',
            'bandeiras_criadas',
            'bandeiras_baixadas',
            'bandeiras_enviadas_email',
            'paineis_baixados',
            'paineis_enviados_email',
            'outros_criados',
            'outros_baixados',
            'outros_enviados_email',
            'total_criados',
            'total_baixados',
            'total_enviados_email',
            'total_acoes',
        ];

        foreach ($clientUserIds as $uid) {
            if (!isset($statsByUser[$uid])) {
                continue;
            }
            $st = $statsByUser[$uid];
            if (((int) ($st['total_acoes'] ?? 0)) > 0) {
                $totals['usuarios_com_uso']++;
            }
            foreach ($keys as $k) {
                $totals[$k] += (int) ($st[$k] ?? 0);
            }
        }

        return $totals;
    }
}
