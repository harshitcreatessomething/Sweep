#!/bin/bash
# Render the production SwiftUI welcome, dashboard, 3D and replay with synthetic data only.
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
cp Sweep.swiftpm/SweepText.json "$app/"
sources=(Sweep.swiftpm/SweepLanguage.swift Sweep.swiftpm/FloorFrame.swift Sweep.swiftpm/RoomDirectory.swift)
if [[ -f Sweep.swiftpm/SweepLinks.swift ]]; then sources+=(Sweep.swiftpm/SweepLinks.swift); fi
# This fixture has no network portal, persisted onboarding state or SwiftUI scene.
# Inject a foreground sample in the same file to keep the app state private.
{
  echo 'import SwiftUI'
  sed -n '/^private extension Color/,/^@main /{ /^@main /!p; }' Sweep.swiftpm/Sweep.swift |
    sed 's/Portal(frame:.*\.id(retry)/Color.clear/; s/@AppStorage("sweep.introSeen")/@State/; s/@AppStorage("sweep.language")/@State/; s/@Environment(\\.scenePhase) private var phase/private let phase = ScenePhase.active/'
  cat <<'SWIFT'
// Home has no portal here. The replay screen receives a synthetic recording directly.
private struct ReplaySource {
    func read(_ run: Int64, version: Int, session: UUID) async -> RunReplay? { nil }
}
extension Home {
    init(sample: FloorFrame?, disconnected: Bool, language: SweepLanguage) {
        _language = State(initialValue: language)
        _introSeen = State(initialValue: sample != nil)
        _frame = State(initialValue: sample)
        _showing = State(initialValue: false)
        _offline = State(initialValue: disconnected)
        _connection = State(initialValue: .ready)
    }
}
SWIFT
} > "$work/Views.swift"
grep -q '^struct Dashboard: View' "$work/Views.swift"
grep -q 'private var welcome: some View' "$work/Views.swift"
grep -q 'connectionBar(language(note))' "$work/Views.swift"
grep -q '\.dynamicTypeSize' "$work/Views.swift"
sources+=(Sweep.swiftpm/Home3D.swift Sweep.swiftpm/RunReplay.swift "$work/Views.swift" Tests/LayoutChecks.swift)
for file in "${sources[@]}"; do test -s "$file"; done
if grep -Eq 'Portal\(|WKWebView|URLRequest|URLSession|import WebKit|preferredColorScheme\(\.light\)' "${sources[@]}"; then
  echo "Keep the fixture offline and let the dashboard follow the system appearance." >&2
  exit 1
fi
if [[ "${1:-}" == --check-source ]]; then
  echo "Verified the offline welcome, dashboard, 3D and replay sources. The simulator did not run."
  exit 0
fi
xcrun --sdk iphonesimulator swiftc -parse-as-library -swift-version 5 \
  -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" -target "$(uname -m)-apple-ios17.0-simulator" \
  "${sources[@]}" -o "$app/LayoutChecks"
id=me.sweep.tests.layout
plutil -create xml1 "$app/Info.plist"
for kv in CFBundleIdentifier=$id CFBundleName=LayoutChecks CFBundleExecutable=LayoutChecks CFBundleVersion=1 CFBundlePackageType=APPL MinimumOSVersion=17.0; do
  plutil -insert "${kv%%=*}" -string "${kv#*=}" "$app/Info.plist"
done
plutil -insert UILaunchScreen -json '{}' "$app/Info.plist"
plutil -insert UIApplicationSceneManifest -json '{"UIApplicationSupportsMultipleScenes":false}' "$app/Info.plist"
codesign --force --sign - "$app"
runtime="$(xcrun simctl list runtimes available -j | python3 -c 'import json,sys;print(max((r for r in json.load(sys.stdin)["runtimes"] if ".iOS-" in r["identifier"]),key=lambda r:tuple(map(int,r["version"].split("."))))["identifier"])')"
device="$(xcrun simctl create SweepChecks com.apple.CoreSimulator.SimDeviceType.iPhone-16 "$runtime")"
xcrun simctl bootstatus "$device" -b
xcrun simctl install "$device" "$app"
xcrun simctl launch "$device" "$id"
results="$(xcrun simctl get_app_container "$device" "$id" data)/Documents/layout.txt"
for attempt in {1..240}; do [[ -s "$results" ]] && break; sleep 1; done
[[ -s "$results" ]] || { echo 'Timed out waiting for the offline renders.' >&2; exit 1; }
cat "$results"
# 48 English cases plus narrow-phone map, 3D and replay in the other five languages.
awk '
  NF != 14 || $4 !~ /^[0-9]+$/ || $7 !~ /^[0-9]+$/ || $10 !~ /^[0-9]+$/ { bad=1 }
  ($13=="map" || $13=="disconnected") && $4 < 3600 { bad=1 }
  $13=="empty" && $4 >= 3600 { bad=1 }
  $13=="welcome" && $7 < 1800 { print "Continue is not visible on launch:", $11, $12 }
  $13 == "home3D" && ($4 < 3600 || $7 < 35 || $10 < 140) { bad=1 }
  $13 == "replay" && ($4 < 1800 || $7 < 1200 || $10 < 35) { bad=1 }
  $13 != "home3D" && $13 != "replay" && ($7 < 1800 || $10 < 1200) { bad=1 }
  { seen[$1,$11,$12,$13,$14]++ }
  END {
    split("320x568 390x844 844x390 820x1180", sizes, " ")
    split("light dark", modes, " ")
    split("map home3D replay", full, " ")
    for (i in sizes) for (j in modes) for (k in full) {
      if (seen[sizes[i],modes[j],"large",full[k],"en"] != 1) bad=1
      if ((i==1 || i==3) && seen[sizes[i],modes[j],"accessibility1",full[k],"en"] != 1) bad=1
    }
    split("welcome empty disconnected", views, " ")
    split("large accessibility1", text, " ")
    for (v in views) for (j in modes) for (t in text)
      if (seen["320x568",modes[j],text[t],views[v],"en"] != 1) bad=1
    split("fr es de hi gu", languages, " ")
    for (i in languages) for (j in modes) for (t in text) for (k in full)
      if (seen["320x568",modes[j],text[t],full[k],languages[i]] != 1) bad=1
    if (bad || NR != 108) exit 1
  }
' "$results"
