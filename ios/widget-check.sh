#!/bin/bash
# Build for a generic simulator. Never install, launch or sign either bundle.
set -euo pipefail
cd "$(dirname "$0")"
python3 Tests/widget_project.py
if [[ "${1:-}" == --check-source ]]; then
  echo "Verified the scheme and capabilities. No simulator build was run."
  exit 0
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
options=(-project Sweep.xcodeproj -configuration Debug -sdk iphonesimulator
  -disableAutomaticPackageResolution -skipPackageUpdates
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO)
xcodebuild "${options[@]}" -scheme Sweep -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$work/build" -quiet build
xcodebuild "${options[@]}" -alltargets -showBuildSettings -json > "$work/settings.json"
app="$work/build/Build/Products/Debug-iphonesimulator/Sweep.app"
python3 Tests/store_resources.py "$app"
python3 Tests/widget_project.py "$app" "$work/settings.json"
