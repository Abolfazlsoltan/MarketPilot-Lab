import json
import subprocess
from pathlib import Path

from app.backtest import run_ema_crossover_backtest
from app.indicators import _rsi

ROOT = Path(__file__).resolve().parents[1]


def trending_candles():
    closes = [100.0] * 60 + [float(x) for x in range(101, 151)] + [float(x) for x in range(149, 89, -1)]
    return [[index * 60_000, close, close * 1.01, close * 0.99, close, 1000] for index, close in enumerate(closes)]


def test_javascript_backtest_matches_python():
    candles = trending_candles()
    python_metrics = run_ema_crossover_backtest(candles)["metrics"]
    script = """
const math = require("./frontend/market-math.js");
let raw = "";
process.stdin.on("data", chunk => raw += chunk);
process.stdin.on("end", () => {
  const result = math.runEmaBacktest(JSON.parse(raw), 0.001, 0.0005, 0.95, 10000);
  process.stdout.write(JSON.stringify(result.metrics));
});
"""
    completed = subprocess.run(
        ["node", "-e", script],
        input=json.dumps(candles),
        text=True,
        capture_output=True,
        cwd=ROOT,
        check=True,
    )
    javascript_metrics = json.loads(completed.stdout)
    assert javascript_metrics["trade_count"] == python_metrics["trade_count"]
    assert abs(javascript_metrics["final_balance"] - python_metrics["final_balance"]) < 0.05
    assert abs(javascript_metrics["buy_hold_return_pct"] - python_metrics["buy_hold_return_pct"]) < 0.05


def test_javascript_rsi_matches_python():
    closes = [100 + index for index in range(60)]
    assert _rsi(closes) == 100
    script = """
const math = require("./frontend/market-math.js");
const closes = JSON.parse(process.argv[1]);
const candles = closes.map((close, index) => [index * 60000, close, close + 1, close - 1, close, 1000]);
process.stdout.write(String(math.analyzeCandles(candles).rsi));
"""
    completed = subprocess.run(
        ["node", "-e", script, json.dumps(closes)],
        text=True,
        capture_output=True,
        cwd=ROOT,
        check=True,
    )
    assert float(completed.stdout) == 100
