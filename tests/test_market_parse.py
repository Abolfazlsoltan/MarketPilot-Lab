from app.market import parse_klines, parse_ticker, public_error


def test_parse_klines_skips_bad_rows():
    rows = parse_klines([
        [1000, "10", "11", "9", "10.5", "3"],
        [1000],
        "nope",
    ])
    assert rows == [[1000, 10.0, 11.0, 9.0, 10.5, 3.0]]


def test_parse_ticker_ignores_non_finite_values():
    parsed = parse_ticker({"lastPrice": "nan", "priceChangePercent": "1.25", "quoteVolume": "1000"})
    assert parsed["price"] is None
    assert parsed["change_24h"] == 1.25
    assert parsed["volume_24h"] == 1000


def test_public_error_does_not_echo_remote_text():
    message = public_error(RuntimeError("https://evil.example/secret-token"))
    assert "evil" not in message
    assert "secret" not in message
    assert "داده" in message
