"""Read-only USDC discovery. Python 3.10+. No signing, quotes or approvals.
python vault_watch.py yearn --pages 2
python vault_watch.py euler --pages 2
Exit 2 means incomplete coverage. Never interpret missing rows as zero balances.
"""
import argparse
import json
import re
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

API = "https://www.bitpont.com/api/v1/read/connected-vaults.markets"
MARKETS = {
    "yearn": ("ethereum", 1, "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48"),
    "euler": ("base", 8453, "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"),
}


def read_page(params):
    req = Request(API + "?" + urlencode(params), headers={"User-Agent": "Bitpont-Vault-Reader/1.0"})
    with urlopen(req, timeout=20) as response:
        return json.load(response)


def discover(protocol, pages, fetch=read_page):
    network, chain, asset = MARKETS[protocol]
    params = dict(protocol=protocol, network=network)
    warnings, seen, results = [], set(), {}
    for page in range(1, pages + 1):
        try:
            doc = fetch(params)
            data = doc["data"]
            if (data["protocol"], data["network"]) != (protocol, network):
                raise ValueError("unexpected market")
            if doc["freshness"] != "observed" or doc["state"] not in ("available", "partial"):
                raise ValueError("missing current observation")
            if doc["state"] == "partial" or data.get("unavailable"):
                warnings.append(f"page {page} has incomplete coverage")
            if not isinstance(data["rows"], list) or not -60 <= time.time()-doc["observedAt"]/1000 <= 900:
                raise ValueError("invalid or stale page")
            for row in data["rows"]:
                if row["asset"].lower() != asset:
                    continue
                vault = row["vault"].lower()
                if (row["chainId"], row["assetDecimals"], row["protocol"], row["network"]) != (chain, 6, protocol, network):
                    raise ValueError("identity mismatch")
                if not re.fullmatch("0x[0-9a-f]{40}", vault) or not int(vault, 16):
                    raise ValueError("invalid vault")
                if not -60 <= time.time()-row["at"]/1000 <= 900:
                    raise ValueError("stale vault")
                if not all(re.fullmatch("[0-9]{1,78}", row[k]) for k in ("totalAssets", "totalShares")):
                    raise ValueError("invalid totals")
                results[vault] = {k: row[k] for k in ("block", "at", "totalAssets", "totalShares")}
                results[vault]["shutdown"] = row.get("shutdown")
                results[vault]["zeroBalanceOrSupply"] = not (int(row["totalAssets"]) and int(row["totalShares"]))
            cursor = doc["pagination"]["next"]
            if cursor is None:
                break
            if not isinstance(cursor, str) or not cursor or cursor in seen:
                raise ValueError("invalid or repeated cursor")
            seen.add(cursor)
            params["cursor"] = cursor
        except (ValueError, KeyError, TypeError, AttributeError, OSError) as exc:
            warnings.append(f"page {page} failed: {exc}")
            break
    else:
        warnings.append("page limit reached with more data available")
    return dict(protocol=protocol, chainId=chain, asset=asset, units="USDC base units (6 decimals)",
                warnings=warnings, candidates=results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("protocol", choices=MARKETS)
    parser.add_argument("--pages", type=int, default=2, choices=range(1, 51))
    args = parser.parse_args()
    report = discover(args.protocol, args.pages)
    print(json.dumps(report, indent=2))
    raise SystemExit(2 if report["warnings"] else 0)
