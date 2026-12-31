<?php
/** Viorel Brisc | LiMiT | Bitpont
 * Read-only example for a PHP content block. Run with PHP 8.1+ and ext-curl.
 * https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/
 * Discover the GET route with bitpont_discoverTools and q=morpho.markets.
 * The list is paginated. This demo groups rows on the first page only.
 */
declare(strict_types=1);

const SOURCE = 'https://www.bitpont.com/api/v1/read/morpho.markets?network=ethereum';
const RLUSD = '0x8292bb45bf1ee4d140127049757c2e0ff06317ed';

function marketLabels(array $page): array
{
    if (($page['state'] ?? '') !== 'available'
        || ($page['resource'] ?? '') !== 'morpho.markets'
        || ($page['data']['network'] ?? '') !== 'ethereum'
        || !is_array($page['data']['markets'] ?? null)) {
        throw new RuntimeException('Unexpected market response.');
    }
    $labels = [];
    foreach ($page['data']['markets'] as $market) {
        if (strtolower($market['loan']['address'] ?? '') !== RLUSD) {
            continue;
        }
        $id = $market['id'] ?? '';
        if (!preg_match('/^0x[0-9a-f]{64}$/iD', $id)) {
            continue;
        }
        $collateral = $market['collateral']['symbol'] ?? 'unknown';
        $labels['ethereum:' . $id] = sprintf('RLUSD against %s (%s…)', $collateral, substr($id, 0, 10));
    }
    return $labels;
}

if (PHP_SAPI === 'cli' && realpath($_SERVER['SCRIPT_FILENAME']) === __FILE__) {
    $request = curl_init(SOURCE);
    curl_setopt_array($request, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => ['Accept: application/json'],
        CURLOPT_USERAGENT => 'Bitpont-Market-Labels/1.0 (+https://www.bitpont.com/)',
        CURLOPT_TIMEOUT => 15,
        CURLOPT_CONNECTTIMEOUT => 5,
    ]);
    $body = curl_exec($request);
    if ($body === false || curl_getinfo($request, CURLINFO_RESPONSE_CODE) !== 200) {
        throw new RuntimeException('Market request failed. ' . curl_error($request));
    }
    $labels = marketLabels(json_decode($body, true, 512, JSON_THROW_ON_ERROR));
    echo json_encode($labels, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR), PHP_EOL;
}
