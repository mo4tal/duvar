#!/usr/bin/env python3
"""Static EGO Review Guidelines & Best Practices audit for extension/."""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXT_DIR = ROOT / 'extension'

FORBIDDEN_NON_THROWING_RE = re.compile(
    r'try\s*\{[^}]{0,320}\b(?:'
    r'GLib\.Source\.remove|'
    r'\.disconnect\(|'
    r'\.destroy\(|'
    r'\.cancel\(|'
    r'\.abort\(|'
    r'\.force_exit\(|'
    r'\.remove_tick_callback\(|'
    r'\.remove_style_class_name\(|'
    r'\.add_style_class_name\('
    r')'
)
EMPTY_CATCH_RE = re.compile(r'catch\s*(?:\([^)]*\))?\s*\{\s*\}')
TYPEOF_FN_RE = re.compile(r"typeof\s+[^=\n]+===?\s*['\"]function['\"]")
LEGACY_IMPORTS_RE = re.compile(r'\bimports\.[A-Za-z_]')
INIT_METHOD_RE = re.compile(r'\b(?:_init|super\._init)\s*\(')
RUN_DISPOSE_RE = re.compile(r'\brun_dispose\b')
LOOPBACK_SERVER_RE = re.compile(r'\b(?:Gio\.SocketService|SocketListener|Soup\.Server)\b|127\.0\.0\.1')
HIGH_CONTRAST_RE = re.compile(r'org\.gnome\.desktop\.a11y\.interface|palette-adwaita-refresh')
BANNER_RE = re.compile(r'//\s*[=─═-]{10,}')
EMOJI_RE = re.compile(r'[\U0001F300-\U0001FAFF\u2600-\u27BF\u25CF]')
UNTRACKED_SOURCE_RE = re.compile(r'^\s*GLib\.(?:idle_add|timeout_add|timeout_add_seconds)\s*\(')
GI_IMPORT_RE = re.compile(r"from\s+['\"](gi://[^'\"]+|resource://[^'\"]+)['\"]")


def check_file(path: Path) -> list[str]:
    errors: list[str] = []
    rel = path.relative_to(ROOT).as_posix()
    text = path.read_text(encoding='utf-8')
    lines = text.splitlines()

    if rel == 'extension/extension.js':
        if len(lines) > 100:
            errors.append(f'{rel}: entry point has {len(lines)} lines (limit 100)')
        enable_line = next((i for i, l in enumerate(lines, 1) if re.match(r'\s*enable\s*\(', l)), None)
        disable_line = next((i for i, l in enumerate(lines, 1) if re.match(r'\s*disable\s*\(', l)), None)
        if enable_line is None or disable_line is None:
            errors.append(f'{rel}: missing enable() or disable()')
        elif abs(disable_line - enable_line) > 30:
            errors.append(f'{rel}: enable() (L{enable_line}) and disable() (L{disable_line}) are too far apart')
    elif rel != 'extension/prefs/gallery/sourcesCatalog.js' and len(lines) > 850:
        errors.append(f'{rel}: {len(lines)} lines exceeds 850-line modular limit')

    for idx, line in enumerate(lines, 1):
        if len(line) > 200:
            errors.append(f'{rel}:{idx}: line length {len(line)} > 200')
        if EMPTY_CATCH_RE.search(line):
            errors.append(f'{rel}:{idx}: empty catch block')
        if TYPEOF_FN_RE.search(line):
            errors.append(f'{rel}:{idx}: redundant typeof === function check')
        if LEGACY_IMPORTS_RE.search(line):
            errors.append(f'{rel}:{idx}: legacy imports.* usage')
        if INIT_METHOD_RE.search(line):
            errors.append(f'{rel}:{idx}: legacy _init() usage')
        if RUN_DISPOSE_RE.search(line):
            errors.append(f'{rel}:{idx}: forbidden run_dispose()')
        if LOOPBACK_SERVER_RE.search(line):
            errors.append(f'{rel}:{idx}: loopback server / SocketService reference')
        if HIGH_CONTRAST_RE.search(line):
            errors.append(f'{rel}:{idx}: high-contrast a11y reference')
        if BANNER_RE.search(line):
            errors.append(f'{rel}:{idx}: ASCII banner comment')
        if EMOJI_RE.search(line):
            errors.append(f'{rel}:{idx}: emoji or Unicode symbol in code/comment')
        if UNTRACKED_SOURCE_RE.search(line):
            errors.append(f'{rel}:{idx}: untracked GLib main loop source')

    for m in FORBIDDEN_NON_THROWING_RE.finditer(text):
        line_no = text[:m.start()].count('\n') + 1
        errors.append(f'{rel}:{line_no}: try-catch wrapping non-throwing GJS method')

    # Process isolation checks
    imports = GI_IMPORT_RE.findall(text)
    if rel == 'extension/extension.js' or rel.startswith('extension/lib/'):
        for imp in imports:
            if any(imp.startswith(p) for p in ('gi://Gtk', 'gi://Gdk?', 'gi://Gdk', 'gi://Adw', 'gi://Gsk', 'gi://Graphene', 'gi://Soup', 'gi://Secret')):
                if not (rel == 'extension/lib/wallpaperWorker.js' and imp == 'gi://GdkPixbuf'):
                    errors.append(f'{rel}: shell/lib module must not import {imp}')
    if rel == 'extension/prefs.js' or rel.startswith('extension/prefs/'):
        for imp in imports:
            if any(imp.startswith(p) for p in ('gi://St', 'gi://Clutter', 'gi://Meta', 'gi://Shell', 'resource:///org/gnome/shell/')):
                errors.append(f'{rel}: prefs module must not import {imp}')
    if rel in ('extension/lib/paletteMath.js', 'extension/lib/paletteCss.js', 'extension/lib/panelCss.js',
               'extension/lib/gtkCss.js', 'extension/lib/browserPalettes.js', 'extension/lib/browserCatalog.js'):
        if imports:
            errors.append(f'{rel}: pure-JS module must not import GI modules: {imports}')

    return errors


def check_metadata() -> list[str]:
    errors: list[str] = []
    meta_path = EXT_DIR / 'metadata.json'
    meta = json.loads(meta_path.read_text(encoding='utf-8'))
    desc = meta.get('description', '')
    if 'photoshop' in desc.lower():
        errors.append('metadata.json: contains trademark "Photoshop"')
    if len(desc) > 400:
        errors.append(f'metadata.json: description too long ({len(desc)} > 400)')
    if 'version' in meta:
        errors.append('metadata.json: hardcoded integer "version" must not be present')
    return errors


def main() -> int:
    all_errors: list[str] = []
    js_files = sorted(EXT_DIR.rglob('*.js'))
    if not js_files:
        print('No JS files found under extension/', file=sys.stderr)
        return 1
    for js_file in js_files:
        all_errors.extend(check_file(js_file))
    all_errors.extend(check_metadata())

    if all_errors:
        print(f'EGO AUDIT FAILED ({len(all_errors)} issues):', file=sys.stderr)
        for err in all_errors:
            print(f'  - {err}', file=sys.stderr)
        return 1

    print(f'EGO AUDIT PASSED ({len(js_files)} JS files + metadata.json)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
