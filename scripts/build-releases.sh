#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

echo "[1/2] Building Flutter Web release bundle..."
(
  cd "$PROJECT_ROOT/flutter_app"
  flutter build web --release --base-href /flutter/
)

echo "[2/2] Building Android release APK..."
(
  cd "$PROJECT_ROOT/flutter_app"
  flutter build apk --release "$@"
)

mkdir -p "$PROJECT_ROOT/releases"
cp "$PROJECT_ROOT/flutter_app/build/app/outputs/flutter-apk/app-release.apk" \
   "$PROJECT_ROOT/releases/preston-onboarding.apk"

echo "Done! Release APK copied to: $PROJECT_ROOT/releases/preston-onboarding.apk"
