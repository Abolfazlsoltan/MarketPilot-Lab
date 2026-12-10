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
