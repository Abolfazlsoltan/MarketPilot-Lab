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
