# Find mSOL collateral vaults with Bitpont MCP and Python

Which Jupiter Lend vaults accept Marinade mSOL as their only collateral? A text search for “SOL” also finds JitoSOL, JupSOL and markets where SOL is the asset being borrowed. This example matches the token’s mint address on the collateral side of each vault.

## Find the two reads with MCP

An agent connected through [Bitpont’s MCP setup guide](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) can call `bitpont_discoverTools` twice, once with each input below. The hosted server uses Streamable HTTP at `https://www.bitpont.com/api/v1/mcp`.

```json
{"q":"marinade.state","limit":1}
```

```json
{"q":"jupiter-lending.vaults","limit":1}
```

The first match points to [Marinade state](https://www.bitpont.com/api/v1/read/marinade.state). Its `data.mint` identifies mSOL. The second points to [Jupiter Lend vaults](https://www.bitpont.com/api/v1/read/jupiter-lending.vaults), where each entry separates collateral from debt.

## Match the mint in Python

The script runs independently in Python 3. It reads both public endpoints without an API key, wallet or signature. It stops if either response is unavailable, so an outage cannot appear as an empty list of matches.

```python
import json
from urllib.request import Request, urlopen


def read(name):
    url = f"https://www.bitpont.com/api/v1/read/{name}"
    req = Request(url, headers={"User-Agent": "Bitpont-Vault-Example/1.0"})
    with urlopen(req, timeout=30) as response:
        result = json.load(response)
    if result.get("state") != "available" or result.get("resource") != name:
        raise RuntimeError(f"{name} unavailable")
    return result["data"]


mint = read("marinade.state")["mint"]
vaults = read("jupiter-lending.vaults")["vaults"]
for vault in vaults:
    assets = vault["collateralAssets"]
    if not vault["registeredMarket"] or vault["smartCol"]:
        continue
    if len(assets) == 1 and assets[0]["mint"] == mint:
        print(vault["id"], vault["collateral"], vault["debt"])
```

## Read the result

The three columns show the vault ID, collateral and debt asset. A run on 29 December 2026 returned these rows from 113 vaults.

```text
47 mSOL SOL
48 mSOL USDG
49 mSOL USDC
```

Vault 47 has SOL on the debt side. Filtering for mSOL in the debt field would miss it. The script skips unregistered markets, smart collateral and multi-asset collateral, so the results cover only simple collateral positions. The list can change as new markets appear.

The [Bitpont API reference](https://www.bitpont.com/developers/api-reference/) documents the requests. [Bitpont’s Solana borrowing page](https://www.bitpont.com/earn/solana/borrow/) provides the corresponding market view. A vault match alone does not establish available liquidity or borrowing eligibility.
