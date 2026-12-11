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

  function evaluateCycle(input) {
    const config = { ...DEFAULTS, ...(input && input.settings || {}) };
    const rows = Array.isArray(input && input.rows) ? input.rows : [];
    const positions = input && input.positions && typeof input.positions === "object"
      ? input.positions : {};
    const initialCash = Number(input && input.cash);
    const equity = Number(input && input.equity);
    const actions = [];
    const notes = [];

    if (!Number.isFinite(initialCash) || initialCash < 0 ||
        !Number.isFinite(equity) || equity <= 0) {
      return { actions, status: "blocked", reason: "موجودی یا ارزش حساب معتبر نیست.", notes };
    }

    const freshRows = new Map(
      rows.filter(decisionReady).map((row) => [row.symbol, row])
    );
    if (!freshRows.size) {
      return {
        actions,
        status: "insufficient_data",
        reason: "قیمت تازه و دادهٔ کامل سه بازهٔ زمانی برای تصمیم‌گیری موجود نیست.",
        notes: ["دادهٔ ذخیره‌شده، ناقص یا بدون قیمت تازه برای معاملهٔ آزمایشی استفاده نشد."],
      };
    }

    let availableCash = initialCash;
    const sold = new Set();

    // Close only existing paper positions when all timeframes agree on a SELL signal.
    for (const [symbol, position] of Object.entries(positions)) {
      const row = freshRows.get(symbol);
      if (!row || row.signal !== "SELL" || !finitePositive(position && position.amount)) continue;
      const executionPrice = Number(row.price) * (1 - config.slippageRate);
      const amount = Number(position.amount);
      const gross = amount * executionPrice;
      const fee = gross * config.feeRate;
      availableCash += gross - fee;
      sold.add(symbol);
      actions.push({
        side: "SELL",
        symbol,
        amount,
        price: executionPrice,
        gross,
        fee,
        score: Number(row.score || 0),
        reason: "سیگنال نزولی هم‌جهت در داده‌های کامل یک‌ساعته، چهارساعته و روزانه؛ بستن موقعیت مجازی.",
      });
    }

    const remaining = Object.keys(positions).filter((symbol) =>
      !sold.has(symbol) && finitePositive(positions[symbol] && positions[symbol].amount)
    );
    let slots = Math.max(0, Number(config.maxPositions) - remaining.length);
    const held = new Set(remaining);
    const candidates = [...freshRows.values()]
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
      const executionPrice = Number(row.price) * (1 + config.slippageRate);
      const amount = budget / executionPrice;
      const gross = amount * executionPrice;
      const fee = gross * config.feeRate;
      const debit = gross + fee;
      if (!finitePositive(amount) || debit > availableCash + 1e-8) continue;

      availableCash -= debit;
      slots -= 1;
      held.add(row.symbol);
      actions.push({
        side: "BUY",
        symbol: row.symbol,
        amount,
        price: executionPrice,
        gross,
        fee,
        score: Number(row.score),
        reason: "هم‌جهتی مثبتِ چهارساعته و روزانه به‌همراه امتیاز کل واجد شرط؛ خرید آزمایشی با سقف اندازهٔ موقعیت.",
      });
    }

    const reason = actions.length
      ? "تصمیم این نوبت با قواعد ثابت، سقف موقعیت، ذخیرهٔ نقدی، کارمزد و لغزش قیمت محاسبه شد."
      : notes[0] || "در این نوبت شرط ورود یا خروج کامل برقرار نبود؛ هیچ معامله‌ای ثبت نشد.";

    return {
      actions,
      status: actions.length ? "actions" : "no_action",
      reason,
      notes,
      freshSymbols: freshRows.size,
      openPositionsAfter: remaining.length + actions.filter((action) => action.side === "BUY").length,
    };
  }

  root.PaperPilot = { DEFAULTS, decisionReady, evaluateCycle };
  if (typeof module !== "undefined" && module.exports) module.exports = root.PaperPilot;
})(typeof window !== "undefined" ? window : globalThis);
