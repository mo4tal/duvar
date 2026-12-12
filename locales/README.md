# Duvar Localization Guide (`locales/`)

Duvar defaults to **Turkish (`tr`)** and ships with **10 built-in languages**:

| Code | Native Name | English Name | Direction | File |
| :---: | :--- | :--- | :---: | :--- |
| `tr` | **Türkçe** *(Default)* | Turkish | LTR | [`tr.json`](tr.json) |
| `en` | **English** | English | LTR | [`en.json`](en.json) |
| `es` | **Español** | Spanish | LTR | [`es.json`](es.json) |
| `de` | **Deutsch** | German | LTR | [`de.json`](de.json) |
| `fr` | **Français** | French | LTR | [`fr.json`](fr.json) |
| `pt` | **Português (Brasil)** | Portuguese (Brazil) | LTR | [`pt.json`](pt.json) |
| `ru` | **Русский** | Russian | LTR | [`ru.json`](ru.json) |
| `ja` | **日本語** | Japanese | LTR | [`ja.json`](ja.json) |
| `zh` | **简体中文** | Chinese (Simplified) | LTR | [`zh.json`](zh.json) |
| `ar` | **العربية** | Arabic | RTL | [`ar.json`](ar.json) |

## How Localization Works

- **Single source of truth:** All UI strings live in `locales/*.json`, loaded dynamically by `extension/prefs/i18n.js` and verified at compile/test time via `src/i18n.rs`.
- **Active language:** Stored in GSettings key `org.gnome.shell.extensions.duvar` → `ui-language` (default `'tr'`), selectable under **Settings → Appearance & Privacy → Language**. Can also be overridden for testing via `DUVAR_LANG=en`.
- **Where every string appears:** See [`CONTEXT.md`](CONTEXT.md) for a complete key-by-key map of screen, file, widget, and placeholder variables.

## Rules for Contributors

1. **Preserve every `{placeholder}` verbatim** (e.g., `{count}`, `{width}`, `{height}`, `{version}`, `{title}`). Never translate placeholder names.
2. **Never use raw `&` characters** in values (Libadwaita/GTK rows parse Pango markup).
3. **Keep button labels concise** so they fit GNOME / Adwaita compact cards and 480 px narrow layouts without ellipsizing.
4. **Keep key structure identical to `tr.json`:** Do not add or remove keys in only one language file.
5. **Verify parity before committing:**
   ```sh
   gjs -m tests/gallery-unit.js
   TMPXDG=$(mktemp -d) && XDG_DATA_HOME="$TMPXDG" cargo test --locked --lib i18n && rm -rf "$TMPXDG"
   ```
   Both suites verify JSON syntax, 100% key parity across all 10 locales, zero raw `&`, and exact `{placeholder}` matching.
