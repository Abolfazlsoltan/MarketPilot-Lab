"use strict";
/* Local, deterministic paper-portfolio decision engine. No network, keys, or live orders. */
(function (root) {
  const DEFAULTS = Object.freeze({
    feeRate: 0.001,
    slippageRate: 0.0005,
    minimumOrderUsdt: 10,
    reservePct: 0.15,
    maxPositionPct: 0.20,
    maxPositions: 3,
    minimumBuyScore: 1.6,
    stopLossPct: 0.03,
    takeProfitPct: 0.06,
  });

  function finitePositive(value) {
    return Number.isFinite(Number(value)) && Number(value) > 0;
  }

  function decisionReady(row) {
    if (!row || row.error || row.stale || row.partial || row.ticker_error) return false;
    if (!finitePositive(row.price) || row.signal === "HOLD") return false;
    const timeframes = row.timeframes || {};
    return ["1h", "4h", "1d"].every((tf) => timeframes[tf] && timeframes[tf].enough === true);
  }

  function freshExecutionPrice(row, nowMs = Date.now()) {
    if (!row || row.ticker_error || !finitePositive(row.price)) return false;
    if (row.tickerSource === "binance-websocket") {
      const age = Number(nowMs) - Number(row.tickerUpdatedAt);
      return Number.isFinite(age) && age >= -5000 && age <= 15000 &&
        finitePositive(row.bid) && finitePositive(row.ask) &&
        Number(row.bid) <= Number(row.ask);
    }
    return !row.error && !row.stale;
  }

  function executionReferencePrice(row, side, nowMs = Date.now()) {
    const quote = Number(side === "BUY" ? row && row.ask : row && row.bid);
    if (row && row.tickerSource === "binance-websocket") {
      return freshExecutionPrice(row, nowMs) && finitePositive(quote) ? quote : NaN;
    }
    return Number(row && row.price);
  }

  function evaluateCycle(input) {
    const config = { ...DEFAULTS, ...(input && input.settings || {}) };
    const stopLossPct = Number.isFinite(Number(config.stopLossPct)) &&
      Number(config.stopLossPct) >= 0 && Number(config.stopLossPct) <= 0.20
      ? Number(config.stopLossPct) : 0;
    const takeProfitPct = Number.isFinite(Number(config.takeProfitPct)) &&
      Number(config.takeProfitPct) >= 0 && Number(config.takeProfitPct) <= 0.50
      ? Number(config.takeProfitPct) : 0;
    const rows = Array.isArray(input && input.rows) ? input.rows : [];
    const positions = input && input.positions && typeof input.positions === "object" ? input.positions : {};
    const initialCash = Number(input && input.cash);
    const equity = Number(input && input.equity);
    const actions = [];
    const notes = [];

    if (!Number.isFinite(initialCash) || initialCash < 0 || !Number.isFinite(equity) || equity <= 0) {
      return { actions, status: "blocked", reason: "موجودی یا ارزش حساب معتبر نیست.", notes };
    }

    const freshPriceRows = new Map(rows.filter((row) => freshExecutionPrice(row)).map((row) => [row.symbol, row]));
    const freshRows = new Map(rows.filter(decisionReady).map((row) => [row.symbol, row]));
    const hasOpenPositionQuote = Object.keys(positions).some((symbol) =>
      freshPriceRows.has(symbol) &&
      finitePositive(positions[symbol] && positions[symbol].amount) &&
      finitePositive(positions[symbol] && positions[symbol].avgPrice)
    );
    if (!freshRows.size && !hasOpenPositionQuote) {
      return {
        actions,
        status: "insufficient_data",
        reason: "برای ورود، دادهٔ کامل سه بازه لازم است؛ برای کنترل حد ضرر و حد سود نیز قیمت تازهٔ همان دارایی لازم است.",
        notes: ["دادهٔ ذخیره‌شده یا قیمتِ بدون تأیید تازه برای معامله استفاده نشد."],
      };
    }

    let availableCash = initialCash;
    const sold = new Set();

    // Protective exits use a fresh ticker quote even when one indicator timeframe is incomplete.
    // They are evaluated only while the local paper manager is running; they are not exchange-side orders.
    for (const [symbol, position] of Object.entries(positions)) {
      const row = freshPriceRows.get(symbol);
      if (!row || !finitePositive(position && position.amount) || !finitePositive(position && position.avgPrice)) continue;

      const amount = Number(position.amount);
      const costBasis = Number(position.avgPrice);
      const observedPrice = executionReferencePrice(row, "SELL");
      let exitReason = "";
      let reason = "";

      if (stopLossPct > 0 && observedPrice <= costBasis * (1 - stopLossPct)) {
        exitReason = "stop_loss";
        reason = "حد ضرر فعال شد؛ قیمت تازهٔ بازار به آستانهٔ افت تعیین‌شده نسبت به بهای تمام‌شده رسید.";
      } else if (takeProfitPct > 0 && observedPrice >= costBasis * (1 + takeProfitPct)) {
        exitReason = "take_profit";
        reason = "هدف سود فعال شد؛ قیمت تازهٔ بازار به آستانهٔ سود تعیین‌شده نسبت به بهای تمام‌شده رسید.";
      } else {
        const analysisRow = freshRows.get(symbol);
        if (analysisRow && analysisRow.signal === "SELL") {
          exitReason = "signal";
          reason = "سیگنال نزولی هم‌جهت در داده‌های کامل یک‌ساعته، چهارساعته و روزانه؛ بستن موقعیت مجازی.";
        }
      }

      if (!exitReason) continue;
      const executionPrice = observedPrice * (1 - config.slippageRate);
      const gross = amount * executionPrice;
      const fee = gross * config.feeRate;
      availableCash += gross - fee;
      sold.add(symbol);
      actions.push({
        side: "SELL", symbol, amount, price: executionPrice, gross, fee,
        score: Number(row.score || 0), exitReason, reason,
      });
    }

    const remaining = Object.keys(positions).filter((symbol) =>
      !sold.has(symbol) && finitePositive(positions[symbol] && positions[symbol].amount)
    );
    let slots = Math.max(0, Number(config.maxPositions) - remaining.length);
    const held = new Set(remaining);
    const candidates = (input && input.allowEntries === false ? [] : [...freshRows.values()])
      .filter((row) =>
        row.signal === "BUY" &&
        Number(row.score) >= config.minimumBuyScore &&
        Number(row.timeframe_scores && row.timeframe_scores["4h"]) >= 1 &&
        Number(row.timeframe_scores && row.timeframe_scores["1d"]) >= 1 &&
        !held.has(row.symbol) &&
        !sold.has(row.symbol)
      )
      .sort((a, b) => Number(b.score) - Number(a.score));

    for (const row of candidates) {
      if (slots <= 0) break;
      const reserve = equity * config.reservePct;
      const spendable = Math.max(0, availableCash - reserve);
      const budget = Math.min(equity * config.maxPositionPct, spendable / (1 + config.feeRate));
      if (budget + 1e-8 < config.minimumOrderUsdt) {
        notes.push("موجودی آزاد پس از نگه‌داشتن ذخیرهٔ نقدی برای حداقل سفارش کافی نیست.");
        break;
      }
      const executionPrice = executionReferencePrice(row, "BUY") * (1 + config.slippageRate);
      const amount = budget / executionPrice;
      const gross = amount * executionPrice;
      const fee = gross * config.feeRate;
      const debit = gross + fee;
      if (!finitePositive(amount) || debit > availableCash + 1e-8) continue;

      availableCash -= debit;
      slots -= 1;
      held.add(row.symbol);
      actions.push({
        side: "BUY", symbol: row.symbol, amount, price: executionPrice, gross, fee,
        score: Number(row.score),
        reason: "هم‌جهتی مثبتِ چهارساعته و روزانه به‌همراه امتیاز کل واجد شرط؛ خرید آزمایشی با سقف اندازهٔ موقعیت.",
      });
    }

    const reason = actions.length
      ? "تصمیم این نوبت با قواعد ثابت، سقف موقعیت، ذخیرهٔ نقدی، حدهای خروج، کارمزد و لغزش قیمت محاسبه شد."
      : notes[0] || "در این نوبت شرط ورود یا خروج کامل برقرار نبود؛ هیچ معامله‌ای ثبت نشد.";

    return {
      actions, status: actions.length ? "actions" : "no_action", reason, notes,
      freshSymbols: freshRows.size, freshPriceSymbols: freshPriceRows.size,
      openPositionsAfter: remaining.length + actions.filter((action) => action.side === "BUY").length,
    };
  }
  root.PaperPilot = { DEFAULTS, decisionReady, freshExecutionPrice, executionReferencePrice, evaluateCycle };
  if (typeof module !== "undefined" && module.exports) module.exports = root.PaperPilot;
})(typeof window !== "undefined" ? window : globalThis);
