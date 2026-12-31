"""Offline checks for the app package. Pass a built .app to check its resources too."""
import json
from pathlib import Path
import plistlib
import re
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
    def test_shared_languages(self):
        self.assertIn('.copy("SweepText.json")', PACKAGE)
        strings = json.loads((APP / "SweepText.json").read_text())
        keys = {"Offline", "Connecting to Sweep…", "Can’t reach Sweep", "Reconnecting…",
                "Cleaning", "Idle", "Paused", "Charging", "Status unknown", "Status unavailable",
                "Robot reported a fault", "Washing mop", "Returning to dock", "Cube unavailable",
                "Paused job on dock", "Cloud blue", "Warm clay", "Pause replay", "Play replay", "Show flat map",
                "Show 3D home", "Rooms", "Rotate left", "Rotate right", "Fit floor", "Zoom out",
                "Zoom in", "Opening replay…", "Replay", "1 gap in this recording."}
        for filename in ["Sweep.swift", "RoomDirectory.swift", "SweepLanguage.swift", "FloorFrame.swift",
                         "Home3D.swift", "RunReplay.swift"]:
            source = (APP / filename).read_text()
            keys.update(re.findall(r'(?:language\(|self\(|title: |detail: |action: )"([^"]+)"', source))
            for forms in re.findall(r'language\.counted\(\w+, "([^"]+)", "([^"]+)"', source):
                keys.update(forms)
        self.assertIn("Welcome to Sweep", keys)
        self.assertIn("No runs recorded yet.", keys)
        self.assertIn("Close room details", keys)
        self.assertIn("Room edit in progress", keys)
        for key in keys:
            with self.subTest(key=key):
                self.assertIn(key, strings)
                self.assertEqual(len(strings[key]), 5)
                for text in strings[key]:
                    self.assertTrue(text.strip())
                    self.assertEqual(sorted(re.findall(r'\{\d+\}', text)), sorted(re.findall(r'\{\d+\}', key)))

    def test_language_bridge(self):
        source = (APP / "Sweep.swift").read_text()
        self.assertIn('@AppStorage("sweep.language")', source)
        self.assertIn('add(context.coordinator, name: "sweepLanguage")', source)
        self.assertIn('removeScriptMessageHandler(forName: "sweepLanguage")', source)
        self.assertIn('SweepLanguage(rawValue: code)', source)
        self.assertIn('arguments: ["code":', source)
        self.assertNotIn('evaluateJavaScript(', source)
        self.assertIn('language.status(frame.state, label: frame.stateLabel)', source)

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
