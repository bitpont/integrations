"""Run with the included Aave reader via python reserve_watch.py 100000
The optional USDC amount is compared locally. No wallet or signing required.
"""
import argparse
from datetime import datetime, timezone
from decimal import Decimal
import sys
from aave_provider import DefiYieldsProvider


def report(s, amount, now):
    observed = datetime.fromtimestamp(s.block_timestamp_ms / 1000, timezone.utc)
    age = (now - observed).total_seconds()
    flags = []
    if not -30 <= age <= 300:
        flags.append("check timestamp")
    if s.paused:
        flags.append("paused")
    if s.frozen:
        flags.append("frozen")
    if amount is not None and amount > s.liquidity_usdc:
        flags.append("amount exceeds observed liquidity")
    share = (f"{100*s.liquidity_usdc/s.total_supply_usdc:.2f}%"
             if s.total_supply_usdc > 0 else "unknown")
    print(f"{s.network} | block {s.block} | {observed.isoformat()}\n"
          f"  Supply APY {s.supply_apy_pct:.3f}% | Available {s.liquidity_usdc:,.6f} USDC"
          f" | Available / supplied {share}\n"
          f"  Review flags: {', '.join(flags) or 'none'}")
    return bool(flags)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("amount", nargs="?", type=Decimal, help="Local USDC comparison amount")
    amount = parser.parse_args().amount
    if amount is not None and (not amount.is_finite() or amount <= 0):
        parser.error("Use a positive finite amount")
    client = DefiYieldsProvider()
    status = 0
    print("Bitpont / Aave USDC Â· independent snapshots, no guarantee of withdrawal")
    for chain in ("ethereum", "base"):
        try:
            snapshot = client.get_aave_usdc_reserve(network=chain)
            flagged = report(snapshot, amount, datetime.now(timezone.utc))
            status = max(status, int(flagged))
        except Exception as exc:
            print(f"{chain}: unavailable ({type(exc).__name__})", file=sys.stderr)
            status = 2
    return status


if __name__ == "__main__":
    sys.exit(main())
