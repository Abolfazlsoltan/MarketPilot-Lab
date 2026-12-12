"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const stream = require("../frontend/market-stream.js");

const symbols = ["BTC/USDT", "ETH/USDT", "SOL/USDT"];
const now = 1_800_000_000_000;

function event(overrides = {}) {
  return {
    stream: "btcusdt@ticker",
    data: {
      e: "24hrTicker", E: now, s: "BTCUSDT", c: "42000.5", P: "2.5",
      b: "42000.4", B: "1.25", a: "42000.6", A: "0.75", ...overrides
    }
  };
}

test("builds a combined ticker URL with normalized unique symbols", () => {
  assert.equal(
    stream.buildCombinedTickerUrl(["btc/usdt", "ETH/USDT", "BTC/USDT", "bad symbol"]),
    "wss://stream.binance.com:9443/stream?streams=btcusdt@ticker/ethusdt@ticker"
  );
  assert.equal(stream.buildCombinedTickerUrl([]), null);
});

test("normalizes ticker event prices and quote quantities", () => {
  assert.deepEqual(stream.parseTickerMessage(JSON.stringify(event()), symbols, now), {
    symbol: "BTC/USDT", price: 42000.5, change_24h: 2.5,
    bid: 42000.4, ask: 42000.6, bidQty: 1.25, askQty: 0.75,
    tickerEventTime: now, tickerUpdatedAt: now, tickerSource: "binance-websocket"
  });
});

test("rejects malformed, unknown-symbol, and non-ticker messages", () => {
  assert.equal(stream.parseTickerMessage("{", symbols, now), null);
  assert.equal(stream.parseTickerMessage(event({ s: "UNKNOWNUSDT" }), symbols, now), null);
  assert.equal(stream.parseTickerMessage(event({ e: "trade" }), symbols, now), null);
});

test("rejects stale, future-dated, crossed, and nonpositive quotes", () => {
  assert.equal(stream.parseTickerMessage(event({ E: now - 15001 }), symbols, now), null);
  assert.equal(stream.parseTickerMessage(event({ E: now + 5001 }), symbols, now), null);
  assert.equal(stream.parseTickerMessage(event({ b: "42001", a: "42000" }), symbols, now), null);
  assert.equal(stream.parseTickerMessage(event({ c: "0" }), symbols, now), null);
});

test("applies live prices without replacing stale analysis state", () => {
  const old = {
    symbol: "BTC/USDT", price: 40000, signal: "BUY", stale: true,
    updatedAt: now - 600000, ticker_error: true
  };
  const update = stream.parseTickerMessage(event(), symbols, now);
  const next = stream.applyTicker(old, update);
  assert.equal(next.price, 42000.5);
  assert.equal(next.bid, 42000.4);
  assert.equal(next.ask, 42000.6);
  assert.equal(next.signal, "BUY");
  assert.equal(next.stale, true);
  assert.equal(next.updatedAt, now - 600000);
  assert.equal(next.ticker_error, false);
  assert.equal(stream.isFreshQuote(next, now), true);
  assert.equal(stream.isFreshQuote(next, now + 15001), false);
});

test("does not apply an update to a different row", () => {
  const update = stream.parseTickerMessage(event(), symbols, now);
  assert.equal(stream.applyTicker({ symbol: "ETH/USDT" }, update), null);
});
