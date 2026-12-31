# USDC supply APY on a PhoneBox panel

This one-file example sends the USDC supply rate on Aave Base to PhoneBox's built-in **Pushed value** widget. The subtitle shows the UTC time of the source block. The widget's age shows time since delivery. A reading expires 15 minutes after the block, even if the script stops.

## Run on the PhoneBox computer

1. Install Node.js 22 or newer and start the PhoneBox agent.
2. Save [aave-base.mjs](./aave-base.mjs) in an empty folder. No npm install is needed.
3. Add a **Pushed value** widget with key `aave-base-usdc`, use the big or automatic style and leave its initial value blank.
4. In that folder, run `node aave-base.mjs` for one update. Run `node aave-base.mjs --watch` to refresh every ten minutes. Press Ctrl+C to stop.

If the local agent uses another port, set the environment variable `PHONEBOX_PORT` to that number before running the script. The default is 8765. The script always uses loopback. It does not configure PhoneBox, use the Wi-Fi webhook key or install a background task.

## What the value means

The [reserve snapshot](https://www.bitpont.com/earn/base/aave/usdc/) reports the annualized supply rate as a percentage. It can change. A real zero is shown as **0.00%**. Missing, stale, paused, frozen and mismatched observations show **Unavailable**. A failed local push leaves the prior value to expire on its original schedule.

## Data and privacy

LiMiT operates Bitpont and maintains this example. Each run sends one HTTPS GET to [www.bitpont.com](https://www.bitpont.com/api/v1/read/aave.reserve?network=base) for the public Aave reserve on Base. The service sees the request IP, standard HTTP headers and the fixed network selection. In watch mode the next request follows ten minutes after the last update. Neither request follows redirects.

The script posts the display text and expiry to `http://127.0.0.1:8765/api/push/aave-base-usdc` on your PC, using the configured port if changed. PhoneBox can retain that value in its local data file and show it on paired panels. The script prints the result to your terminal. It writes no files and reads no wallet, balances, agent settings, account details or pairing keys.

## Verification

Tested on Windows with Node.js 24 and the PhoneBox [0.13.11 widget source](https://github.com/ersinkoc/phonebox/tree/876b354ebf57f4acbfac8dfc5417549e128735ec). A loopback test receiver and a simulated DOM exercised the Pushed value renderer with live data, zero, a missing rate and an expired item. No physical phone or running PhoneBox installation was used. From the repository root, run `node --test tests/phonebox.test.mjs` for offline checks.
