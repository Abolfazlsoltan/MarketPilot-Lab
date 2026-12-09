import os
import ccxt.async_support as ccxt

EXCHANGE_ID = os.getenv("EXCHANGE_ID", "binance")

def create_exchange():
    exchange_class = getattr(ccxt, EXCHANGE_ID, None)
    if exchange_class is None:
        raise ValueError(f"Unsupported exchange: {EXCHANGE_ID}")
    return exchange_class({"enableRateLimit": True, "timeout": 15000})

async def fetch_market_snapshot(symbols: list[str], timeframe: str = "1h", limit: int = 120):
    exchange = create_exchange()
    results = []
    try:
        for symbol in symbols:
            try:
                candles = await exchange.fetch_ohlcv(symbol, timeframe=timeframe, limit=limit)
                ticker = await exchange.fetch_ticker(symbol)
                results.append({
                    "symbol": symbol,
                    "price": ticker.get("last"),
                    "change_24h": ticker.get("percentage"),
                    "volume_24h": ticker.get("quoteVolume"),
                    "candles": candles,
                })
            except Exception as exc:
                results.append({"symbol": symbol, "error": str(exc)})
    finally:
        await exchange.close()
    return results
