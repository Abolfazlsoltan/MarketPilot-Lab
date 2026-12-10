"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const mode = require("../frontend/market-mode.js");
function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    get(key) { return values.get(key); }
  };
}
test("new installs and unknown values default to read-only live mode", () => {
  const storage = memoryStorage({ mode: "unexpected" });
  assert.equal(mode.load(storage, "missing"), mode.LIVE);
  assert.equal(mode.load(storage, "mode"), mode.LIVE);
  assert.equal(mode.normalize("anything"), mode.LIVE);
});
test("paper mode survives a reload only when explicitly selected", () => {
  const storage = memoryStorage();
  assert.equal(mode.save(storage, "mode", mode.PAPER), true);
  assert.equal(mode.load(storage, "mode"), mode.PAPER);
});
test("only paper mode enables simulated trades", () => {
  assert.equal(mode.canSimulate(mode.PAPER), true);
  assert.equal(mode.canSimulate(mode.LIVE), false);
  assert.equal(mode.canSimulate("real"), false);
});
test("storage errors fail closed without throwing", () => {
  const broken = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); }
  };
  assert.equal(mode.load(broken, "mode"), mode.LIVE);
  assert.equal(mode.save(broken, "mode", mode.PAPER), false);
});
