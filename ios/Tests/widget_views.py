"""Portable contracts for the read-only extension. Xcode checks the actual SwiftUI types."""
from pathlib import Path
import re
import unittest


SOURCE = Path(__file__).resolve().parents[1] / "Widgets" / "SweepWidgets.swift"
SWIFT = SOURCE.read_text() if SOURCE.is_file() else ""


class WidgetPolicy(unittest.TestCase):
    def test_widget_families_and_activity(self):
        self.assertIn(": WidgetBundle", SWIFT)
        for family in ("systemSmall", "systemMedium", "accessoryRectangular",
                       "accessoryCircular", "accessoryInline"):
            self.assertIn("." + family, SWIFT)
        for fragment in ("ActivityConfiguration(for: CubeAttributes.self)", "DynamicIslandExpandedRegion",
                         "compactLeading:", "compactTrailing:", "minimal:", ".containerBackground"):
            self.assertIn(fragment, SWIFT)

    def test_local_snapshot_only(self):
        self.assertIn("CubeSnapshot.read()", SWIFT)
        self.assertLessEqual(set(re.findall(r"^import (\w+)", SWIFT, re.M)),
                             {"SwiftUI", "WidgetKit", "ActivityKit", "Foundation"})
        self.assertNotRegex(SWIFT, r"URLSession|URLRequest|WebKit|https?://|UserDefaults|FileManager|"
                                   r"FloorFrame|Button\(|Link\(|AppIntent|\.rooms\b|\.location\b")
        self.assertIn(".privacySensitive()", SWIFT)

    def test_gallery_does_not_read_private_data(self):
        provider = SWIFT.partition("func placeholder(")[2].partition("func getSnapshot(")[0]
        self.assertIn("CubeSnapshot(", provider)
        self.assertNotIn(".read()", provider)
        self.assertRegex(SWIFT, r"context\.isPreview\s*\?\s*placeholder\(")

    def test_expiry_and_last_report(self):
        self.assertIn("date: snapshot.expires", SWIFT)
        self.assertIn("isStale(at:", SWIFT)
        self.assertIn("context.isStale", SWIFT)
        self.assertIn("snapshot.at", SWIFT)
        self.assertIn("Out of date", SWIFT)
        for field in ("status", "battery", "lastMinutes", "lastRun", "partial"):
            self.assertIn("snapshot." + field, SWIFT)
        self.assertNotRegex(SWIFT, r"\.timer\b|\.relative\b|\.battery\s*\?\?\s*0\b")


if __name__ == "__main__":
    unittest.main()
