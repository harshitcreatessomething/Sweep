#!/bin/bash
# Produce only the synthetic SwiftUI inputs for the store artwork.
set -euo pipefail
[[ $# == 1 && -n "$1" ]] || { echo "Usage: $0 RAW_DIRECTORY | --check-source" >&2; exit 2; }
if [[ "$1" != --check-source ]]; then
  mkdir -p "$1"
  raw="$(cd "$1" && pwd)"
fi
cd "$(dirname "$0")"
work="$(mktemp -d)"
device=""
discard_device() {
  if [[ -n "$device" ]]; then
    xcrun simctl shutdown "$device" || true
    xcrun simctl delete "$device"
    device=""
  fi
}
trap 'discard_device; rm -rf "$work"' EXIT

# Compile just the display portion of Sweep.swift. Set the same private state
# as tapping 3D, without editing the app or giving it a screenshot mode.
{
  echo 'import SwiftUI'
  sed -n '/^private extension Color/,/^struct Home: View/{ /^struct Home: View/!p; }' Sweep.swiftpm/Sweep.swift
  cat <<'SWIFT'
extension Dashboard {
    init(storeSample: FloorFrame) {
        self.init(frame: storeSample, showing: .constant(false))
        _threeD = State(initialValue: true)
    }
}
SWIFT
} > "$work/Dashboard.swift"
sources=(Sweep.swiftpm/{SweepLanguage,FloorFrame,RoomDirectory,RunReplay,Home3D}.swift
         "$work/Dashboard.swift" Tests/Store3D.swift)
for file in "${sources[@]}"; do test -s "$file"; done
grep -q 'Home3D(frame: frame' "$work/Dashboard.swift"
if grep -Eq 'Portal\(|WKWebView|URLRequest|URLSession|import WebKit|^struct Home:' "${sources[@]}"; then
  echo 'The native store fixture must be offline.' >&2
  exit 1
fi
if [[ "$1" == --check-source ]]; then
  echo 'Checked native store fixture sources only. No simulator ran.'
  exit 0
fi

app="$work/Store3D.app"
mkdir "$app"
cp Sweep.swiftpm/SweepText.json "$app/"
xcrun --sdk iphonesimulator swiftc -parse-as-library -swift-version 5 \
  -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" -target "$(uname -m)-apple-ios17.0-simulator" \
  "${sources[@]}" -o "$app/Store3D"
id=me.sweep.tests.store3d
plist="$app/Info.plist"
plutil -create xml1 "$plist"
for kv in CFBundleIdentifier=$id CFBundleName=Store3D CFBundleExecutable=Store3D CFBundleVersion=1 CFBundlePackageType=APPL MinimumOSVersion=17.0; do
  plutil -insert "${kv%%=*}" -string "${kv#*=}" "$plist"
done
plutil -insert UIDeviceFamily -json '[1,2]' "$plist"
plutil -insert UILaunchScreen -json '{}' "$plist"
plutil -insert UIApplicationSceneManifest -json '{"UIApplicationSupportsMultipleScenes":false}' "$plist"
plutil -insert UISupportedInterfaceOrientations -json '["UIInterfaceOrientationPortrait"]' "$plist"
plutil -insert UIRequiresFullScreen -bool YES "$plist"
codesign --force --sign - "$app"

runtime="$(xcrun simctl list runtimes available -j | python3 -c '
import json,sys
ios = [r for r in json.load(sys.stdin)["runtimes"] if ".iOS-" in r["identifier"]]
print(max(ios, key=lambda r: tuple(map(int,r["version"].split("."))))["identifier"])')"
for family in phone tablet; do
  if [[ "$family" == phone ]]; then
    model="iPhone-16-Pro-Max"
    expected="1320 2868"
  else
    model="iPad-Pro-13-inch-M4"
    expected="2064 2752"
  fi
  # Xcode may offer separate iPad simulators for different RAM capacities.
  type="$(xcrun simctl list devicetypes -j | python3 -c '
import json,sys
types = json.load(sys.stdin)["devicetypes"]
print(next(t["identifier"] for t in types if t["identifier"].split(".")[-1].startswith(sys.argv[1])))' "$model")"
  device="$(xcrun simctl create SweepStore "$type" "$runtime")"
  xcrun simctl bootstatus "$device" -b
  xcrun simctl install "$device" "$app"
  xcrun simctl launch "$device" "$id"
  results="$(xcrun simctl get_app_container "$device" "$id" data)/Documents"
  for attempt in {1..90}; do
    [[ -s "$results/done" || -s "$results/error" ]] && break
    sleep 1
  done
  if [[ -s "$results/error" ]]; then cat "$results/error" >&2; exit 1; fi
  [[ -s "$results/done" ]] || { echo "Timed out capturing $family" >&2; exit 1; }
  for lang in en fr es de hi gu; do
    image="$results/$lang.png"
    size="$(sips -g pixelWidth -g pixelHeight "$image" | awk '/pixelWidth:/ {w=$2} /pixelHeight:/ {print w, $2}')"
    [[ "$size" == "$expected" ]] || { echo "Unexpected $family image size $size" >&2; exit 1; }
    mkdir -p "$raw/$lang/$family"
    cp "$image" "$raw/$lang/$family/3d.png"
  done
  discard_device
done
