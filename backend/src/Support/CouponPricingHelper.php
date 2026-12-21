<?php

declare(strict_types=1);

namespace App\Support;

use Throwable;

/**
 * Calcula precos "De R$ X por apenas R$ Y" dos planos ativos com cupom de desconto,
 * para exibir no corpo do e-mail (HTML e texto), no pop-up do app e nas variaveis de mensagem.
 */
final class CouponPricingHelper
{
    public static function formatBrl(float $value): string
    {
        return 'R$ ' . number_format($value, 2, ',', '.');
    }

    /**
     * Retorna os planos ativos com preco original, desconto e valor final.
     *
     * @return array<int, array{plano_id:int, nome:string, dias_acesso:int, valor_original:float, percentual:float, valor_final:float, economia:float}>
     */
    public static function activePlanPrices(float $defaultPercentual, ?int $cupomId = null): array
    {
        if ($defaultPercentual <= 0 && $cupomId === null) {
            return [];
        }

        try {
            $pdo = Db::connection();
            $planos = $pdo->query("
                SELECT id, nome, valor, dias_acesso
                FROM planos
                WHERE ativo = 1 AND valor > 0
                ORDER BY valor ASC, id ASC
            ")->fetchAll();
            if ($planos === []) {
                return [];
            }

            $overrides = [];
            if ($cupomId !== null && $cupomId > 0) {
                try {
                    $stmt = $pdo->prepare('SELECT plano_id, percentual FROM cupom_planos WHERE cupom_id = :cid');
                    $stmt->execute(['cid' => $cupomId]);
                    foreach ($stmt->fetchAll() as $ov) {
                        $overrides[(int) $ov['plano_id']] = (float) $ov['percentual'];
                    }
                } catch (Throwable) {
                }
            }

            $result = [];
            foreach ($planos as $p) {
                $pid = (int) $p['id'];
                if ($overrides !== [] && !isset($overrides[$pid])) {
                    continue;
                }
                $pct = $overrides !== [] ? $overrides[$pid] : $defaultPercentual;
                if ($pct <= 0 || $pct > 99) {
                    continue;
                }
                $original = round((float) $p['valor'], 2);
                $final = max(0.01, round($original * (1.0 - ($pct / 100.0)), 2));
                $economia = max(0.0, round($original - $final, 2));

                $result[] = [
                    'plano_id' => $pid,
                    'nome' => (string) $p['nome'],
                    'dias_acesso' => (int) ($p['dias_acesso'] ?? 30),
                    'valor_original' => $original,
                    'percentual' => $pct,
                    'valor_final' => $final,
                    'economia' => $economia,
                ];
            }

            return $result;
        } catch (Throwable) {
            return [];
        }
    }

    /**
     * Busca precos para um cupom pelo codigo + percentual (usado no pop-up do app).
     *
     * @return array<int, array{plano_id:int, nome:string, dias_acesso:int, valor_original:float, percentual:float, valor_final:float, economia:float}>
     */
    public static function activePlanPricesForCode(string $codigo, float $percentual): array
    {
        $cupomId = null;
        try {
            $stmt = Db::connection()->prepare('SELECT id FROM cupons WHERE UPPER(codigo) = UPPER(:cod) LIMIT 1');
            $stmt->execute(['cod' => trim($codigo)]);
            $id = $stmt->fetchColumn();
            if ($id !== false) {
                $cupomId = (int) $id;
            }
        } catch (Throwable) {
        }

        return self::activePlanPrices($percentual, $cupomId);
    }

    /**
     * @param array<int, array{nome:string, valor_original:float, valor_final:float, economia:float}> $planPrices
     * @return array{plano_nome:string, valor_original:string, valor_com_desconto:string, economia:string}
     */
    public static function primaryPlaceholders(array $planPrices): array
    {
        if ($planPrices === []) {
            return [
                'plano_nome' => 'Plano Alisson Projetos',
                'valor_original' => '',
                'valor_com_desconto' => '',
                'economia' => '',
            ];
        }
        $first = $planPrices[0];
        return [
            'plano_nome' => $first['nome'],
            'valor_original' => self::formatBrl($first['valor_original']),
            'valor_com_desconto' => self::formatBrl($first['valor_final']),
            'economia' => self::formatBrl($first['economia']),
        ];
    }

    /**
     * @param array<int, array{nome:string, valor_original:float, percentual:float, valor_final:float, economia:float}> $planPrices
     * @return array<int, string>
     */
    public static function buildPlainTextLines(array $planPrices, string $cupomCodigo): array
    {
        if ($planPrices === []) {
            return [];
        }
        $lines = ['💰 Valores especiais usando o cupom ' . $cupomCodigo . ':'];
        foreach ($planPrices as $p) {
            $orig = self::formatBrl($p['valor_original']);
            $final = self::formatBrl($p['valor_final']);
            $econ = self::formatBrl($p['economia']);
            $lines[] = "   • {$p['nome']}: de {$orig} por apenas {$final} (economia de {$econ})";
        }
        return $lines;
    }

    /**
     * @param array<int, array{nome:string, valor_original:float, percentual:float, valor_final:float, economia:float}> $planPrices
     */
    public static function buildHtmlBlock(array $planPrices, string $cupomCodigo): string
    {
        if ($planPrices === []) {
            return '';
        }

        $safeCode = htmlspecialchars($cupomCodigo, ENT_QUOTES, 'UTF-8');
        $rowsHtml = '';
        foreach ($planPrices as $p) {
            $safeNome = htmlspecialchars($p['nome'], ENT_QUOTES, 'UTF-8');
            $orig = htmlspecialchars(self::formatBrl($p['valor_original']), ENT_QUOTES, 'UTF-8');
            $final = htmlspecialchars(self::formatBrl($p['valor_final']), ENT_QUOTES, 'UTF-8');
            $econ = htmlspecialchars(self::formatBrl($p['economia']), ENT_QUOTES, 'UTF-8');
            $rowsHtml .= <<<HTML
                <tr>
                    <td style="padding: 8px 10px; text-align: left; font-size: 14px; font-weight: 700; color: #1a202c; border-bottom: 1px solid #e2e8f0;">
                        {$safeNome}
                    </td>
                    <td style="padding: 8px 10px; text-align: right; border-bottom: 1px solid #e2e8f0;">
                        <span style="font-size: 13px; color: #718096; text-decoration: line-through; margin-right: 6px;">{$orig}</span>
                        <span style="font-size: 18px; font-weight: 800; color: #16a34a;">{$final}</span>
                        <div style="font-size: 11px; color: #2f855a; margin-top: 2px;">Você economiza {$econ} com o cupom {$safeCode}</div>
                    </td>
                </tr>
HTML;
        }

        return <<<HTML
        <div style="margin: 16px auto 4px; max-width: 460px; background: #ffffff; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden;">
            <div style="background: #f8fafc; padding: 8px 12px; font-size: 12px; font-weight: 700; color: #334155; text-transform: uppercase; letter-spacing: 0.6px; border-bottom: 1px solid #e2e8f0;">
                Quanto você paga usando o cupom {$safeCode}
            </div>
            <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
                {$rowsHtml}
            </table>
        </div>
HTML;
    }
}
