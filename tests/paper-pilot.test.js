"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const pilot = require("../frontend/paper-pilot.js");

function row(symbol, signal, score = 2) {
  return {
    symbol, signal, score, price: 100, stale: false,
    timeframe_scores: { "1h": 2, "4h": 2, "1d": 2 },
    timeframes: {
      "1h": { enough: true }, "4h": { enough: true }, "1d": { enough: true }
    }
  };
}

test("buys the strongest eligible symbol and respects position cap", () => {
  const result = pilot.evaluateCycle({
    rows: [row("BTC/USDT", "BUY", 2), row("ETH/USDT", "BUY", 3)],
    positions: {}, cash: 1000, equity: 1000
  });
  assert.equal(result.actions.length, 2);
  assert.deepEqual(result.actions.map((action) => action.symbol), ["ETH/USDT", "BTC/USDT"]);
  assert.ok(result.actions.every((action) => action.side === "BUY"));
  assert.ok(result.actions.every((action) => action.gross <= 200.01));
});

test("sells an existing position on a fresh sell signal", () => {
  const result = pilot.evaluateCycle({
    rows: [row("BTC/USDT", "SELL", -2)],
    positions: { "BTC/USDT": { amount: 2, avgPrice: 100 } },
    cash: 500, equity: 700
  });
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].side, "SELL");
  assert.equal(result.actions[0].amount, 2);
  assert.ok(result.actions[0].fee > 0);
});

test("never acts on stale, partial, ticker-missing, or incomplete data", () => {
  const stale = { ...row("BTC/USDT", "BUY"), stale: true };
  const partial = { ...row("ETH/USDT", "BUY"), partial: true };
  const missingTicker = { ...row("SOL/USDT", "BUY"), ticker_error: true };
  const incomplete = row("XRP/USDT", "BUY");
  incomplete.timeframes["1d"].enough = false;
  const result = pilot.evaluateCycle({
    rows: [stale, partial, missingTicker, incomplete],
    positions: {}, cash: 1000, equity: 1000
  });
  assert.equal(result.status, "insufficient_data");
  assert.equal(result.actions.length, 0);
});

test("does not buy if data is mixed or buy score is below threshold", () => {
  const mixed = row("BTC/USDT", "BUY", 2);
  mixed.timeframe_scores["1d"] = -1;
  const weak = row("ETH/USDT", "BUY", 1.2);
  const result = pilot.evaluateCycle({
    rows: [mixed, weak], positions: {}, cash: 1000, equity: 1000
  });
  assert.equal(result.actions.length, 0);
  assert.equal(result.status, "no_action");
});

test("keeps a cash reserve and does not create below-minimum orders", () => {
  const result = pilot.evaluateCycle({
    rows: [row("BTC/USDT", "BUY", 2)],
    positions: {}, cash: 12, equity: 100,
    settings: { reservePct: 0.15, maxPositionPct: 0.2, minimumOrderUsdt: 10 }
  });
  assert.equal(result.actions.length, 0);
  assert.match(result.reason, /ذخیرهٔ نقدی|حداقل سفارش/);
});

test("does not open more than the configured number of positions", () => {
  const result = pilot.evaluateCycle({
    rows: [row("SOL/USDT", "BUY", 3)],
    positions: {
      "BTC/USDT": { amount: 1, avgPrice: 100 },
      "ETH/USDT": { amount: 1, avgPrice: 100 },
      "XRP/USDT": { amount: 1, avgPrice: 100 }
    },
    cash: 1000, equity: 1400,
    settings: { maxPositions: 3 }
  });
  assert.equal(result.actions.length, 0);
});
