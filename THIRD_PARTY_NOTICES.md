# Third-party notices

MarketPilot uses the following open-source components. Their upstream licenses and copyright notices are retained with the project and packaged Android web assets.

## TradingView Lightweight Charts 4.2.2

- Project: https://github.com/tradingview/lightweight-charts
- License: Apache License 2.0
- Purpose: candlestick chart rendering.
- The Android build bundles the installed npm distribution locally instead of depending on a third-party CDN at runtime.

## Lucide icons

- Project: https://github.com/lucide-icons/lucide
- License: ISC License (the SVG icons in frontend/icons/ are from Lucide).
- Purpose: small interface illustrations for navigation, scanning, charts, updates and local-only status.

## esbuild

- Project: https://github.com/evanw/esbuild
- License: MIT
- Purpose: bundles the small native-updater bridge module for the Capacitor Android WebView.
- Build-time dependency only; esbuild is not included in the installed application.
