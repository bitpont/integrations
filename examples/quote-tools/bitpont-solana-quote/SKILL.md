---
name: bitpont-solana-quote
description: Estimate a specified SOL to USDC or USDC to SOL swap on Solana with Bitpont. Use only for explicit swap quote requests. Reports the minimum, quoted fee and timestamp without a wallet.
---

# Get a Solana swap estimate

Confirm the user wants an estimate on Solana and has supplied the token to
sell and its amount. Ask for missing details. Never request a wallet address,
private key, seed phrase or signature. For a general spot price, skip this tool.

The script sends the two public mints, the input amount and 50 basis points
of slippage to the hosted Bitpont quote API. The service receives the network
request from the sandbox. Use the script only when that request is permitted.

Choose the direction requested. Pass only the literal symbol SOL or USDC and
a positive decimal number without signs, commas or exponents. SOL allows nine
decimal places and USDC allows six. Never round the user's amount.

```sh
python3 /mnt/skills/custom/bitpont-solana-quote/scripts/quote.py SOL 0.01
```

For the reverse direction, the final two arguments could be `USDC 10`.
Use the mounted skill directory if the host supplies a different path.

Report the timestamp, exact sell amount, estimated and minimum received,
slippage, quoted fee with its token, and the returned Bitpont review link.
Keep the quoted amounts as shown. Network fees may apply. The estimate can
change and the market link starts a fresh review. No funds moved.

On failure, report that no estimate is available. Never infer an amount from
an earlier quote or a market price. Stop after presenting the estimate.
