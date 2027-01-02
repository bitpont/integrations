"""Run from this directory with python3 -m unittest test_sol_usdc_alert."""
import io
import json
import unittest
from contextlib import redirect_stdout, redirect_stderr
from unittest.mock import patch

import sol_usdc_alert as app


def response(minimum, **changes):
    quote = dict(inputMint=app.SOL, outputMint=app.USDC, amount="1000000000",
                 submitted=False, slippageBps=50, minOut=str(minimum),
                 outAmount="151000000")
    quote.update(changes)
    data = dict(workspace=app.PAIR_PATH, quote=quote)
    return io.BytesIO(json.dumps(dict(state="available", data=data)).encode())


class AlertTests(unittest.TestCase):
    def test_crossings(self):
        values = [149999999, 150000000, 0, 150000001, 149999999, 150000000]
        output = io.StringIO()
        with (
            patch("sys.argv", ["alert", "1", "150", "--interval", "30"]),
            patch.object(app, "urlopen", side_effect=map(response, values)),
            patch.object(app.time, "sleep", side_effect=[None]*5+[KeyboardInterrupt]),
            redirect_stdout(output), redirect_stderr(io.StringIO()),
            self.assertRaises(KeyboardInterrupt),
        ):
            app.main()
        alerts = [json.loads(line)["alert"] for line in output.getvalue().splitlines()]
        self.assertEqual(alerts, [False, True, False, False, True])

    def test_mismatch(self):
        for change in (dict(submitted=True), dict(outputMint="other"),
                       dict(amount="1"), dict(slippageBps=100), dict(outAmount="1")):
            with patch.object(app, "urlopen", return_value=response(150000000, **change)):
                with self.assertRaises(ValueError):
                    app.quote_minimum(app.quantity("1", 9))

    def test_invalid_quantity(self):
        for value in ("0", "1e2", "-1", "0.0000001"):
            with self.assertRaises(ValueError):
                app.quantity(value, 6)
