"use strict";
(function (root) {
  const STORAGE_KEY = "marketpilot.market-cache.v1";
  const VALID_SIGNALS = new Set(["BUY", "SELL", "HOLD"]);

  function getStorage(storage) {
    if (storage) return storage;
    try { return root.localStorage || null; } catch (_) { return null; }
  }

  function isValidRow(row) {
    return Boolean(
      row &&
      typeof row === "object" &&
      typeof row.symbol === "string" &&
      /^[A-Z0-9]{2,12}\/[A-Z0-9]{2,12}$/.test(row.symbol) &&
      !row.error &&
      VALID_SIGNALS.has(row.signal) &&
      row.timeframe_scores &&
      typeof row.timeframe_scores === "object"
    );
  }

  function cleanRows(rows) {
    if (!Array.isArray(rows)) return [];
    return rows.filter(isValidRow).slice(0, 30);
  }

  function load(storage, now) {
    try {
      const store = getStorage(storage);
      if (!store) return null;
      const raw = store.getItem(STORAGE_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw);
      if (!saved || saved.version !== 1 || !Array.isArray(saved.rows)) return null;
      const rows = cleanRows(saved.rows).map((row) => {
        const updatedAt = Number(row.updatedAt);
        return {
          ...row,
          stale: true,
          staleError: "آخرین داده ذخیره‌شده است؛ هنوز اتصال تازه تأیید نشده.",
          updatedAt: Number.isFinite(updatedAt) && updatedAt > 0
            ? updatedAt
            : Number(saved.savedAt) || 0
        };
      });
      if (!rows.length) return null;
      const timestamp = Number(saved.savedAt);
      return {
        rows,
        savedAt: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : (now || Date.now()),
        timeframe: ["1h", "4h", "1d"].includes(saved.timeframe) ? saved.timeframe : "1h",
        source: typeof saved.source === "string" ? saved.source : "unknown"
      };
    } catch (_) {
      return null;
    }
  }

  function merge(previousRows, incomingRows, now) {
    const timestamp = Number.isFinite(Number(now)) ? Number(now) : Date.now();
    const previous = new Map(
      cleanRows(previousRows).map((row) => [row.symbol, row])
    );
    const seen = new Set();
    const output = [];

    for (const row of Array.isArray(incomingRows) ? incomingRows : []) {
      if (!row || typeof row.symbol !== "string" || !row.symbol) continue;
      if (seen.has(row.symbol)) continue;
      seen.add(row.symbol);
      const old = previous.get(row.symbol);

      if (isValidRow(row)) {
        output.push({
          ...row,
          stale: false,
          staleError: null,
          updatedAt: timestamp
        });
      } else if (old) {
        output.push({
          ...old,
          stale: true,
          staleError: String(row.error || "این نماد در این نوبت به‌روزرسانی نشد").slice(0, 160)
        });
      } else {
        output.push({
          symbol: row.symbol,
          error: String(row.error || "داده دریافتی معتبر نیست").slice(0, 160),
          stale: false
        });
      }
    }

    for (const [symbol, old] of previous) {
      if (seen.has(symbol)) continue;
      output.push({
        ...old,
        stale: true,
        staleError: "این نماد در پاسخ تازه دریافت نشد."
      });
    }
    return output;
  }

  function save(rows, timeframe, source, storage, now) {
    try {
      const store = getStorage(storage);
      if (!store) return false;
      const timestamp = Number.isFinite(Number(now)) ? Number(now) : Date.now();
      const valid = cleanRows(rows).map((row) => {
        const copy = { ...row };
        delete copy.stale;
        delete copy.staleError;
        const updatedAt = Number(copy.updatedAt);
        copy.updatedAt = Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : timestamp;
        return copy;
      });
      if (!valid.length) return false;
      const latest = Math.max(...valid.map((row) => Number(row.updatedAt) || 0));
      store.setItem(STORAGE_KEY, JSON.stringify({
        version: 1,
        savedAt: latest || timestamp,
        timeframe: ["1h", "4h", "1d"].includes(timeframe) ? timeframe : "1h",
        source: typeof source === "string" ? source : "unknown",
        rows: valid
      }));
      return true;
    } catch (_) {
      return false;
    }
  }

  const api = { STORAGE_KEY, isValidRow, cleanRows, load, merge, save };
  root.MarketCache = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
