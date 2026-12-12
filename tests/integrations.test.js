const test = require("node:test");
const assert = require("node:assert/strict");
const integrations = require("../frontend/integrations.js");

test("all provider onboarding destinations are HTTPS and within the allowlist", () => {
  for (const group of integrations.groups) {
    for (const provider of group.providers) {
      assert.equal(integrations.isSafeProviderUrl(provider.url), true, provider.id + " portal");
      assert.equal(integrations.isSafeProviderUrl(provider.docs), true, provider.id + " documentation");
    }
  }
});

test("provider catalog includes exchanges, open banking and payment providers", () => {
  const ids = integrations.groups.map(group => group.id);
  assert.deepEqual(ids, ["exchanges", "banks", "payments"]);
  const providers = integrations.groups.flatMap(group => group.providers).map(provider => provider.id);
  for (const required of ["binance", "coinbase", "kraken", "bitpanda", "truelayer", "gocardless", "paypal", "stripe"]) {
    assert.ok(providers.includes(required), required + " provider");
  }
});

test("provider directory rejects non-HTTPS and lookalike domains", () => {
  assert.equal(integrations.isSafeProviderUrl("http://www.binance.com"), false);
  assert.equal(integrations.isSafeProviderUrl("https://binance.com.attacker.example"), false);
  assert.equal(integrations.isSafeProviderUrl("https://binance.com@attacker.example"), false);
  assert.equal(integrations.isSafeProviderUrl("https://user:pass@binance.com"), false);
});
