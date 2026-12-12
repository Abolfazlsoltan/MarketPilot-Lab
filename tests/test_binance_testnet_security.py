from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NATIVE = (ROOT / "native" / "android" / "MarketPilotUpdaterPlugin.java").read_text(encoding="utf-8")
APP = (ROOT / "frontend" / "app.js").read_text(encoding="utf-8")
NATIVE_JS = (ROOT / "frontend" / "update.native.js").read_text(encoding="utf-8")
HTML = (ROOT / "frontend" / "index.html").read_text(encoding="utf-8")
ANDROID_CONFIG = (ROOT / "scripts" / "configure_android.py").read_text(encoding="utf-8")


def test_testnet_uses_an_isolated_fixed_host_and_separate_encrypted_storage():
    start = NATIVE.index("// Spot Testnet uses its own credentials")
    end = NATIVE.index("private boolean containsWhitespace", start)
    testnet = NATIVE[start:end]

    assert 'BINANCE_TESTNET_BASE_URL = "https://testnet.binance.vision"' in testnet
    assert '!"testnet.binance.vision".equalsIgnoreCase(url.getHost())' in testnet
    assert "api.binance.com" not in testnet
    assert "marketpilot.binance.testnet.secure.v1" in testnet
    assert "marketpilot.binance.testnet.credentials.aes.v1" in testnet
    assert "AES/GCM/NoPadding" in testnet
    assert "getBinanceTestnetEncryptionKey()" in testnet


def test_testnet_exposes_only_fixed_spot_api_paths_and_limit_orders():
    start = NATIVE.index("// Spot Testnet uses its own credentials")
    end = NATIVE.index("private boolean containsWhitespace", start)
    testnet = NATIVE[start:end]

    for path in [
        "/api/v3/account",
        "/api/v3/exchangeInfo",
        "/api/v3/order/test",
        "/api/v3/order",
        "/api/v3/time",
    ]:
        assert path in testnet
    assert 'parameters.put("type", "LIMIT")' in testnet
    assert 'parameters.put("timeInForce", "GTC")' in testnet
    assert 'parameters.put("side", side)' in testnet
    assert '"DELETE"' in testnet
    assert 'path.startsWith("/api/")' in testnet
    assert 'path.startsWith("/sapi/")' in testnet


def test_testnet_order_validates_filters_balance_and_requires_exchange_preflight():
    start = NATIVE.index("public void placeBinanceTestnetLimitOrder")
    end = NATIVE.index("@PluginMethod", start + 20)
    place = NATIVE[start:end]

    assert '"USDT".equals(symbolInfo.optString("quoteAsset", ""))' in place
    assert "validateBinanceTestnetLimitOrder" in place
    assert "validateBinanceTestnetAvailableBalance" in place
    assert place.index('"/api/v3/order/test"') < place.index('"/api/v3/order"')
    assert "newClientOrderId" in place
    assert "newOrderRespType" in place


def test_production_read_only_connection_remains_separate():
    assert "validateBinanceReadOnlyPermissions(permissions)" in NATIVE
    assert "BINANCE_PREFS = \"marketpilot.binance.secure.v1\"" in NATIVE
    assert "BINANCE_TESTNET_PREFS = \"marketpilot.binance.testnet.secure.v1\"" in NATIVE
    assert "saveBinanceCredentials" in NATIVE
    assert "saveBinanceTestnetCredentials" in NATIVE


def test_testnet_credentials_are_native_only_and_never_put_in_browser_storage():
    assert "window.MarketPilotTestnet" in NATIVE_JS
    for method in [
        "hasBinanceTestnetCredentials",
        "saveBinanceTestnetCredentials",
        "fetchBinanceTestnetAccount",
        "clearBinanceTestnetCredentials",
        "placeBinanceTestnetLimitOrder",
        "queryBinanceTestnetOrder",
        "cancelBinanceTestnetOrder",
    ]:
        assert method in NATIVE_JS
    assert "localStorage.setItem" not in NATIVE_JS
    assert 'id="binanceTestnetApiSecret"' in HTML
    assert "data-android-only" in HTML
    assert 'localStorage.setItem("binanceTestnetApiKey"' not in APP
    assert 'localStorage.setItem("binanceTestnetApiSecret"' not in APP


def test_order_submission_requires_user_confirmation_and_has_status_and_cancel_flow():
    place_start = APP.index("async function placeBinanceTestnetOrder")
    query_start = APP.index("async function queryBinanceTestnetOrder", place_start)
    place = APP[place_start:query_start]
    assert place.index("confirm(") < place.index("exchange.placeLimitOrder(")
    assert 'environment!=="SPOT_TESTNET"' in place
    assert "async function queryBinanceTestnetOrder" in APP
    assert "async function cancelBinanceTestnetOrder" in APP
    assert "exchange.queryOrder({symbol,orderId})" in APP
    assert "exchange.cancelOrder({symbol,orderId})" in APP


def test_testnet_shared_preferences_are_explicitly_excluded_from_android_backups():
    assert 'path="marketpilot.binance.testnet.secure.v1.xml"' in ANDROID_CONFIG
    assert ANDROID_CONFIG.count('path="marketpilot.binance.testnet.secure.v1.xml"') == 3
