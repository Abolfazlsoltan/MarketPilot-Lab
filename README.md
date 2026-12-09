# MarketPilot Lab

A crypto-market research dashboard with multi-asset scanning, technical indicators, explainable signals, and paper trading. No real orders are placed.

## Features
- Live ticker and OHLCV data through CCXT (Binance public market endpoints by default).
- Multi-coin scan with RSI, EMA trend, MACD histogram, and volume context.
- Transparent BUY / SELL / HOLD scoring; signals are research indicators, not guarantees.
- Paper portfolio with virtual cash, open positions, and realized/unrealized P&L.
- Responsive web UI, installable as a Progressive Web App (PWA).

## Run locally
Python 3.11+

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Open http://127.0.0.1:8000

## Configuration
Copy `.env.example` to `.env` and adjust values if needed. Public market data does not require API keys.

## Safety
Paper trading only. This project does not submit exchange orders, custody funds, or provide guaranteed investment outcomes. Validate strategies with historical backtests and out-of-sample data before considering any real-world use.
