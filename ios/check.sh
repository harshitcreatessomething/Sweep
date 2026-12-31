#!/bin/bash
# Compile for the simulator without launching the app or connecting to a service.
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
python3 Tests/store_resources.py
python3 Tests/shortcut_policy.py
plutil -lint Sweep.swiftpm/Launch.plist Sweep.swiftpm/PrivacyInfo.xcprivacy
mkdir "$work/catalog"
xcrun --sdk iphonesimulator actool --compile "$work/catalog" \
  --app-icon AppIcon --output-partial-info-plist "$work/assets.plist" \
  --platform iphonesimulator --minimum-deployment-target 17.0 \
  --target-device iphone --target-device ipad Sweep.swiftpm/Assets.xcassets
test -s "$work/catalog/Assets.car"
echo 'Compiled the icon, launch color and mark for iOS Simulator.'
cp Sweep.swiftpm/SweepText.json "$work/"
xcrun swiftc Sweep.swiftpm/SweepLinks.swift Sweep.swiftpm/SweepLanguage.swift Sweep.swiftpm/FloorFrame.swift Tests/TrackingChecks.swift -o "$work/checks"
"$work/checks"
xcrun swiftc -parse-as-library -swift-version 5 Sweep.swiftpm/SweepLanguage.swift Sweep.swiftpm/FloorFrame.swift \
  Sweep.swiftpm/CubeSnapshot.swift Sweep.swiftpm/LiveUpdates.swift Tests/SnapshotChecks.swift -o "$work/snapshot"
"$work/snapshot"
python3 Tests/widget_views.py
xcrun swiftc -parse-as-library -swift-version 5 Sweep.swiftpm/SweepLanguage.swift Sweep.swiftpm/FloorFrame.swift \
  Sweep.swiftpm/Home3D.swift Tests/Home3DChecks.swift -o "$work/home3d"
"$work/home3d"
xcrun swiftc -parse-as-library -swift-version 5 Sweep.swiftpm/RunReplay.swift \
  Tests/ReplayChecks.swift -o "$work/replay"
"$work/replay"
arch="$(uname -m)"
xcrun swiftc -parse-as-library -swift-version 5 -target "$arch-apple-macosx13.0" \
  Sweep.swiftpm/SweepLanguage.swift Sweep.swiftpm/Shortcuts.swift Tests/ShortcutChecks.swift -o "$work/shortcuts"
"$work/shortcuts"
xcrun --sdk iphonesimulator swiftc -parse-as-library -swift-version 5 -warnings-as-errors \
  -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" \
  -target "$arch-apple-ios17.0-simulator" \
  Sweep.swiftpm/SweepLinks.swift Sweep.swiftpm/SweepLanguage.swift Sweep.swiftpm/FloorFrame.swift Sweep.swiftpm/RoomDirectory.swift \
  Sweep.swiftpm/Shortcuts.swift Sweep.swiftpm/Home3D.swift Sweep.swiftpm/RunReplay.swift \
  Sweep.swiftpm/Sweep.swift -o "$work/Sweep"
test -x "$work/Sweep"
echo 'Linked Sweep for iOS Simulator. App launch skipped.'
