#!/usr/bin/env bash
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
out_dist="$root/dist"
out_store="$root/dist/store"
mkdir -p "$out_dist" "$out_store"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT

mkdir -p "$stage/schemas" "$stage/locales" "$stage/gallery" \
    "$stage/icons/hicolor/scalable/actions" \
    "$stage/icons/hicolor/scalable/apps" \
    "$stage/icons/hicolor/symbolic/apps"

cp "$root"/extension/{extension.js,prefs.js,palette.js,palette-worker.js,palette-prefs.js,gallery-wallpaper.js,i18n.js,user-theme-policy.js,metadata.json} "$stage/"
cp "$root"/extension/gallery/*.js "$stage/gallery/"
cp "$root"/locales/*.json "$stage/locales/"
cp "$root"/extension/schemas/*.xml "$stage/schemas/"
cp "$root"/extension/icons/hicolor/index.theme "$stage/icons/hicolor/"
cp "$root"/extension/icons/hicolor/scalable/actions/*.svg "$stage/icons/hicolor/scalable/actions/"
cp "$root"/extension/icons/hicolor/scalable/apps/io.github.mo4tal.Duvar.svg "$stage/icons/hicolor/scalable/apps/"
cp "$root"/extension/icons/hicolor/symbolic/apps/io.github.mo4tal.Duvar-symbolic.svg "$stage/icons/hicolor/symbolic/apps/"
cp "$root/LICENSE" "$stage/"

# Ensure EGO-compliant metadata (never hardcode integer "version", EGO assigns it automatically)
python3 - "$stage/metadata.json" <<'PY'
import json, sys
from pathlib import Path

p = Path(sys.argv[1])
meta = json.loads(p.read_text(encoding='utf-8'))
meta.pop('version', None)
p.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
PY

glib-compile-schemas --strict --dry-run "$stage/schemas"

gnome-extensions pack --force --out-dir "$out_dist" \
    --extra-source=LICENSE \
    --extra-source=icons \
    --extra-source=locales \
    --extra-source=gallery \
    --extra-source=gallery-wallpaper.js \
    --extra-source=i18n.js \
    --extra-source=palette.js \
    --extra-source=palette-worker.js \
    --extra-source=palette-prefs.js \
    --extra-source=user-theme-policy.js \
    "$stage"

zip_path="$out_dist/duvar@mo4tal.github.io.shell-extension.zip"
cp -f "$zip_path" "$out_store/duvar@mo4tal.github.io.shell-extension.zip"
(cd "$out_dist" && sha256sum "duvar@mo4tal.github.io.shell-extension.zip" > "duvar@mo4tal.github.io.shell-extension.zip.sha256")
printf '%s\n' "$zip_path"
