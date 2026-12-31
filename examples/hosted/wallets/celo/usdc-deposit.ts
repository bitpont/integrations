import type BigNumber from 'bignumber.js'

type Account = { type: string, address: string }
const mainnetChainId = '42220'
const isValidAddress = (address: string) => /^0x[0-9a-f]{40}$/i.test(address)

// The registry also contains an older Optics token with the same symbol.
// https://developers.circle.com/stablecoins/usdc-contract-addresses
export const celoUSDC = '0xcebA9300f2b948710d2653dD7B07f33A8B32118C'

export const sources = [
	{ id: 'base', name: 'Base' },
	{ id: 'arbitrum', name: 'Arbitrum' },
	{ id: 'optimism', name: 'Optimism' },
	{ id: 'polygon', name: 'Polygon' },
	{ id: 'ethereum', name: 'Ethereum' },
]

export function usdcRoute(source: string): string | undefined {
	if (!sources.some(s => s.id === source)) return undefined
	return `https://www.bitpont.com/bridge/${source}/usdc/evm-42220/usdc/`
}

export function canReceive(chainId: string, account: Pick<Account, 'type' | 'address'>): boolean {
	return chainId === mainnetChainId &&
		(account.type === 'local' || account.type === 'ledger') &&
		isValidAddress(account.address) && !/^0x0{40}$/i.test(account.address)
}

export async function readDepositBalance(
	chainId: number,
	address: string,
	token: { decimals: () => Promise<number>, balanceOf: (address: string) => Promise<BigNumber> },
): Promise<BigNumber> {
	if (chainId.toString() !== mainnetChainId) throw new Error('Expected Celo mainnet')
	if (await token.decimals() !== 6) throw new Error('Unexpected USDC decimals')
	const balance = await token.balanceOf(address)
	if (!balance.isInteger() || balance.isNegative()) throw new Error('Invalid USDC balance')
	return balance
}
