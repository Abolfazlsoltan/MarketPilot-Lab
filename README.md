# MarketPilot Lab

A Persian-first crypto research and paper-trading application. The current release is paper-trading only and never submits real orders.

## Features
- Multi-asset market scanning through CCXT public exchange data.
- Explainable RSI, EMA and MACD indicators.
- BTC/USDT candlestick chart using TradingView Lightweight Charts (Apache-2.0).
- Local paper portfolio with average entry, position valuation, realized/unrealized P&L, and trade journal.
- Local demo profile, virtual deposits/withdrawals, and JSON backup/restore.
- Historical EMA(12/26) crossover backtest with next-candle execution, fee/slippage assumptions, win rate, profit factor, and drawdown metrics.
- Responsive Persian RTL interface and an installable PWA shell.

## Run on Windows
Install Python 3.11 or newer, then double-click `run_windows.bat`. The script creates a local virtual environment, installs dependencies, starts the app on `127.0.0.1:8000`, and opens the browser.

## Run on macOS / Linux
Install Python 3.11 or newer, then run:

```bash
chmod +x run_unix.sh
./run_unix.sh
```

Or start manually:

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000

## Local-first data
The demo profile, virtual balance, positions, and journal are stored in browser localStorage on this device and browser. Use the JSON backup control before clearing browser data or switching browsers/devices. Private browsing may remove or isolate this demo data. This is not secure authentication, cloud backup, or account synchronization.

Market prices and backtests require an internet connection to the public exchange API. Your local portfolio itself is not sent to the exchange or stored on a hosted server.

## Backtest assumptions
The included educational strategy is a long-only EMA 12/26 crossover. A signal is calculated using a completed candle and is executed at the next candle's open, with configurable fee and slippage assumptions. Open positions are closed at the end of the historical sample. Historical simulation can still differ from actual execution and does not predict future results.

## Real-money features
Real account registration, identity verification, deposits, withdrawals, custody, and live exchange orders are deliberately unavailable. Production use requires a secure backend, real authentication, encrypted secret handling, an audited ledger, payment/exchange-provider integrations, compliance checks, and operational monitoring. Never store exchange secrets, payment credentials, or private keys in browser storage.

## Tests
Install development dependencies and run the test suite:

```bash
pip install -r requirements-dev.txt
pytest -q
```

GitHub Actions also runs the test suite, Python compilation, and JavaScript syntax checks on pushes and pull requests.

## Safety
Signals and backtests are educational tools, not investment recommendations or guarantees. Validate strategies on independent data, include realistic execution costs, and never assume paper results predict live performance.


## Android APK
The Android wrapper uses Capacitor and runs the web interface locally inside the app. In the native build, public market prices and historical candles are requested directly from Binance's unauthenticated market-data-only REST API; virtual balances and trade history remain in the app's local browser storage.

To build locally, install Node.js 24+, Android Studio, and Android SDK Platform 36, then run:

```bash
npm install
npm run prepare:mobile
npx cap add android
npx cap sync android
cd android
./gradlew assembleDebug
```

A GitHub Actions workflow also builds a debug APK on relevant pushes or by manual workflow dispatch. The APK is published as a 30-day workflow artifact.

The packaged Android app still does not provide real-money accounts or payments. It is an offline-capable local paper-trading client; market data and backtests require internet access.
