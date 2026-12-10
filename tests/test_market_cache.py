import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def run_node(source):
    result = subprocess.run(
        ["node", "-e", source],
        cwd=ROOT,
        text=True,
        capture_output=True,
        check=True,
    )
    return json.loads(result.stdout)


def test_market_cache_preserves_last_good_data_and_marks_it_stale():
    result = run_node(r"""
const cache = require("./frontend/market-cache.js");
const storage = {
  value: null,
  getItem(key) { return this.value; },
  setItem(key, value) { this.value = value; }
};
const good = {
  symbol: "BTC/USDT",
  price: 50000,
  signal: "BUY",
  score: 2,
  timeframe_scores: {"1h": 2, "4h": 2, "1d": 1}
};
const first = cache.merge([], [good], 1000);
cache.save(first, "1h", "binance-public", storage, 1000);
const restored = cache.load(storage, 2000);
const partial = cache.merge(restored.rows, [
  {symbol: "BTC/USDT", error: "temporary network error"}
], 3000);
const fresh = cache.merge(partial, [{...good, price: 51000}], 4000);
process.stdout.write(JSON.stringify({
  restoredStale: restored.rows[0].stale,
  restoredPrice: restored.rows[0].price,
  partialStale: partial[0].stale,
  partialPrice: partial[0].price,
  freshStale: fresh[0].stale,
  freshPrice: fresh[0].price,
  freshUpdatedAt: fresh[0].updatedAt
}));
""")
    assert result == {
        "restoredStale": True,
        "restoredPrice": 50000,
        "partialStale": True,
        "partialPrice": 50000,
        "freshStale": False,
        "freshPrice": 51000,
        "freshUpdatedAt": 4000,
    }


def test_market_cache_rejects_malformed_storage():
    result = run_node(r"""
const cache = require("./frontend/market-cache.js");
const storage = {getItem() { return "{broken"; }};
process.stdout.write(JSON.stringify({loaded: cache.load(storage)}));
""")
    assert result == {"loaded": None}
