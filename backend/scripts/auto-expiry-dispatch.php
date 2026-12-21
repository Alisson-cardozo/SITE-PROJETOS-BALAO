<?php

declare(strict_types=1);

/**
 * Cron de disparos automaticos da regua de vencimento:
 *  - Executa todas as regras ATIVAS em `auto_dispatch_rules`
 *    (ex: 3 dias antes de vencer, 10 dias apos vencer com cupom opcional).
 *  - Garante envio unico por ciclo via `auto_dispatch_logs`.
 *
 * Rodar por cron a cada hora:
 *   15 * * * * php /var/www/cardozo-projetos/backend/scripts/auto-expiry-dispatch.php >> /var/log/auto-expiry-dispatch.log 2>&1
 */

require_once __DIR__ . '/../bootstrap/app.php';

use App\Services\AutoDispatchService;
use App\Support\Db;

// Limpa pre-cadastros que expiraram sem confirmar o codigo de e-mail
try {
    Db::connection()->exec('DELETE FROM pending_registrations WHERE expires_at <= NOW()');
} catch (\Throwable) {
}

$service = new AutoDispatchService();
$res = $service->runAllEnabled(150);

echo date('Y-m-d H:i:s')
    . " - auto-expiry-dispatch: regras_ativas={$res['rules_executed']}"
    . " clientes={$res['total_matched']}"
    . " emails_enviados={$res['total_emails_sent']}"
    . " falhas={$res['total_emails_failed']}"
    . " popups={$res['total_popups']}\n";
