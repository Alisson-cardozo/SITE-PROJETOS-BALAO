<?php

declare(strict_types=1);

namespace App\Support;

use RuntimeException;

/**
 * Cliente IMAP em PHP puro (sem exigir extensao php-imap) para ler mensagens de
 * retorno/bounce ("Mail Delivery Subsystem" / "Delivery Status Notification")
 * direto da conta do Gmail via SSL/TLS (imap.gmail.com:993), em modo SOMENTE
 * LEITURA (EXAMINE + BODY.PEEK — nunca marca e-mails como lidos nem altera nada).
 *
 * Usa X-GM-RAW (indice de busca instantanea do Gmail) + UID FETCH em lote
 * (50 mensagens por comando) para responder em poucos segundos mesmo em caixas
 * com dezenas de milhares de e-mails.
 */
final class GmailImapScanner
{
    /** @var resource|null */
    private $socket = null;
    private int $tagCounter = 0;

    public function __construct(
        private readonly string $host,
        private readonly int $port,
        private readonly string $username,
        private readonly string $password,
        private readonly int $timeoutSeconds = 20,
    ) {
    }

    /**
     * Testa a conexao IMAP e autenticacao no Gmail (nao modifica a caixa).
     *
     * @return array{ok:bool, mailbox:string, message:string}
     */
    public function testConnection(): array
    {
        $this->connect();
        try {
            $mailbox = $this->detectAllMailOrInbox();
            $this->examine($mailbox);
            return [
                'ok' => true,
                'mailbox' => $mailbox,
                'message' => "Conexão IMAP com {$this->username} validada com sucesso (pasta: {$mailbox}).",
            ];
        } finally {
            $this->disconnect();
        }
    }

    /**
     * Varre mensagens de retorno (Mail Delivery Subsystem / bounces) no Gmail.
     *
     * @param int $days Janela em dias (0 = todo o historico disponivel, limitado a $maxMessages)
     * @param int $maxMessages Limite maximo de mensagens de bounce analisadas por varredura
     * @return array{
     *   mailbox: string,
     *   messages_scanned: int,
     *   bounces: array<string, array{
     *     email: string,
     *     bounce_type: string,
     *     reason: string,
     *     smtp_code: ?string,
     *     gmail_subject: ?string,
     *     bounced_at: ?string
     *   }>
     * }
     */
    public function scanBounces(int $days = 90, int $maxMessages = 250): array
    {
        $this->connect();
        $ownEmail = strtolower(trim($this->username));

        try {
            $mailbox = $this->detectAllMailOrInbox();
            $this->examine($mailbox);

            $uids = $this->searchBounceUids($days);
            rsort($uids, SORT_NUMERIC);
            if ($maxMessages > 0 && count($uids) > $maxMessages) {
                $uids = array_slice($uids, 0, $maxMessages);
            }

            /** @var array<string, array{email:string, bounce_type:string, reason:string, smtp_code:?string, gmail_subject:?string, bounced_at:?string}> $bounces */
            $bounces = [];
            $scanned = 0;

            // Busca em lote (chunks de 50 UIDs por comando IMAP) para ser 20x mais rapido
            foreach (array_chunk($uids, 50) as $chunk) {
                $batch = $this->fetchBounceBatch($chunk);
                foreach ($batch as $msg) {
                    $scanned++;
                    $parsedList = $this->parseBounceMessage(
                        $msg['headers'],
                        $msg['body'],
                        $msg['internal_date'],
                        $ownEmail
                    );
                    foreach ($parsedList as $item) {
                        $key = $item['email'];
                        if (!isset($bounces[$key])) {
                            $bounces[$key] = $item;
                        } elseif ($bounces[$key]['bounce_type'] === 'erro_entrega' && $item['bounce_type'] !== 'erro_entrega') {
                            $bounces[$key] = $item;
                        }
                    }
                }
            }

            return [
                'mailbox' => $mailbox,
                'messages_scanned' => $scanned,
                'bounces' => $bounces,
            ];
        } finally {
            $this->disconnect();
        }
    }

    /**
     * Usa X-GM-RAW (busca instantanea indexada do Gmail) com fallback para IMAP padrao.
     *
     * @return array<int,int>
     */
    private function searchBounceUids(int $days): array
    {
        $gmQuery = '(from:mailer-daemon OR from:postmaster OR subject:"Delivery Status Notification" OR subject:"Undelivered" OR subject:"Falha na entrega")';
        if ($days > 0) {
            $gmQuery .= ' newer_than:' . $days . 'd';
        }

        $gmRes = $this->command('UID SEARCH X-GM-RAW ' . $this->quote($gmQuery));
        if ($gmRes['ok']) {
            return $this->parseSearchUids($gmRes['lines']);
        }

        // Fallback IMAP padrao (caso nao seja servidor Gmail)
        $sinceClause = $days > 0 ? ('SINCE ' . date('d-M-Y', time() - ($days * 86400)) . ' ') : '';
        $uidSet = [];
        foreach ([$sinceClause . 'FROM "mailer-daemon"', $sinceClause . 'FROM "postmaster"'] as $q) {
            $res = $this->command('UID SEARCH ' . trim($q));
            if ($res['ok']) {
                foreach ($this->parseSearchUids($res['lines']) as $uid) {
                    $uidSet[$uid] = true;
                }
            }
        }
        return array_keys($uidSet);
    }

    /**
     * @param array<int,string> $lines
     * @return array<int,int>
     */
    private function parseSearchUids(array $lines): array
    {
        $uids = [];
        foreach ($lines as $line) {
            if (preg_match('/^\*\s+SEARCH\s+(.*)$/i', trim($line), $m)) {
                $nums = preg_split('/\s+/', trim($m[1]));
                if (is_array($nums)) {
                    foreach ($nums as $n) {
                        if (ctype_digit($n)) {
                            $uids[] = (int) $n;
                        }
                    }
                }
            }
        }
        return array_values(array_unique($uids));
    }

    /**
     * Busca headers + inicio do corpo (4 KB — suficiente para o resumo do Gmail e bloco DSN)
     * de ate 50 UIDs em um UNICO comando IMAP.
     *
     * @param array<int,int> $uids
     * @return array<int, array{uid:int, headers:string, body:string, internal_date:?string}>
     */
    private function fetchBounceBatch(array $uids): array
    {
        if ($uids === []) {
            return [];
        }
        $uidList = implode(',', $uids);
        $cmd = "UID FETCH {$uidList} (UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE X-FAILED-RECIPIENTS)] BODY.PEEK[TEXT]<0.4096>)";
        $tag = 'A' . str_pad((string) (++$this->tagCounter), 4, '0', STR_PAD_LEFT);
        $this->writeRaw("{$tag} {$cmd}\r\n");

        $messages = [];
        $current = null;

        while (true) {
            $line = $this->readLine();
            if ($line === '') {
                break;
            }

            if (str_starts_with($line, $tag . ' ')) {
                break;
            }

            // Inicio de um novo item: * 123 FETCH (...)
            if (preg_match('/^\*\s+\d+\s+FETCH\s+\(/i', $line)) {
                if ($current !== null) {
                    $messages[] = $current;
                }
                $current = [
                    'uid' => 0,
                    'headers' => '',
                    'body' => '',
                    'internal_date' => null,
                ];
            }

            if ($current === null) {
                continue;
            }

            $segment = $line;
            while (true) {
                if ($current['uid'] === 0 && preg_match('/\bUID\s+(\d+)/i', $segment, $um)) {
                    $current['uid'] = (int) $um[1];
                }
                if ($current['internal_date'] === null && preg_match('/INTERNALDATE\s+"([^"]+)"/i', $segment, $dm)) {
                    $ts = strtotime($dm[1]);
                    if ($ts !== false) {
                        $current['internal_date'] = date('Y-m-d H:i:s', $ts);
                    }
                }

                if (preg_match('/^(.*)\{(\d+)\}\r?\n$/s', $segment, $litMatch)) {
                    $prefix = (string) $litMatch[1];
                    $len = (int) $litMatch[2];
                    $data = $this->readExact($len);

                    if (stripos($prefix, 'HEADER') !== false) {
                        $current['headers'] = $data;
                    } elseif (stripos($prefix, 'TEXT') !== false) {
                        $current['body'] = $data;
                    } elseif ($current['headers'] === '') {
                        $current['headers'] = $data;
                    } else {
                        $current['body'] = $data;
                    }

                    $continuation = $this->readLine();
                    if ($continuation === '') {
                        break;
                    }
                    $segment = $continuation;
                    continue;
                }

                break;
            }
        }

        if ($current !== null) {
            $messages[] = $current;
        }

        // Mantem ordem dos mais recentes (maior UID primeiro)
        usort($messages, static fn (array $a, array $b): int => $b['uid'] <=> $a['uid']);

        return $messages;
    }

    private function connect(): void
    {
        if ($this->username === '' || $this->password === '') {
            throw new RuntimeException('Credenciais do Gmail não configuradas.');
        }

        $context = stream_context_create([
            'ssl' => [
                'verify_peer' => true,
                'verify_peer_name' => true,
                'allow_self_signed' => false,
            ],
        ]);

        $address = 'ssl://' . $this->host . ':' . $this->port;
        $socket = @stream_socket_client(
            $address,
            $errno,
            $errstr,
            $this->timeoutSeconds,
            STREAM_CLIENT_CONNECT,
            $context
        );

        if (!is_resource($socket)) {
            throw new RuntimeException("Falha ao conectar no Gmail IMAP ({$this->host}:{$this->port}): {$errstr} ({$errno}).");
        }

        stream_set_timeout($socket, $this->timeoutSeconds);
        $this->socket = $socket;

        // Greeting inicial (* OK ...)
        $greeting = $this->readLine();
        if (!str_starts_with($greeting, '* OK')) {
            $this->disconnect();
            throw new RuntimeException('Servidor IMAP não respondeu corretamente: ' . trim($greeting));
        }

        // Login
        $res = $this->command('LOGIN ' . $this->quote($this->username) . ' ' . $this->quote($this->password));
        if (!$res['ok']) {
            $this->disconnect();
            throw new RuntimeException(
                'Falha ao autenticar no Gmail. Verifique o e-mail e a Senha de App (16 caracteres) e confirme se o IMAP está liberado na conta Gmail.'
            );
        }
    }

    private function disconnect(): void
    {
        if (is_resource($this->socket)) {
            try {
                $this->writeRaw("ZZZ LOGOUT\r\n");
            } catch (\Throwable) {
            }
            @fclose($this->socket);
        }
        $this->socket = null;
    }

    /** Descobre a pasta "Todos os e-mails" (\All) do Gmail independente do idioma, com fallback para INBOX. */
    private function detectAllMailOrInbox(): string
    {
        $res = $this->command('LIST "" "*"');
        if ($res['ok']) {
            foreach ($res['lines'] as $line) {
                if (stripos($line, '\\All') !== false) {
                    if (preg_match('/"([^"]+)"\s*$/', trim($line), $m)) {
                        return $m[1];
                    }
                    $parts = preg_split('/\s+/', trim($line));
                    if (is_array($parts) && $parts !== []) {
                        $last = trim((string) end($parts), '"');
                        if ($last !== '') {
                            return $last;
                        }
                    }
                }
            }
        }
        return 'INBOX';
    }

    private function examine(string $mailbox): void
    {
        $res = $this->command('EXAMINE ' . $this->quote($mailbox));
        if (!$res['ok']) {
            if (strtoupper($mailbox) !== 'INBOX') {
                $fallback = $this->command('EXAMINE "INBOX"');
                if ($fallback['ok']) {
                    return;
                }
            }
            throw new RuntimeException("Não foi possível abrir a pasta {$mailbox} no Gmail.");
        }
    }

    /**
     * @return array<int, array{email:string, bounce_type:string, reason:string, smtp_code:?string, gmail_subject:?string, bounced_at:?string}>
     */
    private function parseBounceMessage(string $rawHeaders, string $rawBody, ?string $internalDate, string $ownEmail): array
    {
        $unfoldedHeaders = preg_replace("/\r?\n[ \t]+/", ' ', $rawHeaders) ?? $rawHeaders;

        $from = $this->extractHeader($unfoldedHeaders, 'From');
        $subject = $this->decodeMimeWords($this->extractHeader($unfoldedHeaders, 'Subject'));
        $dateHeader = $this->extractHeader($unfoldedHeaders, 'Date');
        $xFailed = $this->extractHeader($unfoldedHeaders, 'X-Failed-Recipients');

        $bouncedAt = $internalDate;
        if ($bouncedAt === null && $dateHeader !== '') {
            $ts = strtotime($dateHeader);
            if ($ts !== false) {
                $bouncedAt = date('Y-m-d H:i:s', $ts);
            }
        }

        // Confirma que a mensagem realmente parece um retorno de falha de entrega
        $isBounceSender = (bool) preg_match('/mailer-daemon|postmaster|mail delivery|delivery subsystem/i', $from);
        $isBounceSubject = (bool) preg_match('/delivery status notification|undelivered|mail delivery failed|returned mail|failure notice|address not found|falha na entrega|não foi entregue|nao foi entregue/i', $subject);
        if (!$isBounceSender && !$isBounceSubject && $xFailed === '') {
            return [];
        }

        $decodedBody = $this->decodeBodyForParsing($rawBody);

        $emails = [];

        // 1. Cabecalho X-Failed-Recipients (Gmail coloca exatamente o destinatario falho aqui)
        if ($xFailed !== '') {
            foreach ($this->extractEmails($xFailed) as $em) {
                $emails[$em] = true;
            }
        }

        // 2. Campos RFC 3464 (message/delivery-status): Final-Recipient / Original-Recipient
        if (preg_match_all('/(?:Final-Recipient|Original-Recipient)\s*:\s*(?:rfc822\s*;\s*)?([^\r\n;]+)/i', $decodedBody, $m)) {
            foreach ($m[1] as $candidate) {
                foreach ($this->extractEmails($candidate) as $em) {
                    $emails[$em] = true;
                }
            }
        }

        // 3. Padroes textuais do Gmail (PT/EN)
        if ($emails === []) {
            $patterns = [
                '/(?:wasn\'t delivered to|could not be delivered to|não foi entregue a|nao foi entregue a|não foi entregue para|nao foi entregue para|message to|mensagem para)\s+<?([a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,})>?/i',
                '/(?:address not found|endereço não foi encontrado|endereco nao foi encontrado|não existe|nao existe)[^@]{0,140}?([a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,})/i',
                '/([a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,})\s*(?:wasn\'t found|não foi encontrado|nao foi encontrado|does not exist)/i',
            ];
            foreach ($patterns as $pat) {
                if (preg_match_all($pat, $decodedBody, $mm)) {
                    foreach ($mm[1] as $em) {
                        $emails[strtolower(trim($em))] = true;
                    }
                }
            }
        }

        $filteredEmails = [];
        foreach (array_keys($emails) as $em) {
            if ($em === $ownEmail) {
                continue;
            }
            if (preg_match('/^(mailer-daemon|postmaster|no-reply|noreply|bounce)@/i', $em)) {
                continue;
            }
            if (filter_var($em, FILTER_VALIDATE_EMAIL) === false) {
                continue;
            }
            $filteredEmails[] = $em;
        }

        if ($filteredEmails === []) {
            return [];
        }

        [$bounceType, $smtpCode, $reason] = $this->classifyBounce($decodedBody, $subject);

        $results = [];
        foreach ($filteredEmails as $em) {
            $results[] = [
                'email' => $em,
                'bounce_type' => $bounceType,
                'reason' => $reason,
                'smtp_code' => $smtpCode,
                'gmail_subject' => $subject !== '' ? mb_strimwidth($subject, 0, 240, '...') : null,
                'bounced_at' => $bouncedAt,
            ];
        }

        return $results;
    }

    /** @return array{0:string, 1:?string, 2:string} [bounceType, smtpCode, humanReason] */
    private function classifyBounce(string $body, string $subject): array
    {
        $smtpCode = null;
        if (preg_match('/Diagnostic-Code\s*:\s*smtp\s*;\s*([^\r\n]+(?:\r?\n[ \t]+[^\r\n]+)*)/i', $body, $diagMatch)) {
            $diag = trim(preg_replace('/\s+/', ' ', $diagMatch[1]) ?? $diagMatch[1]);
        } else {
            $diag = '';
        }

        if (preg_match('/\b(5\d{2}\s+5\.\d+\.\d+|5\.\d+\.\d+|550|551|552|553|554|450|451|452)\b/', $diag !== '' ? $diag : $body, $codeMatch)) {
            $smtpCode = $codeMatch[1];
        }

        $haystack = strtolower($diag . ' ' . $subject . ' ' . substr($body, 0, 4000));

        if (preg_match('/5\.1\.2|dns error|domain name not found|nxdomain|host not found|couldn\'t find host|no mx record|não foi possível encontrar o domínio|nao foi possivel encontrar o dominio/', $haystack)) {
            $detail = $diag !== '' ? ' (' . mb_strimwidth($diag, 0, 180, '...') . ')' : '';
            return ['dominio_invalido', $smtpCode ?? '5.1.2', 'Domínio de e-mail não existe' . $detail];
        }

        if (preg_match('/5\.1\.1|550|551|553|address not found|does not exist|user unknown|no such user|unknown user|mailbox unavailable|mailbox not found|recipient rejected|invalid recipient|account disabled|no mailbox|wasn\'t found|não foi encontrado|nao foi encontrado|não existe|nao existe|endereço não encontrado|endereco nao encontrado/', $haystack)) {
            $detail = $diag !== '' ? ' (' . mb_strimwidth($diag, 0, 180, '...') . ')' : '';
            return ['inexistente', $smtpCode ?? '550 5.1.1', 'E-mail inexistente / endereço não encontrado' . $detail];
        }

        if (preg_match('/5\.2\.2|mailbox full|over quota|quota exceeded|caixa de entrada .* cheia|espaço insuficiente/', $haystack)) {
            return ['erro_entrega', $smtpCode ?? '5.2.2', 'Caixa de entrada do destinatário está cheia'];
        }

        $snippet = $diag !== '' ? mb_strimwidth($diag, 0, 220, '...') : 'E-mail devolvido pelo servidor do destinatário';
        return ['erro_entrega', $smtpCode, $snippet];
    }

    private function decodeBodyForParsing(string $rawBody): string
    {
        $text = quoted_printable_decode($rawBody);

        if (preg_match_all('/Content-Transfer-Encoding\s*:\s*base64\s*\r?\n(?:[^\r\n]+\r?\n)*\r?\n([A-Za-z0-9+\/\r\n=]{20,6000})/i', $rawBody, $matches)) {
            foreach ($matches[1] as $b64) {
                $clean = preg_replace('/\s+/', '', $b64) ?? '';
                $decoded = base64_decode($clean, true);
                if (is_string($decoded) && $decoded !== '') {
                    $text .= "\n" . $decoded;
                }
            }
        }

        return $text;
    }

    private function extractHeader(string $headers, string $name): string
    {
        if (preg_match('/^' . preg_quote($name, '/') . '\s*:\s*(.*)$/im', $headers, $m)) {
            return trim($m[1]);
        }
        return '';
    }

    private function decodeMimeWords(string $value): string
    {
        if ($value === '' || !str_contains($value, '=?')) {
            return $value;
        }
        return (string) preg_replace_callback('/=\?([^?]+)\?([BQ])\?([^?]*)\?=/i', static function (array $m): string {
            $encoding = strtoupper($m[2]);
            $data = $m[3];
            return $encoding === 'B'
                ? (base64_decode($data, true) ?: $data)
                : quoted_printable_decode(str_replace('_', ' ', $data));
        }, $value);
    }

    /** @return array<int,string> */
    private function extractEmails(string $text): array
    {
        if (!preg_match_all('/[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}/i', $text, $m)) {
            return [];
        }
        return array_values(array_unique(array_map('strtolower', $m[0])));
    }

    private function quote(string $value): string
    {
        return '"' . str_replace(['\\', '"'], ['\\\\', '\\"'], $value) . '"';
    }

    /**
     * Executa um comando IMAP simples (LOGIN, LIST, EXAMINE, SEARCH).
     *
     * @return array{ok:bool, status:string, lines:array<int,string>}
     */
    private function command(string $cmd): array
    {
        $tag = 'A' . str_pad((string) (++$this->tagCounter), 4, '0', STR_PAD_LEFT);
        $this->writeRaw("{$tag} {$cmd}\r\n");

        $lines = [];
        while (true) {
            $line = $this->readLine();
            if ($line === '') {
                return ['ok' => false, 'status' => 'EOF', 'lines' => $lines];
            }

            // Consome literais eventuais caso algum comando retorne {N}
            $segment = $line;
            while (preg_match('/\{(\d+)\}\r?\n$/', $segment, $litMatch)) {
                $this->readExact((int) $litMatch[1]);
                $continuation = $this->readLine();
                $line .= $continuation;
                $segment = $continuation;
                if ($continuation === '') {
                    break;
                }
            }

            if (str_starts_with($line, $tag . ' ')) {
                $rest = substr($line, strlen($tag) + 1);
                $ok = str_starts_with(strtoupper($rest), 'OK');
                return ['ok' => $ok, 'status' => trim($rest), 'lines' => $lines];
            }

            $lines[] = $line;
        }
    }

    private function writeRaw(string $data): void
    {
        if (!is_resource($this->socket)) {
            throw new RuntimeException('Conexão IMAP não está aberta.');
        }
        $written = @fwrite($this->socket, $data);
        if ($written === false) {
            throw new RuntimeException('Falha ao enviar comando para o servidor IMAP.');
        }
    }

    private function readLine(): string
    {
        if (!is_resource($this->socket)) {
            return '';
        }
        $line = @fgets($this->socket, 65536);
        return $line === false ? '' : $line;
    }

    private function readExact(int $length): string
    {
        if (!is_resource($this->socket) || $length <= 0) {
            return '';
        }
        $buffer = '';
        $remaining = $length;
        while ($remaining > 0 && !feof($this->socket)) {
            $chunk = @fread($this->socket, min($remaining, 8192));
            if ($chunk === false || $chunk === '') {
                break;
            }
            $buffer .= $chunk;
            $remaining -= strlen($chunk);
        }
        return $buffer;
    }
}
