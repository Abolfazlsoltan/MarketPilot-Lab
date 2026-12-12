"use strict";
/* Public Binance Spot combined ticker stream helpers; no credentials or private account data. */
(function (root) {
  const BASE_URL = "wss://stream.binance.com:9443/stream?streams=";
  const SYMBOL_PATTERN = /^[A-Z0-9]{2,12}\/[A-Z0-9]{2,12}$/;

  function normalizeSymbols(symbols) {
    const seen = new Set();
    const result = [];
    for (const raw of Array.isArray(symbols) ? symbols : []) {
      const symbol = String(raw || "").trim().toUpperCase();
      if (!SYMBOL_PATTERN.test(symbol) || seen.has(symbol)) continue;
      seen.add(symbol);
      result.push(symbol);
      if (result.length >= 30) break;
    }
    return result;
  }

  function buildCombinedTickerUrl(symbols) {
    const pairs = normalizeSymbols(symbols);
    if (!pairs.length) return null;
    const streams = pairs.map((symbol) => symbol.replace("/", "").toLowerCase() + "@ticker");
    return BASE_URL + streams.join("/");
  }

  function parseTickerMessage(raw, symbols, nowMs, maxAgeMs = 15000) {
    let envelope;
    try {
      envelope = typeof raw === "string" ? JSON.parse(raw) : raw;
    } catch (_) {
      return null;
    }
    if (!envelope || typeof envelope !== "object") return null;
    const data = envelope.data && typeof envelope.data === "object" ? envelope.data : envelope;
    if (!data || (data.e && data.e !== "24hrTicker")) return null;

    const known = normalizeSymbols(symbols);
    const exchangePair = String(data.s || "").trim().toUpperCase();
    const symbol = known.find((item) => item.replace("/", "") === exchangePair);
    if (!symbol) return null;

    const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const eventTime = Number(data.E);
    const age = now - eventTime;
    if (!Number.isFinite(eventTime) || eventTime <= 0 ||
        !Number.isFinite(age) || age < -5000 || age > maxAgeMs) return null;

    const price = Number(data.c);
    const bid = Number(data.b);
    const ask = Number(data.a);
    const change = Number(data.P);
    if (![price, bid, ask, change].every(Number.isFinite) ||
        price <= 0 || bid <= 0 || ask <= 0 || bid > ask) return null;

    const bidQty = Number(data.B);
    const askQty = Number(data.A);
    return {
      symbol,
      price,
      change_24h: change,
      bid,
      ask,
      bidQty: Number.isFinite(bidQty) && bidQty >= 0 ? bidQty : null,
      askQty: Number.isFinite(askQty) && askQty >= 0 ? askQty : null,
      tickerEventTime: eventTime,
      tickerUpdatedAt: now,
      tickerSource: "binance-websocket",
    };
  }

  function applyTicker(row, update) {
    if (!row || typeof row !== "object" || !update || row.symbol !== update.symbol) return null;
    return {
      ...row,
      price: update.price,
      change_24h: update.change_24h,
      bid: update.bid,
      ask: update.ask,
      bidQty: update.bidQty,
      askQty: update.askQty,
      tickerEventTime: update.tickerEventTime,
      tickerUpdatedAt: update.tickerUpdatedAt,
      tickerSource: "binance-websocket",
      ticker_error: false,
    };
  }

  function isFreshQuote(row, nowMs, maxAgeMs = 15000) {
    if (!row || row.tickerSource !== "binance-websocket" || row.ticker_error) return false;
    const now = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    const updatedAt = Number(row.tickerUpdatedAt);
    const age = now - updatedAt;
    return Number.isFinite(age) && age >= -5000 && age <= maxAgeMs &&
      Number.isFinite(Number(row.price)) && Number(row.price) > 0 &&
      Number.isFinite(Number(row.bid)) && Number(row.bid) > 0 &&
      Number.isFinite(Number(row.ask)) && Number(row.ask) > 0 &&
      Number(row.bid) <= Number(row.ask);
  }

  const api = { BASE_URL, normalizeSymbols, buildCombinedTickerUrl, parseTickerMessage, applyTicker, isFreshQuote };
  root.MarketStream = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
