"""Check both targets without installing an app, signing or reading any user data."""
import json
from pathlib import Path
import plistlib
import re
import sys
import unittest
import xml.etree.ElementTree as ET


ROOT = Path(__file__).resolve().parents[1]
PROJECT = ROOT / "Sweep.xcodeproj"
CONFIG = ROOT / "Config"
APP = "me.harshitpatel.sweep.preview"
BUILT = Path(sys.argv.pop(1)) if len(sys.argv) > 1 else None
SETTINGS = Path(sys.argv.pop(1)) if len(sys.argv) > 1 else None


def plist(path):
    return plistlib.loads(path.read_bytes())


class WidgetProject(unittest.TestCase):
    def check_info(self, app, extension):
        self.assertIs(app["NSSupportsLiveActivities"], True)
        self.assertEqual(app["UILaunchScreen"], plist(ROOT / "Sweep.swiftpm/Launch.plist")["UILaunchScreen"])
        self.assertEqual(extension["NSExtension"], {"NSExtensionPointIdentifier": "com.apple.widgetkit-extension"})
        self.assertEqual(extension["CFBundleVersion"], app["CFBundleVersion"])
        self.assertEqual(extension["CFBundleShortVersionString"], app["CFBundleShortVersionString"])

    def test_capabilities(self):
        self.check_info(plist(CONFIG / "Sweep-Info.plist"), plist(CONFIG / "Widgets-Info.plist"))
        self.assertEqual(plist(CONFIG / "Sweep.entitlements"),
                         {"com.apple.security.application-groups": ["group." + APP]})

    def test_shared_scheme(self):
        project = (PROJECT / "project.pbxproj").read_text()
        scheme = ET.parse(PROJECT / "xcshareddata/xcschemes/Sweep.xcscheme")
        build = scheme.find("./BuildAction/BuildActionEntries/BuildActionEntry/BuildableReference")
        self.assertEqual(build.get("BuildableName"), "Sweep.app")
        self.assertEqual(build.get("ReferencedContainer"), "container:Sweep.xcodeproj")
        self.assertIn(build.get("BlueprintIdentifier"), project)
        self.assertIn("com.apple.product-type.app-extension", project)
        self.assertIn("SWEEP_WIDGETS", project)
        self.assertNotIn("Package.swift", project)

    def test_app_target_has_every_source(self):
        project = (PROJECT / "project.pbxproj").read_text()
        phase = project.split("D00000000000000000000001 /* Sources */ = {")[1].split("};")[0]
        ids = dict(re.findall(r"(B\w+) /\* [\w.]+ in Sources \*/ = \{isa = PBXBuildFile; fileRef = (F\w+)", project))
        paths = dict(re.findall(r"(F\w+) /\* [\w.]+ \*/ = \{isa = PBXFileReference; [^}]*?path = ([\w.]+);", project))
        listed = [paths[ids[key]] for key in re.findall(r"(B\w+) /\*", phase)]
        shipped = [f.name for f in (ROOT / "Sweep.swiftpm").glob("*.swift") if f.name != "Package.swift"]
        self.assertEqual(sorted(listed), sorted(shipped))

    if BUILT:
        def test_embedded_extension(self):
            widget = BUILT / "PlugIns/SweepWidgets.appex"
            self.check_info(plist(BUILT / "Info.plist"), plist(widget / "Info.plist"))
            for bundle, identifier in ((BUILT, APP), (widget, APP + ".widgets")):
                info = plist(bundle / "Info.plist")
                self.assertEqual(info["CFBundleIdentifier"], identifier)
                self.assertTrue((bundle / info["CFBundleExecutable"]).is_file())
                self.assertEqual(plist(bundle / "PrivacyInfo.xcprivacy"), plist(ROOT / "Sweep.swiftpm/PrivacyInfo.xcprivacy"))

        def test_build_settings(self):
            # Unsigned simulator builds have no signed entitlements to inspect.
            targets = {item["target"]: item["buildSettings"] for item in json.loads(SETTINGS.read_text())}
            for name in ("Sweep", "SweepWidgets"):
                settings = targets[name]
                self.assertEqual(settings["CODE_SIGN_ENTITLEMENTS"], "Config/Sweep.entitlements")
                self.assertEqual(settings["IPHONEOS_DEPLOYMENT_TARGET"], "17.0")
                self.assertEqual("SWEEP_WIDGETS" in settings.get("SWIFT_ACTIVE_COMPILATION_CONDITIONS", "").split(),
                                 name == "Sweep")
            self.assertEqual(targets["SweepWidgets"]["APPLICATION_EXTENSION_API_ONLY"], "YES")


if __name__ == "__main__":
    unittest.main(verbosity=2)
