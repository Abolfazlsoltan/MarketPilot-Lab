import asyncio
import os

import ccxt.async_support as ccxt

EXCHANGE_ID = os.getenv("EXCHANGE_ID", "binance")


def create_exchange():
    exchange_class = getattr(ccxt, EXCHANGE_ID, None)
    if exchange_class is None:
        raise ValueError(f"Unsupported exchange: {EXCHANGE_ID}")
    return exchange_class({"enableRateLimit": True, "timeout": 15000})


async def fetch_candles(symbol: str, timeframe: str = "1h", limit: int = 120):
    """Fetch OHLCV only; useful for chart and historical simulation endpoints."""
    exchange = create_exchange()
    try:
        return await exchange.fetch_ohlcv(symbol, timeframe=timeframe, limit=limit)
    finally:
        await exchange.close()


async def fetch_market_snapshot(symbols: list[str], timeframe: str = "1h", limit: int = 120):
    exchange = create_exchange()
    semaphore = asyncio.Semaphore(3)

    async def fetch_one(symbol: str):
        async with semaphore:
            try:
                candles, ticker = await asyncio.gather(
                    exchange.fetch_ohlcv(symbol, timeframe=timeframe, limit=limit),
                    exchange.fetch_ticker(symbol),
                )
                return {
                    "symbol": symbol,
                    "price": ticker.get("last"),
                    "change_24h": ticker.get("percentage"),
                    "volume_24h": ticker.get("quoteVolume"),
                    "candles": candles,
                }
            except Exception as exc:
                return {"symbol": symbol, "error": str(exc)}

    try:
        return await asyncio.gather(*(fetch_one(symbol) for symbol in symbols))
    finally:
        await exchange.close()
