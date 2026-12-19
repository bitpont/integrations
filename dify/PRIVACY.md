# Bitpont USDC Route Lookup privacy policy

The plugin accepts two network selections. It sends their public chain IDs, the corresponding fixed USDC token contract addresses and a result limit of two to Bitpont over HTTPS. Bitpont uses those fields to look up a directed pair in its public catalog. These contract addresses identify tokens, never a user's wallet.

The plugin does not ask for or forward a personal identifier, wallet address, balance, amount, account, conversation, Dify user ID, authentication token or private key. It has no persistent storage or analytics. It returns the result to the calling Dify workflow. Your Dify deployment may retain workflow inputs and outputs under its own settings.

Bitpont and its hosting providers can receive the calling server's IP address, request time, path, user agent and technical error information for service delivery, security and troubleshooting. An IP address can be personal data. See the [Bitpont privacy policy](https://www.bitpont.com/privacy/) for processing, retention and rights. The plugin calls no other service. If you follow a returned link, your browser will contact Bitpont separately.

For questions about this plugin, contact partnerships@bitpont.com.
