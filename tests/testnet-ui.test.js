"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("Spot Testnet controls are visible only in the native Android connection area", () => {
  const html = read("frontend/index.html");
  assert.match(html, /id="binanceTestnetTitle"/);
  assert.match(html, /class="android-only exchange-account-panel testnet-panel" data-android-only hidden/);
  assert.match(html, /id="binanceTestnetBalances"/);
  assert.match(html, /id="binanceTestnetConnectDialog"/);
  assert.match(html, /testnet\.binance\.vision/);
  assert.match(html, /ثبت سفارش Limit آزمایشی/);
});

test("native bridge exposes separate Testnet methods without storing credentials in browser code", () => {
  const native = read("frontend/update.native.js");
  assert.match(native, /window\.MarketPilotTestnet = Object\.freeze/);
  for (const method of [
    "hasBinanceTestnetCredentials", "saveBinanceTestnetCredentials",
    "fetchBinanceTestnetAccount", "clearBinanceTestnetCredentials",
    "placeBinanceTestnetLimitOrder", "queryBinanceTestnetOrder",
    "cancelBinanceTestnetOrder"
  ]) assert.ok(native.includes(method), method);
  assert.doesNotMatch(native, /localStorage\.setItem/);
});

test("placing, querying and cancelling Testnet orders use explicit controls", () => {
  const app = read("frontend/app.js");
  assert.match(app, /async function placeBinanceTestnetOrder/);
  assert.match(app, /async function queryBinanceTestnetOrder/);
  assert.match(app, /async function cancelBinanceTestnetOrder/);
  assert.match(app, /confirm\("تأیید ثبت سفارش مجازی در Binance Spot Testnet/);
  assert.match(app, /exchange\.placeLimitOrder\(\{symbol,side,quantity,price\}\)/);
  assert.match(app, /exchange\.queryOrder\(\{symbol,orderId\}\)/);
  assert.match(app, /exchange\.cancelOrder\(\{symbol,orderId\}\)/);
});
