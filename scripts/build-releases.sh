#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "[1/3] Building Flutter Web release bundle..."
(
  cd "$PROJECT_ROOT/flutter_app"
  flutter build web --release --base-href /flutter/
)

echo "[2/3] Building Android release APK & syncing to Google Drive..."
bash "$PROJECT_ROOT/scripts/build-and-upload-apk.sh" "$@"

echo "[3/3] Done! Release APK written to gitignored $PROJECT_ROOT/releases/preston-onboarding.apk and uploaded to Google Drive."
