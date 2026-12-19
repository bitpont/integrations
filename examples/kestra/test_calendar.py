"""Exercise the actual flow scripts offline, without a Kestra installation."""

import io
import json
import os
import unittest
from contextlib import chdir, redirect_stdout
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import yaml


flow = yaml.safe_load(Path(__file__).with_name("pendle-maturity-calendar.yaml").read_text())
tasks = {task["id"]: task for task in flow["tasks"]}
scan = compile(tasks["scan"]["script"], "scan", "exec")
calendar = compile(tasks["has_maturities"]["then"][0]["script"], "calendar", "exec")


def market(number=1, days=3, name="USDe"):
    expiry = datetime.now(timezone.utc) + timedelta(days=days)
    return dict(address=f"0x{number:040x}", expiry=expiry.isoformat(), name=name)


def page(*markets, cursor=None, total=None):
    data = dict(network="ethereum", markets=markets, nextCursor=cursor,
                total=len(markets) if total is None else total)
    return dict(resource="pendle.markets", state="available", freshness="observed", data=data)


def run_scripts(*pages):
    responses = [io.BytesIO(json.dumps(p).encode()) for p in pages]
    with TemporaryDirectory() as work, chdir(work), redirect_stdout(io.StringIO()):
        with patch.dict(os.environ, WINDOW_DAYS="30"), patch("urllib.request.urlopen", side_effect=responses):
            exec(scan, {})
            report = json.loads(Path("maturities.json").read_text())
            if not report["due"]:
                return report, b""
            exec(calendar, {})
            return report, Path("pendle.ics").read_bytes()


class CalendarTests(unittest.TestCase):
    def test_schedule_is_opt_in(self):
        self.assertIs(flow["triggers"][0]["disabled"], True)

    def test_no_events(self):
        report, events = run_scripts(page(market(days=40), market(2, days=-2)))
        self.assertEqual((report["scanned"], report["due"], events), (2, [], b""))

    def test_same_name_different_addresses_and_stable_ids(self):
        first, second = market(1, days=2), market(2, days=4)
        report, events = run_scripts(page(second, cursor="1", total=2), page(first, total=2))
        self.assertEqual([r["address"] for r in report["due"]], [first["address"], second["address"]])
        _, again = run_scripts(page(first, second))
        expected = [f"UID:ethereum-{m['address']}@bitpont.com".encode() for m in [first, second]]
        for content in [events, again]:
            self.assertEqual([s for s in content.splitlines() if s.startswith(b"UID:")], expected)
            self.assertEqual(content.count(b"DTSTART:"), 2)
            self.assertTrue(all(s.endswith(b"Z") for s in content.splitlines() if s.startswith(b"DTSTART:")))

    def test_unsafe_label_cannot_add_an_event(self):
        _, events = run_scripts(page(market(name="X\r\nBEGIN:VEVENT\r\n" + "X" * 300)))
        lines = events.split(b"\r\n")
        self.assertEqual(lines.count(b"BEGIN:VEVENT"), 1)
        self.assertLessEqual(max(map(len, lines)), 75)

    def test_incomplete_or_ambiguous_scans_fail(self):
        first = page(market(), cursor="1", total=2)
        cases = [
            ("repeated market address", [first, page(market(), total=2)]),
            ("repeated cursor", [first, page(market(2), cursor="1", total=2)]),
            ("Incomplete market list", [page(market(), total=2)]),
            ("changing market count", [first, page(market(2), total=3)]),
            ("Expected an available", [dict(page(market()), state="unavailable")]),
            ("Expected an available", [dict(page(market()), freshness="stale")]),
            ("timezone-aware", [page(dict(market(), expiry="2027-01-02T00:00:00"))]),
            ("ten-page limit", [page(market(i), cursor=str(i), total=11) for i in range(1, 11)]),
        ]
        for message, pages in cases:
            with self.subTest(message=message), self.assertRaisesRegex(ValueError, message):
                run_scripts(*pages)


if __name__ == "__main__":
    unittest.main()
