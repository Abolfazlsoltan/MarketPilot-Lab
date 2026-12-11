import hashlib
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "scripts" / "write_update_manifest.py"
SPEC = importlib.util.spec_from_file_location("write_update_manifest", SCRIPT)
write_update_manifest = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(write_update_manifest)


def test_manifest_contains_version_identity_and_apk_checksum(tmp_path, monkeypatch):
    apk = tmp_path / "MarketPilot.apk"
    apk_bytes = b"marketpilot signed apk test bytes"
    apk.write_bytes(apk_bytes)

    monkeypatch.setenv("APP_VERSION_CODE", "100032")
    monkeypatch.setenv("APP_VERSION_NAME", "0.3.32")
    monkeypatch.setenv("APP_RELEASE_NOTES", "Test release")
    monkeypatch.setattr(sys, "argv", [str(SCRIPT), str(apk)])

    write_update_manifest.main()

    manifest = json.loads((tmp_path / "MarketPilot-update.json").read_text(encoding="utf-8"))
    assert manifest["app_id"] == "com.marketpilot.lab"
    assert manifest["version_code"] == 100032
    assert manifest["version_name"] == "0.3.32"
    assert manifest["apk_name"] == "MarketPilot.apk"
    assert manifest["sha256"] == hashlib.sha256(apk_bytes).hexdigest()
    assert manifest["release_notes"] == "Test release"


def test_manifest_rejects_missing_version_variables(tmp_path, monkeypatch):
    apk = tmp_path / "MarketPilot.apk"
    apk.write_bytes(b"apk")
    monkeypatch.delenv("APP_VERSION_CODE", raising=False)
    monkeypatch.delenv("APP_VERSION_NAME", raising=False)
    monkeypatch.setattr(sys, "argv", [str(SCRIPT), str(apk)])

    try:
        write_update_manifest.main()
    except SystemExit as error:
        assert "APP_VERSION_CODE and APP_VERSION_NAME" in str(error)
    else:
        raise AssertionError("Manifest generation must reject missing release versions")


def test_manifest_rejects_non_positive_version_code(tmp_path, monkeypatch):
    apk = tmp_path / "MarketPilot.apk"
    apk.write_bytes(b"apk")
    monkeypatch.setenv("APP_VERSION_CODE", "0")
    monkeypatch.setenv("APP_VERSION_NAME", "0.0.0")
    monkeypatch.setattr(sys, "argv", [str(SCRIPT), str(apk)])

    try:
        write_update_manifest.main()
    except SystemExit as error:
        assert "must be positive" in str(error)
    else:
        raise AssertionError("Manifest generation must reject version code zero")
