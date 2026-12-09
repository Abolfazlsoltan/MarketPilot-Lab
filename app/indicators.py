import numpy as np
import pandas as pd

def analyze_candles(candles: list[list[float]]) -> dict:
    if len(candles) < 35:
        return {"signal": "HOLD", "score": 0, "reason": "Not enough candle history"}
    df = pd.DataFrame(candles, columns=["timestamp", "open", "high", "low", "close", "volume"])
    close = df["close"]
    ema_fast = close.ewm(span=12, adjust=False).mean()
    ema_slow = close.ewm(span=26, adjust=False).mean()
    delta = close.diff()
    gain = delta.clip(lower=0).ewm(alpha=1/14, adjust=False).mean()
    loss = (-delta.clip(upper=0)).ewm(alpha=1/14, adjust=False).mean()
    rs = gain / loss.replace(0, np.nan)
    rsi = 100 - (100 / (1 + rs))
    rsi = rsi.mask((loss == 0) & (gain > 0), 100)
    rsi = rsi.mask((gain == 0) & (loss > 0), 0).fillna(50)
    macd = ema_fast - ema_slow
    signal_line = macd.ewm(span=9, adjust=False).mean()
    hist = macd - signal_line

    score = 0
    reasons = []
    if ema_fast.iloc[-1] > ema_slow.iloc[-1]:
        score += 1
        reasons.append("EMA 12 بالاتر از EMA 26 است")
    else:
        score -= 1
        reasons.append("EMA 12 پایین‌تر از EMA 26 است")
    if hist.iloc[-1] > 0:
        score += 1
        reasons.append("شتاب MACD مثبت است")
    else:
        score -= 1
        reasons.append("شتاب MACD منفی است")
    current_rsi = float(rsi.iloc[-1])
    if 45 <= current_rsi <= 65:
        score += 1
        reasons.append("RSI در محدوده میانه و نسبتاً سالم است")
    elif current_rsi > 70:
        score -= 1
        reasons.append("RSI بالای 70 و احتمال داغ‌شدن حرکت")
    elif current_rsi < 30:
        reasons.append("RSI زیر 30؛ احتمال اشباع فروش، اما نیازمند تأیید")
    direction = "BUY" if score >= 2 else "SELL" if score <= -2 else "HOLD"
    return {
        "signal": direction,
        "score": score,
        "rsi": round(current_rsi, 2),
        "ema_fast": round(float(ema_fast.iloc[-1]), 8),
        "ema_slow": round(float(ema_slow.iloc[-1]), 8),
        "macd_hist": round(float(hist.iloc[-1]), 8),
        "reasons": reasons,
    }
