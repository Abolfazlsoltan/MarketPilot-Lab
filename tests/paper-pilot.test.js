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


test("stop loss closes an existing position from a fresh price even when an indicator timeframe is partial", () => {
  const partialQuote = { ...row("BTC/USDT", "HOLD"), price: 96, partial: true };
  partialQuote.timeframes["1d"].enough = false;
  const result = pilot.evaluateCycle({
    rows: [partialQuote],
    positions: { "BTC/USDT": { amount: 2, avgPrice: 100 } },
    cash: 500, equity: 692,
    settings: { stopLossPct: 0.03, takeProfitPct: 0.06 }
  });
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].side, "SELL");
  assert.equal(result.actions[0].exitReason, "stop_loss");
  assert.ok(result.actions[0].price < 96);
  assert.ok(result.actions[0].fee > 0);
});

test("take profit closes an existing position after simulated exit costs", () => {
  const result = pilot.evaluateCycle({
    rows: [{ ...row("ETH/USDT", "HOLD"), price: 107 }],
    positions: { "ETH/USDT": { amount: 3, avgPrice: 100 } },
    cash: 100, equity: 421,
    settings: { stopLossPct: 0.03, takeProfitPct: 0.06 }
  });
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].exitReason, "take_profit");
  assert.equal(result.actions[0].side, "SELL");
  assert.ok(result.actions[0].price < 107);
});

test("does not place a replacement buy after a protective exit of the same symbol", () => {
  const result = pilot.evaluateCycle({
    rows: [{ ...row("BTC/USDT", "BUY", 3), price: 96 }],
    positions: { "BTC/USDT": { amount: 1, avgPrice: 100 } },
    cash: 500, equity: 596,
    settings: { stopLossPct: 0.03, takeProfitPct: 0.06 }
  });
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].side, "SELL");
  assert.equal(result.actions[0].exitReason, "stop_loss");
});

test("disabled protective levels do not exit a position by price alone", () => {
  const result = pilot.evaluateCycle({
    rows: [{ ...row("BTC/USDT", "HOLD"), price: 70 }],
    positions: { "BTC/USDT": { amount: 1, avgPrice: 100 } },
    cash: 500, equity: 570,
    settings: { stopLossPct: 0, takeProfitPct: 0 }
  });
  assert.equal(result.actions.length, 0);
  assert.equal(result.status, "no_action");
});

test("does not use stale prices for protective exits", () => {
  const result = pilot.evaluateCycle({
    rows: [{ ...row("BTC/USDT", "HOLD"), price: 70, stale: true }],
    positions: { "BTC/USDT": { amount: 1, avgPrice: 100 } },
    cash: 500, equity: 570,
    settings: { stopLossPct: 0.03, takeProfitPct: 0.06 }
  });
  assert.equal(result.actions.length, 0);
  assert.equal(result.status, "insufficient_data");
});


test("automatic BUY uses the best ask and SELL uses the best bid before slippage", () => {
  const now = Date.now();
  const buyRow = { ...row("ETH/USDT", "BUY", 3), bid: 100, ask: 101, tickerSource: "binance-websocket", tickerUpdatedAt: now };
  const buy = pilot.evaluateCycle({
    rows: [buyRow], positions: {}, cash: 1000, equity: 1000,
    settings: { maxPositionPct: 0.2, reservePct: 0.1, slippageRate: 0.0005 }
  });
  assert.equal(buy.actions.length, 1);
  assert.ok(buy.actions[0].price > 101);

  const sellRow = { ...row("BTC/USDT", "SELL", -2), bid: 99, ask: 100, tickerSource: "binance-websocket", tickerUpdatedAt: now };
  const sell = pilot.evaluateCycle({
    rows: [sellRow], positions: { "BTC/USDT": { amount: 1, avgPrice: 100 } },
    cash: 500, equity: 600, settings: { slippageRate: 0.0005 }
  });
  assert.equal(sell.actions.length, 1);
  assert.ok(sell.actions[0].price < 99);
});

test("protective exits accept a fresh WebSocket quote while indicator data remains stale", () => {
  const now = Date.now();
  const staleAnalysis = {
    ...row("BTC/USDT", "HOLD"),
    price: 99,
    bid: 96,
    ask: 96.1,
    stale: true,
    tickerSource: "binance-websocket",
    tickerUpdatedAt: now
  };
  const result = pilot.evaluateCycle({
    rows: [staleAnalysis],
    positions: { "BTC/USDT": { amount: 1, avgPrice: 100 } },
    cash: 500, equity: 596,
    settings: { stopLossPct: 0.03, takeProfitPct: 0.06, slippageRate: 0.0005 }
  });
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].exitReason, "stop_loss");
  assert.ok(result.actions[0].price < 96);
});

test("protective exits reject expired WebSocket quotes even if the cached row is not marked stale", () => {
  const now = Date.now();
  const oldQuote = {
    ...row("BTC/USDT", "HOLD"),
    bid: 90,
    ask: 91,
    tickerSource: "binance-websocket",
    tickerUpdatedAt: now - 16000
  };
  const result = pilot.evaluateCycle({
    rows: [oldQuote],
    positions: { "BTC/USDT": { amount: 1, avgPrice: 100 } },
    cash: 500, equity: 590,
    settings: { stopLossPct: 0.03, takeProfitPct: 0.06 }
  });
  assert.equal(result.actions.length, 0);
  assert.equal(result.status, "insufficient_data");
});


test("refuses a new automatic buy when the WebSocket quote has expired", () => {
  const now = Date.now();
  const expired = {
    ...row("BTC/USDT", "BUY", 3),
    bid: 119,
    ask: 120,
    tickerSource: "binance-websocket",
    tickerUpdatedAt: now - 16000
  };
  const result = pilot.evaluateCycle({
    rows: [expired], positions: {}, cash: 1000, equity: 1000
  });
  assert.equal(result.actions.length, 0);
  assert.equal(result.status, "no_action");
  assert.ok(Number.isNaN(pilot.executionReferencePrice(expired, "BUY", now)));
});

test("allowEntries false permits protective exits but blocks new positions for the same cycle", () => {
  const now = Date.now();
  const result = pilot.evaluateCycle({
    rows: [
      {
        ...row("BTC/USDT", "HOLD"),
        price: 96, bid: 95.9, ask: 96.1, stale: true,
        tickerSource: "binance-websocket", tickerUpdatedAt: now
      },
      {
        ...row("ETH/USDT", "BUY", 4),
        price: 200, bid: 199.9, ask: 200.1,
        tickerSource: "binance-websocket", tickerUpdatedAt: now
      }
    ],
    positions: { "BTC/USDT": { amount: 1, avgPrice: 100 } },
    cash: 500, equity: 696,
    allowEntries: false,
    settings: { stopLossPct: 0.03, takeProfitPct: 0.06, slippageRate: 0.0005 }
  });
  assert.equal(result.actions.length, 1);
  assert.equal(result.actions[0].side, "SELL");
  assert.equal(result.actions[0].exitReason, "stop_loss");
});
