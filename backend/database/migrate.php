<?php

declare(strict_types=1);

require_once __DIR__ . '/../bootstrap/app.php';

use App\Support\Db;

$schemaPath = __DIR__ . '/schema.sql';
$sql = file_get_contents($schemaPath);
if ($sql === false) {
    fwrite(STDERR, "Nao foi possivel ler schema.sql\n");
    exit(1);
}

$statements = array_filter(array_map('trim', explode(';', $sql)));

$pdo = Db::connection();
foreach ($statements as $statement) {
    if ($statement === '') {
        continue;
    }
    $pdo->exec($statement);
}

// Coluna tutorials_json para salvar videos de tutorial por aba
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'tutorials_json'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE system_settings ADD COLUMN tutorials_json TEXT NULL");
        echo "Coluna tutorials_json adicionada com sucesso.\n";
    }
} catch (Throwable $e) {
    // Tabela system_settings pode nao existir ainda
}

// Colunas de sessao ativa para o mecanismo de 1 conta = 1 sessao
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'active_session_id'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE users 
            ADD COLUMN active_session_id VARCHAR(255) NULL AFTER plano_id,
            ADD COLUMN session_device VARCHAR(255) NULL AFTER active_session_id,
            ADD COLUMN session_created_at DATETIME NULL AFTER session_device,
            ADD COLUMN last_activity DATETIME NULL AFTER session_created_at");
        echo "Colunas de sessao adicionadas na tabela users com sucesso.\n";
    }
} catch (Throwable $e) {
    // Tabela users pode nao existir ainda
}

// Colunas de ranking para tabela planos
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM planos LIKE 'show_in_ranking'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE planos 
            ADD COLUMN show_in_ranking TINYINT(1) NOT NULL DEFAULT 0 AFTER ativo,
            ADD COLUMN sales_override_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER show_in_ranking");
        echo "Colunas de ranking adicionadas na tabela planos com sucesso.\n";
    }
} catch (Throwable $e) {
    // Tabela planos pode nao existir ainda
}

// Coluna device para api_tokens
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM api_tokens LIKE 'device'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE api_tokens ADD COLUMN device VARCHAR(255) NULL AFTER token_hash");
        echo "Coluna device adicionada na tabela api_tokens com sucesso.\n";
    }
} catch (Throwable $e) {
    // Tabela api_tokens pode nao existir ainda
}

// Colunas de forma de pagamento (Pix x cartao de credito) para pagamentos
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM pagamentos LIKE 'metodo'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE pagamentos
            ADD COLUMN metodo VARCHAR(20) NOT NULL DEFAULT 'pix' AFTER status,
            ADD COLUMN parcelas TINYINT UNSIGNED NOT NULL DEFAULT 1 AFTER metodo");
        echo "Colunas metodo/parcelas adicionadas na tabela pagamentos com sucesso.\n";
    }
} catch (Throwable $e) {
    // Tabela pagamentos pode nao existir ainda
}

// Chaves VAPID do Web Push (notificacoes push do admin) em system_settings
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'vapid_public_key'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE system_settings
            ADD COLUMN vapid_public_key VARCHAR(255) NULL AFTER mercado_pago_access_token_encrypted,
            ADD COLUMN vapid_private_key_encrypted TEXT NULL AFTER vapid_public_key");
        echo "Colunas VAPID adicionadas na tabela system_settings com sucesso.\n";
    }
} catch (Throwable $e) {
    // Tabela system_settings pode nao existir ainda
}

// Data de inicio do acesso ("assinou em") na tabela users. access_expires_at
// (fim) ja existia; essa guarda o INICIO do periodo atual — fixado quando o
// admin libera acesso / o pagamento e aprovado (UserService::grantAccess).
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'access_started_at'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE users ADD COLUMN access_started_at DATETIME NULL AFTER access_expires_at");
        echo "Coluna access_started_at adicionada na tabela users.\n";
        // Backfill: usa a data do ULTIMO pagamento aprovado de cada usuario.
        try {
            $pdo->exec("
                UPDATE users u
                JOIN (
                    SELECT p.user_id, MAX(COALESCE(p.paid_at, p.created_at)) AS started
                    FROM pagamentos p
                    WHERE p.status = 'aprovado'
                    GROUP BY p.user_id
                ) last ON last.user_id = u.id
                SET u.access_started_at = last.started
                WHERE u.access_started_at IS NULL
            ");
            echo "Backfill de access_started_at a partir dos pagamentos aprovados.\n";
        } catch (Throwable $e) {
            // pagamentos pode nao ter paid_at em bancos antigos — ignora backfill
        }
    }
} catch (Throwable $e) {
    // Tabela users pode nao existir ainda
}

// Verificacao de e-mail por codigo de 6 digitos (colunas + garantia de que
// todo admin ja nasce validado — senao o proprio dono se trancaria fora).
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'email_verified_at'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE users
            ADD COLUMN email_verified_at DATETIME NULL AFTER email,
            ADD COLUMN email_verification_code VARCHAR(6) NULL AFTER email_verified_at,
            ADD COLUMN email_verification_deadline DATETIME NULL AFTER email_verification_code");
        echo "Colunas de verificacao de e-mail adicionadas na tabela users.\n";
    }
    // Idempotente: admin sempre validado. Roda sempre (cobre instalacao nova,
    // onde as colunas ja vieram do CREATE TABLE e o bloco acima nao executa).
    $pdo->exec("UPDATE users SET email_verified_at = NOW() WHERE role = 'admin' AND email_verified_at IS NULL");
} catch (Throwable $e) {
    // Tabela users pode nao existir ainda
}

// Cupom aplicado no pagamento (pra registrar o uso quando aprovar).
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM pagamentos LIKE 'cupom_id'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE pagamentos ADD COLUMN cupom_id BIGINT UNSIGNED NULL AFTER plano_id");
        echo "Coluna cupom_id adicionada na tabela pagamentos.\n";
    }
} catch (Throwable $e) {
    // Tabela pagamentos pode nao existir ainda
}

// Ultima data em que o usuario recebeu o e-mail de reengajamento (campanha a
// cada 3 dias). NULL = nunca recebeu.
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'last_reengage_at'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE users ADD COLUMN last_reengage_at DATETIME NULL AFTER last_activity");
        echo "Coluna last_reengage_at adicionada na tabela users.\n";
    }
} catch (Throwable $e) {
    // Tabela users pode nao existir ainda
}

// Config da solicitacao de molde sob encomenda: valor por metro + video tutorial.
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'valor_metro_molde'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE system_settings
            ADD COLUMN valor_metro_molde DECIMAL(10,2) NOT NULL DEFAULT 0,
            ADD COLUMN solicitacao_video_url VARCHAR(500) NULL");
        echo "Colunas de solicitacao de molde adicionadas em system_settings.\n";
    }
} catch (Throwable $e) {
    // Tabela system_settings pode nao existir ainda
}

// Flag: quais moldes ficam disponiveis pra solicitacao publica.
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM molds LIKE 'disponivel_solicitacao'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE molds ADD COLUMN disponivel_solicitacao TINYINT(1) NOT NULL DEFAULT 0");
        echo "Coluna disponivel_solicitacao adicionada na tabela molds.\n";
    }
} catch (Throwable $e) {
    // Tabela molds pode nao existir ainda
}

// Solicitacao de molde agora usa o catalogo (/data.json): guarda a chave do
// modelo + categoria, e mold_id passa a ser opcional.
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM solicitacoes_molde LIKE 'modelo_key'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE solicitacoes_molde
            ADD COLUMN modelo_key VARCHAR(150) NULL AFTER mold_id,
            ADD COLUMN categoria VARCHAR(60) NULL AFTER modelo_key,
            MODIFY COLUMN mold_id BIGINT UNSIGNED NULL");
        echo "Colunas modelo_key/categoria adicionadas em solicitacoes_molde.\n";
    }
} catch (Throwable $e) {
    // Tabela pode nao existir ainda
}

// Limite total de usos por cupom (NULL = ilimitado).
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM cupons LIKE 'max_usos'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE cupons ADD COLUMN max_usos INT UNSIGNED NULL AFTER is_campanha");
        echo "Coluna max_usos adicionada na tabela cupons.\n";
    }
} catch (Throwable $e) {
    // Tabela cupons pode nao existir ainda
}

// Liga/desliga a pagina publica de solicitacao de molde (venda com IA).
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'solicitacao_molde_ativa'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE system_settings ADD COLUMN solicitacao_molde_ativa TINYINT(1) NOT NULL DEFAULT 1");
        echo "Coluna solicitacao_molde_ativa adicionada em system_settings.\n";
    }
} catch (Throwable $e) {
    // Tabela system_settings pode nao existir ainda
}

// Aba/ferramenta que o cliente esta usando agora (mostrado pro admin).
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'current_view'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE users ADD COLUMN current_view VARCHAR(120) NULL");
        echo "Coluna current_view adicionada na tabela users.\n";
    }
} catch (Throwable $e) {
    // Tabela users pode nao existir ainda
}

// Config: exigir validacao de telefone (portao) — so vale se o admin ligar.
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'phone_validation_required'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE system_settings ADD COLUMN phone_validation_required TINYINT(1) NOT NULL DEFAULT 0");
        echo "Coluna phone_validation_required adicionada em system_settings.\n";
    }
} catch (Throwable $e) {
    // Tabela system_settings pode nao existir ainda
}

// Validacao de telefone por codigo no WhatsApp (igual a de e-mail).
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'phone'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE users
            ADD COLUMN phone VARCHAR(30) NULL AFTER email,
            ADD COLUMN phone_verified_at DATETIME NULL AFTER phone,
            ADD COLUMN phone_verification_code VARCHAR(6) NULL AFTER phone_verified_at,
            ADD COLUMN phone_verification_deadline DATETIME NULL AFTER phone_verification_code");
        echo "Colunas de validacao de telefone adicionadas na tabela users.\n";
    }
} catch (Throwable $e) {
    // Tabela users pode nao existir ainda
}

// Ultimo IP (rede/wifi) do cliente — capturado no login, mostrado pro admin.
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'last_ip'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE users ADD COLUMN last_ip VARCHAR(45) NULL AFTER last_activity");
        echo "Coluna last_ip adicionada na tabela users.\n";
    }
} catch (Throwable $e) {
    // Tabela users pode nao existir ainda
}

// Blocklist de e-mails: quem estiver aqui nao consegue logar nem criar conta.
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS blocked_emails (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        email VARCHAR(180) NOT NULL,
        motivo VARCHAR(255) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_blocked_emails (email)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
} catch (Throwable $e) {
    // ignora
}

// Link do canal do YouTube (mostrado pros clientes verem as funcionalidades).
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'youtube'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE system_settings ADD COLUMN youtube VARCHAR(255) NULL AFTER whatsapp");
        echo "Coluna youtube adicionada em system_settings.\n";
    }
} catch (Throwable $e) {
    // Tabela system_settings pode nao existir ainda
}

// Troca de e-mail com confirmacao por codigo enviado pro e-mail NOVO.
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'pending_email'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE users
            ADD COLUMN pending_email VARCHAR(180) NULL AFTER email_verification_deadline,
            ADD COLUMN pending_email_code VARCHAR(6) NULL AFTER pending_email,
            ADD COLUMN pending_email_deadline DATETIME NULL AFTER pending_email_code");
        echo "Colunas de troca de e-mail (pending_email) adicionadas na tabela users.\n";
    }
} catch (Throwable $e) {
    // Tabela users pode nao existir ainda
}

// Assistente-IA Carla disponivel por plano (recurso a parte do plotter).
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM planos LIKE 'carla_ia'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE planos ADD COLUMN carla_ia TINYINT(1) NOT NULL DEFAULT 0 AFTER abas_json");
        echo "Coluna carla_ia adicionada na tabela planos.\n";
    }
} catch (Throwable $e) {
    // Tabela planos pode nao existir ainda
}

// Chat do WhatsApp (aba "Mensagens" no admin) — conversas + historico.
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS whatsapp_conversations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        remote_jid VARCHAR(60) NOT NULL,
        contact_name VARCHAR(120) NULL,
        phone VARCHAR(30) NULL,
        last_message_preview VARCHAR(255) NULL,
        last_message_at DATETIME NULL,
        last_direction ENUM('in','out') NULL,
        unread_count INT UNSIGNED NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_whatsapp_conversations_jid (remote_jid)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS whatsapp_messages (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        conversation_id BIGINT UNSIGNED NOT NULL,
        wa_message_id VARCHAR(120) NULL,
        direction ENUM('in','out') NOT NULL,
        body TEXT NULL,
        status VARCHAR(20) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_whatsapp_messages_conversation (conversation_id, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
} catch (Throwable $e) {
    // ignora
}

// Chatbot com fluxo visual (aba "Chatbot" no admin) — os nos/conexoes ficam
// salvos como JSON (flow_json); a sessao guarda em que no da conversa o
// cliente esta parado, esperando resposta.
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS chatbot_flows (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        name VARCHAR(120) NOT NULL,
        trigger_keyword VARCHAR(120) NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 0,
        flow_json LONGTEXT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS chatbot_sessions (
        conversation_id BIGINT UNSIGNED NOT NULL,
        flow_id BIGINT UNSIGNED NOT NULL,
        current_node_id VARCHAR(80) NOT NULL,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (conversation_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
} catch (Throwable $e) {
    // ignora
}

// Historico de nos (pra opcao "voltar" do chatbot) + pausa do bot quando o
// cliente pede pra falar com um humano (aba "Mensagens" nao interrompe mais
// enquanto o admin conversa direto).
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM chatbot_sessions LIKE 'history_json'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE chatbot_sessions ADD COLUMN history_json TEXT NULL");
        echo "Coluna history_json adicionada na tabela chatbot_sessions.\n";
    }
} catch (Throwable $e) {
    // ignora
}
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM whatsapp_conversations LIKE 'bot_paused'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE whatsapp_conversations ADD COLUMN bot_paused TINYINT(1) NOT NULL DEFAULT 0");
        echo "Coluna bot_paused adicionada na tabela whatsapp_conversations.\n";
    }
} catch (Throwable $e) {
    // ignora
}

// Mensagem automatica por WhatsApp pra quem se cadastrou e nao ativou plano
// (aba Comunicação/WhatsApp do admin). Cooldown em `users.last_no_plan_msg_at`
// pra nao mandar em loop — igual o padrao ja usado em last_reengage_at.
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'no_plan_msg_enabled'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE system_settings
            ADD COLUMN no_plan_msg_enabled TINYINT(1) NOT NULL DEFAULT 0,
            ADD COLUMN no_plan_msg_text TEXT NULL,
            ADD COLUMN no_plan_msg_delay_min INT UNSIGNED NOT NULL DEFAULT 60,
            ADD COLUMN no_plan_msg_repeat_min INT UNSIGNED NOT NULL DEFAULT 1440");
        echo "Colunas de mensagem automatica (sem plano) adicionadas em system_settings.\n";
    }
} catch (Throwable $e) {
    // Tabela system_settings pode nao existir ainda
}

try {
    $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'last_no_plan_msg_at'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE users ADD COLUMN last_no_plan_msg_at DATETIME NULL");
        echo "Coluna last_no_plan_msg_at adicionada na tabela users.\n";
    }
} catch (Throwable $e) {
    // Tabela users pode nao existir ainda
}

// Configuracao de taqueamento/plotter salva junto ao molde (Galeria de Moldes)
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM molds LIKE 'wizard_config_json'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE molds ADD COLUMN wizard_config_json LONGTEXT NULL AFTER pontos_json");
        echo "Coluna wizard_config_json adicionada na tabela molds.\n";
    }
} catch (Throwable $e) {
    // Tabela molds pode nao existir ainda
}

// Creditos de logo propria nos moldes (marca d'agua personalizada por molde impresso)
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM users LIKE 'logo_credits'");
    if ($stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE users
            ADD COLUMN logo_credits INT UNSIGNED NOT NULL DEFAULT 0,
            ADD COLUMN custom_logo_data LONGTEXT NULL");
        echo "Colunas logo_credits e custom_logo_data adicionadas na tabela users.\n";
    }
    $stmtFree = $pdo->query("SHOW COLUMNS FROM users LIKE 'fan_artwork_free_used'");
    if ($stmtFree && $stmtFree->fetch() === false) {
        $pdo->exec("ALTER TABLE users ADD COLUMN fan_artwork_free_used TINYINT(1) NOT NULL DEFAULT 0");
        echo "Coluna fan_artwork_free_used adicionada na tabela users.\n";
    }
} catch (Throwable $e) {
    // Tabela users pode nao existir ainda
}

try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS logo_credit_packages (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        nome VARCHAR(120) NOT NULL,
        creditos INT UNSIGNED NOT NULL,
        valor DECIMAL(10,2) NOT NULL,
        ativo TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $countPkg = (int) $pdo->query("SELECT COUNT(*) FROM logo_credit_packages")->fetchColumn();
    if ($countPkg === 0) {
        $pdo->exec("INSERT INTO logo_credit_packages (nome, creditos, valor, ativo) VALUES
            ('1 Crédito Avulso', 1, 9.90, 1),
            ('Pacote 5 Créditos', 5, 39.90, 1),
            ('Pacote 10 Créditos', 10, 69.90, 1)");
        echo "Pacotes iniciais de creditos de logo propria criados.\n";
    }

    $pdo->exec("CREATE TABLE IF NOT EXISTS logo_credit_payments (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id BIGINT UNSIGNED NOT NULL,
        package_id BIGINT UNSIGNED NOT NULL,
        creditos INT UNSIGNED NOT NULL,
        valor DECIMAL(10,2) NOT NULL,
        status VARCHAR(30) NOT NULL DEFAULT 'pending',
        mp_payment_id VARCHAR(80) NULL,
        qr_code TEXT NULL,
        qr_code_base64 LONGTEXT NULL,
        credited_at DATETIME NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_logo_credit_payments_user (user_id),
        KEY idx_logo_credit_payments_mp (mp_payment_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
} catch (Throwable $e) {
    // ignora
}

// Regras configuraveis de cobranca de creditos (logo propria por modulo / arte no leque)
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'credit_rules_json'");
    if ($stmt && $stmt->fetch() === false) {
        $pdo->exec("ALTER TABLE system_settings ADD COLUMN credit_rules_json TEXT NULL");
        echo "Coluna credit_rules_json adicionada em system_settings.\n";
    }
} catch (Throwable $e) {
    // Tabela system_settings pode nao existir ainda
}

// Permite excluir planos sem quebrar historico em pagamentos (plano_id -> NULL, ON DELETE SET NULL)
try {
    $fkRow = $pdo->query(
        "SELECT DELETE_RULE FROM INFORMATION_SCHEMA.REFERENTIAL_CONSTRAINTS
         WHERE CONSTRAINT_SCHEMA = DATABASE()
           AND TABLE_NAME = 'pagamentos'
           AND CONSTRAINT_NAME = 'fk_pagamentos_plano'
         LIMIT 1"
    )->fetch();
    if ($fkRow && strtoupper((string) ($fkRow['DELETE_RULE'] ?? '')) !== 'SET NULL') {
        $pdo->exec('ALTER TABLE pagamentos DROP FOREIGN KEY fk_pagamentos_plano');
        $pdo->exec('ALTER TABLE pagamentos MODIFY COLUMN plano_id BIGINT UNSIGNED NULL');
        $pdo->exec('ALTER TABLE pagamentos ADD CONSTRAINT fk_pagamentos_plano FOREIGN KEY (plano_id) REFERENCES planos(id) ON DELETE SET NULL ON UPDATE CASCADE');
        echo "FK fk_pagamentos_plano atualizada para ON DELETE SET NULL.\n";
    }
} catch (Throwable $e) {
    // Ignora se tabela/constraint nao existir
}

// Permite inscricoes de Web Push anonimas (dispositivo com app instalado sem estar logado)
try {
    $col = $pdo->query(
        "SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'push_subscriptions'
           AND COLUMN_NAME = 'user_id'
         LIMIT 1"
    )->fetch();
    if ($col && strtoupper((string) ($col['IS_NULLABLE'] ?? '')) === 'NO') {
        $pdo->exec('ALTER TABLE push_subscriptions MODIFY COLUMN user_id BIGINT UNSIGNED NULL');
        echo "Coluna user_id em push_subscriptions alterada para aceitar NULL.\n";
    }
} catch (Throwable $e) {
    // Tabela push_subscriptions pode nao existir ainda
}

// Coluna github em system_settings (link no rodape e painel admin)
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'github'");
    if ($stmt && $stmt->fetch() === false) {
        $pdo->exec('ALTER TABLE system_settings ADD COLUMN github VARCHAR(255) NULL AFTER whatsapp');
        echo "Coluna github adicionada em system_settings.\n";
    }
} catch (Throwable $e) {
    // Ignora se system_settings nao existir
}

// Prestadores de servico + taxa mensal
try {
    $stmt = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'prestador_mensal_valor'");
    if ($stmt && $stmt->fetch() === false) {
        $pdo->exec('ALTER TABLE system_settings ADD COLUMN prestador_mensal_valor DECIMAL(10,2) NOT NULL DEFAULT 29.90');
    }
    $pdo->exec("CREATE TABLE IF NOT EXISTS service_providers (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        user_id BIGINT UNSIGNED NOT NULL,
        nome VARCHAR(140) NOT NULL,
        email VARCHAR(180) NOT NULL,
        whatsapp VARCHAR(40) NOT NULL,
        cidade_uf VARCHAR(120) NULL,
        descricao VARCHAR(500) NULL,
        valor_base DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        servicos_json TEXT NOT NULL,
        status ENUM('pending_payment','active','expired','inactive') NOT NULL DEFAULT 'pending_payment',
        monthly_expires_at DATETIME NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_service_providers_user (user_id),
        INDEX idx_service_providers_status_exp (status, monthly_expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $pdo->exec("CREATE TABLE IF NOT EXISTS service_provider_payments (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        provider_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        valor DECIMAL(10,2) NOT NULL,
        dias_acesso INT UNSIGNED NOT NULL DEFAULT 30,
        metodo VARCHAR(20) NOT NULL DEFAULT 'pix',
        status VARCHAR(30) NOT NULL DEFAULT 'pending',
        mp_payment_id VARCHAR(80) NULL,
        qr_code TEXT NULL,
        qr_code_base64 LONGTEXT NULL,
        paid_at DATETIME NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_sp_pay_provider (provider_id),
        INDEX idx_sp_pay_user (user_id),
        INDEX idx_sp_pay_mp (mp_payment_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
} catch (Throwable $e) {
}

// Programa de Afiliados + configuracoes de comissao e saque minimo
try {
    $colRef = $pdo->query("SHOW COLUMNS FROM users LIKE 'affiliate_code'");
    if ($colRef && $colRef->fetch() === false) {
        $pdo->exec("ALTER TABLE users
            ADD COLUMN affiliate_code VARCHAR(24) NULL AFTER phone_verified_at,
            ADD COLUMN referred_by_user_id BIGINT UNSIGNED NULL AFTER affiliate_code,
            ADD COLUMN affiliate_registered_at DATETIME NULL AFTER referred_by_user_id,
            ADD COLUMN affiliate_pix_type VARCHAR(30) NULL AFTER affiliate_registered_at,
            ADD COLUMN affiliate_pix_key VARCHAR(180) NULL AFTER affiliate_pix_type,
            ADD COLUMN affiliate_holder_name VARCHAR(140) NULL AFTER affiliate_pix_key,
            ADD COLUMN affiliate_holder_document VARCHAR(40) NULL AFTER affiliate_holder_name,
            ADD COLUMN affiliate_whatsapp VARCHAR(40) NULL AFTER affiliate_holder_document,
            ADD UNIQUE KEY uq_users_affiliate_code (affiliate_code),
            ADD KEY idx_users_referred_by (referred_by_user_id)");
        echo "Colunas de afiliado adicionadas em users.\n";
    }

    $colSysAff = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'affiliate_commission_type'");
    if ($colSysAff && $colSysAff->fetch() === false) {
        $pdo->exec("ALTER TABLE system_settings
            ADD COLUMN affiliate_commission_type ENUM('percent','fixed') NOT NULL DEFAULT 'percent',
            ADD COLUMN affiliate_commission_value DECIMAL(10,2) NOT NULL DEFAULT 10.00,
            ADD COLUMN affiliate_min_withdrawal DECIMAL(10,2) NOT NULL DEFAULT 20.00");
        echo "Colunas de afiliado adicionadas em system_settings.\n";
    }

    $pdo->exec("CREATE TABLE IF NOT EXISTS affiliate_commissions (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        affiliate_user_id BIGINT UNSIGNED NOT NULL,
        referred_user_id BIGINT UNSIGNED NOT NULL,
        pagamento_id BIGINT UNSIGNED NULL,
        plano_id BIGINT UNSIGNED NULL,
        plano_nome VARCHAR(120) NULL,
        plano_valor DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        commission_type ENUM('percent','fixed') NOT NULL DEFAULT 'percent',
        commission_rate DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        commission_amount DECIMAL(10,2) NOT NULL DEFAULT 0.00,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_aff_comm_referred (referred_user_id),
        KEY idx_aff_comm_affiliate (affiliate_user_id),
        KEY idx_aff_comm_pagamento (pagamento_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS affiliate_withdrawals (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        affiliate_user_id BIGINT UNSIGNED NOT NULL,
        amount DECIMAL(10,2) NOT NULL,
        pix_type VARCHAR(30) NULL,
        pix_key VARCHAR(180) NOT NULL,
        holder_name VARCHAR(140) NOT NULL,
        holder_document VARCHAR(40) NULL,
        whatsapp VARCHAR(40) NULL,
        receipt_data MEDIUMTEXT NULL,
        status ENUM('pending','paid','rejected') NOT NULL DEFAULT 'pending',
        admin_note VARCHAR(255) NULL,
        paid_at DATETIME NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_aff_wd_affiliate (affiliate_user_id),
        KEY idx_aff_wd_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $colWdWa = $pdo->query("SHOW COLUMNS FROM affiliate_withdrawals LIKE 'whatsapp'");
    if ($colWdWa && $colWdWa->fetch() === false) {
        $pdo->exec("ALTER TABLE affiliate_withdrawals
            ADD COLUMN whatsapp VARCHAR(40) NULL AFTER holder_document,
            ADD COLUMN receipt_data MEDIUMTEXT NULL AFTER whatsapp");
    }
    echo "Tabelas de afiliados aplicadas.\n";
} catch (Throwable $e) {
}

try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS gaiola_prato_projects (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        nome VARCHAR(180) NOT NULL,
        tipo ENUM('prato', 'gaiola', 'biscoito') NOT NULL DEFAULT 'prato',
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
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    $colTipoGp = $pdo->query("SHOW COLUMNS FROM gaiola_prato_projects LIKE 'tipo'")->fetch();
    if ($colTipoGp && isset($colTipoGp['Type']) && !str_contains((string) $colTipoGp['Type'], 'pipa')) {
        $pdo->exec("ALTER TABLE gaiola_prato_projects MODIFY COLUMN tipo ENUM('prato', 'gaiola', 'biscoito', 'pipa') NOT NULL DEFAULT 'prato'");
    }
    echo "Tabela gaiola_prato_projects aplicada.\n";
} catch (Throwable $e) {
}

try {
    $colPwdReset = $pdo->query("SHOW COLUMNS FROM users LIKE 'password_reset_code_hash'");
    if ($colPwdReset && $colPwdReset->fetch() === false) {
        $pdo->exec("ALTER TABLE users
            ADD COLUMN password_reset_code_hash VARCHAR(255) NULL AFTER password_hash,
            ADD COLUMN password_reset_expires_at DATETIME NULL AFTER password_reset_code_hash,
            ADD COLUMN password_reset_attempts INT UNSIGNED NOT NULL DEFAULT 0 AFTER password_reset_expires_at");
        echo "Colunas de recuperacao de senha adicionadas na tabela users.\n";
    }
} catch (Throwable $e) {
}

// Segmentacao, canais (e-mail/pop-up) e cupom nos comunicados
try {
    $colCommAud = $pdo->query("SHOW COLUMNS FROM comunicados LIKE 'audience_type'");
    if ($colCommAud && $colCommAud->fetch() === false) {
        $pdo->exec("ALTER TABLE comunicados
            ADD COLUMN audience_type VARCHAR(30) NOT NULL DEFAULT 'all' AFTER conteudo,
            ADD COLUMN show_popup TINYINT(1) NOT NULL DEFAULT 1 AFTER audience_type,
            ADD COLUMN send_email TINYINT(1) NOT NULL DEFAULT 1 AFTER show_popup,
            ADD COLUMN cupom_codigo VARCHAR(40) NULL AFTER send_email,
            ADD COLUMN cupom_percentual DECIMAL(5, 2) NULL AFTER cupom_codigo,
            ADD COLUMN cupom_valido_ate DATE NULL AFTER cupom_percentual,
            ADD COLUMN target_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER cupom_valido_ate");
        echo "Colunas de segmentacao e cupom adicionadas em comunicados.\n";
    }
    $pdo->exec("CREATE TABLE IF NOT EXISTS comunicado_targets (
        comunicado_id BIGINT UNSIGNED NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        PRIMARY KEY (comunicado_id, user_id),
        KEY idx_comunicado_targets_user (user_id),
        CONSTRAINT fk_comunicado_targets_comunicado FOREIGN KEY (comunicado_id) REFERENCES comunicados(id) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT fk_comunicado_targets_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
} catch (Throwable $e) {
}

// Deteccao de e-mails invalidos / bounces via Gmail IMAP + DNS
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS email_bounces (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id BIGINT UNSIGNED NULL,
        email VARCHAR(180) NOT NULL,
        bounce_type ENUM('inexistente', 'dominio_invalido', 'erro_entrega') NOT NULL DEFAULT 'inexistente',
        reason VARCHAR(500) NULL,
        smtp_code VARCHAR(30) NULL,
        source ENUM('gmail_imap', 'dns_check', 'smtp_send') NOT NULL DEFAULT 'gmail_imap',
        gmail_subject VARCHAR(255) NULL,
        bounced_at DATETIME NULL,
        ignored TINYINT(1) NOT NULL DEFAULT 0,
        detected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_email_bounces_email (email),
        KEY idx_email_bounces_user (user_id),
        KEY idx_email_bounces_ignored (ignored),
        CONSTRAINT fk_email_bounces_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $colGmailImap = $pdo->query("SHOW COLUMNS FROM system_settings LIKE 'gmail_imap_user'");
    if ($colGmailImap && $colGmailImap->fetch() === false) {
        $pdo->exec("ALTER TABLE system_settings
            ADD COLUMN gmail_imap_user VARCHAR(180) NULL AFTER vapid_private_key_encrypted,
            ADD COLUMN gmail_imap_pass_encrypted TEXT NULL AFTER gmail_imap_user,
            ADD COLUMN gmail_last_sync_at DATETIME NULL AFTER gmail_imap_pass_encrypted");
        echo "Colunas de Gmail IMAP adicionadas em system_settings.\n";
    }
} catch (Throwable $e) {
}

// Regras de disparo automatico por vencimento (ex: 3 dias antes / 10 dias vencido)
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS auto_dispatch_rules (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        name VARCHAR(140) NOT NULL,
        trigger_type ENUM('before_expiry', 'after_expiry') NOT NULL,
        days_offset INT UNSIGNED NOT NULL DEFAULT 3,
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
    echo "Tabelas de disparo automatico (auto_dispatch_rules/logs) aplicadas.\n";
} catch (Throwable $e) {
}

// Faixa de dias (days_max) em auto_dispatch_rules + historico unificado por cliente (user_dispatch_logs)
try {
    $colDaysMax = $pdo->query("SHOW COLUMNS FROM auto_dispatch_rules LIKE 'days_max'");
    if ($colDaysMax && $colDaysMax->fetch() === false) {
        $pdo->exec("ALTER TABLE auto_dispatch_rules ADD COLUMN days_max INT UNSIGNED NULL AFTER days_offset");
        // Atualiza regra padrao "after_expiry" para faixa de 1 a 10 dias vencido
        $pdo->exec("UPDATE auto_dispatch_rules SET days_offset = 1, days_max = 10, name = 'Retorno: Vencido de 1 a 10 dias (com cupom)' WHERE trigger_type = 'after_expiry' AND days_offset = 10 AND days_max IS NULL");
        echo "Coluna days_max adicionada em auto_dispatch_rules.\n";
    }
    $colTrigger = $pdo->query("SHOW COLUMNS FROM auto_dispatch_rules LIKE 'trigger_type'")->fetch();
    if ($colTrigger && !str_contains((string) ($colTrigger['Type'] ?? ''), 'never_subscribed')) {
        $pdo->exec("ALTER TABLE auto_dispatch_rules MODIFY COLUMN trigger_type ENUM('before_expiry', 'after_expiry', 'never_subscribed') NOT NULL");
        echo "Gatilho never_subscribed adicionado em auto_dispatch_rules.\n";
    }

    $pdo->exec("CREATE TABLE IF NOT EXISTS user_dispatch_logs (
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
    echo "Tabela user_dispatch_logs aplicada.\n";
} catch (Throwable $e) {
}

// Sistema de chamados de Suporte (cliente + fila do ADM)
try {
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
    echo "Tabelas de suporte (support_tickets/support_ticket_messages) aplicadas.\n";
} catch (Throwable $e) {
}

// Historico de uso por cliente (downloads/impressoes e envios por e-mail)
try {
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
    echo "Tabela user_usage_events aplicada.\n";
} catch (Throwable $e) {
}

// Pre-cadastros pendentes de confirmacao de codigo por e-mail (so cria em users apos confirmar)
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS pending_registrations (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        email VARCHAR(180) NOT NULL,
        name VARCHAR(120) NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        referred_by BIGINT UNSIGNED NULL,
        code_hash VARCHAR(64) NOT NULL,
        attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
        expires_at DATETIME NOT NULL,
        last_sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_pending_reg_email (email),
        KEY idx_pending_reg_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");
    echo "Tabela pending_registrations aplicada.\n";
} catch (Throwable $e) {
}

// =========================================================================
// ALISSON SECURITY SHIELD — 10 tabelas dedicadas de monitoramento e defesa
// =========================================================================
try {
    $pdo->exec("CREATE TABLE IF NOT EXISTS security_events (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        event_uid VARCHAR(40) NOT NULL,
        ip_address VARCHAR(45) NOT NULL,
        country VARCHAR(80) NULL,
        region VARCHAR(80) NULL,
        city VARCHAR(80) NULL,
        isp VARCHAR(160) NULL,
        asn VARCHAR(60) NULL,
        is_vpn_proxy TINYINT(1) NOT NULL DEFAULT 0,
        browser VARCHAR(80) NULL,
        os VARCHAR(80) NULL,
        device_category VARCHAR(30) NULL,
        user_agent VARCHAR(400) NULL,
        device_fingerprint_hash VARCHAR(64) NULL,
        user_id BIGINT UNSIGNED NULL,
        user_name VARCHAR(120) NULL,
        user_email VARCHAR(180) NULL,
        route VARCHAR(255) NOT NULL,
        http_method VARCHAR(12) NOT NULL DEFAULT 'GET',
        request_count INT UNSIGNED NOT NULL DEFAULT 1,
        response_code SMALLINT UNSIGNED NOT NULL DEFAULT 200,
        category VARCHAR(60) NOT NULL,
        title VARCHAR(200) NOT NULL,
        evidence_json MEDIUMTEXT NULL,
        risk_score TINYINT UNSIGNED NOT NULL DEFAULT 0,
        risk_level ENUM('low', 'moderate', 'high', 'critical') NOT NULL DEFAULT 'low',
        action_taken VARCHAR(80) NOT NULL DEFAULT 'logged',
        is_false_positive TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_sec_events_uid (event_uid),
        KEY idx_sec_events_created (created_at),
        KEY idx_sec_events_ip_created (ip_address, created_at),
        KEY idx_sec_events_risk (risk_level, created_at),
        KEY idx_sec_events_cat (category, created_at),
        KEY idx_sec_events_user (user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS security_rules (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        code VARCHAR(64) NOT NULL,
        name VARCHAR(160) NOT NULL,
        category VARCHAR(60) NOT NULL,
        description VARCHAR(400) NULL,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        mode ENUM('monitor', 'block', 'challenge') NOT NULL DEFAULT 'monitor',
        risk_weight TINYINT UNSIGNED NOT NULL DEFAULT 30,
        threshold_count INT UNSIGNED NOT NULL DEFAULT 1,
        window_seconds INT UNSIGNED NOT NULL DEFAULT 300,
        block_minutes INT UNSIGNED NOT NULL DEFAULT 30,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_sec_rules_code (code)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS security_incidents (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        incident_uid VARCHAR(40) NOT NULL,
        title VARCHAR(220) NOT NULL,
        category VARCHAR(60) NOT NULL,
        severity ENUM('low', 'moderate', 'high', 'critical') NOT NULL DEFAULT 'moderate',
        status ENUM('open', 'investigating', 'resolved', 'false_positive') NOT NULL DEFAULT 'open',
        primary_ip VARCHAR(45) NOT NULL,
        user_id BIGINT UNSIGNED NULL,
        user_email VARCHAR(180) NULL,
        events_count INT UNSIGNED NOT NULL DEFAULT 1,
        max_risk_score TINYINT UNSIGNED NOT NULL DEFAULT 0,
        summary TEXT NULL,
        resolution_note VARCHAR(500) NULL,
        first_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        resolved_at DATETIME NULL,
        PRIMARY KEY (id),
        UNIQUE KEY uq_sec_inc_uid (incident_uid),
        KEY idx_sec_inc_status (status, last_seen_at),
        KEY idx_sec_inc_ip (primary_ip, category)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS security_ip_blocks (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        ip_address VARCHAR(45) NOT NULL,
        list_type ENUM('block', 'allow') NOT NULL DEFAULT 'block',
        reason VARCHAR(300) NOT NULL,
        is_permanent TINYINT(1) NOT NULL DEFAULT 0,
        expires_at DATETIME NULL,
        created_by BIGINT UNSIGNED NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        unblocked_at DATETIME NULL,
        unblocked_by BIGINT UNSIGNED NULL,
        PRIMARY KEY (id),
        KEY idx_sec_ip_lookup (ip_address, list_type, unblocked_at),
        KEY idx_sec_ip_expires (expires_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS security_sessions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        token_hash_prefix VARCHAR(32) NOT NULL,
        token_hash VARCHAR(64) NOT NULL,
        user_id BIGINT UNSIGNED NOT NULL,
        ip_address VARCHAR(45) NOT NULL,
        user_agent VARCHAR(400) NULL,
        browser VARCHAR(80) NULL,
        os VARCHAR(80) NULL,
        device_category VARCHAR(30) NULL,
        device_fingerprint_hash VARCHAR(64) NULL,
        risk_score TINYINT UNSIGNED NOT NULL DEFAULT 0,
        revoked_at DATETIME NULL,
        last_seen_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_sec_sess_hash (token_hash),
        KEY idx_sec_sess_user (user_id, revoked_at),
        KEY idx_sec_sess_seen (last_seen_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS security_device_signals (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        session_hash VARCHAR(64) NULL,
        user_id BIGINT UNSIGNED NULL,
        ip_address VARCHAR(45) NOT NULL,
        signal_type VARCHAR(60) NOT NULL,
        signal_value_json TEXT NULL,
        confidence_weight TINYINT UNSIGNED NOT NULL DEFAULT 5,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_sec_sig_ip_time (ip_address, created_at),
        KEY idx_sec_sig_user_time (user_id, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS security_alerts (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        alert_uid VARCHAR(40) NOT NULL,
        event_id BIGINT UNSIGNED NULL,
        incident_id BIGINT UNSIGNED NULL,
        risk_level ENUM('low', 'moderate', 'high', 'critical') NOT NULL DEFAULT 'high',
        title VARCHAR(220) NOT NULL,
        body TEXT NOT NULL,
        group_key VARCHAR(160) NOT NULL,
        grouped_count INT UNSIGNED NOT NULL DEFAULT 1,
        channels_json VARCHAR(255) NULL,
        notification_id BIGINT UNSIGNED NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_sec_alert_uid (alert_uid),
        KEY idx_sec_alert_group (group_key, last_sent_at),
        KEY idx_sec_alert_created (created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS security_audit_logs (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        admin_user_id BIGINT UNSIGNED NOT NULL,
        admin_name VARCHAR(120) NOT NULL,
        action VARCHAR(80) NOT NULL,
        target_type VARCHAR(60) NULL,
        target_id VARCHAR(80) NULL,
        details_json TEXT NULL,
        ip_address VARCHAR(45) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_sec_audit_created (created_at),
        KEY idx_sec_audit_admin (admin_user_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS security_honeypots (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        slug VARCHAR(80) NOT NULL,
        path_pattern VARCHAR(180) NOT NULL,
        resource_type VARCHAR(40) NOT NULL DEFAULT 'endpoint',
        description VARCHAR(300) NOT NULL,
        enabled TINYINT(1) NOT NULL DEFAULT 1,
        hit_count INT UNSIGNED NOT NULL DEFAULT 0,
        last_hit_at DATETIME NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uq_sec_hp_slug (slug)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    $pdo->exec("CREATE TABLE IF NOT EXISTS security_settings (
        id TINYINT UNSIGNED NOT NULL DEFAULT 1,
        shield_enabled TINYINT(1) NOT NULL DEFAULT 1,
        enforcement_mode ENUM('monitor', 'balanced', 'strict') NOT NULL DEFAULT 'monitor',
        alert_min_level ENUM('low', 'moderate', 'high', 'critical') NOT NULL DEFAULT 'high',
        notify_popup TINYINT(1) NOT NULL DEFAULT 1,
        notify_panel TINYINT(1) NOT NULL DEFAULT 1,
        notify_push TINYINT(1) NOT NULL DEFAULT 1,
        notify_email TINYINT(1) NOT NULL DEFAULT 0,
        notify_email_to VARCHAR(180) NULL,
        notify_whatsapp_webhook VARCHAR(300) NULL,
        alert_group_window_sec INT UNSIGNED NOT NULL DEFAULT 300,
        retention_days INT UNSIGNED NOT NULL DEFAULT 90,
        admin_2fa_enabled TINYINT(1) NOT NULL DEFAULT 0,
        admin_2fa_secret_encrypted TEXT NULL,
        download_limit_per_hour INT UNSIGNED NOT NULL DEFAULT 40,
        api_rate_limit_per_min INT UNSIGNED NOT NULL DEFAULT 180,
        login_max_attempts_15m INT UNSIGNED NOT NULL DEFAULT 10,
        auto_temp_block_minutes INT UNSIGNED NOT NULL DEFAULT 30,
        user_warning_enabled TINYINT(1) NOT NULL DEFAULT 1,
        user_warning_max_strikes TINYINT UNSIGNED NOT NULL DEFAULT 3,
        user_warning_auto_block TINYINT(1) NOT NULL DEFAULT 1,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    foreach ([
        'user_warning_enabled TINYINT(1) NOT NULL DEFAULT 1',
        'user_warning_max_strikes TINYINT UNSIGNED NOT NULL DEFAULT 3',
        'user_warning_auto_block TINYINT(1) NOT NULL DEFAULT 1',
    ] as $colDef) {
        try {
            $pdo->exec("ALTER TABLE security_settings ADD COLUMN {$colDef}");
        } catch (Throwable) {
        }
    }

    $pdo->exec("CREATE TABLE IF NOT EXISTS security_user_warnings (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
        user_id BIGINT UNSIGNED NULL,
        ip_address VARCHAR(45) NOT NULL,
        strike_number TINYINT UNSIGNED NOT NULL DEFAULT 1,
        max_strikes TINYINT UNSIGNED NOT NULL DEFAULT 3,
        category VARCHAR(60) NOT NULL,
        event_uid VARCHAR(40) NOT NULL,
        title VARCHAR(200) NOT NULL,
        message TEXT NOT NULL,
        blocked_account TINYINT(1) NOT NULL DEFAULT 0,
        appeal_message TEXT NULL,
        appeal_status ENUM('none', 'pending', 'approved', 'rejected') NOT NULL DEFAULT 'none',
        appeal_submitted_at DATETIME NULL,
        acknowledged_at DATETIME NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_sec_warn_user (user_id, acknowledged_at, created_at),
        KEY idx_sec_warn_ip (ip_address, acknowledged_at, created_at)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci");

    foreach ([
        'appeal_message TEXT NULL',
        "appeal_status ENUM('none', 'pending', 'approved', 'rejected') NOT NULL DEFAULT 'none'",
        'appeal_submitted_at DATETIME NULL',
    ] as $warnCol) {
        try {
            $pdo->exec("ALTER TABLE security_user_warnings ADD COLUMN {$warnCol}");
        } catch (Throwable) {
        }
    }

    echo "Tabelas do Alisson Security Shield aplicadas.\n";
} catch (Throwable $e) {
}

echo "Schema aplicado com sucesso.\n";
