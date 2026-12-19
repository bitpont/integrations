"""Read-only, on-demand Bitpont comparisons for Python strategies."""
import json
import os
import re
import shutil
import subprocess
import time
from decimal import Decimal
from pathlib import Path

_WORKER = Path(__file__).resolve().with_name("worker.mjs")


class QuoteUnavailable(RuntimeError):
    def __init__(self, retry_after=None):
        super().__init__("Bitpont quote unavailable or expired.")
        self.retry_after = retry_after


def _positive(value):
    if isinstance(value, Decimal) and value.is_finite() and -255 <= value.as_tuple().exponent <= 77:
        value = format(value, "f")
    if (not isinstance(value, str) or not re.fullmatch(r"(?:0|[1-9][0-9]{0,77})(?:\.[0-9]{1,255})?", value)
            or Decimal(value) <= 0):
        raise ValueError("Use a positive decimal string or Decimal.")
    return value


def _check_expiry(quote, now_ms):
    now = time.time_ns() // 1_000_000 if now_ms is None else now_ms
    expires = quote["expiresAt"]
    if type(now) is not int or type(expires) is not int or not now < expires <= now + 300_000:
        raise QuoteUnavailable()


def matching_routes(quote, target, *, now_ms=None):
    """Return all providers whose minimum covers the target in destination tokens."""
    _check_expiry(quote, now_ms)
    threshold = Decimal(_positive(target))
    matches = []
    for row in quote["rows"]:
        minimum = Decimal(_positive(row["minimum"]))
        if row["symbol"] != quote["destination"] or minimum > Decimal(_positive(row["output"])):
            raise ValueError("Inconsistent quote row.")
        if minimum >= threshold:
            matches.append(dict(row))
    return matches


def get_quote(market, amount, slippage_bps=50, public_address=None):
    """One validated quote. Inputs travel through stdin, never the command line."""
    if not isinstance(market, str) or not re.fullmatch(
            r"(?:swap|bridge)-[a-z0-9-]{1,90}|[sb]~[a-zA-Z0-9_~:-]{1,798}", market):
        raise ValueError("Invalid market.")
    if type(slippage_bps) is not int or not 1 <= slippage_bps <= 300:
        raise ValueError("Expected 1 to 300 basis points.")
    if public_address is not None and (not isinstance(public_address, str)
            or not re.fullmatch(r"0x[0-9a-fA-F]{40}", public_address) or not int(public_address, 16)):
        raise ValueError("Invalid public EVM address.")
    payload = dict(market=market, amount=_positive(amount), slippage_bps=slippage_bps,
                   public_address=public_address)
    result = _request(payload)
    if result["market"] != market or Decimal(result["quantity"]) != Decimal(payload["amount"]):
        raise QuoteUnavailable()
    _check_expiry(result, None)
    return result


def search_tokens(kind, network, query, offset=0, limit=30):
    """Find token identifiers for building a Widget Studio market ID."""
    if (kind not in ("swap", "bridge") or not isinstance(network, str)
            or not re.fullmatch("[a-z0-9-]{1,48}", network)
            or not isinstance(query, str) or not re.fullmatch("[a-zA-Z0-9_$+.:-]{1,300}", query)
            or type(offset) is not int or not 0 <= offset <= 999999
            or type(limit) is not int or not 1 <= limit <= 30):
        raise ValueError("Invalid catalogue search.")
    return _request(dict(kind=kind, network=network, query=query, offset=offset, limit=limit))


def _request(payload):
    node = shutil.which("node")
    if not node:
        raise QuoteUnavailable()
    # Windows needs SystemRoot to start Node. Keep the rest of the parent environment private.
    env = {}
    if os.name == "nt":
        root = os.environ.get("SystemRoot")
        if not root:
            raise QuoteUnavailable()
        env["SystemRoot"] = root
    try:
        proc = subprocess.run([node, str(_WORKER)], input=json.dumps(payload), text=True,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, env=env, timeout=45)
        result = json.loads(proc.stdout)
    except (OSError, ValueError, subprocess.TimeoutExpired):
        raise QuoteUnavailable() from None
    if proc.returncode:
        raise QuoteUnavailable(result.get("retry_after"))
    return result
