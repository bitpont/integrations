# Help visitors get USDC on Base or Solana

Choose the pattern for the network that receives USDC. Both patterns use [WordPress core blocks](https://wordpress.org/documentation/article/site-editor-patterns/).

## Solana

Use [Bitpont USDC on Solana](./Bitpont-USDC-on-Solana.json) beside a Solana deposit or payment guide. A visitor can [swap SOL](https://www.bitpont.com/swap/sol/usdc/) or [swap USDT](https://www.bitpont.com/swap/usdt/usdc/) on Solana. For funds on BNB Smart Chain, the separate bridge buttons start with [Binance-Peg USDC](https://www.bitpont.com/bridge/evm-56/usdc/solana/usdc/) or [Binance-Peg USDT](https://www.bitpont.com/bridge/evm-56/usdt/solana/usdc/).

Check that the receiving mint is `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`. A source transaction alone cannot confirm delivery on Solana.

## Base

Place this pattern beside a Base payment or onboarding guide. Someone with ETH on Base can [swap it for USDC](https://www.bitpont.com/swap/base/eth/usdc/). Someone with USDC on Ethereum can [review a bridge to Base](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/). Visitors who already hold USDC on Base can skip both steps.

## Import the pattern

1. Open the [Solana pattern](./Bitpont-USDC-on-Solana.json) or [Base pattern](https://raw.githubusercontent.com/bitpont/integrations/main/examples/wordpress/Bitpont-USDC-on-Base.json). Save the JSON file. On a GitHub file page, select **Download raw file**.
2. In WordPress with a block theme, open **Appearance → Editor → Patterns**. Select **Add pattern → Import pattern from JSON** and choose the file.
3. Edit a draft page. In the block inserter, open **Patterns → My patterns** and insert **Bitpont USDC on Solana** or **Bitpont USDC on Base** once. The pattern is unsynced, so each copy can be edited independently.
4. Preview on mobile and desktop. Confirm the networks and assets on each button and keep the fee and wallet notice visible. Your theme controls typography and spacing.

The pattern contains only core WordPress blocks. It adds no scripts, tracking, quotes or wallet connection. A click opens the selected market on Bitpont.com. No amount, address or payment instruction is passed.

## Before using a route

Enter the amount on Bitpont and check the destination network, token, minimum received, gas and [Bitpont and provider fees](https://www.bitpont.com/fees/). Rates and availability can change. Bridges can take time to settle. Check gas needs on both networks, including BNB on BNB Smart Chain and SOL on Solana. Check any token allowance and the transaction details in your wallet before signing. Opening a link does not authorize a transfer or pay a merchant.

To remove the panel, delete its outer Group from each page where you inserted it. Deleting the library pattern alone leaves existing copies in place.
