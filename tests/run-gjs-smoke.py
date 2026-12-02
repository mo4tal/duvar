"""Wayland/GTK4/Libadwaita E2E smoke test runner for Pure-GJS Duvar v0.7.0."""
import json
import os
import signal
import struct
import subprocess
import tempfile
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "dist/duvar@mo4tal.github.io.shell-extension.zip"
assert ARCHIVE.exists(), f"Missing unified ZIP: {ARCHIVE} (run bash distribution/pack-store.sh)"

wayland_name = os.environ.get("WAYLAND_DISPLAY", "wayland-0")
wayland_socket = (
    Path(wayland_name)
    if Path(wayland_name).is_absolute()
    else Path(os.environ.get("XDG_RUNTIME_DIR", f"/run/user/{os.getuid()}")) / wayland_name
)
assert wayland_socket.is_socket(), f"Wayland socket missing: {wayland_socket}"

cache_parent = Path.home() / ".cache"
cache_parent.mkdir(exist_ok=True)


def png_chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)


def write_png(path, w, h):
    rows = b"".join(b"\x00" + bytes([25 + (y * 120 // h), 85, 130]) * w for y in range(h))
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    path.write_bytes(b"\x89PNG\r\n\x1a\n" + png_chunk(b"IHDR", ihdr) + png_chunk(b"IDAT", zlib.compress(rows)) + png_chunk(b"IEND", b""))


with tempfile.TemporaryDirectory(prefix="duvar-gjs-smoke-", dir=cache_parent) as d:
    tmp = Path(d)
    ext = tmp / "extension"
    with zipfile.ZipFile(ARCHIVE) as z:
        assert not any(n.endswith((".so", ".typelib", ".gir")) for n in z.namelist()), "Store ZIP must contain zero binaries!"
        z.extractall(ext)
    subprocess.run(["glib-compile-schemas", "--strict", str(ext / "schemas")], check=True)

    runtime = tmp / "runtime"
    runtime.mkdir(mode=0o700)
    home = tmp / "home"
    home.mkdir()

    thumb = home / "fixture-thumb.png"
    full = home / "fixture.png"
    prev_light = home / "previous.png"
    prev_dark = home / "previous-dark.png"
    write_png(thumb, 360, 200)
    write_png(full, 1800, 1000)
    prev_light.write_bytes(thumb.read_bytes())
    prev_dark.write_bytes(thumb.read_bytes())

    # Populate recursive local folder fixture (32 images across root + 2 subfolders)
    local_dir = home / "local-images"
    (local_dir / "Portraits").mkdir(parents=True, exist_ok=True)
    (local_dir / "Landscapes").mkdir(parents=True, exist_ok=True)
    thumb_bytes = thumb.read_bytes()
    for idx in range(32):
        target_sub = local_dir if idx < 10 else (local_dir / "Portraits" if idx < 22 else local_dir / "Landscapes")
        (target_sub / f"sample-{idx:02d}.png").write_bytes(thumb_bytes)

    favorites = [
        dict(
            id=f"fixture:{i}",
            provider="Yerel test koleksiyonu",
            title=["Sessiz ufuk", "Gece mavisi", "Sakin çizgiler"][i % 3] + f" {i + 1}",
            thumbnail=thumb.as_uri(),
            image=full.as_uri(),
            landing="",
            rating="safe",
            tags=["mountain"] if i == 11 else ["nature"],
            width=1800 + i,
            height=1000,
            author="Duvar test fixture",
            license="Test",
            local=True,
        )
        for i in range(12)
    ]

    env = dict(
        os.environ,
        HOME=str(home),
        XDG_RUNTIME_DIR=str(runtime),
        XDG_CONFIG_HOME=str(home / ".config"),
        XDG_DATA_HOME=str(home / ".local/share"),
        XDG_CACHE_HOME=str(home / ".cache"),
        XDG_STATE_HOME=str(home / ".local/state"),
        GSETTINGS_BACKEND="memory",
        GIO_USE_VFS="local",
        GTK_A11Y="none",
        GDK_BACKEND="wayland",
        WAYLAND_DISPLAY=str(wayland_socket),
        GI_TYPELIB_PATH="/usr/lib/gnome-shell/girepository-1.0",
        LD_LIBRARY_PATH="/usr/lib/gnome-shell",
        DUVAR_LANG="tr",
        DUVAR_TEST_CONFIGURATION=json.dumps(
            dict(
                wallhaven=False,
                openverse=False,
                picsum=False,
                win_spotlight=False,
                favorites=favorites,
                local_directory=str(home / "local-images"),
                download_directory=str(home / "custom-downloads"),
                sort="latest",
            )
        ),
        DUVAR_TEST_ORIGINAL=prev_light.as_uri(),
        DUVAR_TEST_ORIGINAL_DARK=prev_dark.as_uri(),
    )
    for key in ["DISPLAY", "DBUS_SESSION_BUS_ADDRESS", "GNOME_KEYRING_CONTROL", "SSH_AUTH_SOCK", "SESSION_MANAGER"]:
        env.pop(key, None)

    proc = subprocess.Popen(
        ["/usr/bin/dbus-run-session", "--", "/usr/bin/gjs", "-m", str(ROOT / "tests/gjs-prefs-smoke.js"), str(ext)],
        env=env,
        start_new_session=True,
    )
    try:
        rc = proc.wait(timeout=30)
    finally:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
    doc = runtime / "doc"
    if doc.is_mount():
        subprocess.run(["/usr/bin/fusermount3", "-u", str(doc)], capture_output=True, timeout=3)
    raise SystemExit(rc)
