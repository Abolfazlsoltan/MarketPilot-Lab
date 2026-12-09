import os
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from app.market import fetch_market_snapshot
from app.indicators import analyze_candles
from app.paper import PaperPortfolio

load_dotenv()
app = FastAPI(title=os.getenv("APP_NAME", "MarketPilot Lab"), version="0.1.0")
portfolio = PaperPortfolio()
DEFAULT_SYMBOLS = [s.strip() for s in os.getenv("DEFAULT_SYMBOLS", "BTC/USDT,ETH/USDT,SOL/USDT").split(",") if s.strip()]
app.mount("/static", StaticFiles(directory="frontend"), name="static")

class TradeRequest(BaseModel):
    symbol: str
    price: float = Field(gt=0)
    amount: float = Field(gt=0)

@app.get("/")
async def home():
    return FileResponse("frontend/index.html")

@app.get("/api/health")
async def health():
    return {"status": "ok", "app": "MarketPilot Lab", "mode": "paper"}

@app.get("/api/scan")
async def scan(symbols: str | None = None, timeframe: str = "1h"):
    selected = [s.strip().upper() for s in symbols.split(",")] if symbols else DEFAULT_SYMBOLS
    if not selected or len(selected) > 30:
        raise HTTPException(400, "Provide between 1 and 30 symbols")
    try:
        market = await fetch_market_snapshot(selected, timeframe=timeframe)
        output = []
        for item in market:
            if "error" in item:
                output.append(item)
                continue
            analysis = analyze_candles(item.pop("candles"))
            output.append({**item, **analysis})
        return {"timeframe": timeframe, "results": output}
    except Exception as exc:
        raise HTTPException(502, f"Market data unavailable: {exc}")

@app.get("/api/portfolio")
async def get_portfolio():
    return portfolio.snapshot()

@app.post("/api/paper/buy")
async def paper_buy(trade: TradeRequest):
    try:
        return portfolio.buy(trade.symbol.upper(), trade.price, trade.amount)
    except ValueError as exc:
        raise HTTPException(400, str(exc))

@app.post("/api/paper/sell")
async def paper_sell(trade: TradeRequest):
    try:
        return portfolio.sell(trade.symbol.upper(), trade.price, trade.amount)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
