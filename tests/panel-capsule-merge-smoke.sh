#!/usr/bin/env bash
# Headless GNOME Shell 51 verification of symmetric 2px vertical capsule bounds
# and optional horizontal merging of adjacent capsules (including DateMenuButton).
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")/.." && pwd)
if [[ ${1:-} != --child ]]; then
    parent=${TMPDIR:-/tmp}
    t=$(mktemp -d "$parent/duvar-capsule.XXXXXX")
    chmod 700 "$t"
    mkdir -p "$t/home" "$t/runtime" "$t/config" "$t/data/gnome-shell/extensions" "$t/cache"
    chmod 700 "$t/runtime"
    extensions="$t/data/gnome-shell/extensions"
    ext="$extensions/duvar@mo4tal.github.io"
    mkdir -p "$ext/schemas"
    if [[ -n ${DUVAR_ZIP:-} ]]; then
        unzip -oq "$DUVAR_ZIP" -d "$ext/"
    else
        cp "$root"/extension/{metadata.json,extension.js,prefs.js} "$ext/"
        cp -r "$root"/extension/{lib,prefs,icons} "$ext/"
        cp -r "$root/locales" "$ext/"
        cp "$root"/extension/schemas/*.xml "$ext/schemas/"
    fi
    glib-compile-schemas --strict "$ext/schemas"

    probe="$extensions/capsule-probe@duvar.test"
    mkdir -p "$probe"
    printf '%s\n' '{"uuid":"capsule-probe@duvar.test","name":"Capsule probe","description":"Isolated test","shell-version":["51"]}' > "$probe/metadata.json"
    cat > "$probe/extension.js" <<'JS'
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class CapsuleProbe extends Extension {
    enable() {
        const base = GLib.get_user_cache_dir();
        this._centerBtn = new PanelMenu.Button(0.5, 'CenterProbe', true);
        this._centerBtn.add_child(new St.Label({text: '17C', y_align: Clutter.ActorAlign.CENTER}));
        Main.panel.addToStatusArea('capsule-center-probe', this._centerBtn, 1, 'center');

        this._rightBtnA = new PanelMenu.Button(0.5, 'RightProbeA', true);
        this._rightBtnA.add_child(new St.Label({text: 'A', y_align: Clutter.ActorAlign.CENTER}));
        Main.panel.addToStatusArea('capsule-right-a', this._rightBtnA, 0, 'right');

        this._rightBtnB = new PanelMenu.Button(0.5, 'RightProbeB', true);
        this._rightBtnB.add_child(new St.Label({text: 'B', y_align: Clutter.ActorAlign.CENTER}));
        Main.panel.addToStatusArea('capsule-right-b', this._rightBtnB, 1, 'right');

        const req = Gio.File.new_for_path(`${base}/probe-cmd`);
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 100, () => {
            if (!req.query_exists(null))
                return GLib.SOURCE_CONTINUE;
            const [, bytes] = req.load_contents(null);
            req.delete(null);
            const name = new TextDecoder().decode(bytes).trim();
            this._run(base, name).catch(err => {
                GLib.file_set_contents(`${base}/${name}.json`, JSON.stringify({error: String(err)}));
            });
            return GLib.SOURCE_CONTINUE;
        });
    }

    async _run(base, name) {
        const inspectBtn = btn => {
            if (!btn)
                return null;
            const node = btn.get_theme_node();
            const [x, y] = btn.get_transformed_position();
            const [w, h] = btn.get_transformed_size();
            const clock = btn.has_style_class_name('clock-display')
                ? btn.get_first_child()?.get_children().find(c => c.has_style_class_name?.('clock'))
                : null;
            const clockNode = clock?.get_theme_node();
            const shadow = node.get_box_shadow();
            const clockShadow = clockNode?.get_box_shadow();
            return {
                classes: btn.get_style_class_name(),
                x: Math.round(x),
                y: Math.round(y),
                w: Math.round(w),
                h: Math.round(h),
                border: {
                    top: node.get_border_width(St.Side.TOP),
                    right: node.get_border_width(St.Side.RIGHT),
                    bottom: node.get_border_width(St.Side.BOTTOM),
                    left: node.get_border_width(St.Side.LEFT),
                },
                radius: {
                    tl: node.get_border_radius(St.Corner.TOPLEFT),
                    tr: node.get_border_radius(St.Corner.TOPRIGHT),
                    br: node.get_border_radius(St.Corner.BOTTOMRIGHT),
                    bl: node.get_border_radius(St.Corner.BOTTOMLEFT),
                },
                hasPillShadow: Boolean(shadow?.inset && shadow.spread >= 50 && shadow.color.alpha > 0),
                clock: clockNode ? {
                    border: {
                        top: clockNode.get_border_width(St.Side.TOP),
                        right: clockNode.get_border_width(St.Side.RIGHT),
                        bottom: clockNode.get_border_width(St.Side.BOTTOM),
                        left: clockNode.get_border_width(St.Side.LEFT),
                    },
                    radius: {
                        tl: clockNode.get_border_radius(St.Corner.TOPLEFT),
                        tr: clockNode.get_border_radius(St.Corner.TOPRIGHT),
                        br: clockNode.get_border_radius(St.Corner.BOTTOMRIGHT),
                        bl: clockNode.get_border_radius(St.Corner.BOTTOMLEFT),
                    },
                    hasPillShadow: Boolean(clockShadow?.inset && clockShadow.spread >= 50 && clockShadow.color.alpha > 0),
                } : null,
            };
        };

        if (name.startsWith('ov-')) {
            Main.overview.show();
            await new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => { r(); return GLib.SOURCE_REMOVE; }));
        } else if (Main.overview.visible) {
            Main.overview.hide();
            await new Promise(r => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 400, () => { r(); return GLib.SOURCE_REMOVE; }));
        }

        const report = {
            panelH: Math.round(Main.panel.height),
            activities: inspectBtn(Main.panel.statusArea.activities),
            dateMenu: inspectBtn(Main.panel.statusArea.dateMenu),
            centerProbe: inspectBtn(this._centerBtn),
            rightA: inspectBtn(this._rightBtnA),
            rightB: inspectBtn(this._rightBtnB),
            quickSettings: inspectBtn(Main.panel.statusArea.quickSettings),
        };
        const stream = Gio.File.new_for_path(`${base}/${name}.png`)
            .replace(null, false, Gio.FileCreateFlags.NONE, null);
        try {
            await new Shell.Screenshot().screenshot(false, stream);
        } finally {
            stream.close(null);
        }
        GLib.file_set_contents(`${base}/${name}.json`, JSON.stringify(report, null, 2));
    }

    disable() {
        if (this._timer) {
            GLib.Source.remove(this._timer);
            this._timer = 0;
        }
        this._centerBtn?.destroy();
        this._rightBtnA?.destroy();
        this._rightBtnB?.destroy();
        this._centerBtn = this._rightBtnA = this._rightBtnB = null;
    }
}
JS
    exec timeout 45s env -u DBUS_SESSION_BUS_ADDRESS -u DISPLAY -u WAYLAND_DISPLAY -u GSETTINGS_BACKEND -u GTK_USE_PORTAL \
        HOME="$t/home" XDG_RUNTIME_DIR="$t/runtime" XDG_CONFIG_HOME="$t/config" \
        XDG_DATA_HOME="$t/data" XDG_CACHE_HOME="$t/cache" \
        dbus-run-session -- bash "$0" --child "$t"
fi

t=$2
uuid=duvar@mo4tal.github.io
extensions="$XDG_DATA_HOME/gnome-shell/extensions"
set_duvar() { gsettings --schemadir "$extensions/$uuid/schemas" set org.gnome.shell.extensions.duvar "$@"; }
get_duvar() { gsettings --schemadir "$extensions/$uuid/schemas" get org.gnome.shell.extensions.duvar "$@"; }
wait_for() {
    local expected=$1; shift
    for ((i=0; i<60; i++)); do
        if [[ $("$@" 2>/dev/null || :) == "$expected" ]]; then return 0; fi
        sleep .15
    done
    echo "Expected $expected from $*; got $("$@" || :)" >&2
    tail -50 "$t/shell.log" >&2
    return 1
}
probe() {
    local name=$1
    rm -f "$XDG_CACHE_HOME/$name.json" "$XDG_CACHE_HOME/$name.png"
    printf '%s\n' "$name" > "$XDG_CACHE_HOME/probe-cmd"
    wait_for yes bash -c '[[ -s "$1" ]] && echo yes' _ "$XDG_CACHE_HOME/$name.json"
}

gsettings set org.gnome.shell enabled-extensions "['$uuid', 'capsule-probe@duvar.test']"
gsettings set org.gnome.shell disable-user-extensions false
gsettings set org.gnome.desktop.interface color-scheme prefer-dark
gsettings set org.gnome.desktop.background picture-uri 'color:#d8e2ec'
gsettings set org.gnome.desktop.background picture-uri-dark 'color:#d8e2ec'
set_duvar palette-follow false
set_duvar palette-panel-style capsule
set_duvar palette-panel-capsule-strength balanced
set_duvar palette-panel-capsule-merge false
set_duvar palette-colors '{"light":{"accent":"#216c8c","accentBg":"#216c8c","surface":"#e7ecee","text":"#191919"},"dark":{"accent":"#7bc1e0","accentBg":"#247599","surface":"#181a1b","text":"#f5f5f5"}}'
set_duvar palette-enabled true

gnome-shell --headless --wayland --no-x11 --virtual-monitor 1280x720 >"$t/shell.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || :' EXIT

status() { get_duvar palette-status; }
wait_for "'status:active_shell_gtk'" status
sleep 0.4

probe separated
set_duvar palette-panel-capsule-merge true
sleep 0.5
probe merged
probe ov-merged
set_duvar palette-panel-capsule-merge false
sleep 0.5
probe reverted

python3 - "$XDG_CACHE_HOME" <<'PY'
import json, sys
from pathlib import Path
from PIL import Image

cache = Path(sys.argv[1])
sep = json.loads((cache / 'separated.json').read_text())
mrg = json.loads((cache / 'merged.json').read_text())
ov = json.loads((cache / 'ov-merged.json').read_text())
rev = json.loads((cache / 'reverted.json').read_text())

def assert_eq(got, exp, msg):
    if got != exp:
        raise AssertionError(f'{msg}: expected {exp!r}, got {got!r}')

# 1. Symmetric minimal vertical capsule inset: 2px top & 2px bottom
for label, doc in [('separated', sep), ('merged', mrg), ('reverted', rev)]:
    for key in ['activities', 'centerProbe', 'rightA', 'rightB', 'quickSettings']:
        b = doc[key]['border']
        assert_eq(b['top'], 2, f'{label}.{key}.border.top')
        assert_eq(b['bottom'], 2, f'{label}.{key}.border.bottom')

# Separated clock carries 2px top/bottom on inner .clock
assert_eq(sep['dateMenu']['clock']['border']['top'], 2, 'sep.dateMenu.clock.border.top')
assert_eq(sep['dateMenu']['clock']['border']['bottom'], 2, 'sep.dateMenu.clock.border.bottom')
for key in ['activities', 'dateMenu', 'centerProbe', 'rightA', 'rightB', 'quickSettings']:
    for cls in ['duvar-pill-left', 'duvar-pill-mid', 'duvar-pill-right']:
        assert cls not in sep[key]['classes'], f'Unexpected {cls} in separated.{key}'
        assert cls not in rev[key]['classes'], f'Unexpected {cls} in reverted.{key}'

# 2. Merged mode assigns left/mid/right cleanly while keeping standalone activities round
assert 'duvar-pill-' not in mrg['activities']['classes'], mrg['activities']['classes']
assert_eq(mrg['activities']['border']['left'], 3, 'mrg.activities.left')
assert_eq(mrg['activities']['border']['right'], 3, 'mrg.activities.right')
assert_eq(mrg['activities']['radius']['tl'], 999, 'mrg.activities.radius.tl')
assert_eq(mrg['activities']['radius']['tr'], 999, 'mrg.activities.radius.tr')

assert 'duvar-pill-left' in mrg['dateMenu']['classes'], mrg['dateMenu']['classes']
assert_eq(mrg['dateMenu']['hasPillShadow'], True, 'mrg.dateMenu.hasPillShadow')
assert_eq(mrg['dateMenu']['clock']['hasPillShadow'], False, 'mrg.dateMenu.clock.hasPillShadow')
assert_eq(mrg['dateMenu']['border']['top'], 2, 'mrg.dateMenu.border.top')
assert_eq(mrg['dateMenu']['border']['bottom'], 2, 'mrg.dateMenu.border.bottom')
assert_eq(mrg['dateMenu']['border']['left'], 3, 'mrg.dateMenu.border.left')
assert_eq(mrg['dateMenu']['border']['right'], 0, 'mrg.dateMenu.border.right')
assert_eq(mrg['dateMenu']['radius']['tr'], 0, 'mrg.dateMenu.radius.tr')
assert_eq(mrg['dateMenu']['radius']['br'], 0, 'mrg.dateMenu.radius.br')

assert 'duvar-pill-right' in mrg['centerProbe']['classes'], mrg['centerProbe']['classes']
assert_eq(mrg['centerProbe']['border']['left'], 0, 'mrg.centerProbe.border.left')
assert_eq(mrg['centerProbe']['border']['right'], 3, 'mrg.centerProbe.border.right')
assert_eq(mrg['centerProbe']['radius']['tl'], 0, 'mrg.centerProbe.radius.tl')
assert_eq(mrg['centerProbe']['radius']['bl'], 0, 'mrg.centerProbe.radius.bl')

assert 'duvar-pill-left' in mrg['rightA']['classes'], mrg['rightA']['classes']
assert 'duvar-pill-mid' in mrg['rightB']['classes'], mrg['rightB']['classes']
assert 'duvar-pill-right' in mrg['quickSettings']['classes'], mrg['quickSettings']['classes']
assert_eq(mrg['rightB']['radius'], {'tl': 0, 'tr': 0, 'br': 0, 'bl': 0}, 'mrg.rightB.radius')

# 3. Overview resets merged pills back to unmerged round buttons
assert_eq(ov['dateMenu']['hasPillShadow'], False, 'ov.dateMenu.hasPillShadow')
assert_eq(ov['dateMenu']['clock']['radius']['tl'], 999, 'ov.dateMenu.clock.radius.tl')
assert_eq(ov['rightB']['border']['left'], 3, 'ov.rightB.border.left')
assert_eq(ov['rightB']['border']['right'], 3, 'ov.rightB.border.right')
assert_eq(ov['rightB']['radius']['tl'], 999, 'ov.rightB.radius.tl')

# 4. Pixel verification on actual Shell.Screenshot output across both seams
def diff_rgb(a, b):
    return sum(abs(x - y) for x, y in zip(a, b))

def seam_check(img_path, left_box, right_box, panel_h, expect_merged):
    im = Image.open(img_path).convert('RGB')
    seam_x = left_box['x'] + left_box['w']
    mid_y = panel_h // 2
    # Sample empty capsule glass 1px inside left and right edges of seam, and right on seam_x
    # Use top interior row (y = 3) so labels/icons cannot interfere with pill background measurement.
    y_top = 3
    bg = im.getpixel((max(0, left_box['x'] - 6), y_top))
    c_left = im.getpixel((seam_x - 2, y_top))
    c_seam0 = im.getpixel((seam_x - 1, y_top))
    c_seam1 = im.getpixel((seam_x, y_top))
    c_right = im.getpixel((seam_x + 2, y_top))
    d_seam = max(diff_rgb(c_seam0, c_left), diff_rgb(c_seam1, c_left), diff_rgb(c_right, c_left))
    d_bg_left = diff_rgb(c_left, bg)
    d_bg_seam = diff_rgb(c_seam0, bg)
    # Check 2px vertical inset at y=0,1 (outside) vs y=2,3 (inside) near left_box center
    cx = left_box['x'] + min(12, left_box['w'] // 2)
    px_out = [im.getpixel((cx, y)) for y in (0, 1)]
    px_in = [im.getpixel((cx, y)) for y in (2, 3)]
    print(f'  {img_path.name} seam@{seam_x} y={y_top}: bg={bg} L={c_left} S0={c_seam0} S1={c_seam1} R={c_right} d_seam={d_seam} out={px_out} in={px_in}')
    if expect_merged:
        assert d_seam <= 12, f'Visible seam discontinuity in {img_path.name} at x={seam_x}: d_seam={d_seam}'
        assert diff_rgb(px_in[0], px_out[0]) >= 2, f'Expected capsule edge at y=2 in {img_path.name}: out={px_out} in={px_in}'
        assert diff_rgb(px_in[1], px_out[0]) >= 6, f'Expected capsule interior at y=3 in {img_path.name}: out={px_out} in={px_in}'
        assert diff_rgb(px_out[1], px_out[0]) <= 2, f'Expected y=1 outside capsule in {img_path.name}: out={px_out}'
    else:
        # When separated, the seam column itself must match the uncovered panel background (gap!)
        assert d_bg_seam <= 18 or d_seam >= 25, f'Expected visible gap between separated capsules in {img_path.name}: d_bg_seam={d_bg_seam}, d_seam={d_seam}'

seam_check(cache / 'separated.png', sep['rightA'], sep['rightB'], sep['panelH'], False)
seam_check(cache / 'merged.png', mrg['rightA'], mrg['rightB'], mrg['panelH'], True)
seam_check(cache / 'merged.png', mrg['rightB'], mrg['quickSettings'], mrg['panelH'], True)
seam_check(cache / 'merged.png', mrg['dateMenu'], mrg['centerProbe'], mrg['panelH'], True)
seam_check(cache / 'reverted.png', rev['rightA'], rev['rightB'], rev['panelH'], False)

print('PASS: GNOME Shell 51 symmetric 2px vertical capsule inset + seamless horizontal merge (including DateMenu) + overview/revert resets verified by StThemeNode and Shell.Screenshot pixels')
PY
fusermount3 -u "$t/runtime/gvfs" 2>/dev/null || true
fusermount3 -u "$t/runtime/doc" 2>/dev/null || true
rm -rf -- "$t"
