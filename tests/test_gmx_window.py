"""Replay the published notebook definitions without a kernel, plotting or network."""
import io
import json
import unittest
from contextlib import redirect_stdout
from pathlib import Path

NOTEBOOK = Path(__file__).resolve().parents[1] / "examples/bitpont-gmx-history.ipynb"
HOUR = 3600
END = 15 * HOUR + 20000 * 24 * HOUR


def pair(observed):
    return {market: {
        "resource": "gmx.chart", "state": "available", "freshness": "observed",
        "observedAt": observed * 1000,
        "data": {"network": "arbitrum", "market": market, "interval": "1h",
                 "stale": False, "candles": [
                     {"time": END - (i + 1) * HOUR, "close": 200 - i}
                     for i in range(170)]}} for market in ("btc", "eth")}


class WindowTests(unittest.TestCase):
    def setUp(self):
        self.scope = {}
        for cell in json.loads(NOTEBOOK.read_text(encoding="utf-8"))["cells"]:
            if cell["cell_type"] == "code":
                self.assertIsNone(cell["execution_count"])
                self.assertEqual(cell["outputs"], [])
            if cell["id"] in {"gmx-03", "gmx-07", "gmx-10"}:
                exec("".join(cell["source"]), self.scope)
        self.sources = {"API": pair(END + 60)}
        self.output = io.StringIO()

    def compare(self, hours=24):
        with redirect_stdout(self.output):
            return self.scope["compare"](self.sources, hours, END + 120)

    def test_equal_windows(self):
        self.sources["MCP"] = pair(END + 35)
        for hours in (24, 72, 168):
            dates, prices = self.compare(hours)
            self.assertEqual(dates[-1].timestamp(), END)
            self.assertEqual(len(prices["eth"]), hours + 1)
            self.assertIn(f"{hours + 1} of {hours + 1}", self.output.getvalue())
        self.assertNotIn("Warning", self.output.getvalue())

    def test_replay_one_second_before_boundary(self):
        original, _ = self.compare()
        self.sources["MCP"] = pair(END - 1)
        for reply in self.sources["MCP"].values():
            reply["data"]["candles"].pop(0)
        snapshot = {"sources": self.sources, "captured_at": END + 120}
        plots = []
        self.scope["plot_changes"] = lambda dates, prices: plots.append(dates)
        self.scope["time"] = lambda: self.fail("Replay read the current clock")
        with redirect_stdout(self.output):
            self.scope["replay"](json.loads(json.dumps(snapshot)), 24)
        self.assertEqual((original[-1] - plots[0][-1]).total_seconds(), HOUR)
        self.assertEqual(len(plots[0]), 25)
        for label in ("cutoffs differ", "14:59:59", "15:01:00", "14:00:00", "15:02:00"):
            self.assertIn(label, self.output.getvalue())

    def test_missing_close(self):
        self.sources["API"]["eth"]["data"]["candles"].pop(3)
        with self.assertRaisesRegex(ValueError, "missing closes"):
            self.compare()
        self.assertIn("24 of 25", self.output.getvalue())

    def test_empty_series(self):
        self.sources["API"]["eth"]["data"]["candles"].clear()
        with self.assertRaisesRegex(ValueError, "missing closes"):
            self.compare()
        self.assertIn("0 of 25", self.output.getvalue())

    def test_duplicate(self):
        candles = self.sources["API"]["btc"]["data"]["candles"]
        candles.append(candles[0])
        with self.assertRaisesRegex(ValueError, "repeated hour"):
            self.compare()

    def test_stale(self):
        self.sources["API"] = pair(END - HOUR)
        with self.assertRaisesRegex(ValueError, "observation time"):
            self.compare()

    def test_disagreement(self):
        self.sources["MCP"] = pair(END + 10)
        self.sources["MCP"]["btc"]["data"]["candles"][1]["close"] += 1
        with self.assertRaisesRegex(ValueError, "disagree"):
            self.compare()


if __name__ == "__main__":
    unittest.main()
