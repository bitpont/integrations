# Bitpont for OpenBB and FINOS Workspace

Compare GMX long and short open interest and inspect Pendle yields by maturity on Arbitrum. This local backend supplies two HTML widgets, their underlying JSON rows and one dashboard. It runs with Node.js 24 and no additional packages. It has no wallet, key or order entry fields.

## Try it offline

From the repository root, start the synthetic example.

```sh
node openbb/server.mjs --demo
```

Open [GMX](http://127.0.0.1:5050/gmx?theme=light) or [Pendle](http://127.0.0.1:5050/pendle?theme=light) in a browser. The demo labels all data as synthetic. Example A shows 76% long interest. Demo USD has a spread of 80 basis points for the first maturity and −60 for the second.

## Connect live markets

1. Stop the demo with Ctrl+C. Start the server with `node openbb/server.mjs`.
2. In [FINOS Workspace](https://workspace.finos.org/quick-start), open **Connections → Connect Backend**. For a local connection enter **Bitpont** and `http://localhost:5050`. Use the Docker instructions below if the Workspace API runs on a separate container network.
3. Choose **Test**. Expect two widgets and one app. Choose **Add**.
4. Open **Apps → Bitpont Arbitrum markets**. Alternatively add the two widgets individually from the Bitpont category. Refresh the connection if switching from demo to live mode.

The endpoints also follow the [OpenBB HTML widget format](https://docs.openbb.co/workspace/developers/widget-types/html). The web client origins allowed for direct requests are `http://localhost:3000`, `http://127.0.0.1:3000` and `https://pro.openbb.co`. The default server listens on IPv4 loopback only.

### Private Docker network

If your Workspace API cannot reach loopback, run the adapter as a sibling container on the same trusted Docker network. From a POSIX shell in the repository root, replace `YOUR_WORKSPACE_NETWORK` with that network's name. Keep the port unpublished. This server has no authentication and every container on that network may read the data.

```sh
docker run --rm --name bitpont-markets --network YOUR_WORKSPACE_NETWORK \
  --mount "type=bind,src=$PWD/openbb,dst=/adapter,readonly" \
  node:24-alpine node /adapter/server.mjs --container
```

Connect to `http://bitpont-markets:5050` from Workspace. The container needs outbound HTTPS access to www.bitpont.com. Add `--demo` after `--container` for offline sample data.

## Read the numbers

| Widget | Calculation | Data to verify |
| --- | --- | --- |
| [GMX](https://www.bitpont.com/api/v1/read/gmx.markets) | Long share is long interest divided by total interest for that market. Short share is the remainder after rounding to 0.01%. | The raw view preserves integer strings. Both shares are null when combined interest is zero. |
| [Pendle](https://www.bitpont.com/api/v1/read/pendle.markets?network=arbitrum) | Spread in basis points is 10,000 times the difference between implied and underlying APY, computed before display rounding. | Compare the address and maturity. Two markets can use the same symbol. The spread describes the two rates at observation time. |

The two feeds update independently. Compare their UTC timestamps before interpreting a snapshot. Values describe only the markets in the API response. Each route reuses the same request for 30 seconds. A missing, partial, paginated, invalid or stale snapshot returns HTTP 503. Check the system clock and retry after 30 seconds. Observations and GMX market updates must be within five minutes and at most 30 seconds ahead. [Public API limits](https://www.bitpont.com/developers/free-access/) apply to live reads.

## Inspect or test

| Path | Response |
| --- | --- |
| `/widgets.json`, `/apps.json` | Widget definitions and dashboard layout |
| `/gmx`, `/pendle` | HTML tables with light and dark themes |
| `/gmx?raw=true`, `/pendle?raw=true` | JSON rows with complete market addresses and UTC timestamps |

Run `node --test tests/openbb.test.mjs` from the repository root for offline checks. The tests use synthetic data and a temporary loopback port.
