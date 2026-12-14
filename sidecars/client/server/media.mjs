import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ALLOWED_IMAGE_MIME = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
  ['.svg', 'image/svg+xml'],
  ['.avif', 'image/avif'],
]);

// Restrict direct image/SVG viewing (especially inline <script> inside SVGs) to a sandboxed origin.
export const MEDIA_CSP_HEADER =
  "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox";

const LEGACY_UPLOAD_BASENAME_RE = /^[a-zA-Z0-9._-]+$/;

/**
 * Normalize Windows extended-length device prefixes (`\\?\C:\...`, `//?/C:/...`, `\\?\UNC\...`)
 * so path boundary and UNC checks treat them uniformly with standard Win32 paths.
 */
export function stripWin32DevicePrefix(rawPath) {
  const s = String(rawPath || '');
  if (/^[\\/]{2}\?[\\/]UNC[\\/]/i.test(s)) {
    return `\\\\${s.slice(8)}`;
  }
  if (/^[\\/]{2}\?[\\/][A-Za-z]:/.test(s)) {
    return s.slice(4);
  }
  return s;
}

/**
 * Identify raw Win32 device namespace paths (`\\.\...`, `\\?\GLOBALROOT\...`, `\\?\Volume{...}`)
 * that should never reach filesystem probing via `/api/media`.
 */
export function isWin32DeviceNamespace(rawPath) {
  const s = String(rawPath || '').trim();
  return (
    /^[\\/]{2}\.[\\/]/.test(s) ||
    /^[\\/]{2}\?[\\/](?:GLOBALROOT|Volume\{)/i.test(s)
  );
}

/**
 * Identify UNC / network share paths (`\\server\share`, `//server/share`, mixed-slash `/\server/share`).
 * On POSIX, only backslash-prefixed shares count as UNC so benign `//tmp/shot.png` still works.
 */
export function isUncOrNetworkPath(rawPath, platform = process.platform) {
  const clean = stripWin32DevicePrefix(String(rawPath || '').trim());
  if (platform === 'win32') {
    return /^[\\/]{2}/.test(clean);
  }
  return clean.startsWith('\\\\');
}

/**
 * Parse extra media root directories from an array or delimiter-separated env string.
 */
export function parseMediaRoots(raw, delimiter = path.delimiter) {
  const items = Array.isArray(raw) ? raw : String(raw || '').split(delimiter);
  const out = [];
  for (const item of items) {
    let entry = String(item || '').trim();
    if (!entry) continue;
    if (
      entry.length >= 2 &&
      ((entry.startsWith('"') && entry.endsWith('"')) ||
        (entry.startsWith("'") && entry.endsWith("'")))
    ) {
      entry = entry.slice(1, -1).trim();
    }
    if (!entry || entry.includes('\0')) continue;
    out.push(entry);
  }
  return out;
}

/**
 * Verify `targetPath` resides inside `rootPath` (inclusive).
 * Uses `rel !== '..' && !rel.startsWith('..' + sep)` so sibling prefix overlaps
 * (`alice-evil` vs `alice`) are rejected without rejecting valid child names like `..shots`.
 */
export function isPathWithinRoot(targetPath, rootPath, platform = process.platform) {
  if (!targetPath || !rootPath) return false;
  const targetStr = String(targetPath);
  const rootStr = String(rootPath);
  if (targetStr.includes('\0') || rootStr.includes('\0')) return false;

  if (platform === 'win32') {
    const cleanRoot = stripWin32DevicePrefix(rootStr);
    const cleanTarget = stripWin32DevicePrefix(targetStr);
    const normRoot = path.win32.resolve(cleanRoot).toLowerCase();
    const normTarget = path.win32.resolve(cleanTarget).toLowerCase();
    const rel = path.win32.relative(normRoot, normTarget);
    return rel === '' || (rel !== '..' && !rel.startsWith('..\\') && !path.win32.isAbsolute(rel));
  }

  const normRoot = path.posix.resolve(rootStr);
  const normTarget = path.posix.resolve(targetStr);
  const rel = path.posix.relative(normRoot, normTarget);
  return rel === '' || (rel !== '..' && !rel.startsWith('../') && !path.posix.isAbsolute(rel));
}

function decodeFileUriForPlatform(urlObj, platform) {
  if (platform === process.platform) {
    return fileURLToPath(urlObj);
  }
  const decodedPath = decodeURIComponent(urlObj.pathname);
  if (platform === 'win32') {
    if (!/^\/[A-Za-z]:\//.test(decodedPath)) {
      throw new Error('Windows file:// URI must include drive letter');
    }
    return decodedPath.slice(1).replace(/\//g, '\\');
  }
  return decodedPath;
}

/**
 * Normalize and validate a `/api/media?path=` query parameter (local absolute path or local `file://` URI).
 * Rejects remote-host `file://attacker/...` URIs to prevent Windows UNC/SMB probing.
 */
export function normalizeMediaQueryPath(rawQueryPath, platform = process.platform) {
  const trimmed = String(rawQueryPath || '').trim();
  if (!trimmed || trimmed.includes('\0')) {
    return { ok: false, status: 400, error: 'Valid absolute path query parameter is required' };
  }

  let filePath = trimmed;
  if (/^file:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      if (u.protocol !== 'file:' || (u.hostname && u.hostname.toLowerCase() !== 'localhost')) {
        return { ok: false, status: 400, error: 'Invalid file:// media URI' };
      }
      filePath = decodeFileUriForPlatform(u, platform);
    } catch {
      return { ok: false, status: 400, error: 'Invalid file:// media URI' };
    }
  }

  if (!filePath || filePath.includes('\0')) {
    return { ok: false, status: 400, error: 'Valid absolute path query parameter is required' };
  }

  const isAbs = platform === 'win32' ? path.win32.isAbsolute(filePath) : path.posix.isAbsolute(filePath);
  if (!isAbs) {
    return { ok: false, status: 400, error: 'Valid absolute path query parameter is required' };
  }

  return { ok: true, filePath };
}

/**
 * Build the deduplicated list of allowed canonical root directories for `/api/media`.
 */
export async function resolveSafeRoots({
  extraRoots = [],
  includeDefaults = true,
  platform = process.platform,
  homedir = os.homedir(),
  tmpdir = os.tmpdir(),
} = {}) {
  const defaults = includeDefaults
    ? [homedir, tmpdir, ...(platform === 'win32' ? [] : ['/tmp'])]
    : [];
  const candidates = [...defaults, ...(Array.isArray(extraRoots) ? extraRoots : [])];
  const pathImpl = platform === 'win32' ? path.win32 : path.posix;
  const out = [];
  const seen = new Set();

  for (const candidate of candidates) {
    const clean = String(candidate || '').trim();
    if (!clean || clean.includes('\0')) continue;
    if (platform === 'win32') {
      if (isWin32DeviceNamespace(clean)) continue;
      const stripped = stripWin32DevicePrefix(clean);
      const isWinAbs = /^[A-Za-z]:[\\/]/.test(stripped) || isUncOrNetworkPath(clean, 'win32');
      if (!isWinAbs) continue;
    } else if (!path.posix.isAbsolute(clean)) {
      continue;
    }
    let resolved;
    try {
      resolved = await fs.realpath(clean);
    } catch {
      resolved = pathImpl.resolve(clean);
    }
    const key = platform === 'win32' ? stripWin32DevicePrefix(resolved).toLowerCase() : resolved;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(resolved);
    }
  }

  return out;
}

/**
 * Resolve migrated v0.2.x attachment paths (`.../uploads/<basename>`) against the current `uploadsFallbackDir`.
 * Returns `{ status: 'ok', resolvedPath }`, `{ status: 'forbidden' }` on boundary escape, or `{ status: 'miss' }`.
 */
async function resolveLegacyUploadFallback(rawPath, uploadsFallbackDir) {
  const cleanUploadsDir = String(uploadsFallbackDir || '').trim();
  if (!cleanUploadsDir || cleanUploadsDir.includes('\0')) {
    return { status: 'miss' };
  }
  if (process.platform === 'win32' && isWin32DeviceNamespace(cleanUploadsDir)) {
    return { status: 'miss' };
  }

  const parentDirName = path.basename(path.dirname(rawPath)).toLowerCase();
  const baseName = path.basename(rawPath);
  if (
    parentDirName !== 'uploads' ||
    !LEGACY_UPLOAD_BASENAME_RE.test(baseName) ||
    baseName === '.' ||
    baseName.includes('..')
  ) {
    return { status: 'miss' };
  }

  let uploadsRealRoot;
  try {
    uploadsRealRoot = await fs.realpath(cleanUploadsDir);
  } catch {
    return { status: 'miss' };
  }

  let fallbackResolved;
  try {
    fallbackResolved = await fs.realpath(path.join(uploadsRealRoot, baseName));
  } catch {
    return { status: 'miss' };
  }

  if (!isPathWithinRoot(fallbackResolved, uploadsRealRoot)) {
    return { status: 'forbidden' };
  }

  return { status: 'ok', resolvedPath: fallbackResolved };
}

/**
 * Validate, boundary-check, resolve symlinks, and stat a requested local media file.
 */
export async function resolveAuthorizedMediaFile(
  rawQueryPath,
  { extraRoots = [], includeDefaults = true, uploadsFallbackDir = null, platform = process.platform } = {}
) {
  const trimmedRaw = String(rawQueryPath || '').trim();
  if (!trimmedRaw || trimmedRaw.includes('\0')) {
    return { ok: false, status: 400, error: 'Valid absolute path query parameter is required' };
  }
  if (platform !== 'win32' && !/^file:\/\//i.test(trimmedRaw) && isUncOrNetworkPath(trimmedRaw, platform)) {
    return { ok: false, status: 403, error: 'Access to remote network media paths is forbidden' };
  }

  const normalized = normalizeMediaQueryPath(trimmedRaw, platform);
  if (!normalized.ok) {
    return normalized;
  }

  const rawPath = normalized.filePath;
  const ext = path.extname(rawPath).toLowerCase();
  if (!ALLOWED_IMAGE_MIME.has(ext)) {
    return { ok: false, status: 403, error: 'Only allowed image extensions may be served' };
  }

  const roots = await resolveSafeRoots({ extraRoots, includeDefaults, platform });
  const lexicalResolved = path.resolve(rawPath);

  if (platform === 'win32' && isWin32DeviceNamespace(rawPath)) {
    return { ok: false, status: 403, error: 'Access to device namespace media paths is forbidden' };
  }

  // Block UNC / network share targets (including mixed-slash Win32 variants) before fs.realpath unless explicitly contained in a configured UNC root.
  if (
    (isUncOrNetworkPath(rawPath, platform) || isUncOrNetworkPath(lexicalResolved, platform)) &&
    !roots.some((root) => isUncOrNetworkPath(root, platform) && isPathWithinRoot(lexicalResolved, root, platform))
  ) {
    return { ok: false, status: 403, error: 'Access to remote network media paths is forbidden' };
  }

  let resolvedPath = null;
  try {
    resolvedPath = await fs.realpath(lexicalResolved);
  } catch {
    if (uploadsFallbackDir) {
      const fallback = await resolveLegacyUploadFallback(rawPath, uploadsFallbackDir);
      if (fallback.status === 'forbidden') {
        return { ok: false, status: 403, error: 'Access to requested media path is forbidden' };
      }
      if (fallback.status === 'ok') {
        resolvedPath = fallback.resolvedPath;
      }
    }
    if (!resolvedPath) {
      return { ok: false, status: 404, error: 'Media file not found' };
    }
  }

  const resolvedMime = ALLOWED_IMAGE_MIME.get(path.extname(resolvedPath).toLowerCase());
  if (!resolvedMime || !roots.some((root) => isPathWithinRoot(resolvedPath, root))) {
    return { ok: false, status: 403, error: 'Access to requested media path is forbidden' };
  }

  let st;
  try {
    st = await fs.stat(resolvedPath);
  } catch {
    return { ok: false, status: 404, error: 'Media file not found' };
  }
  if (!st.isFile()) {
    return { ok: false, status: 404, error: 'Media target is not a regular file' };
  }

  return {
    ok: true,
    resolvedPath,
    mimeType: resolvedMime,
    size: st.size,
  };
}
