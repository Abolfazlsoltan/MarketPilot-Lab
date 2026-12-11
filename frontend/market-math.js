"use strict";
/* Market math shared by the Android build. Keep it in lockstep with app/indicators.py and app/backtest.py. */
(function (root) {
  const TF_MS = { "1h": 3600000, "4h": 14400000, "1d": 86400000 };

  function finite(value) {
    return typeof value === "number" && Number.isFinite(value);
  }

  function cleanCandles(candles) {
    const rows = [];
    if (!Array.isArray(candles)) return rows;
    for (const candle of candles) {
      if (!Array.isArray(candle) || candle.length < 6) continue;
      const ts = Number(candle[0]);
      const open = Number(candle[1]);
      const high = Number(candle[2]);
      const low = Number(candle[3]);
      const close = Number(candle[4]);
      const volume = Number(candle[5]);
      if (![ts, open, high, low, close, volume].every(finite)) continue;
      if (Math.min(open, high, low, close) <= 0 || volume < 0) continue;
      if (high < Math.max(open, close, low) || low > Math.min(open, close, high)) continue;
      rows.push([Math.trunc(ts), open, high, low, close, volume]);
    }
    rows.sort((a, b) => a[0] - b[0]);
    const deduped = [];
    for (const row of rows) {
      if (deduped.length && deduped[deduped.length - 1][0] === row[0]) deduped[deduped.length - 1] = row;
      else deduped.push(row);
    }
    return deduped;
  }

  function splitClosed(candles, timeframe, nowMs) {
    if (!Object.prototype.hasOwnProperty.call(TF_MS, timeframe)) throw new Error("بازه زمانی پشتیبانی نمی‌شود.");
    const cleaned = cleanCandles(candles);
    const now = nowMs == null ? Date.now() : nowMs;
    const duration = TF_MS[timeframe];
    const closed = cleaned.filter((row) => row[0] + duration <= now);
    return { closed, dropped: closed.length !== cleaned.length };
  }

  function ema(values, span) {
    const alpha = 2 / (span + 1);
    const out = [];
    let current = values[0];
    out.push(current);
    for (let i = 1; i < values.length; i++) {
      current = alpha * values[i] + (1 - alpha) * current;
      out.push(current);
    }
    return out;
  }

  function rsi(values, period = 14) {
    if (values.length <= period) return 50;
    const gains = [];
    const losses = [];
    for (let i = 1; i < values.length; i++) {
      const delta = values[i] - values[i - 1];
      gains.push(Math.max(delta, 0));
      losses.push(Math.max(-delta, 0));
    }
    let avgGain = gains.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
    let avgLoss = losses.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
    for (let i = period; i < gains.length; i++) {
      avgGain = (avgGain * (period - 1) + gains[i]) / period;
      avgLoss = (avgLoss * (period - 1) + losses[i]) / period;
    }
    if (avgGain === 0 && avgLoss === 0) return 50;
    if (avgLoss === 0) return 100;
    if (avgGain === 0) return 0;
    return 100 - (100 / (1 + avgGain / avgLoss));
  }

  function atr(candles, period = 14) {
    if (candles.length < period + 1) return null;
    const trueRanges = [];
    for (let i = 1; i < candles.length; i++) {
      const high = candles[i][2];
      const low = candles[i][3];
      const prevClose = candles[i - 1][4];
      trueRanges.push(Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose)));
    }
    let value = trueRanges.slice(0, period).reduce((sum, v) => sum + v, 0) / period;
    for (let i = period; i < trueRanges.length; i++) {
      value = (value * (period - 1) + trueRanges[i]) / period;
    }
    return value;
  }

  function volumeRatio(candles, window = 20) {
    if (candles.length < window + 1) return null;
    const volumes = candles.map((row) => row[5]);
    const baseline = volumes.slice(volumes.length - window - 1, volumes.length - 1);
    const mean = baseline.reduce((sum, v) => sum + v, 0) / window;
    if (!Number.isFinite(mean) || mean <= 0) return null;
    return volumes[volumes.length - 1] / mean;
  }

  function analyzeCandles(candles) {
    const cleaned = cleanCandles(candles);
    if (cleaned.length < 35) {
      return {
        signal: "HOLD",
        score: 0,
        reason: "Not enough candle history",
        reasons: ["تاریخچه کندل بسته‌شده این بازه کافی نیست"],
        enough: false,
        closed_candles: cleaned.length,
      };
    }
    const closes = cleaned.map((row) => row[4]);
    const fast = ema(closes, 12);
    const slow = ema(closes, 26);
    const macdLine = fast.map((value, index) => value - slow[index]);
    const signalLine = ema(macdLine, 9);
    const hist = macdLine[macdLine.length - 1] - signalLine[signalLine.length - 1];
    const currentRsi = rsi(closes);
    const currentAtr = atr(cleaned);
    const currentVolumeRatio = volumeRatio(cleaned);
    let score = 0;
    const reasons = [];
    if (fast[fast.length - 1] > slow[slow.length - 1]) {
      score += 1;
      reasons.push("EMA 12 بالاتر از EMA 26 است");
    } else {
      score -= 1;
      reasons.push("EMA 12 پایین‌تر از EMA 26 است");
    }
    if (hist > 0) {
      score += 1;
      reasons.push("شتاب MACD مثبت است");
    } else {
      score -= 1;
      reasons.push("شتاب MACD منفی است");
    }
    if (currentRsi >= 45 && currentRsi <= 65) {
      score += 1;
      reasons.push("RSI در محدوده میانه و نسبتاً سالم است");
    } else if (currentRsi > 70) {
      score -= 1;
      reasons.push("RSI بالای 70 و احتمال داغ‌شدن حرکت");
    } else if (currentRsi < 30) {
      reasons.push("RSI زیر 30؛ احتمال اشباع فروش، اما نیازمند تأیید");
    }
    if (currentVolumeRatio != null && currentVolumeRatio >= 2) {
      reasons.push("حجم کندل آخر حدود " + Number(currentVolumeRatio.toFixed(1)) + " برابر میانگین ۲۰ کندل قبل است");
    } else if (currentVolumeRatio != null && currentVolumeRatio <= 0.5) {
      reasons.push("حجم کندل آخر کم‌تر از نصف میانگین ۲۰ کندل قبل است");
    }
    return {
      signal: score >= 2 ? "BUY" : score <= -2 ? "SELL" : "HOLD",
      score,
      rsi: Number(currentRsi.toFixed(2)),
      ema_fast: Number(fast[fast.length - 1].toFixed(8)),
      ema_slow: Number(slow[slow.length - 1].toFixed(8)),
      macd: Number(macdLine[macdLine.length - 1].toFixed(8)),
      macd_signal: Number(signalLine[signalLine.length - 1].toFixed(8)),
      macd_hist: Number(hist.toFixed(8)),
      close: Number(closes[closes.length - 1].toFixed(8)),
      atr: currentAtr == null ? null : Number(currentAtr.toFixed(8)),
      atr_pct: currentAtr == null ? null : Number((currentAtr / closes[closes.length - 1] * 100).toFixed(2)),
      volume_ratio_20: currentVolumeRatio == null ? null : Number(currentVolumeRatio.toFixed(2)),
      reasons,
      enough: true,
      closed_candles: cleaned.length,
      last_closed_time: cleaned[cleaned.length - 1][0],
    };
  }

  function emptyTimeframe(count) {
    return {
      signal: "HOLD",
      score: 0,
      reasons: ["تاریخچه کندل بسته‌شده این بازه کافی نیست"],
      enough: false,
      closed_candles: count,
    };
  }

  function combineTimeframes(per) {
    const scores = {};
    for (const timeframe of ["1h", "4h", "1d"]) {
      const item = per[timeframe] || emptyTimeframe(0);
      scores[timeframe] = item.enough ? Number(item.score || 0) : 0;
    }
    const combined = scores["1h"] * 0.25 + scores["4h"] * 0.35 + scores["1d"] * 0.4;
    const higherReady = Boolean(per["4h"] && per["4h"].enough && per["1d"] && per["1d"].enough);
    let signal = "HOLD";
    if (higherReady && combined >= 1.6 && scores["4h"] >= 1 && scores["1d"] >= 1) signal = "BUY";
    else if (higherReady && combined <= -1.6 && scores["4h"] <= -1 && scores["1d"] <= -1) signal = "SELL";
    const reasons = [];
    const labels = { "1h": "یک‌ساعته", "4h": "چهارساعته", "1d": "روزانه" };
    for (const timeframe of ["1h", "4h", "1d"]) {
      const item = per[timeframe] || {};
      if (!item.enough) {
        reasons.push("بازه " + labels[timeframe] + ": داده کافی نیست");
        continue;
      }
      const tone = scores[timeframe] > 0 ? "مثبت" : scores[timeframe] < 0 ? "منفی" : "خنثی";
      reasons.push("بازه " + labels[timeframe] + ": " + tone);
    }
    if (per["1d"] && per["1d"].enough) reasons.push(...(per["1d"].reasons || []).slice(0, 2));
    const alignment = ["1h", "4h", "1d"].filter((timeframe) => scores[timeframe] > 0).length;
    const negative = ["1h", "4h", "1d"].filter((timeframe) => scores[timeframe] < 0).length;
    const confidence = signal !== "HOLD" && (alignment === 3 || negative === 3) ? "high" : signal !== "HOLD" ? "medium" : "low";
    const primary = per["1h"] || {};
    const compact = {};
    for (const timeframe of ["1h", "4h", "1d"]) {
      const item = per[timeframe] || emptyTimeframe(0);
      compact[timeframe] = {
        score: scores[timeframe],
        rsi: item.rsi,
        ema_fast: item.ema_fast,
        ema_slow: item.ema_slow,
        macd_hist: item.macd_hist,
        close: item.close,
        atr_pct: item.atr_pct,
        volume_ratio_20: item.volume_ratio_20,
        closed_candles: item.closed_candles || 0,
        last_closed_time: item.last_closed_time,
        enough: Boolean(item.enough),
        reasons: item.reasons || [],
      };
    }
    return {
      signal,
      score: Number(combined.toFixed(2)),
      rsi: primary.rsi,
      ema_fast: primary.ema_fast,
      ema_slow: primary.ema_slow,
      macd_hist: primary.macd_hist,
      atr_pct: primary.atr_pct,
      volume_ratio_20: primary.volume_ratio_20,
      reasons: reasons.slice(0, 6),
      timeframe_scores: scores,
      timeframes: compact,
      alignment,
      confidence,
    };
  }

  function analyzeSymbol(series, nowMs) {
    const per = {};
    for (const timeframe of ["1h", "4h", "1d"]) {
      const split = splitClosed(series[timeframe] || [], timeframe, nowMs);
      per[timeframe] = split.closed.length < 35 ? emptyTimeframe(split.closed.length) : analyzeCandles(split.closed);
    }
    return combineTimeframes(per);
  }

  function runEmaBacktest(candles, feeRate = 0.001, slippageRate = 0.0005, positionFraction = 0.95, initialBalance = 10000) {
    if (!(initialBalance > 0) || !Number.isFinite(initialBalance)) throw new Error("initial_balance must be positive");
    if (!(feeRate >= 0 && feeRate <= 0.02)) throw new Error("fee_rate must be between 0 and 2%");
    if (!(slippageRate >= 0 && slippageRate <= 0.01)) throw new Error("slippage_rate must be between 0 and 1%");
    if (!(positionFraction >= 0.05 && positionFraction <= 1)) throw new Error("position_fraction must be between 5% and 100%");
    const cleaned = cleanCandles(candles);
    if (cleaned.length < 35) throw new Error("حداقل ۳۵ کندل معتبر برای بک‌تست لازم است.");
    const close = cleaned.map((row) => row[4]);
    const open = cleaned.map((row) => row[1]);
    const fast = ema(close, 12);
    const slow = ema(close, 26);
    let cash = initialBalance;
    let qty = 0;
    let entryCost = 0;
    let entryPrice = 0;
    let entryTime = 0;
    let entryFee = 0;
    let totalFees = 0;
    const trades = [];
    const equityCurve = [{ time: Math.floor(cleaned[0][0] / 1000), equity: Number(initialBalance.toFixed(8)) }];

    function closePosition(execution, time) {
      const gross = qty * execution;
      const exitFee = gross * feeRate;
      const net = gross - exitFee;
      const pnl = net - entryCost;
      cash += net;
      totalFees += exitFee;
      trades.push({
        entry_time: entryTime,
        exit_time: time,
        entry_price: Number(entryPrice.toFixed(8)),
        exit_price: Number(execution.toFixed(8)),
        amount: Number(qty.toFixed(10)),
        pnl: Number(pnl.toFixed(8)),
        pnl_pct: entryCost ? Number(((pnl / entryCost) * 100).toFixed(4)) : 0,
        fees: Number((entryFee + exitFee).toFixed(8)),
      });
      qty = 0;
      entryCost = 0;
      entryPrice = 0;
      entryTime = 0;
      entryFee = 0;
    }

    for (let i = 2; i < cleaned.length; i++) {
      const bull = fast[i - 2] <= slow[i - 2] && fast[i - 1] > slow[i - 1];
      const bear = fast[i - 2] >= slow[i - 2] && fast[i - 1] < slow[i - 1];
      const time = Math.floor(cleaned[i][0] / 1000);
      if (qty === 0 && bull) {
        const execution = open[i] * (1 + slippageRate);
        const allocation = cash * positionFraction;
        qty = allocation / (execution * (1 + feeRate));
        entryCost = qty * execution * (1 + feeRate);
        entryPrice = execution;
        entryTime = time;
        entryFee = qty * execution * feeRate;
        cash -= entryCost;
        totalFees += entryFee;
      } else if (qty > 0 && bear) {
        closePosition(open[i] * (1 - slippageRate), time);
      }
      equityCurve.push({ time, equity: Number((cash + qty * close[i] * (1 - feeRate)).toFixed(8)) });
    }
    if (qty > 0) {
      closePosition(close[close.length - 1] * (1 - slippageRate), Math.floor(cleaned[cleaned.length - 1][0] / 1000));
      equityCurve[equityCurve.length - 1].equity = Number(cash.toFixed(8));
    }
    let peak = initialBalance;
    let maxDrawdown = 0;
    for (const point of equityCurve) {
      peak = Math.max(peak, point.equity);
      if (peak > 0) maxDrawdown = Math.max(maxDrawdown, (peak - point.equity) / peak);
    }
    const winners = trades.filter((trade) => trade.pnl > 0);
    const losers = trades.filter((trade) => trade.pnl < 0);
    const grossProfit = winners.reduce((sum, trade) => sum + trade.pnl, 0);
    const grossLoss = -losers.reduce((sum, trade) => sum + trade.pnl, 0);
    const benchmarkEntry = open[0] * (1 + slippageRate);
    const benchmarkQty = initialBalance / (benchmarkEntry * (1 + feeRate));
    const benchmarkFinal = benchmarkQty * close[close.length - 1] * (1 - slippageRate) * (1 - feeRate);
    return {
      metrics: {
        initial_balance: Number(initialBalance.toFixed(2)),
        final_balance: Number(cash.toFixed(2)),
        net_profit: Number((cash - initialBalance).toFixed(2)),
        total_return_pct: Number(((cash / initialBalance - 1) * 100).toFixed(4)),
        trade_count: trades.length,
        win_rate_pct: trades.length ? Number(((winners.length / trades.length) * 100).toFixed(2)) : 0,
        profit_factor: grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(4)) : null,
        max_drawdown_pct: Number((maxDrawdown * 100).toFixed(4)),
        expectancy: trades.length ? Number((trades.reduce((sum, trade) => sum + trade.pnl, 0) / trades.length).toFixed(4)) : 0,
        gross_profit: Number(grossProfit.toFixed(2)),
        gross_loss: Number(grossLoss.toFixed(2)),
        fees_paid: Number(totalFees.toFixed(2)),
        buy_hold_return_pct: Number(((benchmarkFinal / initialBalance - 1) * 100).toFixed(4)),
      },
      trades: trades.slice(-100),
      equity_curve: equityCurve.slice(-500),
      candles_used: cleaned.length,
    };
  }

  const api = {
    TF_MS,
    cleanCandles,
    splitClosed,
    ema,
    rsi,
    atr,
    volumeRatio,
    analyzeCandles,
    combineTimeframes,
    analyzeSymbol,
    runEmaBacktest,
  };
  root.MarketMath = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
