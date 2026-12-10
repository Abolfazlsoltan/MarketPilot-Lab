from app.indicators import analyze_candles


def test_rsi_reaches_100_in_monotonically_rising_market():
    candles = []
    for i in range(60):
        close = 100 + i
        candles.append([i, close, close + 1, close - 1, close, 1000])
    result = analyze_candles(candles)
    assert result["rsi"] == 100


def test_rsi_is_neutral_in_flat_market():
    candles = [[i, 100, 101, 99, 100, 1000] for i in range(60)]
    result = analyze_candles(candles)
    assert result["rsi"] == 50


def test_clean_candles_drops_inconsistent_and_duplicate_rows():
    from app.indicators import clean_candles
    rows = clean_candles([
        [1, 10, 9, 8, 10, 1],
        [2, 10, 11, 9, 10, 1],
        [2, 10, 12, 9, 11, 1],
        ["bad", 1, 1, 1, 1, 1],
    ])
    assert rows == [[2, 10, 12, 9, 11, 1]]


def test_open_candle_is_not_used_for_the_hourly_score():
    from app.indicators import analyze_symbol
    now = 1_700_000_000_000
    start = now - 80 * 3_600_000
    rows = []
    for i in range(80):
        close = 100 + i * 0.05
        rows.append([start + i * 3_600_000, close, close * 1.01, close * 0.99, close, 10])
    forming = [now - 60_000, 250, 260, 240, 255, 10]
    result = analyze_symbol({"1h": rows + [forming], "4h": rows, "1d": rows[:40]}, now_ms=now)
    assert result["timeframes"]["1h"]["last_closed_time"] == rows[-1][0]
    assert result["timeframes"]["1h"]["last_closed_time"] != forming[0]
    assert result["signal"] in {"BUY", "SELL", "HOLD"}


def test_combine_needs_higher_timeframe_agreement():
    from app.indicators import combine_timeframes

    def pack(score, enough=True):
        return {"score": score, "enough": enough, "reasons": ["EMA"], "rsi": 55.0, "closed_candles": 80}

    agreed = {tf: pack(3) for tf in ("1h", "4h", "1d")}
    assert combine_timeframes(agreed)["signal"] == "BUY"
    assert combine_timeframes(agreed)["confidence"] == "high"
    mixed = {**agreed, "1d": pack(-2)}
    assert combine_timeframes(mixed)["signal"] == "HOLD"
    missing = {tf: pack(3, enough=False) for tf in ("1h", "4h", "1d")}
    assert combine_timeframes(missing)["signal"] == "HOLD"
    assert combine_timeframes(missing)["timeframe_scores"] == {"1h": 0, "4h": 0, "1d": 0}
