import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_encrypted_backup_round_trip_and_wrong_password_rejection():
    script = r"""
const {webcrypto} = require("node:crypto");
globalThis.crypto = webcrypto;
globalThis.btoa = value => Buffer.from(value, "binary").toString("base64");
globalThis.atob = value => Buffer.from(value, "base64").toString("binary");
const security = require("./frontend/market-security.js");
(async () => {
  const original = {app:"MarketPilot Lab", data:{cash:1234, history:[{side:"BUY"}]}};
  const encrypted = await security.encrypt(original, "a-long-test-password");
  const restored = await security.decrypt(encrypted, "a-long-test-password");
  let rejected = false;
  try { await security.decrypt(encrypted, "wrong-password-123"); } catch (_) { rejected = true; }
  process.stdout.write(JSON.stringify({
    format: encrypted.format,
    cipher: encrypted.cipher,
    same: JSON.stringify(restored) === JSON.stringify(original),
    rejected
  }));
})().catch(error => { console.error(error); process.exit(1); });
"""
    result = subprocess.run(["node", "-e", script], cwd=ROOT, text=True, capture_output=True, check=True)
    data = json.loads(result.stdout)
    assert data == {
        "format": "marketpilot-encrypted-backup",
        "cipher": "AES-256-GCM",
        "same": True,
        "rejected": True,
    }
