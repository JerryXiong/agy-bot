/**
 * Per-Thread Composer Draft & Attachment Isolation Tests.
 * Slices real helper & lifecycle code from web/app.js into a Node VM sandbox.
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

function createClassList(initialHidden = true) {
  const classes = new Set(initialHidden ? ['hidden'] : []);
  return {
    add: (c) => classes.add(c),
    remove: (c) => classes.delete(c),
    toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
    contains: (c) => classes.has(c),
  };
}

function createStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    _raw: store,
  };
}

function extractSlice(src, startMarker, endMarker) {
  const s = src.indexOf(startMarker);
  assert.ok(s !== -1, `Missing start marker: ${startMarker}`);
  const e = src.indexOf(endMarker, s);
  assert.ok(e !== -1, `Missing end marker: ${endMarker}`);
  return src.slice(s, e);
}

async function createComposerHarness({ apiImpl, initialSessionStorage = null } = {}) {
  const appJs = await fs.readFile(APP_JS_PATH, 'utf8');

  const selectSlice = extractSlice(appJs, '  async function selectEntity(id) {', '\n  async function loadOlderMessages(');
  const removeSlice = extractSlice(appJs, '  function removeBotFromState(botId) {', '\n  editRosterBtn.addEventListener(');
  const composerSlice = extractSlice(appJs, '  function loadPersistedTextDrafts() {', '\n  mentionTriggerBtn.addEventListener(');
  const bootstrapSlice = extractSlice(
    appJs,
    '  function applyBootstrapData(data, { scrollToBottom = false } = {}) {',
    '\n  let snapshotRefreshing = false;'
  );

  const sessionStorage = createStorage();
  if (initialSessionStorage) {
    for (const [k, v] of Object.entries(initialSessionStorage)) {
      sessionStorage.setItem(k, v);
    }
  }
  const localStorage = createStorage();

  const inputListeners = new Map();
  const composerInput = {
    value: '',
    get scrollHeight() {
      if (this.value.includes('\n')) return 96;
      if (this.value.includes('@')) return 52;
      return 40;
    },
    style: { height: 'auto' },
    focused: false,
    addEventListener: (type, fn) => {
      if (!inputListeners.has(type)) inputListeners.set(type, []);
      inputListeners.get(type).push(fn);
    },
    dispatchInput: () => {
      for (const fn of inputListeners.get('input') || []) fn();
    },
    dispatchEnterKey: () => {
      let prevented = false;
      const ev = {
        key: 'Enter',
        shiftKey: false,
        isComposing: false,
        preventDefault: () => {
          prevented = true;
        },
      };
      for (const fn of inputListeners.get('keydown') || []) fn(ev);
      return prevented;
    },
    focus: () => {
      composerInput.focused = true;
    },
  };

  let attRemoveHandlers = [];
  const composerAttachmentsEl = {
    innerHTML: '',
    classList: createClassList(true),
    querySelectorAll: (sel) => {
      if (sel !== '[data-remove-att]') return [];
      const matches = Array.from(composerAttachmentsEl.innerHTML.matchAll(/data-remove-att="(\d+)"/g));
      attRemoveHandlers = matches.map((m) => {
        let clickFn = null;
        return {
          getAttribute: () => m[1],
          addEventListener: (ev, fn) => {
            if (ev === 'click') clickFn = fn;
          },
          click: () => clickFn && clickFn(),
        };
      });
      return attRemoveHandlers;
    },
  };

  let mentionItems = [];
  const mentionPopover = {
    innerHTML: '',
    classList: createClassList(true),
    querySelectorAll: (sel) => {
      if (sel !== '.mention-item') return [];
      const matches = Array.from(mentionPopover.innerHTML.matchAll(/data-mention-name="([^"]+)"/g));
      mentionItems = matches.map((m) => {
        let clickFn = null;
        return {
          getAttribute: () => m[1],
          addEventListener: (ev, fn) => {
            if (ev === 'click') clickFn = fn;
          },
          click: () => clickFn && clickFn(),
        };
      });
      return mentionItems;
    },
  };

  const entities = [
    { id: 'chief', kind: 'chief', name: 'chief', unread: 0 },
    { id: 'coder', kind: 'bot', name: 'coder', unread: 0 },
    { id: 'writer', kind: 'bot', name: 'writer', unread: 0 },
  ];

  const sandbox = {
    COMPOSER_DRAFTS_STORAGE_KEY: 'agy_bot_composer_drafts_v1',
    MAX_PERSISTED_TEXT_DRAFTS: 50,
    LAST_ACTIVE_STORAGE_KEY: 'agy_bot_last_active_id',
    WEB_PAGE_SIZE: 50,
    state: {
      entities,
      messagesByThread: Object.create(null),
      threadPagination: Object.create(null),
      loadedThreads: new Set(['chief', 'coder', 'writer']),
      activeId: 'chief',
      inspectorDirty: false,
      inspectorOpen: false,
      freshReplyThreads: new Map(),
      activeRuns: new Map(),
      terminalRunIds: new Set(),
      pendingPermissions: new Map(),
      permissionGrants: [],
      notifiedMessageIds: new Set(),
      notifiedPermIds: new Set(),
      bootstrapped: false,
      hasBootstrapData: false,
      localAvailable: false,
      localModels: [],
      localSettings: { presets: [] },
      notificationSettings: {},
      auth: {},
      authLocked: false,
      serverInstanceId: null,
      draftsByThread: new Map(),
      scrollStateByThread: new Map(),
      sendingThreads: new Map(),
      uploadingThreads: new Map(),
    },
    composerInput,
    composerAttachmentsEl,
    mentionPopover,
    sendMsgBtn: { disabled: false, addEventListener: () => {} },
    attachFileBtn: { disabled: false },
    messengerShell: { classList: createClassList(false) },
    modelSwitcherPopoverEl: { classList: createClassList(true) },
    window: { localStorage, sessionStorage },
    lastSseEventAt: 0,
    toasts: [],
    postedMessages: [],
    getEntity: (id) => sandbox.state.entities.find((e) => e.id === id) || null,
    getActiveEntity: () => sandbox.state.entities.find((e) => e.id === sandbox.state.activeId) || null,
    getDisplayName: (e) => e?.name || '',
    getDisplayRole: () => 'Specialist',
    getThreadRuns: () => ({ runningRun: null, queuedRuns: [] }),
    getLocale: () => 'en',
    t: (k) => k,
    escapeHtml: (s) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;'),
    buildMediaUrl: (p) => `http://127.0.0.1:8790/api/media?path=${encodeURIComponent(p)}`,
    formatFileSize: (n) => `${n} B`,
    readFileAsBase64: async () => 'AAAA',
    apiFetch: async (url, init) => {
      if (apiImpl) return apiImpl(url, init, sandbox);
      if (url.endsWith('/messages')) {
        const body = JSON.parse(init.body);
        sandbox.postedMessages.push({ url, body });
        return { userMessage: { id: body.clientMsgId, text: body.text } };
      }
      return {};
    },
    applyThreadCleared: () => {},
    upsertMessage: () => {},
    parseMeta: (m) => m,
    refreshPermissionGrantsSectionDom: () => {
      sandbox.permissionGrantsRefreshed = (sandbox.permissionGrantsRefreshed || 0) + 1;
    },
    ensureSseWatchdog: () => {},
    markThreadRead: () => {},
    isActivelyViewingThread: () => false,
    applyStaticChromeTranslations: () => {},
    renderConnectionStatus: () => {},
    ensureElapsedTicker: () => {},
    createModalBackdrop: { classList: createClassList(true) },
    newBotModelSelect: { value: '', innerHTML: '' },
    newBotLocalSelect: { value: '', innerHTML: '' },
    buildAcpModelOptionsHtml: () => '',
    buildLocalModelOptionsHtml: () => '',
    closeNotifSettingsPopover: () => {},
    renderRoster: () => {},
    updateGlobalUnreadIndicators: () => {},
    renderChatHeader: () => {},
    renderScenarioBar: () => {},
    renderMessageFeed: () => {
      sandbox.messageFeedRenderCount = (sandbox.messageFeedRenderCount || 0) + 1;
    },
    saveThreadScrollState: () => {},
    renderPermissionDock: () => {},
    renderRunStatusBanner: () => {},
    renderInspector: () => {},
    showToast: (m) => sandbox.toasts.push(m),
    getMentionItems: () => mentionItems,
    getAttRemoveButtons: () => attRemoveHandlers,
  };

  vm.runInNewContext(
    `${composerSlice}\n${selectSlice}\n${removeSlice}\n${bootstrapSlice}
     this.loadPersistedTextDrafts = loadPersistedTextDrafts;
     this.persistTextDrafts = persistTextDrafts;
     this.setThreadDraft = setThreadDraft;
     this.selectEntity = selectEntity;
     this.removeBotFromState = removeBotFromState;
     this.applyBootstrapData = applyBootstrapData;
     this.handleSendFromInput = handleSendFromInput;
     this.submitUserText = submitUserText;
     this.uploadComposerFiles = uploadComposerFiles;
     this.getThreadDraft = getThreadDraft;
     this.restoreActiveComposerDraft = restoreActiveComposerDraft;`,
    sandbox
  );

  return sandbox;
}

test('draft text & composer height stay isolated per thread and hide mentionPopover on switch', async () => {
  const h = await createComposerHarness();

  // Type multi-line text in Chief + open mention popover
  h.composerInput.value = 'Draft for chief\n@';
  h.composerInput.dispatchInput();
  assert.equal(h.composerInput.style.height, '96px');
  assert.equal(h.mentionPopover.classList.contains('hidden'), false);

  // Switch to Coder -> Chief draft saved, Coder starts clean, popover closed
  await h.selectEntity('coder');
  assert.equal(h.state.activeId, 'coder');
  assert.equal(h.composerInput.value, '');
  assert.equal(h.composerInput.style.height, '40px');
  assert.equal(h.mentionPopover.classList.contains('hidden'), true);

  // Type something in Coder, pick @writer mention
  h.composerInput.value = 'Coder task @';
  h.composerInput.dispatchInput();
  const writerBtn = h.getMentionItems().find((btn) => btn.getAttribute('data-mention-name') === 'writer');
  assert.ok(writerBtn);
  writerBtn.click();
  assert.equal(h.composerInput.value, 'Coder task @writer ');

  // Switch back to Chief -> Chief draft restored intact, height restored
  await h.selectEntity('chief');
  assert.equal(h.composerInput.value, 'Draft for chief\n@');
  assert.equal(h.composerInput.style.height, '96px');

  // Switch to Coder -> Coder draft restored intact
  await h.selectEntity('coder');
  assert.equal(h.composerInput.value, 'Coder task @writer ');

  // Sending Coder clears ONLY Coder's draft; Chief's draft survives
  h.handleSendFromInput();
  assert.equal(h.composerInput.value, '');
  assert.equal(h.getThreadDraft('coder').text, '');
  assert.equal(h.getThreadDraft('chief').text, 'Draft for chief\n@');
});

test('pending attachments & async uploads stay bound to the initiating thread', async () => {
  let resolveUpload;
  let uploadCount = 0;
  const h = await createComposerHarness({
    apiImpl: (url) => {
      if (url === '/api/uploads') {
        uploadCount += 1;
        if (uploadCount === 1) {
          return Promise.resolve({
            attachment: { path: '/tmp/chief.png', name: 'chief.png', kind: 'image', size: 100 },
          });
        }
        return new Promise((r) => {
          resolveUpload = r;
        });
      }
      return Promise.resolve({});
    },
  });

  // Upload finished while staying in Chief
  await h.uploadComposerFiles([{ name: 'chief.png', size: 100, type: 'image/png' }]);
  assert.match(h.composerAttachmentsEl.innerHTML, /chief\.png/);
  assert.equal(h.composerAttachmentsEl.classList.contains('hidden'), false);

  // Switch to Coder -> Chief attachment chip disappears
  await h.selectEntity('coder');
  assert.equal(h.composerAttachmentsEl.innerHTML, '');
  assert.equal(h.composerAttachmentsEl.classList.contains('hidden'), true);

  // Start async upload in Coder, switch to Writer BEFORE upload resolves
  const slowUpload = h.uploadComposerFiles([{ name: 'coder.png', size: 200, type: 'image/png' }]);
  await h.selectEntity('writer');
  resolveUpload({ attachment: { path: '/tmp/coder.png', name: 'coder.png', kind: 'image', size: 200 } });
  await slowUpload;

  // Writer must NOT see Coder's attachment chip
  assert.equal(h.composerAttachmentsEl.innerHTML, '');
  assert.equal(h.getThreadDraft('writer').attachments.length, 0);
  assert.equal(h.getThreadDraft('coder').attachments.length, 1);

  // Returning to Coder shows Coder's uploaded chip and lets removal work only on Coder
  await h.selectEntity('coder');
  assert.match(h.composerAttachmentsEl.innerHTML, /coder\.png/);
  h.getAttRemoveButtons()[0].click();
  assert.equal(h.getThreadDraft('coder').attachments.length, 0);
  assert.equal(h.getThreadDraft('chief').attachments.length, 1);
});

test('failed submit restores text & attachments to original thread without clobbering active composer', async () => {
  let rejectSend;
  const h = await createComposerHarness({
    apiImpl: (url) => {
      if (url.endsWith('/messages')) {
        return new Promise((_, rej) => {
          rejectSend = rej;
        });
      }
      return Promise.resolve({});
    },
  });

  h.state.draftsByThread.set('chief', {
    text: '',
    attachments: [{ path: '/tmp/a.png', name: 'a.png', kind: 'image', size: 50 }],
  });
  h.restoreActiveComposerDraft('chief');
  h.composerInput.value = 'Important Chief prompt';
  h.handleSendFromInput();

  // Switch to Coder and start typing while Chief send is in flight
  await h.selectEntity('coder');
  h.composerInput.value = 'Working in coder';
  h.composerInput.dispatchInput();

  // Chief request fails -> restores into Chief's draft bucket, leaves Coder's composer untouched
  rejectSend(new Error('network down'));
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(h.composerInput.value, 'Working in coder');
  assert.equal(h.getThreadDraft('chief').text, 'Important Chief prompt');
  assert.equal(h.getThreadDraft('chief').attachments.length, 1);

  // Switch back to Chief -> failed prompt & attachment reappear
  await h.selectEntity('chief');
  assert.equal(h.composerInput.value, 'Important Chief prompt');
  assert.match(h.composerAttachmentsEl.innerHTML, /a\.png/);
});

test('removeBotFromState deletes bot draft and restores fallback Chief draft; sessionStorage persists text drafts', async () => {
  const initialSaved = JSON.stringify({ chief: 'Saved chief draft', coder: 'Saved coder draft' });
  const h = await createComposerHarness({
    initialSessionStorage: { agy_bot_composer_drafts_v1: initialSaved },
  });

  h.loadPersistedTextDrafts();
  h.restoreActiveComposerDraft('chief');
  assert.equal(h.composerInput.value, 'Saved chief draft');

  await h.selectEntity('coder');
  assert.equal(h.composerInput.value, 'Saved coder draft');

  // Removing currently active coder deletes coder draft and restores chief's draft into composer
  h.removeBotFromState('coder');
  assert.equal(h.state.activeId, 'chief');
  assert.equal(h.composerInput.value, 'Saved chief draft');
  assert.equal(h.state.draftsByThread.has('coder'), false);

  const persisted = JSON.parse(h.window.sessionStorage.getItem('agy_bot_composer_drafts_v1'));
  assert.deepEqual(persisted, { chief: 'Saved chief draft' });
});

test('multi-file partial upload failure renders succeeded file immediately and isolates attach/send disabled buttons per thread', async () => {
  let rejectSecondUpload;
  let rejectChiefSend;
  let uploadSeq = 0;
  const h = await createComposerHarness({
    apiImpl: (url, init, sb) => {
      if (url === '/api/uploads') {
        uploadSeq += 1;
        if (uploadSeq === 1) {
          return Promise.resolve({
            attachment: { path: '/tmp/ok.png', name: 'ok.png', kind: 'image', size: 120 },
          });
        }
        return new Promise((_, rej) => {
          rejectSecondUpload = rej;
        });
      }
      if (url.endsWith('/messages')) {
        const body = JSON.parse(init.body);
        sb.postedMessages.push({ url, body });
        if (url.includes('/chief/')) {
          return new Promise((_, rej) => {
            rejectChiefSend = rej;
          });
        }
        return Promise.resolve({ userMessage: { id: body.clientMsgId, text: body.text } });
      }
      return Promise.resolve({});
    },
  });

  // 1. Multi-file upload where file 1 succeeds and file 2 stalls/fails -> file 1 renders immediately, button state isolated
  const uploadPromise = h.uploadComposerFiles([
    { name: 'ok.png', size: 120, type: 'image/png' },
    { name: 'fail.png', size: 150, type: 'image/png' },
  ]);
  await new Promise((r) => setTimeout(r, 0));
  assert.match(h.composerAttachmentsEl.innerHTML, /ok\.png/);
  assert.equal(h.attachFileBtn.disabled, true);

  await h.selectEntity('coder');
  assert.equal(h.attachFileBtn.disabled, false);

  await h.selectEntity('chief');
  assert.equal(h.attachFileBtn.disabled, true);
  rejectSecondUpload(new Error('upload failed'));
  await uploadPromise;
  assert.equal(h.attachFileBtn.disabled, false);
  assert.match(h.composerAttachmentsEl.innerHTML, /ok\.png/);

  // 2. Per-thread sendMsgBtn & Enter key guard: sending in Chief locks Chief but allows Coder to send
  h.composerInput.value = 'Slow chief msg';
  h.composerInput.dispatchEnterKey();
  assert.equal(h.sendMsgBtn.disabled, true);
  assert.equal(h.postedMessages.length, 1);

  // Duplicate Enter in Chief while in flight must NOT dispatch a second POST
  h.composerInput.value = 'Second msg';
  h.composerInput.dispatchEnterKey();
  assert.equal(h.postedMessages.length, 1);

  await h.selectEntity('coder');
  assert.equal(h.sendMsgBtn.disabled, false);
  h.composerInput.value = 'Fast coder msg';
  h.composerInput.dispatchEnterKey();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(h.postedMessages.length, 2);

  // Switching back to Chief still sees Chief locked until Chief's request settles
  await h.selectEntity('chief');
  assert.equal(h.sendMsgBtn.disabled, true);

  // User already typed 'Second msg' before failure: only attachments (ok.png) are restored without overwriting new text
  h.mentionPopover.classList.remove('hidden');
  rejectChiefSend(new Error('timeout'));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(h.sendMsgBtn.disabled, false);
  assert.equal(h.composerInput.value, 'Second msg');
  assert.match(h.composerAttachmentsEl.innerHTML, /ok\.png/);
  assert.equal(h.mentionPopover.classList.contains('hidden'), false);
});

test('LRU sessionStorage persistence keeps newest 50 drafts, trims on QuotaExceededError, and handles failed-then-recovered bootstrap', async () => {
  const h = await createComposerHarness({
    apiImpl: () => Promise.reject(new Error('boom')),
  });

  // 1. LRU eviction: creating 52 drafts retains bot_3..bot_52 (drops oldest bot_1, bot_2)
  for (let i = 1; i <= 52; i += 1) {
    h.setThreadDraft(`bot_${i}`, { text: `draft_${i}` });
  }
  const saved50 = JSON.parse(h.window.sessionStorage.getItem('agy_bot_composer_drafts_v1'));
  assert.equal(Object.keys(saved50).length, 50);
  assert.equal(saved50.bot_1, undefined);
  assert.equal(saved50.bot_2, undefined);
  assert.equal(saved50.bot_52, 'draft_52');

  // 2. QuotaExceededError handling drops oldest drafts so new clears/updates never freeze stale storage
  const realSetItem = h.window.sessionStorage.setItem;
  h.window.sessionStorage.setItem = (k, v) => {
    if (String(v).length > 120) {
      throw new Error('QuotaExceededError');
    }
    return realSetItem(k, v);
  };
  h.persistTextDrafts();
  const trimmed = JSON.parse(h.window.sessionStorage.getItem('agy_bot_composer_drafts_v1'));
  assert.ok(JSON.stringify(trimmed).length <= 120);
  assert.equal(trimmed.bot_52, 'draft_52');

  // 3. Recovery after failed bootstrap restores LAST_ACTIVE_STORAGE_KEY & saved draft, and opt-out quick-chip does not pollute draft
  h.window.sessionStorage.setItem = realSetItem;
  const h2 = await createComposerHarness({
    initialSessionStorage: {
      agy_bot_composer_drafts_v1: JSON.stringify({ chief: 'Chief saved', coder: 'Coder saved' }),
    },
    apiImpl: () => Promise.reject(new Error('send failed')),
  });
  h2.state.draftsByThread.set('orphan_gone', { text: '', attachments: [{ path: '/tmp/x.png', name: 'x.png', kind: 'image' }] });
  h2.state.bootstrapped = true; // simulate failed initial bootstrap()
  h2.state.hasBootstrapData = false;
  h2.window.localStorage.setItem('agy_bot_last_active_id', 'coder');
  h2.loadPersistedTextDrafts();

  h2.applyBootstrapData({
    entities: [
      { id: 'chief', kind: 'chief', name: 'chief', unread: 0 },
      { id: 'coder', kind: 'bot', name: 'coder', unread: 0 },
    ],
    messagesByThread: {},
    permissionGrants: [{ id: 'grant_1', signature: 'tool:read' }],
  });
  assert.equal(h2.state.activeId, 'coder');
  assert.equal(h2.composerInput.value, 'Coder saved');
  assert.equal(h2.state.draftsByThread.has('orphan_gone'), false);
  assert.equal(h2.state.permissionGrants.length, 1);
  assert.equal(h2.permissionGrantsRefreshed, 1);

  // Quick-chip opt-out restoreOnError:false leaves composer/draft untouched on network error
  await h2.submitUserText('Canned quick prompt', [], { restoreOnError: false });
  assert.equal(h2.composerInput.value, 'Coder saved');
});

test('initial applyBootstrapData never leaks deleted-thread draft into fallback or resurrects pruned draft', async () => {
  // 1a. Startup restored a draft for a thread that was deleted on another client -> fallback to chief must clear composer
  const h = await createComposerHarness({
    initialSessionStorage: {
      agy_bot_composer_drafts_v1: JSON.stringify({ deleted_bot: 'Secret for deleted bot' }),
    },
  });
  h.loadPersistedTextDrafts();
  h.state.activeId = 'deleted_bot';
  h.window.localStorage.setItem('agy_bot_last_active_id', 'deleted_bot');
  h.restoreActiveComposerDraft('deleted_bot');
  assert.equal(h.composerInput.value, 'Secret for deleted bot');

  h.applyBootstrapData({
    entities: [{ id: 'chief', kind: 'chief', name: 'chief', unread: 0 }],
    messagesByThread: {},
  });
  assert.equal(h.state.activeId, 'chief');
  assert.equal(h.composerInput.value, '');
  assert.equal(h.getThreadDraft('chief').text, '');
  assert.equal(h.state.draftsByThread.has('deleted_bot'), false);
  assert.equal(h.window.sessionStorage.getItem('agy_bot_composer_drafts_v1'), null);

  // 1b. Empty entities list prunes the restored draft and never resurrects it into storage
  const hEmpty = await createComposerHarness({
    initialSessionStorage: {
      agy_bot_composer_drafts_v1: JSON.stringify({ deleted_bot: 'Orphan draft' }),
    },
  });
  hEmpty.loadPersistedTextDrafts();
  hEmpty.state.activeId = 'deleted_bot';
  hEmpty.restoreActiveComposerDraft('deleted_bot');
  assert.equal(hEmpty.composerInput.value, 'Orphan draft');

  hEmpty.applyBootstrapData({ entities: [], messagesByThread: {} });
  assert.equal(hEmpty.composerInput.value, '');
  assert.equal(hEmpty.state.draftsByThread.has('deleted_bot'), false);
  assert.equal(hEmpty.window.sessionStorage.getItem('agy_bot_composer_drafts_v1'), null);
});

test('pre-bootstrap / authLocked send and upload guards preserve drafts, refcount concurrent uploads, and isolate feed scroll', async () => {
  let apiCalls = 0;
  const uploadResolvers = [];
  let resolveSend;
  const h = await createComposerHarness({
    initialSessionStorage: {
      agy_bot_composer_drafts_v1: JSON.stringify({ chief: 'Important unsent draft' }),
    },
    apiImpl: (url, init, sb) => {
      apiCalls += 1;
      if (url === '/api/uploads') {
        return new Promise((resolve) => {
          uploadResolvers.push(resolve);
        });
      }
      if (url.endsWith('/messages')) {
        const body = JSON.parse(init.body);
        sb.postedMessages.push({ url, body });
        return new Promise((resolve) => {
          resolveSend = resolve;
        });
      }
      return Promise.resolve({});
    },
  });

  h.loadPersistedTextDrafts();
  h.restoreActiveComposerDraft('chief');

  // 1. Pre-bootstrap (entities empty) must NOT wipe composer draft or call upload/send APIs
  const savedEntities = h.state.entities;
  h.state.entities = [];
  h.handleSendFromInput();
  await h.uploadComposerFiles([{ name: 'pre.png', size: 100, type: 'image/png' }]);
  assert.equal(apiCalls, 0);
  assert.equal(h.composerInput.value, 'Important unsent draft');
  assert.equal(h.getThreadDraft('chief').text, 'Important unsent draft');
  assert.equal(
    JSON.parse(h.window.sessionStorage.getItem('agy_bot_composer_drafts_v1')).chief,
    'Important unsent draft'
  );

  // 2. authLocked must ALSO preserve draft and block send/upload
  h.state.entities = savedEntities;
  h.state.authLocked = true;
  h.handleSendFromInput();
  await h.uploadComposerFiles([{ name: 'locked.png', size: 100, type: 'image/png' }]);
  assert.equal(apiCalls, 0);
  assert.equal(h.composerInput.value, 'Important unsent draft');
  h.state.authLocked = false;

  // 3. Concurrent uploads on the same thread maintain exact refcount (0 -> 1 -> 2 -> 1 -> 0)
  const up1 = h.uploadComposerFiles([{ name: 'u1.png', size: 100, type: 'image/png' }]);
  const up2 = h.uploadComposerFiles([{ name: 'u2.png', size: 100, type: 'image/png' }]);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(h.attachFileBtn.disabled, true);
  assert.equal(h.state.uploadingThreads.get('chief'), 2);
  uploadResolvers[0]({ attachment: { path: '/tmp/u1.png', name: 'u1.png', kind: 'image', size: 100 } });
  await up1;
  assert.equal(h.attachFileBtn.disabled, true);
  assert.equal(h.state.uploadingThreads.get('chief'), 1);
  uploadResolvers[1]({ attachment: { path: '/tmp/u2.png', name: 'u2.png', kind: 'image', size: 100 } });
  await up2;
  assert.equal(h.attachFileBtn.disabled, false);
  assert.equal(h.state.uploadingThreads.has('chief'), false);

  // 4. Switching away mid-send must NOT re-render/scroll the newly active thread's feed on response
  h.handleSendFromInput();
  await h.selectEntity('coder');
  const rendersBeforeResolve = h.messageFeedRenderCount || 0;
  resolveSend({ userMessage: { id: 'm1', text: 'Important unsent draft' } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(h.messageFeedRenderCount, rendersBeforeResolve);

  // 5. Prototype-key thread IDs round-trip cleanly through sessionStorage without polluting Object.prototype
  h.setThreadDraft('__proto__', { text: 'proto-safe' });
  h.setThreadDraft('constructor', { text: 'ctor-safe' });
  const raw = h.window.sessionStorage.getItem('agy_bot_composer_drafts_v1');
  h.state.draftsByThread.clear();
  h.loadPersistedTextDrafts();
  assert.equal(({}).polluted, undefined);
  assert.equal(h.getThreadDraft('constructor').text, 'ctor-safe');
  assert.ok(raw.includes('constructor'));
});
