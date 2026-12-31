"""Check the Siri metadata and the WebKit seam without opening the hosted page."""
from pathlib import Path
import re
import unittest


app = Path(__file__).resolve().parents[1] / "Sweep.swiftpm"


class ShortcutPolicy(unittest.TestCase):
    def test_locked_down_intents(self):
        source = (app / "Shortcuts.swift").read_text()
        intents = re.findall(r"struct (\w+): AppIntent \{(.*?)\n\}", source, re.S)
        self.assertEqual(len(intents), 5)
        for name, body in intents:
            with self.subTest(intent=name):
                self.assertIn("authenticationPolicy: IntentAuthenticationPolicy = .requiresLocalDeviceAuthentication", body)
                self.assertIn("openAppWhenRun = true", body)
                self.assertIn(f"AppShortcut(intent: {name}()", source)
        self.assertNotRegex(source, r"URLSession|UserDefaults|@AppStorage|WKWebView|evaluateJavaScript")

    def test_only_fixed_scripts(self):
        source = (app / "Sweep.swift").read_text().split("private extension Color")[0]
        self.assertEqual(source.count("callAsyncJavaScript("), 3)
        self.assertRegex(source, r'callAsyncJavaScript\(\s*"return await window\.sweepNativeReplay\(run, version\)",'
                                 r'\s*arguments: \["run": NSNumber\(value: run\), "version": version\], in: nil, in: \.page')
        self.assertRegex(source, r'callAsyncJavaScript\(\s*"window\.sweepLanguage\?\.\(code\)",'
                                 r'\s*arguments: \["code": owner.language.rawValue\],\s*in: nil, in: \.page\)')
        self.assertRegex(source, r'callAsyncJavaScript\(\s*"return await window\.sweepShortcut\(action,room\)",'
                                 r'\s*arguments: request\.arguments, in: nil, contentWorld: \.page\)')
        self.assertNotIn("evaluateJavaScript", source)


if __name__ == "__main__":
    unittest.main()
