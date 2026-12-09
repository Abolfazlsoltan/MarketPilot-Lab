import os
from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from app.market import fetch_candles, fetch_market_snapshot

load_dotenv()
ROOT = Path(__file__).resolve().parent.parent
FRONTEND = ROOT / "frontend"
app = FastAPI(title=os.getenv("APP_NAME", "MarketPilot Lab"), version="0.2.0")
DEFAULT_SYMBOLS = [s.strip().upper() for s in os.getenv("DEFAULT_SYMBOLS", "BTC/USDT,ETH/USDT,BNB/USDT,SOL/USDT,XRP/USDT,ADA/USDT,DOGE/USDT,AVAX/USDT,LINK/USDT,DOT/USDT").split(",") if s.strip()]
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
    return {"status":"ok","app":"MarketPilot Lab","version":"0.2.0","portfolio_storage":"browser-localStorage","trading_mode":"paper_only"}

def check_timeframe(value: str):
    if value not in TIMEFRAMES:
        raise HTTPException(400, "Unsupported timeframe. Use 1h, 4h or 1d.")
    return value

@app.get("/api/scan")
async def scan(symbols: str | None = None, timeframe: str = Query(default="1h")):
    check_timeframe(timeframe)
    selected = [s.strip().upper() for s in symbols.split(",") if s.strip()] if symbols else DEFAULT_SYMBOLS
    if not selected or len(selected) > 30 or any("/" not in s or len(s) > 24 for s in selected):
        raise HTTPException(400, "Provide 1 to 30 valid market symbols")
    try:
        market = await fetch_market_snapshot(selected, timeframe=timeframe)
        from app.indicators import analyze_candles
        output = []
        for item in market:
            if "error" in item:
                output.append(item)
                continue
            candles = item.pop("candles", [])
            output.append({**item, **analyze_candles(candles)})
        return {"timeframe":timeframe,"results":output}
    except Exception as exc:
        raise HTTPException(502, "Market data is temporarily unavailable") from exc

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
    if "/" not in symbol:
        raise HTTPException(400, "Invalid market symbol")
    try:
        from app.backtest import run_ema_crossover_backtest
        history = await fetch_candles(symbol.upper(), timeframe=timeframe, limit=limit)
        result = run_ema_crossover_backtest(
            history,
            fee_rate=fee_pct / 100,
            slippage_rate=slippage_pct / 100,
            position_fraction=position_pct / 100,
        )
        return {"symbol": symbol.upper(), "timeframe": timeframe, "config": {
            "fee_pct": fee_pct, "slippage_pct": slippage_pct, "position_pct": position_pct
        }, **result}
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, "Backtest data is temporarily unavailable") from exc


@app.get("/api/candles")
async def candles(symbol: str = Query(default="BTC/USDT", min_length=5, max_length=24), timeframe: str = Query(default="1h"), limit: int = Query(default=120, ge=35, le=500)):
    check_timeframe(timeframe)
    if "/" not in symbol:
        raise HTTPException(400, "Invalid market symbol")
    try:
        history = await fetch_candles(symbol.upper(), timeframe=timeframe, limit=limit)
        return {"symbol":symbol.upper(),"timeframe":timeframe,"candles":history}
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(502, "Candle data is temporarily unavailable") from exc
