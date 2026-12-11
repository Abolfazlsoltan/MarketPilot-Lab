"""Tests for the market-data layer's partial-failure isolation, scan symbol
de-duplication, and the security headers / health transparency added to the
FastAPI app. These guard the resilience and transparency improvements without
altering existing behavior.
"""
from fastapi.testclient import TestClient

from app import main
from app import market


def _candles(n=160):
    return [[i * 3_600_000, 100 + i * 0.01, 100 + i * 0.01 + 1, 100 + i * 0.01 - 1, 100 + i * 0.01, 1000] for i in range(n)]


def test_one_binance_returns_partial_row_when_one_timeframe_fails(monkeypatch):
    def fake_ticker(symbol):
        return {"price": 123.0, "change_24h": 1.2, "volume_24h": 5000.0}

    def fake_klines(symbol, timeframe, limit):
        if timeframe == "1d":
            raise RuntimeError("simulated 1d outage")
        return _candles(120)

    monkeypatch.setattr(market, "rest_ticker", fake_ticker)
    monkeypatch.setattr(market, "rest_klines", fake_klines)
    import asyncio

    row = asyncio.run(market._one_binance("BTC/USDT"))
    assert row.get("partial") is True
    assert row.get("data_errors") == ["1d"]
    assert row.get("price") == 123.0
    assert row.get("change_24h") == 1.2


def test_one_binance_falls_back_to_close_price_when_ticker_fails(monkeypatch):
    def fake_ticker(symbol):
        raise RuntimeError("simulated ticker outage")

    def fake_klines(symbol, timeframe, limit):
        return _candles(120)

    monkeypatch.setattr(market, "rest_ticker", fake_ticker)
    monkeypatch.setattr(market, "rest_klines", fake_klines)
    import asyncio

    row = asyncio.run(market._one_binance("BTC/USDT"))
    assert row.get("ticker_error") is True
    assert row.get("change_24h") is None
    assert row.get("volume_24h") is None
    assert row.get("price") is not None and row.get("price") > 0


def test_one_binance_returns_error_row_when_everything_fails(monkeypatch):
    def boom(*args, **kwargs):
        raise RuntimeError("total outage")

    monkeypatch.setattr(market, "rest_ticker", boom)
    monkeypatch.setattr(market, "rest_klines", boom)
    import asyncio

    row = asyncio.run(market._one_binance("BTC/USDT"))
    assert "error" in row
    assert "series" not in row


def test_scan_deduplicates_symbol_list(monkeypatch):
    captured = {}

    async def fake_snapshot(symbols, timeframe="1h", limit=120):
        captured["symbols"] = list(symbols)
        return []

    monkeypatch.setattr(main, "fetch_market_snapshot", fake_snapshot)
    client = TestClient(main.app)
    response = client.get("/api/scan?symbols=BTC/USDT,eth/usdt,BTC/USDT")
    assert response.status_code == 200
    assert captured["symbols"] == ["BTC/USDT", "ETH/USDT"]


def test_scan_passes_partial_flag_through(monkeypatch):
    async def fake_snapshot(symbols, timeframe="1h", limit=120):
        return [{
            "symbol": "BTC/USDT",
            "price": 50000.0,
            "change_24h": 0.5,
            "volume_24h": 1000.0,
            "series": {"1h": _candles(160), "4h": _candles(120), "1d": []},
            "source": "binance-public",
            "partial": True,
            "data_errors": ["1d"],
        }]

    monkeypatch.setattr(main, "fetch_market_snapshot", fake_snapshot)
    response = TestClient(main.app).get("/api/scan?symbols=BTC/USDT")
    assert response.status_code == 200
    row = response.json()["results"][0]
    assert row.get("partial") is True
    assert row.get("data_errors") == ["1d"]


def test_api_responses_have_security_headers():
    client = TestClient(main.app)
    response = client.get("/api/health")
    assert response.headers.get("X-Content-Type-Options") == "nosniff"
    assert response.headers.get("X-Frame-Options") == "DENY"
    assert response.headers.get("Referrer-Policy") == "no-referrer"
    assert response.headers.get("Cache-Control") == "no-store"


def test_static_responses_are_not_marked_no_store():
    client = TestClient(main.app)
    response = client.get("/static/market-mode.js")
    assert response.headers.get("Cache-Control") != "no-store"
    assert response.headers.get("X-Content-Type-Options") == "nosniff"


def test_health_endpoint_reports_exchange_and_indicators():
    response = TestClient(main.app).get("/api/health")
    payload = response.json()
    assert payload["trading_mode"] == "paper_only"
    assert payload["exchange"] == "binance"
    assert "ATR(14)" in payload["indicators"]
    assert payload["score_weights"] == {"1h": 0.25, "4h": 0.35, "1d": 0.40}
