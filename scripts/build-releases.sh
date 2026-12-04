#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "[1/3] Building Flutter Web release bundle..."
(
  cd "$PROJECT_ROOT/flutter_app"
  flutter build web --release --base-href /flutter/
)

echo "[2/3] Building Android release APK..."
(
  cd "$PROJECT_ROOT/flutter_app"
  flutter build apk --release "$@"
)

mkdir -p "$PROJECT_ROOT/releases"
cp "$PROJECT_ROOT/flutter_app/build/app/outputs/flutter-apk/app-release.apk" \
   "$PROJECT_ROOT/releases/preston-onboarding.apk"

echo "[3/3] Uploading newly created APK to Google Drive..."
node "$PROJECT_ROOT/scripts/upload-apk-to-drive.mjs" "$PROJECT_ROOT/releases/preston-onboarding.apk"

echo "Done! Release APK copied to $PROJECT_ROOT/releases/preston-onboarding.apk and synced to Google Drive."
