import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const MAX_TEXT_FILE_BYTES = 16 * 1024 * 1024;

export function isRegularFile(path) {
    return GLib.file_test(path, GLib.FileTest.IS_REGULAR) &&
        !GLib.file_test(path, GLib.FileTest.IS_SYMLINK);
}

export function isRealDir(path) {
    return GLib.file_test(path, GLib.FileTest.IS_DIR) &&
        !GLib.file_test(path, GLib.FileTest.IS_SYMLINK);
}

export function readRegularUtf8(path) {
    const file = Gio.File.new_for_path(path);
    try {
        const info = file.query_info(
            'standard::type,standard::size,unix::mode',
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
            null
        );
        if (info.get_file_type() !== Gio.FileType.REGULAR)
            return {ok: false, notFound: false, text: null, mode: 0o644};
        if (info.get_size() > MAX_TEXT_FILE_BYTES) {
            console.error(`Duvar browserSync read (${path}): file exceeds 16 MiB limit`);
            return {ok: false, notFound: false, text: null, mode: 0o644};
        }
        const [, bytes] = file.load_contents(null);
        return {
            ok: true,
            notFound: false,
            text: new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes),
            mode: (info.get_attribute_uint32('unix::mode') & 0o777) || 0o644,
        };
    } catch (error) {
        if (error instanceof GLib.Error && error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND))
            return {ok: false, notFound: true, text: null, mode: 0o644};
        console.error(`Duvar browserSync read (${path}):`, error);
        return {ok: false, notFound: false, text: null, mode: 0o644};
    }
}

export function listChildNames(dirPath) {
    if (!isRealDir(dirPath))
        return [];
    const out = [];
    try {
        const dir = Gio.File.new_for_path(dirPath);
        const iter = dir.enumerate_children(
            'standard::name,standard::type',
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS,
            null
        );
        let info;
        while ((info = iter.next_file(null)) !== null)
            out.push({name: info.get_name(), type: info.get_file_type()});
        iter.close(null);
    } catch (error) {
        console.error(`Duvar listChildNames (${dirPath}):`, error);
    }
    return out;
}

export function unlinkIfRegular(path) {
    if (isRegularFile(path))
        GLib.unlink(path);
}

export function rmdirIfEmpty(dirPath) {
    if (isRealDir(dirPath) && listChildNames(dirPath).length === 0)
        GLib.rmdir(dirPath);
}

export function writeIfChanged(path, content, writeFile, mode = 0o644) {
    if (GLib.file_test(path, GLib.FileTest.IS_SYMLINK))
        return false;
    const cur = readRegularUtf8(path);
    if (cur.ok && cur.text === content)
        return true;
    writeFile(path, content, mode);
    return true;
}

function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function insertCssImport(existing, importBlock) {
    const clean = existing.replace(/^\uFEFF/, '');
    const trimmed = clean.replace(new RegExp(`^${escapeRegExp(importBlock)}\\n?`, 'm'), '');
    const charsetMatch = trimmed.match(/^(\s*@charset\s+[^;]+;\s*\n?)/i);
    if (charsetMatch)
        return `${charsetMatch[1]}${importBlock}\n${trimmed.slice(charsetMatch[1].length)}`;
    return `${importBlock}\n${trimmed}`;
}

export function stripCssImport(existing, importBlock) {
    return existing.replace(new RegExp(`${escapeRegExp(importBlock)}\\n?`, 'g'), '');
}

export function upsertManagedBlock(path, startTag, endTag, body, writeFile, mode = 0o644) {
    if (GLib.file_test(path, GLib.FileTest.IS_SYMLINK))
        return {ok: false, existed: false, mode};
    const res = readRegularUtf8(path);
    if (!res.ok && !res.notFound)
        return {ok: false, existed: false, mode};
    const prev = res.ok ? res.text.replace(/^\uFEFF/, '') : '';
    const block = `${startTag}\n${body}\n${endTag}`;
    const re = new RegExp(`\\n?${escapeRegExp(startTag)}[\\s\\S]*?${escapeRegExp(endTag)}\\n?`, 'g');
    const clean = prev.replace(re, '\n').trimEnd();
    const next = clean ? `${clean}\n\n${block}\n` : `${block}\n`;
    const fileMode = res.ok ? res.mode : mode;
    if (!res.ok || res.text !== next)
        writeFile(path, next, fileMode);
    return {ok: true, existed: res.ok, mode: fileMode};
}

export function removeManagedBlock(path, startTag, endTag, existedBefore, writeFile, mode = 0o644) {
    if (!isRegularFile(path))
        return;
    const res = readRegularUtf8(path);
    if (!res.ok)
        return;
    const re = new RegExp(`\\n?${escapeRegExp(startTag)}[\\s\\S]*?${escapeRegExp(endTag)}\\n?`, 'g');
    const next = res.text.replace(re, '\n').trim();
    if (!next && !existedBefore) {
        GLib.unlink(path);
        return;
    }
    const formatted = next ? `${next}\n` : '';
    if (formatted !== res.text)
        writeFile(path, formatted, mode);
}

export function updateIniKey(text, sectionName, keyName, value) {
    const lines = text.split('\n');
    let sectionIdx = -1;
    let nextSectionIdx = lines.length;
    for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (t === `[${sectionName}]`) {
            sectionIdx = i;
        } else if (sectionIdx >= 0 && t.startsWith('[')) {
            nextSectionIdx = i;
            break;
        }
    }
    if (sectionIdx < 0)
        return `${text.trimEnd()}\n\n[${sectionName}]\n${keyName}=${value}\n`;
    for (let i = sectionIdx + 1; i < nextSectionIdx; i++) {
        if (lines[i].trim().startsWith(`${keyName}=`)) {
            lines[i] = value === null ? null : `${keyName}=${value}`;
            return lines.filter(l => l !== null).join('\n');
        }
    }
    if (value !== null)
        lines.splice(nextSectionIdx, 0, `${keyName}=${value}`);
    return lines.join('\n');
}

export function readIniKey(text, sectionName, keyName) {
    let inSec = false;
    for (const raw of text.split('\n')) {
        const t = raw.trim();
        if (t.startsWith('[')) {
            inSec = t === `[${sectionName}]`;
            continue;
        }
        if (inSec && t.startsWith(`${keyName}=`))
            return {found: true, value: t.slice(keyName.length + 1)};
    }
    return {found: false, value: null};
}
