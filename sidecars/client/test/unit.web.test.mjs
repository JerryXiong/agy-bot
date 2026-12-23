/**
 * Fast Frontend Contract & Plugin Hygiene Unit Tests.
 * Runs in <100ms with zero browser overhead to catch:
 *  - Missing or mismatched EN/ZH i18n keys or {var} placeholders
 *  - DOM ID drift between web/index.html and web/app.js
 *  - Missing CSS classes (e.g. avatar-circle / avatar-collage regressions)
 *  - Manifest / privacy leaks
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CLIENT_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(CLIENT_DIR, '..', '..');
const WEB_DIR = path.join(CLIENT_DIR, 'web');

function extractPlaceholders(str) {
  return [...String(str || '').matchAll(/\{([a-zA-Z0-9_]+)\}/g)]
    .map((m) => m[1])
    .sort();
}

test('i18n.js LOCALES.en and LOCALES.zh have 100% key and placeholder parity', async () => {
  const code = await fs.readFile(path.join(WEB_DIR, 'i18n.js'), 'utf8');
  const sandbox = {
    window: { localStorage: { getItem: () => null, setItem: () => {} } },
    navigator: { language: 'en-US' },
    document: { documentElement: { lang: 'en' } },
  };
  vm.runInNewContext(code, sandbox);

  const i18n = sandbox.window.AgyBotI18n;
  assert.ok(i18n && i18n.LOCALES);

  const enKeys = Object.keys(i18n.LOCALES.en);
  const zhKeys = Object.keys(i18n.LOCALES.zh);

  const missingInZh = enKeys.filter((k) => !(k in i18n.LOCALES.zh));
  const missingInEn = zhKeys.filter((k) => !(k in i18n.LOCALES.en));
  assert.deepEqual(missingInZh, [], `Missing keys in zh: ${missingInZh.join(', ')}`);
  assert.deepEqual(missingInEn, [], `Missing keys in en: ${missingInEn.join(', ')}`);

  for (const key of enKeys) {
    const enVal = i18n.LOCALES.en[key];
    const zhVal = i18n.LOCALES.zh[key];
    assert.ok(typeof enVal === 'string' && enVal.length > 0, `Empty en value for ${key}`);
    assert.ok(typeof zhVal === 'string' && zhVal.length > 0, `Empty zh value for ${key}`);
    assert.deepEqual(
      extractPlaceholders(enVal),
      extractPlaceholders(zhVal),
      `Placeholder mismatch for i18n key "${key}"`
    );
  }

  i18n.setLocale('zh');
  assert.equal(i18n.getLocale(), 'zh');
  assert.match(i18n.t('removedToast', { name: '技术官' }), /技术官/);
  assert.match(i18n.t('thinkingWaitingWarm'), /免冷启动/);
  assert.match(i18n.t('groupMemberCount', { n: 7 }), /7 位成员/);
  i18n.setLocale('en');
  assert.match(i18n.t('removedToast', { name: 'Coder' }), /Coder/);
  assert.match(i18n.t('thinkingWaitingWarm'), /Reusing warm ACP agent \(no cold start\)/);
  assert.match(i18n.t('groupMemberCount', { n: 7 }), /7 members/);
});

test('web/index.html, web/app.js, and web/styles.css share consistent IDs and CSS classes', async () => {
  const [html, appJs, stylesCss] = await Promise.all([
    fs.readFile(path.join(WEB_DIR, 'index.html'), 'utf8'),
    fs.readFile(path.join(WEB_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(WEB_DIR, 'styles.css'), 'utf8'),
  ]);

  // Collect every id="..." in index.html AND dynamic id="..." templates in app.js
  const definedIds = new Set();
  for (const src of [html, appJs]) {
    for (const m of src.matchAll(/\bid\s*=\s*["']([^"']+)["']/g)) {
      definedIds.add(m[1]);
    }
    for (const m of src.matchAll(/\.id\s*=\s*["']([^"']+)["']/g)) {
      definedIds.add(m[1]);
    }
  }

  const missingIds = [];
  for (const m of appJs.matchAll(/document\.getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)) {
    if (!definedIds.has(m[1])) {
      missingIds.push(m[1]);
    }
  }
  assert.deepEqual(missingIds, [], `getElementById targets missing from HTML/JS templates: ${missingIds.join(', ')}`);

  // Critical CSS classes must exist in styles.css
  const cssClasses = new Set([...stylesCss.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g)].map((m) => m[1]));
  const requiredClasses = [
    'avatar-circle',
    'avatar-img',
    'avatar-collage',
    'collage-cell',
    'drawer-avatar-actions',
    'avatar-color-swatches',
    'composer-attachments',
    'composer-att-chip',
    'msg-file-chip',
    'lang-toggle-btn',
    'theme-toggle-btn',
    'modal-tabs',
    'modal-tab-btn',
    'member-check-list',
    'member-check-item',
    'preset-pill',
    'local-endpoint-status',
    'permission-card',
    'roster-avatar-wrap',
    'typing-dots',
    'notif-settings-popover',
    'compact-back-badge',
    'in-app-notif-banner',
    'media-lightbox',
    'msg-image-card',
    'routing-trace-box',
    'creation-card',
    'load-older-btn',
    'pairing-card',
    'pairing-qr-box',
    'pairing-code-pill',
    'pairing-device-row',
    'qr-lightbox-card',
    'auth-gate-overlay',
    'message-feed-wrap',
    'scroll-to-bottom-btn',
  ];
  for (const cls of requiredClasses) {
    assert.ok(cssClasses.has(cls), `Required CSS class .${cls} missing from styles.css`);
  }

  // Ensure stale broken class names are never reintroduced
  assert.ok(!appJs.includes('group-mini-tile'));
  assert.ok(!appJs.includes('group-grid-avatar'));

  // Theme support & warm ACP / group header contracts
  assert.match(stylesCss, /:root\[data-theme=["']light["']\]/);
  assert.ok(appJs.includes('agy_bot_theme'));
  assert.ok(appJs.includes('/api/settings/theme'));
  assert.ok(appJs.includes('theme_updated'));
  assert.ok(appJs.includes('data.uiTheme'));
  assert.ok(appJs.includes('thinkingWaitingWarm'));
  assert.ok(appJs.includes('agyConversationId'));
  assert.ok(appJs.includes('terminalRunIds'));
  assert.ok(appJs.includes('markRunTerminal'));
  assert.ok(appJs.includes('notification_settings_updated'));
  assert.ok(appJs.includes('/api/settings/notifications'));
  assert.ok(appJs.includes('pendingReadThreads'));
  assert.ok(appJs.includes('evaluateBackgroundSsePolicy'));
  assert.ok(appJs.includes('computeDisplayedUnread'));
  assert.ok(appJs.includes('/api/pairing/codes'));
  assert.ok(appJs.includes('/api/auth/session'));
  assert.ok(appJs.includes('auth_revoked'));
  assert.ok(appJs.includes('loadOlderMessages'));
  assert.ok(appJs.includes('/api/settings/permission-grants'));
  assert.ok(appJs.includes('permission_grants_changed'));
  assert.ok(appJs.includes('permission_auto_granted'));
  assert.ok(appJs.includes('data-perm-remember="1"'));
  assert.ok(cssClasses.has('perm-grants-list'));
  assert.ok(cssClasses.has('perm-grant-row'));
});

test('web/app.js background SSE policy and focused-thread unread suppression enforce review invariants', async () => {
  const appJs = await fs.readFile(path.join(WEB_DIR, 'app.js'), 'utf8');

  const extractFn = (name) => {
    const start = appJs.indexOf(`function ${name}(`);
    assert.ok(start !== -1, `Expected ${name} in web/app.js`);
    let parenDepth = 0;
    let bodyStart = -1;
    for (let i = appJs.indexOf('(', start); i < appJs.length; i += 1) {
      if (appJs[i] === '(') parenDepth += 1;
      else if (appJs[i] === ')') {
        parenDepth -= 1;
        if (parenDepth === 0) {
          bodyStart = appJs.indexOf('{', i);
          break;
        }
      }
    }
    assert.ok(bodyStart !== -1, `Expected body for ${name}`);
    let depth = 0;
    for (let i = bodyStart; i < appJs.length; i += 1) {
      if (appJs[i] === '{') depth += 1;
      else if (appJs[i] === '}') {
        depth -= 1;
        if (depth === 0) return appJs.slice(start, i + 1);
      }
    }
    throw new Error(`Unclosed function ${name}`);
  };

  const sandbox = {};
  vm.runInNewContext(
    `${extractFn('evaluateBackgroundSsePolicy')}\n${extractFn('computeDisplayedUnread')}\nthis.evaluateBackgroundSsePolicy = evaluateBackgroundSsePolicy;\nthis.computeDisplayedUnread = computeDisplayedUnread;`,
    sandbox
  );

  const { evaluateBackgroundSsePolicy, computeDisplayedUnread } = sandbox;
  const desktopStandaloneBase = {
    notificationSettings: { enabled: true, desktop: true, scope: 'background_or_other' },
    notificationPermission: 'granted',
    hasSidecarToken: false,
    isEmbeddedFrame: false,
    isPrimaryAuxPort: false,
    isCompactViewport: false,
    isMobileOrTouch: false,
  };

  assert.equal(evaluateBackgroundSsePolicy(desktopStandaloneBase), true);
  assert.equal(evaluateBackgroundSsePolicy({ ...desktopStandaloneBase, notificationPermission: 'default' }), false);
  assert.equal(evaluateBackgroundSsePolicy({ ...desktopStandaloneBase, notificationPermission: 'denied' }), false);
  assert.equal(
    evaluateBackgroundSsePolicy({
      ...desktopStandaloneBase,
      notificationSettings: { enabled: true, desktop: false, scope: 'background_or_other' },
    }),
    false
  );
  assert.equal(
    evaluateBackgroundSsePolicy({
      ...desktopStandaloneBase,
      notificationSettings: { enabled: true, desktop: true, scope: 'muted' },
    }),
    false
  );
  assert.equal(evaluateBackgroundSsePolicy({ ...desktopStandaloneBase, hasSidecarToken: true }), false);
  assert.equal(evaluateBackgroundSsePolicy({ ...desktopStandaloneBase, isEmbeddedFrame: true }), false);
  assert.equal(evaluateBackgroundSsePolicy({ ...desktopStandaloneBase, isPrimaryAuxPort: true }), false);
  assert.equal(evaluateBackgroundSsePolicy({ ...desktopStandaloneBase, isCompactViewport: true }), false);
  assert.equal(evaluateBackgroundSsePolicy({ ...desktopStandaloneBase, isMobileOrTouch: true }), false);

  assert.equal(computeDisplayedUnread({ id: 'bot-a', unread: 2 }, { isActivelyViewing: true, pendingRead: false }), 0);
  assert.equal(computeDisplayedUnread({ id: 'bot-a', unread: 2 }, { isActivelyViewing: false, pendingRead: true }), 0);
  assert.equal(computeDisplayedUnread({ id: 'bot-a', unread: 2 }, { isActivelyViewing: false, pendingRead: false }), 2);

  const pollFnSrc = extractFn('startFallbackPoll');
  assert.match(pollFnSrc, /if\s*\(\s*fallbackPollTimer\s*\|\|\s*document\.hidden\s*\|\|\s*state\.sseConnected\s*\)\s*return;/);
  assert.ok(!pollFnSrc.includes('shouldKeepBackgroundSseAlive'), 'fallbackPollTimer must never run while document.hidden');

  const connectFnSrc = extractFn('connectSse');
  assert.match(connectFnSrc, /eventSource\.readyState === EventSource\.OPEN\)\s*\{\s*ensureSseWatchdog\(\);\s*return;/);
});

test('plugin manifests and codebase contain zero hardcoded secrets or personal traces', async () => {
  const [pluginRaw, sidecarRaw, mpRaw, engineLocalRaw, appJsRaw, indexHtmlRaw, i18nJsRaw, readmeRaw, readmeZhRaw, apiDocRaw, apiDocZhRaw] =
    await Promise.all([
      fs.readFile(path.join(REPO_ROOT, 'plugin.json'), 'utf8'),
      fs.readFile(path.join(CLIENT_DIR, 'sidecar.json'), 'utf8'),
      fs.readFile(path.join(REPO_ROOT, 'marketplace.json'), 'utf8'),
      fs.readFile(path.join(CLIENT_DIR, 'server', 'engine-local.mjs'), 'utf8'),
      fs.readFile(path.join(WEB_DIR, 'app.js'), 'utf8'),
      fs.readFile(path.join(WEB_DIR, 'index.html'), 'utf8'),
      fs.readFile(path.join(WEB_DIR, 'i18n.js'), 'utf8'),
      fs.readFile(path.join(REPO_ROOT, 'README.md'), 'utf8'),
      fs.readFile(path.join(REPO_ROOT, 'README_ZH.md'), 'utf8'),
      fs.readFile(path.join(REPO_ROOT, 'docs', 'API.md'), 'utf8'),
      fs.readFile(path.join(REPO_ROOT, 'docs', 'API_ZH.md'), 'utf8'),
    ]);

  const plugin = JSON.parse(pluginRaw);
  const sidecar = JSON.parse(sidecarRaw);
  const mp = JSON.parse(mpRaw);

  assert.equal(plugin.name, 'agy-bot');
  assert.equal(sidecar.has_web_ui, true);
  assert.equal(sidecar.env?.OMLX_API_KEY, undefined);
  assert.equal(mp.plugins[0].name, 'agy-bot');
  assert.equal(mp.plugins[0].source.type, 'archive');

  const combined = `${pluginRaw}\n${sidecarRaw}\n${mpRaw}`;
  assert.doesNotMatch(combined, /omlx123|500K|engine-resident|ConversationService/);

  const codeCombined = `${engineLocalRaw}\n${appJsRaw}\n${indexHtmlRaw}\n${i18nJsRaw}`;
  assert.doesNotMatch(codeCombined, /web-search-brave/i);

  const personalPortAndEnv = `${engineLocalRaw}\n${appJsRaw}\n${readmeRaw}\n${readmeZhRaw}\n${apiDocRaw}\n${apiDocZhRaw}`;
  assert.doesNotMatch(personalPortAndEnv, /8012|OMLX_API_KEY|OMLX_URL/);
});

test('web/app.js markdown table parser handles <br>, escaped pipes, inline code pipes, and alignments', async () => {
  const appJs = await fs.readFile(path.join(WEB_DIR, 'app.js'), 'utf8');

  const extractFn = (name) => {
    const start = appJs.indexOf(`function ${name}(`);
    assert.ok(start !== -1, `Expected ${name} in web/app.js`);
    let parenDepth = 0;
    let bodyStart = -1;
    for (let i = appJs.indexOf('(', start); i < appJs.length; i += 1) {
      if (appJs[i] === '(') parenDepth += 1;
      else if (appJs[i] === ')') {
        parenDepth -= 1;
        if (parenDepth === 0) {
          bodyStart = appJs.indexOf('{', i);
          break;
        }
      }
    }
    let depth = 0;
    for (let i = bodyStart; i < appJs.length; i += 1) {
      if (appJs[i] === '{') depth += 1;
      else if (appJs[i] === '}') {
        depth -= 1;
        if (depth === 0) return appJs.slice(start, i + 1);
      }
    }
    throw new Error(`Unclosed function ${name}`);
  };

  const sandbox = {
    IMAGE_EXT_RE: /\.(?:png|jpe?g|webp|gif|svg|avif)$/i,
    escapeHtml: (s) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;'),
    decodeFileUri: (u) => u,
  };
  vm.runInNewContext(
    [
      extractFn('formatInlineMarkdown'),
      extractFn('splitTableRow'),
      extractFn('isTableSeparator'),
      extractFn('parseTableAlignments'),
      extractFn('classifyMarkdownLine'),
      extractFn('renderMarkdownSegment'),
      'this.renderMarkdownSegment = renderMarkdownSegment;',
    ].join('\n'),
    sandbox
  );

  const md = [
    '对比如下：',
    '| 维度 | 方案 A | 方案 B |',
    '| :--- | :---: | --: |',
    '| 交通 | Line 1<br>Line 2<br/>Line 3 | `a|b` and x \\| y |',
    '| 备注 | `<br>` stays code | <b>raw</b> |',
  ].join('\n');

  const html = sandbox.renderMarkdownSegment(md);
  assert.match(html, /<p>对比如下：<\/p>/);
  assert.match(html, /<th style="text-align:center">方案 A<\/th>/);
  assert.match(html, /<th style="text-align:right">方案 B<\/th>/);
  assert.match(html, /<td style="text-align:center">Line 1<br>Line 2<br>Line 3<\/td>/);
  assert.match(html, /<td style="text-align:right"><code>a\|b<\/code> and x \| y<\/td>/);
  assert.match(html, /<td style="text-align:center"><code>&lt;br&gt;<\/code> stays code<\/td>/);
  assert.match(html, /<td style="text-align:right">&lt;b&gt;raw&lt;\/b&gt;<\/td>/);
});

test('renderMarkdownSegment uses unified block classification and always terminates on edge-case lines', async () => {
  const appJs = await fs.readFile(path.join(WEB_DIR, 'app.js'), 'utf8');
  const start = appJs.indexOf('  function formatInlineMarkdown(rawLine) {');
  const end = appJs.indexOf('\n  function formatTodayDivider(', start);
  assert.ok(start !== -1 && end !== -1, 'markdown parser block must be extractable');

  const fnCode = appJs.slice(start, end);
  const sandbox = {
    IMAGE_EXT_RE: /\.(png|jpe?g|webp|gif|svg|avif)$/i,
    decodeFileUri: (s) => s.replace(/^file:\/\//, ''),
    escapeHtml: (s) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;'),
  };
  vm.runInNewContext(`${fnCode}\nthis.formatMessageText = formatMessageText;`, sandbox);

  // Empty ordered/unordered list items that previously triggered an infinite loop
  const olHtml = sandbox.formatMessageText('1. first\n8. \n9. next');
  assert.match(olHtml, /<ol class="md-list md-ol"><li class="">first<\/li><li class=""><\/li><li class="">next<\/li><\/ol>/);

  const ulHtml = sandbox.formatMessageText('- \n  *   \n• item');
  assert.match(ulHtml, /<ul class="md-list md-ul"><li class=""><\/li><li class="md-li-sub"><\/li><li class="">item<\/li><\/ul>/);

  // Horizontal rule inside a list closes the list instead of being swallowed as a bullet
  const hrInList = sandbox.formatMessageText('- item\n- - - -\n- next');
  assert.match(hrInList, /<ul class="md-list md-ul"><li class="">item<\/li><\/ul><hr class="md-hr" \/><ul class="md-list md-ul"><li class="">next<\/li><\/ul>/);

  // Heading-like markers without body stay safe paragraphs
  const emptyHeading = sandbox.formatMessageText('### \n####\n8.\n| orphan |');
  assert.match(emptyHeading, /<p>### <br>####<br>8\.<br>\| orphan \|<\/p>/);

  // Exhaustive pairwise fuzz matrix across tricky markdown prefixes must always terminate fast
  const edgeLines = [
    '',
    ' ',
    '-',
    '- ',
    '  -   ',
    '* ',
    '• ',
    '1.',
    '1. ',
    '8. ',
    '12) ',
    '>',
    '> ',
    '#',
    '### ',
    '---',
    '- - - -',
    '* * *',
    '| a | b |',
    '| --- | --- |',
    'plain text',
  ];
  const t0 = performance.now();
  for (const a of edgeLines) {
    for (const b of edgeLines) {
      const out = sandbox.formatMessageText(`${a}\n${b}`);
      assert.equal(typeof out, 'string');
    }
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 200, `Pairwise markdown fuzz matrix should finish quickly, took ${elapsedMs.toFixed(1)}ms`);
});

test('extractLocalImages and formatInlineMarkdown support Windows multi-drive paths, file:// URIs, CJK boundaries, and ![alt](...)', async () => {
  const appJs = await fs.readFile(path.join(WEB_DIR, 'app.js'), 'utf8');
  const start = appJs.indexOf('  function decodeFileUri(rawUrl) {');
  const end = appJs.indexOf('\n  function splitTableRow(', start);
  assert.ok(start !== -1 && end !== -1, 'media/markdown helpers must be extractable');

  const slice = appJs.slice(start, end);
  const sandbox = {
    URL,
    SIDECAR_TOKEN: '',
    window: { location: { href: 'http://127.0.0.1:8790/' } },
    escapeHtml: (s) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;'),
  };
  vm.runInNewContext(
    `${slice}\nthis.decodeFileUri = decodeFileUri;\nthis.extractLocalImages = extractLocalImages;\nthis.formatInlineMarkdown = formatInlineMarkdown;`,
    sandbox
  );

  // Remote file:// authority must be rejected cleanly
  assert.equal(sandbox.decodeFileUri('file://evil.example/Users/alice/shot.png'), null);
  assert.equal(sandbox.decodeFileUri('file:///E:/Work/%E7%BB%93%E6%9E%9C.png'), 'E:/Work/结果.png');

  // Extraction across Windows drives, CJK punctuation, spaces/parentheses, file:// dedup, and HTTP non-false-match
  const sample = [
    '见图：D:\\Projects\\demo\\图表.png，另外看C:\\temp\\a.png；',
    'Markdown图片 ![架构图](E:\\Work Docs\\shot (1).png "预览") 和 [](file:///d:/Projects/demo/%E5%9B%BE%E8%A1%A8.png) ，',
    '反引号 `/Users/alice/sub/final.webp` 以及 `file:///tmp/quick.jpg` ，',
    '远程URL不应误识别为本地路径：https://example.com/Users/alice/remote.png 。',
    '远程SMB路径也不得提取：![x](file://192.0.2.1/Users/alice/evil.png)',
  ].join('\n');

  const images = sandbox.extractLocalImages(sample);
  assert.deepEqual(Array.from(images), [
    'E:\\Work Docs\\shot (1).png',
    'd:/Projects/demo/图表.png',
    '/Users/alice/sub/final.webp',
    '/tmp/quick.jpg',
    'C:\\temp\\a.png',
  ]);

  // Bare file:///C:/Users/... URI must extract cleanly without secondary /Users/... substring match
  assert.deepEqual(Array.from(sandbox.extractLocalImages('截图：file:///C:/Users/demo/%E6%88%AA%E5%9B%BE.png ，完成')), [
    'C:/Users/demo/截图.png',
  ]);

  // Inline Markdown: ![alt](...) must never leave a dangling '!' and must preserve filename fallback & security
  const renderedWinImg = sandbox.formatInlineMarkdown('![首页截图](D:\\Work\\home (1).png)');
  assert.ok(!renderedWinImg.startsWith('!'), `Leading ! must be consumed, got: ${renderedWinImg}`);
  assert.match(renderedWinImg, /class="md-file-ref md-image-ref"/);
  assert.match(renderedWinImg, /data-preview-image="D:\\Work\\home \(1\)\.png"/);
  assert.match(renderedWinImg, /<code>首页截图<\/code>/);

  const renderedEmptyAlt = sandbox.formatInlineMarkdown('![](file:///E:/out/%E6%88%AA%E5%9B%BE.png)');
  assert.ok(!renderedEmptyAlt.startsWith('!'));
  assert.match(renderedEmptyAlt, /data-preview-image="E:\/out\/截图\.png"/);
  assert.match(renderedEmptyAlt, /<code>截图\.png<\/code>/);

  const renderedBacktickFile = sandbox.formatInlineMarkdown('`E:\\caps\\panel.avif` and `file:///tmp/dot.png`');
  assert.match(renderedBacktickFile, /data-preview-image="E:\\caps\\panel\.avif"[^>]*><code>panel\.avif<\/code>/);
  assert.match(renderedBacktickFile, /data-preview-image="\/tmp\/dot\.png"[^>]*><code>dot\.png<\/code>/);

  const renderedHttpsImg = sandbox.formatInlineMarkdown('![badge](https://example.com/badge.png)');
  assert.ok(!renderedHttpsImg.startsWith('!'));
  assert.match(renderedHttpsImg, /<a class="md-link" href="https:\/\/example\.com\/badge\.png"/);

  const renderedRemoteFile = sandbox.formatInlineMarkdown('![smb](file://attacker.example/Users/a.png)');
  assert.doesNotMatch(renderedRemoteFile, /data-preview-image/);

  // Single-quoted titles, # in folder names (%23 / C#), balanced HTTPS parens, backtick safety, and pathological '[' latency
  const singleQuoteHtml = sandbox.formatInlineMarkdown("![shot](D:\\Work\\shot.png 'preview')");
  assert.match(singleQuoteHtml, /data-preview-image="D:\\Work\\shot\.png"/);
  const singleQuoteAnchor = sandbox.formatInlineMarkdown("[app.js](D:\\repo\\app.js#L10-L20 'single title')");
  assert.match(singleQuoteAnchor, /data-copy-path="D:\\repo\\app\.js"/);
  assert.match(singleQuoteAnchor, /#L10-L20/);

  assert.deepEqual(
    Array.from(sandbox.extractLocalImages('![c#](D:\\Projects\\C#\\shot.png) file:///D:/Projects/C%23/other.png')),
    ['D:\\Projects\\C#\\shot.png', 'D:/Projects/C#/other.png']
  );
  assert.match(sandbox.formatInlineMarkdown('![c#](file:///D:/Projects/C%23/shot.png)'), /data-preview-image="D:\/Projects\/C#\/shot\.png"/);

  assert.deepEqual(
    Array.from(sandbox.extractLocalImages('https://example.com/foo(bar)(/Users/alice/img.png)')),
    []
  );
  const httpsParenHtml = sandbox.formatInlineMarkdown('![badge](https://example.com/img(1).png)');
  assert.match(httpsParenHtml, /href="https:\/\/example\.com\/img\(1\)\.png"/);

  const codeWithMdLink = sandbox.formatInlineMarkdown('Use `[img](D:\\foo.png)` literally');
  assert.doesNotMatch(codeWithMdLink, /data-preview-image/);
  assert.match(codeWithMdLink, /<code>\[img\]\(D:\\foo\.png\)<\/code>/);

  // Markdown links with inline-code labels must expand backticks cleanly without leaking \u0000MD placeholders or nesting <button>
  const codeLabelFileLink = sandbox.formatInlineMarkdown('[`main.mjs`](file:///Users/alice/main.mjs#L42)');
  assert.doesNotMatch(codeLabelFileLink, /\u0000MD\d+\u0000/);
  assert.match(codeLabelFileLink, /data-copy-path="\/Users\/alice\/main\.mjs"[^>]*><code>main\.mjs<\/code><span class="md-file-line">#L42<\/span><\/button>/);

  const codeLabelImgLink = sandbox.formatInlineMarkdown('[`D:\\Work\\shot.png`](D:\\Work\\shot.png)');
  assert.doesNotMatch(codeLabelImgLink, /\u0000MD\d+\u0000/);
  assert.equal((codeLabelImgLink.match(/<button\b/g) || []).length, 1, 'Must never nest <button> inside <button>');
  assert.match(codeLabelImgLink, /data-preview-image="D:\\Work\\shot\.png"[^>]*><code>D:\\Work\\shot\.png<\/code><\/button>/);

  const codeLabelHttpLink = sandbox.formatInlineMarkdown('[Read `README.md` & `<tag>`](https://example.com/docs)');
  assert.doesNotMatch(codeLabelHttpLink, /\u0000MD\d+\u0000/);
  assert.match(codeLabelHttpLink, /<a class="md-link" href="https:\/\/example\.com\/docs"[^>]*>Read <code>README\.md<\/code> &amp; <code>&lt;tag&gt;<\/code><\/a>/);

  const t0 = performance.now();
  const nastyLine = `${'['.repeat(4000)}](C:\\${'a'.repeat(4000)}`;
  sandbox.extractLocalImages(nastyLine);
  sandbox.formatInlineMarkdown(nastyLine);
  assert.ok(performance.now() - t0 < 100, 'Pathological unmatched [ line should stay linear and fast');
});

test('web/app.js timestamp helpers format local dates, day dividers, weekdays, cross-year, and fallbacks', async () => {
  const code = await fs.readFile(path.join(WEB_DIR, 'app.js'), 'utf8');
  const start = code.indexOf('  const EN_SHORT_MONTHS =');
  const end = code.indexOf('  function parseMeta(');
  assert.ok(start !== -1 && end > start, 'Timestamp formatter block must exist in web/app.js');

  const slice = code.slice(start, end);
  let activeLang = 'zh';
  const sandbox = {
    window: {
      AgyBotI18n: {
        getLang: () => activeLang,
      },
    },
    document: { documentElement: { lang: 'zh' } },
    t: (key) => {
      if (key === 'dateToday') return activeLang === 'zh' ? '今天' : 'Today';
      if (key === 'dateYesterday') return activeLang === 'zh' ? '昨天' : 'Yesterday';
      return key;
    },
  };
  vm.runInNewContext(
    `${slice}
    this.getLocalDayKey = getLocalDayKey;
    this.formatFullLocalTimestamp = formatFullLocalTimestamp;
    this.formatMessageTime = formatMessageTime;
    this.formatDayDividerLabel = formatDayDividerLabel;
    this.formatRosterTime = formatRosterTime;`,
    sandbox
  );

  // Use local-time constructed Dates so test stays deterministic regardless of runner TZ
  const now = new Date(2026, 11, 16, 17, 0, 0); // Wed 2026-12-16 17:00
  const todayIso = new Date(2026, 11, 16, 11, 42, 15).toISOString();
  const yesterdayIso = new Date(2026, 11, 15, 0, 30, 0).toISOString();
  const threeDaysAgoIso = new Date(2026, 11, 13, 22, 13, 0).toISOString(); // Sun
  const tenDaysAgoIso = new Date(2026, 11, 6, 9, 5, 0).toISOString();
  const lastYearIso = new Date(2025, 11, 13, 13, 0, 0).toISOString();

  assert.equal(sandbox.getLocalDayKey(todayIso), '2026-12-16');
  assert.equal(sandbox.formatMessageTime(todayIso, '00:00', now), '11:42');
  assert.equal(sandbox.formatFullLocalTimestamp(todayIso), '2026-12-16 11:42:15');
  assert.equal(sandbox.formatDayDividerLabel(todayIso, now), '今天');
  assert.equal(sandbox.formatRosterTime(todayIso, '99:99', now), '11:42');

  assert.equal(sandbox.getLocalDayKey(yesterdayIso), '2026-12-15');
  assert.equal(sandbox.formatMessageTime(yesterdayIso, '', now), '昨天 00:30');
  assert.equal(sandbox.formatDayDividerLabel(yesterdayIso, now), '昨天');
  assert.equal(sandbox.formatRosterTime(yesterdayIso, '', now), '昨天');

  assert.equal(sandbox.formatDayDividerLabel(threeDaysAgoIso, now), '12月13日');
  assert.equal(sandbox.formatMessageTime(threeDaysAgoIso, '', now), '12/13 22:13');
  assert.equal(sandbox.formatRosterTime(threeDaysAgoIso, '', now), '周日');

  assert.equal(sandbox.formatDayDividerLabel(tenDaysAgoIso, now), '12月6日');
  assert.equal(sandbox.formatRosterTime(tenDaysAgoIso, '', now), '12/06');

  assert.equal(sandbox.formatDayDividerLabel(lastYearIso, now), '2025年12月13日');
  assert.equal(sandbox.formatMessageTime(lastYearIso, '', now), '2025/12/13 13:00');
  assert.equal(sandbox.formatRosterTime(lastYearIso, '', now), '2025/12/13');

  // Switch to EN
  activeLang = 'en';
  assert.equal(sandbox.formatDayDividerLabel(todayIso, now), 'Today');
  assert.equal(sandbox.formatDayDividerLabel(yesterdayIso, now), 'Yesterday');
  assert.equal(sandbox.formatMessageTime(yesterdayIso, '', now), 'Yesterday 00:30');
  assert.equal(sandbox.formatDayDividerLabel(threeDaysAgoIso, now), 'Dec 13');
  assert.equal(sandbox.formatRosterTime(threeDaysAgoIso, '', now), 'Sun');
  assert.equal(sandbox.formatDayDividerLabel(lastYearIso, now), 'Dec 13, 2025');
  assert.equal(sandbox.formatRosterTime(lastYearIso, '', now), '2025/12/13');

  // Empty / invalid ISO falls back cleanly
  assert.equal(sandbox.formatRosterTime('', '22:13', now), '22:13');
  assert.equal(sandbox.formatMessageTime('invalid', '22:13'), '22:13');
  assert.equal(sandbox.getLocalDayKey(''), null);
});

test('web UI wires local model limitation hints in switcher, inspector, and new-bot modal', async () => {
  const [appJs, indexHtml, stylesCss] = await Promise.all([
    fs.readFile(path.join(WEB_DIR, 'app.js'), 'utf8'),
    fs.readFile(path.join(WEB_DIR, 'index.html'), 'utf8'),
    fs.readFile(path.join(WEB_DIR, 'styles.css'), 'utf8'),
  ]);

  assert.match(indexHtml, /id="new-bot-local-limit-hint"/);
  assert.match(stylesCss, /\.local-limit-badge\s*\{/);
  assert.match(stylesCss, /\.local-limit-popover\s*\{/);
  assert.match(appJs, /renderLocalLimitBadgeHtml\(t\('localModelLimitShort'\)\)/);
  assert.match(appJs, /id="inspector-local-limit-hint"[\s\S]*renderLocalLimitBadgeHtml\(t\('localModelLimitHint'\)\)/);
  assert.match(appJs, /newBotLocalLimitHint\.querySelector\('\.local-limit-popover'\)/);
  assert.match(appJs, /newBotLocalLimitHint\.classList\.toggle\('hidden',\s*!isLocal\)/);
  assert.match(appJs, /localLimitHintEl\.classList\.toggle\('hidden',\s*!isLocal\)/);
});
