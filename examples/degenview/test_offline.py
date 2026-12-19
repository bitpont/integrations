"""Offline tests. Generated OHLC inputs are synthetic and never sent anywhere."""
from contextlib import redirect_stdout
import copy
import csv
from io import StringIO
import json
from pathlib import Path
import tempfile
import unittest

from offline import HOUR, completed, export, project

BASE = Path(__file__).resolve().parent


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def sample():
    t = 500000 * HOUR
    stamp = (t + 95) * 1000
    bars = [dict(time=t+(n-2)*HOUR, open=10+n, high=12+n, low=9+n, close=11+n) for n in range(3)]
    market = dict(at=stamp, stale=False, symbol="BTC", network="arbitrum", market="btc", interval="1h", candles=bars)
    return dict(resource="gmx.chart", data=market, state="available", freshness="observed",
                servedAt=stamp+1, observedAt=stamp)


class Check(unittest.TestCase):
    def test_column_mapping(self):
        raw = project(sample_setup, sample())
        self.assertEqual(len(raw), 3)
        self.assertEqual(raw[:-1], completed(sample()))
        self.assertEqual(raw[0], ((500000-2)*HOUR, 10, 12, 9, 11))

    def test_closed_only(self):
        data = sample()
        first = completed(data)
        self.assertEqual(len(first), 2)
        data["data"]["candles"].pop()
        self.assertEqual(first, completed(data))

    def test_export(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp)
            saved, out = path / "in.json", path / "out.csv"
            saved.write_text(json.dumps(sample()), encoding="utf-8")
            with redirect_stdout(StringIO()):
                export(saved, out)
            with out.open(encoding="utf-8") as f:
                rows = list(csv.reader(f))
            self.assertEqual(rows[0], ["time","open","high","low","close"])
            self.assertEqual(len(rows), 3)
            self.assertEqual(rows[-1][-1], "12")
            self.assertRaises(FileExistsError, export, saved, out)
            config = read(BASE / "bitpont-gmx-btc-file.json")
            self.assertNotIn("request", config)
            self.assertFalse(config["watch"])
            self.assertEqual(config["mapping"], sample_setup["mapping"])
            self.assertFalse(config["series"][0]["has_volume"])

    def test_reject_bad_envelope(self):
        for parent, key, value in [("", "state", "partial"), ("", "observedAt", 1), ("", "resource", "other"),
                ("", "freshness", "unknown"), ("", "observedAt", None), ("data", "stale", True),
                ("data", "market", "eth"), ("data", "network", "other"), ("data", "symbol", "ETH"),
                ("data", "isPartial", True), ("data", "interval", "4h"), ("data", "candles", [])]:
            with self.subTest(key=key):
                response = sample()
                (response[parent] if parent else response)[key] = value
                self.assertRaises(ValueError, completed, response)

    def test_bad_rows(self):
        for key, value in [("time", 1), ("time", 500000*HOUR), ("time", 499997*HOUR),
                           ("close", None), ("low", True), ("open", 0), ("high", float("nan")), ("low", 88)]:
            with self.subTest(key=key, value=value):
                response = sample()
                response["data"]["candles"][1][key] = value
                self.assertRaises(ValueError, completed, response)

    def test_provider_fixed(self):
        setup = copy.deepcopy(sample_setup)
        setup["request"]["url"] = "https://example.invalid/"
        self.assertRaises(ValueError, project, setup, sample())


sample_setup = read(BASE / "bitpont-gmx-btc-web.json")
if __name__ == "__main__":
    unittest.main(verbosity=2)
