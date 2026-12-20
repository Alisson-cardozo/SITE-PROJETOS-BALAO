<?php

declare(strict_types=1);

namespace App\Services;

use App\Support\Db;
use Throwable;

/**
 * Registra e consulta o historico de envios (e-mail, pop-up, com/sem desconto)
 * por cliente, exibido nas abas Usuarios e Dashboard do admin.
 */
final class UserDispatchLogService
{
    public static function ensureTable(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;
        try {
            Db::connection()->exec("CREATE TABLE IF NOT EXISTS user_dispatch_logs (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
                user_id BIGINT UNSIGNED NOT NULL,
                comunicado_id BIGINT UNSIGNED NULL,
                rule_id BIGINT UNSIGNED NULL,
                source ENUM('comunicado', 'campanha', 'automatico') NOT NULL DEFAULT 'comunicado',
                titulo VARCHAR(255) NOT NULL,
                sent_email TINYINT(1) NOT NULL DEFAULT 0,
                sent_popup TINYINT(1) NOT NULL DEFAULT 0,
                has_discount TINYINT(1) NOT NULL DEFAULT 0,
                cupom_codigo VARCHAR(40) NULL,
                cupom_percentual DECIMAL(5, 2) NULL,
                sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (id),
                KEY idx_udl_user_sent (user_id, sent_at),
                KEY idx_udl_comunicado (comunicado_id),
                CONSTRAINT fk_udl_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
        } catch (Throwable) {
        }
    }

    public static function record(
        int $userId,
        string $source,
        string $titulo,
        bool $sentEmail,
        bool $sentPopup,
        ?string $cupomCodigo = null,
        ?float $cupomPercentual = null,
        ?int $comunicadoId = null,
        ?int $ruleId = null
    ): void {
        if ($userId <= 0 || (!$sentEmail && !$sentPopup)) {
            return;
        }
        self::ensureTable();
        try {
            $cleanSource = in_array($source, ['comunicado', 'campanha', 'automatico'], true) ? $source : 'comunicado';
            $hasDiscount = $cupomCodigo !== null && trim($cupomCodigo) !== '';
            Db::connection()->prepare('
                INSERT INTO user_dispatch_logs
                    (user_id, comunicado_id, rule_id, source, titulo, sent_email, sent_popup, has_discount, cupom_codigo, cupom_percentual)
                VALUES
                    (:user_id, :comunicado_id, :rule_id, :source, :titulo, :sent_email, :sent_popup, :has_discount, :cupom_codigo, :cupom_percentual)
            ')->execute([
                'user_id' => $userId,
                'comunicado_id' => $comunicadoId,
                'rule_id' => $ruleId,
                'source' => $cleanSource,
                'titulo' => mb_strimwidth($titulo, 0, 255),
                'sent_email' => $sentEmail ? 1 : 0,
                'sent_popup' => $sentPopup ? 1 : 0,
                'has_discount' => $hasDiscount ? 1 : 0,
                'cupom_codigo' => $hasDiscount ? $cupomCodigo : null,
                'cupom_percentual' => $hasDiscount ? $cupomPercentual : null,
            ]);
        } catch (Throwable) {
            // nunca interrompe o disparo por falha de log
        }
    }

    /**
     * Retorna um mapa user_id => resumo de envios (total, canais ja enviados,
     * detalhes do ultimo disparo, se foi com desconto e se o pop-up foi visto).
     *
     * @return array<int, array<string,mixed>>
     */
    public static function summaryByUser(): array
    {
        self::ensureTable();
        $pdo = Db::connection();

        try {
            $rows = $pdo->query("
                SELECT
                    agg.user_id,
                    agg.total_envios,
                    agg.email_count,
                    agg.popup_count,
                    agg.discount_count,
                    last_row.source AS last_source,
                    last_row.titulo AS last_titulo,
                    last_row.sent_email AS last_sent_email,
                    last_row.sent_popup AS last_sent_popup,
                    last_row.has_discount AS last_has_discount,
                    last_row.cupom_codigo AS last_cupom_codigo,
                    last_row.cupom_percentual AS last_cupom_percentual,
                    last_row.sent_at AS last_sent_at,
                    (cv.user_id IS NOT NULL) AS last_popup_viewed
                FROM (
                    SELECT
                        user_id,
                        COUNT(*) AS total_envios,
                        SUM(sent_email) AS email_count,
                        SUM(sent_popup) AS popup_count,
                        SUM(has_discount) AS discount_count,
                        MAX(id) AS last_id
                    FROM user_dispatch_logs
                    GROUP BY user_id
                ) agg
                JOIN user_dispatch_logs last_row ON last_row.id = agg.last_id
                LEFT JOIN comunicado_views cv
                  ON cv.comunicado_id = last_row.comunicado_id
                 AND cv.user_id = agg.user_id
            ")->fetchAll();
        } catch (Throwable) {
            return [];
        }

        $map = [];
        foreach ($rows as $r) {
            $uid = (int) $r['user_id'];
            $map[$uid] = [
                'total_envios' => (int) ($r['total_envios'] ?? 0),
                'email_count' => (int) ($r['email_count'] ?? 0),
                'popup_count' => (int) ($r['popup_count'] ?? 0),
                'discount_count' => (int) ($r['discount_count'] ?? 0),
                'last_source' => (string) ($r['last_source'] ?? 'comunicado'),
                'last_titulo' => (string) ($r['last_titulo'] ?? ''),
                'last_sent_email' => ((int) ($r['last_sent_email'] ?? 0)) === 1,
                'last_sent_popup' => ((int) ($r['last_sent_popup'] ?? 0)) === 1,
                'last_has_discount' => ((int) ($r['last_has_discount'] ?? 0)) === 1,
                'last_cupom_codigo' => $r['last_cupom_codigo'] ?? null,
                'last_cupom_percentual' => $r['last_cupom_percentual'] !== null ? (float) $r['last_cupom_percentual'] : null,
                'last_sent_at' => $r['last_sent_at'] ?? null,
                'last_popup_viewed' => !empty($r['last_popup_viewed']),
            ];
        }

        return $map;
    }
}
