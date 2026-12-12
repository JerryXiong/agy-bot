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
