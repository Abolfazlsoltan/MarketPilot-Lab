import math

import pytest

from app.backtest import run_ema_crossover_backtest


def candles_from_closes(closes):
    rows = []
    for index, close in enumerate(closes):
        rows.append([index * 60_000, close, close * 1.01, close * 0.99, close, 1000])
    return rows


def test_flat_market_has_no_crossovers_or_profit():
    result = run_ema_crossover_backtest(candles_from_closes([100.0] * 100))
    assert result["metrics"]["trade_count"] == 0
    assert result["metrics"]["net_profit"] == 0
    assert result["metrics"]["total_return_pct"] == 0


def test_trending_market_creates_completed_trades_and_metrics():
    closes = [100.0] * 60 + [float(x) for x in range(101, 151)] + [float(x) for x in range(149, 89, -1)]
    result = run_ema_crossover_backtest(candles_from_closes(closes))
    metrics = result["metrics"]
    assert metrics["trade_count"] >= 1
    assert len(result["trades"]) == metrics["trade_count"]
    assert metrics["fees_paid"] > 0
    assert math.isfinite(metrics["max_drawdown_pct"])
    assert all(t["exit_time"] >= t["entry_time"] for t in result["trades"])


def test_fees_reduce_result_for_profitable_round_trip():
    closes = [100.0] * 60 + [float(x) for x in range(101, 151)] + [float(x) for x in range(149, 89, -1)]
    rows = candles_from_closes(closes)
    free = run_ema_crossover_backtest(rows, fee_rate=0, slippage_rate=0)
    charged = run_ema_crossover_backtest(rows, fee_rate=0.001, slippage_rate=0.0005)
    assert charged["metrics"]["final_balance"] < free["metrics"]["final_balance"]


@pytest.mark.parametrize("kwargs", [
    {"initial_balance": 0},
    {"fee_rate": 0.03},
    {"slippage_rate": 0.02},
    {"position_fraction": 0.01},
])
def test_rejects_invalid_parameters(kwargs):
    with pytest.raises(ValueError):
        run_ema_crossover_backtest(candles_from_closes([100.0] * 50), **kwargs)


def test_rejects_short_history():
    with pytest.raises(ValueError):
        run_ema_crossover_backtest(candles_from_closes([100.0] * 20))
