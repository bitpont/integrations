# Check USDC bridge coverage with Coinbase AgentKit

A bridge page can exist even when one provider cannot serve the destination. This Python example checks the destination token directory through [Bitpont MCP](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) before showing the page for a manual quote. It starts on Arbitrum and supports three destinations.

| Destination | Input | Review on Bitpont |
| --- | --- | --- |
| X Layer | `evm:196` | [Arbitrum to X Layer](https://www.bitpont.com/bridge/arbitrum/usdc/evm-196/usdc/) |
| World Chain | `evm:480` | [Arbitrum to World Chain](https://www.bitpont.com/bridge/arbitrum/usdc/evm-480/usdc/) |
| Arc | `evm:5042` | [Arbitrum to Arc](https://www.bitpont.com/bridge/arbitrum/usdc/evm-5042/usdc/) |

## Run the action

Use Python 3.12 in this directory. The environment installs AgentKit 0.7.4 and a compatible Solana client. It requires no API key, account, model or wallet.

```sh
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m unittest -v test_bitpont_bridge.py
python bitpont_bridge.py
```

The tests and schema display work offline. Run the following command for one public token lookup.

```sh
python bitpont_bridge.py --live evm:196
```

Compare the response with [the X Layer token API](https://www.bitpont.com/api/v1/read/bridge.tokens?chainId=evm%3A196&q=USDC). The provider checks the public read permissions of `bitpont_read_bridge_tokens` at `https://www.bitpont.com/api/v1/mcp`. It dispatches only that tool with a fixed USDC query and the selected destination.

## Use it in an application

```python
import json
from bitpont_bridge import BitpontProvider

action, = BitpontProvider().get_actions()
result = json.loads(action.invoke({"chain_id": "evm:196"}))
print(result["contractStatus"], result["deBridge"], result["pageForReview"])
```

The example exposes one AgentKit `Action` directly. It avoids the default wallet setup in `AgentKit()`. In an existing Arbitrum application, append `BitpontProvider()` to your configured action providers. Keep approval enabled for calls.

- `matched` requires the reviewed Circle ERC-20 address on that chain, USDC, six decimals and a non-native token. An absent contract yields no link. A duplicate contract or conflicting metadata stops the action. Recheck the address references before production use.
- `reported-unavailable` means the token response lists deBridge as unavailable. Otherwise the result stays `unconfirmed`. Never infer liquidity from a ticker, a page or an empty provider warning list.
- `pageForReview` is a fixed Bitpont link. The action checks the destination directory only. Check partial coverage and freshness before using the data. A current quote needs a separate request. This action never prepares or signs a transaction.
