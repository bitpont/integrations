"""Local CSV preflight for https://www.bitpont.com/treasury/base/bulk-payments/
python payroll_review.py payroll.csv [--ken PATH_TO_TRUSTED_KEN_EXECUTABLE]
Without --ken, only structural checks run. Exit 2 means review or failure.
No file changes or transfers. Recognition alone never verifies intended payees.
"""
import argparse, csv, json, re, subprocess
from collections import Counter
from pathlib import Path

CODES = dict(mine=0, team=0, contact=0, public=0, new=10, seen=10, lookalike=20)


def recognize(exe, address):
    if not exe:
        return "unchecked"
    try:
        p = subprocess.run([str(exe), "--json", "check", "-"], input=address + "\n",
                           capture_output=True, text=True, encoding="utf-8", timeout=10)
        data = json.loads(p.stdout)
        if isinstance(data, list) and len(data) == 1:
            state = data[0]["state"]
            if CODES.get(state) == p.returncode:
                return state
    except (OSError, ValueError, KeyError, TypeError, subprocess.TimeoutExpired):
        pass
    return "unresolved"


def review(stream, exe=None):
    reader = csv.reader(stream, strict=True)
    if next(reader, None) != ["address", "amount"]:
        raise ValueError("Expected address,amount header")
    rows = list(reader)
    if not rows:
        raise ValueError("No payroll records")
    counts = Counter(r[0].lower() for r in rows if r)
    report = []
    for i, row in enumerate(rows, 1):
        a, amount = (row + ["", ""])[:2]
        flags = []
        if len(row) != 2:
            flags.append("column count")
        if not re.fullmatch(r"(0|[1-9][0-9]{0,71})(\.[0-9]{1,6})?", amount) or not amount.strip("0."):
            flags.append("invalid USDC amount")
        if not a:
            state = "missing"
        elif not re.fullmatch("0x[0-9a-fA-F]{40}", a) or not int(a, 16):
            state = "invalid"
        else:
            if counts[a.lower()] > 1:
                flags.append("duplicate recipient")
            state = recognize(exe, a)
        report.append(dict(record=i, batch=(i-1)//50+1, state=state, flags=flags))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("csv", type=Path)
    parser.add_argument("--ken", type=Path)
    args = parser.parse_args()
    try:
        with args.csv.open(encoding="utf-8-sig", newline="") as stream:
            result = review(stream, args.ken.resolve(strict=True) if args.ken else None)
    except (ValueError, OSError, csv.Error):
        parser.error("Cannot read input or executable. Check header, CSV format and file paths.")
    print(json.dumps(result, indent=2))
    raise SystemExit(2 if any(r["flags"] or r["state"] not in ("mine","team","contact") for r in result) else 0)
