#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

DART_DEFINE_ARGS=()
TMP_ENV_JSON=""
cleanup() {
  if [[ -n "$TMP_ENV_JSON" && -f "$TMP_ENV_JSON" ]]; then
    rm -f "$TMP_ENV_JSON"
  fi
}
trap cleanup EXIT

if [[ -f "$PROJECT_ROOT/.env" ]]; then
  TMP_ENV_JSON="$(mktemp /tmp/pag_dart_defines_XXXXXX.json)"
  chmod 600 "$TMP_ENV_JSON"
  node -e '
    import fs from "node:fs";
    const allowed = new Set([
      "API_BASE_URL",
      "INITIAL_ADMIN_NAME",
      "INITIAL_ADMIN_EMAIL",
      "INITIAL_ADMIN_EMPLOYEE_NUMBER",
      "INITIAL_ADMIN_PHONE",
      "INITIAL_ADMIN_PASSWORD",
      "DEMO_MANAGER_PASSWORD",
      "DEMO_EMPLOYEE_PASSWORD"
    ]);
    const out = {};
    for (const raw of fs.readFileSync(process.argv[1], "utf8").split(/\r?\n/)) {
      const t = raw.trim().replace(/^export\s+/, "");
      if (!t || t.startsWith("#")) continue;
      const idx = t.indexOf("=");
      if (idx <= 0) continue;
      const k = t.slice(0, idx).trim();
      if (!allowed.has(k)) continue;
      let v = t.slice(idx + 1).trim();
      if ((v.startsWith("\"") && v.endsWith("\"")) || (v.startsWith("\x27") && v.endsWith("\x27"))) {
        v = v.slice(1, -1);
      }
      if (v) out[k] = v;
    }
    fs.writeFileSync(process.argv[2], JSON.stringify(out));
  ' "$PROJECT_ROOT/.env" "$TMP_ENV_JSON"
  DART_DEFINE_ARGS=(--dart-define-from-file="$TMP_ENV_JSON")
fi

echo "[1/2] Building release Android APK..."
(
  cd "$PROJECT_ROOT/flutter_app"
  flutter build apk --release "${DART_DEFINE_ARGS[@]}" "$@"
)

mkdir -p "$PROJECT_ROOT/releases"
cp "$PROJECT_ROOT/flutter_app/build/app/outputs/flutter-apk/app-release.apk" \
   "$PROJECT_ROOT/releases/preston-onboarding.apk"

echo "[2/2] Uploading newly created APK to Google Drive..."
node "$PROJECT_ROOT/scripts/upload-apk-to-drive.mjs" "$PROJECT_ROOT/releases/preston-onboarding.apk"
