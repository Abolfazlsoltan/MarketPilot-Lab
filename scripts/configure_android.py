from __future__ import annotations

import json
import re
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = json.loads((ROOT / "capacitor.config.json").read_text(encoding="utf-8"))
APP_ID = CONFIG["appId"]
ANDROID = ROOT / "android"
APP = ANDROID / "app"
JAVA_PACKAGE = APP / "src" / "main" / "java" / Path(*APP_ID.split("."))
RES_XML = APP / "src" / "main" / "res" / "xml"


def require_file(path: Path) -> str:
    if not path.exists():
        raise SystemExit(f"Android project file missing: {path.relative_to(ROOT)}")
    return path.read_text(encoding="utf-8")



def align_sdk_versions(variables_gradle: str) -> str:
    if "androidxCoreVersion" in variables_gradle:
        variables_gradle, core_count = re.subn(
            r"(?m)^(\s*androidxCoreVersion\s*=\s*)['\"][^'\"]+['\"](\s*)$",
            r"\g<1>'1.17.0'\g<2>",
            variables_gradle,
            count=1,
        )
        if core_count != 1:
            raise SystemExit("Could not pin androidxCoreVersion to the API-36-compatible 1.17.0 line.")
    for setting, value in (("minSdkVersion", 24), ("compileSdkVersion", 36), ("targetSdkVersion", 36)):
        # Normal f-string. A raw f-string keeps both backslashes and misses the Gradle assignment.
        pattern = re.compile(f"(?m)^(\\s*{setting}\\s*=\\s*)\\d+(\\s*)$")
        variables_gradle, count = pattern.subn(f"\\g<1>{value}\\g<2>", variables_gradle, count=1)
        if count != 1:
            raise SystemExit(f"Could not set Android {setting} to {value}.")
    return variables_gradle


SIGNING_BLOCK = """
// MarketPilot release signing is supplied only through GitHub Actions secrets.
def mpStoreFile = System.getenv('ANDROID_KEYSTORE_PATH')
def mpStorePassword = System.getenv('ANDROID_KEYSTORE_PASSWORD')
def mpKeyAlias = System.getenv('ANDROID_KEY_ALIAS')
def mpKeyPassword = System.getenv('ANDROID_KEY_PASSWORD')
if (mpStoreFile && mpStorePassword && mpKeyAlias && mpKeyPassword) {
    android {
        signingConfigs {
            marketPilotRelease {
                storeFile new File(mpStoreFile)
                storePassword mpStorePassword
                keyAlias mpKeyAlias
                keyPassword mpKeyPassword
            }
        }
        buildTypes {
            release {
                signingConfig signingConfigs.marketPilotRelease
            }
        }
    }
}
"""


def patch_app_gradle(gradle: str) -> str:
    plugin_marker = "apply plugin: 'com.android.application'"
    version_block = """
def marketPilotVersionCode = (System.getenv('APP_VERSION_CODE') ?: '100001').toInteger()
def marketPilotVersionName = System.getenv('APP_VERSION_NAME') ?: '0.3.0'
"""
    if "marketPilotVersionCode" not in gradle:
        if plugin_marker not in gradle:
            raise SystemExit("Could not locate the Android application plugin line.")
        gradle = gradle.replace(plugin_marker, plugin_marker + "\n" + version_block, 1)

    code_pattern = re.compile(r"(?m)^(\s*)versionCode\s+\d+\s*$")
    name_pattern = re.compile(r"(?m)^(\s*)versionName\s+['\"][^'\"]+['\"]\s*$")
    if "versionCode marketPilotVersionCode" not in gradle:
        gradle, code_count = code_pattern.subn(r"\1versionCode marketPilotVersionCode", gradle, count=1)
        if code_count != 1:
            raise SystemExit("Could not safely set Android versionCode in app/build.gradle.")
    if "versionName marketPilotVersionName" not in gradle:
        gradle, name_count = name_pattern.subn(r"\1versionName marketPilotVersionName", gradle, count=1)
        if name_count != 1:
            raise SystemExit("Could not safely set Android versionName in app/build.gradle.")

    if "MarketPilot release signing" not in gradle:
        gradle += "\n" + SIGNING_BLOCK
    return gradle


def disable_android_backup(manifest: str) -> str:
    """Keep local account credentials and WebView data out of Android cloud backups."""
    marker = "<application"
    if marker not in manifest:
        raise SystemExit("Could not locate the Android application manifest element.")
    attribute = re.compile(r"""android:allowBackup\s*=\s*["'][^"']*["']""")
    if attribute.search(manifest):
        updated, count = attribute.subn('android:allowBackup="false"', manifest, count=1)
        if count != 1:
            raise SystemExit("Could not disable Android automatic app backups.")
        return updated
    updated, count = re.subn(
        r"<application\b",
        '<application android:allowBackup="false"',
        manifest,
        count=1,
    )
    if count != 1:
        raise SystemExit("Could not safely disable Android automatic app backups.")
    return updated


def legacy_backup_rules() -> str:
    """Exclude the Binance credential preference file from legacy Android backups."""
    return """<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
    <exclude domain="sharedpref" path="marketpilot.binance.secure.v1.xml" />
    <exclude domain="sharedpref" path="marketpilot.binance.testnet.secure.v1.xml" />
</full-backup-content>
"""


def modern_backup_rules() -> str:
    """Exclude the Binance credential preference file from cloud and device transfer."""
    return """<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="sharedpref" path="marketpilot.binance.secure.v1.xml" />
        <exclude domain="sharedpref" path="marketpilot.binance.testnet.secure.v1.xml" />
    </cloud-backup>
    <device-transfer>
        <exclude domain="sharedpref" path="marketpilot.binance.secure.v1.xml" />
        <exclude domain="sharedpref" path="marketpilot.binance.testnet.secure.v1.xml" />
    </device-transfer>
</data-extraction-rules>
"""


def configure_auth_deep_link(manifest: str) -> str:
    """Register the Supabase OAuth callback URI for the Android application."""
    activity_pattern = re.compile(
        r"""(<activity\b[^>]*android:name=["'][^"']*MainActivity["'][^>]*>)(.*?)(</activity>)""",
        re.DOTALL,
    )
    match = activity_pattern.search(manifest)
    if not match:
        raise SystemExit("Could not locate the Android MainActivity for the OAuth callback.")

    opening, body, closing = match.groups()
    if "android:launchMode=" not in opening:
        opening = opening[:-1] + ' android:launchMode="singleTask">'
    marker = 'android:scheme="com.marketpilot.lab"'
    if marker not in body:
        body += """
        <intent-filter>
            <action android:name="android.intent.action.VIEW" />
            <category android:name="android.intent.category.DEFAULT" />
            <category android:name="android.intent.category.BROWSABLE" />
            <data
                android:scheme="com.marketpilot.lab"
                android:host="auth"
                android:path="/callback" />
        </intent-filter>
"""
    return manifest[:match.start()] + opening + body + closing + manifest[match.end():]


def configure_android_backup(manifest: str) -> str:
    """Disable automatic backup and exclude private exchange credentials on all backup paths."""
    updated = disable_android_backup(manifest)
    if 'android:fullBackupContent=' not in updated:
        updated = updated.replace(
            'android:allowBackup="false"',
            'android:allowBackup="false" android:fullBackupContent="@xml/marketpilot_backup_legacy"',
            1,
        )
    if 'android:dataExtractionRules=' not in updated:
        updated = updated.replace(
            'android:allowBackup="false"',
            'android:allowBackup="false" android:dataExtractionRules="@xml/marketpilot_data_extraction"',
            1,
        )
    return updated


def main() -> None:
    if not ANDROID.exists():
        raise SystemExit("Android project not found. Run npx cap add android first.")

    JAVA_PACKAGE.mkdir(parents=True, exist_ok=True)
    RES_XML.mkdir(parents=True, exist_ok=True)

    plugin_source = ROOT / "native" / "android" / "MarketPilotUpdaterPlugin.java"
    shutil.copy2(plugin_source, JAVA_PACKAGE / "MarketPilotUpdaterPlugin.java")

    main_activity = JAVA_PACKAGE / "MainActivity.java"
    main_activity.write_text(
        f"""package {APP_ID};

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {{
    @Override
    public void onCreate(Bundle savedInstanceState) {{
        registerPlugin(MarketPilotUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
    }}
}}
""",
        encoding="utf-8",
    )


    manifest_path = APP / "src" / "main" / "AndroidManifest.xml"
    manifest = require_file(manifest_path)
    manifest = configure_android_backup(manifest)
    manifest = configure_auth_deep_link(manifest)
    for permission in (
        "android.permission.INTERNET",
        "android.permission.REQUEST_INSTALL_PACKAGES",
    ):
        if permission not in manifest:
            manifest = manifest.replace(
                "<application",
                f'    <uses-permission android:name="{permission}" />\n\n    <application',
                1,
            )

    if "androidx.core.content.FileProvider" not in manifest:
        provider = """
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="@@APPID@@.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>
""".replace("@@APPID@@", chr(36) + "{applicationId}")
        manifest = manifest.replace("</application>", provider + "\n    </application>", 1)

    if "@xml/file_paths" not in manifest:
        raise SystemExit("FileProvider is present but its @xml/file_paths configuration is missing.")

    manifest_path.write_text(manifest, encoding="utf-8")
    (RES_XML / "marketpilot_backup_legacy.xml").write_text(
        legacy_backup_rules(), encoding="utf-8"
    )
    (RES_XML / "marketpilot_data_extraction.xml").write_text(
        modern_backup_rules(), encoding="utf-8"
    )

    (RES_XML / "file_paths.xml").write_text(
        """<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <cache-path name="marketpilot_updates" path="marketpilot-updates/" />
</paths>
""",
        encoding="utf-8",
    )

    variables_path = ANDROID / "variables.gradle"
    # Capacitor 8 supports API 24+ and targets API 36.
    variables_path.write_text(align_sdk_versions(require_file(variables_path)), encoding="utf-8")

    gradle_path = APP / "build.gradle"
    gradle_path.write_text(patch_app_gradle(require_file(gradle_path)), encoding="utf-8")

    print("Configured the native updater, Android backup exclusions, app version and optional release signing.")


if __name__ == "__main__":
    main()
