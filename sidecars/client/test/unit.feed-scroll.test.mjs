/**
 * Per-Thread Scroll Reading Progress & Scroll Sovereignty Unit Tests.
 * Slices real scroll, feed-rendering, live-thinking, thread-switching, pagination,
 * send, SSE, and bootstrap handlers from web/app.js into a realistic fake-DOM VM sandbox
 * (modeling browser innerHTML scrollTop clamping, async scroll + rAF frame ordering,
 * ResizeObserver, and lazy image height expansion).
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_JS_PATH = path.resolve(__dirname, '..', 'web', 'app.js');

function createClassList(initial = []) {
  const classes = new Set(initial);
  return {
    add: (c) => classes.add(c),
    remove: (c) => classes.delete(c),
    toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
    contains: (c) => classes.has(c),
  };
}

function extractSlice(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  assert.ok(s !== -1, `Missing start marker: ${startMarker}`);
  const e = src.indexOf(endMarker, s);
  assert.ok(e !== -1, `Missing end marker: ${endMarker}`);
  return src.slice(s, e);
}

function createFakeElement(tagName, height = 100) {
  const attrs = new Map();
  const listeners = new Map();
  const el = {
    tagName: String(tagName || 'DIV').toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    title: '',
    disabled: false,
    _innerHTML: '',
    _imgEls: [],
    parentEl: null,
    children: [],
    offsetTop: 0,
    offsetHeight: height,
    clientHeight: 0,
    scrollTop: 0,
    classList: createClassList(),
    setAttribute: (k, v) => attrs.set(String(k), String(v)),
    getAttribute: (k) => (attrs.has(String(k)) ? attrs.get(String(k)) : null),
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch: (type, ev = {}) => {
      for (const fn of listeners.get(type) || []) fn(ev);
    },
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '.msg-image-card img' ? el._imgEls : []),
    remove() {
      if (this.parentEl) {
        const idx = this.parentEl.children.indexOf(this);
        if (idx !== -1) {
          this.parentEl.children.splice(idx, 1);
          this.parentEl._recomputeOffsets();
        }
        this.parentEl = null;
      }
    },
    appendChild(child) {
      child.parentEl = this;
      this.children.push(child);
      return child;
    },
    get innerHTML() {
      return this._innerHTML;
    },
    set innerHTML(val) {
      this._innerHTML = String(val || '');
      this._imgEls = [];
      if (this._innerHTML.includes('class="msg-image-card"')) {
        const img = createFakeElement('img', 0);
        img._row = this;
        this._imgEls.push(img);
      }
    },
  };
  return el;
}

function createFakeMessageFeed({ clientHeight = 400, rowHeight = 120, headerOffset = 60 } = {}) {
  const listeners = new Map();
  let _scrollTop = 0;
  let _innerHTML = '';
  let _scrollQueued = false;

  const feed = {
    clientHeight,
    children: [],
    _rowHeight: rowHeight,
    _headerOffset: headerOffset,
    _recomputeOffsets() {
      let y = this._headerOffset;
      for (const child of this.children) {
        child.offsetTop = y;
        y += Number(child.offsetHeight) || 0;
      }
    },
    get scrollHeight() {
      let total = this._headerOffset;
      for (const child of this.children) {
        total += Number(child.offsetHeight) || 0;
      }
      return Math.max(total, this.clientHeight);
    },
    get scrollTop() {
      return _scrollTop;
    },
    set scrollTop(val) {
      const maxTop = Math.max(0, this.scrollHeight - this.clientHeight);
      const next = Math.max(0, Math.min(maxTop, Number(val) || 0));
      if (next !== _scrollTop) {
        _scrollTop = next;
        _scrollQueued = true;
      }
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(val) {
      _innerHTML = String(val || '');
      this.children = [];
      if (_scrollTop !== 0) {
        _scrollTop = 0;
        _scrollQueued = true;
      }
    },
    appendChild(child) {
      child.parentEl = this;
      child.offsetHeight = child.className === 'load-older-wrap' ? 40 : Number(child.offsetHeight) || this._rowHeight;
      this.children.push(child);
      this._recomputeOffsets();
      return child;
    },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    flushQueuedScroll() {
      if (!_scrollQueued) return;
      _scrollQueued = false;
      for (const fn of listeners.get('scroll') || []) fn();
    },
    dispatchScroll: () => {
      _scrollQueued = false;
      for (const fn of listeners.get('scroll') || []) fn();
    },
    userScrollTo(nextTop) {
      this.scrollTop = nextTop;
      this.dispatchScroll();
    },
  };
  return feed;
}

async function createScrollHarness({ apiImpl, clientHeight = 400, rowHeight = 120, headerOffset = 60 } = {}) {
  const appJs = await fs.readFile(APP_JS_PATH, 'utf8');

  const scrollHelpersSlice = extractSlice(
    appJs,
    '  function isNearBottom(el, threshold = 80) {',
    '\n  function buildBotAvatarInnerHtml('
  );
  const liveThinkingSlice = extractSlice(
    appJs,
    '  function renderLiveThinkingCard({ deferScroll = false } = {}) {',
    '\n  function markRunTerminal('
  );
  const selectAndOlderSlice = extractSlice(
    appJs,
    '  async function selectEntity(id) {',
    '\n  function getRosterItemLiveState('
  );
  const removeSlice = extractSlice(appJs, '  function removeBotFromState(botId) {', '\n  editRosterBtn.addEventListener(');
  const renderFeedSlice = extractSlice(appJs, '  // --- Message Feed Rendering ---', '\n  let activeLightboxPath =');
  const listenerSlice = extractSlice(
    appJs,
    "  messageFeedEl.addEventListener(\n    'scroll',",
    '\n  function applyThreadCleared('
  );
  const clearedSlice = extractSlice(
    appJs,
    '  function applyThreadCleared(threadId, entityPayload) {',
    '\n  function formatFileSize('
  );
  const submitSlice = extractSlice(
    appJs,
    '  async function submitUserText(rawText, attachments = [], opts = {}) {',
    '\n  // --- Composer Interactions ---'
  );
  const sseMessageAddedSlice = extractSlice(
    appJs,
    "    if (eventName === 'message_added') {",
    "\n    if (eventName === 'message_updated') {"
  );
  const bootstrapSlice = extractSlice(
    appJs,
    '  // --- Bootstrap & Snapshot Sync ---',
    '\n  let snapshotRefreshing = false;'
  );

  const messageFeedEl = createFakeMessageFeed({ clientHeight, rowHeight, headerOffset });
  const scrollToBottomBtn = createFakeElement('button', 32);
  scrollToBottomBtn.classList = createClassList(['hidden']);
  const scrollToBottomLabelEl = createFakeElement('span', 16);

  const rafQueue = [];
  const resizeCallbacks = [];
  class FakeResizeObserver {
    constructor(cb) {
      this._cb = cb;
      resizeCallbacks.push(cb);
    }
    observe() {}
    disconnect() {}
  }

  const state = {
    entities: [
      { id: 'chief', kind: 'chief', name: 'Chief', unread: 0 },
      { id: 'coder', kind: 'bot', name: 'Coder', unread: 0 },
      { id: 'writer', kind: 'bot', name: 'Writer', unread: 0 },
    ],
    messagesByThread: Object.create(null),
    threadPagination: Object.create(null),
    loadedThreads: new Set(['chief', 'coder']),
    activeId: 'chief',
    inspectorOpen: false,
    inspectorDirty: false,
    activeRuns: new Map(),
    terminalRunIds: new Set(),
    pendingPermissions: new Map(),
    permissionGrants: [],
    draftsByThread: new Map(),
    sendingThreads: new Map(),
    uploadingThreads: new Map(),
    scrollStateByThread: new Map(),
    renderedFeedThreadId: null,
    renderedFeedMsgCount: 0,
    traceOpenOverrides: new Map(),
    freshReplyThreads: new Map(),
    notifiedMessageIds: new Set(),
    notifiedPermIds: new Set(),
    bootstrapped: true,
    hasBootstrapData: true,
    authLocked: false,
    localSettings: { presets: [] },
    notificationSettings: {},
  };

  const makeMessages = (threadId, count, prefix = 'm') =>
    Array.from({ length: count }, (_, idx) => ({
      id: `${prefix}_${idx + 1}`,
      seq: idx + 10,
      threadId,
      role: idx % 2 === 0 ? 'user' : 'bot',
      text: `${threadId} message ${idx + 1}`,
      time: '10:00',
      meta: {},
    }));

  state.messagesByThread.chief = makeMessages('chief', 15, 'c');
  state.messagesByThread.coder = makeMessages('coder', 15, 'k');

  const sandbox = {
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Math,
    Date,
    JSON,
    Promise,
    setTimeout: () => 1,
    clearTimeout: () => {},
    requestAnimationFrame: (cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    },
    ResizeObserver: FakeResizeObserver,
    state,
    WEB_PAGE_SIZE: 50,
    isRestoringFeedScroll: false,
    restoreScrollSeq: 0,
    restoreScrollTimer: null,
    needsFeedScrollRestoreOnVisible: false,
    lastFeedClientHeight: clientHeight,
    lastSseEventAt: 0,
    DEFAULT_LOCAL_PRESETS: [],
    LAST_ACTIVE_STORAGE_KEY: 'agy_bot_last_active',
    messageFeedEl,
    scrollToBottomBtn,
    scrollToBottomLabelEl,
    sendMsgBtn: { disabled: false },
    composerInput: { value: '', scrollHeight: 40, style: { height: 'auto' } },
    mentionPopover: null,
    modelSwitcherPopoverEl: null,
    createModalBackdrop: { classList: createClassList(['hidden']) },
    newBotModelSelect: { value: '', innerHTML: '' },
    newBotLocalSelect: { value: '', innerHTML: '' },
    messengerShell: { classList: createClassList() },
    window: { localStorage: { setItem: () => {}, getItem: () => null } },
    document: {
      hidden: false,
      createElement: (tag) => createFakeElement(tag, rowHeight),
      getElementById: (id) => messageFeedEl.children.find((c) => c.id === id) || null,
    },
    t: (key, vars = {}) => (key === 'scrollNewMessages' ? `${vars.n} new` : key === 'scrollToBottom' ? 'Jump to latest' : key),
    getLocale: () => 'en',
    escapeHtml: (s) => String(s ?? ''),
    formatTodayDivider: () => 'Today',
    getLocalDayKey: (raw) => (raw ? String(raw).slice(0, 10) : null),
    formatDayDividerLabel: () => 'Today',
    formatMessageTime: (_iso, fallback = '') => String(fallback || '10:00'),
    formatFullLocalTimestamp: (raw) => (raw ? String(raw) : ''),
    formatMessageText: (s) => String(s ?? ''),
    getDisplayMessageText: (m) => String(m?.text || ''),
    extractLocalImages: () => [],
    buildMediaUrl: (p) => p,
    buildBotAvatarInnerHtml: () => '',
    renderEntityAvatarHtml: () => '',
    buildReasoningPanelHtml: () => '<div class="reasoning-panel"></div>',
    buildAcpModelOptionsHtml: () => '',
    buildLocalModelOptionsHtml: () => '',
    stripStreamingActionPrefix: (s) => s,
    normalizeEngine: () => 'acp',
    formatModelDisplay: () => 'model',
    formatFileSize: (n) => `${n} B`,
    nowHHMM: () => '10:00',
    parseMeta: (m) => (m && typeof m === 'object' ? m : {}),
    getEntity: (id) => state.entities.find((e) => e.id === id) || null,
    getActiveEntity: () => state.entities.find((e) => e.id === state.activeId) || null,
    getDisplayName: (e) => e?.name || '',
    getDisplayRole: () => '',
    getThreadMessages: (id) => {
      if (!state.messagesByThread[id]) state.messagesByThread[id] = [];
      return state.messagesByThread[id];
    },
    getThreadRuns: (id) => {
      const runs = Array.from(state.activeRuns.values()).filter((r) => r.threadId === id);
      return { runningRun: runs[0] || null, queuedRuns: runs.slice(1) };
    },
    getActiveRunForThread: (id) => Array.from(state.activeRuns.values()).find((r) => r.threadId === id) || null,
    upsertEntity: () => {},
    upsertMessage: (threadId, incomingMsg) => {
      if (!state.messagesByThread[threadId]) state.messagesByThread[threadId] = [];
      const list = state.messagesByThread[threadId];
      if (incomingMsg.id) {
        const idx = list.findIndex((m) => m.id === incomingMsg.id);
        if (idx !== -1) {
          list[idx] = { ...list[idx], ...incomingMsg };
          return false;
        }
      }
      list.push(incomingMsg);
      return true;
    },
    closeNotifSettingsPopover: () => {},
    saveActiveComposerDraft: () => {},
    restoreActiveComposerDraft: () => {},
    persistTextDrafts: () => {},
    getThreadDraft: () => ({ text: '', attachments: [] }),
    setThreadDraft: () => {},
    bumpThreadCounter: (map, id, delta) => {
      const next = (map.get(id) || 0) + delta;
      if (next <= 0) map.delete(id);
      else map.set(id, next);
    },
    syncComposerActionButtons: () => {},
    markThreadRead: () => {},
    isActivelyViewingThread: (id) => state.activeId === id,
    scheduleFreshReplyCleanup: () => {},
    dispatchAgentNotification: () => {},
    applyTheme: () => {},
    applyStaticChromeTranslations: () => {},
    refreshPermissionGrantsSectionDom: () => {},
    renderConnectionStatus: () => {},
    renderRoster: () => {},
    updateGlobalUnreadIndicators: () => {},
    renderChatHeader: () => {},
    renderScenarioBar: () => {},
    renderPermissionDock: () => {},
    renderRunStatusBanner: () => {},
    renderInspector: () => {},
    ensureElapsedTicker: () => {},
    ensureSseWatchdog: () => {},
    showToast: () => {},
    apiFetch: async (url, opts) => {
      if (apiImpl) return apiImpl(url, opts);
      return { ok: true };
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(
    [
      scrollHelpersSlice,
      liveThinkingSlice,
      selectAndOlderSlice,
      removeSlice,
      renderFeedSlice,
      listenerSlice,
      clearedSlice,
      submitSlice,
      bootstrapSlice,
      `function handleSseMessageAdded(payload) { const eventName = 'message_added';\n${sseMessageAddedSlice}\n}`,
    ].join('\n\n'),
    sandbox
  );

  function flushFrame() {
    messageFeedEl.flushQueuedScroll();
    while (rafQueue.length) {
      const cb = rafQueue.shift();
      cb();
    }
  }

  function triggerFeedResize(nextHeight) {
    messageFeedEl.clientHeight = nextHeight;
    for (const cb of resizeCallbacks) cb();
  }

  sandbox.renderMessageFeed(true);
  flushFrame();
  return {
    sandbox,
    state,
    messageFeedEl,
    scrollToBottomBtn,
    scrollToBottomLabelEl,
    makeMessages,
    flushFrame,
    triggerFeedResize,
  };
}

test('switching threads preserves per-thread reading progress and restores anchor position', async () => {
  const { sandbox, state, messageFeedEl, scrollToBottomBtn, flushFrame } = await createScrollHarness();

  const chiefMaxTop = messageFeedEl.scrollHeight - messageFeedEl.clientHeight;
  assert.equal(messageFeedEl.scrollTop, chiefMaxTop);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), true);

  messageFeedEl.userScrollTo(420);
  assert.equal(state.scrollStateByThread.get('chief').atBottom, false);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), false);

  await sandbox.selectEntity('coder');
  flushFrame();
  const coderMaxTop = messageFeedEl.scrollHeight - messageFeedEl.clientHeight;
  assert.equal(state.activeId, 'coder');
  assert.equal(messageFeedEl.scrollTop, coderMaxTop);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), true);

  await sandbox.selectEntity('chief');
  flushFrame();
  assert.equal(state.activeId, 'chief');
  assert.equal(messageFeedEl.scrollTop, 420);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), false);

  await sandbox.selectEntity('coder');
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, coderMaxTop);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), true);
});

test('sending a new message does not yank a scrolled-up reader, follows when at bottom, and isolates cross-thread sends', async () => {
  let resolveSlowSend;
  const { sandbox, state, messageFeedEl, flushFrame } = await createScrollHarness({
    apiImpl: async (url, opts) => {
      const body = JSON.parse(opts.body);
      if (body.text === 'slow-msg') {
        await new Promise((r) => {
          resolveSlowSend = r;
        });
      }
      return {
        userMessage: {
          id: `u_${body.text}`,
          role: 'user',
          text: body.text,
          time: '10:05',
          meta: {},
        },
      };
    },
  });

  messageFeedEl.userScrollTo(360);
  await sandbox.submitUserText('follow-up-while-reading');
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, 360);
  assert.equal(state.scrollStateByThread.get('chief').atBottom, false);

  await sandbox.selectEntity('coder');
  flushFrame();
  const beforeBottom = messageFeedEl.scrollHeight - messageFeedEl.clientHeight;
  assert.equal(messageFeedEl.scrollTop, beforeBottom);
  await sandbox.submitUserText('normal-at-bottom');
  flushFrame();
  const afterBottom = messageFeedEl.scrollHeight - messageFeedEl.clientHeight;
  assert.ok(afterBottom > beforeBottom);
  assert.equal(messageFeedEl.scrollTop, afterBottom);

  const pendingSend = sandbox.submitUserText('slow-msg');
  await sandbox.selectEntity('chief');
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, 360);
  resolveSlowSend();
  await pendingSend;
  flushFrame();
  assert.equal(state.activeId, 'chief');
  assert.equal(messageFeedEl.scrollTop, 360);
});

test('incoming SSE message_added preserves reading progress, counts unseen replies, and jump-to-bottom clears badge', async () => {
  const { sandbox, state, messageFeedEl, scrollToBottomBtn, scrollToBottomLabelEl, flushFrame } = await createScrollHarness();

  messageFeedEl.userScrollTo(300);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), false);
  assert.equal(scrollToBottomBtn.classList.contains('has-unread'), false);

  sandbox.handleSseMessageAdded({
    threadId: 'chief',
    message: { id: 'c_reply_1', role: 'bot', text: 'New reply 1', time: '10:06', meta: {} },
  });
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, 300);
  assert.equal(state.scrollStateByThread.get('chief').unseenBelowCount, 1);
  assert.equal(scrollToBottomBtn.classList.contains('has-unread'), true);
  assert.equal(scrollToBottomLabelEl.textContent, '1 new');

  await sandbox.selectEntity('coder');
  flushFrame();
  sandbox.handleSseMessageAdded({
    threadId: 'chief',
    message: { id: 'c_reply_2', role: 'bot', text: 'New reply 2', time: '10:07', meta: {} },
  });
  assert.equal(state.scrollStateByThread.get('chief').unseenBelowCount, 2);

  await sandbox.selectEntity('chief');
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, 300);
  assert.equal(scrollToBottomLabelEl.textContent, '2 new');

  scrollToBottomBtn.dispatch('click');
  flushFrame();
  const maxTop = messageFeedEl.scrollHeight - messageFeedEl.clientHeight;
  assert.equal(messageFeedEl.scrollTop, maxTop);
  assert.equal(state.scrollStateByThread.get('chief').atBottom, true);
  assert.equal(state.scrollStateByThread.get('chief').unseenBelowCount, 0);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), true);

  sandbox.handleSseMessageAdded({
    threadId: 'chief',
    message: { id: 'c_reply_3', role: 'bot', text: 'Follow at bottom', time: '10:08', meta: {} },
  });
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, messageFeedEl.scrollHeight - messageFeedEl.clientHeight);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), true);
});

test('scrollTop=0, loadOlderMessages pagination anchoring, and content-shrink normalization work cleanly', async () => {
  const { sandbox, state, messageFeedEl, scrollToBottomBtn, flushFrame } = await createScrollHarness({
    headerOffset: 60,
    apiImpl: async (url) => {
      if (url.includes('before=')) {
        return {
          messages: [
            { id: 'c_old_1', seq: 1, role: 'user', text: 'old 1', meta: {} },
            { id: 'c_old_2', seq: 2, role: 'bot', text: 'old 2', meta: {} },
            { id: 'c_old_3', seq: 3, role: 'user', text: 'old 3', meta: {} },
          ],
          hasMoreBefore: false,
          oldestCursor: '1',
        };
      }
      return { ok: true };
    },
  });

  state.threadPagination.chief = { hasMoreBefore: true, oldestCursor: '10', loading: false };
  sandbox.renderMessageFeed(true);
  flushFrame();

  // Scroll to exact top (0) above load-older button (40px) + first message c_1 (offsetTop = 100)
  messageFeedEl.userScrollTo(0);
  const topSaved = state.scrollStateByThread.get('chief');
  assert.equal(topSaved.anchorMsgId, 'id:c_1');
  assert.equal(topSaved.anchorOffset, -100);
  sandbox.renderMessageFeed(false);
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, 0, 'scrollTop=0 must not jump downward');

  // Click Load Older Messages: 3 rows (+360px) prepended AND load-older button (-40px) removed -> c_1 moves from 100 to 420 -> scrollTop = 320
  await sandbox.loadOlderMessages('chief');
  flushFrame();
  const c1El = messageFeedEl.children.find((c) => c.getAttribute('data-msg-id') === 'id:c_1');
  assert.equal(c1El.offsetTop, 60 + 3 * 120);
  assert.equal(messageFeedEl.scrollTop, c1El.offsetTop - 100);
  assert.equal(state.scrollStateByThread.get('chief').atBottom, false);

  // Shrink content into near-bottom range -> normalizes to atBottom=true & hides pill
  state.messagesByThread.chief = state.messagesByThread.chief.slice(0, 4);
  sandbox.renderMessageFeed(false);
  flushFrame();
  assert.equal(state.scrollStateByThread.get('chief').atBottom, true);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), true);
});

test('async scroll suppression, lazy image load (>80px), hidden pane recovery, dock resize, live-thinking removal, and snapshot sync', async () => {
  const { sandbox, state, messageFeedEl, scrollToBottomBtn, flushFrame, triggerFeedResize } = await createScrollHarness();

  // 1. Lazy image expands by +220px (>80px) while pinned at bottom -> re-pins cleanly
  state.messagesByThread.chief.push({
    id: 'c_img',
    role: 'bot',
    text: 'Here is a chart',
    time: '10:09',
    meta: { attachments: [{ kind: 'image', path: '/tmp/chart.png', name: 'chart.png' }] },
  });
  sandbox.renderMessageFeed(false);
  const lastRow = messageFeedEl.children[messageFeedEl.children.length - 1];
  lastRow.offsetHeight += 220;
  messageFeedEl._recomputeOffsets();
  flushFrame();
  assert.equal(state.scrollStateByThread.get('chief').atBottom, true);
  const imgEl = lastRow.querySelectorAll('.msg-image-card img')[0];
  assert.ok(imgEl);
  imgEl.dispatch('load');
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, messageFeedEl.scrollHeight - messageFeedEl.clientHeight);
  assert.equal(state.scrollStateByThread.get('chief').atBottom, true);

  // 2. Sibling dock shrinks clientHeight by 150px (>80px) while at bottom -> ResizeObserver keeps bottom pinned
  triggerFeedResize(250);
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, messageFeedEl.scrollHeight - 250);
  assert.equal(state.scrollStateByThread.get('chief').atBottom, true);
  triggerFeedResize(400);
  flushFrame();

  // 3. Hidden pane (clientHeight=0) + pre-ResizeObserver reveal SSE race -> preserves 420 (never clobbers to 0)
  messageFeedEl.userScrollTo(420);
  triggerFeedResize(0);
  sandbox.handleSseMessageAdded({
    threadId: 'chief',
    message: { id: 'c_bg_1', role: 'bot', text: 'Arrived while hidden', time: '10:10', meta: {} },
  });
  assert.equal(state.scrollStateByThread.get('chief').scrollTop, 420);
  assert.equal(state.scrollStateByThread.get('chief').unseenBelowCount, 1);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), true);
  messageFeedEl.clientHeight = 400;
  sandbox.handleSseMessageAdded({
    threadId: 'chief',
    message: { id: 'c_bg_2', role: 'bot', text: 'Arrived before ResizeObserver', time: '10:10', meta: {} },
  });
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, 420);
  assert.equal(state.scrollStateByThread.get('chief').unseenBelowCount, 2);
  triggerFeedResize(400);
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, 420);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), false);

  // 3b. Hide pane WITHOUT any intervening SSE render, simulate Chromium resetting scrollTop=0 on display:none, then reveal before ResizeObserver
  triggerFeedResize(0);
  messageFeedEl.scrollTop = 0;
  messageFeedEl.clientHeight = 400;
  sandbox.handleSseMessageAdded({
    threadId: 'chief',
    message: { id: 'c_bg_3', role: 'bot', text: 'Arrived after quiet hide/reveal', time: '10:10', meta: {} },
  });
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, 420);
  assert.equal(state.scrollStateByThread.get('chief').unseenBelowCount, 3);
  triggerFeedResize(400);
  flushFrame();
  assert.equal(messageFeedEl.scrollTop, 420);

  // 4. Live thinking card removal on short thread reconciles scroll button & atBottom
  state.messagesByThread.coder = [
    { id: 'k_1', role: 'user', text: 'short 1', meta: {} },
    { id: 'k_2', role: 'bot', text: 'short 2', meta: {} },
  ];
  await sandbox.selectEntity('coder');
  flushFrame();
  state.activeRuns.set('run_1', { runId: 'run_1', threadId: 'coder', botId: 'coder', thinking: 'long...' });
  sandbox.renderLiveThinkingCard();
  flushFrame();
  const liveRow = messageFeedEl.children.find((c) => c.id === 'live-thinking-row');
  liveRow.offsetHeight = 320;
  messageFeedEl._recomputeOffsets();
  messageFeedEl.userScrollTo(0);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), false);
  state.activeRuns.delete('run_1');
  sandbox.renderLiveThinkingCard();
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), true);
  assert.equal(state.scrollStateByThread.get('coder').atBottom, true);

  // 5. applyBootstrapData counts offline replies & clears remote-cleared threads without touching omitted threads
  sandbox.applyBootstrapData(
    {
      entities: state.entities,
      messagesByThread: {
        chief: [
          ...state.messagesByThread.chief,
          { id: 'c_offline_reply', role: 'bot', text: 'Missed while disconnected', time: '10:11', meta: {} },
        ],
        coder: [],
      },
    },
    { scrollToBottom: false }
  );
  flushFrame();
  assert.equal(state.scrollStateByThread.get('chief').unseenBelowCount, 4);
  assert.equal(state.scrollStateByThread.has('coder'), false);

  // 6. Deleting active bot preserves fallback Chief scroll; clearing Chief deletes scroll state
  sandbox.removeBotFromState('coder');
  flushFrame();
  assert.equal(state.activeId, 'chief');
  assert.equal(messageFeedEl.scrollTop, 420);
  sandbox.applyThreadCleared('chief', null);
  flushFrame();
  assert.equal(state.scrollStateByThread.has('chief'), false);
  assert.equal(scrollToBottomBtn.classList.contains('hidden'), true);
});
