# MarketPilot Lab

MarketPilot is a Persian-first learning environment for inspecting public crypto-market data, understanding simple technical indicators, and testing ideas with a **virtual portfolio only**. The Android app can optionally read Binance Spot balances with a locally encrypted, read-only API key; it does not submit real orders or move real money.

## What the app does

- Scans public Binance market data in both the web app and the Android app. Another exchange can still be selected with EXCHANGE_ID for the web server.
- Explains RSI(14), EMA(12/26) and MACD(12,26,9). Indicators use only closed candles. The chart still shows the forming candle. The score blends the 1h, 4h and 1d readings (25/35/40) and does not mix in the 24h price change. For transparency, ATR(14) and the ratio of the last closed candle's volume to the mean of the previous 20 are shown next to each symbol; these context metrics are displayed only and never change the score or the signal. If one timeframe fails to load for a symbol while the others succeed, the row is still returned and marked partial so the rest of the analysis stays visible instead of dropping the whole symbol.
- Provides a local paper portfolio with virtual balances, positions, P&L and a practice journal.
- Includes a phone-side paper-pilot manager that ranks eligible public-market signals, opens/closes virtual positions under position-size and cash-reserve limits, applies simulated fees/slippage, and records the reason for every decision.
- Runs an educational EMA(12/26) historical backtest with next-candle execution and configurable fees/slippage.
- Stores the practice profile and portfolio locally. Supports password-encrypted file backups and an optional manually-triggered, end-to-end encrypted Supabase backup for signed-in accounts. Neither backup contains exchange API credentials.
- Provides a Persian provider directory in the dedicated Connections section. It opens official exchange, open-banking and payment-provider onboarding pages in the system browser; opening a provider page is not represented as a successful connection.
- Packages the chart library locally in the Android app; the Android WebView does not need to fetch the chart script from a CDN at runtime.

Signals and backtests are educational tools, not investment recommendations or predictions. The Android app is paper-only; no real exchange orders or payments are implemented.

## Secure sign-in and first-run setup

The first-run screen supports email/password registration, email/password sign-in, password recovery and Google OAuth through Supabase Auth. It also offers a clearly separated local-only guest mode for testing. The UI does not claim that cloud sign-in is ready until a Supabase project URL and public publishable/anon key are configured.

1. Create your own Supabase project at https://supabase.com/dashboard.
2. In Authentication → URL Configuration, set the production Site URL and allow the web redirect URL. Add `com.marketpilot.lab://auth/callback` to the Redirect URLs list for the Android OAuth callback.
3. In Authentication → Providers → Google, enable Google and add the OAuth Client ID and Client Secret created in Google Cloud. Google must allow the Supabase callback URL shown by the provider setup.
4. In MarketPilot's sign-in screen choose **Set up sign-in**, then enter the Supabase Project URL and the public Publishable/anon key. Never enter a Service Role key in the app.
5. Email sign-up uses Supabase's confirmation email settings. Password recovery uses the email recovery flow. Configure the email templates and redirect allowlist before production use.

Google OAuth opens the system browser in Android and returns through the registered custom URL scheme. The returned authorization code is exchanged by Supabase Auth (PKCE). Browser and Windows builds use the web redirect URL.

**Important data boundary:** Supabase authenticates users. The practice portfolio and settings remain local-first and separated by signed-in user. After you apply the optional cloud-backup SQL migration, you can manually save or restore an end-to-end encrypted backup; this is not automatic multi-device synchronization or a shared wallet. Guest mode remains device-only.

## Run on Windows

Install Python 3.11 or newer, then double-click **run_windows.bat**. The launcher selects an installed Python 3 version, validates the virtual environment, checks port 8000, and waits for the application's health endpoint before opening the browser.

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

The virtual portfolio is local-first and is not a custodial wallet, exchange account, or automatically cloud-synced profile. You can manually create an encrypted cloud backup after the Supabase table migration is installed. Clearing app storage or uninstalling the app may remove the local copy; keep an independent encrypted backup.

## Local paper-pilot manager

The Android app does not need a FastAPI server for portfolio simulation. The Persian UI includes a guided account setup, plain-language explanations of percentages and P&L, and an optional toman display calculated only from a user-entered USDT/toman rate (the app does not invent or guarantee a live FX quote). The account ledger and any top-up/withdrawal controls are simulated bookkeeping only; no bank, card, IBAN, payment gateway, exchange account, or real funds are connected. The paper-pilot engine runs in the app on the device and reads public market data. A public Binance Spot combined WebSocket ticker stream updates last price, best bid and best ask for the scanned symbols while the app is open; it reconnects with backoff and suspends in the background. Full multi-timeframe indicator analysis and new strategy entries still use the periodic market scan (five minutes) and closed candles. Fresh ticker updates can trigger protective paper exits between scans. It stops when the app is closed or the user switches back to read-only live mode.

The local engine is deterministic and inspectable; it is not a generative language model. It only opens or closes virtual spot positions when the 1h, 4h and 1d data are complete and current. Default controls limit each new position to 20% of account equity, reserve 15% as cash, cap the portfolio at three open positions, use a 10 USDT simulated minimum order, and include 0.1% simulated fees plus 0.05% slippage on each side. Manual paper market orders require a quote no older than 15 seconds and simulate buys at the best ask and sells at the best bid, plus the configured slippage and fee; they are rejected when the live quote is unavailable or expired. The user can set the initial virtual balance, position cap, cash reserve, per-position stop-loss and take-profit. While the app is open and the paper manager is running, stop-loss and take-profit thresholds are checked against each fresh market quote; simulated exits include fees and slippage and record the exit reason. These are local polling rules, not exchange-side conditional orders, and they cannot guarantee a fill between refreshes. A 15% drawdown from the observed equity peak pauses the automation.

All balance, position and journal records stay in the app's local storage unless the user explicitly creates an encrypted cloud backup. Cloud backup encrypts the data on the device with a user-supplied passphrase before upload; the passphrase is never stored. No exchange API key is included. No wallet, deposit, withdrawal or production order is used. Spot Testnet orders are virtual matching-engine orders in the isolated sandbox only. Back up the local data before clearing Android app storage.

The external text-assistant panel has been replaced by this local decision workflow. No external model API is called from the Android app. Third-party model APIs have provider-specific age, audience, billing and data-use terms; the current Google Gemini API terms, for example, require API users to be at least 18 and prohibit API clients directed to or likely to be accessed by under-18 users. Unpaid Gemini API content may also be used to improve Google's products and reviewed by people. For these reasons Gemini is not embedded in this app. See the [Gemini API Additional Terms](https://aistudio.google.com/docs/terms) and [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing).

## Integration boundaries and security

- The Android app reads public Binance market snapshots over HTTPS and live multi-symbol Spot ticker quotes over the official public WebSocket stream. It performs indicator calculations and paper-portfolio bookkeeping on the device. It does not need the FastAPI server for those functions.
- `EXCHANGE_ID` changes the public market-data adapter used by the web server; it does not connect a private exchange account.
- The Android app includes an optional Binance Spot balance connector. API keys are encrypted locally with an app-scoped AES-256-GCM key managed by Android Keystore. Automatic Android app backup is disabled, and the credential preference is explicitly excluded from legacy and device-to-device backup rules. New credentials are first checked directly with Binance: the app confirms read access and rejects enabled trading, transfer or withdrawal permissions before saving the key. Credentials are sent only to Binance over HTTPS for signed read-only requests, never to the MarketPilot server.
- The Binance connector is Android-only and read-only. It does not place orders or transfer, deposit, or withdraw funds. It displays Spot free and locked quantities separately and does not invent an account-wide USDT valuation. Never share API keys in chat, commit them to GitHub, or store them in browser LocalStorage.
- Binance Spot Testnet is a separate Android-only sandbox connector. Its API key and AES-GCM/Android Keystore alias are isolated from the production read-only key and explicitly excluded from Android backup/transfer. It reads virtual Testnet balances and supports user-confirmed LIMIT/GTC orders, order lookup and cancellation only on `https://testnet.binance.vision`; each order is preflighted with `/api/v3/order/test` and then submitted to the fixed Testnet host. It does not use `/sapi`, the production API host, real balances or real-money orders. Testnet balances are virtual, cannot be transferred out and the environment can be reset periodically. See [the Spot Testnet guide](docs/TESTNET_TRADING.md).
- Browser/web users do not yet have private exchange-account connectors. The Settings provider directory opens official onboarding pages for Binance, Coinbase, Kraken, Bitpanda, TrueLayer, GoCardless, PayPal and Stripe. Most exchange APIs issue scoped API keys rather than returning an OAuth session to the app; only Binance's Android read-only connector is currently implemented.
- TrueLayer and GoCardless are presented as bank-data onboarding options, not as automatic bank connections. A working bank-data integration requires the developer account, approved app, configured HTTPS redirect URI, provider credentials and the required customer consent/privacy/legal process. The app does not claim to be an AISP or bypass the provider's approval process.
- PayPal and Stripe links lead to merchant/developer onboarding. They do not connect a personal bank account, and no deposit, withdrawal, card charge, bank transfer or payout is implemented in MarketPilot. The paper ledger remains virtual only.
- The daily local portfolio is stored in browser or app storage. Export the encrypted backup regularly and keep its passphrase separately. The displayed backup timestamp records a request to create a file; verify that the file is actually present in Downloads.

See [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md) for provider-specific onboarding steps, permission recommendations and the current implementation boundary.

## Tests

    pip install -r requirements-dev.txt
    pytest -q

GitHub Actions also runs the test suite, Python compilation and JavaScript syntax checks on pushes and pull requests.

## Open-source components

- TradingView Lightweight Charts 4.2.2 — Apache License 2.0.
- Lucide SVG icons — ISC License.
- esbuild — MIT License (build-time dependency).

See THIRD_PARTY_NOTICES.md and the license copies packaged with the Android web assets.


## Encrypted cloud backup

After Supabase Auth is configured, run the SQL migration in `supabase/migrations/202612120001_marketpilot_cloud_backups.sql` once in the Supabase SQL Editor. The Settings page then offers two explicit actions: save an encrypted backup or restore the last backup for the signed-in user. Each user row is protected by RLS. Backups are encrypted on-device with AES-256-GCM before upload, and the passphrase is never sent to Supabase. This is intentionally a manual backup/restore flow, not automatic sync; restoring replaces the current local practice book after a confirmation prompt. See [the cloud-backup guide](docs/CLOUD_BACKUP.md).
