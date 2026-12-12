import importlib.util
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("configure_android", ROOT / "scripts" / "configure_android.py")
configure_android = importlib.util.module_from_spec(spec)
spec.loader.exec_module(configure_android)

VARIABLES = """
ext {
    minSdkVersion = 22
    compileSdkVersion = 34
    targetSdkVersion = 34
    androidxCoreVersion = '1.15.0'
}
"""

GRADLE = """
apply plugin: 'com.android.application'

android {
    defaultConfig {
        versionCode 1
        versionName "1.0"
    }
}
"""


def test_align_sdk_versions_matches_capacitor_template_lines():
    updated = configure_android.align_sdk_versions(VARIABLES)
    assert "minSdkVersion = 24" in updated
    assert "compileSdkVersion = 36" in updated
    assert "targetSdkVersion = 36" in updated
    assert "androidxCoreVersion = '1.17.0'" in updated


def test_patch_app_gradle_is_idempotent():
    once = configure_android.patch_app_gradle(GRADLE)
    twice = configure_android.patch_app_gradle(once)
    assert once.count("versionCode marketPilotVersionCode") == 1
    assert once.count("versionName marketPilotVersionName") == 1
    assert once.count("marketPilotRelease {") == 1
    assert twice.count("marketPilotRelease {") == 1


def test_disable_android_backup_is_safe_and_idempotent():
    manifest = """<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application android:label="MarketPilot">
    </application>
</manifest>"""
    updated = configure_android.disable_android_backup(manifest)
    assert 'android:allowBackup="false"' in updated
    assert configure_android.disable_android_backup(updated) == updated


def test_disable_android_backup_overrides_existing_true_setting():
    manifest = '<manifest><application android:allowBackup="true" android:label="MarketPilot"></application></manifest>'
    updated = configure_android.disable_android_backup(manifest)
    assert 'android:allowBackup="false"' in updated
    assert 'android:allowBackup="true"' not in updated


def test_configure_android_backup_excludes_exchange_credentials():
    manifest = '<manifest><application android:label="MarketPilot"></application></manifest>'
    updated = configure_android.configure_android_backup(manifest)
    assert 'android:allowBackup="false"' in updated
    assert 'android:fullBackupContent="@xml/marketpilot_backup_legacy"' in updated
    assert 'android:dataExtractionRules="@xml/marketpilot_data_extraction"' in updated
    assert 'path="marketpilot.binance.secure.v1.xml"' in configure_android.legacy_backup_rules()
    assert 'path="marketpilot.binance.testnet.secure.v1.xml"' in configure_android.legacy_backup_rules()
    modern = configure_android.modern_backup_rules()
    assert '<cloud-backup>' in modern
    assert '<device-transfer>' in modern
    assert modern.count('path="marketpilot.binance.secure.v1.xml"') == 2
    assert modern.count('path="marketpilot.binance.testnet.secure.v1.xml"') == 2
    assert configure_android.configure_android_backup(updated) == updated



def test_configure_auth_deep_link_adds_single_task_callback():
    manifest = """<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <application>
        <activity android:name=".MainActivity" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>"""
    updated = configure_android.configure_auth_deep_link(manifest)
    assert 'android:launchMode="singleTask"' in updated
    assert 'android:scheme="com.marketpilot.lab"' in updated
    assert 'android:host="auth"' in updated
    assert 'android:path="/callback"' in updated
    assert configure_android.configure_auth_deep_link(updated) == updated
