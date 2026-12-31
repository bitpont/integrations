# Review Base USDC payments in Safe Wallet

This independent custom app runs on your computer inside [Safe Wallet](https://app.safe.global/). It compares the Safe's native USDC balance on Base with your payment list plus a reserve. You can export the list for Bitpont and choose whether to open a swap or a bulk payment. It never requests a signature or proposes transactions.

## Run the app

1. [Download the ready-to-run ZIP](https://raw.githubusercontent.com/bitpont/integrations/main/examples/safe-wallet/Bitpont-Safe-Wallet.zip) and extract it. Use Node.js 22.14 or newer. From the directory containing `serve.mjs`, run `node serve.mjs`. No package install is needed for the ZIP.
2. Open `http://localhost:43851` in your browser to check the app. In this view you can review a file and export CSV. Balance checks require Safe Wallet.
3. In your Base Safe at [app.safe.global](https://app.safe.global/), select **Apps → My custom apps → Add custom app**. Enter `http://localhost:43851` and review the app before adding it. Chrome may ask for local network access. Only proceed on the correct site with the local server you started.
4. Open **Bitpont · Base payouts**. The app detects the selected Base Safe automatically. Confirm it against your records by entering the expected Safe address independently. Specify the USDC you need to keep available for pending payments and other commitments. Enter 0 if none.
5. Choose an approved file, select **Review file** and compare every recipient and amount against your records. Download the CSV if needed and select **Check Safe balance**.
6. When finished, remove the custom app and press Ctrl+C in the terminal. Another process can reuse a local address later.

## How to read the result

- **Shortfall** opens [ETH to USDC on Base](https://www.bitpont.com/swap/base/eth/usdc/). Check the destination, fees and minimum received. A personal wallet swap does not automatically fund your Safe. Recheck the balance after settlement.
- **Covered** opens [Base bulk payments](https://www.bitpont.com/treasury/base/bulk-payments/). Import the CSV yourself. Verify the network, Safe, token, recipients, fees and pending transfers again before signing. Avoid paying the same file twice.

For example, 25 USDC in payments plus a 2 USDC reserve requires 27 USDC before fees. With 20 USDC available the gap is 7 USDC. A balance check expires within 15 seconds. The check cannot confirm ownership or predict gas, pending spending or final settlement.

## Accepted files

- CSV with the exact header `address,amount` and one unquoted recipient and decimal amount per row. The [CashClaw payout proposal](https://github.com/ertugrulakben/cashclaw/pull/17) exports this format. CSV carries no chain or token information. Confirm both separately.
- Safe Transaction Builder JSON v1.0 for the same Safe on Base (8453), with direct ERC-20 transfers and zero ETH value.
- Both formats accept 1–50 distinct recipients, positive amounts with up to six decimal places and files up to 512 KiB. Only native USDC at `0x833589fcd6edb6e08f4c7c32d4f71b54bda02913` on Base is supported. Exclude the zero address, the Safe itself and the token contract.

## Privacy and scope

The local server listens on IPv4 loopback and accepts the host `localhost:43851`. It serves static files. Payment files are processed in the browser. Inside Safe the SDK reads the connected account and chain on open. The balance button rechecks the account and network, then requests block and token balance data. The only supported source tag is `utm_source=SafeWallet`. The Bitpont links contain no wallet address, payment amount or recipient list. A manual import on Bitpont is a separate step.

Bitpont is a LiMiT product and can earn [fees](https://www.bitpont.com/fees/). This custom app is distributed independently of Safe's app directory. The [source](https://github.com/bitpont/integrations/tree/main/examples/safe-wallet) and ZIP are available in the Bitpont integrations repository.

## Build from a source checkout

From the repository root, run the following commands. The source uses the adjacent USDC funding module. The ZIP already includes its compiled code.

```sh
cd examples/safe-wallet
npm ci --ignore-scripts
npm test
npm run build
python3 pack.py --check
node serve.mjs
```

Use `python3 pack.py` after rebuilding to regenerate the ZIP. Python 3 is only needed to package or verify the archive. The archive includes first-party terms and third-party notices.

For static hosting, run `python3 pack.py --site` and follow the [hosting and QA plan](REVIEW.md). The build step does not publish a site or request a directory listing.
