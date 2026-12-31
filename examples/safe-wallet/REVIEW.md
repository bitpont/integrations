# Safe app hosting and review plan

Bitpont is a LiMiT product. This is an independent Base USDC payout reviewer. Its web app uses the Safe Apps SDK to read a Safe and check a payment file. It does not submit transactions. An operator can separately open Bitpont to request a swap or import a CSV for bulk payments.

## Release gate

Check [Safe's listing instructions](https://github.com/safe-global/safe-apps-list) before submission. The December 2026 review found new listings paused. No directory acceptance is implied. A public HTTPS build, a production Safe test and a review of the applicable audit requirements remain necessary. Include the exact deployed commit and URL in any later submission.

## Serve a static build

1. Build from the repository following the [source instructions](README.md#build-from-a-source-checkout), then run `python3 pack.py --site`. Extract `dist/Bitpont-Safe-HTTPS.zip` at a dedicated HTTPS origin or a dedicated directory with a trailing slash. Keep the existing local server bound to loopback.
2. Serve `index.html` at the directory root, preserving query parameters. Serve `app.js` as JavaScript, `style.css` as CSS, `icon.svg` as SVG and `manifest.json` as JSON. Preserve the licenses. Avoid sign-in redirects, third-party scripts, cookies, file uploads and unrelated assets.
3. For this app's HTML only, allow the Safe host to embed the app. A site-wide frame denial would block it. Preserve all unrelated pages' policies. Recommended response headers follow.

```http
Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors https://app.safe.global
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
Cache-Control: no-store
```

Serve the manifest and icon with `Access-Control-Allow-Origin: https://app.safe.global`. Check the final responses at the public edge, including any inherited X-Frame-Options or CSP. Do not enable wildcard framing. A staging review would need its own explicitly approved Safe origin in both the CSP and SDK allowlist.

## QA checklist

- Load the app outside Safe with a browser wallet already present. No injected provider should be requested. Confirm that file review works and balance checks remain disabled.
- Add the HTTPS directory as a custom app inside Safe Wallet. Check the icon, app name and automatic Safe selection. On a different chain, no funding link should be shown. An independent expected address must match the Base Safe before balance review.
- Use the repository's [synthetic Transaction Builder fixture](../usdc-funding/safe-demo/synthetic-batch.json) for standalone review only. The two payments must sum to 25 USDC and export to two exact rows. Never pay sample recipients.
- Under a simulated Base host with the fixture's Safe address, try 20 USDC with a reserve of 2. Expect a gap of 7 and an ETH to USDC review link. With 27 USDC expect a bulk payment link. Stop before any wallet authorization.
- Change the reserve, change the Safe, try an invalid address or a duplicate recipient, and retry after expiry. Old results should clear on edits, reconnect or expiry. Changed accounts must fail the next balance check.
- Test `?utm_source=SafeWallet` with unrelated parameters. Only the exact source tag may appear on the two action links. The recipient list, connected account, amount, file name and arbitrary query data must stay out of those links.
- Check browser requests. Confirm no signed messages, transaction proposals, remote payment files or automatic transfers. Review the external flow and any applicable third-party audits independently.

## Contract scope

The app deploys no contracts. It reads native Base USDC at `0x833589fcd6edb6e08f4c7c32d4f71b54bda02913` on chain 8453. It reads the latest block, then calls `balanceOf` at that block. It recognizes direct `transfer(address,uint256)` records solely to parse imported files. No transfer or approval is submitted. The read ABI is below.

```json
[{"type":"function","name":"balanceOf","stateMutability":"view","inputs":[{"name":"account","type":"address"}],"outputs":[{"name":"","type":"uint256"}]}]
```

Independent audit coverage has not been established here. Resolve Safe's evidence requirements for the token and external user flows before requesting review.
