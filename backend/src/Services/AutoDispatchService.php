<?php

declare(strict_types=1);

namespace App\Services;

use App\Core\Application;
use App\Support\CouponPricingHelper;
use App\Support\Db;
use App\Support\Mailer;
use RuntimeException;
use Throwable;

/**
 * Regua automatica de vencimento:
 *  - Regras `before_expiry`: dispara quando o acesso do cliente esta a <= X dias de vencer (ex: 3 dias antes).
 *  - Regras `after_expiry`: dispara quando o acesso do cliente ja esta vencido ha >= X dias (ex: 10 dias vencido).
 *
 * Cada regra tem:
 *  - enabled (ligado/desligado — o admin escolhe o que roda automatico)
 *  - canais: send_email e/ou show_popup (pop-up segmentado so pro cliente + web push)
 *  - cupom de desconto opcional (cria/atualiza o cupom real em `cupons` ao disparar)
 *  - controle anti-duplicidade por ciclo em `auto_dispatch_logs (rule_id, user_id, cycle_expires_at)`:
 *    nunca envia 2x para o mesmo vencimento; se o cliente renovar, o proximo ciclo volta a participar.
 */
final class AutoDispatchService
{
    public function ensureSchemaAndDefaults(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;

        $pdo = Db::connection();
        try {
            $pdo->exec("CREATE TABLE IF NOT EXISTS auto_dispatch_rules (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                name VARCHAR(140) NOT NULL,
                trigger_type ENUM('before_expiry', 'after_expiry', 'never_subscribed') NOT NULL,
                days_offset INT UNSIGNED NOT NULL DEFAULT 3,
                days_max INT UNSIGNED NULL,
                enabled TINYINT(1) NOT NULL DEFAULT 0,
                send_email TINYINT(1) NOT NULL DEFAULT 1,
                show_popup TINYINT(1) NOT NULL DEFAULT 1,
                titulo VARCHAR(255) NOT NULL,
                conteudo TEXT NOT NULL,
                coupon_enabled TINYINT(1) NOT NULL DEFAULT 0,
                coupon_percentual DECIMAL(5, 2) NULL,
                coupon_codigo VARCHAR(40) NULL,
                coupon_valid_days INT UNSIGNED NULL,
                last_run_at DATETIME NULL,
                total_sent INT UNSIGNED NOT NULL DEFAULT 0,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_auto_dispatch_enabled (enabled, trigger_type)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS auto_dispatch_logs (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                rule_id BIGINT UNSIGNED NOT NULL,
                user_id BIGINT UNSIGNED NOT NULL,
                cycle_expires_at DATETIME NOT NULL,
                email_sent TINYINT(1) NOT NULL DEFAULT 0,
                popup_created TINYINT(1) NOT NULL DEFAULT 0,
                cupom_codigo VARCHAR(40) NULL,
                sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                UNIQUE KEY uq_auto_dispatch_cycle (rule_id, user_id, cycle_expires_at),
                KEY idx_auto_dispatch_logs_sent (sent_at),
                CONSTRAINT fk_auto_dispatch_logs_rule FOREIGN KEY (rule_id) REFERENCES auto_dispatch_rules(id) ON DELETE CASCADE ON UPDATE CASCADE,
                CONSTRAINT fk_auto_dispatch_logs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $colDaysMax = $pdo->query("SHOW COLUMNS FROM auto_dispatch_rules LIKE 'days_max'");
            if ($colDaysMax && $colDaysMax->fetch() === false) {
                $pdo->exec("ALTER TABLE auto_dispatch_rules ADD COLUMN days_max INT UNSIGNED NULL AFTER days_offset");
            }
            $colTrigger = $pdo->query("SHOW COLUMNS FROM auto_dispatch_rules LIKE 'trigger_type'")->fetch();
            if ($colTrigger && !str_contains((string) ($colTrigger['Type'] ?? ''), 'never_subscribed')) {
                $pdo->exec("ALTER TABLE auto_dispatch_rules MODIFY COLUMN trigger_type ENUM('before_expiry', 'after_expiry', 'never_subscribed') NOT NULL");
            }
            // Nao recria regras padrao se o admin excluir todas: tabela vazia = nenhum envio automatico.
        } catch (Throwable) {
        }
    }

    /** Lista todas as regras com contagem de clientes pendentes agora + logs recentes. */
    public function listOverview(): array
    {
        $this->ensureSchemaAndDefaults();
        $pdo = Db::connection();

        $rows = $pdo->query("
            SELECT
                r.*,
                (SELECT COUNT(*) FROM auto_dispatch_logs l WHERE l.rule_id = r.id) AS logged_total,
                (SELECT MAX(l2.sent_at) FROM auto_dispatch_logs l2 WHERE l2.rule_id = r.id) AS logged_last_at
            FROM auto_dispatch_rules r
            ORDER BY FIELD(r.trigger_type, 'before_expiry', 'after_expiry', 'never_subscribed'), r.days_offset ASC, r.id ASC
        ")->fetchAll();

        $rules = [];
        foreach ($rows as $r) {
            $loggedTotal = (int) ($r['logged_total'] ?? 0);
            if ($loggedTotal > (int) ($r['total_sent'] ?? 0)) {
                $r['total_sent'] = $loggedTotal;
                try {
                    $pdo->prepare('UPDATE auto_dispatch_rules SET total_sent = :tot, last_run_at = COALESCE(last_run_at, :last_at) WHERE id = :id')
                        ->execute([
                            'tot' => $loggedTotal,
                            'last_at' => $r['logged_last_at'] ?? null,
                            'id' => (int) $r['id'],
                        ]);
                } catch (Throwable) {
                }
            }
            if (empty($r['last_run_at']) && !empty($r['logged_last_at'])) {
                $r['last_run_at'] = $r['logged_last_at'];
            }
            $eligible = $this->findEligibleUsers($pdo, $r, 500);
            $rules[] = $this->toPublicRule($r, count($eligible));
        }

        $logs = [];
        try {
            $logs = $pdo->query("
                SELECT l.id, l.rule_id, r.name AS rule_name, l.user_id, u.name AS user_name, u.email AS user_email,
                       l.email_sent, l.popup_created, l.cupom_codigo, l.sent_at
                FROM auto_dispatch_logs l
                JOIN auto_dispatch_rules r ON r.id = l.rule_id
                JOIN users u ON u.id = l.user_id
                ORDER BY l.sent_at DESC, l.id DESC
                LIMIT 30
            ")->fetchAll();
            $logs = array_map(static fn (array $l): array => [
                'id' => (int) $l['id'],
                'rule_id' => (int) $l['rule_id'],
                'rule_name' => (string) $l['rule_name'],
                'user_id' => (int) $l['user_id'],
                'user_name' => (string) $l['user_name'],
                'user_email' => (string) $l['user_email'],
                'email_sent' => ((int) $l['email_sent']) === 1,
                'popup_created' => ((int) $l['popup_created']) === 1,
                'cupom_codigo' => $l['cupom_codigo'] ?? null,
                'sent_at' => (string) $l['sent_at'],
            ], $logs);
        } catch (Throwable) {
        }

        return [
            'rules' => $rules,
            'recent_logs' => $logs,
        ];
    }

    public function findRawById(int $id): ?array
    {
        $this->ensureSchemaAndDefaults();
        $stmt = Db::connection()->prepare('SELECT * FROM auto_dispatch_rules WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch();
        return $row === false ? null : $row;
    }

    /** @param array<string,mixed> $data */
    public function create(array $data): array
    {
        $this->ensureSchemaAndDefaults();
        $clean = $this->validateRuleData($data);
        $pdo = Db::connection();

        $stmt = $pdo->prepare("
            INSERT INTO auto_dispatch_rules
                (name, trigger_type, days_offset, days_max, enabled, send_email, show_popup, titulo, conteudo,
                 coupon_enabled, coupon_percentual, coupon_codigo, coupon_valid_days)
            VALUES
                (:name, :trigger_type, :days_offset, :days_max, :enabled, :send_email, :show_popup, :titulo, :conteudo,
                 :coupon_enabled, :coupon_percentual, :coupon_codigo, :coupon_valid_days)
        ");
        $stmt->execute($clean);
        $id = (int) $pdo->lastInsertId();
        $row = $this->findRawById($id) ?? [];
        $eligibleCount = count($this->findEligibleUsers($pdo, $row, 500));
        return $this->toPublicRule($row, $eligibleCount);
    }

    /** @param array<string,mixed> $data */
    public function update(int $id, array $data): array
    {
        $this->ensureSchemaAndDefaults();
        if ($this->findRawById($id) === null) {
            throw new RuntimeException('Regra não encontrada.');
        }
        $clean = $this->validateRuleData($data);
        $clean['id'] = $id;

        $pdo = Db::connection();
        $stmt = $pdo->prepare("
            UPDATE auto_dispatch_rules
            SET name = :name,
                trigger_type = :trigger_type,
                days_offset = :days_offset,
                days_max = :days_max,
                enabled = :enabled,
                send_email = :send_email,
                show_popup = :show_popup,
                titulo = :titulo,
                conteudo = :conteudo,
                coupon_enabled = :coupon_enabled,
                coupon_percentual = :coupon_percentual,
                coupon_codigo = :coupon_codigo,
                coupon_valid_days = :coupon_valid_days
            WHERE id = :id
        ");
        $stmt->execute($clean);

        $row = $this->findRawById($id) ?? [];
        $eligibleCount = count($this->findEligibleUsers($pdo, $row, 500));
        return $this->toPublicRule($row, $eligibleCount);
    }

    public function delete(int $id): void
    {
        $this->ensureSchemaAndDefaults();
        Db::connection()->prepare('DELETE FROM auto_dispatch_rules WHERE id = :id')->execute(['id' => $id]);
    }

    /** Executa TODAS as regras ativas (usado pelo cron automatico e botao "Executar todas"). */
    public function runAllEnabled(int $limitPerRule = 150): array
    {
        $this->ensureSchemaAndDefaults();
        $pdo = Db::connection();
        $rules = $pdo->query('SELECT * FROM auto_dispatch_rules WHERE enabled = 1 ORDER BY id ASC')->fetchAll();

        $results = [];
        $totalMatched = 0;
        $totalEmailSent = 0;
        $totalEmailFailed = 0;
        $totalPopups = 0;

        foreach ($rules as $rule) {
            $r = $this->executeRule($rule, $limitPerRule);
            $results[] = $r;
            $totalMatched += $r['matched'];
            $totalEmailSent += $r['emails_sent'];
            $totalEmailFailed += $r['emails_failed'];
            $totalPopups += $r['popups_scheduled'];
        }

        return [
            'rules_executed' => count($rules),
            'total_matched' => $totalMatched,
            'total_emails_sent' => $totalEmailSent,
            'total_emails_failed' => $totalEmailFailed,
            'total_popups' => $totalPopups,
            'details' => $results,
        ];
    }

    /** Executa uma unica regra por ID (manual ou teste pelo admin). */
    public function runRuleById(int $ruleId, int $limit = 150): array
    {
        $rule = $this->findRawById($ruleId);
        if ($rule === null) {
            throw new RuntimeException('Regra não encontrada.');
        }
        return $this->executeRule($rule, $limit);
    }

    /**
     * @param array<string,mixed> $rule
     */
    private function executeRule(array $rule, int $limit): array
    {
        @ignore_user_abort(true);
        @set_time_limit(240);
        $pdo = Db::connection();
        $ruleId = (int) $rule['id'];
        $sendEmail = ((int) $rule['send_email']) === 1;
        $showPopup = ((int) $rule['show_popup']) === 1;
        $users = $this->findEligibleUsers($pdo, $rule, $limit);

        if ($users === []) {
            $pdo->prepare('UPDATE auto_dispatch_rules SET last_run_at = NOW() WHERE id = :id')->execute(['id' => $ruleId]);
            return [
                'rule_id' => $ruleId,
                'rule_name' => (string) $rule['name'],
                'matched' => 0,
                'emails_sent' => 0,
                'emails_failed' => 0,
                'popups_scheduled' => 0,
                'cupom_codigo' => null,
            ];
        }

        // Garante cupom real ativo em `cupons` se a regra tiver cupom habilitado
        $couponInfo = $this->ensureRuleCoupon($rule);
        $appUrl = $this->resolveAppUrl();

        // Se a regra exibe pop-up no aplicativo, cria 1 comunicado segmentado apenas para esses usuarios
        $comunicadoId = null;
        if ($showPopup) {
            $audienceLabel = $rule['trigger_type'] === 'before_expiry'
                ? 'expiring_soon'
                : ($rule['trigger_type'] === 'never_subscribed' ? 'never_bought' : 'expired');
            $stmtComm = $pdo->prepare('
                INSERT INTO comunicados
                    (titulo, conteudo, audience_type, show_popup, send_email, cupom_codigo, cupom_percentual, cupom_valido_ate, target_count)
                VALUES
                    (:titulo, :conteudo, :audience_type, 1, :send_email, :cupom_codigo, :cupom_percentual, :cupom_valido_ate, :target_count)
            ');
            $stmtComm->execute([
                'titulo' => (string) $rule['titulo'],
                'conteudo' => (string) $rule['conteudo'],
                'audience_type' => $audienceLabel,
                'send_email' => $sendEmail ? 1 : 0,
                'cupom_codigo' => $couponInfo['codigo'] ?? null,
                'cupom_percentual' => $couponInfo['percentual'] ?? null,
                'cupom_valido_ate' => $couponInfo['valido_ate'] ?? null,
                'target_count' => count($users),
            ]);
            $comunicadoId = (int) $pdo->lastInsertId();

            $stmtTarget = $pdo->prepare('INSERT IGNORE INTO comunicado_targets (comunicado_id, user_id) VALUES (:cid, :uid)');
            foreach ($users as $u) {
                $stmtTarget->execute(['cid' => $comunicadoId, 'uid' => (int) $u['id']]);
            }
        }

        $emailsSent = 0;
        $emailsFailed = 0;
        $pushEmails = [];

        $logStmt = $pdo->prepare('
            INSERT IGNORE INTO auto_dispatch_logs
                (rule_id, user_id, cycle_expires_at, email_sent, popup_created, cupom_codigo)
            VALUES
                (:rule_id, :user_id, :cycle_expires_at, :email_sent, :popup_created, :cupom_codigo)
        ');
        $incRuleStmt = $pdo->prepare('
            UPDATE auto_dispatch_rules
            SET last_run_at = NOW(), total_sent = total_sent + 1
            WHERE id = :id
        ');

        foreach ($users as $u) {
            $uid = (int) $u['id'];
            $email = trim((string) ($u['email'] ?? ''));
            $cycleExp = (string) ($u['access_expires_at'] ?? ($u['created_at'] ?? ''));
            if ($email === '' || $cycleExp === '') {
                continue;
            }

            $didSendEmail = false;
            if ($sendEmail) {
                $personalizedTitle = $this->applyPlaceholders((string) $rule['titulo'], $u, $couponInfo);
                $personalizedContent = $this->applyPlaceholders((string) $rule['conteudo'], $u, $couponInfo);

                try {
                    Mailer::send($email, $personalizedTitle, [
                        'body' => $this->buildPlainText((string) ($u['name'] ?? ''), $personalizedContent, $couponInfo, $appUrl),
                        'html' => $this->buildHtmlTemplate((string) ($u['name'] ?? ''), $personalizedTitle, $personalizedContent, $couponInfo, $appUrl),
                    ]);
                    $emailsSent++;
                    $didSendEmail = true;
                } catch (Throwable) {
                    $emailsFailed++;
                }
            }

            $pushEmails[] = $email;

            $logStmt->execute([
                'rule_id' => $ruleId,
                'user_id' => $uid,
                'cycle_expires_at' => $cycleExp,
                'email_sent' => $didSendEmail ? 1 : 0,
                'popup_created' => $showPopup ? 1 : 0,
                'cupom_codigo' => $couponInfo['codigo'] ?? null,
            ]);
            if ($logStmt->rowCount() > 0) {
                $incRuleStmt->execute(['id' => $ruleId]);
            }

            UserDispatchLogService::record(
                $uid,
                'automatico',
                (string) $rule['titulo'],
                $didSendEmail,
                $showPopup,
                $couponInfo['codigo'] ?? null,
                $couponInfo !== null ? (float) $couponInfo['percentual'] : null,
                $comunicadoId,
                $ruleId
            );
        }

        if ($showPopup && $comunicadoId !== null && $pushEmails !== []) {
            try {
                $pushBody = $couponInfo !== null
                    ? sprintf('Cupom %s (%s%% OFF) — %s', $couponInfo['codigo'], $this->formatPercent((float) $couponInfo['percentual']), mb_strimwidth((string) $rule['conteudo'], 0, 110, '…'))
                    : mb_strimwidth((string) $rule['conteudo'], 0, 140, '…');

                (new WebPushService())->sendToUsers([
                    'title' => (string) $rule['titulo'],
                    'body' => $pushBody,
                    'data' => [
                        'tipo' => 'comunicado',
                        'url' => $couponInfo !== null ? '/?cupom=' . rawurlencode($couponInfo['codigo']) : '/?comunicado=' . $comunicadoId,
                        'comunicado_id' => $comunicadoId,
                        'titulo' => (string) $rule['titulo'],
                        'conteudo' => (string) $rule['conteudo'],
                        'cupom_codigo' => $couponInfo['codigo'] ?? null,
                        'cupom_percentual' => $couponInfo['percentual'] ?? null,
                        'cupom_valido_ate' => $couponInfo['valido_ate'] ?? null,
                    ],
                ], $pushEmails);
            } catch (Throwable) {
            }
        }

        $pdo->prepare('UPDATE auto_dispatch_rules SET last_run_at = NOW() WHERE id = :id')->execute(['id' => $ruleId]);
        $remainingCount = count($this->findEligibleUsers($pdo, $rule, 500));

        return [
            'rule_id' => $ruleId,
            'rule_name' => (string) $rule['name'],
            'matched' => count($users),
            'remaining' => $remainingCount,
            'emails_sent' => $emailsSent,
            'emails_failed' => $emailsFailed,
            'popups_scheduled' => $showPopup ? count($users) : 0,
            'cupom_codigo' => $couponInfo['codigo'] ?? null,
        ];
    }

    /**
     * Encontra clientes que atingiram o gatilho desta regra e ainda NAO receberam
     * este disparo para o ciclo de vencimento atual.
     *
     * @param array<string,mixed> $rule
     * @return array<int,array<string,mixed>>
     */
    private function findEligibleUsers(\PDO $pdo, array $rule, int $limit): array
    {
        $ruleId = (int) ($rule['id'] ?? 0);
        $triggerType = (string) ($rule['trigger_type'] ?? 'before_expiry');
        $safeLimit = max(1, min(500, $limit));

        $bounceClause = '';
        try {
            if ($pdo->query("SHOW TABLES LIKE 'email_bounces'")->fetch() !== false) {
                $bounceClause = " AND NOT EXISTS (
                    SELECT 1 FROM email_bounces eb
                    WHERE eb.ignored = 0 AND (eb.user_id = u.id OR LOWER(eb.email) = LOWER(u.email))
                )";
            }
        } catch (Throwable) {
        }

        if ($triggerType === 'never_subscribed') {
            UserDispatchLogService::ensureTable();
            $daysMin = max(0, min(365, (int) ($rule['days_offset'] ?? 0)));
            $daysMaxRaw = $rule['days_max'] ?? null;
            $daysMax = ($daysMaxRaw !== null && (int) $daysMaxRaw > 0) ? max($daysMin, min(365, (int) $daysMaxRaw)) : null;

            $dateConditions = [];
            if ($daysMin > 0) {
                $dateConditions[] = "u.created_at <= DATE_SUB(NOW(), INTERVAL {$daysMin} DAY)";
            }
            if ($daysMax !== null) {
                $dateConditions[] = "u.created_at >= DATE_SUB(NOW(), INTERVAL {$daysMax} DAY)";
            }
            $dateSql = $dateConditions !== [] ? (' AND ' . implode(' AND ', $dateConditions)) : '';

            $paidClause = '';
            try {
                if ($pdo->query("SHOW TABLES LIKE 'pagamentos'")->fetch() !== false) {
                    $paidClause = " AND NOT EXISTS (
                        SELECT 1 FROM pagamentos pg
                        WHERE pg.user_id = u.id AND pg.status = 'aprovado'
                    )";
                }
            } catch (Throwable) {
            }

            // Limite rigido: clientes que nunca assinaram recebem no MAXIMO 2 e-mails.
            // Se nao assinaram apos 2 envios, o sistema para de enviar mensagens para eles.
            $maxNeverSubscribedEmails = 2;
            $neverSubCapClause = "
                  AND (
                    SELECT COUNT(*) FROM user_dispatch_logs udl
                    WHERE udl.user_id = u.id AND udl.sent_email = 1
                  ) < {$maxNeverSubscribedEmails}
                  AND (
                    SELECT COUNT(*) FROM auto_dispatch_logs al2
                    WHERE al2.user_id = u.id AND al2.email_sent = 1
                  ) < {$maxNeverSubscribedEmails}
            ";

            $sql = "
                SELECT u.id, u.name, u.email, u.created_at AS access_expires_at, u.created_at
                FROM users u
                WHERE u.role = 'user'
                  AND u.status = 'pending_payment'
                  {$paidClause}
                  {$dateSql}
                  {$bounceClause}
                  {$neverSubCapClause}
                  AND NOT EXISTS (
                    SELECT 1 FROM auto_dispatch_logs l
                    WHERE l.rule_id = {$ruleId}
                      AND l.user_id = u.id
                  )
                ORDER BY u.created_at DESC
                LIMIT {$safeLimit}
            ";

            return $pdo->query($sql)->fetchAll();
        }

        $days = max(1, min(365, (int) ($rule['days_offset'] ?? 3)));

        if ($triggerType === 'before_expiry') {
            $dateCondition = "u.access_expires_at > NOW() AND u.access_expires_at <= DATE_ADD(NOW(), INTERVAL {$days} DAY)";
        } else {
            // after_expiry: vencido ha pelo menos $days dias (e no maximo $daysMax dias, se definido)
            $daysMaxRaw = $rule['days_max'] ?? null;
            $daysMax = ($daysMaxRaw !== null && (int) $daysMaxRaw > 0) ? max($days, min(365, (int) $daysMaxRaw)) : null;
            if ($daysMax !== null) {
                $dateCondition = "u.access_expires_at <= DATE_SUB(NOW(), INTERVAL {$days} DAY) AND u.access_expires_at >= DATE_SUB(NOW(), INTERVAL {$daysMax} DAY)";
            } else {
                $dateCondition = "u.access_expires_at <= DATE_SUB(NOW(), INTERVAL {$days} DAY)";
            }
        }

        $sql = "
            SELECT u.id, u.name, u.email, u.access_expires_at, u.created_at
            FROM users u
            WHERE u.role = 'user'
              AND u.status = 'active'
              AND u.access_expires_at IS NOT NULL
              AND {$dateCondition}
              {$bounceClause}
              AND NOT EXISTS (
                SELECT 1 FROM auto_dispatch_logs l
                WHERE l.rule_id = {$ruleId}
                  AND l.user_id = u.id
                  AND l.cycle_expires_at = u.access_expires_at
              )
            ORDER BY u.access_expires_at ASC
            LIMIT {$safeLimit}
        ";

        return $pdo->query($sql)->fetchAll();
    }

    /**
     * @param array<string,mixed> $rule
     * @return array{id:int, codigo:string, percentual:float, valido_ate:?string}|null
     */
    private function ensureRuleCoupon(array $rule): ?array
    {
        if (((int) ($rule['coupon_enabled'] ?? 0)) !== 1) {
            return null;
        }
        $pct = (float) ($rule['coupon_percentual'] ?? 0);
        if ($pct < 1 || $pct > 95) {
            return null;
        }
        $rawCode = trim((string) ($rule['coupon_codigo'] ?? ''));
        $codigo = $rawCode !== '' ? CupomService::normalizeCodigo($rawCode) : ('VOLTA' . (int) round($pct));
        $validDays = isset($rule['coupon_valid_days']) && (int) $rule['coupon_valid_days'] > 0
            ? min(365, (int) $rule['coupon_valid_days'])
            : null;
        $validoAte = $validDays !== null ? date('Y-m-d', time() + ($validDays * 86400)) : '';

        $cupomService = new CupomService();
        $existing = $cupomService->findByCodigo($codigo);
        $payload = [
            'codigo' => $codigo,
            'nome' => 'Automático: ' . mb_strimwidth((string) ($rule['name'] ?? 'Retorno'), 0, 100),
            'percentual' => $pct,
            'valido_ate' => $validoAte,
            'ativo' => true,
            'max_usos' => null,
            'planos' => [],
        ];

        $saved = $existing !== null
            ? $cupomService->update((int) $existing['id'], $payload)
            : $cupomService->create($payload);

        return [
            'id' => (int) $saved['id'],
            'codigo' => (string) $saved['codigo'],
            'percentual' => (float) $saved['percentual'],
            'valido_ate' => $saved['valido_ate'] ?? null,
        ];
    }

    /** @param array<string,mixed> $data */
    private function validateRuleData(array $data): array
    {
        $name = trim((string) ($data['name'] ?? ''));
        $trigger = (string) ($data['trigger_type'] ?? 'before_expiry');
        if (!in_array($trigger, ['before_expiry', 'after_expiry', 'never_subscribed'], true)) {
            throw new RuntimeException('Tipo de gatilho inválido.');
        }
        $days = (int) ($data['days_offset'] ?? ($trigger === 'never_subscribed' ? 0 : 3));
        if ($trigger === 'never_subscribed') {
            if ($days < 0 || $days > 365) {
                throw new RuntimeException('Informe entre 0 e 365 dias após o cadastro.');
            }
        } elseif ($days < 1 || $days > 365) {
            throw new RuntimeException('Informe entre 1 e 365 dias.');
        }
        $daysMaxRaw = $data['days_max'] ?? null;
        $daysMax = null;
        if (in_array($trigger, ['after_expiry', 'never_subscribed'], true) && $daysMaxRaw !== null && $daysMaxRaw !== '' && (int) $daysMaxRaw > 0) {
            $daysMax = min(365, (int) $daysMaxRaw);
            if ($daysMax < $days) {
                throw new RuntimeException('O limite máximo de dias deve ser maior ou igual ao mínimo.');
            }
        }
        $enabled = !empty($data['enabled']) ? 1 : 0;
        $sendEmail = !empty($data['send_email']) ? 1 : 0;
        $showPopup = !empty($data['show_popup']) ? 1 : 0;
        if ($sendEmail === 0 && $showPopup === 0) {
            throw new RuntimeException('Marque pelo menos um canal: E-mail ou Pop-up no aplicativo.');
        }

        $titulo = trim((string) ($data['titulo'] ?? ''));
        $conteudo = trim((string) ($data['conteudo'] ?? ''));
        if (mb_strlen($name) < 2) {
            if ($trigger === 'before_expiry') {
                $name = "Aviso: {$days} dia(s) antes de vencer";
            } elseif ($trigger === 'never_subscribed') {
                $name = $daysMax !== null
                    ? "Nunca assinaram: {$days} a {$daysMax} dias de cadastro"
                    : ($days > 0 ? "Nunca assinaram: {$days}+ dias de cadastro" : 'Nunca assinaram: Todos sem plano');
            } else {
                $name = $daysMax !== null ? "Retorno: Vencido de {$days} a {$daysMax} dias" : "Retorno: Vencido há {$days} dia(s)";
            }
        }
        if (mb_strlen($titulo) < 3) {
            throw new RuntimeException('O título/assunto precisa ter pelo menos 3 caracteres.');
        }
        if (mb_strlen($conteudo) < 5) {
            throw new RuntimeException('A mensagem precisa ter pelo menos 5 caracteres.');
        }

        $couponEnabled = !empty($data['coupon_enabled']) ? 1 : 0;
        $couponPct = null;
        $couponCodigo = null;
        $couponValidDays = null;

        if ($couponEnabled === 1) {
            $pct = (float) ($data['coupon_percentual'] ?? 0);
            if ($pct < 1 || $pct > 95) {
                throw new RuntimeException('A porcentagem do cupom deve ser entre 1% e 95%.');
            }
            $rawCode = trim((string) ($data['coupon_codigo'] ?? ''));
            $code = $rawCode !== '' ? CupomService::normalizeCodigo($rawCode) : ('VOLTA' . (int) round($pct));
            if (!preg_match('/^[A-Z0-9\-]{3,40}$/', $code)) {
                throw new RuntimeException('Código do cupom inválido (3 a 40 letras, números ou hífen).');
            }
            $vd = (int) ($data['coupon_valid_days'] ?? 0);
            $couponPct = $pct;
            $couponCodigo = $code;
            $couponValidDays = $vd > 0 ? min(365, $vd) : null;
        }

        return [
            'name' => mb_strimwidth($name, 0, 140),
            'trigger_type' => $trigger,
            'days_offset' => $days,
            'days_max' => $daysMax,
            'enabled' => $enabled,
            'send_email' => $sendEmail,
            'show_popup' => $showPopup,
            'titulo' => mb_strimwidth($titulo, 0, 255),
            'conteudo' => $conteudo,
            'coupon_enabled' => $couponEnabled,
            'coupon_percentual' => $couponPct,
            'coupon_codigo' => $couponCodigo,
            'coupon_valid_days' => $couponValidDays,
        ];
    }

    /** @param array<string,mixed> $row */
    private function toPublicRule(array $row, int $pendingNow): array
    {
        return [
            'id' => (int) $row['id'],
            'name' => (string) $row['name'],
            'trigger_type' => (string) $row['trigger_type'],
            'days_offset' => (int) $row['days_offset'],
            'days_max' => ($row['days_max'] ?? null) !== null ? (int) $row['days_max'] : null,
            'enabled' => ((int) $row['enabled']) === 1,
            'send_email' => ((int) $row['send_email']) === 1,
            'show_popup' => ((int) $row['show_popup']) === 1,
            'titulo' => (string) $row['titulo'],
            'conteudo' => (string) $row['conteudo'],
            'coupon_enabled' => ((int) $row['coupon_enabled']) === 1,
            'coupon_percentual' => $row['coupon_percentual'] !== null ? (float) $row['coupon_percentual'] : null,
            'coupon_codigo' => $row['coupon_codigo'] ?? null,
            'coupon_valid_days' => $row['coupon_valid_days'] !== null ? (int) $row['coupon_valid_days'] : null,
            'last_run_at' => $row['last_run_at'] ?? null,
            'total_sent' => (int) ($row['total_sent'] ?? 0),
            'pending_now' => $pendingNow,
        ];
    }

    /**
     * @param array<string,mixed> $user
     * @param array{codigo:string, percentual:float, valido_ate:?string}|null $couponInfo
     */
    private function applyPlaceholders(string $text, array $user, ?array $couponInfo): string
    {
        $fullName = trim((string) ($user['name'] ?? ''));
        $firstName = $fullName !== '' ? (explode(' ', $fullName)[0] ?? $fullName) : 'cliente';
        $expiryLabel = 'em breve';
        $diasRestantes = 'poucos dias';
        $diasVencido = 'alguns dias';
        $diasCadastro = 'alguns dias';

        if (!empty($user['created_at'])) {
            $cTs = strtotime((string) $user['created_at']);
            if ($cTs !== false) {
                $dCad = max(0, (int) floor(max(0, time() - $cTs) / 86400));
                $diasCadastro = $dCad === 0 ? 'hoje' : ($dCad === 1 ? '1 dia' : "{$dCad} dias");
            }
        }

        if (!empty($user['access_expires_at'])) {
            $ts = strtotime((string) $user['access_expires_at']);
            if ($ts !== false) {
                $expiryLabel = date('d/m/Y', $ts);
                $diffSec = $ts - time();
                if ($diffSec >= 0) {
                    $d = max(1, (int) ceil($diffSec / 86400));
                    $diasRestantes = $d === 1 ? '1 dia' : "{$d} dias";
                } else {
                    $d = max(1, (int) floor(abs($diffSec) / 86400));
                    $diasVencido = $d === 1 ? '1 dia' : "{$d} dias";
                }
            }
        }

        $cupomCodigo = $couponInfo['codigo'] ?? '';
        $cupomPct = $couponInfo !== null ? $this->formatPercent((float) $couponInfo['percentual']) . '%' : '';
        $planPrices = $couponInfo !== null
            ? CouponPricingHelper::activePlanPrices((float) $couponInfo['percentual'], isset($couponInfo['id']) ? (int) $couponInfo['id'] : null)
            : [];
        $pp = CouponPricingHelper::primaryPlaceholders($planPrices);

        return str_replace(
            [
                '{{nome}}', '{{Nome}}',
                '{{cupom}}', '{{Cupom}}',
                '{{desconto}}', '{{Desconto}}',
                '{{data_vencimento}}', '{{dias_restantes}}', '{{dias_vencido}}', '{{dias_cadastro}}',
                '{{plano_nome}}', '{{valor_original}}', '{{preco_original}}',
                '{{valor_com_desconto}}', '{{preco_desconto}}', '{{economia}}',
            ],
            [
                $firstName, $firstName,
                $cupomCodigo, $cupomCodigo,
                $cupomPct, $cupomPct,
                $expiryLabel, $diasRestantes, $diasVencido, $diasCadastro,
                $pp['plano_nome'], $pp['valor_original'], $pp['valor_original'],
                $pp['valor_com_desconto'], $pp['valor_com_desconto'], $pp['economia'],
            ],
            $text
        );
    }

    private function formatPercent(float $pct): string
    {
        return rtrim(rtrim(number_format($pct, 2, ',', ''), '0'), ',');
    }

    private function resolveAppUrl(): string
    {
        $app = Application::instance();
        $url = trim((string) ($app->env('FRONTEND_URL', '') ?? ''));
        if ($url === '') {
            $url = trim((string) ($app->env('APP_URL', 'https://alisson-projetos.fun') ?? 'https://alisson-projetos.fun'));
        }
        return rtrim($url, '/');
    }

    /** @param array{codigo:string, percentual:float, valido_ate:?string}|null $couponInfo */
    private function buildPlainText(string $name, string $content, ?array $couponInfo, string $appUrl): string
    {
        $firstName = trim(explode(' ', trim($name))[0] ?? '');
        $lines = [
            $firstName !== '' ? "Olá, {$firstName}!" : 'Olá!',
            '',
            $content,
        ];
        if ($couponInfo !== null) {
            $pct = $this->formatPercent((float) $couponInfo['percentual']);
            $link = $appUrl . '/?cupom=' . rawurlencode($couponInfo['codigo']);
            $planPrices = CouponPricingHelper::activePlanPrices((float) $couponInfo['percentual'], isset($couponInfo['id']) ? (int) $couponInfo['id'] : null);
            $lines[] = '';
            $lines[] = "🎁 CUPOM EXCLUSIVO DE DESCONTO: {$couponInfo['codigo']} ({$pct}% OFF)";
            foreach (CouponPricingHelper::buildPlainTextLines($planPrices, (string) $couponInfo['codigo']) as $pl) {
                $lines[] = $pl;
            }
            $lines[] = "Acesse para contratar/renovar com desconto: {$link}";
        } else {
            $lines[] = '';
            $lines[] = "Acesse o sistema: {$appUrl}";
        }
        return implode("\n", $lines);
    }

    /** @param array{codigo:string, percentual:float, valido_ate:?string}|null $couponInfo */
    private function buildHtmlTemplate(string $name, string $title, string $content, ?array $couponInfo, string $appUrl): string
    {
        $firstName = trim(explode(' ', trim($name))[0] ?? '');
        $safeName = htmlspecialchars($firstName !== '' ? $firstName : 'Cliente', ENT_QUOTES, 'UTF-8');
        $safeTitle = htmlspecialchars($title, ENT_QUOTES, 'UTF-8');
        $formattedContent = nl2br(htmlspecialchars($content, ENT_QUOTES, 'UTF-8'));

        if ($couponInfo !== null) {
            $safeCode = htmlspecialchars($couponInfo['codigo'], ENT_QUOTES, 'UTF-8');
            $pctLabel = $this->formatPercent((float) $couponInfo['percentual']);
            $ctaUrl = htmlspecialchars($appUrl . '/?cupom=' . rawurlencode($couponInfo['codigo']), ENT_QUOTES, 'UTF-8');
            $planPrices = CouponPricingHelper::activePlanPrices((float) $couponInfo['percentual'], isset($couponInfo['id']) ? (int) $couponInfo['id'] : null);
            $priceTableHtml = CouponPricingHelper::buildHtmlBlock($planPrices, (string) $couponInfo['codigo']);
            $validHtml = '';
            if (!empty($couponInfo['valido_ate'])) {
                $ts = strtotime((string) $couponInfo['valido_ate']);
                if ($ts !== false) {
                    $validHtml = '<div style="font-size: 12px; color: #4a5568; margin-top: 6px;">Válido até <strong>' . date('d/m/Y', $ts) . '</strong></div>';
                }
            }
            $ctaBlock = <<<HTML
            <div style="margin: 24px 0; padding: 20px; background: linear-gradient(135deg, #ebf8ff 0%, #f0fff4 100%); border: 2px dashed #2b6cb0; border-radius: 12px; text-align: center;">
                <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 1.5px; color: #2b6cb0; font-weight: bold;">Cupom Especial de Desconto</div>
                <div style="font-size: 32px; font-weight: 800; letter-spacing: 4px; color: #1a202c; margin: 10px 0; font-family: monospace;">{$safeCode}</div>
                <div style="display: inline-block; background-color: #2f855a; color: #ffffff; font-size: 15px; font-weight: bold; padding: 5px 14px; border-radius: 999px;">{$pctLabel}% DE DESCONTO</div>
                {$validHtml}
                {$priceTableHtml}
                <div style="margin-top: 18px;">
                    <a href="{$ctaUrl}" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 12px 26px; border-radius: 8px;">Contratar / Renovar com Desconto</a>
                </div>
            </div>
HTML;
        } else {
            $safeUrl = htmlspecialchars($appUrl, ENT_QUOTES, 'UTF-8');
            $ctaBlock = <<<HTML
            <div style="margin: 24px 0; text-align: center;">
                <a href="{$safeUrl}" style="display: inline-block; background-color: #1e3c72; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 14px; padding: 11px 22px; border-radius: 8px;">Acessar Alisson Projetos</a>
            </div>
HTML;
        }

        return <<<HTML
<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>{$safeTitle}</title></head>
<body style="font-family: Arial, sans-serif; background-color: #f4f6f9; margin: 0; padding: 20px; color: #333;">
    <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 10px; border: 1px solid #e1e8ed; overflow: hidden;">
        <div style="background-color: #1e3c72; padding: 24px; text-align: center;">
            <h1 style="color: #ffffff; margin: 0; font-size: 20px;">Alisson Projetos</h1>
        </div>
        <div style="padding: 24px; line-height: 1.6;">
            <p style="font-size: 16px; font-weight: bold; margin-top: 0;">Olá, {$safeName}!</p>
            <h2 style="font-size: 18px; color: #1e3c72; margin-top: 16px; margin-bottom: 12px; border-bottom: 2px solid #f4f6f9; padding-bottom: 8px;">{$safeTitle}</h2>
            <p style="font-size: 15px; color: #4a5568;">{$formattedContent}</p>
            {$ctaBlock}
        </div>
        <div style="background-color: #f7fafc; padding: 14px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #a0aec0;">
            © 2026 Alisson Projetos. Todos os direitos reservados.
        </div>
    </div>
</body>
</html>
HTML;
    }
}
