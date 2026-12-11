from __future__ import annotations

import asyncio
import json
import logging
import os
import urllib.error
import urllib.parse
import urllib.request

import ccxt.async_support as ccxt

log = logging.getLogger("marketpilot.market")
EXCHANGE_ID = os.getenv("EXCHANGE_ID", "binance")
BINANCE_HOSTS = (
    "https://data-api.binance.vision",
    "https://api.binance.com",
)
LIMITS = {"1h": 160, "4h": 120, "1d": 120}


def create_exchange():
    exchange_class = getattr(ccxt, EXCHANGE_ID, None)
    if exchange_class is None:
        raise ValueError(f"Unsupported exchange: {EXCHANGE_ID}")
    return exchange_class({"enableRateLimit": True, "timeout": 15000})


def public_error(exc: Exception) -> str:
    """Short, stable message for the UI. Raw exchange text is logged, not shown."""
    name = type(exc).__name__
    text = str(exc).lower()
    if "badsymbol" in name.lower() or "invalid symbol" in text or "-1121" in text:
        return "این نماد در بازار پیدا نشد"
    if "429" in text or "rate" in name.lower() or "ddos" in name.lower():
        return "محدودیت درخواست بازار؛ کمی بعد دوباره تلاش کنید"
    return "داده این نماد موقتاً دریافت نشد"


def _retryable_http(exc: Exception) -> bool:
    if isinstance(exc, urllib.error.HTTPError):
        return exc.code in {408, 429, 500, 502, 503, 504}
    if isinstance(exc, urllib.error.URLError):
        return True
    return isinstance(exc, (TimeoutError, json.JSONDecodeError))


def _get_json(url: str, timeout: float = 12):
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "MarketPilot/0.3", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        payload = response.read(5_000_000)
    return json.loads(payload.decode("utf-8"))


def _fetch_public_json(path: str):
    last_error: Exception | None = None
    for host in BINANCE_HOSTS:
        url = host + path
        for attempt in range(2):
            try:
                return _get_json(url)
            except Exception as exc:
                last_error = exc
                log.warning("Market request failed (%s %s): %s", host, path, type(exc).__name__)
                if not _retryable_http(exc) or attempt == 1:
                    break
    raise last_error or RuntimeError("market data unavailable")


def _pair(symbol: str) -> str:
    base, _, quote = symbol.upper().partition("/")
    if not base.isalnum() or not quote.isalnum():
        raise ValueError("Invalid market symbol")
    return base + quote


def parse_klines(rows) -> list[list[float]]:
    candles = []
    if not isinstance(rows, list):
        return candles
    for row in rows:
        if not isinstance(row, list) or len(row) < 6:
            continue
        try:
            candles.append([
                int(float(row[0])),
                float(row[1]),
                float(row[2]),
                float(row[3]),
                float(row[4]),
                float(row[5]),
            ])
        except (TypeError, ValueError):
            continue
    return candles


def parse_ticker(payload: dict) -> dict:
    if not isinstance(payload, dict):
        raise ValueError("Ticker payload is not an object")

    def num(key: str):
        try:
            value = float(payload.get(key))
        except (TypeError, ValueError):
            return None
        if value != value or value in (float("inf"), float("-inf")):
            return None
        return value

    price = num("lastPrice")
    if price is None or price <= 0:
        price = num("last") or num("close")
    change = num("priceChangePercent")
    if change is None:
        change = num("percentage")
    volume = num("quoteVolume")
    return {"price": price if price and price > 0 else None, "change_24h": change, "volume_24h": volume}


def rest_klines(symbol: str, timeframe: str, limit: int) -> list[list[float]]:
    if timeframe not in LIMITS:
        raise ValueError("Unsupported timeframe")
    safe_limit = max(35, min(int(limit), 1000))
    query = urllib.parse.urlencode({
        "symbol": _pair(symbol),
        "interval": timeframe,
        "limit": safe_limit,
    })
    return parse_klines(_fetch_public_json(f"/api/v3/klines?{query}"))


def rest_ticker(symbol: str) -> dict:
    query = urllib.parse.urlencode({"symbol": _pair(symbol)})
    return parse_ticker(_fetch_public_json(f"/api/v3/ticker/24hr?{query}"))


def _transient_ccxt(exc: Exception) -> bool:
    name = type(exc).__name__
    return name in {
        "RequestTimeout",
        "NetworkError",
        "ExchangeNotAvailable",
        "DDoSProtection",
        "RateLimitExceeded",
    }


async def _ccxt_call(exchange, method_name: str, *args):
    last_error: Exception | None = None
    for attempt in range(3):
        try:
            method = getattr(exchange, method_name)
            return await method(*args)
        except Exception as exc:
            last_error = exc
            if not _transient_ccxt(exc) or attempt == 2:
                raise
            await asyncio.sleep(0.4 * (2 ** attempt))
    raise last_error or RuntimeError("exchange request failed")


async def fetch_candles(symbol: str, timeframe: str = "1h", limit: int = 120):
    """Fetch OHLCV only; useful for chart and historical simulation endpoints."""
    if EXCHANGE_ID == "binance":
        return await asyncio.to_thread(rest_klines, symbol, timeframe, limit)
    exchange = create_exchange()
    try:
        return await _ccxt_call(exchange, "fetch_ohlcv", symbol, timeframe, None, limit)
    finally:
        await exchange.close()


async def _safe_ticker(symbol: str) -> dict | None:
    try:
        return await asyncio.to_thread(rest_ticker, symbol)
    except Exception as exc:
        log.warning("Ticker failed for %s: %s", symbol, type(exc).__name__)
        return None


async def _safe_klines(symbol: str, timeframe: str, limit: int) -> list[list[float]] | None:
    try:
        return await asyncio.to_thread(rest_klines, symbol, timeframe, limit)
    except Exception as exc:
        log.warning("Klines %s failed for %s: %s", timeframe, symbol, type(exc).__name__)
        return None


def _price_from_series(series: dict) -> float | None:
    for timeframe in ("1h", "4h", "1d"):
        rows = series.get(timeframe) or []
        if rows:
            return float(rows[-1][4])
    return None


async def _one_binance(symbol: str) -> dict:
    ticker, hour, four, day = await asyncio.gather(
        _safe_ticker(symbol),
        _safe_klines(symbol, "1h", LIMITS["1h"]),
        _safe_klines(symbol, "4h", LIMITS["4h"]),
        _safe_klines(symbol, "1d", LIMITS["1d"]),
    )
    series = {"1h": hour or [], "4h": four or [], "1d": day or []}
    data_errors = [tf for tf in ("1h", "4h", "1d") if not series[tf]]

    if ticker is None and len(data_errors) == len(series):
        log.warning("All market requests failed for %s", symbol)
        return {"symbol": symbol, "error": "داده این نماد موقتاً دریافت نشد"}

    price = ticker["price"] if ticker else None
    if price is None:
        price = _price_from_series(series)
    row = {
        "symbol": symbol,
        "price": price,
        "change_24h": ticker["change_24h"] if ticker else None,
        "volume_24h": ticker["volume_24h"] if ticker else None,
        "series": series,
        "source": "binance-public",
    }
    if data_errors:
        row["partial"] = True
        row["data_errors"] = data_errors
    if ticker is None:
        row["ticker_error"] = True
    return row


async def _safe_ccxt(exchange, method_name: str, *args):
    try:
        return await _ccxt_call(exchange, method_name, *args)
    except Exception as exc:
        log.warning("ccxt %s failed for %s: %s", method_name, args[0] if args else "?", type(exc).__name__)
        return None


async def _one_ccxt(exchange, symbol: str) -> dict:
    ticker, hour, four, day = await asyncio.gather(
        _safe_ccxt(exchange, "fetch_ticker", symbol),
        _safe_ccxt(exchange, "fetch_ohlcv", symbol, "1h", None, LIMITS["1h"]),
        _safe_ccxt(exchange, "fetch_ohlcv", symbol, "4h", None, LIMITS["4h"]),
        _safe_ccxt(exchange, "fetch_ohlcv", symbol, "1d", None, LIMITS["1d"]),
    )
    series = {"1h": hour or [], "4h": four or [], "1d": day or []}
    data_errors = [tf for tf in ("1h", "4h", "1d") if not series[tf]]

    parsed = None
    if ticker is not None:
        parsed = parse_ticker({
            "lastPrice": ticker.get("last"),
            "priceChangePercent": ticker.get("percentage"),
            "quoteVolume": ticker.get("quoteVolume"),
        })

    if parsed is None and len(data_errors) == len(series):
        log.warning("All ccxt requests failed for %s", symbol)
        return {"symbol": symbol, "error": "داده این نماد موقتاً دریافت نشد"}

    price = parsed["price"] if parsed else None
    if price is None:
        price = _price_from_series(series)
    row = {
        "symbol": symbol,
        "price": price,
        "change_24h": parsed["change_24h"] if parsed else None,
        "volume_24h": parsed["volume_24h"] if parsed else None,
        "series": series,
        "source": EXCHANGE_ID,
    }
    if data_errors:
        row["partial"] = True
        row["data_errors"] = data_errors
    if parsed is None:
        row["ticker_error"] = True
    return row


async def fetch_market_snapshot(symbols: list[str], timeframe: str = "1h", limit: int = 120):
    """Return price context plus 1h/4h/1d candles for each symbol.

    `timeframe` and `limit` stay in the signature for older callers. The scan
    always reads the three timeframes the UI compares.
    """
    del timeframe, limit
    semaphore = asyncio.Semaphore(4)

    if EXCHANGE_ID == "binance":
        async def run(symbol: str):
            async with semaphore:
                return await _one_binance(symbol)

        return await asyncio.gather(*(run(symbol) for symbol in symbols))

    exchange = create_exchange()

    async def run_ccxt(symbol: str):
        async with semaphore:
            return await _one_ccxt(exchange, symbol)

    try:
        return await asyncio.gather(*(run_ccxt(symbol) for symbol in symbols))
    finally:
        await exchange.close()
