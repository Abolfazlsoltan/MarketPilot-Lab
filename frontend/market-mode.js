"use strict";
(function (root) {
  const LIVE = "live";
  const PAPER = "paper";
  function normalize(mode) { return mode === PAPER ? PAPER : LIVE; }
  function load(storage, key) {
    try {
      if (!storage || typeof storage.getItem !== "function") return LIVE;
      return normalize(storage.getItem(key));
    } catch (_) { return LIVE; }
  }
  function save(storage, key, mode) {
    try {
      if (!storage || typeof storage.setItem !== "function") return false;
      storage.setItem(key, normalize(mode));
      return true;
    } catch (_) { return false; }
  }
  function canSimulate(mode) { return normalize(mode) === PAPER; }
  const api = { LIVE, PAPER, normalize, load, save, canSimulate };
  root.MarketMode = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
