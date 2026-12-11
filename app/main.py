import logging
import os
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from typing import Literal

from app.indicators import METHOD, analyze_symbol, clean_candles, split_closed
from app.market import EXCHANGE_ID, fetch_candles, fetch_market_snapshot
from app import assistant as ai_assistant

log = logging.getLogger("marketpilot.main")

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
assistant_limiter = ai_assistant.SlidingWindowLimiter(limit=5, window_seconds=60)


class AssistantHistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=900)


class AssistantChatRequest(BaseModel):
    question: str = Field(min_length=2, max_length=600)
    symbol: str = Field(default="BTC/USDT", min_length=5, max_length=24)
    timeframe: Literal["1h", "4h", "1d"] = "1h"
    history: list[AssistantHistoryMessage] = Field(default_factory=list, max_length=8)
app.mount("/static", StaticFiles(directory=str(FRONTEND)), name="static")


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("X-Frame-Options", "DENY")
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/")
async def home():
    return FileResponse(FRONTEND / "index.html")


@app.get("/sw.js")
async def service_worker():
    return FileResponse(FRONTEND / "sw.js", media_type="application/javascript")


def _assistant_data_quality(item: dict, analysis: dict) -> dict:
    """Build deterministic quality metadata for the assistant and its UI."""
    timeframe_data = analysis.get("timeframes") or {}
    expected = ("1h", "4h", "1d")
    usable = [
        timeframe for timeframe in expected
        if bool((timeframe_data.get(timeframe) or {}).get("enough"))
    ]
    insufficient = [timeframe for timeframe in expected if timeframe not in usable]
    reported_missing = set(item.get("data_errors") or [])
    missing = [
        timeframe for timeframe in expected
        if timeframe in reported_missing or timeframe in insufficient
    ]

    price = item.get("price")
    try:
        price_available = price is not None and float(price) > 0
    except (TypeError, ValueError):
        price_available = False
    ticker_available = not bool(item.get("ticker_error")) and price_available
    price_source = (
        "ticker" if ticker_available
        else "last_closed_candle" if price_available
        else "unavailable"
    )

    warnings = []
    if missing:
        warnings.append(
            "تاریخچه کندل بسته‌شده برای بازه‌های "
            + "، ".join(missing)
            + " کافی نیست."
        )
    if not ticker_available:
        warnings.append(
            "قیمت تیکر دریافت نشد؛ "
            + ("قیمت آخرین کندل بسته‌شده نمایش داده شده است." if price_available
               else "قیمت معتبر در دسترس نیست.")
        )
    if item.get("partial") and not missing:
        warnings.append("دریافت داده این نماد ناقص بوده است.")

    decision_ready = len(usable) == len(expected) and price_available
    complete = decision_ready and ticker_available and not bool(item.get("partial"))
    return {
        "status": "complete" if complete else "incomplete",
        "complete": complete,
        "decision_ready": decision_ready,
        "usable_timeframes": usable,
        "missing_timeframes": missing,
        "timeframe_coverage": round(len(usable) / len(expected), 2),
        "ticker_available": ticker_available,
        "price_available": price_available,
        "price_source": price_source,
        "warnings": warnings,
    }


@app.get("/api/assistant/status")
async def assistant_status():
    return ai_assistant.public_status()


@app.post("/api/assistant/chat")
async def assistant_chat(payload: AssistantChatRequest, request: Request):
    config = ai_assistant.get_config()
    if not config.enabled:
        raise HTTPException(503, "دستیار روی سرور پیکربندی نشده است.")
    identity = request.client.host if request.client else "unknown"
    if not assistant_limiter.allow(identity):
        raise HTTPException(429, "تعداد درخواست‌های دستیار زیاد است؛ یک دقیقه بعد دوباره تلاش کن.")

    symbol = check_symbol(payload.symbol)
    try:
        snapshots = await fetch_market_snapshot([symbol], timeframe=payload.timeframe)
        if not snapshots or snapshots[0].get("error"):
            raise HTTPException(502, "داده معتبر بازار برای تحلیل دریافت نشد.")
        item = snapshots[0]
        analysis = analyze_symbol(item.get("series") or {})
        market_context = {
            "symbol": symbol,
            "timeframe_requested": payload.timeframe,
            "source": item.get("source") or "public-market-data",
            "fetched_at": datetime.now(timezone.utc).isoformat(),
            "price": item.get("price"),
            "change_24h_pct": item.get("change_24h"),
            "quote_volume_24h": item.get("volume_24h"),
            "closed_candle_analysis": analysis,
            "data_quality": _assistant_data_quality(item, analysis),
            "method": METHOD,
            "mode": "read_only_educational_analysis",
        }
        history = [{"role": entry.role, "content": entry.content} for entry in payload.history]
        answer = await ai_assistant.generate_reply(
            config, payload.question, history, market_context
        )
        return {
            "answer": answer,
            "symbol": symbol,
            "provider": config.provider,
            "model": config.model,
            "source": market_context["source"],
            "fetched_at": market_context["fetched_at"],
            "data_quality": market_context["data_quality"],
            "disclaimer": "تحلیل آموزشی است؛ توصیه مالی یا دستور معامله نیست.",
        }
    except HTTPException:
        raise
    except ai_assistant.AssistantNotConfigured:
        raise HTTPException(503, "دستیار روی سرور پیکربندی نشده است.") from None
    except ai_assistant.AssistantProviderError as exc:
        raise HTTPException(502, str(exc)) from None
    except Exception:
        log.exception("Assistant chat failed")
        raise HTTPException(502, "دریافت داده یا پاسخ دستیار موقتاً ناموفق بود.") from None


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "app": "MarketPilot Lab",
        "version": "0.3.1",
        "portfolio_storage": "browser-localStorage",
        "trading_mode": "paper_only",
        "analysis": "closed-candle-multi-timeframe",
        "exchange": EXCHANGE_ID,
        "timeframes": sorted(TIMEFRAMES),
        "indicators": ["RSI(14)", "EMA(12/26)", "MACD(12,26,9)", "ATR(14)"],
        "score_weights": {"1h": 0.25, "4h": 0.35, "1d": 0.40},
        "assistant": ai_assistant.public_status(),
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
    raw = symbols.split(",") if symbols else list(DEFAULT_SYMBOLS)
    selected: list[str] = []
    for part in raw:
        value = part.strip().upper()
        if value and value not in selected:
            selected.append(value)
    if not selected or len(selected) > 30:
        raise HTTPException(400, "بین ۱ تا ۳۰ نماد معتبر وارد کنید")
    for symbol in selected:
        check_symbol(symbol)
    try:
        market = await fetch_market_snapshot(selected, timeframe=timeframe)
    except ValueError as exc:
        raise HTTPException(400, "صرافی پیکربندی‌شده پشتیبانی نمی‌شود") from exc
    except Exception as exc:
        log.warning("Market snapshot failed: %s", type(exc).__name__)
        raise HTTPException(502, "داده بازار موقتاً در دسترس نیست. کمی بعد دوباره تلاش کنید.") from exc

    output = []
    for item in market:
        if item.get("error"):
            output.append({"symbol": item.get("symbol"), "error": item["error"]})
            continue
        try:
            analysis = analyze_symbol(item.get("series") or {})
        except Exception as exc:
            log.warning("Analysis failed for %s: %s", item.get("symbol"), type(exc).__name__)
            output.append({"symbol": item.get("symbol"), "error": "تحلیل این نماد انجام نشد"})
            continue
        row = {
            "symbol": item.get("symbol"),
            "price": item.get("price"),
            "change_24h": item.get("change_24h"),
            "volume_24h": item.get("volume_24h"),
            "source": item.get("source"),
            **analysis,
        }
        if item.get("partial"):
            row["partial"] = True
            row["data_errors"] = item.get("data_errors") or []
        output.append(row)
    return {
        "timeframe": timeframe,
        "source": "binance-public" if EXCHANGE_ID == "binance" else EXCHANGE_ID,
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
        log.warning("Backtest failed: %s", type(exc).__name__)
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
        log.warning("Candles failed: %s", type(exc).__name__)
        raise HTTPException(502, "داده کندل موقتاً در دسترس نیست") from exc
