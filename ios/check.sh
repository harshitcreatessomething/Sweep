#!/bin/bash
# Compile for the simulator without launching the app or connecting to a service.
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
xcrun swiftc Sweep.swiftpm/FloorFrame.swift Tests/TrackingChecks.swift -o "$work/checks"
"$work/checks"
arch="$(uname -m)"
xcrun --sdk iphonesimulator swiftc -parse-as-library -swift-version 5 \
  -sdk "$(xcrun --sdk iphonesimulator --show-sdk-path)" \
  -target "$arch-apple-ios17.0-simulator" \
  Sweep.swiftpm/FloorFrame.swift Sweep.swiftpm/RoomDirectory.swift Sweep.swiftpm/Sweep.swift -o "$work/Sweep"
test -x "$work/Sweep"
echo 'Linked Sweep for iOS Simulator. App launch skipped.'
