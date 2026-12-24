<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Application;
use App\Core\Request;
use App\Core\Response;
use App\Services\CupomService;
use App\Services\UserDispatchLogService;
use App\Services\WebPushService;
use App\Support\CouponPricingHelper;
use App\Support\Db;
use App\Support\Mailer;
use Throwable;

final class ComunicadoController
{
    /** Garante que colunas/tabelas novas existam mesmo antes de rodar migrate.php. */
    private function ensureSchema(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;
        try {
            $pdo = Db::connection();
            $col = $pdo->query("SHOW COLUMNS FROM comunicados LIKE 'audience_type'");
            if ($col && $col->fetch() === false) {
                $pdo->exec("ALTER TABLE comunicados
                    ADD COLUMN audience_type VARCHAR(30) NOT NULL DEFAULT 'all' AFTER conteudo,
                    ADD COLUMN show_popup TINYINT(1) NOT NULL DEFAULT 1 AFTER audience_type,
                    ADD COLUMN send_email TINYINT(1) NOT NULL DEFAULT 1 AFTER show_popup,
                    ADD COLUMN cupom_codigo VARCHAR(40) NULL AFTER send_email,
                    ADD COLUMN cupom_percentual DECIMAL(5, 2) NULL AFTER cupom_codigo,
                    ADD COLUMN cupom_valido_ate DATE NULL AFTER cupom_percentual,
                    ADD COLUMN target_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER cupom_valido_ate");
            }
            $pdo->exec("CREATE TABLE IF NOT EXISTS comunicado_targets (
                comunicado_id BIGINT UNSIGNED NOT NULL,
                user_id BIGINT UNSIGNED NOT NULL,
                PRIMARY KEY (comunicado_id, user_id),
                KEY idx_comunicado_targets_user (user_id),
                CONSTRAINT fk_comunicado_targets_comunicado FOREIGN KEY (comunicado_id) REFERENCES comunicados(id) ON DELETE CASCADE ON UPDATE CASCADE,
                CONSTRAINT fk_comunicado_targets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $colPopup = $pdo->query("SHOW COLUMNS FROM users LIKE 'last_popup_comunicado_id'");
            if ($colPopup && $colPopup->fetch() === false) {
                $pdo->exec("ALTER TABLE users ADD COLUMN last_popup_comunicado_id BIGINT UNSIGNED NOT NULL DEFAULT 0");
            }
        } catch (Throwable) {
            // ignora — banco pode ja estar atualizado ou em bootstrap
        }
    }

    /** Lista todos os comunicados (admin only) */
    public function index(Request $request): Response
    {
        $this->ensureSchema();
        $pdo = Db::connection();
        $sql = "
            SELECT
                c.*,
                COALESCE(COUNT(cv.user_id), 0) AS total_views
            FROM comunicados c
            LEFT JOIN comunicado_views cv ON cv.comunicado_id = c.id
            GROUP BY c.id
            ORDER BY c.created_at DESC
        ";
        $rows = $pdo->query($sql)->fetchAll();
        $data = array_map(static function (array $row): array {
            $row['id'] = (int) $row['id'];
            $row['total_views'] = (int) ($row['total_views'] ?? 0);
            $row['show_popup'] = ((int) ($row['show_popup'] ?? 1)) === 1;
            $row['send_email'] = ((int) ($row['send_email'] ?? 1)) === 1;
            $row['audience_type'] = (string) ($row['audience_type'] ?? 'all');
            $row['target_count'] = (int) ($row['target_count'] ?? 0);
            $row['cupom_percentual'] = $row['cupom_percentual'] !== null ? (float) $row['cupom_percentual'] : null;
            return $row;
        }, $rows);

        return Response::json(['data' => $data]);
    }

    /** Contadores exatos de audiencia para o painel de disparo (admin only). */
    public function audienceCounts(Request $request): Response
    {
        $this->ensureSchema();
        $expiringDays = max(1, min(90, (int) ($request->query['expiring_days'] ?? 3)));
        $expiredMinDays = max(0, min(365, (int) ($request->query['expired_min_days'] ?? 1)));
        $expiredMaxDays = max(0, min(365, (int) ($request->query['expired_max_days'] ?? 10)));
        $excludeInvalid = ((string) ($request->query['exclude_invalid'] ?? '1')) !== '0';

        $pdo = Db::connection();
        $invalidFilter = $this->invalidEmailSqlClause($pdo, $excludeInvalid);
        $expiredRangeSql = $this->expiredRangeSqlClause($expiredMinDays, $expiredMaxDays);

        $all = (int) $pdo->query("
            SELECT COUNT(*) FROM users u
            WHERE u.role = 'user' AND u.status <> 'blocked' {$invalidFilter}
        ")->fetchColumn();

        $expired = (int) $pdo->query("
            SELECT COUNT(*) FROM users u
            WHERE u.role = 'user'
              AND u.status = 'active'
              AND u.access_expires_at IS NOT NULL
              AND {$expiredRangeSql}
              {$invalidFilter}
        ")->fetchColumn();

        $expiredAll = (int) $pdo->query("
            SELECT COUNT(*) FROM users u
            WHERE u.role = 'user'
              AND u.status = 'active'
              AND u.access_expires_at IS NOT NULL
              AND u.access_expires_at <= NOW()
              {$invalidFilter}
        ")->fetchColumn();

        $expiringSoon = (int) $pdo->query("
            SELECT COUNT(*) FROM users u
            WHERE u.role = 'user'
              AND u.status = 'active'
              AND u.access_expires_at IS NOT NULL
              AND u.access_expires_at > NOW()
              AND u.access_expires_at <= DATE_ADD(NOW(), INTERVAL {$expiringDays} DAY)
              {$invalidFilter}
        ")->fetchColumn();

        UserDispatchLogService::ensureTable();
        $neverBought = (int) $pdo->query("
            SELECT COUNT(*) FROM users u
            WHERE u.role = 'user'
              AND u.status = 'pending_payment'
              AND NOT EXISTS (
                SELECT 1 FROM pagamentos pg
                WHERE pg.user_id = u.id AND pg.status = 'aprovado'
              )
              AND (
                SELECT COUNT(*) FROM user_dispatch_logs udl
                WHERE udl.user_id = u.id AND udl.sent_email = 1
              ) < 2
              {$invalidFilter}
        ")->fetchColumn();

        $expiredOrPending = (int) $pdo->query("
            SELECT COUNT(*) FROM users u
            WHERE u.role = 'user'
              AND u.status <> 'blocked'
              AND (
                u.status = 'pending_payment'
                OR (u.status = 'active' AND u.access_expires_at IS NOT NULL AND u.access_expires_at <= NOW())
              )
              {$invalidFilter}
        ")->fetchColumn();

        $invalidEmailsCount = 0;
        try {
            $invalidEmailsCount = (int) $pdo->query("
                SELECT COUNT(*) FROM email_bounces eb
                JOIN users u ON u.id = eb.user_id
                WHERE eb.ignored = 0
            ")->fetchColumn();
        } catch (Throwable) {
            $invalidEmailsCount = 0;
        }

        return Response::json([
            'data' => [
                'all' => $all,
                'expired' => $expired,
                'expired_all' => $expiredAll,
                'expiring_soon' => $expiringSoon,
                'never_bought' => $neverBought,
                'expired_or_pending' => $expiredOrPending,
                'expiring_days' => $expiringDays,
                'expired_min_days' => $expiredMinDays,
                'expired_max_days' => $expiredMaxDays,
                'invalid_emails_count' => $invalidEmailsCount,
            ],
        ]);
    }

    /** Cria novo comunicado e dispara via e-mail e/ou pop-up no app (admin only) */
    public function store(Request $request): Response
    {
        @set_time_limit(300);
        $this->ensureSchema();

        $titulo = trim((string) $request->input('titulo', ''));
        $conteudo = trim((string) $request->input('conteudo', ''));

        // Compatibilidade: aceita novo `audience_type` ou legado `send_email_to`
        $rawAudience = (string) ($request->input('audience_type') ?? $request->input('send_email_to', 'all'));
        $allowedAudiences = ['all', 'expired', 'expiring_soon', 'never_bought', 'expired_or_pending', 'selected'];
        $audienceType = in_array($rawAudience, $allowedAudiences, true) ? $rawAudience : 'all';

        $expiringDays = max(1, min(90, (int) ($request->input('expiring_days') ?? 3)));
        $expiredMinDays = max(0, min(365, (int) ($request->input('expired_min_days') ?? 1)));
        $expiredMaxDays = max(0, min(365, (int) ($request->input('expired_max_days') ?? 10)));
        $sendEmail = $request->input('send_email') === null ? true : (bool) $request->input('send_email');
        $showPopup = $request->input('show_popup') === null ? true : (bool) $request->input('show_popup');
        $excludeInvalid = $request->input('exclude_invalid_emails') === null ? true : (bool) $request->input('exclude_invalid_emails');

        $filteredEmails = $request->input('emails');
        if (!is_array($filteredEmails)) {
            $filteredEmails = [];
        }
        $filteredEmails = array_values(array_unique(array_filter(array_map(
            static fn ($e): string => strtolower(trim((string) $e)),
            $filteredEmails
        ))));

        if (mb_strlen($titulo) < 3) {
            return Response::json(['error' => 'O título precisa ter pelo menos 3 caracteres.'], 422);
        }
        if (mb_strlen($conteudo) < 5) {
            return Response::json(['error' => 'O conteúdo da mensagem precisa ter pelo menos 5 caracteres.'], 422);
        }
        if (!$sendEmail && !$showPopup) {
            return Response::json(['error' => 'Selecione pelo menos um canal de envio: E-mail ou Pop-up no aplicativo.'], 422);
        }
        if ($audienceType === 'selected' && $filteredEmails === []) {
            return Response::json(['error' => 'Selecione pelo menos 1 cliente para enviar o comunicado.'], 422);
        }

        // Resolucao do cupom de desconto (opcional)
        $couponInfo = $this->resolveCouponForDispatch($request);
        if ($couponInfo instanceof Response) {
            return $couponInfo;
        }

        $pdo = Db::connection();
        $users = $this->fetchTargetUsers($pdo, $audienceType, $expiringDays, $expiredMinDays, $expiredMaxDays, $filteredEmails, $excludeInvalid);

        if ($users === [] && $audienceType !== 'all') {
            return Response::json([
                'error' => 'Nenhum cliente encontrado para o público selecionado com os critérios atuais.',
            ], 422);
        }

        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare('
                INSERT INTO comunicados
                    (titulo, conteudo, audience_type, show_popup, send_email, cupom_codigo, cupom_percentual, cupom_valido_ate, target_count)
                VALUES
                    (:titulo, :conteudo, :audience_type, :show_popup, :send_email, :cupom_codigo, :cupom_percentual, :cupom_valido_ate, :target_count)
            ');
            $stmt->execute([
                'titulo' => $titulo,
                'conteudo' => $conteudo,
                'audience_type' => $audienceType,
                'show_popup' => $showPopup ? 1 : 0,
                'send_email' => $sendEmail ? 1 : 0,
                'cupom_codigo' => $couponInfo['codigo'] ?? null,
                'cupom_percentual' => $couponInfo['percentual'] ?? null,
                'cupom_valido_ate' => $couponInfo['valido_ate'] ?? null,
                'target_count' => count($users),
            ]);
            $id = (int) $pdo->lastInsertId();

            // Se for segmentado e exibir pop-up, grava os alvos exatos para que
            // apenas os clientes do publico escolhido vejam o pop-up no aplicativo.
            if ($showPopup && $audienceType !== 'all' && $users !== []) {
                $stmtTarget = $pdo->prepare(
                    'INSERT IGNORE INTO comunicado_targets (comunicado_id, user_id) VALUES (:cid, :uid)'
                );
                foreach ($users as $u) {
                    $stmtTarget->execute(['cid' => $id, 'uid' => (int) $u['id']]);
                }
            }

            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            return Response::json(['error' => 'Falha ao salvar comunicado: ' . $e->getMessage()], 500);
        }

        $appUrl = $this->resolveAppUrl();

        // Envio de e-mails (somente se canal E-mail estiver ativo)
        $sentCount = 0;
        $failedCount = 0;
        $targetEmails = [];

        $logSource = ($audienceType === 'all' && $couponInfo === null) ? 'comunicado' : 'campanha';

        foreach ($users as $user) {
            $email = trim((string) ($user['email'] ?? ''));
            if ($email === '') {
                continue;
            }
            $targetEmails[] = $email;

            $didSendEmail = false;
            if ($sendEmail) {
                $personalizedTitle = $this->applyPlaceholders($titulo, $user, $couponInfo);
                $personalizedContent = $this->applyPlaceholders($conteudo, $user, $couponInfo);

                try {
                    Mailer::send($email, $personalizedTitle, [
                        'body' => $this->buildPlainText($user['name'] ?? '', $personalizedContent, $couponInfo, $appUrl),
                        'html' => $this->buildHtmlTemplate($user['name'] ?? '', $personalizedTitle, $personalizedContent, $couponInfo, $appUrl),
                    ]);
                    $sentCount++;
                    $didSendEmail = true;
                } catch (Throwable $e) {
                    $failedCount++;
                    $this->recordImmediateSmtpBounce($pdo, (int) $user['id'], $email, $e->getMessage());
                }
            }

            UserDispatchLogService::record(
                (int) $user['id'],
                $logSource,
                $titulo,
                $didSendEmail,
                $showPopup,
                $couponInfo['codigo'] ?? null,
                $couponInfo !== null ? (float) $couponInfo['percentual'] : null,
                $id,
                null
            );
        }

        // Notificacao push (somente se canal Pop-up no aplicativo estiver ativo)
        $pushStats = ['sent' => 0, 'failed' => 0, 'total' => 0];
        if ($showPopup) {
            try {
                $pushBody = $couponInfo !== null
                    ? sprintf('Cupom %s (%s%% OFF) — %s', $couponInfo['codigo'], $this->formatPercent($couponInfo['percentual']), mb_strimwidth($conteudo, 0, 110, '…'))
                    : mb_strimwidth($conteudo, 0, 140, '…');

                $pushEmails = $audienceType === 'all' ? null : $targetEmails;
                $pushStats = (new WebPushService())->sendToUsers([
                    'title' => $titulo,
                    'body' => $pushBody,
                    'data' => [
                        'tipo' => 'comunicado',
                        'url' => $couponInfo !== null ? '/?cupom=' . rawurlencode($couponInfo['codigo']) : '/?comunicado=' . $id,
                        'comunicado_id' => $id,
                        'titulo' => $titulo,
                        'conteudo' => $conteudo,
                        'cupom_codigo' => $couponInfo['codigo'] ?? null,
                        'cupom_percentual' => $couponInfo['percentual'] ?? null,
                        'cupom_valido_ate' => $couponInfo['valido_ate'] ?? null,
                    ],
                ], $pushEmails);
            } catch (Throwable) {
                // ignora — o comunicado ja foi salvo
            }
        }

        $comunicado = $pdo->query("SELECT *, 0 as total_views FROM comunicados WHERE id = {$id}")->fetch();
        if (is_array($comunicado)) {
            $comunicado['id'] = (int) $comunicado['id'];
            $comunicado['total_views'] = 0;
            $comunicado['show_popup'] = ((int) ($comunicado['show_popup'] ?? 1)) === 1;
            $comunicado['send_email'] = ((int) ($comunicado['send_email'] ?? 1)) === 1;
            $comunicado['target_count'] = (int) ($comunicado['target_count'] ?? 0);
            $comunicado['cupom_percentual'] = $comunicado['cupom_percentual'] !== null ? (float) $comunicado['cupom_percentual'] : null;
        }

        return Response::json([
            'data' => $comunicado,
            'target_count' => count($users),
            'coupon' => $couponInfo,
            'email_stats' => [
                'sent' => $sentCount,
                'failed' => $failedCount,
            ],
            'push_stats' => $pushStats,
        ]);
    }

    /**
     * Retorna APENAS o comunicado mais recente ainda nao exibido em pop-up para o usuario
     * (evita empilhar varios pop-ups se o cliente ficou dias sem entrar), junto do contador
     * total de nao lidos para a aba Notificacoes do cliente.
     */
    public function getPending(Request $request): Response
    {
        $this->ensureSchema();
        $userId = (int) $request->attribute('user_id', 0);
        if ($userId === 0) {
            return Response::json(['data' => null, 'unread_count' => 0]);
        }

        $pdo = Db::connection();
        $userRow = $pdo->prepare('SELECT id, name, email, access_expires_at, created_at, COALESCE(last_popup_comunicado_id, 0) AS last_popup_comunicado_id FROM users WHERE id = :id LIMIT 1');
        $userRow->execute(['id' => $userId]);
        $u = $userRow->fetch() ?: ['name' => '', 'access_expires_at' => null, 'created_at' => null, 'last_popup_comunicado_id' => 0];
        $lastPopupId = (int) ($u['last_popup_comunicado_id'] ?? 0);

        // Total de comunicados nao lidos na aba Notificacoes deste cliente
        $unreadStmt = $pdo->prepare("
            SELECT COUNT(*)
            FROM comunicados c
            LEFT JOIN comunicado_views cv
              ON cv.comunicado_id = c.id AND cv.user_id = :uid_v
            LEFT JOIN comunicado_targets ct
              ON ct.comunicado_id = c.id AND ct.user_id = :uid_t
            WHERE cv.user_id IS NULL
              AND (
                ct.user_id IS NOT NULL
                OR (COALESCE(c.audience_type, 'all') = 'all' AND c.created_at >= COALESCE(DATE_SUB(:user_created, INTERVAL 1 DAY), DATE_SUB(NOW(), INTERVAL 90 DAY)))
              )
        ");
        $unreadStmt->execute([
            'uid_v' => $userId,
            'uid_t' => $userId,
            'user_created' => $u['created_at'] ?? null,
        ]);
        $unreadCount = (int) $unreadStmt->fetchColumn();

        // Apenas o MAIS RECENTE com id > last_popup_comunicado_id (nunca mostra 5 pop-ups em sequencia)
        $sql = "
            SELECT c.*
            FROM comunicados c
            LEFT JOIN comunicado_views cv
              ON cv.comunicado_id = c.id AND cv.user_id = :user_id_view
            LEFT JOIN comunicado_targets ct
              ON ct.comunicado_id = c.id AND ct.user_id = :user_id_target
            WHERE cv.user_id IS NULL
              AND c.id > :last_popup_id
              AND COALESCE(c.show_popup, 1) = 1
              AND (
                ct.user_id IS NOT NULL
                OR (COALESCE(c.audience_type, 'all') = 'all' AND c.created_at >= COALESCE(DATE_SUB(:user_created, INTERVAL 1 DAY), DATE_SUB(NOW(), INTERVAL 90 DAY)))
              )
            ORDER BY c.id DESC
            LIMIT 1
        ";
        $stmt = $pdo->prepare($sql);
        $stmt->execute([
            'user_id_view' => $userId,
            'user_id_target' => $userId,
            'last_popup_id' => $lastPopupId,
            'user_created' => $u['created_at'] ?? null,
        ]);
        $row = $stmt->fetch();

        if ($row === false) {
            return Response::json(['data' => null, 'unread_count' => $unreadCount]);
        }

        $couponInfo = !empty($row['cupom_codigo']) ? [
            'codigo' => (string) $row['cupom_codigo'],
            'percentual' => (float) ($row['cupom_percentual'] ?? 0),
            'valido_ate' => $row['cupom_valido_ate'] ?? null,
        ] : null;
        $planPrices = $couponInfo !== null
            ? CouponPricingHelper::activePlanPricesForCode($couponInfo['codigo'], $couponInfo['percentual'])
            : [];

        $row['id'] = (int) $row['id'];
        $row['titulo'] = $this->applyPlaceholders((string) $row['titulo'], $u, $couponInfo, $planPrices);
        $row['conteudo'] = $this->applyPlaceholders((string) $row['conteudo'], $u, $couponInfo, $planPrices);
        $row['show_popup'] = ((int) ($row['show_popup'] ?? 1)) === 1;
        $row['send_email'] = ((int) ($row['send_email'] ?? 1)) === 1;
        $row['cupom_percentual'] = $row['cupom_percentual'] !== null ? (float) $row['cupom_percentual'] : null;
        $row['cupom_precos'] = $planPrices;

        return Response::json(['data' => $row, 'unread_count' => $unreadCount]);
    }

    /** Lista TODOS os comunicados destinados ao usuario logado (aba Notificacoes do cliente). */
    public function listForUser(Request $request): Response
    {
        $this->ensureSchema();
        $userId = (int) $request->attribute('user_id', 0);
        if ($userId === 0) {
            return Response::json(['data' => [], 'unread_count' => 0]);
        }

        $pdo = Db::connection();
        $userRow = $pdo->prepare('SELECT id, name, email, access_expires_at, created_at FROM users WHERE id = :id LIMIT 1');
        $userRow->execute(['id' => $userId]);
        $u = $userRow->fetch() ?: ['name' => '', 'access_expires_at' => null, 'created_at' => null];

        $stmt = $pdo->prepare("
            SELECT c.*, (cv.user_id IS NOT NULL) AS is_read, cv.created_at AS read_at
            FROM comunicados c
            LEFT JOIN comunicado_views cv
              ON cv.comunicado_id = c.id AND cv.user_id = :uid_v
            LEFT JOIN comunicado_targets ct
              ON ct.comunicado_id = c.id AND ct.user_id = :uid_t
            WHERE (
                ct.user_id IS NOT NULL
                OR (COALESCE(c.audience_type, 'all') = 'all' AND c.created_at >= COALESCE(DATE_SUB(:user_created, INTERVAL 1 DAY), DATE_SUB(NOW(), INTERVAL 90 DAY)))
              )
            ORDER BY c.created_at DESC, c.id DESC
            LIMIT 100
        ");
        $stmt->execute([
            'uid_v' => $userId,
            'uid_t' => $userId,
            'user_created' => $u['created_at'] ?? null,
        ]);
        $rows = $stmt->fetchAll();

        $unreadCount = 0;
        $items = [];
        foreach ($rows as $row) {
            $isRead = ((int) ($row['is_read'] ?? 0)) === 1;
            if (!$isRead) {
                $unreadCount++;
            }
            $couponInfo = !empty($row['cupom_codigo']) ? [
                'codigo' => (string) $row['cupom_codigo'],
                'percentual' => (float) ($row['cupom_percentual'] ?? 0),
                'valido_ate' => $row['cupom_valido_ate'] ?? null,
            ] : null;
            $planPrices = $couponInfo !== null
                ? CouponPricingHelper::activePlanPricesForCode($couponInfo['codigo'], $couponInfo['percentual'])
                : [];

            $items[] = [
                'id' => (int) $row['id'],
                'titulo' => $this->applyPlaceholders((string) $row['titulo'], $u, $couponInfo, $planPrices),
                'conteudo' => $this->applyPlaceholders((string) $row['conteudo'], $u, $couponInfo, $planPrices),
                'audience_type' => (string) ($row['audience_type'] ?? 'all'),
                'show_popup' => ((int) ($row['show_popup'] ?? 1)) === 1,
                'send_email' => ((int) ($row['send_email'] ?? 1)) === 1,
                'cupom_codigo' => $row['cupom_codigo'] ?? null,
                'cupom_percentual' => $row['cupom_percentual'] !== null ? (float) $row['cupom_percentual'] : null,
                'cupom_valido_ate' => $row['cupom_valido_ate'] ?? null,
                'cupom_precos' => $planPrices,
                'created_at' => (string) $row['created_at'],
                'is_read' => $isRead,
                'read_at' => $row['read_at'] ?? null,
            ];
        }

        return Response::json(['data' => $items, 'unread_count' => $unreadCount]);
    }

    /** Marca todos os comunicados do cliente como lidos e encerra pop-ups pendentes antigos. */
    public function markAllAsReadForUser(Request $request): Response
    {
        $this->ensureSchema();
        $userId = (int) $request->attribute('user_id', 0);
        if ($userId === 0) {
            return Response::json(['error' => 'Não autenticado.'], 401);
        }

        $pdo = Db::connection();
        $uRow = $pdo->prepare('SELECT created_at FROM users WHERE id = :id LIMIT 1');
        $uRow->execute(['id' => $userId]);
        $createdAt = ($uRow->fetch() ?: [])['created_at'] ?? null;

        try {
            $pdo->prepare("
                INSERT IGNORE INTO comunicado_views (user_id, comunicado_id)
                SELECT :uid_ins, c.id
                FROM comunicados c
                LEFT JOIN comunicado_targets ct
                  ON ct.comunicado_id = c.id AND ct.user_id = :uid_t
                WHERE ct.user_id IS NOT NULL
                   OR (COALESCE(c.audience_type, 'all') = 'all' AND c.created_at >= COALESCE(DATE_SUB(:user_created, INTERVAL 1 DAY), DATE_SUB(NOW(), INTERVAL 90 DAY)))
            ")->execute([
                'uid_ins' => $userId,
                'uid_t' => $userId,
                'user_created' => $createdAt,
            ]);

            $maxId = (int) $pdo->query('SELECT COALESCE(MAX(id), 0) FROM comunicados')->fetchColumn();
            if ($maxId > 0) {
                $pdo->prepare('UPDATE users SET last_popup_comunicado_id = GREATEST(COALESCE(last_popup_comunicado_id, 0), :max_id) WHERE id = :uid')
                    ->execute(['max_id' => $maxId, 'uid' => $userId]);
            }
        } catch (Throwable) {
            return Response::json(['error' => 'Falha ao marcar comunicados como lidos.'], 500);
        }

        return Response::json(['ok' => true]);
    }

    /** Marca o comunicado como lido pelo usuario logado (auth user) */
    public function markAsRead(Request $request): Response
    {
        $this->ensureSchema();
        $userId = (int) $request->attribute('user_id', 0);
        $comunicadoId = (int) ($request->param('id') ?? 0);

        if ($userId === 0 || $comunicadoId === 0) {
            return Response::json(['error' => 'Parâmetros inválidos.'], 400);
        }

        $dismissOlderPopups = $request->input('dismiss_older_popups') === null
            ? true
            : (bool) $request->input('dismiss_older_popups');

        $pdo = Db::connection();
        try {
            $stmt = $pdo->prepare('INSERT IGNORE INTO comunicado_views (user_id, comunicado_id) VALUES (:user_id, :comunicado_id)');
            $stmt->execute(['user_id' => $userId, 'comunicado_id' => $comunicadoId]);

            if ($dismissOlderPopups) {
                // Ao fechar o pop-up do comunicado mais recente, avanca o cursor de pop-up
                // para que comunicados mais antigos NAO fiquem saltando em pop-up na tela
                // (mas continuam disponiveis na aba Notificacoes!).
                $pdo->prepare('UPDATE users SET last_popup_comunicado_id = GREATEST(COALESCE(last_popup_comunicado_id, 0), :cid) WHERE id = :uid')
                    ->execute(['cid' => $comunicadoId, 'uid' => $userId]);
            }
        } catch (Throwable) {
            return Response::json(['error' => 'Falha ao marcar como lido.'], 500);
        }

        return Response::json(['ok' => true]);
    }

    /** Retorna o comunicado publico mais recente (ultimos 7 dias, apenas audience='all' com pop-up). */
    public function latestPublic(Request $request): Response
    {
        $this->ensureSchema();
        $row = Db::connection()->query(
            "SELECT id, titulo, conteudo, cupom_codigo, cupom_percentual, cupom_valido_ate, created_at
             FROM comunicados
             WHERE created_at >= (NOW() - INTERVAL 7 DAY)
               AND COALESCE(show_popup, 1) = 1
               AND COALESCE(audience_type, 'all') = 'all'
             ORDER BY created_at DESC, id DESC
             LIMIT 1"
        )->fetch();

        if (is_array($row)) {
            $row['id'] = (int) $row['id'];
            $row['cupom_percentual'] = $row['cupom_percentual'] !== null ? (float) $row['cupom_percentual'] : null;
            $row['cupom_precos'] = !empty($row['cupom_codigo']) && $row['cupom_percentual'] !== null
                ? CouponPricingHelper::activePlanPricesForCode((string) $row['cupom_codigo'], $row['cupom_percentual'])
                : [];
        }

        return Response::json(['data' => $row !== false ? $row : null]);
    }

    /** Retorna um comunicado especifico por ID (quando clicado via notificacao push). */
    public function showPublic(Request $request): Response
    {
        $this->ensureSchema();
        $id = (int) ($request->param('id') ?? 0);
        if ($id <= 0) {
            return Response::json(['data' => null]);
        }
        $stmt = Db::connection()->prepare(
            'SELECT id, titulo, conteudo, cupom_codigo, cupom_percentual, cupom_valido_ate, created_at
             FROM comunicados WHERE id = :id LIMIT 1'
        );
        $stmt->execute(['id' => $id]);
        $row = $stmt->fetch();

        if (is_array($row)) {
            $row['id'] = (int) $row['id'];
            $row['cupom_percentual'] = $row['cupom_percentual'] !== null ? (float) $row['cupom_percentual'] : null;
            $row['cupom_precos'] = !empty($row['cupom_codigo']) && $row['cupom_percentual'] !== null
                ? CouponPricingHelper::activePlanPricesForCode((string) $row['cupom_codigo'], $row['cupom_percentual'])
                : [];
        }

        return Response::json(['data' => $row !== false ? $row : null]);
    }

    /**
     * Resolve ou cria automaticamente o cupom vinculado ao disparo.
     *
     * @return array{id:int, codigo:string, nome:string, percentual:float, valido_ate:?string}|null|Response
     */
    private function resolveCouponForDispatch(Request $request): array|null|Response
    {
        $mode = strtolower(trim((string) ($request->input('coupon_mode') ?? 'none')));
        if ($mode === '' || $mode === 'none') {
            return null;
        }

        $cupomService = new CupomService();

        if ($mode === 'existing') {
            $couponId = (int) ($request->input('coupon_id') ?? 0);
            $existing = $couponId > 0 ? $cupomService->findRawById($couponId) : null;
            if ($existing === null) {
                return Response::json(['error' => 'Cupom selecionado não foi encontrado.'], 422);
            }
            if ((int) $existing['ativo'] !== 1) {
                return Response::json(['error' => 'O cupom selecionado está inativo. Ative-o ou escolha outro.'], 422);
            }

            return [
                'id' => (int) $existing['id'],
                'codigo' => (string) $existing['codigo'],
                'nome' => (string) $existing['nome'],
                'percentual' => (float) $existing['percentual'],
                'valido_ate' => $existing['valido_ate'] ?? null,
            ];
        }

        if ($mode === 'quick') {
            $percentual = (float) ($request->input('coupon_percentual') ?? 0);
            if ($percentual < 1 || $percentual > 95) {
                return Response::json(['error' => 'A porcentagem de desconto do cupom deve ser entre 1% e 95%.'], 422);
            }

            $pctInt = (int) round($percentual);
            $rawCodigo = trim((string) ($request->input('coupon_codigo') ?? ''));
            $codigo = $rawCodigo !== ''
                ? CupomService::normalizeCodigo($rawCodigo)
                : 'VOLTA' . $pctInt;

            if (!preg_match('/^[A-Z0-9\-]{3,40}$/', $codigo)) {
                return Response::json(['error' => 'Código do cupom inválido (use 3 a 40 letras, números ou hífen).'], 422);
            }

            $validDaysRaw = $request->input('coupon_valid_days');
            $validDays = ($validDaysRaw !== null && $validDaysRaw !== '' && (int) $validDaysRaw > 0)
                ? min(365, (int) $validDaysRaw)
                : null;
            $validoAte = $validDays !== null ? date('Y-m-d', time() + ($validDays * 86400)) : '';

            $nome = trim((string) ($request->input('coupon_nome') ?? ''));
            if ($nome === '') {
                $nome = "Campanha de Retorno ({$this->formatPercent($percentual)}% OFF)";
            }

            $existing = $cupomService->findByCodigo($codigo);
            $payload = [
                'codigo' => $codigo,
                'nome' => $nome,
                'percentual' => $percentual,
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
                'nome' => (string) $saved['nome'],
                'percentual' => (float) $saved['percentual'],
                'valido_ate' => $saved['valido_ate'] ?? null,
            ];
        }

        return null;
    }

    /**
     * Busca os clientes do publico-alvo escolhido.
     *
     * @param array<int,string> $filteredEmails
     * @return array<int,array<string,mixed>>
     */
    private function fetchTargetUsers(\PDO $pdo, string $audienceType, int $expiringDays, int $expiredMinDays, int $expiredMaxDays, array $filteredEmails, bool $excludeInvalid): array
    {
        $invalidFilter = $this->invalidEmailSqlClause($pdo, $excludeInvalid);

        if ($audienceType === 'selected') {
            if ($filteredEmails === []) {
                return [];
            }
            $placeholders = implode(',', array_fill(0, count($filteredEmails), '?'));
            $stmt = $pdo->prepare("
                SELECT u.id, u.email, u.name, u.access_expires_at
                FROM users u
                WHERE u.role = 'user'
                  AND LOWER(TRIM(u.email)) IN ({$placeholders})
                  {$invalidFilter}
            ");
            $stmt->execute($filteredEmails);
            return $stmt->fetchAll();
        }

        if ($audienceType === 'expired') {
            $expiredRangeSql = $this->expiredRangeSqlClause($expiredMinDays, $expiredMaxDays);
            return $pdo->query("
                SELECT u.id, u.email, u.name, u.access_expires_at
                FROM users u
                WHERE u.role = 'user'
                  AND u.status = 'active'
                  AND u.access_expires_at IS NOT NULL
                  AND {$expiredRangeSql}
                  {$invalidFilter}
            ")->fetchAll();
        }

        if ($audienceType === 'expiring_soon') {
            return $pdo->query("
                SELECT u.id, u.email, u.name, u.access_expires_at
                FROM users u
                WHERE u.role = 'user'
                  AND u.status = 'active'
                  AND u.access_expires_at IS NOT NULL
                  AND u.access_expires_at > NOW()
                  AND u.access_expires_at <= DATE_ADD(NOW(), INTERVAL {$expiringDays} DAY)
                  {$invalidFilter}
            ")->fetchAll();
        }

        if ($audienceType === 'never_bought') {
            UserDispatchLogService::ensureTable();
            return $pdo->query("
                SELECT u.id, u.email, u.name, u.access_expires_at
                FROM users u
                WHERE u.role = 'user'
                  AND u.status = 'pending_payment'
                  AND NOT EXISTS (
                    SELECT 1 FROM pagamentos pg
                    WHERE pg.user_id = u.id AND pg.status = 'aprovado'
                  )
                  AND (
                    SELECT COUNT(*) FROM user_dispatch_logs udl
                    WHERE udl.user_id = u.id AND udl.sent_email = 1
                  ) < 2
                  {$invalidFilter}
            ")->fetchAll();
        }

        if ($audienceType === 'expired_or_pending') {
            return $pdo->query("
                SELECT u.id, u.email, u.name, u.access_expires_at
                FROM users u
                WHERE u.role = 'user'
                  AND u.status <> 'blocked'
                  AND (
                    u.status = 'pending_payment'
                    OR (u.status = 'active' AND u.access_expires_at IS NOT NULL AND u.access_expires_at <= NOW())
                  )
                  {$invalidFilter}
            ")->fetchAll();
        }

        // 'all'
        return $pdo->query("
            SELECT u.id, u.email, u.name, u.access_expires_at
            FROM users u
            WHERE u.role = 'user'
              AND u.status <> 'blocked'
              {$invalidFilter}
        ")->fetchAll();
    }

    private function expiredRangeSqlClause(int $minDays, int $maxDays): string
    {
        $parts = [];
        if ($minDays > 0) {
            $parts[] = "u.access_expires_at <= DATE_SUB(NOW(), INTERVAL {$minDays} DAY)";
        } else {
            $parts[] = "u.access_expires_at <= NOW()";
        }
        if ($maxDays > 0) {
            $safeMax = max($minDays, $maxDays);
            $parts[] = "u.access_expires_at >= DATE_SUB(NOW(), INTERVAL {$safeMax} DAY)";
        }
        return implode(' AND ', $parts);
    }

    private function invalidEmailSqlClause(\PDO $pdo, bool $excludeInvalid): string
    {
        if (!$excludeInvalid) {
            return '';
        }
        try {
            $exists = $pdo->query("SHOW TABLES LIKE 'email_bounces'")->fetch();
            if ($exists === false) {
                return '';
            }
            return " AND NOT EXISTS (
                SELECT 1 FROM email_bounces eb
                WHERE eb.ignored = 0
                  AND (eb.user_id = u.id OR LOWER(eb.email) = LOWER(u.email))
            )";
        } catch (Throwable) {
            return '';
        }
    }

    /** Se o proprio SMTP rejeitar o destinatario (550/551/553), registra como bounce imediato. */
    private function recordImmediateSmtpBounce(\PDO $pdo, int $userId, string $email, string $errorMessage): void
    {
        if (!preg_match('/\b(550|551|553|5\.1\.1|5\.1\.2|does not exist|user unknown|recipient rejected)\b/i', $errorMessage, $m)) {
            return;
        }
        try {
            $stmt = $pdo->prepare("
                INSERT INTO email_bounces (user_id, email, bounce_type, reason, smtp_code, source, bounced_at, ignored)
                VALUES (:uid, :email, 'inexistente', :reason, :code, 'smtp_send', NOW(), 0)
                ON DUPLICATE KEY UPDATE
                    user_id = COALESCE(VALUES(user_id), user_id),
                    reason = VALUES(reason),
                    smtp_code = VALUES(smtp_code),
                    bounced_at = NOW(),
                    ignored = 0
            ");
            $stmt->execute([
                'uid' => $userId,
                'email' => strtolower(trim($email)),
                'reason' => mb_strimwidth($errorMessage, 0, 480, '...'),
                'code' => $m[1],
            ]);
        } catch (Throwable) {
            // tabela pode nao existir ainda — ignora
        }
    }

    /**
     * @param array<string,mixed> $user
     * @param array{id?:int, codigo:string, percentual:float, valido_ate:?string}|null $couponInfo
     * @param array<int, array{plano_id:int, nome:string, dias_acesso:int, valor_original:float, percentual:float, valor_final:float, economia:float}> $planPrices
     */
    private function applyPlaceholders(string $text, array $user, ?array $couponInfo, array $planPrices = []): string
    {
        $fullName = trim((string) ($user['name'] ?? ''));
        $firstName = $fullName !== '' ? (explode(' ', $fullName)[0] ?? $fullName) : 'cliente';
        $expiryLabel = 'em breve';
        $diasRestantes = 'poucos dias';
        $diasVencido = 'alguns dias';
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
        if ($planPrices === [] && $couponInfo !== null) {
            $planPrices = CouponPricingHelper::activePlanPrices((float) $couponInfo['percentual'], isset($couponInfo['id']) ? (int) $couponInfo['id'] : null);
        }
        $pp = CouponPricingHelper::primaryPlaceholders($planPrices);

        return str_replace(
            [
                '{{nome}}', '{{Nome}}',
                '{{cupom}}', '{{Cupom}}',
                '{{desconto}}', '{{Desconto}}',
                '{{data_vencimento}}', '{{dias_restantes}}', '{{dias_vencido}}',
                '{{plano_nome}}', '{{valor_original}}', '{{preco_original}}',
                '{{valor_com_desconto}}', '{{preco_desconto}}', '{{economia}}',
            ],
            [
                $firstName, $firstName,
                $cupomCodigo, $cupomCodigo,
                $cupomPct, $cupomPct,
                $expiryLabel, $diasRestantes, $diasVencido,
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

    /**
     * @param array{codigo:string, percentual:float, valido_ate:?string}|null $couponInfo
     */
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
            if (!empty($couponInfo['valido_ate'])) {
                $ts = strtotime((string) $couponInfo['valido_ate']);
                if ($ts !== false) {
                    $lines[] = 'Válido até: ' . date('d/m/Y', $ts);
                }
            }
            $lines[] = "Acesse para contratar/renovar com desconto: {$link}";
        } else {
            $lines[] = '';
            $lines[] = "Acesse o sistema: {$appUrl}";
        }

        return implode("\n", $lines);
    }

    /**
     * @param array{codigo:string, percentual:float, valido_ate:?string}|null $couponInfo
     */
    private function buildHtmlTemplate(string $name, string $title, string $content, ?array $couponInfo, string $appUrl): string
    {
        $firstName = trim(explode(' ', trim($name))[0] ?? '');
        $safeName = htmlspecialchars($firstName !== '' ? $firstName : 'Cliente', ENT_QUOTES, 'UTF-8');
        $safeTitle = htmlspecialchars($title, ENT_QUOTES, 'UTF-8');
        $formattedContent = nl2br(htmlspecialchars($content, ENT_QUOTES, 'UTF-8'));

        $couponBlock = '';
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

            $couponBlock = <<<HTML
            <div style="margin: 24px 0; padding: 20px; background: linear-gradient(135deg, #ebf8ff 0%, #f0fff4 100%); border: 2px dashed #2b6cb0; border-radius: 12px; text-align: center;">
                <div style="font-size: 12px; text-transform: uppercase; letter-spacing: 1.5px; color: #2b6cb0; font-weight: bold;">Cupom Especial de Desconto</div>
                <div style="font-size: 32px; font-weight: 800; letter-spacing: 4px; color: #1a202c; margin: 10px 0; font-family: monospace;">{$safeCode}</div>
                <div style="display: inline-block; background-color: #2f855a; color: #ffffff; font-size: 15px; font-weight: bold; padding: 5px 14px; border-radius: 999px;">{$pctLabel}% DE DESCONTO</div>
                {$validHtml}
                {$priceTableHtml}
                <div style="margin-top: 18px;">
                    <a href="{$ctaUrl}" style="display: inline-block; background-color: #2563eb; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 15px; padding: 12px 26px; border-radius: 8px;">Contratar / Renovar com Desconto</a>
                </div>
                <div style="font-size: 12px; color: #718096; margin-top: 10px;">
                    Na tela de planos, o cupom <strong>{$safeCode}</strong> pode ser aplicado no pagamento por Pix ou Cartão.
                </div>
            </div>
HTML;
        } else {
            $safeUrl = htmlspecialchars($appUrl, ENT_QUOTES, 'UTF-8');
            $couponBlock = <<<HTML
            <div style="margin: 24px 0; text-align: center;">
                <a href="{$safeUrl}" style="display: inline-block; background-color: #1e3c72; color: #ffffff; text-decoration: none; font-weight: bold; font-size: 14px; padding: 11px 22px; border-radius: 8px;">Acessar Alisson Projetos</a>
            </div>
HTML;
        }

        return <<<HTML
<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>{$safeTitle}</title>
</head>
<body style="font-family: Arial, sans-serif; background-color: #f4f6f9; margin: 0; padding: 20px; color: #333;">
    <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 10px; border: 1px solid #e1e8ed; overflow: hidden; box-shadow: 0 4px 10px rgba(0,0,0,0.06);">
        <div style="background-color: #1e3c72; padding: 24px; text-align: center;">
            <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: bold;">Alisson Projetos</h1>
        </div>
        <div style="padding: 24px; line-height: 1.6;">
            <p style="font-size: 16px; font-weight: bold; margin-top: 0;">Olá, {$safeName}!</p>
            <h2 style="font-size: 18px; color: #1e3c72; margin-top: 16px; margin-bottom: 12px; border-bottom: 2px solid #f4f6f9; padding-bottom: 8px;">{$safeTitle}</h2>
            <p style="font-size: 15px; color: #4a5568;">{$formattedContent}</p>
            {$couponBlock}
            <div style="margin-top: 24px; padding: 12px; background-color: #f7fafc; border-left: 4px solid #1e3c72; font-size: 13px; color: #718096; border-radius: 4px;">
                Este é um informativo oficial do sistema Alisson Projetos.
            </div>
        </div>
        <div style="background-color: #f7fafc; padding: 16px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #a0aec0;">
            © 2026 Alisson Projetos. Todos os direitos reservados.
        </div>
    </div>
</body>
</html>
HTML;
    }
}
