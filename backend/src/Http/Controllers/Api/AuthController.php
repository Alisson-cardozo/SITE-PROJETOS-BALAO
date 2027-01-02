<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\AffiliateService;
use App\Services\AuthTokenService;
use App\Services\NotificacaoService;
use App\Services\SecurityShieldService;
use App\Services\UserService;
use App\Support\Mailer;
use App\Support\Password;
use App\Support\Db;
use Throwable;

final class AuthController
{
    private UserService $users;
    private AuthTokenService $tokens;

    public function __construct()
    {
        $this->users = new UserService();
        $this->tokens = new AuthTokenService();
    }

    private function ensurePendingRegistrationsTable(): void
    {
        static $checked = false;
        if ($checked) {
            return;
        }
        $checked = true;
        try {
            Db::connection()->exec("CREATE TABLE IF NOT EXISTS pending_registrations (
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
        } catch (Throwable) {
        }
    }

    private function purgeExpiredPendingRegistrations(): void
    {
        try {
            Db::connection()->exec('DELETE FROM pending_registrations WHERE expires_at <= NOW()');
        } catch (Throwable) {
        }
    }

    private function sendRegisterCodeEmail(string $email, string $name, string $code): void
    {
        $primeiroNome = $name !== '' ? (explode(' ', trim($name))[0] ?? $name) : '';
        $subject = 'Código para criar sua conta no Alisson Projetos: ' . $code;
        $text = "Olá {$primeiroNome},\n\n"
            . "Seu código de confirmação para criar sua conta no Alisson Projetos é: {$code}\n\n"
            . "Digite esse código na tela de cadastro para concluir a criação da sua conta.\n"
            . "Atenção: este código vale por 30 minutos. Se você não confirmar dentro do prazo, a conta NÃO será criada.\n\n"
            . "Se você não solicitou este cadastro, ignore este e-mail.";
        $html = '<div style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:0 auto;color:#1a202c">'
            . '<h2 style="color:#2b6cb0;margin:0 0 12px">Confirme seu e-mail para criar sua conta</h2>'
            . '<p>Olá ' . htmlspecialchars($primeiroNome, ENT_QUOTES, 'UTF-8') . ', digite o código abaixo na tela de cadastro para liberar sua conta no <strong>Alisson Projetos</strong>:</p>'
            . '<div style="font-size:34px;font-weight:700;letter-spacing:10px;text-align:center;'
            . 'background:#edf2f7;border-radius:10px;padding:18px;margin:16px 0;color:#1a202c">' . $code . '</div>'
            . '<p style="color:#c53030;font-size:13px"><strong>Este código expira em 30 minutos.</strong> '
            . 'Sua conta só é criada após confirmar este código — se o tempo acabar, o pré-cadastro é cancelado automaticamente.</p>'
            . '<p style="color:#718096;font-size:12px">Se você não solicitou este cadastro, ignore este e-mail.</p>'
            . '</div>';

        Mailer::send($email, $subject, ['body' => $text, 'html' => $html]);
    }

    /**
     * Passo 1 do cadastro: valida os dados, salva em `pending_registrations` (FORA da tabela `users`)
     * e envia o codigo de 6 digitos por e-mail. A conta so e criada no Passo 2 (`confirmRegister`).
     */
    public function register(Request $request): Response
    {
        $this->ensurePendingRegistrationsTable();
        $this->purgeExpiredPendingRegistrations();

        $name = trim((string) $request->input('name', ''));
        $email = strtolower(trim((string) $request->input('email', '')));
        $password = (string) $request->input('password', '');
        $acceptedTerms = (bool) $request->input('accepted_terms', false);
        $referralCode = trim((string) $request->input('referral_code', ''));

        $errors = [];
        if ($name === '' || mb_strlen($name) < 2) {
            $errors['name'] = 'Informe seu nome completo.';
        }
        if ($email === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $errors['email'] = 'Informe um e-mail valido.';
        }
        if (mb_strlen($password) < 8) {
            $errors['password'] = 'A senha precisa ter pelo menos 8 caracteres.';
        }
        if (!$acceptedTerms) {
            $errors['terms'] = 'Você precisa aceitar o Compromisso com a Segurança e o Meio Ambiente para criar a conta.';
        }
        if ($errors === [] && $this->users->findByEmail($email) !== null) {
            $errors['email'] = 'Este e-mail ja esta cadastrado.';
        }
        if ($errors === [] && $this->users->isEmailBlocked($email)) {
            $errors['email'] = 'Este e-mail está bloqueado. Fale com o administrador.';
        }

        if ($errors !== []) {
            return Response::json(['errors' => $errors], 422);
        }

        $referrer = null;
        if ($referralCode !== '') {
            try {
                $referrer = (new AffiliateService())->resolveAffiliateByCode($referralCode);
            } catch (Throwable) {
                $referrer = null;
            }
        }

        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $codeHash = hash('sha256', $code);
        $expiresAt = date('Y-m-d H:i:s', time() + 1800); // 30 minutos
        $passwordHash = Password::hash($password);
        $referredById = $referrer ? (int) $referrer['id'] : null;

        $pdo = Db::connection();
        $pdo->prepare("
            INSERT INTO pending_registrations (email, name, password_hash, referred_by, code_hash, attempts, expires_at, last_sent_at)
            VALUES (:email, :name, :password_hash, :referred_by, :code_hash, 0, :expires_at, NOW())
            ON DUPLICATE KEY UPDATE
                name = VALUES(name),
                password_hash = VALUES(password_hash),
                referred_by = VALUES(referred_by),
                code_hash = VALUES(code_hash),
                attempts = 0,
                expires_at = VALUES(expires_at),
                last_sent_at = NOW()
        ")->execute([
            'email' => $email,
            'name' => mb_strimwidth($name, 0, 120),
            'password_hash' => $passwordHash,
            'referred_by' => $referredById,
            'code_hash' => $codeHash,
            'expires_at' => $expiresAt,
        ]);

        try {
            $this->sendRegisterCodeEmail($email, $name, $code);
        } catch (Throwable) {
            // Se o e-mail nao pôde ser entregue/enviado, remove o pre-cadastro imediatamente
            $pdo->prepare('DELETE FROM pending_registrations WHERE email = :email')->execute(['email' => $email]);
            return Response::json([
                'error' => 'Não foi possível enviar o código para este e-mail. Confira se o endereço está correto e tente novamente.',
            ], 502);
        }

        return Response::json([
            'requires_verification' => true,
            'email' => $email,
            'expires_at' => $expiresAt,
            'message' => "Enviamos um código de 6 dígitos para {$email}. Digite o código abaixo em até 30 minutos para criar sua conta.",
        ], 202);
    }

    /**
     * Passo 2 do cadastro: valida o codigo de 6 digitos e SOMENTE AGORA cria a conta real em `users`.
     */
    public function confirmRegister(Request $request): Response
    {
        $this->ensurePendingRegistrationsTable();
        $this->purgeExpiredPendingRegistrations();

        $email = strtolower(trim((string) $request->input('email', '')));
        $code = trim((string) $request->input('code', ''));

        if ($email === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            return Response::json(['error' => 'Informe o e-mail usado no cadastro.'], 422);
        }
        if (!preg_match('/^\d{6}$/', $code)) {
            return Response::json(['error' => 'Digite o código de 6 dígitos enviado para o seu e-mail.'], 422);
        }

        $pdo = Db::connection();
        $stmt = $pdo->prepare('SELECT * FROM pending_registrations WHERE email = :email LIMIT 1');
        $stmt->execute(['email' => $email]);
        $pending = $stmt->fetch();

        if ($pending === false || strtotime((string) $pending['expires_at']) <= time()) {
            if ($pending !== false) {
                $pdo->prepare('DELETE FROM pending_registrations WHERE id = :id')->execute(['id' => (int) $pending['id']]);
            }
            return Response::json([
                'error' => 'O tempo do código expirou e sua conta não foi criada. Faça o cadastro novamente para receber um novo código.',
                'expired' => true,
            ], 410);
        }

        if ((int) ($pending['attempts'] ?? 0) >= 8) {
            $pdo->prepare('DELETE FROM pending_registrations WHERE id = :id')->execute(['id' => (int) $pending['id']]);
            return Response::json([
                'error' => 'Muitas tentativas incorretas. O pré-cadastro foi cancelado — preencha seus dados novamente.',
                'expired' => true,
            ], 410);
        }

        if (!hash_equals((string) $pending['code_hash'], hash('sha256', $code))) {
            $pdo->prepare('UPDATE pending_registrations SET attempts = attempts + 1 WHERE id = :id')
                ->execute(['id' => (int) $pending['id']]);
            return Response::json(['error' => 'Código inválido. Confira o código no seu e-mail e tente novamente.'], 422);
        }

        if ($this->users->findByEmail($email) !== null) {
            $pdo->prepare('DELETE FROM pending_registrations WHERE id = :id')->execute(['id' => (int) $pending['id']]);
            return Response::json(['error' => 'Este e-mail já está cadastrado. Faça login na sua conta.'], 422);
        }
        if ($this->users->isEmailBlocked($email)) {
            $pdo->prepare('DELETE FROM pending_registrations WHERE id = :id')->execute(['id' => (int) $pending['id']]);
            return Response::json(['error' => 'Este e-mail está bloqueado. Fale com o administrador.'], 403);
        }

        $name = (string) $pending['name'];
        $passwordHash = (string) $pending['password_hash'];
        $referredById = $pending['referred_by'] !== null ? (int) $pending['referred_by'] : null;

        // Agora sim cria a conta real em `users` ja com email_verified_at = NOW()
        $user = $this->users->createVerifiedFromHash($name, $email, $passwordHash, $referredById);
        $userId = (int) $user['id'];

        $pdo->prepare('DELETE FROM pending_registrations WHERE id = :id')->execute(['id' => (int) $pending['id']]);

        $referrerName = null;
        try {
            $affSvc = new AffiliateService();
            $affSvc->ensureUserAffiliateCode($userId);
            if ($referredById !== null) {
                $affSvc->activateAffiliateIfNeeded($referredById);
                $refUser = $this->users->findById($referredById);
                $referrerName = $refUser ? (string) ($refUser['name'] ?? '') : null;
            }
        } catch (Throwable) {
        }

        try {
            (new NotificacaoService())->criarCadastroNotificacao(
                $userId,
                $name,
                $email,
                $referrerName ?: null
            );
        } catch (Throwable) {
        }

        $userAgent = $request->headers['user-agent'] ?? 'Unknown Device';
        $token = $this->tokens->issue($userId, mb_strimwidth((string) $userAgent, 0, 255));

        $tokenHash = hash('sha256', $token);
        $pdo->prepare(
            'UPDATE users SET
                active_session_id = :session_id,
                session_device = :device,
                session_created_at = NOW(),
                last_activity = NOW()
             WHERE id = :id'
        )->execute([
            'session_id' => $tokenHash,
            'device' => mb_strimwidth((string) $userAgent, 0, 255),
            'id' => $userId,
        ]);

        $this->users->updateLastIp($userId, $this->clientIp($request));

        return Response::json([
            'user' => $this->users->toPublicArray($this->users->findById($userId)),
            'token' => $token,
        ], 201);
    }

    /** Reenvia um novo codigo para o pre-cadastro pendente (mantendo o prazo original). */
    public function resendRegisterCode(Request $request): Response
    {
        $this->ensurePendingRegistrationsTable();
        $this->purgeExpiredPendingRegistrations();

        $email = strtolower(trim((string) $request->input('email', '')));
        if ($email === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            return Response::json(['error' => 'Informe o e-mail do cadastro.'], 422);
        }

        $pdo = Db::connection();
        $stmt = $pdo->prepare('SELECT * FROM pending_registrations WHERE email = :email LIMIT 1');
        $stmt->execute(['email' => $email]);
        $pending = $stmt->fetch();

        if ($pending === false || strtotime((string) $pending['expires_at']) <= time()) {
            return Response::json([
                'error' => 'O tempo do pré-cadastro expirou. Preencha o formulário novamente para receber um novo código.',
                'expired' => true,
            ], 410);
        }

        $lastSentTs = !empty($pending['last_sent_at']) ? strtotime((string) $pending['last_sent_at']) : 0;
        if ($lastSentTs > 0 && (time() - $lastSentTs) < 30) {
            $wait = 30 - (time() - $lastSentTs);
            return Response::json(['error' => "Aguarde {$wait} segundo(s) antes de reenviar o código."], 429);
        }

        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        $pdo->prepare('UPDATE pending_registrations SET code_hash = :hash, attempts = 0, last_sent_at = NOW() WHERE id = :id')
            ->execute(['hash' => hash('sha256', $code), 'id' => (int) $pending['id']]);

        try {
            $this->sendRegisterCodeEmail($email, (string) $pending['name'], $code);
        } catch (Throwable) {
            return Response::json(['error' => 'Não foi possível reenviar o código agora. Tente em instantes.'], 502);
        }

        return Response::json([
            'sent' => true,
            'expires_at' => (string) $pending['expires_at'],
            'message' => 'Novo código enviado para o seu e-mail!',
        ]);
    }

    public function login(Request $request): Response
    {
        $email = strtolower(trim((string) $request->input('email', '')));
        $password = (string) $request->input('password', '');

        $user = $email === '' ? null : $this->users->findByEmail($email);

        if ($user === null || !Password::verify($password, $user['password_hash'])) {
            return Response::json(['error' => 'E-mail ou senha invalidos.'], 401);
        }

        if ($this->users->isEmailBlocked($email)) {
            return Response::json(['error' => 'Este acesso esta bloqueado. Fale com o administrador.'], 403);
        }

        if ($user['status'] === 'blocked') {
            $blockedWarning = null;
            try {
                $blockedWarning = (new SecurityShieldService())->getLatestBlockedWarningForUser((int) $user['id']);
            } catch (Throwable) {
            }
            if ($blockedWarning !== null) {
                return Response::json([
                    'error' => 'Seu acesso está temporariamente restrito aguardando análise do administrador.',
                    'code' => 'SECURITY_STRIKE_BLOCKED',
                    'security_warning' => $blockedWarning,
                ], 403);
            }
            return Response::json(['error' => 'Este acesso esta bloqueado. Fale com o administrador.'], 403);
        }

        // Autenticacao em dois fatores (2FA TOTP) opcional para administradores
        if (($user['role'] ?? '') === 'admin') {
            try {
                $shield = new SecurityShieldService();
                if ($shield->isAdmin2faEnabled()) {
                    $totpCode = trim((string) $request->input('totp_code', ''));
                    if ($totpCode === '') {
                        return Response::json([
                            'error' => 'Informe o código 2FA de 6 dígitos do seu aplicativo autenticador.',
                            'requires_2fa' => true,
                        ], 401);
                    }
                    if (!$shield->verifyAdmin2faCode($totpCode)) {
                        $shield->logEvent($request, [
                            'category' => 'brute_force',
                            'title' => 'Código 2FA inválido no login administrativo',
                            'risk_weight' => 75,
                            'response_code' => 401,
                            'action_taken' => 'denied_invalid_2fa',
                            'user_id' => (int) $user['id'],
                            'evidence' => ['email' => $email],
                        ]);
                        return Response::json([
                            'error' => 'Código 2FA inválido ou expirado. Tente novamente.',
                            'requires_2fa' => true,
                        ], 401);
                    }
                }
            } catch (Throwable) {
            }
        }
        // pending_payment e contas com plano expirado passam direto no login --
        // assim o cliente consegue logar e chegar na aba "Solicitar Acesso / Renovar Plano"
        // para efetuar o pagamento da renovacao (ferramentas pagas sao bloqueadas pelo PaidAccessMiddleware).


        // Check if there is an active session (activity within the last 60 seconds)
        // Check if there are 2 or more active sessions (activity within the last 60 seconds)
        $activeCountStmt = Db::connection()->prepare(
            'SELECT COUNT(*) FROM api_tokens 
             WHERE user_id = :user_id 
               AND last_used_at > :threshold 
               AND (expires_at IS NULL OR expires_at > NOW())'
        );
        $activeCountStmt->execute([
            'user_id' => $user['id'],
            'threshold' => date('Y-m-d H:i:s', time() - 60)
        ]);
        $activeCount = (int) $activeCountStmt->fetchColumn();

        if ($activeCount >= 2) {
            return Response::json([
                'error' => 'Esta conta já está sendo utilizada no limite máximo de 2 dispositivos simultâneos.'
            ], 409); // 409 Conflict
        }

        $userAgent = $request->headers['user-agent'] ?? 'Unknown Device';
        $token = $this->tokens->issue((int) $user['id'], mb_strimwidth((string)$userAgent, 0, 255));

        $tokenHash = hash('sha256', $token);
        Db::connection()->prepare(
            'UPDATE users SET
                active_session_id = :session_id,
                session_device = :device,
                session_created_at = NOW(),
                last_activity = NOW()
             WHERE id = :id'
        )->execute([
            'session_id' => $tokenHash,
            'device' => mb_strimwidth((string)$userAgent, 0, 255),
            'id' => (int) $user['id']
        ]);

        // Guarda o IP (rede/wifi) do cliente pra o admin ver/identificar.
        $this->users->updateLastIp((int) $user['id'], $this->clientIp($request));

        // Registra sessao monitorada no Security Shield (permite auditoria e revogacao)
        try {
            (new SecurityShieldService())->trackSession($tokenHash, (int) $user['id'], $request);
        } catch (Throwable) {
        }

        return Response::json([
            'user' => $this->users->toPublicArray($this->users->findById((int) $user['id'])),
            'token' => $token,
        ]);
    }

    /** IP real do cliente. Como o nginx fica na frente, o REMOTE_ADDR e o proxy
     * (127.0.0.1) — o IP de verdade vem no X-Forwarded-For / X-Real-IP. */
    private function clientIp(Request $request): string
    {
        $fwd = trim((string) ($request->headers['x-forwarded-for'] ?? ''));
        if ($fwd !== '') {
            return trim(explode(',', $fwd)[0]);
        }
        $real = trim((string) ($request->headers['x-real-ip'] ?? ''));
        if ($real !== '') {
            return $real;
        }
        return (string) ($_SERVER['REMOTE_ADDR'] ?? '');
    }

    public function me(Request $request): Response
    {
        $user = $this->users->findById((int) $request->attribute('user_id'));
        if ($user === null) {
            return Response::json(['error' => 'Usuario nao encontrado.'], 404);
        }

        return Response::json(['user' => $this->users->toPublicArray($user)]);
    }

    public function changePassword(Request $request): Response
    {
        $user = $this->users->findById((int) $request->attribute('user_id'));
        if ($user === null) {
            return Response::json(['error' => 'Usuario nao encontrado.'], 404);
        }

        $currentPassword = (string) $request->input('current_password', '');
        $newPassword = (string) $request->input('new_password', '');

        $errors = [];
        if (!Password::verify($currentPassword, $user['password_hash'])) {
            $errors['current_password'] = 'Senha atual incorreta.';
        }
        if (mb_strlen($newPassword) < 8) {
            $errors['new_password'] = 'A nova senha precisa ter pelo menos 8 caracteres.';
        }

        if ($errors !== []) {
            return Response::json(['errors' => $errors, 'error' => 'Verifique os campos.'], 422);
        }

        $this->users->updatePassword((int) $user['id'], $newPassword);

        return Response::json(['ok' => true]);
    }

    public function forgotPassword(Request $request): Response
    {
        $email = strtolower(trim((string) $request->input('email', '')));
        if ($email === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            return Response::json([
                'errors' => ['email' => 'Informe um e-mail valido.'],
                'error' => 'Informe um e-mail valido.',
            ], 422);
        }

        $res = $this->users->requestPasswordReset($email);
        if (empty($res['ok'])) {
            return Response::json(['error' => $res['error'] ?? 'Falha ao enviar o codigo.'], 502);
        }

        return Response::json([
            'ok' => true,
            'message' => 'Se este e-mail estiver cadastrado, enviamos um codigo de 6 digitos para redefinir sua senha.',
        ]);
    }

    public function resetPassword(Request $request): Response
    {
        $email = strtolower(trim((string) $request->input('email', '')));
        $code = trim((string) $request->input('code', ''));
        $newPassword = (string) $request->input('password', '');

        $errors = [];
        if ($email === '' || filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
            $errors['email'] = 'Informe um e-mail valido.';
        }
        if (!preg_match('/^\d{6}$/', $code)) {
            $errors['code'] = 'Informe o codigo de 6 digitos enviado ao seu e-mail.';
        }
        if (mb_strlen($newPassword) < 8) {
            $errors['password'] = 'A nova senha precisa ter pelo menos 8 caracteres.';
        }

        if ($errors !== []) {
            return Response::json([
                'errors' => $errors,
                'error' => reset($errors),
            ], 422);
        }

        $res = $this->users->resetPasswordWithCode($email, $code, $newPassword);
        if (empty($res['ok'])) {
            return Response::json([
                'error' => $res['error'] ?? 'Codigo invalido ou expirado.',
            ], 422);
        }

        return Response::json([
            'ok' => true,
            'message' => 'Senha redefinida com sucesso! Voce ja pode entrar com a nova senha.',
        ]);
    }

    public function changeEmail(Request $request): Response
    {
        $user = $this->users->findById((int) $request->attribute('user_id'));
        if ($user === null) {
            return Response::json(['error' => 'Usuario nao encontrado.'], 404);
        }

        $currentPassword = (string) $request->input('current_password', '');
        $newEmail = strtolower(trim((string) $request->input('new_email', '')));

        $errors = [];
        if (!Password::verify($currentPassword, $user['password_hash'])) {
            $errors['current_password'] = 'Senha atual incorreta.';
        }
        if ($newEmail === '' || filter_var($newEmail, FILTER_VALIDATE_EMAIL) === false) {
            $errors['new_email'] = 'Informe um e-mail valido.';
        } elseif ($newEmail !== $user['email'] && $this->users->findByEmail($newEmail) !== null) {
            $errors['new_email'] = 'Este e-mail ja esta em uso.';
        }

        if ($errors !== []) {
            return Response::json(['errors' => $errors, 'error' => 'Verifique os campos.'], 422);
        }

        // Se pediu o MESMO e-mail, nao ha o que trocar.
        if ($newEmail === strtolower((string) $user['email'])) {
            return Response::json(['errors' => ['new_email' => 'Este já é o seu e-mail atual.']], 422);
        }

        // Nao troca na hora: manda um codigo pro e-mail NOVO e espera a confirmacao.
        $this->users->requestEmailChange((int) $user['id'], $newEmail);

        return Response::json(['ok' => true, 'pending_email' => $newEmail]);
    }

    /** O frontend informa qual aba/ferramenta o cliente esta usando agora. */
    public function reportActivity(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id');
        $view = trim((string) $request->input('view', ''));
        if ($userId > 0 && $view !== '') {
            $this->users->updateCurrentView($userId, $view);
        }
        return Response::json(['ok' => true]);
    }

    /** Confirma a troca de e-mail com o codigo enviado pro e-mail novo. */
    public function confirmEmailChange(Request $request): Response
    {
        $user = $this->users->findById((int) $request->attribute('user_id'));
        if ($user === null) {
            return Response::json(['error' => 'Usuario nao encontrado.'], 404);
        }

        $code = trim((string) $request->input('code', ''));
        if (!preg_match('/^\d{6}$/', $code)) {
            return Response::json(['errors' => ['code' => 'Digite o código de 6 dígitos.'], 'error' => 'Código inválido.'], 422);
        }

        if (!$this->users->confirmEmailChange((int) $user['id'], $code)) {
            return Response::json(['errors' => ['code' => 'Código incorreto ou expirado.'], 'error' => 'Não foi possível confirmar.'], 422);
        }

        return Response::json(['user' => $this->users->toPublicArray($this->users->findById((int) $user['id']))]);
    }

    /**
     * O proprio usuario exclui a conta dele. Exige a senha atual (evita exclusao
     * acidental / por sessao sequestrada). Admin nao se exclui por aqui — usa o
     * painel. Reaproveita UserService::delete, transferindo dados globais pro 1o
     * admin.
     */
    public function deleteAccount(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id');
        $user = $this->users->findById($userId);
        if ($user === null) {
            return Response::json(['error' => 'Usuario nao encontrado.'], 404);
        }
        if (($user['role'] ?? '') === 'admin') {
            return Response::json(['error' => 'Conta de administrador nao pode ser excluida por aqui.'], 403);
        }

        $password = (string) $request->input('password', '');
        if (!Password::verify($password, $user['password_hash'])) {
            return Response::json(['errors' => ['password' => 'Senha incorreta.'], 'error' => 'Senha incorreta.'], 422);
        }

        $adminId = (int) (Db::connection()->query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1")->fetchColumn() ?: 0);
        if ($adminId === 0) {
            return Response::json(['error' => 'Nao foi possivel excluir a conta agora.'], 500);
        }

        try {
            $this->users->delete($userId, $adminId);
        } catch (\Throwable $e) {
            return Response::json(['error' => 'Nao foi possivel excluir a conta: ' . $e->getMessage()], 500);
        }

        return Response::json(['ok' => true]);
    }

    public function logout(Request $request): Response
    {
        $token = $request->bearerToken();
        if ($token !== null) {
            $this->tokens->revoke($token);

            $tokenHash = hash('sha256', $token);
            Db::connection()->prepare(
                'UPDATE users SET 
                    active_session_id = NULL,
                    session_device = NULL,
                    last_activity = NULL
                 WHERE active_session_id = :hash'
            )->execute(['hash' => $tokenHash]);
        }

        return Response::json(['ok' => true]);
    }

    public function heartbeat(Request $request): Response
    {
        $userId = (int) $request->attribute('user_id');
        $token = $request->bearerToken();
        if ($token === null) {
            return Response::json(['error' => 'Nao autenticado.'], 401);
        }

        $tokenHash = hash('sha256', $token);

        Db::connection()->prepare(
            'UPDATE users SET last_activity = NOW() WHERE id = :id'
        )->execute(['id' => $userId]);

        Db::connection()->prepare(
            'UPDATE api_tokens SET last_used_at = NOW() WHERE user_id = :user_id AND token_hash = :hash'
        )->execute([
            'user_id' => $userId,
            'hash' => $tokenHash
        ]);

        return Response::json(['ok' => true]);
    }
}
