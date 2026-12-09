from fastapi.testclient import TestClient

from app import main


def make_candles():
    closes = [100.0] * 60 + [float(x) for x in range(101, 151)] + [float(x) for x in range(149, 89, -1)]
    return [[i * 60_000, c, c * 1.01, c * 0.99, c, 1000] for i, c in enumerate(closes)]


def test_health_endpoint_reports_paper_only():
    client = TestClient(main.app)
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["trading_mode"] == "paper_only"
    assert response.json()["portfolio_storage"] == "browser-localStorage"


def test_backtest_endpoint_uses_historical_candles(monkeypatch):
    async def fake_fetch_candles(symbol, timeframe="1h", limit=120):
        assert symbol == "BTC/USDT"
        assert timeframe == "1h"
        return make_candles()

    monkeypatch.setattr(main, "fetch_candles", fake_fetch_candles)
    client = TestClient(main.app)
    response = client.get("/api/backtest?symbol=BTC%2FUSDT&timeframe=1h&limit=200")
    assert response.status_code == 200
    payload = response.json()
    assert payload["symbol"] == "BTC/USDT"
    assert "metrics" in payload
    assert "trades" in payload


def test_scan_rejects_unsupported_timeframe():
    client = TestClient(main.app)
    response = client.get("/api/scan?timeframe=5m")
    assert response.status_code == 400
