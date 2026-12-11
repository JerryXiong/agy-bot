/**
 * Media Boundary, Cross-Platform Path Normalization, and /api/media HTTP Sandbox Tests.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { startServer } from '../main.mjs';
import {
  ALLOWED_IMAGE_MIME,
  MEDIA_CSP_HEADER,
  isPathWithinRoot,
  isUncOrNetworkPath,
  isWin32DeviceNamespace,
  normalizeMediaQueryPath,
  parseMediaRoots,
  resolveAuthorizedMediaFile,
  resolveSafeRoots,
  stripWin32DevicePrefix,
} from '../server/media.mjs';

async function createTempDir(prefix = 'agy-bot-media-unit-') {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

test('media.mjs handles cross-platform boundaries, device prefixes, mediaRoots, and UNC/file:// guards', () => {
  assert.equal(ALLOWED_IMAGE_MIME.get('.png'), 'image/png');
  assert.equal(stripWin32DevicePrefix('\\\\?\\D:\\Work\\shot.png'), 'D:\\Work\\shot.png');
  assert.equal(stripWin32DevicePrefix('\\\\?\\UNC\\server\\share\\shot.png'), '\\\\server\\share\\shot.png');
  assert.equal(isUncOrNetworkPath('\\\\server\\share\\shot.png'), true);
  assert.equal(isUncOrNetworkPath('\\\\?\\UNC\\server\\share\\shot.png'), true);
  assert.equal(isUncOrNetworkPath('D:\\Work\\shot.png'), false);

  assert.deepEqual(parseMediaRoots(' "D:\\Projects" ; ; /Volumes/Work ; foo\u0000bar ', ';'), [
    'D:\\Projects',
    '/Volumes/Work',
  ]);
  assert.deepEqual(parseMediaRoots([' /tmp/a ', '', "'/var/b'"]), ['/tmp/a', '/var/b']);

  // Win32 case-insensitivity, device prefix normalization, valid ..shots dir, sibling collision, cross-drive
  assert.equal(isPathWithinRoot('d:\\Work\\out\\img.png', 'D:\\work', 'win32'), true);
  assert.equal(isPathWithinRoot('\\\\?\\d:\\Work\\img.png', 'D:\\work', 'win32'), true);
  assert.equal(isPathWithinRoot('D:\\work\\..shots\\img.png', 'D:\\work', 'win32'), true);
  assert.equal(isPathWithinRoot('D:\\work-evil\\img.png', 'D:\\work', 'win32'), false);
  assert.equal(isPathWithinRoot('E:\\work\\img.png', 'D:\\work', 'win32'), false);

  // POSIX sibling prefix, traversal, valid ..shots dir, and NUL byte
  assert.equal(isPathWithinRoot('/Users/alice/..shots/img.png', '/Users/alice', 'linux'), true);
  assert.equal(isPathWithinRoot('/Users/alice-evil/img.png', '/Users/alice', 'linux'), false);
  assert.equal(isPathWithinRoot('/Users/alice/../bob/img.png', '/Users/alice', 'linux'), false);
  assert.equal(isPathWithinRoot('/Users/alice/img\u0000.png', '/Users/alice', 'linux'), false);

  // Query normalization and remote file:// host rejection
  assert.deepEqual(normalizeMediaQueryPath('file:///D:/Work%20Dir/shot.png', 'win32'), {
    ok: true,
    filePath: 'D:\\Work Dir\\shot.png',
  });
  assert.deepEqual(normalizeMediaQueryPath('file://localhost/Users/demo/shot.png', 'linux'), {
    ok: true,
    filePath: '/Users/demo/shot.png',
  });
  assert.equal(normalizeMediaQueryPath('file://attacker.example/share/shot.png', 'win32').ok, false);
  assert.equal(normalizeMediaQueryPath('relative/shot.png', 'linux').ok, false);
  assert.equal(normalizeMediaQueryPath('/Users/demo/shot\u0000.png', 'linux').ok, false);
});

test('media.mjs blocks mixed-slash UNC, device namespaces, unscoped UNC roots, and non-absolute mediaRoots', async () => {
  assert.equal(stripWin32DevicePrefix('//?/D:/Work/shot.png'), 'D:/Work/shot.png');
  assert.equal(stripWin32DevicePrefix('/\\?/UNC/192.0.2.1/share/shot.png'), '\\\\192.0.2.1/share/shot.png');
  assert.equal(isWin32DeviceNamespace('\\\\.\\C:\\shot.png'), true);
  assert.equal(isWin32DeviceNamespace('\\\\?\\GLOBALROOT\\Device\\shot.png'), true);
  assert.equal(isUncOrNetworkPath('/\\192.0.2.1/share/shot.png', 'win32'), true);
  assert.equal(isUncOrNetworkPath('\\/192.0.2.1/share/shot.png', 'win32'), true);
  assert.equal(isUncOrNetworkPath('//tmp/shot.png', 'linux'), false);

  const safeRootsWin = await resolveSafeRoots({
    extraRoots: ['relative/dir', 'C:drive-relative', '\\rooted-no-drive', 'D:\\Allowed'],
    includeDefaults: false,
    platform: 'win32',
  });
  assert.deepEqual(safeRootsWin, ['D:\\Allowed']);

  const safeRootsPosix = await resolveSafeRoots({
    extraRoots: ['relative/dir', '/var/allowed'],
    includeDefaults: false,
    platform: 'linux',
  });
  assert.deepEqual(safeRootsPosix, ['/var/allowed']);

  // Configuring one trusted UNC root must NOT disable the pre-realpath guard for unrelated UNC servers
  const unrelatedUnc = await resolveAuthorizedMediaFile('\\\\192.0.2.1\\evil\\shot.png', {
    extraRoots: ['\\\\127.0.0.1\\trusted_share'],
    includeDefaults: false,
  });
  assert.equal(unrelatedUnc.ok, false);
  assert.equal(unrelatedUnc.status, 403);

  if (process.platform === 'win32') {
    for (const mixedUnc of [
      '/\\192.0.2.1/nonexistent_share/shot.png',
      '\\/192.0.2.1/nonexistent_share/shot.png',
      '/\\?/UNC/192.0.2.1/nonexistent_share/shot.png',
      '\\\\.\\C:\\shot.png',
    ]) {
      const blocked = await resolveAuthorizedMediaFile(mixedUnc, { includeDefaults: false });
      assert.equal(blocked.ok, false, `Expected failure for ${mixedUnc}`);
      assert.equal(blocked.status, 403, `Expected 403 pre-realpath block for ${mixedUnc}`);
    }
  }
});

test('/api/media serves dataDir & AGY_BOT_MEDIA_ROOTS (including file:// URIs), enforces SVG sandbox CSP, and blocks unlisted roots & UNC paths', async () => {
  const jail = await createTempDir('agy-bot-media-roots-');
  const dataDir = path.join(jail, 'data-dir');
  const allowedDir = path.join(jail, 'extra-media');
  const blockedDir = path.join(jail, 'unlisted-dir');
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(allowedDir, { recursive: true });
  await fs.mkdir(blockedDir, { recursive: true });

  const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const cjkSpacePng = path.join(allowedDir, 'folder 1', '截图 preview.png');
  await fs.mkdir(path.dirname(cjkSpacePng), { recursive: true });
  await fs.writeFile(cjkSpacePng, pngBytes);

  const dataDirPng = path.join(dataDir, 'local-shot.png');
  await fs.writeFile(dataDirPng, pngBytes);

  const svgPath = path.join(allowedDir, 'diagram.svg');
  await fs.writeFile(svgPath, '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');

  const outsidePng = path.join(blockedDir, 'secret.png');
  await fs.writeFile(outsidePng, pngBytes);

  const prevEnvRoots = process.env.AGY_BOT_MEDIA_ROOTS;
  process.env.AGY_BOT_MEDIA_ROOTS = allowedDir;

  const srv = await startServer({
    port: 0,
    standalonePort: 0,
    dataDir,
    includeDefaultMediaRoots: false,
    mockEngine: true,
  });

  try {
    // 1. file:// URI pointing to configured AGY_BOT_MEDIA_ROOTS with spaces & CJK
    const fileUriRes = await fetch(
      `${srv.url}api/media?path=${encodeURIComponent(pathToFileURL(cjkSpacePng).href)}`
    );
    assert.equal(fileUriRes.status, 200);
    assert.equal(fileUriRes.headers.get('content-type'), 'image/png');
    assert.equal(fileUriRes.headers.get('content-security-policy'), MEDIA_CSP_HEADER);
    assert.deepEqual(Buffer.from(await fileUriRes.arrayBuffer()), pngBytes);

    // 2. dataDir is automatically authorized
    const dataRes = await fetch(`${srv.url}api/media?path=${encodeURIComponent(dataDirPng)}`);
    assert.equal(dataRes.status, 200);

    // 3. SVG serves with sandboxed Content-Security-Policy
    const svgRes = await fetch(`${srv.url}api/media?path=${encodeURIComponent(svgPath)}`);
    assert.equal(svgRes.status, 200);
    assert.equal(svgRes.headers.get('content-type'), 'image/svg+xml');
    assert.match(svgRes.headers.get('content-security-policy') || '', /\bsandbox\b/);

    // 4. Unlisted root is forbidden even if file exists
    const forbiddenRes = await fetch(`${srv.url}api/media?path=${encodeURIComponent(outsidePng)}`);
    assert.equal(forbiddenRes.status, 403);

    // 5. Remote file:// host and UNC share are rejected immediately without network I/O
    const remoteFileRes = await fetch(
      `${srv.url}api/media?path=${encodeURIComponent('file://192.0.2.1/share/secret.png')}`
    );
    assert.equal(remoteFileRes.status, 400);

    const t0 = Date.now();
    const uncRes = await fetch(
      `${srv.url}api/media?path=${encodeURIComponent('\\\\192.0.2.1\\share\\secret.png')}`
    );
    assert.equal(uncRes.status, 403);
    assert.ok(Date.now() - t0 < 500, 'UNC guard should reject locally before filesystem lookup');
  } finally {
    if (prevEnvRoots === undefined) delete process.env.AGY_BOT_MEDIA_ROOTS;
    else process.env.AGY_BOT_MEDIA_ROOTS = prevEnvRoots;
    await srv.close();
    await fs.rm(jail, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
