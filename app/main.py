import os
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.indicators import METHOD, analyze_symbol, clean_candles, split_closed
from app.market import fetch_candles, fetch_market_snapshot

load_dotenv()
ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
app = FastAPI(title=os.getenv("APP_NAME", "MarketPilot Lab"), version="0.3.1")
DEFAULT_SYMBOLS = [
    s.strip().upper()
    for s in os.getenv(
        "DEFAULT_SYMBOLS",
        "BTC/USDT,ETH/USDT,BNB/USDT,SOL/USDT,XRP/USDT,ADA/USDT,DOGE/USDT,AVAX/USDT,LINK/USDT,DOT/USDT",
    ).split(",")
    if s.strip()
]
TIMEFRAMES = {"1h", "4h", "1d"}
app.mount("/static", StaticFiles(directory=str(FRONTEND)), name="static")


@app.get("/")
async def home():
    return FileResponse(FRONTEND / "index.html")


@app.get("/sw.js")
async def service_worker():
    return FileResponse(FRONTEND / "sw.js", media_type="application/javascript")


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "app": "MarketPilot Lab",
        "version": "0.3.1",
        "portfolio_storage": "browser-localStorage",
        "trading_mode": "paper_only",
        "analysis": "closed-candle-multi-timeframe",
    }


def check_timeframe(value: str):
    if value not in TIMEFRAMES:
        raise HTTPException(400, "بازه پشتیبانی نمی‌شود. از 1h، 4h یا 1d استفاده کنید.")
    return value


def check_symbol(symbol: str) -> str:
    value = symbol.strip().upper()
    base, sep, quote = value.partition("/")
    if not sep or not base.isalnum() or not quote.isalnum() or len(value) > 24:
        raise HTTPException(400, "نماد بازار معتبر نیست")
    return value


@app.get("/api/scan")
async def scan(symbols: str | None = None, timeframe: str = Query(default="1h")):
    check_timeframe(timeframe)
    selected = [s.strip().upper() for s in symbols.split(",") if s.strip()] if symbols else DEFAULT_SYMBOLS
    if not selected or len(selected) > 30:
        raise HTTPException(400, "بین ۱ تا ۳۰ نماد معتبر وارد کنید")
    for symbol in selected:
        check_symbol(symbol)
    try:
        market = await fetch_market_snapshot(selected, timeframe=timeframe)
    except ValueError as exc:
        raise HTTPException(400, "صرافی پیکربندی‌شده پشتیبانی نمی‌شود") from exc
    except Exception as exc:
        raise HTTPException(502, "داده بازار موقتاً در دسترس نیست. کمی بعد دوباره تلاش کنید.") from exc

    output = []
    for item in market:
        if item.get("error"):
            output.append({"symbol": item.get("symbol"), "error": item["error"]})
            continue
        try:
            analysis = analyze_symbol(item.get("series") or {})
        except Exception:
            output.append({"symbol": item.get("symbol"), "error": "تحلیل این نماد انجام نشد"})
            continue
        output.append({
            "symbol": item.get("symbol"),
            "price": item.get("price"),
            "change_24h": item.get("change_24h"),
            "volume_24h": item.get("volume_24h"),
            "source": item.get("source"),
            **analysis,
        })
    return {
        "timeframe": timeframe,
        "source": "binance-public" if os.getenv("EXCHANGE_ID", "binance") == "binance" else os.getenv("EXCHANGE_ID", "binance"),
        "method": METHOD,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "results": output,
    }


@app.get("/api/backtest")
async def backtest(
    symbol: str = Query(default="BTC/USDT", min_length=5, max_length=24),
    timeframe: str = Query(default="1h"),
    limit: int = Query(default=500, ge=100, le=1000),
    fee_pct: float = Query(default=0.1, ge=0, le=2),
    slippage_pct: float = Query(default=0.05, ge=0, le=1),
    position_pct: float = Query(default=95, ge=5, le=100),
):
    check_timeframe(timeframe)
    symbol = check_symbol(symbol)
    try:
        from app.backtest import run_ema_crossover_backtest

        history = await fetch_candles(symbol, timeframe=timeframe, limit=limit)
        closed, dropped = split_closed(history, timeframe)
        result = run_ema_crossover_backtest(
            closed,
            fee_rate=fee_pct / 100,
            slippage_rate=slippage_pct / 100,
            position_fraction=position_pct / 100,
        )
        return {
            "symbol": symbol,
            "timeframe": timeframe,
            "method": "تقاطع EMA(12/26)، ورود و خروج در قیمت باز کندل بعد، فقط خرید. کندلِ هنوز باز حذف می‌شود.",
            "open_candle_excluded": dropped,
            "config": {
                "fee_pct": fee_pct,
                "slippage_pct": slippage_pct,
                "position_pct": position_pct,
            },
            **result,
        }
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, "داده بک‌تست موقتاً در دسترس نیست") from exc


@app.get("/api/candles")
async def candles(
    symbol: str = Query(default="BTC/USDT", min_length=5, max_length=24),
    timeframe: str = Query(default="1h"),
    limit: int = Query(default=120, ge=35, le=500),
):
    check_timeframe(timeframe)
    symbol = check_symbol(symbol)
    try:
        history = await fetch_candles(symbol, timeframe=timeframe, limit=limit)
        cleaned = clean_candles(history)
        if len(cleaned) < 10:
            raise HTTPException(422, "کندل معتبر کافی دریافت نشد")
        return {"symbol": symbol, "timeframe": timeframe, "candles": cleaned}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, "داده کندل موقتاً در دسترس نیست") from exc
