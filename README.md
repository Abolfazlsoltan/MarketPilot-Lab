# MarketPilot Lab

A Persian-first crypto research and paper-trading application. The current release is paper-trading only and never submits real orders.

## Features
- Multi-asset market scanning through CCXT public exchange data.
- Explainable RSI, EMA and MACD indicators.
- BTC/USDT candlestick chart using TradingView Lightweight Charts (Apache-2.0).
- Local paper portfolio with average entry, position valuation, realized/unrealized P&L, and trade journal.
- Local demo profile and simulated virtual deposits/withdrawals.
- Responsive Persian RTL interface and an installable PWA shell.

## Local-first data
The demo profile, virtual balance, positions, and journal are stored in browser localStorage on this device and browser. Clearing browser data, using another browser/device, or private browsing may remove or isolate this demo data. This is not secure authentication, cloud backup, or account synchronization.

Market prices still require an internet connection and the local FastAPI process to reach the public exchange API. The service does not store the demo portfolio.

## Run locally
Python 3.11+

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload
```

Open http://127.0.0.1:8000

## Real-money features
Real account registration, identity verification, deposits, withdrawals, custody, and live exchange orders are deliberately unavailable. Production use requires a secure backend, real authentication, encrypted secret handling, an audited ledger, payment/exchange-provider integrations, compliance checks, and operational monitoring. Never store exchange secrets, payment credentials, or private keys in browser storage.

## Safety
Signals are educational indicators, not investment recommendations or guarantees. Paper results do not predict live trading results. Validate strategies with historical backtests and out-of-sample data before considering real-world use.
