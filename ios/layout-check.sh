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
grep -q '^struct Dashboard: View' "$work/Views.swift"
grep -q '\.dynamicTypeSize' "$work/Views.swift"
if grep -Eq 'WKWebView|URLRequest|URLSession|import WebKit|preferredColorScheme\(\.light\)' "$work/Views.swift" Sweep.swiftpm/RoomDirectory.swift Tests/LayoutChecks.swift; then
  echo "Keep the fixture offline and let the dashboard follow the system appearance." >&2
  exit 1
fi
if [[ "${1:-}" == --check-source ]]; then
  echo "Verified the offline dashboard source. The simulator did not run."
  exit 0
fi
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
results="$(xcrun simctl get_app_container "$device" "$id" data)/Documents/layout.txt"
for attempt in {1..60}; do [[ -s "$results" ]] && break; sleep 1; done
[[ -s "$results" ]] || { echo 'Timed out waiting for the dashboard renders.' >&2; exit 1; }
cat "$results"
# Four standard sizes and two accessibility sizes, each in light and dark.
awk '
  NF != 12 || $4 !~ /^[0-9]+$/ || $7 !~ /^[0-9]+$/ || $10 !~ /^[0-9]+$/ { bad=1 }
  $4 < 3600 || $7 < 1800 || $10 < 1200 { bad=1 }
  { seen[$1,$11,$12]++ }
  END {
    split("320x568 390x844 844x390 820x1180", sizes, " ")
    split("light dark", modes, " ")
    for (i in sizes) for (j in modes) {
      if (seen[sizes[i],modes[j],"large"] != 1) bad=1
      if ((i==1 || i==3) && seen[sizes[i],modes[j],"accessibility1"] != 1) bad=1
    }
    if (bad || NR != 12) exit 1
  }
' "$results"
