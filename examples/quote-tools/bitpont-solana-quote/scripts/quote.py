"""
title: Bitpont Solana swap quotes
author: Viorel Brisc
description: Estimate SOL to USDC or USDC to SOL on Solana without connecting a wallet.
version: 1.0.0
"""

import asyncio
import http.client
import json
import re
import sys
import time
from datetime import datetime, timezone


_TOKENS = {
    "SOL": ("So11111111111111111111111111111111111111112", 9),
    "USDC": ("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", 6),
}
_LIMIT = 1 << 64
_BPS = 50


def _request(body):
    connection = http.client.HTTPSConnection("www.bitpont.com", timeout=10)
    try:
        connection.request(
            "POST", "/api/v1/agent/swap/solana/quote", json.dumps(body),
            {"Content-Type": "application/json", "User-Agent": "Bitpont-Quote-Tools/1.0"},
        )
        response = connection.getresponse()
        if response.status != 200:
            raise ValueError
        raw = response.read(65_537)
        if len(raw) > 65_536:
            raise ValueError
        return json.loads(raw)
    finally:
        connection.close()


def _units(value):
    if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{0,19}", value):
        raise ValueError
    number = int(value)
    if number >= _LIMIT:
        raise ValueError
    return number


def _display(units, symbol):
    places = _TOKENS[symbol][1]
    whole, fraction = divmod(units, 10 ** places)
    value = f"{whole}.{fraction:0{places}d}".rstrip("0").rstrip(".")
    return f"{value} {symbol}"


def _check_state(obj):
    if not isinstance(obj, dict) or obj.get("error") is not None or obj.get("available") is False:
        raise ValueError
    if any(obj.get(key, False) is not False for key in (
        "expired", "stale", "partial", "isPartial", "degraded", "executable", "submitted"
    )):
        raise ValueError
    if obj.get("state", "available") != "available" or obj.get("freshness", "unknown") not in ("unknown", "fresh"):
        raise ValueError


def _estimate(sell, amount):
    if not isinstance(sell, str) or sell not in _TOKENS:
        return {"error": "Choose SOL or USDC on Solana."}
    buy = "USDC" if sell == "SOL" else "SOL"
    mint, places = _TOKENS[sell]
    invalid = {"error": f"Use a positive decimal {sell} amount within range, with at most {places} decimal places."}
    if not isinstance(amount, str) or not re.fullmatch(r"[0-9]{1,20}(?:\.[0-9]{1,9})?", amount):
        return invalid
    whole, _, fraction = amount.partition(".")
    units = int(whole + fraction.ljust(places, "0"))
    if len(fraction) > places or not 0 < units < _LIMIT:
        return invalid

    body = {"inputMint": mint, "outputMint": _TOKENS[buy][0], "amount": str(units), "slippageBps": _BPS}
    try:
        reply = _request(body)
        _check_state(reply)
        if reply["resource"] != "agent.solQuote" or reply["state"] != "available":
            raise ValueError
        data, timestamp = reply["data"], reply["servedAt"]
        _check_state(data)
        now = time.time_ns() // 1_000_000
        # Reject old responses even when the provider omits an expiry.
        if type(timestamp) is not int or abs(now - timestamp) >= 20_000:
            raise ValueError
        if "expiresAt" in data and (type(data["expiresAt"]) is not int or data["expiresAt"] <= now):
            raise ValueError
        if any(data[key] != value for key, value in body.items()):
            raise ValueError
        if data["submitted"] is not False or data["feeReady"] is not True:
            raise ValueError
        output, minimum = _units(data["outAmount"]), _units(data["minOut"])
        if not output * (10_000 - _BPS) // 10_000 <= minimum <= output:
            raise ValueError
        fee = data["fee"]
        symbol = {"input": sell, "output": buy}[fee["side"]]
        if fee["mint"] != _TOKENS[symbol][0] or fee["amountSource"] != "provider":
            raise ValueError
        cost = _units(fee["amount"])
        expected = units * 40 // 10_000 if symbol == sell else output * 40 // 9960
        if fee["bps"] != 40 or fee["feeBps"] != 40 or abs(cost - expected) > 1:
            raise ValueError
        return {
            "network": "Solana",
            "as_of_utc": datetime.fromtimestamp(timestamp / 1000, timezone.utc).isoformat(timespec="milliseconds"),
            "sell": _display(units, sell),
            "estimated_receive": _display(output, buy),
            "minimum_receive": _display(minimum, buy),
            "slippage_bps": _BPS,
            "quoted_fee": _display(cost, symbol),
            "fee_bps": 40,
            "review": f"https://www.bitpont.com/swap/{sell.lower()}/{buy.lower()}/",
            "notice": "Estimate only. No transaction submitted. Network fees may apply. Request a fresh quote before signing.",
        }
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError, RecursionError):
        return {"error": "No verified Bitpont estimate available. Check the pair and try again later."}


class Tools:
    async def get_solana_swap_quote(self, sell: str, amount: str) -> str:
        """
        Get a time-stamped Bitpont estimate for an explicit SOL/USDC swap request on Solana.
        Show the minimum, fee, timestamp and review link. No wallet access or execution.
        :param sell: Exact input symbol, SOL or USDC. The other token is the output.
        :param amount: Positive decimal string in whole token units such as 0.01.
        :return: JSON containing the estimate or an error.
        """
        return json.dumps(await asyncio.to_thread(_estimate, sell, amount))


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("Usage: python3 quote.py SOL 0.01  or  python3 quote.py USDC 10")
    result = _estimate(sys.argv[1], sys.argv[2])
    if "error" in result:
        sys.exit(result["error"])
    print(json.dumps(result, indent=2))
