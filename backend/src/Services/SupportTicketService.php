<?php

declare(strict_types=1);

namespace App\Services;

use App\Support\Db;
use RuntimeException;
use Throwable;

final class SupportTicketService
{
    public const VALID_CATEGORIES = [
        'ajuda_configuracao' => 'Ajuda com configuração',
        'sugestao' => 'Sugestão',
        'melhoria' => 'Melhoria no sistema',
        'duvida_ferramenta' => 'Dúvida sobre ferramenta',
        'problema_tecnico' => 'Problema técnico / Erro',
        'pagamento_plano' => 'Pagamento / Plano',
        'outro' => 'Outro assunto',
    ];

    public const VALID_STATUSES = ['na_fila', 'em_andamento', 'concluido'];

    public function ensureTables(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;
        try {
            $pdo = Db::connection();
            $pdo->exec("CREATE TABLE IF NOT EXISTS support_tickets (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                user_id BIGINT UNSIGNED NOT NULL,
                categoria VARCHAR(40) NOT NULL DEFAULT 'ajuda_configuracao',
                assunto VARCHAR(180) NOT NULL,
                status ENUM('na_fila', 'em_andamento', 'concluido') NOT NULL DEFAULT 'na_fila',
                unread_for_admin TINYINT(1) NOT NULL DEFAULT 1,
                unread_for_user TINYINT(1) NOT NULL DEFAULT 0,
                last_message_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                closed_at DATETIME NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_support_tickets_user (user_id),
                KEY idx_support_tickets_status_date (status, last_message_at),
                CONSTRAINT fk_support_tickets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

            $pdo->exec("CREATE TABLE IF NOT EXISTS support_ticket_messages (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                ticket_id BIGINT UNSIGNED NOT NULL,
                sender_user_id BIGINT UNSIGNED NOT NULL,
                sender_role ENUM('user', 'admin') NOT NULL,
                message TEXT NOT NULL,
                created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_stm_ticket (ticket_id, id),
                CONSTRAINT fk_stm_ticket FOREIGN KEY (ticket_id) REFERENCES support_tickets(id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        } catch (Throwable) {
        }
    }

    /** Lista chamados do usuario logado (com posicao na fila se estiver em na_fila). */
    public function listForUser(int $userId): array
    {
        $this->ensureTables();
        $pdo = Db::connection();

        $queuePosMap = $this->queuePositions($pdo);

        $stmt = $pdo->prepare("
            SELECT
                t.*,
                (SELECT COUNT(*) FROM support_ticket_messages m WHERE m.ticket_id = t.id) AS messages_count,
                (SELECT m2.message FROM support_ticket_messages m2 WHERE m2.ticket_id = t.id ORDER BY m2.id DESC LIMIT 1) AS last_message_preview,
                (SELECT m3.sender_role FROM support_ticket_messages m3 WHERE m3.ticket_id = t.id ORDER BY m3.id DESC LIMIT 1) AS last_sender_role
            FROM support_tickets t
            WHERE t.user_id = :uid
            ORDER BY FIELD(t.status, 'em_andamento', 'na_fila', 'concluido'), t.last_message_at DESC, t.id DESC
        ");
        $stmt->execute(['uid' => $userId]);
        $rows = $stmt->fetchAll();

        return array_map(fn (array $r): array => $this->formatSummary($r, $queuePosMap), $rows);
    }

    /** Cria novo chamado para o cliente e coloca na fila (status = na_fila). */
    public function createForUser(int $userId, string $categoria, string $assunto, string $mensagem): array
    {
        $this->ensureTables();
        $categoria = trim($categoria);
        if (!array_key_exists($categoria, self::VALID_CATEGORIES)) {
            $categoria = 'ajuda_configuracao';
        }
        $assunto = trim($assunto);
        $mensagem = trim($mensagem);

        if (mb_strlen($assunto) < 3) {
            throw new RuntimeException('Informe um assunto com pelo menos 3 caracteres.');
        }
        if (mb_strlen($mensagem) < 5) {
            throw new RuntimeException('Descreva sua mensagem com pelo menos 5 caracteres.');
        }

        $pdo = Db::connection();
        $pdo->beginTransaction();
        try {
            $stmt = $pdo->prepare("
                INSERT INTO support_tickets
                    (user_id, categoria, assunto, status, unread_for_admin, unread_for_user, last_message_at)
                VALUES
                    (:uid, :categoria, :assunto, 'na_fila', 1, 0, NOW())
            ");
            $stmt->execute([
                'uid' => $userId,
                'categoria' => $categoria,
                'assunto' => mb_strimwidth($assunto, 0, 180),
            ]);
            $ticketId = (int) $pdo->lastInsertId();

            $pdo->prepare("
                INSERT INTO support_ticket_messages (ticket_id, sender_user_id, sender_role, message)
                VALUES (:tid, :uid, 'user', :msg)
            ")->execute([
                'tid' => $ticketId,
                'uid' => $userId,
                'msg' => $mensagem,
            ]);

            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }

        // Notifica o dono/ADM no aplicativo (historico de Notificacoes + sino + alerta + Web Push)
        try {
            $userStmt = $pdo->prepare('SELECT name, email FROM users WHERE id = :id LIMIT 1');
            $userStmt->execute(['id' => $userId]);
            $uRow = $userStmt->fetch();
            $userName = (string) ($uRow['name'] ?? 'Cliente');
            $userEmail = (string) ($uRow['email'] ?? '');
            $catLabel = self::VALID_CATEGORIES[$categoria] ?? $categoria;
            (new NotificacaoService())->criarSuporteNotificacao(
                $ticketId,
                $userId,
                $userName,
                $userEmail,
                $catLabel,
                $assunto,
                false
            );
        } catch (Throwable) {
        }

        return $this->getDetail($ticketId, $userId, false);
    }

    /** Lista TODOS os chamados para o painel do ADM + contadores de fila. */
    public function listAllForAdmin(): array
    {
        $this->ensureTables();
        $pdo = Db::connection();
        $queuePosMap = $this->queuePositions($pdo);

        $rows = $pdo->query("
            SELECT
                t.*,
                u.name AS user_name,
                u.email AS user_email,
                p.nome AS user_plano_nome,
                (SELECT COUNT(*) FROM support_ticket_messages m WHERE m.ticket_id = t.id) AS messages_count,
                (SELECT m2.message FROM support_ticket_messages m2 WHERE m2.ticket_id = t.id ORDER BY m2.id DESC LIMIT 1) AS last_message_preview,
                (SELECT m3.sender_role FROM support_ticket_messages m3 WHERE m3.ticket_id = t.id ORDER BY m3.id DESC LIMIT 1) AS last_sender_role
            FROM support_tickets t
            JOIN users u ON u.id = t.user_id
            LEFT JOIN planos p ON p.id = u.plano_id
            ORDER BY FIELD(t.status, 'na_fila', 'em_andamento', 'concluido'), t.last_message_at DESC, t.id DESC
        ")->fetchAll();

        $naFila = 0;
        $emAndamento = 0;
        $concluido = 0;
        $naoLidos = 0;

        $items = [];
        foreach ($rows as $r) {
            if ($r['status'] === 'na_fila') $naFila++;
            elseif ($r['status'] === 'em_andamento') $emAndamento++;
            elseif ($r['status'] === 'concluido') $concluido++;
            if (((int) ($r['unread_for_admin'] ?? 0)) === 1) $naoLidos++;

            $items[] = $this->formatSummary($r, $queuePosMap);
        }

        return [
            'summary' => [
                'total' => count($items),
                'na_fila' => $naFila,
                'em_andamento' => $emAndamento,
                'concluido' => $concluido,
                'nao_lidos' => $naoLidos,
            ],
            'items' => $items,
        ];
    }

    /** Detalhes completos de um chamado + historico de mensagens. */
    public function getDetail(int $ticketId, int $viewerUserId, bool $isAdmin): array
    {
        $this->ensureTables();
        $pdo = Db::connection();

        $stmt = $pdo->prepare("
            SELECT
                t.*,
                u.name AS user_name,
                u.email AS user_email,
                p.nome AS user_plano_nome
            FROM support_tickets t
            JOIN users u ON u.id = t.user_id
            LEFT JOIN planos p ON p.id = u.plano_id
            WHERE t.id = :id
            LIMIT 1
        ");
        $stmt->execute(['id' => $ticketId]);
        $row = $stmt->fetch();

        if ($row === false) {
            throw new RuntimeException('Chamado não encontrado.');
        }
        if (!$isAdmin && (int) $row['user_id'] !== $viewerUserId) {
            throw new RuntimeException('Acesso negado a este chamado.');
        }

        // Marca como lido para quem abriu
        if ($isAdmin && ((int) $row['unread_for_admin']) === 1) {
            $pdo->prepare('UPDATE support_tickets SET unread_for_admin = 0 WHERE id = :id')->execute(['id' => $ticketId]);
            $row['unread_for_admin'] = 0;
        } elseif (!$isAdmin && ((int) $row['unread_for_user']) === 1) {
            $pdo->prepare('UPDATE support_tickets SET unread_for_user = 0 WHERE id = :id')->execute(['id' => $ticketId]);
            $row['unread_for_user'] = 0;
        }

        $msgStmt = $pdo->prepare("
            SELECT m.id, m.ticket_id, m.sender_user_id, m.sender_role, m.message, m.created_at,
                   u.name AS sender_name
            FROM support_ticket_messages m
            LEFT JOIN users u ON u.id = m.sender_user_id
            WHERE m.ticket_id = :tid
            ORDER BY m.id ASC
        ");
        $msgStmt->execute(['tid' => $ticketId]);
        $messages = array_map(static fn (array $m): array => [
            'id' => (int) $m['id'],
            'ticket_id' => (int) $m['ticket_id'],
            'sender_role' => (string) $m['sender_role'],
            'sender_name' => (string) ($m['sender_name'] ?: ($m['sender_role'] === 'admin' ? 'Suporte ADM' : 'Cliente')),
            'message' => (string) $m['message'],
            'created_at' => (string) $m['created_at'],
        ], $msgStmt->fetchAll());

        $queuePosMap = $this->queuePositions($pdo);
        $detail = $this->formatSummary($row, $queuePosMap);
        $detail['messages'] = $messages;

        return $detail;
    }

    /** Cliente envia nova mensagem no chamado. */
    public function replyAsUser(int $ticketId, int $userId, string $message): array
    {
        $this->ensureTables();
        $message = trim($message);
        if (mb_strlen($message) < 2) {
            throw new RuntimeException('Digite sua mensagem antes de enviar.');
        }

        $pdo = Db::connection();
        $stmt = $pdo->prepare('SELECT id, user_id, categoria, status, assunto FROM support_tickets WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $ticketId]);
        $ticket = $stmt->fetch();
        if ($ticket === false || (int) $ticket['user_id'] !== $userId) {
            throw new RuntimeException('Chamado não encontrado.');
        }

        if ($ticket['status'] === 'concluido') {
            throw new RuntimeException('Este chamado foi finalizado pelo suporte e não aceita novas mensagens. Abra um novo chamado se precisar de ajuda.');
        }

        $nextStatus = (string) $ticket['status'];

        $pdo->prepare("
            INSERT INTO support_ticket_messages (ticket_id, sender_user_id, sender_role, message)
            VALUES (:tid, :uid, 'user', :msg)
        ")->execute(['tid' => $ticketId, 'uid' => $userId, 'msg' => $message]);

        $pdo->prepare("
            UPDATE support_tickets
            SET status = :status,
                unread_for_admin = 1,
                unread_for_user = 0,
                last_message_at = NOW(),
                closed_at = IF(:status_check = 'concluido', closed_at, NULL)
            WHERE id = :id
        ")->execute([
            'status' => $nextStatus,
            'status_check' => $nextStatus,
            'id' => $ticketId,
        ]);

        // Notifica o dono/ADM no aplicativo sobre a nova mensagem do cliente no chamado
        try {
            $userStmt = $pdo->prepare('SELECT name, email FROM users WHERE id = :id LIMIT 1');
            $userStmt->execute(['id' => $userId]);
            $uRow = $userStmt->fetch();
            $userName = (string) ($uRow['name'] ?? 'Cliente');
            $userEmail = (string) ($uRow['email'] ?? '');
            $cat = (string) ($ticket['categoria'] ?? 'ajuda_configuracao');
            $catLabel = self::VALID_CATEGORIES[$cat] ?? $cat;
            (new NotificacaoService())->criarSuporteNotificacao(
                $ticketId,
                $userId,
                $userName,
                $userEmail,
                $catLabel,
                (string) ($ticket['assunto'] ?? $message),
                true
            );
        } catch (Throwable) {
        }

        return $this->getDetail($ticketId, $userId, false);
    }

    /** ADM responde ao chamado e opcionalmente ja muda status (em_andamento ou concluido). */
    public function replyAsAdmin(int $ticketId, int $adminUserId, string $message, ?string $newStatus = null): array
    {
        $this->ensureTables();
        $message = trim($message);
        if (mb_strlen($message) < 2) {
            throw new RuntimeException('Digite a resposta para o cliente.');
        }

        $pdo = Db::connection();
        $stmt = $pdo->prepare('
            SELECT t.id, t.user_id, t.status, t.assunto, u.email AS user_email
            FROM support_tickets t
            JOIN users u ON u.id = t.user_id
            WHERE t.id = :id
            LIMIT 1
        ');
        $stmt->execute(['id' => $ticketId]);
        $ticket = $stmt->fetch();
        if ($ticket === false) {
            throw new RuntimeException('Chamado não encontrado.');
        }

        $targetStatus = (string) $ticket['status'];
        if ($newStatus !== null && in_array($newStatus, self::VALID_STATUSES, true)) {
            $targetStatus = $newStatus;
        } elseif ($targetStatus === 'na_fila') {
            $targetStatus = 'em_andamento';
        }

        $pdo->prepare("
            INSERT INTO support_ticket_messages (ticket_id, sender_user_id, sender_role, message)
            VALUES (:tid, :uid, 'admin', :msg)
        ")->execute(['tid' => $ticketId, 'uid' => $adminUserId, 'msg' => $message]);

        $pdo->prepare("
            UPDATE support_tickets
            SET status = :status,
                unread_for_admin = 0,
                unread_for_user = 1,
                last_message_at = NOW(),
                closed_at = IF(:status_check = 'concluido', NOW(), NULL)
            WHERE id = :id
        ")->execute([
            'status' => $targetStatus,
            'status_check' => $targetStatus,
            'id' => $ticketId,
        ]);

        // Notifica o cliente por Web Push (se ele tiver push ativo no app)
        try {
            $userEmail = trim((string) ($ticket['user_email'] ?? ''));
            if ($userEmail !== '') {
                $statusSuffix = $targetStatus === 'concluido' ? ' (Concluído)' : ' (Em andamento)';
                (new WebPushService())->sendToUsers([
                    'title' => "Suporte respondeu seu chamado #{$ticketId}{$statusSuffix}",
                    'body' => mb_strimwidth($message, 0, 130, '…'),
                    'data' => ['url' => '/'],
                ], [$userEmail]);
            }
        } catch (Throwable) {
        }

        return $this->getDetail($ticketId, $adminUserId, true);
    }

    /** ADM altera apenas o status do chamado (na_fila | em_andamento | concluido). */
    public function updateStatusAsAdmin(int $ticketId, int $adminUserId, string $status): array
    {
        $this->ensureTables();
        if (!in_array($status, self::VALID_STATUSES, true)) {
            throw new RuntimeException('Status inválido.');
        }

        $pdo = Db::connection();
        $stmt = $pdo->prepare('SELECT id FROM support_tickets WHERE id = :id LIMIT 1');
        $stmt->execute(['id' => $ticketId]);
        if ($stmt->fetch() === false) {
            throw new RuntimeException('Chamado não encontrado.');
        }

        $pdo->prepare("
            UPDATE support_tickets
            SET status = :status,
                unread_for_admin = 0,
                unread_for_user = 1,
                closed_at = IF(:status_check = 'concluido', NOW(), NULL)
            WHERE id = :id
        ")->execute([
            'status' => $status,
            'status_check' => $status,
            'id' => $ticketId,
        ]);

        return $this->getDetail($ticketId, $adminUserId, true);
    }

    /** Calcula posicao na fila (ordem FIFO por created_at) dos chamados com status='na_fila'. */
    private function queuePositions(\PDO $pdo): array
    {
        $ids = $pdo->query("
            SELECT id FROM support_tickets
            WHERE status = 'na_fila'
            ORDER BY created_at ASC, id ASC
        ")->fetchAll(\PDO::FETCH_COLUMN);

        $map = [];
        $pos = 1;
        foreach ($ids as $id) {
            $map[(int) $id] = $pos++;
        }
        return $map;
    }

    /**
     * @param array<string,mixed> $row
     * @param array<int,int> $queuePosMap
     */
    private function formatSummary(array $row, array $queuePosMap): array
    {
        $id = (int) $row['id'];
        $cat = (string) ($row['categoria'] ?? 'ajuda_configuracao');
        return [
            'id' => $id,
            'user_id' => (int) $row['user_id'],
            'user_name' => $row['user_name'] ?? null,
            'user_email' => $row['user_email'] ?? null,
            'user_plano_nome' => $row['user_plano_nome'] ?? null,
            'categoria' => $cat,
            'categoria_label' => self::VALID_CATEGORIES[$cat] ?? $cat,
            'assunto' => (string) $row['assunto'],
            'status' => (string) $row['status'],
            'queue_position' => $queuePosMap[$id] ?? null,
            'unread_for_admin' => ((int) ($row['unread_for_admin'] ?? 0)) === 1,
            'unread_for_user' => ((int) ($row['unread_for_user'] ?? 0)) === 1,
            'messages_count' => isset($row['messages_count']) ? (int) $row['messages_count'] : null,
            'last_message_preview' => isset($row['last_message_preview']) && $row['last_message_preview'] !== null
                ? mb_strimwidth((string) $row['last_message_preview'], 0, 140, '…')
                : null,
            'last_sender_role' => $row['last_sender_role'] ?? null,
            'last_message_at' => $row['last_message_at'] ?? null,
            'closed_at' => $row['closed_at'] ?? null,
            'created_at' => $row['created_at'] ?? null,
        ];
    }
}
