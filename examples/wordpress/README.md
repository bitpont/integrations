# Help visitors get USDC on Base

Place this pattern beside a Base payment or onboarding guide. Someone with ETH on Base can [swap it for USDC](https://www.bitpont.com/swap/base/eth/usdc/). Someone with USDC on Ethereum can [review a bridge to Base](https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/). Visitors who already hold USDC on Base can skip both steps.

## Import the pattern

1. [Save the pattern JSON](https://raw.githubusercontent.com/bitpont/integrations/main/examples/wordpress/Bitpont-USDC-on-Base.json). Use the JSON file itself, without copying it into an HTML block.
2. In WordPress with a block theme, open **Appearance → Editor → Patterns**. Select **Add pattern → Import pattern from JSON** and choose the file.
3. Edit a draft page. In the block inserter, open **Patterns → My patterns** and insert **Bitpont USDC on Base** once. The pattern is unsynced, so each copy can be edited independently.
4. Preview on mobile and desktop. Confirm the networks and assets on both buttons and keep the fee and wallet notice visible. Your theme controls typography and spacing.

The pattern contains only core WordPress blocks. It adds no scripts, tracking, quotes or wallet connection. A click opens the selected market on Bitpont.com. No amount, address or payment instruction is passed.

## Before using either route

Enter the amount on Bitpont and check the destination network, token, minimum received, gas and [Bitpont and provider fees](https://www.bitpont.com/fees/). Rates and availability can change. Bridges can take time to settle. Keep enough ETH for gas on the relevant networks. Check any token allowance and the transaction details in your wallet before signing. Opening a link does not authorize a transfer or pay a merchant.

To remove the panel, delete its outer Group from each page where you inserted it. Deleting the library pattern alone leaves existing copies in place.
