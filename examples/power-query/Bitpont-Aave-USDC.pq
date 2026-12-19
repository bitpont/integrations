// Bitpont public API. Paste the entire expression into a blank Power Query.
// The request contains only the network name. No wallet address or credentials.
let
    Market = "https://www.bitpont.com/earn/ethereum/aave/usdc/",
    Token = "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
    Pool = "0x87870bca3f3fd6335c3f4ce8392d69350b4fa4e2",
    Epoch = #datetime(1970, 1, 1, 0, 0, 0),
    Checked = DateTimeZone.RemoveZone(DateTimeZone.FixedUtcNow()),
    Response = try Json.Document(Web.Contents(
        "https://www.bitpont.com",
        [
            RelativePath = "api/v1/read/aave.reserve",
            Query = [network = "ethereum"],
            Timeout = #duration(0, 0, 0, 20)
        ]
    )),
    Body = if Response[HasError] then null else Response[Value],
    Data = try Body[data] otherwise null,
    Observed = try Epoch + #duration(0, 0, 0, Body[observedAt] / 1000) otherwise null,
    Age = try Duration.TotalSeconds(Checked - Observed) otherwise null,
    Matches = try (
        Body[resource] = "aave.reserve" and Data[chainId] = 1 and
        Data[slug] = "ethereum" and Data[symbol] = "USDC" and Data[decimals] = 6 and
        Text.Lower(Data[asset]) = Token and Text.Lower(Data[pool]) = Pool
    ) otherwise false,
    Valid = try (
        Data[liquidity] is text and Data[liquidity] <> "" and
        Text.Select(Data[liquidity], {"0".."9"}) = Data[liquidity] and
        Data[apy] is number and Data[variableBorrowApr] is number and
        Data[active] is logical and Data[paused] is logical and
        Data[frozen] is logical and Data[borrowEnabled] is logical
    ) otherwise false,
    Status =
        if Body = null then "Request failed"
        else if (try Body[state] otherwise null) <> "available" then "Data unavailable"
        else if not Matches then "Unexpected market"
        else if (try Body[freshness] otherwise null) <> "observed" or
            Age = null or Age < -60 or Age > 600 then "Check freshness"
        else if not Valid then "Unexpected fields"
        else "Observed",
    Show = Status = "Observed",
    Output = #table(
        type table [
            Status = text, CheckedUTC = datetime, ObservedUTC = nullable datetime,
            Active = nullable logical, Paused = nullable logical, Frozen = nullable logical,
            BorrowEnabled = nullable logical, LiquidityUSDC = nullable number,
            SupplyAPY = nullable number, VariableBorrowAPR = nullable number, MarketURL = text
        ],
        {{
            Status, Checked, if Matches then Observed else null,
            if Show then Data[active] else null, if Show then Data[paused] else null,
            if Show then Data[frozen] else null, if Show then Data[borrowEnabled] else null,
            if Show then Number.FromText(Data[liquidity], "en-US") / 1000000 else null,
            if Show then Data[apy] / 100 else null,
            if Show then Data[variableBorrowApr] / 100 else null, Market
        }}
    )
in
    Table.TransformColumnTypes(Output, {
        {"SupplyAPY", Percentage.Type}, {"VariableBorrowAPR", Percentage.Type}
    })
