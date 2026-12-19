# Build a Pendle maturity calendar in Kestra

[Download the flow](https://raw.githubusercontent.com/bitpont/integrations/main/examples/kestra/pendle-maturity-calendar.yaml) to see which Ethereum Pendle markets expire within a chosen window. One manual execution produces a JSON report and, when there are upcoming maturities, an iCalendar file. The flow reads [Bitpont market data](https://www.bitpont.com/api/v1/read/pendle.markets?network=ethereum) without a key or wallet. It never submits transactions.

## Run once

1. Use a trusted Kestra worker with the Python Scripts plugin, the Process task runner, Python 3.11 or newer and HTTPS access to `www.bitpont.com`. This flow was tested on Kestra 2.0.16 with plugin 2.0.0 and Python 3.13.5. The scripts use only Python’s standard library.
2. Review [the YAML](pendle-maturity-calendar.yaml). Choose your namespace in place of `company.analytics`. Check for an existing `pendle-maturity-calendar` flow there first. Import the file or paste it into the flow editor, then save.
3. Execute manually. Set `window_days` from 1 to 365, or keep the 30-day default. The scan starts in UTC and includes expiries after the start through the end of the window.

## Read the outputs

| Task | What to check |
| --- | --- |
| `scan` | Download `maturities.json` for the UTC range, market count and list of matching addresses, names and expiry times. |
| `summary` | Use `scanned`, `due` and the report reference in downstream tasks. |
| `calendar` | When `due` is positive, download `pendle.ics` and open it in a calendar app. Each event uses the Ethereum market address as its stable identifier. |
| `empty_window` | A completed scan found no matching expiries. There is no calendar file for this run. |

A failed scan leaves the result unknown. The flow rejects stale pages, repeated cursors, duplicate markets, inconsistent totals and scans beyond ten pages. Check the execution log before retrying. It does not retry automatically.

The daily 09:15 UTC schedule is disabled. Before enabling it, check [request limits](https://www.bitpont.com/developers/free-access/) and decide how to consume each generated file. The flow does not synchronize a calendar account. Repeated manual imports can create duplicates in clients that ignore event identifiers.

## Check the scripts offline

From the repository root, use a Python 3.11+ environment with PyYAML installed and run the following command. PyYAML is only needed to read the flow for these tests.

```sh
python3 -B examples/kestra/test_calendar.py
```

The tests run the two embedded scripts against simulated pages in a temporary directory. They do not start a worker or contact Bitpont.
