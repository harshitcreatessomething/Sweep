#!/bin/bash
# Build a separate simulator fixture with only the SwiftUI map and synthetic data.
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
device=""
cleanup() {
  if [[ -n "$device" ]]; then
    xcrun simctl shutdown "$device" || true
    xcrun simctl delete "$device" || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT
app="$work/LayoutChecks.app"
mkdir "$app"
{ echo 'import SwiftUI'; sed -n '/^private extension Color/,/^struct Home: View/{ /^struct Home: View/!p; }' Sweep.swiftpm/Sweep.swift; } > "$work/Views.swift"
xcrun --sdk iphonesimulator swiftc -parse-as-library -swift-version 5 \
  -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" -target "$(uname -m)-apple-ios17.0-simulator" \
  Sweep.swiftpm/FloorFrame.swift Sweep.swiftpm/RoomDirectory.swift "$work/Views.swift" Tests/LayoutChecks.swift -o "$app/LayoutChecks"
id=me.sweep.tests.layout
plutil -create xml1 "$app/Info.plist"
for kv in CFBundleIdentifier=$id CFBundleName=LayoutChecks CFBundleExecutable=LayoutChecks CFBundleVersion=1 CFBundlePackageType=APPL MinimumOSVersion=17.0; do
  plutil -insert "${kv%%=*}" -string "${kv#*=}" "$app/Info.plist"
done
plutil -insert UILaunchScreen -json '{}' "$app/Info.plist"
codesign --force --sign - "$app"
runtime="$(xcrun simctl list runtimes available -j | python3 -c 'import json,sys;print(max((r for r in json.load(sys.stdin)["runtimes"] if ".iOS-" in r["identifier"]),key=lambda r:tuple(map(int,r["version"].split("."))))["identifier"])')"
device="$(xcrun simctl create SweepChecks com.apple.CoreSimulator.SimDeviceType.iPhone-16 "$runtime")"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
xcrun simctl launch "$device" "$id"
results="$(xcrun simctl get_app_container "$device" "$id" data)/Documents"
for attempt in {1..60}; do [[ -e "$results/820.txt" ]] && break; sleep 1; done
for w in 320 390 844 820; do cat "$results/$w.txt"; done
awk '$4 < 3600 || $7 < 1800 { exit 1 }' "$results"/*.txt
