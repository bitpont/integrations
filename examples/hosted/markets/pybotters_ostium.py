import asyncio
import pybotters


async def main():
    async with pybotters.Client(apis={}) as client:
        r = await client.fetch(
            "GET",
            "https://www.bitpont.com/api/v1/read/ostium.quote",
            params={"pairId": "0"},
        )
        r.response.raise_for_status()
        match r.data:
            case pybotters.NotJSONContent():
                print("Not JSON content")
            case {
                "state": "available",
                "data": {
                    "quote": {
                        "from": "BTC",
                        "to": "USD",
                        "stale": False,
                        "bid": bid,
                        "ask": ask,
                    }
                },
            } if type(bid) in (int, float) and type(ask) in (int, float):
                print("BTC/USD", bid, ask)
            case _:
                print("No current quote")


asyncio.run(main())
