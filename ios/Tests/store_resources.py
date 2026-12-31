"""Offline checks for the app package. Pass a built .app to check its resources too."""
import json
from pathlib import Path
import plistlib
import struct
import sys
import unittest
import xml.etree.ElementTree as ET


APP = Path(__file__).resolve().parents[1] / "Sweep.swiftpm"
ASSETS = APP / "Assets.xcassets"
PACKAGE = (APP / "Package.swift").read_text()
BUILT = Path(sys.argv.pop(1)) if len(sys.argv) > 1 else None


def asset(name):
    return json.loads((ASSETS / name / "Contents.json").read_text())


def plist(path):
    return plistlib.loads(path.read_bytes())


class StoreResources(unittest.TestCase):
    def test_icon(self):
        self.assertIn('appIcon: .asset("AppIcon")', PACKAGE)
        self.assertIn('.process("Assets.xcassets")', PACKAGE)
        entry, = asset("AppIcon.appiconset")["images"]
        self.assertEqual((entry["idiom"], entry["platform"], entry["size"]), ("universal", "ios", "1024x1024"))
        data = (ASSETS / "AppIcon.appiconset" / entry["filename"]).read_bytes()
        self.assertEqual(data[:8], b"\x89PNG\r\n\x1a\n")
        self.assertEqual(struct.unpack(">IIBB", data[16:26]), (1024, 1024, 8, 2))  # RGB, no alpha
        self.assertNotIn(b"tRNS", data)

    def test_launch(self):
        self.assertIn('additionalInfoPlistContentFilePath: "Launch.plist"', PACKAGE)
        launch = plist(APP / "Launch.plist")["UILaunchScreen"]
        color, = asset(launch["UIColorName"] + ".colorset")["colors"]
        self.assertEqual(color["idiom"], "universal")
        self.assertEqual(color["color"]["components"]["alpha"], "1.000")
        name = launch["UIImageName"] + ".imageset"
        image, = asset(name)["images"]
        self.assertEqual(image["idiom"], "universal")
        svg = ET.parse(ASSETS / name / image["filename"])
        self.assertIsNotNone(svg.find("{http://www.w3.org/2000/svg}path"))

    def test_privacy(self):
        self.assertIn('.copy("PrivacyInfo.xcprivacy")', PACKAGE)
        privacy = plist(APP / "PrivacyInfo.xcprivacy")
        self.assertIs(privacy["NSPrivacyTracking"], False)
        self.assertFalse(privacy.get("NSPrivacyTrackingDomains"))
        self.assertIn("@AppStorage", (APP / "Sweep.swift").read_text())
        self.assertIn({"NSPrivacyAccessedAPIType": "NSPrivacyAccessedAPICategoryUserDefaults",
                       "NSPrivacyAccessedAPITypeReasons": ["CA92.1"]}, privacy["NSPrivacyAccessedAPITypes"])
        rows = privacy["NSPrivacyCollectedDataTypes"]
        categories = {"NSPrivacyCollectedDataType" + key for key in
                      ("EmailAddress", "UserID", "DeviceID", "EnvironmentScanning",
                       "OtherUserContent", "OtherUsageData", "OtherDataTypes")}
        self.assertEqual({r["NSPrivacyCollectedDataType"] for r in rows}, categories)
        for row in rows:
            self.assertIs(row["NSPrivacyCollectedDataTypeLinked"], True)
            self.assertIs(row["NSPrivacyCollectedDataTypeTracking"], False)
            self.assertEqual(row["NSPrivacyCollectedDataTypePurposes"],
                             ["NSPrivacyCollectedDataTypePurposeAppFunctionality"])

    if BUILT:
        def test_built_app(self):
            info = plist(BUILT / "Info.plist")
            self.assertEqual(info["UILaunchScreen"], plist(APP / "Launch.plist")["UILaunchScreen"])
            self.assertEqual(info["CFBundleIcons"]["CFBundlePrimaryIcon"]["CFBundleIconName"], "AppIcon")
            self.assertTrue((BUILT / "Assets.car").is_file())
            self.assertEqual(plist(BUILT / "PrivacyInfo.xcprivacy"), plist(APP / "PrivacyInfo.xcprivacy"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
