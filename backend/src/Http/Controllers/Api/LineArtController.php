<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api;

use App\Core\Request;
use App\Core\Response;
use App\Services\AiLineArtService;
use Throwable;

/**
 * Endpoint usado pelo modo "Ajustar risco" do Lek (lek.html) -- manda a
 * imagem original pra IA reconstruir so em linhas (contorno, preto e
 * branco), pra guiar corte/queima manual. Substitui o antigo endpoint de
 * vetorizacao por paleta de cor (ver VectorizeController, removido).
 */
final class LineArtController
{
    private const MAX_SIZE_BYTES = 10 * 1024 * 1024;
    private const ALLOWED_MIME = ['image/png', 'image/jpeg', 'image/webp'];

    public function generate(Request $request): Response
    {
        $file = $_FILES['image'] ?? null;
        if (!is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
            return Response::json(['error' => 'Envie uma imagem valida.'], 422);
        }
        if ((int) ($file['size'] ?? 0) > self::MAX_SIZE_BYTES) {
            return Response::json(['error' => 'Imagem muito grande (limite de 10MB).'], 422);
        }
        $mime = (string) ($file['type'] ?? '');
        if (!in_array($mime, self::ALLOWED_MIME, true)) {
            return Response::json(['error' => 'Envie uma imagem PNG, JPEG ou WEBP.'], 422);
        }
        $binary = file_get_contents((string) $file['tmp_name']);
        if ($binary === false || $binary === '') {
            return Response::json(['error' => 'Nao foi possivel ler a imagem enviada.'], 500);
        }

        // Geracao de imagem por IA demora bem mais que os 30s padrao do PHP
        // (o "Maximum execution time exceeded" matava a requisicao no meio,
        // sem nem devolver JSON de erro pro frontend) -- alinhado com o
        // CURLOPT_TIMEOUT dos servicos de IA (180s).
        set_time_limit(180);

        try {
            $imageBase64 = (new AiLineArtService())->generate($binary, $mime);
        } catch (Throwable $exception) {
            return Response::json(['error' => $exception->getMessage()], 502);
        }

        return Response::json(['image' => $imageBase64]);
    }

    /**
     * Baixa uma imagem externa via URL (contornando bloqueios CORS do navegador)
     * e devolve em data URL base64 para vetorizacao/ajuste na Pipa e Art.
     */
    public function fetchImageUrl(Request $request): Response
    {
        $url = trim((string) ($request->input('url') ?? ''));
        if ($url === '' || !filter_var($url, FILTER_VALIDATE_URL)) {
            return Response::json(['error' => 'Informe uma URL de imagem válida (http:// ou https://).'], 422);
        }

        $parts = parse_url($url);
        $scheme = strtolower((string) ($parts['scheme'] ?? ''));
        $host = strtolower((string) ($parts['host'] ?? ''));
        if (!in_array($scheme, ['http', 'https'], true) || $host === '') {
            return Response::json(['error' => 'A URL precisa começar com http:// ou https://.'], 422);
        }

        // Protecao basica contra SSRF: bloqueia IPs locais/privados/reservados
        $ips = @gethostbynamel($host);
        if (!is_array($ips) || $ips === []) {
            return Response::json(['error' => 'Não foi possível resolver o endereço da imagem.'], 422);
        }
        foreach ($ips as $ip) {
            if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE)) {
                return Response::json(['error' => 'Endereço de rede não permitido.'], 422);
            }
        }

        $ch = curl_init($url);
        if ($ch === false) {
            return Response::json(['error' => 'Falha ao iniciar download da imagem.'], 500);
        }

        $curlOpts = [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 4,
            CURLOPT_CONNECTTIMEOUT => 8,
            CURLOPT_TIMEOUT => 18,
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
            CURLOPT_USERAGENT => 'Mozilla/5.0 (compatible; AlissonProjetos/1.0)',
            CURLOPT_HTTPHEADER => ['Accept: image/*,*/*;q=0.8'],
        ];
        if (defined('CURLPROTO_HTTP') && defined('CURLPROTO_HTTPS')) {
            $curlOpts[CURLOPT_PROTOCOLS] = CURLPROTO_HTTP | CURLPROTO_HTTPS;
            $curlOpts[CURLOPT_REDIR_PROTOCOLS] = CURLPROTO_HTTP | CURLPROTO_HTTPS;
        }
        if (defined('CURLSSLOPT_NATIVE_CA')) {
            // Usa o repositorio oficial de certificados do SO no Windows quando curl.cainfo nao esta configurado
            $curlOpts[CURLOPT_SSL_OPTIONS] = CURLSSLOPT_NATIVE_CA;
        }
        curl_setopt_array($ch, $curlOpts);

        $binary = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlErr = curl_error($ch);
        curl_close($ch);

        if (!is_string($binary) || $binary === '' || $httpCode >= 400) {
            $detail = $curlErr !== '' ? $curlErr : "HTTP {$httpCode}";
            return Response::json(['error' => "Não foi possível baixar a imagem pela URL ({$detail})."], 422);
        }

        if (strlen($binary) > self::MAX_SIZE_BYTES) {
            return Response::json(['error' => 'Imagem muito grande (limite de 10 MB).'], 422);
        }

        $finfo = new \finfo(FILEINFO_MIME_TYPE);
        $mime = (string) $finfo->buffer($binary);
        $allowed = [...self::ALLOWED_MIME, 'image/gif'];
        if (!in_array($mime, $allowed, true)) {
            return Response::json(['error' => 'O link não retornou uma imagem PNG, JPEG, WEBP ou GIF válida.'], 422);
        }

        return Response::json([
            'dataUrl' => 'data:' . $mime . ';base64,' . base64_encode($binary),
            'mime' => $mime,
        ]);
    }
}
