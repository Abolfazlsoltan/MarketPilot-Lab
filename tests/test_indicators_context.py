"""Tests for the factual-context metrics added to the closed-candle analysis.

These metrics (ATR(14) and the volume ratio of the last closed candle vs the
mean of the previous 20) are intentionally NOT part of the score, so adding
them does not change existing signals. They exist only to make the displayed
analysis more transparent and grounded in real market context.
"""
import json
import subprocess

from app.indicators import _atr, _volume_ratio, analyze_candles, analyze_symbol

ROOT = __file__.resolve().parents[1] if False else None  # placeholder; real ROOT below
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _flat_candles(n: int = 60) -> list[list[float]]:
    return [[i * 3_600_000, 100, 101, 99, 100, 1000] for i in range(n)]


def test_atr_returns_none_when_history_is_short():
    assert _atr(_flat_candles(10)) is None


def test_atr_is_positive_on_trending_data():
    candles = []
    for i in range(60):
        close = 100 + i
        candles.append([i * 3_600_000, close, close + 2, close - 2, close, 1000])
    value = _atr(candles)
    assert value is not None and value > 0


def test_volume_ratio_doubles_when_last_volume_is_doubled():
    candles = _flat_candles(40)
    candles[-1] = [39 * 3_600_000, 100, 101, 99, 100, 2000]
    assert _volume_ratio(candles) == 2.0


def test_volume_ratio_is_none_with_short_history():
    assert _volume_ratio(_flat_candles(10)) is None


def test_analyze_candles_includes_context_fields():
    candles = _flat_candles(60)
    candles[-1] = [59 * 3_600_000, 100, 101, 99, 100, 2000]
    result = analyze_candles(candles)
    assert "atr" in result
    assert "atr_pct" in result
    assert "volume_ratio_20" in result
    assert result["atr"] is None or result["atr"] > 0
    assert result["atr_pct"] is None or result["atr_pct"] > 0
    assert result["volume_ratio_20"] == 2.0


def test_volume_context_reason_is_added_when_volume_spikes():
    candles = _flat_candles(60)
    candles[-1] = [59 * 3_600_000, 100, 101, 99, 100, 3000]
    result = analyze_candles(candles)
    assert any("حجم کندل آخر" in reason for reason in result["reasons"])


def test_short_history_still_lacks_context_fields():
    result = analyze_candles(_flat_candles(20))
    assert result["enough"] is False
    assert "atr" not in result
    assert "atr_pct" not in result


def test_analyze_symbol_exposes_context_from_primary_timeframe():
    candles = _flat_candles(80)
    candles[-1] = [79 * 3_600_000, 100, 101, 99, 100, 2000]
    result = analyze_symbol({"1h": candles, "4h": candles, "1d": candles[:40]})
    assert result["atr_pct"] is not None
    assert result["volume_ratio_20"] == 2.0
    assert result["timeframes"]["1h"]["atr_pct"] == result["atr_pct"]
    assert result["timeframes"]["1h"]["volume_ratio_20"] == result["volume_ratio_20"]


def test_javascript_context_metrics_match_python():
    candles = []
    for i in range(80):
        close = 100 + i * 0.05
        volume = 1000 if i < 79 else 2500
        candles.append([1_700_000_000_000 + i * 3_600_000, close, close + 1, close - 1, close, volume])
    python = analyze_symbol({"1h": candles, "4h": candles, "1d": candles[:40]})
    script = """
const math = require("./frontend/market-math.js");
let raw = "";
process.stdin.on("data", chunk => raw += chunk);
process.stdin.on("end", () => {
  const result = math.analyzeSymbol(JSON.parse(raw));
  process.stdout.write(JSON.stringify({
    signal: result.signal,
    score: result.score,
    atr_pct: result.atr_pct,
    volume_ratio_20: result.volume_ratio_20,
    tf1h: result.timeframes["1h"].atr_pct
  }));
});
"""
    completed = subprocess.run(
        ["node", "-e", script],
        input=json.dumps({"1h": candles, "4h": candles, "1d": candles[:40]}),
        text=True,
        capture_output=True,
        cwd=ROOT,
        check=True,
    )
    js = json.loads(completed.stdout)
    assert js["signal"] == python["signal"]
    assert abs(js["score"] - python["score"]) < 1e-9
    assert abs(js["atr_pct"] - python["atr_pct"]) < 0.01
    assert abs(js["volume_ratio_20"] - python["volume_ratio_20"]) < 0.01
    assert abs(js["tf1h"] - python["timeframes"]["1h"]["atr_pct"]) < 0.01
