"""Watch Bitpont's minimum USDC output for a SOL amount (Python 3.11+).

Example: python3 sol_usdc_alert.py 1 150 --interval 60
Omit --interval for a single preview. JSON lines go to stdout. Filter on
alert=true for the first qualifying observation and each crossing from below.
State lasts for this process. Errors go to stderr and preserve prior state.
No wallet, signing or submission. A subsequent swap on Bitpont may incur fees.
Refresh the quote and check fees before signing. Slippage is fixed at 50 bps.
"""

import json
import re
from datetime import UTC, datetime
from decimal import Decimal
from urllib.request import Request, urlopen

import argparse
import sys
import time
from http.client import HTTPException

SOL = "So11111111111111111111111111111111111111112"
USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
QUOTE_URL = "https://www.bitpont.com/api/v1/agent/swap/network-quote"
PAIR_PATH = "/swap/sol/usdc/"
SLIPPAGE_BPS = 50


def quantity(value, decimals):
    """Keep the caller's decimal precision until converting to token units."""
    if not isinstance(value, str) or not re.fullmatch(
        rf"[0-9]{{1,10}}(\.[0-9]{{1,{decimals}}})?", value
    ):
        raise ValueError("Invalid token quantity")
    result = Decimal(value)
    if result <= 0:
        raise ValueError("Quantity must be positive")
    return result


def quote_minimum(sell_sol):
    payload = {
        "network": "solana",
        "from": SOL,
        "to": USDC,
        "amount": format(sell_sol, "f"),
        "slippageBps": SLIPPAGE_BPS,
    }
    request = Request(
        QUOTE_URL,
        data=json.dumps(payload).encode(),
        headers={
            "Content-Type": "application/json",
            "User-Agent": "bitpont-solana-quote-alert/1.0",
        },
    )
    with urlopen(request, timeout=15) as response:
        result = json.load(response)
    data = result["data"]
    quote = data["quote"]
    if (
        result["state"] != "available"
        or data["workspace"] != PAIR_PATH
        or quote["submitted"] is not False
        or (quote["inputMint"], quote["outputMint"]) != (SOL, USDC)
        or quote["amount"] != str(int(sell_sol * 10**9))
        or quote["slippageBps"] != SLIPPAGE_BPS
        or not re.fullmatch(r"[1-9][0-9]{0,19}", quote["minOut"])
        or not re.fullmatch(r"[1-9][0-9]{0,19}", quote["outAmount"])
        or int(quote["minOut"]) > int(quote["outAmount"])
    ):
        raise ValueError("No matching quote")
    return Decimal(quote["minOut"]).scaleb(-6)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sell_sol")
    parser.add_argument("target_usdc")
    parser.add_argument("--interval", type=int, help="poll every N seconds (minimum 30)")
    args = parser.parse_args()
    if args.interval is not None and args.interval < 30:
        parser.error("interval must be at least 30 seconds")
    try:
        sell = quantity(args.sell_sol, 9)
        target = quantity(args.target_usdc, 6)
    except ValueError as exc:
        parser.error(str(exc))

    above = False
    while True:
        try:
            minimum = quote_minimum(sell)
        except (HTTPException, OSError, ValueError, KeyError, TypeError):
            print("No matching SOL to USDC preview", file=sys.stderr)
            if args.interval is None:
                return 1
        else:
            met = minimum >= target
            print(json.dumps({
                "sell_sol": str(sell),
                "target_usdc": str(target),
                "minimum_usdc": f"{minimum:.6f}",
                "met": met,
                "alert": met and not above,
                "observed_at": datetime.now(UTC).isoformat(),
                "review_url": f"https://www.bitpont.com{PAIR_PATH}#swap-workspace",
            }), flush=True)
            above = met
            if args.interval is None:
                return 0
        time.sleep(args.interval)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
