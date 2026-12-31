# Read Bitpont markets in Node-RED, Postman and DuckDB

[Open Hyperliquid on Bitpont](https://www.bitpont.com/perps/hyperliquid/) · [Browse Phoenix contracts](https://www.bitpont.com/perps/markets/phoenix/) · [Explore the API](https://www.bitpont.com/developers/api-reference/) · [Download the examples](https://raw.githubusercontent.com/bitpont/integrations/main/examples/Bitpont-Hosted-Examples.zip)

Try the two SOL markets first. Hyperliquid identifies a market with a market identifier such as `perp:5` in the market list. Phoenix identifies a contract with a [market page](https://www.bitpont.com/perps/markets/sol-perp/). Keep those identifiers separate even when the asset symbol is the same. These public reads require no account, wallet address or credentials.

## Import a workflow

**Node-RED** · Download [Bitpont-Node-RED.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/hosted/protocols/Bitpont-Node-RED.json). In Node-RED, open **Import**, select the file and deploy the flow. Click the button beside **Hyperliquid perps**, then **Phoenix on Solana**. Expand the two messages in Debug. Each has a source URL, rows and links to Bitpont. No timer runs after import. A failed check goes to **Read error**.

**Postman** · Import [Bitpont-Protocols.postman_collection.json](https://raw.githubusercontent.com/bitpont/integrations/main/examples/hosted/protocols/Bitpont-Protocols.postman_collection.json). Send **Hyperliquid BTC book** and inspect the two sides in `data.levels`. The test checks the market and both sides. Choose **Phoenix on Solana** for a Markdown directory. See the Postman Console for the number of rows and the market link. For a full run, space requests by at least 2.2 seconds. Follow [Bitpont’s limits](https://www.bitpont.com/developers/free-access/) and stop on HTTP 429.

**DuckDB** · From this directory with Node.js 24 and Python 3.12, install DuckDB in your Python environment and run the report. It reads into memory and prints the two SOL identifiers, coverage and timestamps.

```sh
python -m pip install duckdb
python report.py hyperliquid phoenix
python report.py jupiter solana aave morpho pendle
```

For SQL access from Python, keep the connection open while querying. This example groups Solana products by provider.

```python
from report import connect, read

with connect(read(["solana"])) as db:
    print(db.execute("""
        SELECT fields->>'providerName' AS provider, count(*) AS products
        FROM instruments GROUP BY 1 ORDER BY 1
    """).fetchall())
```

To stream one JSON object per response without Python, use `node read.mjs hyperliquid btc-book phoenix`. See [sources.mjs](sources.mjs) for the exact requests.

## Choose a read

| Command argument | Bitpont destination | What the response identifies |
| --- | --- | --- |
| `hyperliquid` | [Perpetuals](https://www.bitpont.com/perps/hyperliquid/) | Market keys, coin names, marks, funding and delisting indicators. Keep the key and venue together. |
| `btc-book` | [BTC on Hyperliquid](https://www.bitpont.com/perps/hyperliquid/btc/) | BTC bids and asks for `perp:0`. Prices and sizes remain decimal strings. The reader stops if that key no longer identifies BTC. |
| `phoenix` | [Phoenix on Solana](https://www.bitpont.com/perps/markets/phoenix/) | The [public directory](https://www.bitpont.com/perps/markets/phoenix/index.md) supplies contract names and ticket links. The reader checks the venue, link origin and total. It omits displayed prices. Use the [Solana order ticket](https://www.bitpont.com/perps/) for current terms. |
| `ostium` | [Ostium](https://www.bitpont.com/perps/ostium/) | Pair IDs, asset pairs and feeds. |
| `boros` | [Boros](https://www.bitpont.com/derivatives/boros/markets/) | Funding markets and maturities. |
| `derive` | [Derive](https://www.bitpont.com/options/) | A page of BTC option names and ticks. |
| `jupiter` | [Jupiter Lend](https://www.bitpont.com/earn/solana/borrow/) | Vault IDs, collateral and debt assets. |
| `solana` | [Solana Earn](https://www.bitpont.com/earn/solana/) | Product IDs and provider coverage, including Jupiter Lend, Jito, Sanctum, Kamino and Lulo when available. |
| `marinade` | [Marinade](https://www.bitpont.com/earn/solana/marinade/) | mSOL mint, supply and program state. |
| `aave` | [Aave](https://www.bitpont.com/earn/ethereum/aave/usdc/) | The Ethereum USDC reserve and its pool. |
| `morpho` | [Morpho](https://www.bitpont.com/earn/base/borrow/) | Base market IDs with loan and collateral details. |
| `pendle` | [Pendle](https://www.bitpont.com/earn/pendle/markets/ethereum/) | Ethereum markets and expiry dates. |
| `spark` | [SparkLend](https://www.bitpont.com/earn/ethereum/sparklend/) | Reserve assets and receipts. |
| `fluid` | [Fluid Credit](https://www.bitpont.com/earn/ethereum/fluid-credit/) | Vault IDs, collateral and support flags. |
| `llamalend` | [Curve LlamaLend](https://www.bitpont.com/earn/ethereum/llamalend/) | Vault and controller addresses. |
| `gmx` | [GMX](https://www.bitpont.com/perps/arbitrum/) | Arbitrum market addresses with index, long and short tokens. |

## Interpret coverage

Each button makes one public GET. For paginated reads, `rows` contains one page. Keep `next`, `unavailable`, `complete` and provider status alongside the data. A missing observation time stays null. Fetch time describes the client request. Rates and units vary by provider. Keep them separate unless you verify their definitions and observation windows.

The flow and collection use the same parser as the command line. Run `node build.mjs --check` to verify them or `node build.mjs` to regenerate after editing the sources. The public endpoints and directory can change. If validation fails, review the current response before relying on it.

These Bitpont examples make no trades. Bitpont is a LiMiT product and can earn [fees](https://www.bitpont.com/fees/). Third-party product names identify the tools used. No endorsement is implied.
