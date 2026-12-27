# Monitor Ethereum USDC on Aave V3 in Excel or Power BI

Use this one-row Power Query to check the reserve before opening [Aave V3 USDC on Bitpont](https://www.bitpont.com/earn/ethereum/aave/usdc/). It reads the [public reserve endpoint](https://www.bitpont.com/api/v1/read/aave.reserve?network=ethereum) without a key or wallet. It sends only the network name as a query parameter.

## Load the query

1. Open a blank query in Excel or Power BI Desktop using **Get Data**. Open **Advanced Editor**.
2. Copy the full text of [Bitpont-Aave-USDC.pq](Bitpont-Aave-USDC.pq) into the editor, replacing the blank query. Choose **Done**.
3. If prompted for access to `https://www.bitpont.com`, select **Anonymous**. Do not enter credentials.
4. In Excel, choose **Close & Load**. In Power BI Desktop, choose **Close & Apply**. Use **Refresh** when you need an updated observation. Previewing a query can also send a request. Respect the [API limits](https://www.bitpont.com/developers/free-access/).

## Read the result

Check `Status`, `CheckedUTC` and `ObservedUTC` together. The status describes the last completed refresh. A saved workbook can contain old values, especially after a refresh error.

- **Observed** means the API marked the result available and observed. The query checks Ethereum chain 1, the USDC and pool addresses, six decimals and the expected fields. It hides figures for observations older than ten minutes or more than one minute ahead of the computer clock. Those thresholds are local checks.
- **LiquidityUSDC** is the reserve balance scaled to USDC. Display values can be rounded. Withdrawal availability can change.
- **SupplyAPY** includes compounding. **VariableBorrowAPR** is an annualized borrowing rate. They use different conventions and can change. Keep percentage formatting.
- **Active**, **Paused**, **Frozen** and **BorrowEnabled** are reserve flags. They do not establish eligibility for a particular wallet.

Open the market URL to review live terms, risks and [fees](https://www.bitpont.com/fees/). Transactions require wallet approval and can incur network costs. The query cannot initiate a transaction.

For an AI client, follow the [Bitpont setup guide](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) and use `https://www.bitpont.com/api/v1/mcp?catalog=compact` over Streamable HTTP. Keep approval enabled for `bitpont_callTool`, which can change state.

## Validation

Microsoft's Power Query parser accepted the expression. A local simulation checked the parsed logic against a real response and 17 unavailable or mismatched inputs. Excel and Power BI Desktop have not been tested end to end.
