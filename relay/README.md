# Widget quote relay

This optional Node.js 24 handler lets a partner show Bitpont estimates on its own domain. The browser sends the requested market, amount, slippage and any applicable public address to the partner. The server resolves the exact token identities, validates the request and calls the corresponding Bitpont quote endpoint. A user must review a fresh quote and authorize any transaction on Bitpont.

## Local preview

Run these commands from the package root.

```bash
node --test relay/relay.test.mjs
node relay/server.mjs
```

Open [the local studio](http://127.0.0.1:8787/) using that exact address. The tests use simulated responses on loopback. The preview makes live quote requests when you request an estimate. It binds only to 127.0.0.1 and serves the four studio assets in `dist/`. Stop with Ctrl+C.

## Mount on a partner website

Create the handler once per process. Mount it before any middleware that parses or consumes the body. Preserve the browser's original Host and Origin through your TLS reverse proxy. Use the exact public HTTPS origin with its port when nonstandard and without a trailing slash. Only the URL below is routed to this handler.

```js
import {createRelay} from './relay/index.mjs';

const quote = createRelay({origin:'https://wallet.example'});

export function handleRequest(req, res) {
  if (req.url === '/bitpont/quote') return quote(req, res);
  return serveYourExistingSite(req, res);
}
```

A browser on that site can request a quote as follows.

```js
const response = await fetch('/bitpont/quote', {
  method: 'POST',
  credentials: 'omit',
  redirect: 'error',
  headers: {'Content-Type':'application/json'},
  body: JSON.stringify({
    id:'b~base~0x833589fcd6edb6e08f4c7c32d4f71b54bda02913~ethereum~0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
    quantity:'100', slippageBps:50
  })
});
const result = await response.json();
if (!response.ok) throw Error(result.error);
// Check result.id, result.quantity, result.slippageBps and result.view before display.
```

The request must be a flat JSON object, up to 2,048 bytes. Send the exact market ID, a positive human-readable decimal string within the input token's precision and an integer slippage in basis points. Additional keys and repeated keys are rejected. Only send an allowed public address as `wallet`. Omit the field entirely when disconnected.

| Market ID | Public wallet | Successful response |
| --- | --- | --- |
| `s~network~inputAddress~outputAddress` | Optional on EVM, required on Aptos, omitted on other networks | `{id, quantity, slippageBps, view}` |
| `b~sourceNetwork~inputAddress~destinationNetwork~outputAddress` | Omit for all bridges | `{id, quantity, slippageBps, view}` |
| One of the 18 original IDs in `core/routes.mjs` | Required on EVM swaps, omitted otherwise | `{id, quantity, slippageBps, quote}` |

Use the case-sensitive network slugs and asset identifiers supplied by the catalogue. A listed market can lack a current quote. For a disconnected EVM estimate use the catalogue ID and leave out `wallet`. An EVM comparison with a wallet uses the intended 20-byte public address. Keep the existing 1–300 basis point limit on legacy requests.

| Outcome | HTTP status | Expected behavior |
| --- | --- | --- |
| Valid estimate | 200 | Show the returned terms until expiry or an input change. |
| Invalid request | 400, 403, 404, 405, 408, 413, 415 | Correct the origin, path, method, encoding or request fields. |
| Capacity reached | 429 | Honor Retry-After and wait for a new user request. |
| Quote unavailable or response fails validation | 502 | Clear old estimates and retain the exact Bitpont market link. |
| Quote deadline exceeded | 504 | Clear old estimates and let the user request a fresh quote. |

Errors return a short `error` code. Honor `Retry-After` on any status that includes it. Each handler accepts two in-flight jobs and 20 attempts per rolling minute across both formats. Catalogue lookups count toward that limit, including failed lookups. The relay honors upstream wait instructions and cancels the upstream fetch on disconnect. The request body deadline is five seconds and the upstream fetch signal is bounded by 27 seconds. Rate limits are local to this process. Multiple instances and other products sharing the same outbound address must observe a shared upstream budget.

## Deployment checks

- Terminate HTTPS at your normal ingress and limit requests there per client. Set a shared budget for multiple replicas. Origin checks protect browser policy but do not authenticate a caller.
- Set an ingress body limit, header and body timeouts, and a response timeout above the quote deadline. Disable caching for this route and preserve Retry-After. Avoid HTTP redirects and automatic retries.
- Keep this API same-origin. Restrict outbound access to the expected Bitpont HTTPS host. The server creates its own fixed requests and forwards no visitor cookies, authorization headers or supplied URLs.
- Clearly disclose that any supplied public address is shared with the partner and Bitpont. Keep request bodies, response bodies and wallet addresses out of proxy logs, analytics and error reports. No private key, seed phrase or signature is needed.
- Leave wallet signing, route selection and final fee confirmation to the user on the exact Bitpont market. Treat all estimates as indicative. A quoted fee provides no proof of settlement.
