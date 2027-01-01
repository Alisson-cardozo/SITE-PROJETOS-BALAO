<?php

declare(strict_types=1);

namespace App\Services;

use App\Support\Db;
use Throwable;

/**
 * Notificacoes internas do admin. Hoje so tem um tipo ('pagamento'): a cada
 * venda aprovada, registra uma linha em `notificacoes` (pro historico na aba
 * Notificacoes) e dispara um Web Push pros dispositivos do admin. Falha de push
 * nunca quebra o fluxo de pagamento (tudo em try/catch no chamador).
 */
final class NotificacaoService
{
    private const METODO_LABEL = [
        'pix' => 'Pix',
        'cartao' => 'Cartão de crédito',
    ];

    /**
     * @param array{id:int, nome:string, valor:float, dias_acesso:int} $plano
     */
    public function criarPagamentoNotificacao(
        int $userId,
        array $plano,
        float $valor,
        string $metodo,
        int $pagamentoId
    ): void {
        $user = (new UserService())->findById($userId);
        $clienteNome = (string) ($user['name'] ?? 'Cliente');
        $clienteEmail = (string) ($user['email'] ?? '');
        $metodoLabel = self::METODO_LABEL[$metodo] ?? $metodo;
        $valorFmt = 'R$ ' . number_format($valor, 2, ',', '.');

        $titulo = '💰 Venda aprovada — ' . $clienteNome;
        $mensagem = $plano['nome'] . ' • ' . $metodoLabel . ' • ' . $valorFmt;

        $dados = [
            'cliente_nome' => $clienteNome,
            'cliente_email' => $clienteEmail,
            'plano_nome' => $plano['nome'],
            'valor' => $valor,
            'metodo' => $metodo,
            'metodo_label' => $metodoLabel,
            'pagamento_id' => $pagamentoId,
        ];

        Db::connection()->prepare(
            "INSERT INTO notificacoes (tipo, titulo, mensagem, dados_json)
             VALUES ('pagamento', :titulo, :mensagem, :dados)"
        )->execute([
            'titulo' => $titulo,
            'mensagem' => $mensagem,
            'dados' => json_encode($dados, JSON_UNESCAPED_UNICODE),
        ]);

        try {
            (new WebPushService())->sendToAdmins([
                'title' => $titulo,
                'body' => $mensagem,
                'data' => ['tipo' => 'pagamento', 'url' => '/', 'pagamento_id' => $pagamentoId],
            ]);
        } catch (Throwable $e) {
            // Push e best-effort: o historico ja foi salvo, entao o admin ve mesmo
            // que o envio falhe. Nao propaga.
        }
    }

    /**
     * Notifica o admin de uma venda de MOLDE sob encomenda (pago via Pix/cartao,
     * ou cortesia). Registra no historico + dispara Web Push. Best-effort.
     *
     * @param array<string,mixed> $pedido linha de solicitacoes_molde
     */
    public function criarMoldeNotificacao(array $pedido): void
    {
        $modelo = (string) ($pedido['modelo_nome'] ?? 'Molde');
        $email = (string) ($pedido['email'] ?? '');
        $valor = (float) ($pedido['valor'] ?? 0);
        $tamanho = (float) ($pedido['tamanho_cm'] ?? 0);
        $valorFmt = 'R$ ' . number_format($valor, 2, ',', '.');

        $titulo = '🔨 Venda de molde — ' . $modelo;
        $partes = [$valorFmt];
        if ($tamanho > 0) {
            $partes[] = rtrim(rtrim(number_format($tamanho, 2, ',', '.'), '0'), ',') . ' cm';
        }
        if ($email !== '') {
            $partes[] = $email;
        }
        $mensagem = implode(' • ', $partes);

        $dados = [
            'solicitacao_id' => (int) ($pedido['id'] ?? 0),
            'modelo_nome' => $modelo,
            'cliente_email' => $email,
            'valor' => $valor,
            'tamanho_cm' => $tamanho,
            'chave' => (string) ($pedido['chave_unica'] ?? ''),
        ];

        Db::connection()->prepare(
            "INSERT INTO notificacoes (tipo, titulo, mensagem, dados_json)
             VALUES ('molde', :titulo, :mensagem, :dados)"
        )->execute([
            'titulo' => $titulo,
            'mensagem' => $mensagem,
            'dados' => json_encode($dados, JSON_UNESCAPED_UNICODE),
        ]);

        try {
            (new WebPushService())->sendToAdmins([
                'title' => $titulo,
                'body' => $mensagem,
                'data' => ['tipo' => 'molde', 'url' => '/', 'solicitacao_id' => (int) ($pedido['id'] ?? 0)],
            ]);
        } catch (Throwable $e) {
            // Push e best-effort: o historico ja foi salvo.
        }
    }

    /**
     * Notifica o admin de um NOVO CLIENTE cadastrado no sistema.
     */
    public function criarCadastroNotificacao(int $userId, string $nome, string $email, ?string $referredByName = null): void
    {
        $titulo = '👤 Novo cliente cadastrado — ' . $nome;
        $mensagem = $email;
        if ($referredByName !== null && $referredByName !== '') {
            $mensagem .= ' • Indicado por ' . $referredByName;
        }

        $dados = [
            'user_id' => $userId,
            'cliente_nome' => $nome,
            'cliente_email' => $email,
            'indicado_por' => $referredByName,
        ];

        $this->insertAndPush(
            'cadastro',
            $titulo,
            $mensagem,
            $dados,
            ['tipo' => 'cadastro', 'url' => '/', 'user_id' => $userId]
        );
    }

    /**
     * Notifica o admin quando um cliente compra CREDITOS de logo.
     */
    public function criarCreditoNotificacao(
        int $userId,
        string $pacoteNome,
        float $valor,
        int $creditos,
        string $metodo,
        int $pagamentoId
    ): void {
        $user = (new UserService())->findById($userId);
        $clienteNome = (string) ($user['name'] ?? 'Cliente');
        $clienteEmail = (string) ($user['email'] ?? '');
        $metodoLabel = self::METODO_LABEL[$metodo] ?? $metodo;
        $valorFmt = 'R$ ' . number_format($valor, 2, ',', '.');

        $titulo = '🪙 Créditos comprados — ' . $clienteNome;
        $mensagem = $pacoteNome . ' • ' . $metodoLabel . ' • ' . $valorFmt;

        $dados = [
            'cliente_nome' => $clienteNome,
            'cliente_email' => $clienteEmail,
            'plano_nome' => $pacoteNome,
            'creditos' => $creditos,
            'valor' => $valor,
            'metodo' => $metodo,
            'metodo_label' => $metodoLabel,
            'pagamento_id' => $pagamentoId,
        ];

        $this->insertAndPush(
            'credito',
            $titulo,
            $mensagem,
            $dados,
            ['tipo' => 'credito', 'url' => '/', 'pagamento_id' => $pagamentoId]
        );
    }

    /**
     * Notifica o admin de uma venda de assinatura de PRESTADOR DE SERVICO.
     */
    public function criarPrestadorNotificacao(int $userId, string $nome, float $valor, string $metodo, int $pagamentoId): void
    {
        $user = (new UserService())->findById($userId);
        $clienteEmail = (string) ($user['email'] ?? '');
        $metodoLabel = self::METODO_LABEL[$metodo] ?? $metodo;
        $valorFmt = 'R$ ' . number_format($valor, 2, ',', '.');

        $titulo = '🛠️ Prestador ativado — ' . $nome;
        $mensagem = 'Mensalidade Prestador • ' . $metodoLabel . ' • ' . $valorFmt;

        $dados = [
            'cliente_nome' => $nome,
            'cliente_email' => $clienteEmail,
            'plano_nome' => 'Prestador de Serviço (30 dias)',
            'valor' => $valor,
            'metodo' => $metodo,
            'metodo_label' => $metodoLabel,
            'pagamento_id' => $pagamentoId,
        ];

        $this->insertAndPush(
            'prestador',
            $titulo,
            $mensagem,
            $dados,
            ['tipo' => 'prestador', 'url' => '/', 'pagamento_id' => $pagamentoId]
        );
    }

    /**
     * Notifica o admin quando um NOVO AFILIADO ativa seu cadastro / salva dados bancarios.
     */
    public function criarAfiliadoNotificacao(int $userId, string $nome, string $email, string $codigo): void
    {
        $titulo = '🤝 Novo afiliado — ' . $nome;
        $mensagem = $email . ' • Código ' . $codigo;

        $dados = [
            'user_id' => $userId,
            'cliente_nome' => $nome,
            'cliente_email' => $email,
            'affiliate_code' => $codigo,
        ];

        $this->insertAndPush(
            'afiliado',
            $titulo,
            $mensagem,
            $dados,
            ['tipo' => 'afiliado', 'url' => '/', 'user_id' => $userId]
        );
    }

    /**
     * Notifica o admin quando um afiliado solicita saque de comissao.
     */
    public function criarSaqueAfiliadoNotificacao(int $userId, string $nome, string $email, float $valor, string $pixKey): void
    {
        $valorFmt = 'R$ ' . number_format($valor, 2, ',', '.');
        $titulo = '💸 Saque de afiliado — ' . $nome;
        $mensagem = $valorFmt . ' • Pix: ' . $pixKey;

        $dados = [
            'user_id' => $userId,
            'cliente_nome' => $nome,
            'cliente_email' => $email,
            'plano_nome' => 'Solicitação de saque Pix: ' . $pixKey,
            'valor' => $valor,
            'metodo' => 'pix',
            'metodo_label' => 'Pix',
        ];

        $this->insertAndPush(
            'afiliado_saque',
            $titulo,
            $mensagem,
            $dados,
            ['tipo' => 'afiliado_saque', 'url' => '/', 'user_id' => $userId]
        );
    }

    /**
     * Notifica o admin (historico interno + sino + Web Push no app) quando um cliente
     * abre um novo chamado de Suporte ou envia nova mensagem num chamado aberto.
     */
    public function criarSuporteNotificacao(
        int $ticketId,
        int $userId,
        string $clienteNome,
        string $clienteEmail,
        string $categoriaLabel,
        string $assunto,
        bool $isReply = false
    ): void {
        $nomeLimpo = trim($clienteNome) !== '' ? trim($clienteNome) : 'Cliente';
        $assuntoCurto = mb_strimwidth(trim($assunto), 0, 110, '…');

        $titulo = $isReply
            ? "💬 Resposta no Suporte (#{$ticketId}) — {$nomeLimpo}"
            : "🎫 Novo chamado no Suporte (#{$ticketId}) — {$nomeLimpo}";
        $mensagem = "{$categoriaLabel} • {$assuntoCurto}";

        $dados = [
            'ticket_id' => $ticketId,
            'user_id' => $userId,
            'cliente_nome' => $nomeLimpo,
            'cliente_email' => $clienteEmail,
            'categoria_label' => $categoriaLabel,
            'assunto' => $assuntoCurto,
            'is_reply' => $isReply,
        ];

        $this->insertAndPush(
            'suporte',
            $titulo,
            $mensagem,
            $dados,
            ['tipo' => 'suporte', 'url' => '/', 'ticket_id' => $ticketId, 'user_id' => $userId]
        );
    }

    /**
     * Notifica o superadmin (histórico em `notificacoes`, pop-up em tempo real e Web Push PWA)
     * sobre eventos detectados pelo ALISSON SECURITY SHIELD.
     * Retorna o ID inserido na tabela `notificacoes` (ou null se falhar).
     *
     * @param array<string,mixed> $dados
     */
    public function criarSegurancaNotificacao(
        string $titulo,
        string $mensagem,
        array $dados,
        bool $sendPush = true
    ): ?int {
        $pdo = Db::connection();
        $pdo->prepare(
            'INSERT INTO notificacoes (tipo, titulo, mensagem, dados_json)
             VALUES (:tipo, :titulo, :mensagem, :dados)'
        )->execute([
            'tipo' => 'seguranca',
            'titulo' => mb_strimwidth($titulo, 0, 180, '…'),
            'mensagem' => mb_strimwidth($mensagem, 0, 480, '…'),
            'dados' => json_encode($dados, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        ]);
        $notifId = (int) $pdo->lastInsertId();

        if ($sendPush) {
            try {
                (new WebPushService())->sendToAdmins([
                    'title' => $titulo,
                    'body' => $mensagem,
                    'data' => [
                        'tipo' => 'seguranca',
                        'url' => '/',
                        'notification_id' => $notifId,
                        'risk_level' => (string) ($dados['risk_level'] ?? 'high'),
                    ],
                ]);
            } catch (Throwable) {
                // Push e best-effort: o historico e o pop-up ja estao garantidos.
            }
        }

        return $notifId > 0 ? $notifId : null;
    }

    /** @param array<string,mixed> $dados @param array<string,mixed> $pushData */
    private function insertAndPush(string $tipo, string $titulo, string $mensagem, array $dados, array $pushData): void
    {
        Db::connection()->prepare(
            'INSERT INTO notificacoes (tipo, titulo, mensagem, dados_json)
             VALUES (:tipo, :titulo, :mensagem, :dados)'
        )->execute([
            'tipo' => $tipo,
            'titulo' => $titulo,
            'mensagem' => $mensagem,
            'dados' => json_encode($dados, JSON_UNESCAPED_UNICODE),
        ]);

        try {
            (new WebPushService())->sendToAdmins([
                'title' => $titulo,
                'body' => $mensagem,
                'data' => $pushData,
            ]);
        } catch (Throwable) {
            // Push e best-effort: historico ja foi salvo
        }
    }

    /** @return array<int,array<string,mixed>> */
    public function listar(int $limit = 100): array
    {
        $stmt = Db::connection()->prepare(
            'SELECT * FROM notificacoes ORDER BY created_at DESC, id DESC LIMIT :limit'
        );
        $stmt->bindValue('limit', $limit, \PDO::PARAM_INT);
        $stmt->execute();

        return array_map([$this, 'toPublicArray'], $stmt->fetchAll());
    }

    /** @return array<int,array<string,mixed>> */
    public function pendentes(): array
    {
        $rows = Db::connection()
            ->query('SELECT * FROM notificacoes WHERE lida = 0 ORDER BY created_at DESC, id DESC')
            ->fetchAll();

        return array_map([$this, 'toPublicArray'], $rows);
    }

    public function marcarLida(int $id): void
    {
        Db::connection()
            ->prepare('UPDATE notificacoes SET lida = 1, lida_em = NOW() WHERE id = :id')
            ->execute(['id' => $id]);
    }

    public function marcarTodasLidas(): void
    {
        Db::connection()->exec('UPDATE notificacoes SET lida = 1, lida_em = NOW() WHERE lida = 0');
    }

    /** @param array<string,mixed> $row */
    private function toPublicArray(array $row): array
    {
        return [
            'id' => (int) $row['id'],
            'tipo' => (string) $row['tipo'],
            'titulo' => (string) $row['titulo'],
            'mensagem' => (string) $row['mensagem'],
            'dados' => $row['dados_json'] !== null ? json_decode((string) $row['dados_json'], true) : null,
            'lida' => (bool) $row['lida'],
            'created_at' => (string) $row['created_at'],
        ];
    }
}
