# MarketPilot Lab

MarketPilot is a Persian-first learning environment for inspecting public crypto-market data, understanding simple technical indicators, and testing ideas with a **virtual portfolio only**. It does not connect to exchange accounts, submit real orders, or move real money.

## What the app does

- Scans public Binance market data in both the web app and the Android app. Another exchange can still be selected with EXCHANGE_ID for the web server.
- Explains RSI(14), EMA(12/26) and MACD(12,26,9). Indicators use only closed candles. The chart still shows the forming candle. The score blends the 1h, 4h and 1d readings (25/35/40) and does not mix in the 24h price change. For transparency, ATR(14) and the ratio of the last closed candle's volume to the mean of the previous 20 are shown next to each symbol; these context metrics are displayed only and never change the score or the signal. If one timeframe fails to load for a symbol while the others succeed, the row is still returned and marked partial so the rest of the analysis stays visible instead of dropping the whole symbol.
- Provides a local paper portfolio with virtual balances, positions, P&L and a practice journal.
- Runs an educational EMA(12/26) historical backtest with next-candle execution and configurable fees/slippage.
- Stores the local practice profile and portfolio in the app/browser storage. Use the JSON backup before clearing app data or moving to another device.
- Packages the chart library locally in the Android app; the Android WebView does not need to fetch the chart script from a CDN at runtime.

Signals and backtests are educational tools, not investment recommendations or predictions. The Android app is paper-only; no real exchange orders or payments are implemented.

## Run on Windows

Install Python 3.11 or newer, then double-click **run_windows.bat**.

## Run on macOS / Linux

    chmod +x run_unix.sh
    ./run_unix.sh

Or start manually:

    python -m venv .venv
    # Windows: .venv\Scripts\activate
    # macOS/Linux: source .venv/bin/activate
    pip install -r requirements.txt
    uvicorn app.main:app --host 127.0.0.1 --port 8000

Open http://127.0.0.1:8000.

## Android APK build

The Android project is generated in CI using Capacitor. The workflow creates a debug preview if no permanent signing key is configured. A debug preview is **not** a distributable update channel and will not be published as a release.

### Set up the permanent signing key once

A release APK must be signed with the same private key for every future update. Generate the key once on a trusted computer and keep the keystore and its passwords private. Do not commit the keystore or passwords to this repository.

Example (run once; store the keystore in a safe location outside this repository):

    keytool -genkeypair -v \
      -keystore marketpilot-release.jks \
      -alias marketpilot \
      -keyalg RSA -keysize 4096 -validity 10000

Create a Base64 copy of the keystore:

- Linux: **base64 -w 0 marketpilot-release.jks**
- macOS: **base64 < marketpilot-release.jks | tr -d newline**
- Windows PowerShell: **[Convert]::ToBase64String([IO.File]::ReadAllBytes('marketpilot-release.jks'))**

In GitHub, open **Settings → Secrets and variables → Actions** for this repository and add these four repository secrets:

| Secret | Value |
|---|---|
| **ANDROID_KEYSTORE_BASE64** | Base64 contents of the .jks keystore |
| **ANDROID_KEYSTORE_PASSWORD** | Keystore password |
| **ANDROID_KEY_ALIAS** | marketpilot (or the alias chosen above) |
| **ANDROID_KEY_PASSWORD** | Password for the key alias |

Keep at least two secure backups of the keystore and its passwords. If the private signing key is lost, future APKs cannot be signed as the same app identity and installed as seamless updates. A key is not literally guaranteed to last forever; Android's signing and key-validity requirements still apply.

After adding the secrets, run the **Build Android APK** workflow manually, or push a change that matches its Android build paths. A successful signed build publishes a GitHub Release containing **MarketPilot.apk** and **MarketPilot-update.json**. Later workflow runs use the same signing key and increasing Android version codes. The workflow rejects a partially configured signing setup instead of silently publishing a debug build. When all four secrets are empty it can still build a debug preview, but that preview is not an update release.

### In-app updates

On Android, MarketPilot automatically checks the latest published release shortly after each app launch. The update status and release notes are shown in **Settings → Update MarketPilot**. You can also press the check button manually. A new APK is downloaded only after you confirm the update; the app verifies its SHA-256 checksum against the release manifest before opening Android's package installer.

Android still requires the user to approve installation. Depending on Android settings, the first update may also require allowing MarketPilot to install packages from this source. The app cannot silently install updates on a normal, non-rooted Android device.

**One-time migration:** the older CI builds were debug-signed with a temporary key. If one of those builds is currently installed, Android will generally require uninstalling it once before installing the first stable, permanently signed release. Back up the local practice data first. After that migration, later releases signed by the same key can update the installed app without uninstalling it, preserving the app's local data.

## Versioning

The Android workflow assigns an increasing **versionCode** from its GitHub Actions run number and a readable **versionName**. Do not reset the workflow run-number history or manually lower the Android version code for a published release.

## Data and privacy

The virtual portfolio is local to this app installation. It is not a custodial wallet, exchange account, or cloud-synced profile. Clearing app storage or uninstalling the app may remove local practice data. Export a JSON backup before doing so.

## Optional AI assistant

The web app includes an optional, text-only assistant that explains the server-fetched public market snapshot and the existing closed-candle RSI/EMA/MACD analysis. It can compare conditional educational scenarios, but it does not provide direct buy/sell instructions, execute paper actions, or connect to financial accounts.

The AI adapter uses an OpenAI-compatible Chat Completions endpoint. Configure it only in the **FastAPI server environment**:

- `AI_PROVIDER=gemini` or `groq` (or `custom` for another compatible endpoint)
- `AI_API_KEY` — server-side secret; never place it in frontend files, browser storage, the APK, or Git.
- `AI_MODEL` — a model currently enabled for the selected provider/account.
- `AI_BASE_URL` — optional for the built-in Gemini/Groq endpoints; required for `custom`.

The endpoint returns a disabled status until all required settings are present. The API limits the assistant to five requests per minute per client IP and sends only the selected symbol, timeframe, public market figures, computed indicator summary and the recent chat messages. The local virtual portfolio and profile are not included. The Android package currently has no remote FastAPI endpoint configured, so its assistant panel remains disabled until a trusted HTTPS backend is deployed and explicitly connected.

Free-tier availability and model limits vary by provider and can change. Review the provider's data-use terms before enabling it: some free plans may use prompts to improve their services. Do not send personal information, credentials, or private account data to the model. The AI can make only a limited educational stance selection—continue observing, wait for more confirmation, or insufficient data—and must explain the evidence and conditions that would change that stance. It cannot issue or execute trading instructions. The AI answer is educational and may be incorrect; verify it against the displayed market data.

## Tests

    pip install -r requirements-dev.txt
    pytest -q

GitHub Actions also runs the test suite, Python compilation and JavaScript syntax checks on pushes and pull requests.

## Open-source components

- TradingView Lightweight Charts 4.2.2 — Apache License 2.0.
- Lucide SVG icons — ISC License.
- esbuild — MIT License (build-time dependency).

See THIRD_PARTY_NOTICES.md and the license copies packaged with the Android web assets.
