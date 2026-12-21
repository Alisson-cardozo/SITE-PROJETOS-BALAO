<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Support\Db;
use RuntimeException;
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
            $pdo = Db::connection();
            $pdo->exec("CREATE TABLE IF NOT EXISTS user_usage_events (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                user_id BIGINT UNSIGNED NOT NULL,
                module VARCHAR(32) NOT NULL DEFAULT 'outro',
                action ENUM('download', 'email') NOT NULL DEFAULT 'download',
                filename VARCHAR(255) NULL,
                source_ref VARCHAR(120) NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_uue_source_ref (source_ref),
                KEY idx_uue_user_mod_act (user_id, module, action),
                KEY idx_uue_mod_act (module, action),
                KEY idx_uue_created (created_at),
                CONSTRAINT fk_uue_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
            $colSrc = $pdo->query("SHOW COLUMNS FROM user_usage_events LIKE 'source_ref'");
            if ($colSrc && $colSrc->fetch() === false) {
                $pdo->exec("ALTER TABLE user_usage_events ADD COLUMN source_ref VARCHAR(120) NULL AFTER filename, ADD UNIQUE KEY uq_uue_source_ref (source_ref)");
            }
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
            'lanternagem_criadas' => 0,
            'lanternagem_baixadas' => 0,
            'lanternagem_enviadas_email' => 0,
            'gaiola_prato_criados' => 0,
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
                } elseif ($mod === 'lanternagem') {
                    if ($act === 'download') {
                        $map[$uid]['lanternagem_baixadas'] += $qtd;
                    } else {
                        $map[$uid]['lanternagem_enviadas_email'] += $qtd;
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

        // 4. Lanternagem de Bojo e Gaiolas/Pratos salvos
        try {
            $rows = $pdo->query("
                SELECT created_by AS uid, COUNT(*) AS qtd, MAX(created_at) AS last_at
                FROM lanterna_projects
                GROUP BY created_by
            ")->fetchAll();
            foreach ($rows as $r) {
                $uid = (int) ($r['uid'] ?? 0);
                if ($uid <= 0) continue;
                $ensure($uid);
                $map[$uid]['lanternagem_criadas'] += (int) $r['qtd'];
                $updateLast($uid, $r['last_at'] ? (string) $r['last_at'] : null);
            }
        } catch (Throwable) {
        }

        try {
            $rows = $pdo->query("
                SELECT created_by AS uid, COUNT(*) AS qtd, MAX(created_at) AS last_at
                FROM gaiola_prato_projects
                GROUP BY created_by
            ")->fetchAll();
            foreach ($rows as $r) {
                $uid = (int) ($r['uid'] ?? 0);
                if ($uid <= 0) continue;
                $ensure($uid);
                $map[$uid]['gaiola_prato_criados'] += (int) $r['qtd'];
                $map[$uid]['outros_criados'] += (int) $r['qtd'];
                $updateLast($uid, $r['last_at'] ? (string) $r['last_at'] : null);
            }
        } catch (Throwable) {
        }

        // Consolida totais por usuario
        foreach ($map as $uid => $st) {
            $totalCriados = $st['moldes_criados'] + $st['bandeiras_criadas'] + $st['lanternagem_criadas'] + $st['outros_criados'];
            $totalBaixados = $st['moldes_baixados'] + $st['bandeiras_baixadas'] + $st['paineis_baixados'] + $st['lanternagem_baixadas'] + $st['outros_baixados'];
            $totalEmail = $st['moldes_enviados_email'] + $st['bandeiras_enviadas_email'] + $st['paineis_enviados_email'] + $st['lanternagem_enviadas_email'] + $st['outros_enviados_email'];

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
            'lanternagem_criadas' => 0,
            'lanternagem_baixadas' => 0,
            'lanternagem_enviadas_email' => 0,
            'gaiola_prato_criados' => 0,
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
            'lanternagem_criadas',
            'lanternagem_baixadas',
            'lanternagem_enviadas_email',
            'gaiola_prato_criados',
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

    /**
     * Recupera do Gmail ([Gmail]/E-mails enviados) os envios historicos de moldes,
     * bandeiras e paineis feitos pelo sistema e registra em `user_usage_events`
     * sem duplicar (chave unica `source_ref = gmail-sent-uid:<UID>`).
     *
     * @return array<string, int>
     */
    public static function importHistoricalEmailsFromGmail(): array
    {
        self::ensureTable();
        $app = Application::instance();
        $gmailUser = trim((string) ($app->env('MAIL_USER', '') ?? ''));
        $gmailPass = trim((string) ($app->env('MAIL_PASS', '') ?? ''));

        if ($gmailUser === '' || $gmailPass === '') {
            throw new RuntimeException('Credenciais do Gmail (MAIL_USER/MAIL_PASS) nao configuradas.');
        }

        $pdo = Db::connection();
        $usersByEmail = [];
        foreach ($pdo->query('SELECT id, email FROM users') as $u) {
            $ek = strtolower(trim((string) ($u['email'] ?? '')));
            if ($ek !== '') {
                $usersByEmail[$ek] = (int) $u['id'];
            }
        }

        $fp = @stream_socket_client('ssl://imap.gmail.com:993', $errno, $errstr, 15);
        if (!is_resource($fp)) {
            throw new RuntimeException("Falha ao conectar no Gmail IMAP: {$errstr} ({$errno})");
        }
        stream_set_timeout($fp, 25);

        $tag = 0;
        $readResp = static function ($sock, string $t): string {
            $buf = '';
            while (!feof($sock)) {
                $line = fgets($sock, 65536);
                if ($line === false) {
                    break;
                }
                $buf .= $line;
                if (str_starts_with($line, "{$t} OK") || str_starts_with($line, "{$t} NO") || str_starts_with($line, "{$t} BAD")) {
                    break;
                }
            }
            return $buf;
        };
        $cmd = static function ($sock, string $command) use (&$tag, $readResp): string {
            $t = 'U' . str_pad((string) (++$tag), 4, '0', STR_PAD_LEFT);
            fwrite($sock, "{$t} {$command}\r\n");
            return $readResp($sock, $t);
        };

        $scanned = 0;
        $matchedSystem = 0;
        $imported = 0;
        $skippedDuplicate = 0;
        $unmatchedUser = 0;

        try {
            fgets($fp, 4096); // greeting
            $uEsc = str_replace(['\\', '"'], ['\\\\', '\\"'], $gmailUser);
            $pEsc = str_replace(['\\', '"'], ['\\\\', '\\"'], $gmailPass);
            $loginResp = $cmd($fp, "LOGIN \"{$uEsc}\" \"{$pEsc}\"");
            if (!str_contains($loginResp, ' OK ')) {
                throw new RuntimeException('Falha ao autenticar no Gmail IMAP.');
            }

            $listResp = $cmd($fp, 'LIST "" "*"');
            $sentBox = null;
            foreach (explode("\n", $listResp) as $line) {
                if (stripos($line, '\\Sent') !== false && preg_match('/"([^"]+)"\s*$/', trim($line), $m)) {
                    $sentBox = $m[1];
                    break;
                }
            }
            if ($sentBox === null) {
                throw new RuntimeException('Pasta de E-mails Enviados nao encontrada no Gmail.');
            }

            $cmd($fp, 'EXAMINE "' . str_replace('"', '\\"', $sentBox) . '"');
            $searchResp = $cmd($fp, 'UID SEARCH X-GM-RAW "has:attachment after:2026/01/01"');
            $uids = [];
            if (preg_match('/\* SEARCH([^\r\n]*)/i', $searchResp, $m)) {
                foreach (preg_split('/\s+/', trim($m[1])) ?: [] as $part) {
                    if (ctype_digit($part)) {
                        $uids[] = (int) $part;
                    }
                }
            }

            $scanned = count($uids);
            $insertStmt = $pdo->prepare("
                INSERT IGNORE INTO user_usage_events (user_id, module, action, filename, source_ref, created_at)
                VALUES (:uid, :module, 'email', :filename, :source_ref, :created_at)
            ");

            foreach (array_chunk($uids, 50) as $chunk) {
                $fetchResp = $cmd($fp, 'UID FETCH ' . implode(',', $chunk) . ' (UID BODY.PEEK[HEADER.FIELDS (DATE TO SUBJECT)])');
                $blocks = preg_split('/\*\s+\d+\s+FETCH\s+\(/i', $fetchResp) ?: [];
                foreach ($blocks as $block) {
                    if (!preg_match('/UID\s+(\d+)/i', $block, $um)) {
                        continue;
                    }
                    $uid = (int) $um[1];
                    $toRaw = '';
                    $subjRaw = '';
                    $dateRaw = '';
                    if (preg_match('/^To:\s*(.+)$/mi', $block, $tm)) {
                        $toRaw = trim($tm[1]);
                    }
                    if (preg_match('/^Subject:\s*(.+?)(?=\r?\n[^ \t]|\r?\n\r?\n|$)/mis', $block, $sm)) {
                        $subjRaw = preg_replace('/\r?\n[ \t]+/', '', trim($sm[1])) ?? '';
                    }
                    if (preg_match('/^Date:\s*(.+)$/mi', $block, $dm)) {
                        $dateRaw = trim($dm[1]);
                    }

                    $subj = function_exists('mb_decode_mimeheader') ? mb_decode_mimeheader($subjRaw) : $subjRaw;
                    $isSystem = str_starts_with($subj, 'Seu molde:')
                        || str_starts_with($subj, 'Molde para impressao')
                        || str_starts_with($subj, 'Sua bandeira:')
                        || str_starts_with($subj, 'Seu painel:')
                        || str_starts_with($subj, 'Molde taqueado -')
                        || str_starts_with($subj, 'Seu molde taqueado ficou pronto');

                    if (!$isSystem) {
                        continue;
                    }
                    $matchedSystem++;

                    $recipientEmail = '';
                    if (preg_match('/[A-Z0-9._%+\-]+@[A-Z0-9.\-]+\.[A-Z]{2,}/i', $toRaw, $em)) {
                        $recipientEmail = strtolower($em[0]);
                    }

                    $matchedUserId = $usersByEmail[$recipientEmail] ?? 0;
                    if ($matchedUserId <= 0) {
                        $unmatchedUser++;
                        continue;
                    }

                    $module = 'molde';
                    if (str_starts_with($subj, 'Sua bandeira:') || stripos($subj, '(bandeiras)') !== false) {
                        $module = 'bandeira';
                    } elseif (str_starts_with($subj, 'Seu painel:') || stripos($subj, '(painel)') !== false) {
                        $module = 'painel';
                    }

                    $ts = $dateRaw !== '' ? strtotime($dateRaw) : false;
                    $createdAt = $ts !== false ? date('Y-m-d H:i:s', $ts) : date('Y-m-d H:i:s');
                    $sourceRef = 'gmail-sent-uid:' . $uid;

                    $insertStmt->execute([
                        'uid' => $matchedUserId,
                        'module' => $module,
                        'filename' => mb_strimwidth($subj, 0, 240),
                        'source_ref' => $sourceRef,
                        'created_at' => $createdAt,
                    ]);
                    if ($insertStmt->rowCount() > 0) {
                        $imported++;
                    } else {
                        $skippedDuplicate++;
                    }
                }
            }

            $cmd($fp, 'LOGOUT');
        } finally {
            fclose($fp);
        }

        return [
            'scanned_with_attachment' => $scanned,
            'matched_system_emails' => $matchedSystem,
            'imported' => $imported,
            'skipped_duplicate' => $skippedDuplicate,
            'unmatched_user' => $unmatchedUser,
        ];
    }
}
