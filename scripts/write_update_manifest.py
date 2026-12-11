from __future__ import annotations

import hashlib
import json
import os
import sys
from pathlib import Path

APP_ID = "com.marketpilot.lab"
APK_NAME = "MarketPilot.apk"


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python scripts/write_update_manifest.py <apk-path>")

    apk = Path(sys.argv[1]).resolve()
    if not apk.is_file():
        raise SystemExit(f"APK not found: {apk}")

    try:
        version_code = int(os.environ["APP_VERSION_CODE"])
        version_name = os.environ["APP_VERSION_NAME"].strip()
    except (KeyError, ValueError):
        raise SystemExit("APP_VERSION_CODE and APP_VERSION_NAME must be set to valid release values.") from None
    if version_code <= 0 or not version_name:
        raise SystemExit("The Android release version must be positive and non-empty.")
    notes = os.environ.get("APP_RELEASE_NOTES", "")

    manifest = {
        "app_id": APP_ID,
        "version_code": version_code,
        "version_name": version_name,
        "apk_name": APK_NAME,
        "sha256": sha256(apk),
        "release_notes": notes[:1200],
    }
    output = apk.parent / "MarketPilot-update.json"
    output.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Created update manifest for {version_name} ({version_code}).")


if __name__ == "__main__":
    main()
