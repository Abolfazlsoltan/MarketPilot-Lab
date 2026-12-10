from __future__ import annotations

import math
from typing import Any

import pandas as pd

from app.indicators import _ema


def run_ema_crossover_backtest(
    candles: list[list[float]],
    *,
    initial_balance: float = 10_000.0,
    fee_rate: float = 0.001,
    slippage_rate: float = 0.0005,
    position_fraction: float = 0.95,
) -> dict[str, Any]:
    """Backtest a long-only EMA(12/26) crossover strategy without look-ahead.

    Signals are calculated from the last fully closed candle and executed at
    the following candle's open. Fees and adverse slippage are applied to both
    entry and exit. Any remaining position is closed at the final close.
    """
    if not math.isfinite(initial_balance) or initial_balance <= 0:
        raise ValueError("initial_balance must be positive")
    if not 0 <= fee_rate <= 0.02:
        raise ValueError("fee_rate must be between 0 and 2%")
    if not 0 <= slippage_rate <= 0.01:
        raise ValueError("slippage_rate must be between 0 and 1%")
    if not 0.05 <= position_fraction <= 1:
        raise ValueError("position_fraction must be between 5% and 100%")
    if not isinstance(candles, list) or len(candles) < 35:
        raise ValueError("At least 35 candles are required")

    frame = pd.DataFrame(
        candles,
        columns=["timestamp", "open", "high", "low", "close", "volume"],
    )
    for column in ["timestamp", "open", "high", "low", "close", "volume"]:
        frame[column] = pd.to_numeric(frame[column], errors="coerce")
    frame = frame.dropna().sort_values("timestamp").drop_duplicates("timestamp")
    if len(frame) < 35:
        raise ValueError("At least 35 valid candles are required")
    if (frame[["open", "high", "low", "close"]] <= 0).any().any():
        raise ValueError("Candle prices must be positive")
    if (frame["high"] < frame[["open", "close", "low"]].max(axis=1)).any():
        raise ValueError("Candle high is inconsistent")
    if (frame["low"] > frame[["open", "close", "high"]].min(axis=1)).any():
        raise ValueError("Candle low is inconsistent")

    fast = _ema(frame["close"].astype(float).tolist(), 12)
    slow = _ema(frame["close"].astype(float).tolist(), 26)
    opens = frame["open"].to_numpy(dtype=float)
    closes = frame["close"].to_numpy(dtype=float)
    times = (frame["timestamp"].astype("int64") // 1000).to_numpy()

    cash = float(initial_balance)
    quantity = 0.0
    entry_cost = 0.0
    entry_price = 0.0
    entry_time = 0
    entry_fee = 0.0
    trades: list[dict[str, Any]] = []
    equity_curve: list[dict[str, float | int]] = [
        {"time": int(times[0]), "equity": round(cash, 8)}
    ]
    total_fees = 0.0

    def close_position(execution_price: float, timestamp: int) -> None:
        nonlocal cash, quantity, entry_cost, entry_price, entry_time, entry_fee, total_fees
        gross = quantity * execution_price
        exit_fee = gross * fee_rate
        net_proceeds = gross - exit_fee
        cash += net_proceeds
        pnl = net_proceeds - entry_cost
        total_fees += exit_fee
        trades.append({
            "entry_time": int(entry_time),
            "exit_time": int(timestamp),
            "entry_price": round(entry_price, 8),
            "exit_price": round(execution_price, 8),
            "amount": round(quantity, 10),
            "pnl": round(pnl, 8),
            "pnl_pct": round((pnl / entry_cost) * 100, 4) if entry_cost else 0.0,
            "fees": round(entry_fee + exit_fee, 8),
        })
        quantity = 0.0
        entry_cost = 0.0
        entry_price = 0.0
        entry_time = 0
        entry_fee = 0.0

    # At candle i's open, only indicators through candle i-1 are known.
    for i in range(2, len(frame)):
        bullish_cross = fast[i - 2] <= slow[i - 2] and fast[i - 1] > slow[i - 1]
        bearish_cross = fast[i - 2] >= slow[i - 2] and fast[i - 1] < slow[i - 1]

        if quantity == 0 and bullish_cross:
            execution = opens[i] * (1 + slippage_rate)
            allocation = cash * position_fraction
            quantity = allocation / (execution * (1 + fee_rate))
            entry_cost = quantity * execution * (1 + fee_rate)
            entry_price = execution
            entry_time = int(times[i])
            entry_fee = quantity * execution * fee_rate
            cash -= entry_cost
            total_fees += entry_fee
        elif quantity > 0 and bearish_cross:
            execution = opens[i] * (1 - slippage_rate)
            close_position(execution, int(times[i]))

        marked_equity = cash + quantity * closes[i] * (1 - fee_rate)
        equity_curve.append({"time": int(times[i]), "equity": round(marked_equity, 8)})

    if quantity > 0:
        final_execution = closes[-1] * (1 - slippage_rate)
        close_position(final_execution, int(times[-1]))
        equity_curve[-1]["equity"] = round(cash, 8)

    equity_values = [float(point["equity"]) for point in equity_curve]
    peak = initial_balance
    max_drawdown = 0.0
    for value in equity_values:
        peak = max(peak, value)
        if peak > 0:
            max_drawdown = max(max_drawdown, (peak - value) / peak)

    wins = [trade["pnl"] for trade in trades if trade["pnl"] > 0]
    losses = [-trade["pnl"] for trade in trades if trade["pnl"] < 0]
    net_profit = cash - initial_balance
    gross_profit = sum(wins)
    gross_loss = sum(losses)
    profit_factor = gross_profit / gross_loss if gross_loss > 0 else None

    # A passive buy-and-hold benchmark with the same fee/slippage assumptions.
    first_execution = opens[0] * (1 + slippage_rate)
    benchmark_qty = initial_balance / (first_execution * (1 + fee_rate))
    benchmark_final = benchmark_qty * closes[-1] * (1 - slippage_rate) * (1 - fee_rate)
    benchmark_return = (benchmark_final / initial_balance - 1) * 100

    return {
        "metrics": {
            "initial_balance": round(initial_balance, 2),
            "final_balance": round(cash, 2),
            "net_profit": round(net_profit, 2),
            "total_return_pct": round((cash / initial_balance - 1) * 100, 4),
            "trade_count": len(trades),
            "win_rate_pct": round((len(wins) / len(trades)) * 100, 2) if trades else 0.0,
            "profit_factor": round(profit_factor, 4) if profit_factor is not None else None,
            "max_drawdown_pct": round(max_drawdown * 100, 4),
            "expectancy": round(sum(t["pnl"] for t in trades) / len(trades), 4) if trades else 0.0,
            "gross_profit": round(gross_profit, 2),
            "gross_loss": round(gross_loss, 2),
            "fees_paid": round(total_fees, 2),
            "buy_hold_return_pct": round(benchmark_return, 4),
        },
        "trades": trades[-100:],
        "equity_curve": equity_curve[-500:],
        "candles_used": len(frame),
    }
