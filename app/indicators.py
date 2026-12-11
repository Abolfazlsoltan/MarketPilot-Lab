from __future__ import annotations

import math
import time

TF_MS = {"1h": 3_600_000, "4h": 14_400_000, "1d": 86_400_000}
METHOD = (
    "RSI(14) وایلدر، EMA(12/26) و MACD(12,26,9) فقط روی کندل‌های بسته‌شده. "
    "امتیاز ترکیبی: ۲۵٪ یک‌ساعته، ۳۵٪ چهارساعته، ۴۰٪ روزانه. "
    "تغییر ۲۴ساعته در امتیاز وارد نمی‌شود. "
    "ATR(14) و نسبت حجم کندل آخر به میانگین ۲۰ کندل قبل فقط برای شفافیت نمایش داده می‌شوند "
    "و در امتیاز یا سیگنال دخالتی ندارند."
)


def clean_candles(candles) -> list[list[float]]:
    """Drop malformed rows and return time-sorted OHLCV."""
    rows: list[list[float]] = []
    if not isinstance(candles, list):
        return rows
    for candle in candles:
        if not isinstance(candle, (list, tuple)) or len(candle) < 6:
            continue
        try:
            ts, opened, high, low, close, volume = (
                float(candle[0]),
                float(candle[1]),
                float(candle[2]),
                float(candle[3]),
                float(candle[4]),
                float(candle[5]),
            )
        except (TypeError, ValueError):
            continue
        if not all(math.isfinite(value) for value in (ts, opened, high, low, close, volume)):
            continue
        if min(opened, high, low, close) <= 0 or volume < 0:
            continue
        if high < max(opened, close, low) or low > min(opened, close, high):
            continue
        rows.append([int(ts), opened, high, low, close, volume])
    rows.sort(key=lambda row: row[0])
    deduped: list[list[float]] = []
    for row in rows:
        if deduped and deduped[-1][0] == row[0]:
            deduped[-1] = row
        else:
            deduped.append(row)
    return deduped


def split_closed(candles, timeframe: str, now_ms: int | None = None) -> tuple[list[list[float]], bool]:
    """Remove the still-forming candle so indicators are not calculated on a partial bar."""
    if timeframe not in TF_MS:
        raise ValueError("Unsupported timeframe")
    cleaned = clean_candles(candles)
    now = int(time.time() * 1000) if now_ms is None else int(now_ms)
    duration = TF_MS[timeframe]
    closed = [row for row in cleaned if row[0] + duration <= now]
    return closed, len(closed) != len(cleaned)


def _ema(values: list[float], span: int) -> list[float]:
    alpha = 2 / (span + 1)
    current = values[0]
    out = [current]
    for value in values[1:]:
        current = alpha * value + (1 - alpha) * current
        out.append(current)
    return out


def _rsi(values: list[float], period: int = 14) -> float:
    """Wilder RSI. The seed is a simple average of the first `period` changes."""
    if len(values) <= period:
        return 50.0
    gains: list[float] = []
    losses: list[float] = []
    for previous, current in zip(values, values[1:]):
        delta = current - previous
        gains.append(max(delta, 0.0))
        losses.append(max(-delta, 0.0))
    avg_gain = sum(gains[:period]) / period
    avg_loss = sum(losses[:period]) / period
    for gain, loss in zip(gains[period:], losses[period:]):
        avg_gain = (avg_gain * (period - 1) + gain) / period
        avg_loss = (avg_loss * (period - 1) + loss) / period
    if avg_gain == 0 and avg_loss == 0:
        return 50.0
    if avg_loss == 0:
        return 100.0
    if avg_gain == 0:
        return 0.0
    return 100 - (100 / (1 + avg_gain / avg_loss))


def _atr(candles: list[list[float]], period: int = 14) -> float | None:
    """Wilder ATR. Returns None when there is not enough history."""
    if len(candles) < period + 1:
        return None
    true_ranges: list[float] = []
    for previous, current in zip(candles, candles[1:]):
        high, low, prev_close = current[2], current[3], previous[4]
        true_ranges.append(max(high - low, abs(high - prev_close), abs(low - prev_close)))
    atr = sum(true_ranges[:period]) / period
    for tr in true_ranges[period:]:
        atr = (atr * (period - 1) + tr) / period
    return atr


def _volume_ratio(candles: list[list[float]], window: int = 20) -> float | None:
    """Last closed volume divided by the mean of the previous `window` closed volumes."""
    if len(candles) < window + 1:
        return None
    volumes = [row[5] for row in candles]
    baseline = volumes[-window - 1:-1]
    mean = sum(baseline) / window
    if mean <= 0:
        return None
    return volumes[-1] / mean


def analyze_candles(candles: list[list[float]]) -> dict:
    """Score one closed-candle series. Callers should pass only closed bars."""
    cleaned = clean_candles(candles)
    if len(cleaned) < 35:
        return {
            "signal": "HOLD",
            "score": 0,
            "reason": "Not enough candle history",
            "reasons": ["تاریخچه کندل بسته‌شده این بازه کافی نیست"],
            "enough": False,
            "closed_candles": len(cleaned),
        }
    closes = [row[4] for row in cleaned]
    fast = _ema(closes, 12)
    slow = _ema(closes, 26)
    macd_line = [fast[i] - slow[i] for i in range(len(closes))]
    signal_line = _ema(macd_line, 9)
    hist = macd_line[-1] - signal_line[-1]
    current_rsi = _rsi(closes)
    current_atr = _atr(cleaned)
    current_volume_ratio = _volume_ratio(cleaned)

    score = 0
    reasons: list[str] = []
    if fast[-1] > slow[-1]:
        score += 1
        reasons.append("EMA 12 بالاتر از EMA 26 است")
    else:
        score -= 1
        reasons.append("EMA 12 پایین‌تر از EMA 26 است")
    if hist > 0:
        score += 1
        reasons.append("شتاب MACD مثبت است")
    else:
        score -= 1
        reasons.append("شتاب MACD منفی است")
    if 45 <= current_rsi <= 65:
        score += 1
        reasons.append("RSI در محدوده میانه و نسبتاً سالم است")
    elif current_rsi > 70:
        score -= 1
        reasons.append("RSI بالای 70 و احتمال داغ‌شدن حرکت")
    elif current_rsi < 30:
        reasons.append("RSI زیر 30؛ احتمال اشباع فروش، اما نیازمند تأیید")
    if current_volume_ratio is not None and current_volume_ratio >= 2.0:
        reasons.append("حجم کندل آخر حدود " + str(round(current_volume_ratio, 1)) + " برابر میانگین ۲۰ کندل قبل است")
    elif current_volume_ratio is not None and current_volume_ratio <= 0.5:
        reasons.append("حجم کندل آخر کم‌تر از نصف میانگین ۲۰ کندل قبل است")
    direction = "BUY" if score >= 2 else "SELL" if score <= -2 else "HOLD"
    return {
        "signal": direction,
        "score": score,
        "rsi": round(current_rsi, 2),
        "ema_fast": round(fast[-1], 8),
        "ema_slow": round(slow[-1], 8),
        "macd": round(macd_line[-1], 8),
        "macd_signal": round(signal_line[-1], 8),
        "macd_hist": round(hist, 8),
        "close": round(closes[-1], 8),
        "atr": None if current_atr is None else round(current_atr, 8),
        "atr_pct": None if current_atr is None else round(current_atr / closes[-1] * 100, 2),
        "volume_ratio_20": None if current_volume_ratio is None else round(current_volume_ratio, 2),
        "reasons": reasons,
        "enough": True,
        "closed_candles": len(cleaned),
        "last_closed_time": int(cleaned[-1][0]),
    }


def _empty_timeframe(count: int) -> dict:
    return {
        "signal": "HOLD",
        "score": 0,
        "reasons": ["تاریخچه کندل بسته‌شده این بازه کافی نیست"],
        "enough": False,
        "closed_candles": count,
    }


def combine_timeframes(per: dict) -> dict:
    """Blend 1h / 4h / 1d. A directional call needs the two higher timeframes to agree."""
    scores = {}
    for timeframe in ("1h", "4h", "1d"):
        item = per.get(timeframe) or _empty_timeframe(0)
        scores[timeframe] = int(item.get("score") or 0) if item.get("enough") else 0
    combined = scores["1h"] * 0.25 + scores["4h"] * 0.35 + scores["1d"] * 0.40
    higher_ready = bool(per.get("4h", {}).get("enough") and per.get("1d", {}).get("enough"))
    if higher_ready and combined >= 1.6 and scores["4h"] >= 1 and scores["1d"] >= 1:
        signal = "BUY"
    elif higher_ready and combined <= -1.6 and scores["4h"] <= -1 and scores["1d"] <= -1:
        signal = "SELL"
    else:
        signal = "HOLD"

    reasons: list[str] = []
    for timeframe, label in (("1h", "یک‌ساعته"), ("4h", "چهارساعته"), ("1d", "روزانه")):
        item = per.get(timeframe) or {}
        if not item.get("enough"):
            reasons.append(f"بازه {label}: داده کافی نیست")
            continue
        tone = "مثبت" if scores[timeframe] > 0 else "منفی" if scores[timeframe] < 0 else "خنثی"
        reasons.append(f"بازه {label}: {tone}")
    if per.get("1d", {}).get("enough"):
        reasons.extend(per["1d"].get("reasons", [])[:2])

    alignment = sum(1 for timeframe in ("1h", "4h", "1d") if scores[timeframe] > 0)
    negative = sum(1 for timeframe in ("1h", "4h", "1d") if scores[timeframe] < 0)
    if signal != "HOLD" and (alignment == 3 or negative == 3):
        confidence = "high"
    elif signal != "HOLD":
        confidence = "medium"
    else:
        confidence = "low"

    primary = per.get("1h") or {}
    compact = {}
    for timeframe in ("1h", "4h", "1d"):
        item = per.get(timeframe) or _empty_timeframe(0)
        compact[timeframe] = {
            "score": scores[timeframe],
            "rsi": item.get("rsi"),
            "ema_fast": item.get("ema_fast"),
            "ema_slow": item.get("ema_slow"),
            "macd_hist": item.get("macd_hist"),
            "close": item.get("close"),
            "atr_pct": item.get("atr_pct"),
            "volume_ratio_20": item.get("volume_ratio_20"),
            "closed_candles": item.get("closed_candles", 0),
            "last_closed_time": item.get("last_closed_time"),
            "enough": bool(item.get("enough")),
            "reasons": item.get("reasons", []),
        }
    return {
        "signal": signal,
        "score": round(combined, 2),
        "rsi": primary.get("rsi"),
        "ema_fast": primary.get("ema_fast"),
        "ema_slow": primary.get("ema_slow"),
        "macd_hist": primary.get("macd_hist"),
        "atr_pct": primary.get("atr_pct"),
        "volume_ratio_20": primary.get("volume_ratio_20"),
        "reasons": reasons[:6],
        "timeframe_scores": scores,
        "timeframes": compact,
        "alignment": alignment,
        "confidence": confidence,
    }


def analyze_symbol(series: dict, now_ms: int | None = None) -> dict:
    per = {}
    for timeframe in ("1h", "4h", "1d"):
        closed, _dropped = split_closed(series.get(timeframe) or [], timeframe, now_ms=now_ms)
        if len(closed) < 35:
            per[timeframe] = _empty_timeframe(len(closed))
        else:
            per[timeframe] = analyze_candles(closed)
    return combine_timeframes(per)
