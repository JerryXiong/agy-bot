(() => {
  'use strict';

  const { t, getLocale, setLocale } = window.AgyBotI18n;

  const ACP_MODEL_GROUPS = [
    {
      label: 'Gemini 4 Neon',
      options: [
        { value: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
        { value: 'gemini-4-neon-low', label: 'Gemini 4 Neon (Low)' },
        { value: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
        { value: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
      ],
    },
    {
      label: 'Gemini Helium',
      options: [
        { value: 'gemini-helium-medium', label: 'Gemini Helium (Medium)' },
        { value: 'gemini-helium-low', label: 'Gemini Helium (Low)' },
        { value: 'gemini-helium-high', label: 'Gemini Helium (High)' },
        { value: 'gemini-helium-xhigh', label: 'Gemini Helium (XHigh)' },
      ],
    },
    {
      label: 'Gemini 4 Hydrogen',
      options: [
        { value: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)' },
        { value: 'gemini-4-hydrogen-low', label: 'Gemini 4 Hydrogen (Low)' },
        { value: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' },
        { value: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen (XHigh)' },
      ],
    },
    {
      label: 'Gemini 4 Carbon',
      options: [
        { value: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)' },
        { value: 'gemini-4-carbon-low', label: 'Gemini 4 Carbon (Low)' },
        { value: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)' },
      ],
    },
    {
      label: 'Orchestrator',
      options: [
        { value: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
        { value: 'gemini-pro-orchestrator', label: 'Orchestrator (Carbon)' },
        { value: 'gemini-pro-orchestrator-argon', label: 'Orchestrator (Argon)' },
      ],
    },
    {
      label: 'Claude (Official ACP)',
      options: [
        { value: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
        { value: 'claude-sonnet-5-5-low', label: 'Claude Sonnet 5.5 (Low)' },
        { value: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
        { value: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
        { value: 'claude-opus-5-5-low', label: 'Claude Opus 5.5 (Low)' },
        { value: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
      ],
    },
    {
      label: 'Tier Aliases',
      options: [
        { value: 'pro', label: 'Pro (Auto)' },
        { value: 'flash', label: 'Flash (Auto)' },
        { value: 'flash_lite', label: 'Flash Lite (Fast)' },
      ],
    },
  ];

  const DEFAULT_LOCAL_PRESETS = [
    { id: 'omlx', label: 'oMLX', defaultUrl: 'http://127.0.0.1:8000' },
    { id: 'lmstudio', label: 'LM Studio', defaultUrl: 'http://127.0.0.1:1234' },
    { id: 'ollama', label: 'Ollama', defaultUrl: 'http://127.0.0.1:11434' },
    { id: 'custom', label: 'Custom', defaultUrl: 'http://127.0.0.1:8000' },
  ];

  const AVATAR_COLOR_THEMES = [
    { color: '#5EB5F7', bg1: '#1E3A5F', bg2: '#0F223A' },
    { color: '#10B981', bg1: '#133A2E', bg2: '#0A211A' },
    { color: '#F59E0B', bg1: '#422C10', bg2: '#271908' },
    { color: '#F472B6', bg1: '#461C36', bg2: '#291020' },
    { color: '#A78BFA', bg1: '#2E1F4F', bg2: '#1A112C' },
    { color: '#2DD4BF', bg1: '#123A36', bg2: '#09201E' },
  ];

  const LAST_ACTIVE_STORAGE_KEY = 'agy_bot_last_active_id';
  const COMPOSER_DRAFTS_STORAGE_KEY = 'agy_bot_composer_drafts_v1';
  const MAX_PERSISTED_TEXT_DRAFTS = 50;
  const THEME_STORAGE_KEY = 'agy_bot_theme';
  const ACP_MODEL_LABELS = new Map(
    ACP_MODEL_GROUPS.flatMap((g) => g.options.map((o) => [o.value, o.label]))
  );

  const state = {
    entities: [],
    messagesByThread: Object.create(null),
    loadedThreads: new Set(),
    activeId: 'chief',
    theme: 'dark',
    editMode: false,
    searchQuery: '',
    inspectorOpen: false,
    inspectorDirty: false,
    scenarioCollapsed: false,
    cloudEngine: 'none',
    acpAvailable: false,
    acpModels: [],
    notificationSettings: {
      enabled: true,
      sound: true,
      desktop: true,
      scope: 'background_or_other',
      notifyOnPermission: true,
    },
    freshReplyThreads: new Map(),
    notifiedMessageIds: new Set(),
    notifiedPermIds: new Set(),
    pendingReadThreads: new Set(),
    recheckReadThreads: new Set(),
    mockEngine: false,
    standaloneUrl: null,
    acpProxy: {
      mode: 'auto',
      customUrl: '',
      effectiveUrl: '',
      source: 'none',
      detectedUrl: '',
      reachable: true,
    },
    localSettings: {
      preset: 'omlx',
      baseUrl: 'http://127.0.0.1:8000',
      hasApiKey: false,
      apiKeyMasked: '',
      presets: DEFAULT_LOCAL_PRESETS,
    },
    localModels: [],
    localAvailable: false,
    activeRuns: new Map(),
    terminalRunIds: new Set(),
    pendingPermissions: new Map(),
    permissionGrants: [],
    scheduledJobs: [],
    scheduledJobRuns: [],
    scheduledJobApprovals: [],
    draftsByThread: new Map(),
    sendingThreads: new Map(),
    uploadingThreads: new Map(),
    traceOpenOverrides: new Map(),
    sseConnected: false,
    backendReachable: false,
    bootstrapped: false,
    hasBootstrapData: false,
    modalTab: 'bot',
    auth: {
      mode: 'remote_optional',
      isLocalHost: true,
      authenticated: false,
      via: null,
      device: null,
    },
    authLocked: false,
    authLockReason: '',
    authGateTab: 'code',
    pairing: {
      loaded: false,
      loading: false,
      info: null,
      customUrl: '',
      activeQr: null,
      tokens: [],
      createdTokenOnce: null,
    },
    grokImport: {
      step: 1,
      promptLang: null,
      promptsByLang: Object.create(null),
      filename: '',
      preview: null,
      items: [],
      parsing: false,
      committing: false,
    },
    threadPagination: Object.create(null),
    scrollStateByThread: new Map(),
    renderedFeedThreadId: null,
    renderedFeedMsgCount: 0,
    serverInstanceId: null,
    lastSseEventId: null,
  };

  let svgSeq = 0;
  let eventSource = null;
  let sseSuperseded = false;
  let fallbackPollTimer = null;
  let elapsedTickerTimer = null;
  let toastTimer = null;
  let lastSseEventAt = 0;
  let sseWatchdogTimer = null;
  let audioCtx = null;
  let lastSoundAt = 0;
  let freshReplyCleanupTimer = null;
  let pairingQrTimer = null;
  let isRestoringFeedScroll = false;
  let restoreScrollSeq = 0;
  let restoreScrollTimer = null;
  let needsFeedScrollRestoreOnVisible = false;
  let lastFeedClientHeight = 0;
  const WEB_PAGE_SIZE = 50;

  const SIDECAR_TOKEN = new URLSearchParams(window.location.search).get('token') || '';
  const SSE_CLIENT_ID = (() => {
    const key = 'agy_bot_sse_client_id';
    try {
      const existing = window.sessionStorage?.getItem(key);
      if (existing) return existing;
      const created = `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      window.sessionStorage?.setItem(key, created);
      return created;
    } catch {
      return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    }
  })();

  // --- DOM Elements ---
  const messengerShell = document.getElementById('messenger-shell');
  const rosterScrim = document.getElementById('roster-scrim');
  const rosterListEl = document.getElementById('roster-list');
  const editRosterBtn = document.getElementById('edit-roster-btn');
  const notifToggleBtn = document.getElementById('notif-toggle-btn');
  const notifSettingsPopoverEl = document.getElementById('notif-settings-popover');
  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  const langToggleBtn = document.getElementById('lang-toggle-btn');
  const toggleSearchBtn = document.getElementById('toggle-search-btn');
  const rosterSearchWrap = document.getElementById('roster-search-wrap');
  const rosterSearchInput = document.getElementById('roster-search-input');
  const openCreateModalBtn = document.getElementById('open-create-modal-btn');
  const compactBackBtn = document.getElementById('compact-back-btn');
  const compactBackBadgeEl = document.getElementById('compact-back-badge');
  const compactBackLiveDotEl = document.getElementById('compact-back-live-dot');
  const inAppNotifStackEl = document.getElementById('in-app-notif-stack');

  const engineStatusBadgeEl = document.getElementById('engine-status-badge');
  const engineStatusTextEl = document.getElementById('engine-status-text');
  const sseStatusTextEl = document.getElementById('sse-status-text');
  const headerConnDotEl = document.getElementById('header-conn-dot');
  const standaloneLinkEl = document.getElementById('standalone-link');
  const standaloneLinkLabel = document.getElementById('standalone-link-label');

  const headerAvatarEl = document.getElementById('header-avatar');
  const headerTitleEl = document.getElementById('header-title');
  const headerBadgeEl = document.getElementById('header-badge');
  const headerModelPillEl = document.getElementById('header-model-pill');
  const modelSwitcherPopoverEl = document.getElementById('model-switcher-popover');
  const headerSubtitleEl = document.getElementById('header-subtitle');
  const restartSidecarBtn = document.getElementById('restart-sidecar-btn');
  const restartBtnLabel = document.getElementById('restart-btn-label');
  const inspectorBtnLabel = document.getElementById('inspector-btn-label');
  const inspectorDrawerTitle = document.getElementById('inspector-drawer-title');
  const scenarioBarEl = document.getElementById('scenario-bar');
  const messageFeedEl = document.getElementById('message-feed');
  const scrollToBottomBtn = document.getElementById('scroll-to-bottom-btn');
  const scrollToBottomLabelEl = document.getElementById('scroll-to-bottom-label');
  const permissionDockEl = document.getElementById('permission-dock');

  const runStatusBannerEl = document.getElementById('run-status-banner');
  const runStatusTextEl = document.getElementById('run-status-text');
  const cancelRunBtn = document.getElementById('cancel-run-btn');

  const composerInput = document.getElementById('composer-input');
  const sendMsgBtn = document.getElementById('send-msg-btn');
  const mentionTriggerBtn = document.getElementById('mention-trigger-btn');
  const mentionPopover = document.getElementById('mention-popover');
  const attachFileBtn = document.getElementById('attach-file-btn');
  const composerFileInput = document.getElementById('composer-file-input');
  const composerAttachmentsEl = document.getElementById('composer-attachments');

  const toggleInspectorBtn = document.getElementById('toggle-inspector-btn');
  const inspectorDrawer = document.getElementById('inspector-drawer');
  const closeInspectorBtn = document.getElementById('close-inspector-btn');
  const inspectorBody = document.getElementById('inspector-body');

  const createModalBackdrop = document.getElementById('create-modal-backdrop');
  const createModalTitleEl = document.getElementById('create-modal-title');
  const closeModalBtn = document.getElementById('close-modal-btn');
  const tabCreateBotBtn = document.getElementById('tab-create-bot');
  const tabCreateGroupBtn = document.getElementById('tab-create-group');
  const cancelModalBtn = document.getElementById('cancel-modal-btn');
  const cancelGroupModalBtn = document.getElementById('cancel-group-modal-btn');
  const createBotForm = document.getElementById('create-bot-form');
  const createGroupForm = document.getElementById('create-group-form');
  const newBotEngineEl = document.getElementById('new-bot-engine');
  const newBotModelPresetWrap = document.getElementById('new-bot-model-preset-wrap');
  const newBotLocalSelectWrap = document.getElementById('new-bot-local-select-wrap');
  const newBotLocalSelect = document.getElementById('new-bot-local-select');
  const newBotModelCustomWrap = document.getElementById('new-bot-model-custom-wrap');
  const newBotLocalHint = document.getElementById('new-bot-local-hint');
  const newBotLocalLimitHint = document.getElementById('new-bot-local-limit-hint');
  const newBotModelSelect = document.getElementById('new-bot-model-select');
  const newBotModelCustom = document.getElementById('new-bot-model-custom');
  const newBotAcpCustomWrap = document.getElementById('new-bot-acp-custom-wrap');
  const newBotAcpCustom = document.getElementById('new-bot-acp-custom');
  const submitCreateBtn = document.getElementById('submit-create-btn');
  const submitCreateGroupBtn = document.getElementById('submit-create-group-btn');
  const newGroupMembersListEl = document.getElementById('new-group-members-list');

  const mediaLightboxEl = document.getElementById('media-lightbox');
  const mediaLightboxImgEl = document.getElementById('media-lightbox-img');
  const mediaLightboxNameEl = document.getElementById('media-lightbox-name');
  const mediaLightboxDimsEl = document.getElementById('media-lightbox-dims');
  const mediaLightboxCopyBtn = document.getElementById('media-lightbox-copy');
  const mediaLightboxOpenLink = document.getElementById('media-lightbox-open');
  const mediaLightboxCloseBtn = document.getElementById('media-lightbox-close');
  const mediaLightboxStageEl = document.getElementById('media-lightbox-stage');
  const mediaLightboxErrEl = document.getElementById('media-lightbox-error');

  const qrLightboxModalEl = document.getElementById('qr-lightbox-modal');
  const qrLightboxTitleEl = document.getElementById('qr-lightbox-title');
  const qrLightboxCloseBtn = document.getElementById('qr-lightbox-close');
  const qrLightboxSvgEl = document.getElementById('qr-lightbox-svg');
  const qrLightboxCodeEl = document.getElementById('qr-lightbox-code');
  const qrLightboxUrlEl = document.getElementById('qr-lightbox-url');
  const qrLightboxCopyCodeBtn = document.getElementById('qr-lightbox-copy-code');
  const qrLightboxCopyUriBtn = document.getElementById('qr-lightbox-copy-uri');

  const grokImportModalEl = document.getElementById('grok-import-modal');
  const grokImportCloseBtn = document.getElementById('grok-import-close');
  const grokImportStep1Pill = document.getElementById('grok-import-step1-pill');
  const grokImportStep2Pill = document.getElementById('grok-import-step2-pill');
  const grokImportErrorEl = document.getElementById('grok-import-error');
  const grokImportStep1El = document.getElementById('grok-import-step1');
  const grokImportStep2El = document.getElementById('grok-import-step2');
  const grokImportLangZhBtn = document.getElementById('grok-import-lang-zh');
  const grokImportLangEnBtn = document.getElementById('grok-import-lang-en');
  const grokImportPromptPreEl = document.getElementById('grok-import-prompt-pre');
  const grokImportCopyPromptBtn = document.getElementById('grok-import-copy-prompt');
  const grokImportRawInputEl = document.getElementById('grok-import-raw-input');
  const grokImportUploadBtn = document.getElementById('grok-import-upload-btn');
  const grokImportFileInputEl = document.getElementById('grok-import-file-input');
  const grokImportFileBadgeEl = document.getElementById('grok-import-file-badge');
  const grokImportCancelBtn = document.getElementById('grok-import-cancel-btn');
  const grokImportPreviewBtn = document.getElementById('grok-import-preview-btn');
  const grokImportWarningsEl = document.getElementById('grok-import-warnings');
  const grokImportPreviewListEl = document.getElementById('grok-import-preview-list');
  const grokImportBackBtn = document.getElementById('grok-import-back-btn');
  const grokImportCommitBtn = document.getElementById('grok-import-commit-btn');

  const authGateOverlayEl = document.getElementById('auth-gate-overlay');
  const authGateTitleEl = document.getElementById('auth-gate-title');
  const authGateSubtitleEl = document.getElementById('auth-gate-subtitle');
  const authGateTabCodeBtn = document.getElementById('auth-gate-tab-code');
  const authGateTabTokenBtn = document.getElementById('auth-gate-tab-token');
  const authGateCodeFieldsEl = document.getElementById('auth-gate-code-fields');
  const authGateTokenFieldsEl = document.getElementById('auth-gate-token-fields');
  const authGateFormEl = document.getElementById('auth-gate-form');
  const authGateCodeInputEl = document.getElementById('auth-gate-code-input');
  const authGateDeviceInputEl = document.getElementById('auth-gate-device-input');
  const authGateTokenInputEl = document.getElementById('auth-gate-token-input');
  const authGateErrorEl = document.getElementById('auth-gate-error');
  const authGateSubmitBtn = document.getElementById('auth-gate-submit');

  const toastEl = document.getElementById('toast');

  // --- Utilities ---
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function decodeFileUri(rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== 'file:') return null;
      if (u.hostname && u.hostname.toLowerCase() !== 'localhost') return null;
      let filePath = decodeURIComponent(u.pathname);
      if (/^\/[A-Za-z]:\//.test(filePath)) {
        filePath = filePath.slice(1);
      }
      return filePath;
    } catch {
      return null;
    }
  }

  const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|svg|avif)$/i;
  const LOCAL_IMAGE_PATH_RE =
    /(?:^|[\s(（【「『《"'：:,，、;；\u4e00-\u9fff])((?:[A-Za-z]:[\\/]|\/(?:Users|home|tmp|var|private)\/)[^\s"'`<>()[\]，。；！？、）】」』》]+\.(?:png|jpe?g|webp|gif|svg|avif))/gi;
  const BARE_FILE_IMAGE_URI_RE =
    /file:\/\/(?:localhost)?\/(?:[A-Za-z]:\/|(?:Users|home|tmp|var|private)\/)[^\s"'`<>()[\]，。；！？、）】」』》]+\.(?:png|jpe?g|webp|gif|svg|avif)/gi;

  function buildMediaUrl(absPath) {
    const url = new URL('./api/media', window.location.href);
    url.searchParams.set('path', absPath);
    if (SIDECAR_TOKEN) {
      url.searchParams.set('token', SIDECAR_TOKEN);
    }
    return url.href;
  }

  function normalizeExtractedImagePath(rawTarget) {
    let candidate = String(rawTarget || '').trim();
    if (!candidate) return null;
    candidate = candidate.replace(/\s+(?:"[^"]*"|'[^']*')$/, '').trim();
    candidate = candidate
      .replace(/^<(.*)>$/, '$1')
      .replace(/^"(.*)"$/, '$1')
      .replace(/^'(.*)'$/, '$1')
      .trim();
    const isFileUri = /^file:\/\//i.test(candidate);
    if (isFileUri) {
      candidate = decodeFileUri(candidate);
      if (!candidate) return null;
    } else {
      candidate = candidate.replace(/#(L\d+(?:-L\d+)?)$/i, '').trim();
    }
    candidate = candidate.replace(/[.,;:!?。，；！？、）】」』》]+$/, '');
    const isAbs = /^(?:[A-Za-z]:[\\/]|\/(?:Users|home|tmp|var|private)\/)/.test(candidate);
    if (!isAbs || !IMAGE_EXT_RE.test(candidate)) return null;
    return candidate;
  }

  function extractLocalImages(text) {
    const found = [];
    const seen = new Set();
    const src = String(text || '');
    const addCandidate = (raw) => {
      const normalized = normalizeExtractedImagePath(raw);
      if (!normalized) return;
      const dedupKey = normalized
        .replace(/\\/g, '/')
        .replace(/^([A-Z]):/, (_, drive) => `${drive.toLowerCase()}:`);
      if (!seen.has(dedupKey)) {
        seen.add(dedupKey);
        found.push(normalized);
      }
    };

    let match;
    const mdLinkRe = /!?\[[^[\]\n]*\]\(((?:[^()\n]|\([^()\n]*\))+)\)/g;
    while ((match = mdLinkRe.exec(src)) !== null) {
      const target = match[1].trim();
      if (/^https?:\/\//i.test(target)) continue;
      addCandidate(target);
    }

    const backtickRe = /(?<!`)`([^`\n]+)`(?!`)/g;
    while ((match = backtickRe.exec(src)) !== null) {
      addCandidate(match[1]);
    }

    const httpStrippedSrc = src.replace(/https?:\/\/(?:[^\s"'`<>()[\]\n]|\([^\s()\n]*\))+/gi, ' ');
    BARE_FILE_IMAGE_URI_RE.lastIndex = 0;
    while ((match = BARE_FILE_IMAGE_URI_RE.exec(httpStrippedSrc)) !== null) {
      addCandidate(match[0]);
    }

    // Strip markdown links, inline code, and URL schemes so LOCAL_IMAGE_PATH_RE never splits `/Users/...` out of `file:///C:/Users/...` or HTTPS URLs.
    const proseSrc = httpStrippedSrc
      .replace(/!?\[[^[\]\n]*\]\((?:[^()\n]|\([^()\n]*\))+\)/g, ' ')
      .replace(/(?<!`)`[^`\n]+`(?!`)/g, ' ')
      .replace(/file:\/\/(?:[^\s"'`<>()[\]\n]|\([^\s()\n]*\))+/gi, ' ');
    LOCAL_IMAGE_PATH_RE.lastIndex = 0;
    while ((match = LOCAL_IMAGE_PATH_RE.exec(proseSrc)) !== null) {
      addCandidate(match[1]);
    }
    return found.slice(0, 6);
  }

  function formatInlineMarkdown(rawLine) {
    const tokens = [];
    const codeSpans = new Map();
    const stash = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000MD${idx}\u0000`;
    };
    const renderLinkLabel = (rawLabel, { wrapPlainInCode = false } = {}) => {
      const labelText = String(rawLabel || '');
      if (!/\u0000MD\d+\u0000/.test(labelText)) {
        return wrapPlainInCode ? `<code>${escapeHtml(labelText)}</code>` : escapeHtml(labelText);
      }
      let out = '';
      let lastIndex = 0;
      const tokenRe = /\u0000MD(\d+)\u0000/g;
      let m;
      while ((m = tokenRe.exec(labelText)) !== null) {
        if (m.index > lastIndex) {
          out += escapeHtml(labelText.slice(lastIndex, m.index));
        }
        const idx = Number(m[1]);
        out += codeSpans.has(idx) ? `<code>${escapeHtml(codeSpans.get(idx))}</code>` : escapeHtml(m[0]);
        lastIndex = m.index + m[0].length;
      }
      if (lastIndex < labelText.length) {
        out += escapeHtml(labelText.slice(lastIndex));
      }
      return out;
    };
    const baseNameOf = (p) => String(p || '').split(/[\\/]/).pop() || String(p || '');
    const isLocalImgPath = (p) =>
      /^(?:[A-Za-z]:[\\/]|\/(?:Users|home|tmp|var|private)\/)[^\n]+$/i.test(p) && IMAGE_EXT_RE.test(p);
    const resolveLocalTarget = (target) => {
      if (/^file:\/\//i.test(target)) {
        return decodeFileUri(target);
      }
      return target;
    };
    const splitUrlTrailingPunctuation = (rawUrl) => {
      let url = String(rawUrl || '');
      let trailing = '';
      while (url.length > 0) {
        const last = url[url.length - 1];
        if (/[.,;:!?。，；！？、'"`]/.test(last)) {
          trailing = last + trailing;
          url = url.slice(0, -1);
          continue;
        }
        if (last === ')' || last === ']' || last === '）' || last === '】') {
          const open = last === ')' ? '(' : last === ']' ? '[' : last === '）' ? '（' : '【';
          const openCount = url.split(open).length - 1;
          const closeCount = url.split(last).length - 1;
          if (closeCount > openCount) {
            trailing = last + trailing;
            url = url.slice(0, -1);
            continue;
          }
        }
        break;
      }
      return { url, trailing };
    };

    let text = String(rawLine || '');

    // Extract inline code spans first so Markdown links inside backticks stay literal code.
    text = text.replace(/`([^`\n]+)`/g, (_, codeText) => {
      const trimmed = codeText.trim();
      const candidatePath = /^file:\/\//i.test(trimmed) ? decodeFileUri(trimmed) : trimmed;
      const idx = tokens.length;
      codeSpans.set(idx, codeText);
      if (candidatePath && isLocalImgPath(candidatePath)) {
        return stash(
          `<button type="button" class="md-file-ref md-image-ref" data-preview-image="${escapeHtml(candidatePath)}" title="${escapeHtml(candidatePath)}"><code>${escapeHtml(baseNameOf(candidatePath))}</code></button>`
        );
      }
      return stash(`<code>${escapeHtml(codeText)}</code>`);
    });

    text = text.replace(/(!?)\[([^[\]\n]*)\]\((https?:\/\/(?:[^\s()\n]|\([^\s()\n]*\))+)\)/g, (_, bang, label, rawUrl) => {
      const { url, trailing } = splitUrlTrailingPunctuation(rawUrl);
      if (!url) return `${bang}[${label}](${rawUrl})`;
      const linkText = label || url;
      const labelHtml = renderLinkLabel(linkText, { wrapPlainInCode: false });
      return `${stash(`<a class="md-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${labelHtml}</a>`)}${trailing}`;
    });

    text = text.replace(
      /(!?)\[([^[\]\n]*)\]\(((?:file:\/\/|[A-Za-z]:[\\/]|\/(?:Users|home|tmp|var|private)\/)(?:[^()\n]|\([^()\n]*\))+)\)/g,
      (fullMatch, _bang, label, rawFileTarget) => {
        const cleanTarget = String(rawFileTarget || '').replace(/\s+(?:"[^"]*"|'[^']*')$/, '').trim();
        const isFileUri = /^file:\/\//i.test(cleanTarget);
        const filePath = resolveLocalTarget(cleanTarget);
        if (!filePath) return fullMatch;
        const lineMatch = cleanTarget.match(/#(L\d+(?:-L\d+)?)$/);
        const cleanPath = (!isFileUri && lineMatch ? filePath.slice(0, -lineMatch[0].length) : filePath).trim();
        if (!cleanPath) return fullMatch;
        const displayLabel = label || baseNameOf(cleanPath);
        const labelHtml = renderLinkLabel(displayLabel, { wrapPlainInCode: true });
        const isImg = IMAGE_EXT_RE.test(cleanPath);
        if (isImg) {
          return stash(
            `<button type="button" class="md-file-ref md-image-ref" data-preview-image="${escapeHtml(cleanPath)}" title="${escapeHtml(cleanPath)}">${labelHtml}</button>`
          );
        }
        return stash(
          `<button type="button" class="md-file-ref" data-copy-path="${escapeHtml(cleanPath)}" title="${escapeHtml(cleanPath)}">${labelHtml}${lineMatch ? `<span class="md-file-line">#${escapeHtml(lineMatch[1])}</span>` : ''}</button>`
        );
      }
    );

    text = text.replace(/(^|[\s(（【])(https?:\/\/[^\s<>()]+)(?=$|[\s.,;!?。，；！？）)】])/g, (m, lead, url) =>
      `${lead}${stash(`<a class="md-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`)}`
    );

    text = text.replace(/<br\s*\/?>/gi, () => stash('<br>'));

    text = escapeHtml(text);
    text = text.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_]+?)__/g, '<strong>$1</strong>');
    text = text.replace(/~~([^~]+?)~~/g, '<del>$1</del>');
    text = text.replace(/(^|[\s(>])\*([^*\n]+?)\*(?=[\s.,;:!?<)]|$)/g, '$1<em>$2</em>');
    text = text.replace(/\u0000MD(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
    return text;
  }

  function splitTableRow(rowLine) {
    let trimmed = String(rowLine || '').trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1);

    const cells = [];
    let current = '';
    let inCode = false;

    for (let idx = 0; idx < trimmed.length; idx += 1) {
      const ch = trimmed[idx];
      if (ch === '\\' && !inCode && idx + 1 < trimmed.length && trimmed[idx + 1] === '|') {
        current += '|';
        idx += 1;
        continue;
      }
      if (ch === '`') {
        inCode = !inCode;
        current += ch;
        continue;
      }
      if (ch === '|' && !inCode) {
        cells.push(current.trim());
        current = '';
        continue;
      }
      current += ch;
    }
    cells.push(current.trim());
    return cells;
  }

  function isTableSeparator(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
    return /^\s*\|?\s*:?-{1,}:?(?:\s*\|\s*:?-{1,}:?)*\s*\|?\s*$/.test(trimmed);
  }

  function parseTableAlignments(sepLine) {
    return splitTableRow(sepLine).map((cell) => {
      const trimmed = cell.trim();
      const left = trimmed.startsWith(':');
      const right = trimmed.endsWith(':');
      if (left && right) return 'center';
      if (right) return 'right';
      return 'left';
    });
  }

  function classifyMarkdownLine(lines, idx) {
    const line = lines[idx];
    const trimmed = line.trim();

    if (!trimmed) {
      return { kind: 'blank' };
    }
    if (/^([-*_])(?:\s*\1){2,}$/.test(trimmed) && !trimmed.includes('|')) {
      return { kind: 'hr' };
    }
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      return { kind: 'heading', level: hMatch[1].length, content: hMatch[2] };
    }
    if (trimmed.includes('|') && idx + 1 < lines.length && isTableSeparator(lines[idx + 1])) {
      return { kind: 'table' };
    }
    if (trimmed.startsWith('>')) {
      return { kind: 'quote', content: trimmed.replace(/^>\s?/, '') };
    }
    const ulMatch = line.match(/^(\s*)([-*•])\s+(.*)$/);
    if (ulMatch) {
      return { kind: 'ul', nested: ulMatch[1].length >= 2, content: ulMatch[3] };
    }
    const olMatch = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
    if (olMatch) {
      return { kind: 'ol', nested: olMatch[1].length >= 2, content: olMatch[3] };
    }
    return { kind: 'paragraph' };
  }

  function classifyMarkdownLine(lines, idx) {
    const line = lines[idx];
    const trimmed = line.trim();

    if (!trimmed) {
      return { kind: 'blank' };
    }
    if (/^([-*_])(?:\s*\1){2,}$/.test(trimmed) && !trimmed.includes('|')) {
      return { kind: 'hr' };
    }
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      return { kind: 'heading', level: hMatch[1].length, content: hMatch[2] };
    }
    if (trimmed.includes('|') && idx + 1 < lines.length && isTableSeparator(lines[idx + 1])) {
      return { kind: 'table' };
    }
    if (trimmed.startsWith('>')) {
      return { kind: 'quote', content: trimmed.replace(/^>\s?/, '') };
    }
    const ulMatch = line.match(/^(\s*)([-*•])\s+(.*)$/);
    if (ulMatch) {
      return { kind: 'ul', nested: ulMatch[1].length >= 2, content: ulMatch[3] };
    }
    const olMatch = line.match(/^(\s*)(\d+)[.)]\s+(.*)$/);
    if (olMatch) {
      return { kind: 'ol', nested: olMatch[1].length >= 2, content: olMatch[3] };
    }
    return { kind: 'paragraph' };
  }

  function renderMarkdownSegment(segment) {
    const lines = String(segment || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const prevI = i;
      const block = classifyMarkdownLine(lines, i);

      if (block.kind === 'blank') {
        i += 1;
        continue;
      }

      if (block.kind === 'hr') {
        out.push('<hr class="md-hr" />');
        i += 1;
        continue;
      }

      if (block.kind === 'heading') {
        out.push(`<h${block.level} class="md-h md-h${block.level}">${formatInlineMarkdown(block.content)}</h${block.level}>`);
        i += 1;
        continue;
      }

      if (block.kind === 'table') {
        const headers = splitTableRow(lines[i]);
        const alignments = parseTableAlignments(lines[i + 1]);
        i += 2;
        const rows = [];
        while (i < lines.length) {
          const rowTrim = lines[i].trim();
          if (!rowTrim || !rowTrim.includes('|')) break;
          if (/^(?:#{1,4}\s+|```|>)/.test(rowTrim)) break;
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        const colCount = Math.max(headers.length, ...rows.map((r) => r.length));
        const alignAttr = (colIdx) => {
          const align = alignments[colIdx] || 'left';
          return align !== 'left' ? ` style="text-align:${align}"` : '';
        };
        const thead = `<thead><tr>${Array.from({ length: colCount }, (_, colIdx) => `<th${alignAttr(colIdx)}>${formatInlineMarkdown(headers[colIdx] || '')}</th>`).join('')}</tr></thead>`;
        const tbody = rows.length
          ? `<tbody>${rows
              .map(
                (r) =>
                  `<tr>${Array.from({ length: colCount }, (_, colIdx) => `<td${alignAttr(colIdx)}>${formatInlineMarkdown(r[colIdx] || '')}</td>`).join('')}</tr>`
              )
              .join('')}</tbody>`
          : '';
        out.push(`<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`);
        continue;
      }

      if (block.kind === 'quote') {
        const quoteLines = [];
        while (i < lines.length) {
          const curBlock = classifyMarkdownLine(lines, i);
          if (curBlock.kind !== 'quote') break;
          quoteLines.push(curBlock.content);
          i += 1;
        }
        out.push(`<blockquote class="md-quote">${quoteLines.map((q) => formatInlineMarkdown(q)).join('<br>')}</blockquote>`);
        continue;
      }

      if (block.kind === 'ul') {
        const items = [];
        while (i < lines.length) {
          const curBlock = classifyMarkdownLine(lines, i);
          if (curBlock.kind !== 'ul') break;
          items.push(`<li class="${curBlock.nested ? 'md-li-sub' : ''}">${formatInlineMarkdown(curBlock.content)}</li>`);
          i += 1;
        }
        out.push(`<ul class="md-list md-ul">${items.join('')}</ul>`);
        continue;
      }

      if (block.kind === 'ol') {
        const items = [];
        while (i < lines.length) {
          const curBlock = classifyMarkdownLine(lines, i);
          if (curBlock.kind !== 'ol') break;
          items.push(`<li class="${curBlock.nested ? 'md-li-sub' : ''}">${formatInlineMarkdown(curBlock.content)}</li>`);
          i += 1;
        }
        out.push(`<ol class="md-list md-ol">${items.join('')}</ol>`);
        continue;
      }

      const paraLines = [];
      while (i < lines.length && classifyMarkdownLine(lines, i).kind === 'paragraph') {
        paraLines.push(lines[i]);
        i += 1;
      }
      if (paraLines.length) {
        out.push(`<p>${paraLines.map((l) => formatInlineMarkdown(l)).join('<br>')}</p>`);
      }

      if (i === prevI) {
        i += 1;
      }
    }

    return out.join('');
  }

  function formatMessageText(text) {
    const raw = String(text ?? '');
    if (!raw) return '';
    const fenceRegex = /```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g;
    let html = '';
    let lastIndex = 0;
    let match;

    while ((match = fenceRegex.exec(raw)) !== null) {
      if (match.index > lastIndex) {
        html += renderMarkdownSegment(raw.slice(lastIndex, match.index));
      }
      const lang = String(match[1] || '').trim();
      const code = String(match[2] || '').replace(/\n$/, '');
      html += `<div class="md-code-block">${lang ? `<div class="md-code-lang">${escapeHtml(lang)}</div>` : ''}<pre><code>${escapeHtml(code)}</code></pre></div>`;
      lastIndex = fenceRegex.lastIndex;
    }
    if (lastIndex < raw.length) {
      html += renderMarkdownSegment(raw.slice(lastIndex));
    }
    return html || `<p>${formatInlineMarkdown(raw)}</p>`;
  }

  function formatTodayDivider() {
    return t('dateToday');
  }

  const EN_SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ZH_SHORT_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const EN_SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  function parseIsoDate(raw) {
    if (raw instanceof Date) {
      return Number.isFinite(raw.getTime()) ? raw : null;
    }
    const text = String(raw || '').trim();
    if (!text) return null;
    const ms = Date.parse(text);
    if (!Number.isFinite(ms)) return null;
    const d = new Date(ms);
    return Number.isFinite(d.getTime()) ? d : null;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function getLocalDayKey(raw) {
    const d = parseIsoDate(raw);
    if (!d) return null;
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function formatLocalHHMM(d) {
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function formatFullLocalTimestamp(raw) {
    const d = parseIsoDate(raw);
    if (!d) return '';
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }

  function formatMessageTime(iso, fallback = '', now = new Date()) {
    const d = parseIsoDate(iso);
    if (!d) return String(fallback || '');
    const hhmm = formatLocalHHMM(d);
    const dayDelta = getLocalDayDelta(d, now);
    if (dayDelta === 0) return hhmm;
    if (dayDelta === 1) return `${t('dateYesterday')} ${hhmm}`;
    if (d.getFullYear() === now.getFullYear()) {
      return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${hhmm}`;
    }
    return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${hhmm}`;
  }

  function getLocalDayDelta(date, now = new Date()) {
    const startDate = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
    const startNow = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return Math.round((startNow - startDate) / 86400000);
  }

  function isZhUiLang() {
    const lang = window.AgyBotI18n?.getLang?.();
    if (lang) return lang === 'zh';
    return String(document?.documentElement?.lang || '').toLowerCase().startsWith('zh');
  }

  function formatDayDividerLabel(iso, now = new Date()) {
    const d = parseIsoDate(iso);
    if (!d) return '';
    const dayDelta = getLocalDayDelta(d, now);
    if (dayDelta === 0) return t('dateToday');
    if (dayDelta === 1) return t('dateYesterday');

    const isZh = isZhUiLang();
    const month = d.getMonth() + 1;
    const day = d.getDate();
    if (d.getFullYear() === now.getFullYear()) {
      return isZh ? `${month}月${day}日` : `${EN_SHORT_MONTHS[month - 1]} ${day}`;
    }
    return isZh ? `${d.getFullYear()}年${month}月${day}日` : `${EN_SHORT_MONTHS[month - 1]} ${day}, ${d.getFullYear()}`;
  }

  function formatRosterTime(iso, fallback = '', now = new Date()) {
    const d = parseIsoDate(iso);
    if (!d) return String(fallback || '');
    const dayDelta = getLocalDayDelta(d, now);
    if (dayDelta === 0) return formatLocalHHMM(d);
    if (dayDelta === 1) return t('dateYesterday');
    const isZh = isZhUiLang();
    if (dayDelta >= 2 && dayDelta <= 6) {
      const wd = d.getDay();
      return isZh ? ZH_SHORT_WEEKDAYS[wd] : EN_SHORT_WEEKDAYS[wd];
    }
    if (d.getFullYear() === now.getFullYear()) {
      return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`;
    }
    return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}`;
  }

  function nowHHMM() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function parseMeta(meta) {
    if (!meta) return {};
    if (typeof meta === 'string') {
      try {
        return JSON.parse(meta);
      } catch {
        return {};
      }
    }
    return meta;
  }

  function normalizeEngine(engine) {
    const e = String(engine || '').trim().toLowerCase();
    if (e === 'local' || e === 'omlx' || e === 'lmstudio' || e === 'ollama') return 'local';
    return 'acp';
  }

  function normalizeAcpModel(model) {
    const m = String(model || '').trim();
    const low = m.toLowerCase();
    if (!m || low === 'flash' || low === 'gemini 4 flash') return 'flash';
    if (low === 'pro' || low === 'gemini 4 pro') return 'pro';
    if (low === 'flash_lite' || low === 'flash-lite' || low === 'gemini 4 flash lite') return 'flash_lite';
    return m;
  }

  function isKnownAcpModel(modelId) {
    if (!modelId) return false;
    if (ACP_MODEL_LABELS.has(modelId)) return true;
    return Array.isArray(state.acpModels) && state.acpModels.some((m) => m.modelId === modelId);
  }

  function buildAcpModelOptionsHtml(selectedValue) {
    const selected = String(selectedValue || '').trim();
    const isKnown = isKnownAcpModel(selected);

    const groupsHtml = ACP_MODEL_GROUPS.map((group) => {
      const optsHtml = group.options
        .map(
          (opt) =>
            `<option value="${escapeHtml(opt.value)}" ${selected === opt.value ? 'selected' : ''}>${escapeHtml(opt.label)}</option>`
        )
        .join('');
      return `<optgroup label="${escapeHtml(group.label)}">${optsHtml}</optgroup>`;
    }).join('');

    const extraAcp = (Array.isArray(state.acpModels) ? state.acpModels : []).filter(
      (m) => m?.modelId && !ACP_MODEL_LABELS.has(m.modelId)
    );
    const acpHtml = extraAcp.length
      ? `<optgroup label="ACP Discovered">${extraAcp
          .map(
            (m) =>
              `<option value="${escapeHtml(m.modelId)}" ${selected === m.modelId ? 'selected' : ''}>${escapeHtml(m.name || m.modelId)}</option>`
          )
          .join('')}</optgroup>`
      : '';

    const customOption = `<option value="__custom__" ${!isKnown ? 'selected' : ''}>${escapeHtml(t('customAcpOption'))}</option>`;
    return `${groupsHtml}${acpHtml}${customOption}`;
  }

  function formatCtxLen(maxModelLen) {
    const n = Number(maxModelLen);
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n >= 1000000) return `${(n / 1048576 >= 0.95 ? Math.round(n / 1048576) : (n / 1000000).toFixed(1))}M`;
    return `${Math.round(n / 1024)}K`;
  }

  function buildLocalModelOptionsHtml(selectedValue) {
    const models = Array.isArray(state.localModels) ? state.localModels : [];
    const raw = String(selectedValue || '').trim();
    const isCloudLike = !raw || isKnownAcpModel(raw);
    const inList = !isCloudLike && models.some((m) => m.id === raw);
    const effective = inList ? raw : (!isCloudLike ? '__custom__' : (models[0]?.id || '__custom__'));

    const opts = models
      .map((m) => {
        const ctx = formatCtxLen(m.maxModelLen);
        const label = ctx ? `${m.id} (${ctx})` : m.id;
        return `<option value="${escapeHtml(m.id)}" ${effective === m.id ? 'selected' : ''}>${escapeHtml(label)}</option>`;
      })
      .join('');
    const customOpt = `<option value="__custom__" ${effective === '__custom__' ? 'selected' : ''}>${escapeHtml(t('customLocalOption'))}</option>`;
    return `${opts}${customOpt}`;
  }

  function getLocalPresetLabel() {
    const presetId = state.localSettings?.preset || 'omlx';
    const presets = state.localSettings?.presets || DEFAULT_LOCAL_PRESETS;
    const hit = presets.find((p) => p.id === presetId);
    return hit ? hit.label : 'Local';
  }

  function formatModelDisplay(entity) {
    const engine = normalizeEngine(entity.engine);
    const model = entity.model || 'gemini-4-hydrogen-medium';
    if (engine === 'local') {
      return `${getLocalPresetLabel()} · ${model || 'default'}`;
    }
    const tier = normalizeAcpModel(model);
    if (ACP_MODEL_LABELS.has(tier)) {
      return ACP_MODEL_LABELS.get(tier);
    }
    return model;
  }

  function isTruthyFlag(val) {
    return val === true || val === 1 || val === '1';
  }

  function getDisplayName(entity) {
    if (!entity) return '';
    if (entity.id === 'chief' && (entity.name === 'Chief' || entity.name === '首席执行官')) {
      return t('chiefDefaultName');
    }
    return entity.name;
  }

  function getDisplayRole(entity) {
    if (!entity) return '';
    if (entity.kind === 'group') {
      const count = Array.isArray(entity.members) ? entity.members.length : 0;
      return t('groupMemberCount', { n: count });
    }
    if (entity.id === 'chief' && (entity.role === 'Chief Orchestrator' || entity.role === '总控管家')) {
      return t('chiefDefaultRole');
    }
    return entity.role || '';
  }

  function formatGroupMembersSummary(entity) {
    const memberIds = Array.isArray(entity?.members) ? entity.members : [];
    const names = memberIds
      .map((mid) => {
        const m = getEntity(mid);
        return m ? getDisplayName(m) : '';
      })
      .filter(Boolean);
    if (!names.length) return '';
    const maxShow = 4;
    const head = names.slice(0, maxShow).join(', ');
    const extra = names.length - maxShow;
    return extra > 0 ? `${head} +${extra}` : head;
  }

  function getDisplaySubtitle(entity) {
    if (!entity) return '';
    if (entity.kind === 'group') {
      const membersText = formatGroupMembersSummary(entity);
      const rawSub = String(entity.subtitle || '').trim();
      const isStaleCountSubtitle = /^\d+\s*(members?|位成员)$/i.test(rawSub);
      const customDesc = rawSub && !isStaleCountSubtitle ? rawSub : '';
      if (membersText && customDesc) return `${membersText} · ${customDesc}`;
      return membersText || customDesc || '';
    }
    if (
      entity.id === 'chief' &&
      (!entity.subtitle ||
        entity.subtitle === 'Online · Team Router' ||
        entity.subtitle === '在线 · 任务统筹' ||
        entity.subtitle === 'Online · Team Routing & Multi-Agent Coordinator' ||
        entity.subtitle.startsWith('在线 · 统领专员'))
    ) {
      return t('chiefDefaultSubtitle');
    }
    return entity.subtitle || '';
  }

  function getDisplayMessageText(msg) {
    if (!msg) return '';
    if (msg.id === 'seed_chief_welcome') {
      return t('chiefWelcomeFallback');
    }
    return msg.text || '';
  }

  // --- SVG Role Avatar Builder (Zero External Assets) ---
  function buildAvatarSvg(_shortLabel, bg1, bg2, accent) {
    const gradId = `agy-g-${++svgSeq}`;
    const safeBg1 = escapeHtml(bg1 || '#1E3A5F');
    const safeBg2 = escapeHtml(bg2 || '#0F223A');
    const safeAccent = escapeHtml(accent || '#5EB5F7');
    return `
      <svg viewBox="0 0 44 44" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${safeBg1}"/>
            <stop offset="100%" stop-color="${safeBg2}"/>
          </linearGradient>
        </defs>
        <rect width="44" height="44" rx="22" fill="url(#${gradId})"/>
        <circle cx="22" cy="16.5" r="6.5" fill="${safeAccent}" fill-opacity="0.24" stroke="${safeAccent}" stroke-width="1.5"/>
        <path d="M11 36.2C12.8 29.6 16.9 26.8 22 26.8C27.1 26.8 31.2 29.6 33 36.2" fill="${safeAccent}" fill-opacity="0.16" stroke="${safeAccent}" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
    `;
  }

  function buildPinSvg() {
    return `<svg viewBox="0 0 16 16" width="12" height="12" fill="none" aria-hidden="true"><path d="M9.8 2.5L13.5 6.2L11.7 8L11.2 10.6L9 12.8L6.8 10.6L3.2 14.2L1.8 12.8L5.4 9.2L3.2 7L5.4 4.8L8 4.3L9.8 2.5Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
  }

  function resolveApiUrl(url) {
    const target = new URL(url.replace(/^\/+/, './'), window.location.href);
    if (SIDECAR_TOKEN) target.searchParams.set('token', SIDECAR_TOKEN);
    return target.href;
  }

  async function apiFetch(url, options = {}) {
    const { retryOnNetworkError, ...rawFetchOptions } = options;
    const method = String(rawFetchOptions.method || 'GET').toUpperCase();
    const allowRetry =
      retryOnNetworkError !== undefined ? Boolean(retryOnNetworkError) : method === 'GET' || method === 'HEAD';
    const maxAttempts = allowRetry ? 2 : 1;
    const headers = {
      ...(rawFetchOptions.body ? { 'Content-Type': 'application/json' } : {}),
      ...(SIDECAR_TOKEN ? { 'X-Sidecar-Token': SIDECAR_TOKEN } : {}),
      ...(rawFetchOptions.headers || {}),
    };

    let res;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        res = await fetch(resolveApiUrl(url), {
          credentials: 'same-origin',
          cache: 'no-store',
          ...rawFetchOptions,
          headers,
        });
        break;
      } catch (err) {
        const errMsg = String(err?.message || '');
        const isTransient =
          err?.name !== 'AbortError' &&
          (err instanceof TypeError || /load failed|failed to fetch|networkerror|network request failed/i.test(errMsg));
        if (!isTransient || attempt >= maxAttempts) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 350));
      }
    }
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
    }
    if (!res.ok) {
      const msg = (data && (data.error || data.message)) || `HTTP ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      err.code = (data && data.code) || '';
      if (
        res.status === 401 &&
        (err.code === 'AUTH_REQUIRED' || err.code === 'INVALID_TOKEN') &&
        !String(url).includes('/api/auth/session')
      ) {
        showAuthGate(err.code === 'INVALID_TOKEN' ? 'revoked' : 'required');
      }
      throw err;
    }
    return data;
  }

  function copyToClipboard(text, successMsg) {
    const clean = String(text || '');
    if (!clean) return;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(clean).catch(() => {});
    }
    showToast(successMsg || t('pairingCopiedToast'));
  }

  function syncAuthGateTabUi() {
    const isCode = state.authGateTab !== 'token';
    if (authGateTabCodeBtn) {
      authGateTabCodeBtn.classList.toggle('active', isCode);
      authGateTabCodeBtn.setAttribute('aria-selected', String(isCode));
    }
    if (authGateTabTokenBtn) {
      authGateTabTokenBtn.classList.toggle('active', !isCode);
      authGateTabTokenBtn.setAttribute('aria-selected', String(!isCode));
    }
    if (authGateCodeFieldsEl) authGateCodeFieldsEl.classList.toggle('hidden', !isCode);
    if (authGateTokenFieldsEl) authGateTokenFieldsEl.classList.toggle('hidden', isCode);
    if (authGateErrorEl) authGateErrorEl.classList.add('hidden');
  }

  function showAuthGate(reason = 'required') {
    state.authLocked = true;
    state.authLockReason = reason;
    disconnectSse();
    stopFallbackPoll();
    if (authGateSubtitleEl) {
      authGateSubtitleEl.textContent =
        reason === 'revoked' ? t('authGateRevokedHint') : t('authGateSubtitle');
    }
    if (authGateErrorEl) {
      authGateErrorEl.textContent = '';
      authGateErrorEl.classList.add('hidden');
    }
    syncAuthGateTabUi();
    if (authGateOverlayEl) {
      authGateOverlayEl.classList.remove('hidden');
    }
  }

  function hideAuthGate() {
    state.authLocked = false;
    state.authLockReason = '';
    if (authGateOverlayEl) {
      authGateOverlayEl.classList.add('hidden');
    }
    if (authGateCodeInputEl) authGateCodeInputEl.value = '';
    if (authGateTokenInputEl) authGateTokenInputEl.value = '';
  }

  if (authGateTabCodeBtn) {
    authGateTabCodeBtn.addEventListener('click', () => {
      state.authGateTab = 'code';
      syncAuthGateTabUi();
      authGateCodeInputEl?.focus();
    });
  }
  if (authGateTabTokenBtn) {
    authGateTabTokenBtn.addEventListener('click', () => {
      state.authGateTab = 'token';
      syncAuthGateTabUi();
      authGateTokenInputEl?.focus();
    });
  }
  if (authGateFormEl) {
    authGateFormEl.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (authGateErrorEl) authGateErrorEl.classList.add('hidden');
      const isCode = state.authGateTab !== 'token';
      const payload = isCode
        ? {
            code: String(authGateCodeInputEl?.value || '').trim(),
            deviceName: String(authGateDeviceInputEl?.value || '').trim() || undefined,
            platform: 'web',
          }
        : {
            token: String(authGateTokenInputEl?.value || '').trim(),
          };
      if ((isCode && !payload.code) || (!isCode && !payload.token)) {
        return;
      }
      if (authGateSubmitBtn) {
        authGateSubmitBtn.disabled = true;
        authGateSubmitBtn.textContent = t('authGateUnlocking');
      }
      try {
        await apiFetch('/api/auth/session', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        hideAuthGate();
        showToast(t('authGateUnlockedToast'));
        await bootstrap();
      } catch (err) {
        if (authGateErrorEl) {
          authGateErrorEl.textContent = err?.message || 'Unlock failed';
          authGateErrorEl.classList.remove('hidden');
        }
      } finally {
        if (authGateSubmitBtn) {
          authGateSubmitBtn.disabled = false;
          authGateSubmitBtn.textContent = t('authGateSubmit');
        }
      }
    });
  }

  function closeQrLightbox() {
    if (qrLightboxModalEl) qrLightboxModalEl.classList.add('hidden');
  }

  function openQrLightbox(qrData) {
    if (!qrLightboxModalEl || !qrData) return;
    if (qrLightboxTitleEl) qrLightboxTitleEl.textContent = t('qrLightboxTitle');
    if (qrLightboxSvgEl) qrLightboxSvgEl.innerHTML = qrData.qrSvg || '';
    if (qrLightboxCodeEl) qrLightboxCodeEl.textContent = qrData.code || '';
    if (qrLightboxUrlEl) qrLightboxUrlEl.textContent = qrData.url || '';
    if (qrLightboxCopyCodeBtn) qrLightboxCopyCodeBtn.textContent = t('pairingCopyCode');
    if (qrLightboxCopyUriBtn) qrLightboxCopyUriBtn.textContent = t('pairingCopyUri');
    qrLightboxModalEl.classList.remove('hidden');
  }

  if (qrLightboxCloseBtn) qrLightboxCloseBtn.addEventListener('click', closeQrLightbox);
  if (qrLightboxModalEl) {
    qrLightboxModalEl.addEventListener('click', (ev) => {
      if (ev.target === qrLightboxModalEl) closeQrLightbox();
    });
  }
  if (qrLightboxCopyCodeBtn) {
    qrLightboxCopyCodeBtn.addEventListener('click', () => {
      if (state.pairing.activeQr?.code) copyToClipboard(state.pairing.activeQr.code);
    });
  }
  if (qrLightboxCopyUriBtn) {
    qrLightboxCopyUriBtn.addEventListener('click', () => {
      if (state.pairing.activeQr?.uri) copyToClipboard(state.pairing.activeQr.uri);
    });
  }

  // --- Grok Bot Guided Import 2-Step Wizard ---
  function setGrokImportError(msg) {
    if (!grokImportErrorEl) return;
    if (!msg) {
      grokImportErrorEl.textContent = '';
      grokImportErrorEl.classList.add('hidden');
      return;
    }
    grokImportErrorEl.textContent = String(msg);
    grokImportErrorEl.classList.remove('hidden');
  }

  function setGrokImportStep(stepNum) {
    state.grokImport.step = stepNum === 2 ? 2 : 1;
    if (grokImportStep1El) grokImportStep1El.classList.toggle('hidden', state.grokImport.step !== 1);
    if (grokImportStep2El) grokImportStep2El.classList.toggle('hidden', state.grokImport.step !== 2);
    if (grokImportStep1Pill) grokImportStep1Pill.classList.toggle('active', state.grokImport.step === 1);
    if (grokImportStep2Pill) grokImportStep2Pill.classList.toggle('active', state.grokImport.step === 2);
    setGrokImportError('');
  }

  async function loadGrokImportPrompt(langOverride = null) {
    const targetLang = langOverride || state.grokImport.promptLang || (state.lang === 'zh' ? 'zh' : 'en');
    state.grokImport.promptLang = targetLang;
    if (grokImportLangZhBtn) grokImportLangZhBtn.classList.toggle('active', targetLang === 'zh');
    if (grokImportLangEnBtn) grokImportLangEnBtn.classList.toggle('active', targetLang === 'en');

    const cached = state.grokImport.promptsByLang[targetLang];
    if (cached && grokImportPromptPreEl) {
      grokImportPromptPreEl.textContent = cached;
      return;
    }
    try {
      const res = await apiFetch(`/api/import/grok/prompt?lang=${encodeURIComponent(targetLang)}`);
      const promptText = res?.prompt || '';
      state.grokImport.promptsByLang[targetLang] = promptText;
      if (grokImportPromptPreEl && state.grokImport.promptLang === targetLang) {
        grokImportPromptPreEl.textContent = promptText;
      }
    } catch (err) {
      setGrokImportError(err.message);
    }
  }

  function updateGrokImportCommitButton() {
    if (!grokImportCommitBtn) return;
    const selectedCount = state.grokImport.items.filter(
      (it) => it && it.selected !== false && it.conflictAction !== 'skip'
    ).length;
    grokImportCommitBtn.disabled = state.grokImport.committing || selectedCount === 0;
    grokImportCommitBtn.textContent = state.grokImport.committing
      ? t('grokImportCommitting')
      : t('grokImportCommitBtn', { count: selectedCount });
  }

  function renderGrokImportPreviewList() {
    if (!grokImportPreviewListEl) return;
    const preview = state.grokImport.preview;
    const items = state.grokImport.items;

    if (grokImportWarningsEl) {
      const warns = Array.isArray(preview?.warnings) ? preview.warnings : [];
      if (warns.length > 0) {
        grokImportWarningsEl.innerHTML = warns.map((w) => `<div>${escapeHtml(w)}</div>`).join('');
        grokImportWarningsEl.classList.remove('hidden');
      } else {
        grokImportWarningsEl.innerHTML = '';
        grokImportWarningsEl.classList.add('hidden');
      }
    }

    const formatBadge = preview?.format
      ? `<span class="grok-badge-muted">${escapeHtml(t('grokImportFormatBadge', { format: String(preview.format).toUpperCase() }))}</span>`
      : '';

    grokImportPreviewListEl.innerHTML = items
      .map((item, idx) => {
        const engine = normalizeEngine(item.engine);
        const modelOptionsHtml =
          engine === 'local'
            ? buildLocalModelOptionsHtml(item.model || '')
            : buildAcpModelOptionsHtml(normalizeAcpModel(item.model || 'gemini-4-hydrogen-medium'));
        const redactionBadge =
          Number(item.redactedCount || 0) > 0
            ? `<span class="grok-badge-warn">${escapeHtml(t('grokImportRedactedBadge', { count: item.redactedCount }))}</span>`
            : '';
        const routinesBadge =
          Array.isArray(item.pausedRoutines) && item.pausedRoutines.length > 0
            ? `<span class="grok-badge-muted">${escapeHtml(t('grokImportRoutinesBadge', { count: item.pausedRoutines.length }))}</span>`
            : '';
        const conflict = item.conflict || {};
        const conflictHtml = conflict.exists
          ? `
            <div class="grok-conflict-row">
              <span>${escapeHtml(conflict.isChiefName ? t('grokImportConflictChief') : t('grokImportConflictExists', { name: conflict.existingName || item.name }))}</span>
              <select data-grok-idx="${idx}" data-grok-field="conflictAction">
                <option value="create_copy" ${item.conflictAction === 'create_copy' ? 'selected' : ''}>${escapeHtml(t('grokImportConflictCopy'))}</option>
                ${conflict.canOverwrite ? `<option value="overwrite" ${item.conflictAction === 'overwrite' ? 'selected' : ''}>${escapeHtml(t('grokImportConflictOverwrite'))}</option>` : ''}
                <option value="skip" ${item.conflictAction === 'skip' ? 'selected' : ''}>${escapeHtml(t('grokImportConflictSkip'))}</option>
              </select>
            </div>
          `
          : '';
        const detailsHasContent = Boolean(item.instructions || item.memory || (item.skills && item.skills.length) || (item.pausedRoutines && item.pausedRoutines.length));
        const detailsHtml = detailsHasContent
          ? `
            <details class="grok-preview-details">
              <summary>${escapeHtml(t('grokImportDetailsToggle'))}</summary>
              ${item.instructions ? `<div><strong>${escapeHtml(t('inspectorInstructions'))}</strong><pre class="grok-preview-snippet">${escapeHtml(item.instructions)}</pre></div>` : ''}
              ${item.memory ? `<div><strong>${escapeHtml(t('inspectorMemory'))}</strong><pre class="grok-preview-snippet">${escapeHtml(item.memory)}</pre></div>` : ''}
              ${item.skills && item.skills.length ? `<div class="skill-tags">${item.skills.map((s) => `<span class="skill-tag">${escapeHtml(s)}</span>`).join('')}</div>` : ''}
            </details>
          `
          : '';

        return `
          <div class="grok-preview-card${item.selected === false ? ' deselected' : ''}" data-grok-card="${idx}">
            <div class="grok-preview-card-head">
              <label class="grok-preview-select-row">
                <input type="checkbox" data-grok-idx="${idx}" data-grok-field="selected" ${item.selected !== false ? 'checked' : ''} />
                <span>#${idx + 1} ${escapeHtml(item.name || '')}</span>
              </label>
              <div class="grok-preview-badges">
                ${idx === 0 ? formatBadge : ''}
                ${redactionBadge}
                ${routinesBadge}
              </div>
            </div>
            ${conflictHtml}
            <div class="grok-preview-grid">
              <label class="drawer-field">
                <span>${escapeHtml(t('newBotNameLabel'))}</span>
                <input type="text" data-grok-idx="${idx}" data-grok-field="name" value="${escapeHtml(item.name || '')}" />
              </label>
              <label class="drawer-field">
                <span>${escapeHtml(t('inspectorRole'))}</span>
                <input type="text" data-grok-idx="${idx}" data-grok-field="role" value="${escapeHtml(item.role || '')}" />
              </label>
              <label class="drawer-field">
                <span>${escapeHtml(t('inspectorEngine'))}</span>
                <select data-grok-idx="${idx}" data-grok-field="engine">
                  <option value="acp" ${engine === 'acp' ? 'selected' : ''}>${escapeHtml(t('engineAcpOption'))}</option>
                  <option value="local" ${engine === 'local' ? 'selected' : ''}>${escapeHtml(t('engineLocalOption'))}</option>
                </select>
              </label>
              <label class="drawer-field">
                <span>${escapeHtml(engine === 'local' ? t('newBotLocalModelLabel') : t('inspectorCloudModel'))}</span>
                <select data-grok-idx="${idx}" data-grok-field="model">
                  ${modelOptionsHtml}
                </select>
              </label>
            </div>
            <label class="form-toggle-row">
              <input type="checkbox" data-grok-idx="${idx}" data-grok-field="sandbox" ${item.sandbox !== false ? 'checked' : ''} />
              <span>${escapeHtml(t('grokImportSandboxLabel'))}</span>
            </label>
            ${detailsHtml}
          </div>
        `;
      })
      .join('');

    grokImportPreviewListEl.querySelectorAll('[data-grok-idx]').forEach((el) => {
      const idx = Number(el.getAttribute('data-grok-idx'));
      const field = el.getAttribute('data-grok-field');
      const eventName = el.tagName === 'INPUT' && el.type === 'text' ? 'input' : 'change';
      el.addEventListener(eventName, () => {
        const target = state.grokImport.items[idx];
        if (!target) return;
        if (field === 'selected' || field === 'sandbox') {
          target[field] = Boolean(el.checked);
          if (field === 'selected') {
            const card = grokImportPreviewListEl.querySelector(`[data-grok-card="${idx}"]`);
            if (card) card.classList.toggle('deselected', !target.selected);
            updateGrokImportCommitButton();
          }
        } else if (field === 'engine') {
          target.engine = normalizeEngine(el.value);
          target.model =
            target.engine === 'local'
              ? state.localModels[0]?.id || ''
              : 'gemini-4-hydrogen-medium';
          renderGrokImportPreviewList();
        } else if (field === 'conflictAction') {
          target.conflictAction = el.value;
          updateGrokImportCommitButton();
        } else if (field === 'model') {
          target.model = el.value === '__custom__' ? '' : el.value;
        } else {
          target[field] = el.value;
        }
      });
    });

    updateGrokImportCommitButton();
  }

  function closeGrokImportModal() {
    if (grokImportModalEl) grokImportModalEl.classList.add('hidden');
  }

  function openGrokImportModal() {
    if (!grokImportModalEl) return;
    if (grokImportFileInputEl) grokImportFileInputEl.value = '';
    setGrokImportStep(1);
    grokImportModalEl.classList.remove('hidden');
    loadGrokImportPrompt(state.lang === 'zh' ? 'zh' : 'en');
  }

  if (grokImportCloseBtn) grokImportCloseBtn.addEventListener('click', closeGrokImportModal);
  if (grokImportCancelBtn) grokImportCancelBtn.addEventListener('click', closeGrokImportModal);
  if (grokImportModalEl) {
    grokImportModalEl.addEventListener('click', (ev) => {
      if (ev.target === grokImportModalEl) closeGrokImportModal();
    });
  }
  if (grokImportLangZhBtn) {
    grokImportLangZhBtn.addEventListener('click', () => loadGrokImportPrompt('zh'));
  }
  if (grokImportLangEnBtn) {
    grokImportLangEnBtn.addEventListener('click', () => loadGrokImportPrompt('en'));
  }
  if (grokImportCopyPromptBtn) {
    grokImportCopyPromptBtn.addEventListener('click', () => {
      const promptText = grokImportPromptPreEl?.textContent || '';
      if (promptText) copyToClipboard(promptText, t('grokImportPromptCopiedToast'));
    });
  }
  if (grokImportUploadBtn && grokImportFileInputEl) {
    grokImportUploadBtn.addEventListener('click', () => {
      grokImportFileInputEl.value = '';
      grokImportFileInputEl.click();
    });
    grokImportFileInputEl.addEventListener('change', async () => {
      const file = grokImportFileInputEl.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        state.grokImport.filename = file.name || '';
        if (grokImportRawInputEl) grokImportRawInputEl.value = text;
        if (grokImportFileBadgeEl) {
          grokImportFileBadgeEl.textContent = t('grokImportFileLoaded', { name: file.name });
          grokImportFileBadgeEl.classList.remove('hidden');
        }
        setGrokImportError('');
      } catch (err) {
        setGrokImportError(err.message);
      } finally {
        grokImportFileInputEl.value = '';
      }
    });
  }
  if (grokImportBackBtn) {
    grokImportBackBtn.addEventListener('click', () => setGrokImportStep(1));
  }
  if (grokImportPreviewBtn) {
    grokImportPreviewBtn.addEventListener('click', async () => {
      const rawText = String(grokImportRawInputEl?.value || '').trim();
      if (!rawText) {
        setGrokImportError(t('grokImportEmptyInputError'));
        return;
      }
      state.grokImport.parsing = true;
      grokImportPreviewBtn.disabled = true;
      grokImportPreviewBtn.textContent = t('grokImportPreviewLoading');
      setGrokImportError('');
      try {
        const res = await apiFetch('/api/import/grok/preview', {
          method: 'POST',
          body: JSON.stringify({
            rawText,
            filename: state.grokImport.filename || '',
            lang: state.lang === 'zh' ? 'zh' : 'en',
          }),
        });
        state.grokImport.preview = res;
        state.grokImport.items = Array.isArray(res?.items) ? res.items.map((it) => ({ ...it })) : [];
        setGrokImportStep(2);
        renderGrokImportPreviewList();
      } catch (err) {
        setGrokImportError(t('grokImportPreviewFailed', { msg: err.message }));
      } finally {
        state.grokImport.parsing = false;
        grokImportPreviewBtn.disabled = false;
        grokImportPreviewBtn.textContent = t('grokImportPreviewBtn');
      }
    });
  }
  if (grokImportCommitBtn) {
    grokImportCommitBtn.addEventListener('click', async () => {
      const selectedItems = state.grokImport.items.filter(
        (it) => it && it.selected !== false && it.conflictAction !== 'skip'
      );
      if (selectedItems.length === 0) {
        setGrokImportError(t('grokImportNoSelectionError'));
        return;
      }
      state.grokImport.committing = true;
      updateGrokImportCommitButton();
      setGrokImportError('');
      try {
        const res = await apiFetch('/api/import/grok/commit', {
          method: 'POST',
          body: JSON.stringify({ items: state.grokImport.items }),
        });
        const created = Array.isArray(res?.created) ? res.created : [];
        const updated = Array.isArray(res?.updated) ? res.updated : [];
        for (const bot of [...created, ...updated]) {
          upsertEntity(bot);
        }
        renderRoster();
        const firstImported = created[0] || updated[0];
        if (firstImported?.id) {
          selectEntity(firstImported.id);
        } else {
          renderChatHeader();
          if (state.inspectorOpen) renderInspector();
        }
        if (grokImportRawInputEl) grokImportRawInputEl.value = '';
        state.grokImport.filename = '';
        if (grokImportFileBadgeEl) {
          grokImportFileBadgeEl.textContent = '';
          grokImportFileBadgeEl.classList.add('hidden');
        }
        closeGrokImportModal();
        showToast(t('grokImportSuccessToast', { created: created.length, updated: updated.length }));
      } catch (err) {
        setGrokImportError(t('grokImportCommitFailed', { msg: err.message }));
      } finally {
        state.grokImport.committing = false;
        updateGrokImportCommitButton();
      }
    });
  }

  // --- State Helpers ---
  function getEntity(id) {
    return state.entities.find((e) => e.id === id) || null;
  }

  function getActiveEntity() {
    return getEntity(state.activeId);
  }

  function getThreadMessages(threadId) {
    if (!state.messagesByThread[threadId]) {
      state.messagesByThread[threadId] = [];
    }
    return state.messagesByThread[threadId];
  }

  function upsertEntity(incoming) {
    if (!incoming || !incoming.id) return;
    const idx = state.entities.findIndex((e) => e.id === incoming.id);
    if (idx === -1) {
      state.entities.push(incoming);
    } else {
      state.entities[idx] = { ...state.entities[idx], ...incoming };
    }
    state.entities.sort((a, b) => {
      const pinDiff = (isTruthyFlag(b.pinned) ? 1 : 0) - (isTruthyFlag(a.pinned) ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      const rank = (k) => (k === 'chief' ? 0 : k === 'bot' ? 1 : 2);
      return rank(a.kind) - rank(b.kind);
    });
  }

  function upsertMessage(threadId, incomingMsg) {
    if (!threadId || !incomingMsg) return false;
    const list = getThreadMessages(threadId);
    const normalized = {
      ...incomingMsg,
      threadId,
      meta: parseMeta(incomingMsg.meta),
    };
    const msgId = normalized.id;
    if (msgId) {
      const idx = list.findIndex((m) => m.id === msgId);
      if (idx !== -1) {
        list[idx] = { ...list[idx], ...normalized };
        return false;
      }
    }
    list.push(normalized);
    return true;
  }

  function isNearBottom(el, threshold = 80) {
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < threshold;
  }

  function getMessageDomKey(msg, index) {
    if (msg && msg.id != null && String(msg.id).trim() !== '') {
      return `id:${String(msg.id)}`;
    }
    if (msg && msg.seq != null) {
      return `seq:${String(msg.seq)}`;
    }
    return `idx:${index}`;
  }

  function getThreadScrollState(threadId) {
    const saved = threadId ? state.scrollStateByThread.get(threadId) : null;
    if (saved) return saved;
    return { atBottom: true, scrollTop: 0, anchorMsgId: null, anchorOffset: 0, unseenBelowCount: 0 };
  }

  function beginFeedScrollSuppression() {
    restoreScrollSeq += 1;
    isRestoringFeedScroll = true;
    if (restoreScrollTimer) {
      clearTimeout(restoreScrollTimer);
      restoreScrollTimer = null;
    }
    return restoreScrollSeq;
  }

  function endFeedScrollSuppression(seq) {
    const release = () => {
      if (seq !== restoreScrollSeq) return;
      isRestoringFeedScroll = false;
      if (restoreScrollTimer) {
        clearTimeout(restoreScrollTimer);
        restoreScrollTimer = null;
      }
    };
    const isHidden = typeof document !== 'undefined' && Boolean(document.hidden);
    if (typeof requestAnimationFrame === 'function' && !isHidden) {
      requestAnimationFrame(release);
      restoreScrollTimer = setTimeout(release, 60);
    } else {
      restoreScrollTimer = setTimeout(release, 0);
    }
  }

  function captureVisibleAnchor(el) {
    if (!el || !el.children || !el.children.length) {
      return { anchorMsgId: null, anchorOffset: 0 };
    }
    const topEdge = el.scrollTop;
    for (let i = 0; i < el.children.length; i += 1) {
      const child = el.children[i];
      const msgKey = child && typeof child.getAttribute === 'function' ? child.getAttribute('data-msg-id') : null;
      if (!msgKey) continue;
      const childTop = Number(child.offsetTop) || 0;
      const childHeight = Number(child.offsetHeight) || 0;
      if (childTop + childHeight > topEdge + 1) {
        return {
          anchorMsgId: msgKey,
          anchorOffset: topEdge - childTop,
        };
      }
    }
    return { anchorMsgId: null, anchorOffset: 0 };
  }

  function saveThreadScrollState(threadId = state.activeId) {
    if (!threadId || !messageFeedEl) return;
    if (needsFeedScrollRestoreOnVisible) return;
    if (state.renderedFeedThreadId !== threadId) return;
    if (state.renderedFeedMsgCount <= 0) return;
    if ((Number(messageFeedEl.clientHeight) || 0) <= 0) return;
    if (!getThreadMessages(threadId).length) return;

    const prev = state.scrollStateByThread.get(threadId);
    const atBottom = isNearBottom(messageFeedEl);
    if (atBottom) {
      state.scrollStateByThread.set(threadId, {
        atBottom: true,
        scrollTop: messageFeedEl.scrollTop,
        anchorMsgId: null,
        anchorOffset: 0,
        unseenBelowCount: 0,
      });
      return;
    }

    const { anchorMsgId, anchorOffset } = captureVisibleAnchor(messageFeedEl);
    state.scrollStateByThread.set(threadId, {
      atBottom: false,
      scrollTop: messageFeedEl.scrollTop,
      anchorMsgId,
      anchorOffset,
      unseenBelowCount: Number(prev?.unseenBelowCount || 0),
    });
  }

  function shouldFollowFeedBottom(threadId = state.activeId) {
    if (!threadId) return true;
    const saved = state.scrollStateByThread.get(threadId);
    if (
      !needsFeedScrollRestoreOnVisible &&
      state.renderedFeedThreadId === threadId &&
      messageFeedEl &&
      (Number(messageFeedEl.clientHeight) || 0) > 0
    ) {
      if (!isNearBottom(messageFeedEl)) return false;
    }
    return saved ? saved.atBottom !== false : true;
  }

  function updateScrollToBottomButton(threadId = state.activeId) {
    if (!scrollToBottomBtn) return;
    if (
      !threadId ||
      state.renderedFeedThreadId !== threadId ||
      !getThreadMessages(threadId).length ||
      !messageFeedEl
    ) {
      scrollToBottomBtn.classList.add('hidden');
      scrollToBottomBtn.classList.remove('has-unread');
      return;
    }
    const saved = getThreadScrollState(threadId);
    const scrollable = (Number(messageFeedEl.scrollHeight) || 0) > (Number(messageFeedEl.clientHeight) || 0) + 20;
    const shouldShow = saved.atBottom === false && scrollable;
    scrollToBottomBtn.classList.toggle('hidden', !shouldShow);
    const unseen = Math.max(0, Number(saved.unseenBelowCount || 0));
    const label = unseen > 0 ? t('scrollNewMessages', { n: unseen }) : t('scrollToBottom');
    scrollToBottomBtn.classList.toggle('has-unread', unseen > 0);
    scrollToBottomBtn.setAttribute('aria-label', label);
    scrollToBottomBtn.title = label;
    if (scrollToBottomLabelEl) {
      scrollToBottomLabelEl.textContent = label;
    }
  }

  function restoreThreadScrollPosition(threadId, { forceBottom = false } = {}) {
    if (!messageFeedEl || !threadId) return;
    const saved = getThreadScrollState(threadId);
    const goBottom = Boolean(forceBottom || !state.scrollStateByThread.has(threadId) || saved.atBottom);

    if ((Number(messageFeedEl.clientHeight) || 0) <= 0) {
      needsFeedScrollRestoreOnVisible = true;
      if (forceBottom) {
        state.scrollStateByThread.set(threadId, {
          atBottom: true,
          scrollTop: 0,
          anchorMsgId: null,
          anchorOffset: 0,
          unseenBelowCount: 0,
        });
      }
      if (scrollToBottomBtn) {
        scrollToBottomBtn.classList.add('hidden');
        scrollToBottomBtn.classList.remove('has-unread');
      }
      return;
    }
    needsFeedScrollRestoreOnVisible = false;

    const seq = beginFeedScrollSuppression();
    try {
      if (goBottom) {
        messageFeedEl.scrollTop = messageFeedEl.scrollHeight;
        state.scrollStateByThread.set(threadId, {
          atBottom: true,
          scrollTop: messageFeedEl.scrollTop,
          anchorMsgId: null,
          anchorOffset: 0,
          unseenBelowCount: 0,
        });
      } else {
        const maxTop = Math.max(0, (Number(messageFeedEl.scrollHeight) || 0) - (Number(messageFeedEl.clientHeight) || 0));
        let targetTop = Number(saved.scrollTop) || 0;
        if (saved.anchorMsgId && messageFeedEl.children && messageFeedEl.children.length) {
          for (let i = 0; i < messageFeedEl.children.length; i += 1) {
            const child = messageFeedEl.children[i];
            if (child && typeof child.getAttribute === 'function' && child.getAttribute('data-msg-id') === saved.anchorMsgId) {
              targetTop = (Number(child.offsetTop) || 0) + (Number(saved.anchorOffset) || 0);
              break;
            }
          }
        }
        const clampedTop = Math.max(0, Math.min(maxTop, targetTop));
        messageFeedEl.scrollTop = clampedTop;
        if (isNearBottom(messageFeedEl)) {
          state.scrollStateByThread.set(threadId, {
            atBottom: true,
            scrollTop: messageFeedEl.scrollTop,
            anchorMsgId: null,
            anchorOffset: 0,
            unseenBelowCount: 0,
          });
        } else {
          state.scrollStateByThread.set(threadId, {
            atBottom: false,
            scrollTop: clampedTop,
            anchorMsgId: saved.anchorMsgId || null,
            anchorOffset: Number(saved.anchorOffset) || 0,
            unseenBelowCount: Math.max(0, Number(saved.unseenBelowCount || 0)),
          });
        }
      }
    } finally {
      endFeedScrollSuppression(seq);
    }
    updateScrollToBottomButton(threadId);
  }

  function scrollActiveFeedToBottom() {
    if (!state.activeId) return;
    restoreThreadScrollPosition(state.activeId, { forceBottom: true });
  }

  function buildBotAvatarInnerHtml(entity) {
    if (!entity) return '';
    if (entity.avatarUrl) {
      return `<img class="avatar-img" src="${escapeHtml(resolveApiUrl(entity.avatarUrl))}" alt="${escapeHtml(getDisplayName(entity))}" />`;
    }
    const shortLabel = entity.short || (entity.name || 'B').slice(0, 2);
    return buildAvatarSvg(shortLabel, entity.bg1, entity.bg2, entity.color);
  }

  function prepareAvatarDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (!file) {
        reject(new Error(t('avatarInvalidType')));
        return;
      }
      const allowed = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
      if (!allowed.has(file.type)) {
        reject(new Error(t('avatarInvalidType')));
        return;
      }

      if (file.type === 'image/gif' && file.size <= 512 * 1024) {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error(t('avatarInvalidType')));
        reader.readAsDataURL(file);
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        try {
          const targetSize = 256;
          const canvas = document.createElement('canvas');
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext('2d');
          const srcW = img.naturalWidth || img.width || targetSize;
          const srcH = img.naturalHeight || img.height || targetSize;
          const cropSize = Math.min(srcW, srcH);
          const sx = Math.max(0, (srcW - cropSize) / 2);
          const sy = Math.max(0, (srcH - cropSize) / 2);
          ctx.drawImage(img, sx, sy, cropSize, cropSize, 0, 0, targetSize, targetSize);

          let dataUrl = canvas.toDataURL('image/png');
          if (dataUrl.length > 550 * 1024) {
            const webpUrl = canvas.toDataURL('image/webp', 0.9);
            if (webpUrl.startsWith('data:image/webp') && webpUrl.length < dataUrl.length) {
              dataUrl = webpUrl;
            } else {
              dataUrl = canvas.toDataURL('image/jpeg', 0.9);
            }
          }
          if (dataUrl.length > 1350 * 1024) {
            reject(new Error(t('avatarTooLarge')));
            return;
          }
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        } finally {
          URL.revokeObjectURL(objectUrl);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error(t('avatarInvalidType')));
      };
      img.src = objectUrl;
    });
  }

  function renderEntityAvatarHtml(entity, sizeClass = '') {
    if (!entity) return '';
    if (entity.kind === 'group') {
      if (entity.avatarUrl) {
        return `<div class="avatar-circle ${sizeClass}">${buildBotAvatarInnerHtml(entity)}</div>`;
      }
      const memberIds = Array.isArray(entity.members) && entity.members.length
        ? entity.members
        : ['chief'];
      const cells = memberIds.slice(0, 4).map((mid) => {
        const m = getEntity(mid);
        if (m && m.avatarUrl) {
          return `<div class="collage-cell"><img class="avatar-img" src="${escapeHtml(resolveApiUrl(m.avatarUrl))}" alt="" /></div>`;
        }
        const bg = m ? m.bg1 : '#1E3A5F';
        const accent = m ? m.color : '#5EB5F7';
        return `
          <div class="collage-cell" style="background:${escapeHtml(bg)}">
            <svg viewBox="0 0 22 22" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
              <circle cx="11" cy="8.2" r="3.1" fill="${escapeHtml(accent)}" fill-opacity="0.28" stroke="${escapeHtml(accent)}" stroke-width="1.2"/>
              <path d="M5.5 18.2C6.5 14.8 8.6 13.4 11 13.4C13.4 13.4 15.5 14.8 16.5 18.2" fill="none" stroke="${escapeHtml(accent)}" stroke-width="1.2" stroke-linecap="round"/>
            </svg>
          </div>
        `;
      }).join('');
      return `<div class="avatar-collage ${sizeClass}">${cells}</div>`;
    }
    return `<div class="avatar-circle ${sizeClass}">${buildBotAvatarInnerHtml(entity)}</div>`;
  }

  // --- Theme Management ---
  function normalizeTheme(raw) {
    return raw === 'light' ? 'light' : 'dark';
  }

  function detectInitialTheme() {
    try {
      const fromDom = document.documentElement?.dataset?.theme;
      if (fromDom === 'light' || fromDom === 'dark') return fromDom;
      const saved = window.localStorage?.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore storage errors
    }
    return 'dark';
  }

  function syncThemeToggleBtn() {
    if (!themeToggleBtn) return;
    const isLight = state.theme === 'light';
    const title = isLight ? t('themeToggleDarkTitle') : t('themeToggleLightTitle');
    themeToggleBtn.title = title;
    themeToggleBtn.setAttribute('aria-label', title);
    themeToggleBtn.setAttribute('aria-pressed', String(isLight));
  }

  function applyTheme(nextTheme, { persistLocal = true } = {}) {
    const theme = normalizeTheme(nextTheme);
    state.theme = theme;
    if (document.documentElement) {
      document.documentElement.dataset.theme = theme;
    }
    document
      .getElementById('theme-color-meta')
      ?.setAttribute('content', theme === 'light' ? '#FFFFFF' : '#0E1621');
    if (persistLocal) {
      try {
        window.localStorage?.setItem(THEME_STORAGE_KEY, theme);
      } catch {
        // ignore storage errors
      }
    }
    syncThemeToggleBtn();
    return theme;
  }

  // --- Static Chrome i18n Sync ---
  function applyStaticChromeTranslations() {
    editRosterBtn.textContent = state.editMode ? t('done') : t('edit');
    syncThemeToggleBtn();
    if (notifToggleBtn) {
      notifToggleBtn.title = t('notifToggleTitle');
      notifToggleBtn.setAttribute('aria-label', t('notifToggleTitle'));
    }
    langToggleBtn.textContent = getLocale() === 'zh' ? '中文 / EN' : 'EN / 中文';
    langToggleBtn.title = t('langSwitchTitle');
    toggleSearchBtn.title = t('searchAria');
    toggleSearchBtn.setAttribute('aria-label', t('searchAria'));
    rosterSearchInput.placeholder = t('searchPlaceholder');
    openCreateModalBtn.title = t('createAria');
    openCreateModalBtn.setAttribute('aria-label', t('createAria'));
    compactBackBtn.title = t('backToList');
    compactBackBtn.setAttribute('aria-label', t('backToList'));
    if (standaloneLinkLabel) standaloneLinkLabel.textContent = t('openWindow');
    standaloneLinkEl.title = t('openWindowTitle');
    if (restartBtnLabel) restartBtnLabel.textContent = t('restart');
    restartSidecarBtn.title = t('restartTitle');
    if (inspectorBtnLabel) inspectorBtnLabel.textContent = t('inspectorBtn');
    if (inspectorDrawerTitle) inspectorDrawerTitle.textContent = t('inspectorTitle');
    closeInspectorBtn.setAttribute('aria-label', t('close'));
    cancelRunBtn.textContent = t('stop');
    if (attachFileBtn) {
      attachFileBtn.title = t('attachFileTitle');
      attachFileBtn.setAttribute('aria-label', t('attachFileTitle'));
    }
    mentionTriggerBtn.title = t('mentionTitle');
    sendMsgBtn.title = t('sendTitle');
    updateScrollToBottomButton(state.activeId);

    // Create modal static labels
    if (createModalTitleEl) createModalTitleEl.textContent = t('createModalTitle');
    if (tabCreateBotBtn) tabCreateBotBtn.textContent = t('tabSpecialist');
    if (tabCreateGroupBtn) tabCreateGroupBtn.textContent = t('tabGroup');
    const setText = (id, key) => {
      const el = document.getElementById(id);
      if (el) el.textContent = t(key);
    };
    const setPlaceholder = (id, key) => {
      const el = document.getElementById(id);
      if (el) el.placeholder = t(key);
    };
    setText('lbl-new-bot-name', 'newBotNameLabel');
    setPlaceholder('new-bot-name', 'newBotNamePlaceholder');
    setText('lbl-new-bot-role', 'newBotRoleLabel');
    setPlaceholder('new-bot-role', 'newBotRolePlaceholder');
    setText('lbl-new-bot-tone', 'newBotToneLabel');
    setText('qr-lightbox-title', 'qrLightboxTitle');
    setText('qr-lightbox-copy-code', 'pairingCopyCode');
    setText('qr-lightbox-copy-uri', 'pairingCopyUri');
    setText('grok-import-title', 'grokImportModalTitle');
    setText('grok-import-step1-pill', 'grokImportStep1Badge');
    setText('grok-import-step2-pill', 'grokImportStep2Badge');
    setText('grok-import-prompt-heading', 'grokImportPromptHeading');
    setText('grok-import-prompt-hint', 'grokImportPromptHint');
    setText('grok-import-lang-zh', 'grokImportPromptLangZh');
    setText('grok-import-lang-en', 'grokImportPromptLangEn');
    setText('grok-import-copy-prompt', 'grokImportCopyPromptBtn');
    setText('lbl-grok-import-raw-input', 'grokImportInputLabel');
    setPlaceholder('grok-import-raw-input', 'grokImportInputPlaceholder');
    setText('grok-import-upload-btn', 'grokImportUploadBtn');
    setText('grok-import-cancel-btn', 'cancel');
    if (grokImportPreviewBtn && !state.grokImport.parsing) {
      grokImportPreviewBtn.textContent = t('grokImportPreviewBtn');
    }
    setText('grok-import-back-btn', 'grokImportBackBtn');
    updateGrokImportCommitButton();
    setText('auth-gate-title', 'authGateTitle');
    if (authGateSubtitleEl) {
      authGateSubtitleEl.textContent =
        state.authLockReason === 'revoked' ? t('authGateRevokedHint') : t('authGateSubtitle');
    }
    setText('auth-gate-tab-code', 'authGateTabCode');
    setText('auth-gate-tab-token', 'authGateTabToken');
    setText('lbl-auth-gate-code', 'authGateCodeLabel');
    setPlaceholder('auth-gate-code-input', 'authGateCodePlaceholder');
    setText('lbl-auth-gate-device', 'authGateDeviceLabel');
    setPlaceholder('auth-gate-device-input', 'authGateDevicePlaceholder');
    setText('lbl-auth-gate-token', 'authGateTokenLabel');
    setPlaceholder('auth-gate-token-input', 'authGateTokenPlaceholder');
    setText('auth-gate-submit', 'authGateSubmit');
    setPlaceholder('new-bot-tone', 'newBotTonePlaceholder');
    setText('lbl-new-bot-engine', 'newBotEngineLabel');
    setText('lbl-new-bot-cloud-model', 'newBotCloudModelLabel');
    setText('lbl-new-bot-local-model', 'newBotLocalModelLabel');
    setText('lbl-new-bot-local-custom', 'inspectorCustomLocalModel');
    setText('new-bot-local-hint', 'newBotLocalCustomHint');
    if (newBotLocalLimitHint) {
      const limitText = t('localModelLimitHint');
      newBotLocalLimitHint.setAttribute('aria-label', limitText);
      const pop = newBotLocalLimitHint.querySelector('.local-limit-popover');
      if (pop) pop.textContent = limitText;
    }
    setText('lbl-new-bot-acp-custom', 'inspectorCustomCloudModel');
    setText('lbl-new-bot-keywords', 'newBotKeywordsLabel');
    setPlaceholder('new-bot-keywords', 'newBotKeywordsPlaceholder');
    setText('lbl-new-bot-sandbox', 'newBotSandboxLabel');
    setText('lbl-new-group-name', 'newGroupNameLabel');
    setPlaceholder('new-group-name', 'newGroupNamePlaceholder');
    setText('lbl-new-group-desc', 'newGroupDescLabel');
    setPlaceholder('new-group-desc', 'newGroupDescPlaceholder');
    setText('lbl-new-group-members', 'newGroupMembersLabel');
    if (cancelModalBtn) cancelModalBtn.textContent = t('cancel');
    if (cancelGroupModalBtn) cancelGroupModalBtn.textContent = t('cancel');
    if (submitCreateBtn && !submitCreateBtn.disabled) submitCreateBtn.textContent = t('createBotSubmit');
    if (submitCreateGroupBtn && !submitCreateGroupBtn.disabled) submitCreateGroupBtn.textContent = t('createGroupSubmit');

    if (newBotEngineEl) {
      const acpOpt = newBotEngineEl.querySelector('option[value="acp"]');
      const localOpt = newBotEngineEl.querySelector('option[value="local"]');
      if (acpOpt) acpOpt.textContent = t('engineAcpOption');
      if (localOpt) localOpt.textContent = t('engineLocalOption');
    }

    if (mediaLightboxCopyBtn) mediaLightboxCopyBtn.textContent = t('lightboxCopy');
    if (mediaLightboxOpenLink) mediaLightboxOpenLink.textContent = t('lightboxOpenNew');
    if (mediaLightboxCloseBtn) mediaLightboxCloseBtn.textContent = t('close');
    if (mediaLightboxErrEl) mediaLightboxErrEl.textContent = t('lightboxError');
  }

  // --- Connection & Standalone Link UI ---
  function renderConnectionStatus() {
    const online = Boolean(state.acpAvailable || state.mockEngine);
    const label = state.mockEngine
      ? t('mockMode')
      : state.acpAvailable
        ? t('acpReady')
        : t('acpOffline');
    const badgeTitle = state.acpAvailable && !state.mockEngine ? t('acpReadyTitle') : label;

    engineStatusBadgeEl.classList.toggle('online', online);
    engineStatusBadgeEl.classList.toggle('offline', !online);
    engineStatusBadgeEl.title = badgeTitle;
    engineStatusTextEl.textContent = label;

    headerConnDotEl.classList.toggle('online', online);
    headerConnDotEl.classList.toggle('offline', !online);
    headerConnDotEl.title = badgeTitle;

    sseStatusTextEl.textContent =
      state.sseConnected || state.backendReachable || !state.bootstrapped ? '' : t('reconnecting');

    let showStandaloneLink = false;
    if (state.standaloneUrl) {
      try {
        const isLoopbackPage = /^(127\.0\.0\.1|localhost|\[::1\])$/i.test(window.location.hostname || '');
        const targetOrigin = new URL(state.standaloneUrl).origin;
        showStandaloneLink = isLoopbackPage && window.location.origin !== targetOrigin;
      } catch {
        showStandaloneLink = false;
      }
    }
    if (showStandaloneLink) {
      standaloneLinkEl.href = state.standaloneUrl;
      standaloneLinkEl.classList.remove('hidden');
    } else {
      standaloneLinkEl.classList.add('hidden');
    }
  }

  // --- Live Run Status Banner ---
  function getThreadRuns(threadId) {
    let runningRun = null;
    const queuedRuns = [];
    for (const run of state.activeRuns.values()) {
      if (run.threadId !== threadId) continue;
      if (String(run.status || '').toLowerCase() === 'queued') {
        queuedRuns.push(run);
      } else if (!runningRun) {
        runningRun = run;
      }
    }
    return { runningRun, queuedRuns };
  }

  function getActiveRunForThread(threadId) {
    const { runningRun, queuedRuns } = getThreadRuns(threadId);
    return runningRun || queuedRuns[0] || null;
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
    if (totalSec < 60) return `${totalSec}s`;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${mins}m ${secs}s`;
  }

  function formatUsageSummary(usage) {
    if (!usage) return '';
    const input = Number(usage.inputTokens || 0);
    const cacheRead = Number(usage.cacheReadTokens || 0);
    const totalPrompt = input + cacheRead;
    if (totalPrompt <= 0 || cacheRead <= 0) return '';
    const pct = Math.round((cacheRead / totalPrompt) * 100);
    return `Cache ${pct}%`;
  }

  function stripStreamingActionPrefix(rawText) {
    return String(rawText || '')
      .replace(/<<<ACTION:[\s\S]*?>>>/g, '')
      .replace(/<<<ACTION:[\s\S]*$/g, '')
      .trim();
  }

  function updateElapsedElements() {
    const now = Date.now();
    document.querySelectorAll('[data-elapsed-start]').forEach((el) => {
      const started = Number(el.getAttribute('data-elapsed-start'));
      if (Number.isFinite(started) && started > 0) {
        el.textContent = formatDuration(now - started);
      }
    });
  }

  function ensureElapsedTicker() {
    if (state.activeRuns.size > 0) {
      updateElapsedElements();
      if (!elapsedTickerTimer) {
        elapsedTickerTimer = setInterval(() => {
          if (state.activeRuns.size === 0) {
            clearInterval(elapsedTickerTimer);
            elapsedTickerTimer = null;
            return;
          }
          updateElapsedElements();
        }, 1000);
      }
    } else if (elapsedTickerTimer) {
      clearInterval(elapsedTickerTimer);
      elapsedTickerTimer = null;
    }
  }

  function buildToolChipsHtml(tools) {
    const list = Array.isArray(tools) ? tools : [];
    if (!list.length) return '';
    const maxVisible = 30;
    const hiddenCount = Math.max(0, list.length - maxVisible);
    const visible = hiddenCount > 0 ? list.slice(-maxVisible) : list;
    const chips = visible
      .map((tl) => {
        const st = String(tl?.status || '').toLowerCase();
        const stateCls =
          st === 'in_progress' || st === 'running' || st === 'pending'
            ? 'is-running'
            : st === 'failed' || st === 'error' || st === 'rejected' || st === 'denied'
              ? 'is-error'
              : '';
        return `<span class="reasoning-tool-chip ${stateCls}">${escapeHtml(tl.summary || tl.name || 'tool')}</span>`;
      })
      .join('');
    const moreBadge =
      hiddenCount > 0
        ? `<span class="reasoning-tool-more">${escapeHtml(t('earlierToolsCount', { n: hiddenCount }))}</span>`
        : '';
    return `<div class="reasoning-tools">${moreBadge}${chips}</div>`;
  }

  function buildReasoningStepsHtml(reasoning, { isLive = false, waitingText = '' } = {}) {
    const steps = Array.isArray(reasoning?.steps) ? reasoning.steps : [];
    const fallbackThinking = String(reasoning?.thinking || '').trim();
    const fallbackTools = Array.isArray(reasoning?.toolCalls) ? reasoning.toolCalls : [];
    const resolvedWaiting = waitingText || t('thinkingWaiting');

    if (steps.length > 0) {
      return (
        steps
          .map((st, idx) => {
            const thought = String(st.thinking || '').trim();
            const tools = Array.isArray(st.toolCalls) ? st.toolCalls : [];
            if (!thought && tools.length === 0) return '';
            return `
              <div class="reasoning-step">
                <div class="reasoning-step-head">Step ${escapeHtml(st.stepIndex ?? idx + 1)}</div>
                ${thought ? `<div class="reasoning-thought">${escapeHtml(thought)}</div>` : ''}
                ${buildToolChipsHtml(tools)}
              </div>
            `;
          })
          .filter(Boolean)
          .join('') || (isLive ? `<div class="reasoning-waiting">${escapeHtml(resolvedWaiting)}</div>` : '')
      );
    }

    if (fallbackThinking || fallbackTools.length > 0) {
      return `
        <div class="reasoning-step">
          ${fallbackThinking ? `<div class="reasoning-thought">${escapeHtml(fallbackThinking)}</div>` : ''}
          ${buildToolChipsHtml(fallbackTools)}
        </div>
      `;
    }

    if (isLive) {
      return `<div class="reasoning-waiting">${escapeHtml(resolvedWaiting)}</div>`;
    }
    return '';
  }

  function buildReasoningPanelHtml({ key, reasoning, isLive = false, isOpen = false, startedAt = 0, waitingText = '' }) {
    const steps = Array.isArray(reasoning?.steps) ? reasoning.steps : [];
    const toolCalls = Array.isArray(reasoning?.toolCalls) ? reasoning.toolCalls : [];
    const stepCount = steps.length;
    const toolCount = toolCalls.length;
    const cacheTag = formatUsageSummary(reasoning?.usage);

    const metaParts = [];
    if (stepCount > 0) metaParts.push(t('stepsUnit', { n: stepCount }));
    if (toolCount > 0) metaParts.push(t('toolsUnit', { n: toolCount }));
    if (cacheTag) metaParts.push(cacheTag);

    const durationHtml =
      isLive && startedAt
        ? `<span class="reasoning-duration" data-elapsed-start="${escapeHtml(startedAt)}">${escapeHtml(formatDuration(Date.now() - startedAt))}</span>`
        : reasoning?.durationMs
          ? `<span class="reasoning-duration">${escapeHtml(formatDuration(reasoning.durationMs))}</span>`
          : '';

    const titleText = isLive ? t('thinkingLive') : t('thinkingDone');
    const bodyHtml = buildReasoningStepsHtml(reasoning, { isLive, waitingText });

    return `
      <div class="reasoning-panel ${isLive ? 'live' : ''}" data-reasoning-key="${escapeHtml(key)}">
        <button type="button" class="reasoning-head" aria-expanded="${String(isOpen)}">
          <span class="reasoning-head-left">
            <span class="trace-indicator ${isLive ? 'running' : ''}"></span>
            <span class="reasoning-title">${escapeHtml(titleText)}</span>
            ${metaParts.length ? `<span class="reasoning-meta">${escapeHtml(metaParts.join(' · '))}</span>` : ''}
            ${durationHtml}
          </span>
          <span class="reasoning-toggle">${escapeHtml(isOpen ? t('routingCollapse') : t('routingExpand'))}</span>
        </button>
        <div class="reasoning-body ${isOpen ? '' : 'hidden'}">
          ${bodyHtml}
        </div>
      </div>
    `;
  }

  function renderLiveThinkingCard({ deferScroll = false } = {}) {
    const entity = getActiveEntity();
    const activeRun = entity ? getActiveRunForThread(entity.id) : null;
    const existingRow = document.getElementById('live-thinking-row');

    if (!activeRun || !entity) {
      if (existingRow) {
        existingRow.remove();
        if (!deferScroll && entity && state.renderedFeedThreadId === entity.id) {
          if ((Number(messageFeedEl?.clientHeight) || 0) > 0 && isNearBottom(messageFeedEl)) {
            saveThreadScrollState(entity.id);
          }
          updateScrollToBottomButton(entity.id);
        }
      }
      return;
    }

    const shouldScroll = !deferScroll && shouldFollowFeedBottom(entity.id);
    const key = `live:${activeRun.runId}`;
    const isOpen = state.traceOpenOverrides.has(key) ? state.traceOpenOverrides.get(key) : true;

    const sender = (activeRun.botId && getEntity(activeRun.botId)) || entity;
    const showMiniAvatar = entity.kind === 'group' || entity.kind === 'chief';
    const shortLabel = sender.short || (sender.name || 'B').slice(0, 2);
    const threadMsgs = getThreadMessages(entity.id);
    const lastMsg = threadMsgs.length ? threadMsgs[threadMsgs.length - 1] : null;
    const hasStreamingBubble = Boolean(
      lastMsg && lastMsg.role === 'bot' && parseMeta(lastMsg.meta).streaming === true
    );
    const partialClean = hasStreamingBubble ? '' : stripStreamingActionPrefix(activeRun.partialText || '');
    const targetBot = sender && sender.kind !== 'group' ? sender : entity;
    const isWarmAcp = Boolean(
      targetBot &&
        targetBot.kind !== 'group' &&
        normalizeEngine(targetBot.engine) === 'acp' &&
        String(targetBot.agyConversationId || '').trim()
    );
    const waitingText = isWarmAcp ? t('thinkingWaitingWarm') : t('thinkingWaiting');

    const panelHtml = buildReasoningPanelHtml({
      key,
      reasoning: {
        thinking: activeRun.thinking || '',
        steps: activeRun.steps || [],
        toolCalls: activeRun.toolCalls || [],
        usage: activeRun.usage || null,
        model: activeRun.model || null,
      },
      isLive: true,
      isOpen,
      startedAt: activeRun.startedAt || Date.now(),
      waitingText,
    });

    const row = existingRow || document.createElement('div');
    row.id = 'live-thinking-row';
    row.className = 'msg-row in live-thinking-row';

    const prevBody = row.querySelector('.reasoning-body');
    const prevScrollTop = prevBody ? prevBody.scrollTop : 0;
    const wasAtBottom = prevBody
      ? prevBody.scrollHeight - prevBody.scrollTop - prevBody.clientHeight < 24
      : true;

    row.innerHTML = `
      ${showMiniAvatar ? `<div class="msg-mini-avatar">${buildBotAvatarInnerHtml(sender)}</div>` : ''}
      <div class="bubble live-thinking-bubble">
        ${entity.kind === 'group' && sender ? `
          <div class="bubble-sender" style="color:${escapeHtml(sender.color || '#5EB5F7')}">
            <span>${escapeHtml(getDisplayName(sender))}</span>
            ${getDisplayRole(sender) ? `<span class="bubble-sender-role">${escapeHtml(getDisplayRole(sender))}</span>` : ''}
          </div>
        ` : ''}
        ${panelHtml}
        ${partialClean ? `<div class="live-partial-preview bubble-text">${formatMessageText(partialClean)}</div>` : ''}
      </div>
    `;

    const headBtn = row.querySelector('.reasoning-head');
    if (headBtn) {
      headBtn.addEventListener('click', () => {
        state.traceOpenOverrides.set(key, !isOpen);
        renderLiveThinkingCard();
      });
    }

    if (!existingRow) {
      messageFeedEl.appendChild(row);
    }

    const nextBody = row.querySelector('.reasoning-body');
    if (nextBody && isOpen) {
      nextBody.scrollTop = wasAtBottom ? nextBody.scrollHeight : prevScrollTop;
    }

    if (!deferScroll) {
      if (shouldScroll) {
        restoreThreadScrollPosition(entity.id, { forceBottom: true });
      } else {
        updateScrollToBottomButton(entity.id);
      }
    }
  }

  function markRunTerminal(runId) {
    if (!runId) return;
    state.terminalRunIds.add(runId);
    if (state.terminalRunIds.size > 200) {
      const oldest = state.terminalRunIds.values().next().value;
      if (oldest) state.terminalRunIds.delete(oldest);
    }
  }

  function renderRunStatusBanner() {
    const { runningRun, queuedRuns } = getThreadRuns(state.activeId);
    const activeRun = runningRun || queuedRuns[0] || null;
    if (!activeRun) {
      runStatusBannerEl.classList.add('hidden');
      cancelRunBtn.removeAttribute('data-run-id');
      ensureElapsedTicker();
      return;
    }
    const label = activeRun.label || t('runningDefault');
    const queueBadgeHtml =
      runningRun && queuedRuns.length > 0
        ? ` <span class="run-status-queue-badge">${escapeHtml(t('queuedBadge', { n: queuedRuns.length }))}</span>`
        : '';
    if (activeRun.startedAt) {
      runStatusTextEl.innerHTML = `${escapeHtml(label)}${queueBadgeHtml} <span class="run-status-elapsed" data-elapsed-start="${escapeHtml(activeRun.startedAt)}">${escapeHtml(formatDuration(Date.now() - activeRun.startedAt))}</span>`;
    } else {
      runStatusTextEl.innerHTML = `${escapeHtml(label)}${queueBadgeHtml}`;
    }
    cancelRunBtn.setAttribute('data-run-id', activeRun.runId);
    runStatusBannerEl.classList.remove('hidden');
    ensureElapsedTicker();
  }

  cancelRunBtn.addEventListener('click', async () => {
    const runId = cancelRunBtn.getAttribute('data-run-id');
    if (!runId) return;
    cancelRunBtn.disabled = true;
    try {
      await apiFetch(`/api/runs/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });
      markRunTerminal(runId);
      state.activeRuns.delete(runId);
      renderRunStatusBanner();
      renderLiveThinkingCard();
      showToast(t('stopToast'));
    } catch (err) {
      showToast(t('stopFailed', { msg: err.message }));
    } finally {
      cancelRunBtn.disabled = false;
    }
  });

  function isActivelyViewingThread(threadId) {
    if (!threadId || threadId !== state.activeId) return false;
    if (document.hidden) return false;
    if (messengerShell?.classList?.contains('roster-open')) return false;
    if (typeof document.hasFocus === 'function' && !document.hasFocus()) return false;
    return true;
  }

  function computeDisplayedUnread(entity, { isActivelyViewing = false, pendingRead = false } = {}) {
    if (!entity || isActivelyViewing || pendingRead) return 0;
    return Math.max(0, Number(entity.unread) || 0);
  }

  function getDisplayedUnreadCount(entity) {
    if (!entity || !entity.id) return 0;
    return computeDisplayedUnread(entity, {
      isActivelyViewing: isActivelyViewingThread(entity.id),
      pendingRead: state.pendingReadThreads.has(entity.id),
    });
  }

  function unlockAudioContext() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtx) {
      try {
        audioCtx = new AudioCtx();
      } catch {
        audioCtx = null;
        return null;
      }
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  document.addEventListener('pointerdown', unlockAudioContext, { passive: true });
  document.addEventListener('keydown', unlockAudioContext, { passive: true });

  function playNotificationSound(kind = 'reply', { force = false } = {}) {
    if (!force) {
      const cfg = state.notificationSettings || {};
      if (cfg.enabled === false || cfg.sound === false || cfg.scope === 'muted') return;
      const now = Date.now();
      if (now - lastSoundAt < 3000) return;
      lastSoundAt = now;
    }
    const ctx = unlockAudioContext();
    if (!ctx || ctx.state === 'suspended') return;

    try {
      const now = ctx.currentTime;
      const notes = kind === 'permission' ? [440, 554.37] : [523.25, 659.25];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const startAt = now + idx * 0.085;
        const stopAt = startAt + 0.14;
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, startAt);
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(0.055, startAt + 0.018);
        gain.gain.exponentialRampToValueAtTime(0.0001, stopAt);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startAt);
        osc.stop(stopAt + 0.01);
      });
    } catch {
      // ignore audio playback restrictions
    }
  }

  function showInAppNotifBanner({ threadId, kind = 'reply', title, body, avatarHtml }) {
    if (!inAppNotifStackEl || !threadId) return;
    while (inAppNotifStackEl.children.length >= 3) {
      inAppNotifStackEl.firstElementChild?.remove();
    }
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `in-app-notif-banner ${kind === 'permission' ? 'is-perm' : 'is-reply'}`;
    card.innerHTML = `
      <span class="in-app-notif-avatar">${avatarHtml || ''}</span>
      <span class="in-app-notif-body">
        <span class="in-app-notif-title">${escapeHtml(title || '')}</span>
        <span class="in-app-notif-text">${escapeHtml(body || '')}</span>
      </span>
      <span class="in-app-notif-action">${escapeHtml(t('notifBannerView'))}</span>
    `;
    const dismissTimer = setTimeout(() => {
      card.remove();
    }, kind === 'permission' ? 6000 : 3800);
    card.addEventListener('click', () => {
      clearTimeout(dismissTimer);
      card.remove();
      selectEntity(threadId);
    });
    inAppNotifStackEl.appendChild(card);
  }

  function dispatchAgentNotification({ threadId, kind = 'reply', title, body, entity = null }) {
    const cfg = state.notificationSettings || {};
    if (cfg.enabled === false || cfg.scope === 'muted') return;
    if (kind === 'permission' && cfg.notifyOnPermission === false) return;

    const viewing = isActivelyViewingThread(threadId);
    if (cfg.scope !== 'always' && viewing) return;

    playNotificationSound(kind);

    const isWindowInactive =
      document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus());
    const canNative =
      typeof window.Notification === 'function' && window.Notification.permission === 'granted';

    if (cfg.desktop !== false && isWindowInactive && canNative) {
      try {
        const notif = new window.Notification(title || t('appTitle'), {
          body: String(body || '').slice(0, 120),
          tag: `agy-bot-${kind}-${threadId}`,
          renotify: true,
        });
        notif.onclick = () => {
          try { window.focus(); } catch {}
          selectEntity(threadId);
          notif.close();
        };
        return;
      } catch {
        // Fallback to in-app banner below
      }
    }

    if (!viewing || cfg.scope === 'always') {
      const targetEntity = entity || getEntity(threadId);
      showInAppNotifBanner({
        threadId,
        kind,
        title,
        body,
        avatarHtml: targetEntity ? renderEntityAvatarHtml(targetEntity, 'sm') : '',
      });
    }
  }

  function updateGlobalUnreadIndicators() {
    let totalUnread = 0;
    for (const ent of state.entities) {
      totalUnread += getDisplayedUnreadCount(ent);
    }
    const anyPendingPerm = state.pendingPermissions.size > 0;
    const anyRunning = state.activeRuns.size > 0;

    if (compactBackBadgeEl) {
      if (totalUnread > 0) {
        compactBackBadgeEl.textContent = totalUnread > 99 ? '99+' : String(totalUnread);
        compactBackBadgeEl.classList.remove('hidden');
      } else {
        compactBackBadgeEl.textContent = '';
        compactBackBadgeEl.classList.add('hidden');
      }
    }

    if (compactBackLiveDotEl) {
      compactBackLiveDotEl.classList.toggle('hidden', !anyPendingPerm && !anyRunning);
      compactBackLiveDotEl.classList.toggle('is-perm', anyPendingPerm);
      compactBackLiveDotEl.classList.toggle('is-running', !anyPendingPerm && anyRunning);
    }

    if (notifToggleBtn) {
      const cfg = state.notificationSettings || {};
      const muted = cfg.enabled === false || cfg.scope === 'muted' || (cfg.sound === false && cfg.desktop === false);
      notifToggleBtn.classList.toggle('is-muted', muted);
    }

    const baseTitle = t('appTitle');
    if (anyPendingPerm && totalUnread > 0) {
      document.title = `[!] (${totalUnread}) ${baseTitle}`;
    } else if (anyPendingPerm) {
      document.title = `[!] ${baseTitle}`;
    } else if (totalUnread > 0) {
      document.title = `(${totalUnread}) ${baseTitle}`;
    } else if (anyRunning) {
      document.title = `⋯ ${baseTitle}`;
    } else {
      document.title = baseTitle;
    }
  }

  function closeNotifSettingsPopover() {
    if (notifSettingsPopoverEl) {
      notifSettingsPopoverEl.classList.add('hidden');
      notifToggleBtn?.setAttribute('aria-expanded', 'false');
    }
  }

  async function saveNotificationSettingsPatch(patch) {
    const prev = state.notificationSettings || {};
    state.notificationSettings = { ...prev, ...patch };
    updateGlobalUnreadIndicators();
    try {
      const saved = await apiFetch('/api/settings/notifications', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (saved && typeof saved === 'object') {
        state.notificationSettings = saved;
      }
      if (document.hidden && !shouldKeepBackgroundSseAlive()) {
        disconnectSse();
        stopFallbackPoll();
      }
      updateGlobalUnreadIndicators();
      if (notifSettingsPopoverEl && !notifSettingsPopoverEl.classList.contains('hidden')) {
        renderNotifSettingsPopover();
      }
      showToast(t('notifSavedToast'));
    } catch {
      // Keep local choice if offline
    }
  }

  function renderNotifSettingsPopover() {
    if (!notifSettingsPopoverEl) return;
    const cfg = state.notificationSettings || {};
    const hasWebNotif = typeof window.Notification === 'function';
    const permState = hasWebNotif ? window.Notification.permission : 'unsupported';
    let permHintKey = 'notifDesktopUnsupported';
    if (permState === 'granted') permHintKey = 'notifDesktopGranted';
    else if (permState === 'denied') permHintKey = 'notifDesktopDenied';
    else if (permState === 'default') permHintKey = 'notifDesktopDefault';

    notifSettingsPopoverEl.innerHTML = `
      <div class="notif-popover-head">
        <span>${escapeHtml(t('notifHeading'))}</span>
        <button type="button" class="notif-test-btn" id="notif-test-sound-btn">${escapeHtml(t('notifTestSound'))}</button>
      </div>
      <label class="form-toggle-row notif-toggle-row">
        <input type="checkbox" id="notif-sound-cb" ${cfg.sound !== false ? 'checked' : ''} />
        <span>${escapeHtml(t('notifSoundLabel'))}</span>
      </label>
      <label class="form-toggle-row notif-toggle-row">
        <input type="checkbox" id="notif-desktop-cb" ${cfg.desktop !== false ? 'checked' : ''} />
        <span>${escapeHtml(t('notifDesktopLabel'))}</span>
      </label>
      <div class="notif-desktop-hint">${escapeHtml(t(permHintKey))}</div>
      <label class="form-toggle-row notif-toggle-row">
        <input type="checkbox" id="notif-perm-cb" ${cfg.notifyOnPermission !== false ? 'checked' : ''} />
        <span>${escapeHtml(t('notifPermAlertLabel'))}</span>
      </label>
      <label class="drawer-field notif-scope-field">
        <span>${escapeHtml(t('notifScopeLabel'))}</span>
        <select id="notif-scope-select">
          <option value="background_or_other" ${cfg.scope === 'background_or_other' ? 'selected' : ''}>${escapeHtml(t('notifScopeBackground'))}</option>
          <option value="always" ${cfg.scope === 'always' ? 'selected' : ''}>${escapeHtml(t('notifScopeAlways'))}</option>
          <option value="muted" ${cfg.scope === 'muted' ? 'selected' : ''}>${escapeHtml(t('notifScopeMuted'))}</option>
        </select>
      </label>
    `;

    document.getElementById('notif-test-sound-btn')?.addEventListener('click', () => {
      playNotificationSound('reply', { force: true });
      showToast(t('notifTestPlayedToast'));
    });
    document.getElementById('notif-sound-cb')?.addEventListener('change', (ev) => {
      saveNotificationSettingsPatch({ sound: Boolean(ev.target.checked), enabled: true });
    });
    document.getElementById('notif-desktop-cb')?.addEventListener('change', async (ev) => {
      const nextDesktop = Boolean(ev.target.checked);
      if (nextDesktop && typeof window.Notification === 'function' && window.Notification.permission === 'default') {
        try {
          await window.Notification.requestPermission();
        } catch {
          // Webview or restricted environment; falls back to in-app banner
        }
      }
      saveNotificationSettingsPatch({ desktop: nextDesktop, enabled: true });
    });
    document.getElementById('notif-perm-cb')?.addEventListener('change', (ev) => {
      saveNotificationSettingsPatch({ notifyOnPermission: Boolean(ev.target.checked) });
    });
    document.getElementById('notif-scope-select')?.addEventListener('change', (ev) => {
      const scope = ev.target.value;
      saveNotificationSettingsPatch({ scope, enabled: scope !== 'muted' });
    });
  }

  if (notifToggleBtn) {
    notifToggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeModelSwitcher();
      if (!notifSettingsPopoverEl) return;
      if (notifSettingsPopoverEl.classList.contains('hidden')) {
        renderNotifSettingsPopover();
        notifSettingsPopoverEl.classList.remove('hidden');
        notifToggleBtn.setAttribute('aria-expanded', 'true');
      } else {
        closeNotifSettingsPopover();
      }
    });
  }

  compactBackBtn.addEventListener('click', () => {
    messengerShell.classList.toggle('roster-open');
    if (isActivelyViewingThread(state.activeId) && Number(getActiveEntity()?.unread) > 0) {
      markThreadRead(state.activeId);
    }
  });

  rosterScrim.addEventListener('click', () => {
    messengerShell.classList.remove('roster-open');
    if (isActivelyViewingThread(state.activeId) && Number(getActiveEntity()?.unread) > 0) {
      markThreadRead(state.activeId);
    }
  });

  async function markThreadRead(id, { render = true, force = false } = {}) {
    const target = getEntity(id);
    if (!target || (!force && !(Number(target.unread) > 0))) return;
    if (state.pendingReadThreads.has(id)) {
      state.recheckReadThreads.add(id);
      target.unread = 0;
      return;
    }
    state.pendingReadThreads.add(id);
    target.unread = 0;
    if (render) {
      renderRoster();
      updateGlobalUnreadIndicators();
    }
    try {
      await apiFetch(`/api/threads/${encodeURIComponent(id)}/read`, { method: 'POST' });
    } catch {
      // Non-fatal
    } finally {
      state.pendingReadThreads.delete(id);
      const needsRecheck = state.recheckReadThreads.delete(id);
      const latest = getEntity(id);
      const hasFreshUnread = Boolean(latest && Number(latest.unread) > 0);
      if (needsRecheck || (hasFreshUnread && isActivelyViewingThread(id))) {
        markThreadRead(id, { render: false, force: true });
      } else {
        syncRosterLiveIndicators();
        updateGlobalUnreadIndicators();
      }
    }
  }

  async function selectEntity(id) {
    const target = getEntity(id);
    if (!target) return;

    const prevId = state.activeId;
    const changed = prevId !== id;
    if (changed && prevId) {
      saveActiveComposerDraft(prevId);
      saveThreadScrollState(prevId);
    }
    state.activeId = id;
    try {
      window.localStorage?.setItem(LAST_ACTIVE_STORAGE_KEY, id);
    } catch {
      // ignore storage restrictions
    }
    if (changed) {
      state.inspectorDirty = false;
      restoreActiveComposerDraft(id);
    }
    if (modelSwitcherPopoverEl) {
      modelSwitcherPopoverEl.classList.add('hidden');
    }
    if (mentionPopover) {
      mentionPopover.classList.add('hidden');
    }
    closeNotifSettingsPopover();
    state.freshReplyThreads.delete(id);
    messengerShell.classList.remove('roster-open');

    if (Number(target.unread) > 0) {
      markThreadRead(id, { render: false });
    }

    renderRoster();
    updateGlobalUnreadIndicators();
    renderChatHeader();
    renderScenarioBar();
    renderMessageFeed(false);
    renderPermissionDock();
    renderRunStatusBanner();
    if (state.inspectorOpen) renderInspector();

    if (!state.loadedThreads.has(id)) {
      try {
        const res = await apiFetch(`/api/threads/${encodeURIComponent(id)}/messages?limit=${WEB_PAGE_SIZE}`);
        const list = Array.isArray(res) ? res : (Array.isArray(res?.messages) ? res.messages : []);
        state.messagesByThread[id] = list.map((m) => ({
          ...m,
          threadId: id,
          meta: parseMeta(m.meta),
        }));
        state.threadPagination[id] = {
          hasMoreBefore: Boolean(res?.hasMoreBefore),
          oldestCursor: res?.oldestCursor || (list.length && list[0].seq ? String(list[0].seq) : null),
          loading: false,
        };
        state.loadedThreads.add(id);
        if (state.activeId === id) {
          renderMessageFeed(false);
        }
      } catch (err) {
        showToast(t('loadHistoryFailed', { msg: err.message }));
      }
    }
  }

  async function loadOlderMessages(threadId) {
    const page = state.threadPagination[threadId];
    if (!page || !page.hasMoreBefore || !page.oldestCursor || page.loading) return;
    page.loading = true;
    const btn = document.getElementById('load-older-messages-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = t('loadingOlderMessages');
    }
    try {
      const res = await apiFetch(
        `/api/threads/${encodeURIComponent(threadId)}/messages?before=${encodeURIComponent(page.oldestCursor)}&limit=${WEB_PAGE_SIZE}`
      );
      const older = Array.isArray(res?.messages) ? res.messages : [];
      const existing = Array.isArray(state.messagesByThread[threadId]) ? state.messagesByThread[threadId] : [];
      const seenIds = new Set(existing.map((m) => m.id));
      const toPrepend = older
        .filter((m) => m && !seenIds.has(m.id))
        .map((m) => ({ ...m, threadId, meta: parseMeta(m.meta) }));
      state.messagesByThread[threadId] = [...toPrepend, ...existing];
      page.hasMoreBefore = Boolean(res?.hasMoreBefore);
      if (res?.oldestCursor) {
        page.oldestCursor = res.oldestCursor;
      } else if (toPrepend.length && toPrepend[0].seq) {
        page.oldestCursor = String(toPrepend[0].seq);
      }
      page.loading = false;
      if (state.activeId === threadId) {
        if (
          toPrepend.length > 0 &&
          state.renderedFeedThreadId === threadId &&
          !needsFeedScrollRestoreOnVisible &&
          (Number(messageFeedEl?.clientHeight) || 0) > 0
        ) {
          const { anchorMsgId, anchorOffset } = captureVisibleAnchor(messageFeedEl);
          const prevSaved = state.scrollStateByThread.get(threadId);
          state.scrollStateByThread.set(threadId, {
            atBottom: false,
            scrollTop: messageFeedEl.scrollTop,
            anchorMsgId,
            anchorOffset,
            unseenBelowCount: Math.max(0, Number(prevSaved?.unseenBelowCount || 0)),
          });
          renderMessageFeed(false, { skipPreSave: true });
        } else {
          renderMessageFeed(false);
        }
      }
    } catch (err) {
      page.loading = false;
      showToast(t('loadOlderFailed', { msg: err.message }));
      if (state.activeId === threadId) renderMessageFeed(false);
    }
  }

  function getRosterItemLiveState(entityId) {
    const hasPendingPerm = Array.from(state.pendingPermissions.values()).some(
      (p) => (p.threadId || p.botId) === entityId
    );
    const { runningRun, queuedRuns } = getThreadRuns(entityId);
    const activeRun = runningRun || queuedRuns[0] || null;
    const queuedCount = runningRun ? queuedRuns.length : Math.max(0, queuedRuns.length - 1);

    if (hasPendingPerm) {
      return {
        mode: 'permission',
        statusText: t('rosterPermWaiting'),
        queuedCount,
      };
    }
    if (activeRun) {
      const st = String(activeRun.status || '').toLowerCase();
      let statusText = t('rosterStatusThinking');
      if (st === 'tool_calling') statusText = t('rosterStatusTool');
      else if (st === 'streaming' || activeRun.partialText) statusText = t('rosterStatusReplying');
      return {
        mode: 'running',
        statusText,
        queuedCount,
      };
    }
    return { mode: 'idle', statusText: '', queuedCount: 0 };
  }

  function getRosterDefaultPreview(entity) {
    return entity.id === 'chief' && (!entity.lastPreview || entity.lastPreview.startsWith('Ready.'))
      ? t('chiefDefaultRole')
      : entity.lastPreview || '';
  }

  function buildRosterBottomHtml(entity, live, preview) {
    const canDelete = entity.kind !== 'chief' && entity.id !== 'chief';
    const unread = getDisplayedUnreadCount(entity);
    const isFresh = (state.freshReplyThreads.get(entity.id) || 0) > Date.now();

    let previewHtml;
    if (live.mode === 'permission') {
      previewHtml = `<span class="roster-preview roster-perm-waiting">${escapeHtml(live.statusText)}</span>`;
    } else if (live.mode === 'running') {
      previewHtml = `<span class="roster-preview roster-typing-preview"><span class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></span><span class="roster-typing-label">${escapeHtml(live.statusText)}</span></span>`;
    } else {
      previewHtml = `<span class="roster-preview">${escapeHtml(preview)}</span>`;
    }

    const badges = [];
    if (state.editMode && canDelete) {
      badges.push(`<button type="button" class="roster-delete-btn" data-del-id="${escapeHtml(entity.id)}">${escapeHtml(t('remove'))}</button>`);
    } else {
      if (live.mode === 'permission') {
        badges.push(`<span class="roster-perm-badge" title="${escapeHtml(live.statusText)}">!</span>`);
      }
      if (live.queuedCount > 0) {
        badges.push(`<span class="roster-queue-pill">+${live.queuedCount}</span>`);
      }
      if (unread > 0) {
        badges.push(`<span class="unread-pill ${isFresh ? 'is-pop' : ''}">${unread > 99 ? '99+' : unread}</span>`);
      }
    }

    return `${previewHtml}<span class="roster-badges">${badges.join('')}</span>`;
  }

  function syncRosterLiveIndicators() {
    if (!rosterListEl) return;
    const rows = rosterListEl.querySelectorAll('.roster-item[data-entity-id]');
    const now = Date.now();
    rows.forEach((row) => {
      const entityId = row.getAttribute('data-entity-id');
      const entity = entityId ? getEntity(entityId) : null;
      if (!entity) return;
      const live = getRosterItemLiveState(entity.id);
      const unread = getDisplayedUnreadCount(entity);
      const isFresh = (state.freshReplyThreads.get(entity.id) || 0) > now;

      row.classList.toggle('is-replying', live.mode === 'running');
      row.classList.toggle('is-pending-perm', live.mode === 'permission');
      row.classList.toggle('has-unread', unread > 0);
      row.classList.toggle('is-fresh-reply', isFresh);

      const avatarWrap = row.querySelector('.roster-avatar-wrap');
      if (avatarWrap) {
        const dotEl = avatarWrap.querySelector('.roster-unread-dot');
        if (dotEl) dotEl.classList.toggle('hidden', !(unread > 0 && live.mode !== 'permission'));
        const permDotEl = avatarWrap.querySelector('.roster-perm-dot');
        if (permDotEl) permDotEl.classList.toggle('hidden', live.mode !== 'permission');
      }

      const bottomEl = row.querySelector('.roster-item-bottom');
      if (bottomEl) {
        bottomEl.innerHTML = buildRosterBottomHtml(entity, live, getRosterDefaultPreview(entity));
      }
    });
  }

  function scheduleFreshReplyCleanup() {
    if (freshReplyCleanupTimer) {
      clearTimeout(freshReplyCleanupTimer);
    }
    freshReplyCleanupTimer = setTimeout(() => {
      freshReplyCleanupTimer = null;
      const now = Date.now();
      let removed = false;
      for (const [tid, until] of state.freshReplyThreads.entries()) {
        if (until <= now) {
          state.freshReplyThreads.delete(tid);
          removed = true;
        }
      }
      if (removed) {
        syncRosterLiveIndicators();
      }
    }, 1450);
  }

  function renderRoster() {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = state.entities.filter((e) => {
      if (!q) return true;
      return (
        String(getDisplayName(e) || '').toLowerCase().includes(q) ||
        String(getDisplayRole(e) || '').toLowerCase().includes(q) ||
        String(e.keywords || '').toLowerCase().includes(q) ||
        String(e.lastPreview || '').toLowerCase().includes(q)
      );
    });

    const sortByLatestTime = (a, b) => {
      const pinDiff = (isTruthyFlag(b.pinned) ? 1 : 0) - (isTruthyFlag(a.pinned) ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      const tA = String(a.lastMessageAt || a.createdAt || '');
      const tB = String(b.lastMessageAt || b.createdAt || '');
      return tB.localeCompare(tA);
    };

    const chiefList = filtered.filter((e) => e.kind === 'chief');
    const botList = filtered.filter((e) => e.kind === 'bot').sort(sortByLatestTime);
    const groupList = filtered.filter((e) => e.kind === 'group').sort(sortByLatestTime);

    rosterListEl.innerHTML = '';
    const now = Date.now();

    const appendGroup = (label, items) => {
      if (!items.length) return;
      if (label) {
        const lbl = document.createElement('div');
        lbl.className = 'roster-section-label';
        lbl.textContent = label;
        rosterListEl.appendChild(lbl);
      }
      items.forEach((entity) => {
        const row = document.createElement('div');
        const unread = getDisplayedUnreadCount(entity);
        const live = getRosterItemLiveState(entity.id);
        const isFresh = (state.freshReplyThreads.get(entity.id) || 0) > now;
        const classes = ['roster-item'];
        if (entity.id === state.activeId) classes.push('active');
        if (live.mode === 'running') classes.push('is-replying');
        if (live.mode === 'permission') classes.push('is-pending-perm');
        if (unread > 0) classes.push('has-unread');
        if (isFresh) classes.push('is-fresh-reply');

        row.className = classes.join(' ');
        row.setAttribute('data-entity-id', entity.id);
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(entity.id === state.activeId));
        row.tabIndex = 0;

        const isPinned = isTruthyFlag(entity.pinned);
        const displayName = getDisplayName(entity);
        const preview = getRosterDefaultPreview(entity);
        const hasLastTime = Boolean(entity.lastTime);
        const rosterTimeText = hasLastTime ? formatRosterTime(entity.lastMessageAt, entity.lastTime) : '';
        const rosterTimeTitle = hasLastTime ? (formatFullLocalTimestamp(entity.lastMessageAt) || entity.lastTime) : '';

        row.innerHTML = `
          <div class="roster-avatar-wrap">
            <span class="roster-avatar-ring" aria-hidden="true"></span>
            ${renderEntityAvatarHtml(entity)}
            <span class="roster-unread-dot ${unread > 0 && live.mode !== 'permission' ? '' : 'hidden'}" aria-hidden="true"></span>
            <span class="roster-perm-dot ${live.mode === 'permission' ? '' : 'hidden'}" aria-hidden="true"></span>
          </div>
          <div class="roster-item-body">
            <div class="roster-item-top">
              <div class="roster-name-wrap">
                <span class="roster-name">${escapeHtml(displayName)}</span>
                ${isPinned ? `<span class="pin-icon" title="${escapeHtml(t('pinTitle'))}">${buildPinSvg()}</span>` : ''}
              </div>
              <span class="roster-time"${rosterTimeTitle ? ` title="${escapeHtml(rosterTimeTitle)}"` : ''}>${escapeHtml(rosterTimeText)}</span>
            </div>
            <div class="roster-item-bottom">
              ${buildRosterBottomHtml(entity, live, preview)}
            </div>
          </div>
        `;

        row.addEventListener('click', async (ev) => {
          const delBtn = ev.target.closest('[data-del-id]');
          if (delBtn) {
            ev.stopPropagation();
            const delId = delBtn.getAttribute('data-del-id');
            await handleDeleteBot(delId);
            return;
          }
          selectEntity(entity.id);
        });

        row.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            selectEntity(entity.id);
          }
        });

        rosterListEl.appendChild(row);
      });
    };

    appendGroup('', chiefList);
    appendGroup(t('rosterSpecialists'), botList);
    appendGroup(t('rosterGroups'), groupList);
  }

  async function handleDeleteBot(botId) {
    const target = getEntity(botId);
    try {
      await apiFetch(`/api/bots/${encodeURIComponent(botId)}`, { method: 'DELETE' });
      removeBotFromState(botId);
      showToast(t('removedToast', { name: target ? getDisplayName(target) : botId }));
    } catch (err) {
      showToast(t('removeFailed', { msg: err.message }));
    }
  }

  function removeBotFromState(botId) {
    state.entities = state.entities.filter((x) => x.id !== botId);
    delete state.messagesByThread[botId];
    state.loadedThreads.delete(botId);
    state.scrollStateByThread.delete(botId);
    if (state.draftsByThread.delete(botId)) {
      persistTextDrafts();
    }

    for (const grp of state.entities.filter((e) => e.kind === 'group')) {
      if (Array.isArray(grp.members) && grp.members.includes(botId)) {
        grp.members = grp.members.filter((m) => m !== botId);
      }
    }

    if (state.activeId === botId) {
      const fallback = getEntity('chief') || state.entities[0];
      state.activeId = fallback ? fallback.id : '';
      state.inspectorDirty = false;
      restoreActiveComposerDraft(state.activeId);
      renderChatHeader();
      renderScenarioBar();
      renderMessageFeed(false);
      renderRunStatusBanner();
    } else {
      renderChatHeader();
    }
    renderRoster();
    updateGlobalUnreadIndicators();
    if (state.inspectorOpen) renderInspector();
  }

  editRosterBtn.addEventListener('click', () => {
    state.editMode = !state.editMode;
    editRosterBtn.classList.toggle('active', state.editMode);
    editRosterBtn.textContent = state.editMode ? t('done') : t('edit');
    renderRoster();
  });

  if (themeToggleBtn) {
    themeToggleBtn.addEventListener('click', () => {
      const next = state.theme === 'light' ? 'dark' : 'light';
      applyTheme(next);
      apiFetch('/api/settings/theme', {
        method: 'POST',
        body: JSON.stringify({ theme: next }),
      }).catch(() => {});
    });
  }

  if (langToggleBtn) {
    langToggleBtn.addEventListener('click', async () => {
      const next = getLocale() === 'zh' ? 'en' : 'zh';
      setLocale(next);
      applyStaticChromeTranslations();
      renderConnectionStatus();
      renderRoster();
      renderChatHeader();
      renderScenarioBar();
      renderMessageFeed(false);
      renderPermissionDock();
      renderRunStatusBanner();
      if (state.inspectorOpen) {
        renderInspector();
      }
      apiFetch('/api/settings/lang', {
        method: 'POST',
        body: JSON.stringify({ lang: next }),
      }).catch(() => {});
    });
  }

  toggleSearchBtn.addEventListener('click', () => {
    const hidden = rosterSearchWrap.classList.toggle('hidden');
    if (!hidden) {
      rosterSearchInput.focus();
    } else {
      rosterSearchInput.value = '';
      state.searchQuery = '';
      renderRoster();
    }
  });

  rosterSearchInput.addEventListener('input', () => {
    state.searchQuery = rosterSearchInput.value;
    renderRoster();
  });

  function renderHeaderModelPill(entity) {
    if (!headerModelPillEl) return;
    if (!entity) {
      headerModelPillEl.className = 'header-model-pill hidden';
      headerModelPillEl.textContent = '';
      headerModelPillEl.removeAttribute('title');
      return;
    }

    if (entity.kind === 'group') {
      headerModelPillEl.className = 'header-model-pill hidden';
      headerModelPillEl.textContent = '';
      headerModelPillEl.removeAttribute('title');
      return;
    }

    const engine = normalizeEngine(entity.engine);
    const label = formatModelDisplay(entity);
    headerModelPillEl.textContent = label;
    headerModelPillEl.className = `header-model-pill ${engine === 'local' ? 'omlx' : 'resident'}`;
    headerModelPillEl.title = t('modelPillTitle', { label });
  }

  function formatPermissionDetail(toolCall) {
    if (!toolCall || typeof toolCall !== 'object') return t('permDefaultDetail');
    const title = toolCall.title || toolCall.name || '';
    const raw = toolCall.rawInput || toolCall.args;
    if (raw && typeof raw === 'object') {
      const cmd = raw.CommandLine || raw.command || raw.Path || raw.path || raw.url || '';
      if (cmd) return `${title ? `${title}: ` : ''}${String(cmd).slice(0, 220)}`;
    }
    return title || t('permDefaultDetail');
  }

  function isAlwaysAllowPermissionOption(opt) {
    const text = `${String(opt?.kind || '')} ${String(opt?.optionId || '')}`.toLowerCase();
    return text.includes('allow_always') && !/reject|deny|cancel/i.test(text);
  }

  function pickAllowPermissionOptionId(opts) {
    const valid = (Array.isArray(opts) ? opts : []).filter((opt) => {
      const text = `${String(opt?.kind || '')} ${String(opt?.optionId || '')}`.toLowerCase();
      return opt?.optionId && !/reject|deny|cancel/i.test(text);
    });
    const onceOpt = valid.find((opt) => /allow_once/i.test(`${opt.kind || ''} ${opt.optionId || ''}`));
    if (onceOpt) return onceOpt.optionId;
    const otherAllow = valid.find((opt) => !isAlwaysAllowPermissionOption(opt));
    if (otherAllow) return otherAllow.optionId;
    return valid[0]?.optionId || 'allow_once';
  }

  function renderPermissionDock() {
    if (!permissionDockEl) return;
    const list = Array.from(state.pendingPermissions.values()).filter(
      (p) => !p.threadId || p.threadId === state.activeId
    );
    if (!list.length) {
      permissionDockEl.classList.add('hidden');
      permissionDockEl.innerHTML = '';
      return;
    }

    permissionDockEl.innerHTML = list
      .map((perm) => {
        const opts =
          Array.isArray(perm.options) && perm.options.length
            ? perm.options
            : [
                { optionId: 'allow_once', name: t('permAllowOnce'), kind: 'allow_once' },
                { optionId: 'reject_once', name: t('permReject'), kind: 'reject_once' },
              ];
        const preview = perm.grantPreview && perm.grantPreview.signature ? perm.grantPreview : null;
        const hasAlwaysOpt = opts.some((opt) => isAlwaysAllowPermissionOption(opt));
        const alwaysAllowOptId = pickAllowPermissionOptionId(opts);
        return `
          <div class="permission-card" data-perm-id="${escapeHtml(perm.id)}">
            <div class="permission-head">
              <span class="permission-title">${escapeHtml(t('permTitle'))}</span>
              <span class="permission-bot">${escapeHtml(perm.botName || perm.botId || 'Agent')}</span>
            </div>
            <div class="permission-detail">${escapeHtml(formatPermissionDetail(perm.toolCall))}</div>
            <div class="permission-actions">
              ${opts
                .map((opt) => {
                  const kind = `${String(opt.kind || '')} ${String(opt.optionId || '')}`.toLowerCase();
                  const cls = kind.includes('reject') || kind.includes('deny') || kind.includes('cancel') ? 'reject' : 'allow';
                  const rememberAttr = preview && isAlwaysAllowPermissionOption(opt) ? ' data-perm-remember="1"' : '';
                  return `<button type="button" class="permission-opt-btn ${cls}" data-perm-id="${escapeHtml(perm.id)}" data-opt-id="${escapeHtml(opt.optionId)}"${rememberAttr}>${escapeHtml(opt.name || opt.optionId)}</button>`;
                })
                .join('')}
              ${
                preview && !hasAlwaysOpt
                  ? `<button type="button" class="permission-opt-btn allow" data-perm-id="${escapeHtml(perm.id)}" data-opt-id="${escapeHtml(alwaysAllowOptId)}" data-perm-remember="1">${escapeHtml(t('permAlwaysAllow', { tool: preview.displayLabel || preview.signature }))}</button>`
                  : ''
              }
              <button type="button" class="permission-opt-btn reject" data-perm-id="${escapeHtml(perm.id)}" data-perm-cancel="1">${escapeHtml(t('permCancel'))}</button>
            </div>
            ${
              preview && hasAlwaysOpt
                ? `<div class="perm-grant-hint">${escapeHtml(t('permWillRemember', { tool: preview.displayLabel || preview.signature }))}</div>`
                : ''
            }
          </div>
        `;
      })
      .join('');

    permissionDockEl.querySelectorAll('.permission-opt-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const permId = btn.getAttribute('data-perm-id');
        const optionId = btn.getAttribute('data-opt-id');
        const cancelled = btn.getAttribute('data-perm-cancel') === '1';
        const remember = btn.getAttribute('data-perm-remember') === '1';
        btn.disabled = true;
        try {
          await apiFetch(`/api/permissions/${encodeURIComponent(permId)}`, {
            method: 'POST',
            body: JSON.stringify(
              cancelled
                ? { cancelled: true }
                : { optionId, ...(remember ? { remember: true, scope: 'global' } : {}) }
            ),
          });
          state.pendingPermissions.delete(permId);
          renderPermissionDock();
        } catch (err) {
          btn.disabled = false;
          showToast(t('permFailed', { msg: err.message }));
        }
      });
    });

    permissionDockEl.classList.remove('hidden');
  }

  function closeModelSwitcher() {
    if (modelSwitcherPopoverEl) {
      modelSwitcherPopoverEl.classList.add('hidden');
    }
  }

  async function quickSwitchBotModel(entity, nextEngine, nextModel) {
    closeModelSwitcher();
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(entity.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ engine: nextEngine, model: nextModel }),
      });
      const updated = (res && (res.bot || res.entity)) || res;
      if (updated && updated.id) {
        upsertEntity(updated);
      }
      renderRoster();
      renderChatHeader();
      if (state.inspectorOpen) renderInspector();
      showToast(
        t('modelSwitchedToast', {
          name: getDisplayName(entity),
          label: formatModelDisplay(updated || { engine: nextEngine, model: nextModel }),
        })
      );
    } catch (err) {
      showToast(t('modelSwitchFailToast', { msg: err.message }));
    }
  }

  function renderLocalLimitBadgeHtml(text, extraClass = '') {
    const safe = escapeHtml(text);
    return `<span class="local-limit-badge-wrap${extraClass ? ` ${extraClass}` : ''}"><button type="button" class="local-limit-badge" aria-label="${safe}"><svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767L8.982 1.566zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5zm.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2z"/></svg><span class="local-limit-popover" role="tooltip">${safe}</span></button></span>`;
  }

  function openModelSwitcher(entity) {
    if (!modelSwitcherPopoverEl || !entity || entity.kind === 'group') return;
    const currentEngine = normalizeEngine(entity.engine);
    const currentModel =
      currentEngine === 'local'
        ? String(entity.model || '').trim()
        : normalizeAcpModel(entity.model);

    const localList = Array.isArray(state.localModels) ? state.localModels : [];
    const cloudList =
      Array.isArray(state.acpModels) && state.acpModels.length
        ? state.acpModels.map((m) => ({ value: m.modelId, label: m.name || m.modelId }))
        : [
            { value: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
            { value: 'gemini-4-hydrogen-medium', label: 'Gemini 4 Hydrogen (Medium)' },
            { value: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
            { value: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
            { value: 'pro', label: 'Pro (Auto)' },
            { value: 'flash', label: 'Flash (Auto)' },
          ];

    const presetLabel = getLocalPresetLabel();
    let html = '';
    if (entity.kind !== 'chief' && localList.length > 0) {
      html += `<div class="model-switch-group-label"><span>${escapeHtml(t('modelSwitchLocalGroup', { preset: presetLabel }))}</span>${renderLocalLimitBadgeHtml(t('localModelLimitShort'))}</div>`;
      html += localList
        .map((m) => {
          const active = currentEngine === 'local' && currentModel === m.id;
          const ctx = formatCtxLen(m.maxModelLen);
          return `
            <button type="button" class="model-switch-item ${active ? 'active' : ''}" data-sw-engine="local" data-sw-model="${escapeHtml(m.id)}">
              <span>${escapeHtml(m.id)}</span>
              <span class="model-switch-tag">${escapeHtml(ctx || presetLabel)}</span>
            </button>
          `;
        })
        .join('');
    }

    html += `<div class="model-switch-group-label">${escapeHtml(t('modelSwitchCloudGroup'))}</div>`;
    html += cloudList
      .map((m) => {
        const active = currentEngine !== 'local' && currentModel === m.value;
        return `
          <button type="button" class="model-switch-item ${active ? 'active' : ''}" data-sw-engine="acp" data-sw-model="${escapeHtml(m.value)}">
            <span>${escapeHtml(m.label)}</span>
            <span class="model-switch-tag">ACP</span>
          </button>
        `;
      })
      .join('');

    html += `
      <div class="model-switch-footer">
        <button type="button" class="model-switch-more-btn" id="model-switch-more-btn">${escapeHtml(t('modelSwitchMore'))}</button>
      </div>
    `;

    modelSwitcherPopoverEl.innerHTML = html;
    modelSwitcherPopoverEl.querySelectorAll('[data-sw-model]').forEach((btn) => {
      btn.addEventListener('click', () => {
        quickSwitchBotModel(entity, btn.getAttribute('data-sw-engine'), btn.getAttribute('data-sw-model'));
      });
    });

    const moreBtn = document.getElementById('model-switch-more-btn');
    if (moreBtn) {
      moreBtn.addEventListener('click', () => {
        closeModelSwitcher();
        state.inspectorOpen = true;
        inspectorDrawer.classList.remove('hidden');
        toggleInspectorBtn.setAttribute('aria-expanded', 'true');
        state.inspectorDirty = false;
        renderInspector();
      });
    }

    modelSwitcherPopoverEl.classList.remove('hidden');
  }

  if (headerModelPillEl) {
    headerModelPillEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const entity = getActiveEntity();
      if (!entity) return;
      if (entity.kind === 'group') {
        state.inspectorOpen = true;
        inspectorDrawer.classList.remove('hidden');
        toggleInspectorBtn.setAttribute('aria-expanded', 'true');
        state.inspectorDirty = false;
        renderInspector();
        return;
      }
      if (modelSwitcherPopoverEl && !modelSwitcherPopoverEl.classList.contains('hidden')) {
        closeModelSwitcher();
      } else {
        openModelSwitcher(entity);
      }
    });
  }

  document.addEventListener('click', (e) => {
    if (
      modelSwitcherPopoverEl &&
      !modelSwitcherPopoverEl.classList.contains('hidden') &&
      !modelSwitcherPopoverEl.contains(e.target) &&
      !headerModelPillEl?.contains(e.target)
    ) {
      closeModelSwitcher();
    }
    if (
      notifSettingsPopoverEl &&
      !notifSettingsPopoverEl.classList.contains('hidden') &&
      !notifSettingsPopoverEl.contains(e.target) &&
      !notifToggleBtn?.contains(e.target)
    ) {
      closeNotifSettingsPopover();
    }
  });

  if (restartSidecarBtn) {
    restartSidecarBtn.addEventListener('click', async () => {
      if (restartSidecarBtn.disabled) return;
      restartSidecarBtn.disabled = true;
      restartSidecarBtn.classList.add('spinning');
      showToast(t('restartingToast'));
      disconnectSse();

      let prevPid = null;
      let prevStartedAt = null;
      try {
        const signal =
          typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
            ? AbortSignal.timeout(5000)
            : undefined;
        const res = await apiFetch('/api/system/restart', {
          method: 'POST',
          ...(signal ? { signal } : {}),
        });
        prevPid = res?.pid || null;
        prevStartedAt = res?.startedAt || null;
      } catch (err) {
        restartSidecarBtn.disabled = false;
        restartSidecarBtn.classList.remove('spinning');
        showToast(t('restartFailed', { msg: err.message }));
        connectSse();
        return;
      }

      const deadline = Date.now() + 15000;
      const pollHealth = async () => {
        if (Date.now() > deadline) {
          restartSidecarBtn.disabled = false;
          restartSidecarBtn.classList.remove('spinning');
          window.location.reload();
          return;
        }
        try {
          const resp = await fetch(resolveApiUrl('/api/health'), { cache: 'no-store' });
          if (resp.ok) {
            const data = await resp.json().catch(() => null);
            const restarted = Boolean(
              data?.ok &&
                ((prevPid && data.pid && data.pid !== prevPid) ||
                  (prevStartedAt && data.startedAt && data.startedAt !== prevStartedAt))
            );
            if (restarted) {
              showToast(t('restartedToast'));
              setTimeout(() => window.location.reload(), 250);
              return;
            }
          }
        } catch {
          // retry
        }
        setTimeout(pollHealth, 400);
      };
      setTimeout(pollHealth, 400);
    });
  }

  // --- Chat Header & Quick Actions ---
  function renderChatHeader() {
    const entity = getActiveEntity();
    if (!entity) {
      headerAvatarEl.innerHTML = '';
      headerTitleEl.textContent = t('appTitle');
      headerBadgeEl.textContent = '';
      headerSubtitleEl.textContent = t('noActiveChat');
      renderHeaderModelPill(null);
      return;
    }
    const displayName = getDisplayName(entity);
    const displayRole = getDisplayRole(entity);
    const displaySubtitle = getDisplaySubtitle(entity);
    headerAvatarEl.innerHTML = renderEntityAvatarHtml(entity, 'sm');
    headerTitleEl.textContent = displayName;
    headerBadgeEl.textContent = displayRole;
    headerBadgeEl.classList.toggle('hidden', !displayRole);
    headerSubtitleEl.textContent = displaySubtitle;
    renderHeaderModelPill(entity);

    if (entity.kind === 'chief') {
      composerInput.placeholder = t('composerChiefPlaceholder');
    } else if (entity.kind === 'group') {
      composerInput.placeholder = t('composerGroupPlaceholder', { name: displayName });
    } else {
      composerInput.placeholder = t('composerBotPlaceholder', {
        name: displayName,
        role: displayRole || t('roleSpecialistFallback'),
      });
    }
  }

  function renderScenarioBar() {
    const entity = getActiveEntity();
    scenarioBarEl.innerHTML = '';

    if (!entity || (entity.kind !== 'chief' && entity.kind !== 'group')) {
      scenarioBarEl.classList.add('hidden');
      return;
    }

    scenarioBarEl.classList.remove('hidden');
    scenarioBarEl.classList.toggle('collapsed', state.scenarioCollapsed);

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'scenario-toggle-btn';
    toggleBtn.setAttribute('aria-expanded', String(!state.scenarioCollapsed));
    toggleBtn.textContent = state.scenarioCollapsed ? t('scenarioExpand') : t('scenarioCollapse');
    toggleBtn.addEventListener('click', () => {
      state.scenarioCollapsed = !state.scenarioCollapsed;
      renderScenarioBar();
    });
    scenarioBarEl.appendChild(toggleBtn);

    const chipsWrap = document.createElement('div');
    chipsWrap.className = 'scenario-chips-wrap';

    const chips = [];
    if (entity.kind === 'chief') {
      chips.push(
        {
          label: t('quickCreateCoder'),
          fn: () => submitUserText(t('quickCreateCoderPrompt'), [], { restoreOnError: false }),
        },
        {
          label: t('quickCreateWriter'),
          fn: () => submitUserText(t('quickCreateWriterPrompt'), [], { restoreOnError: false }),
        },
        {
          label: t('quickNewGroup'),
          fn: () => openCreateModal('group'),
        }
      );
    } else {
      chips.push(
        {
          label: t('quickGroupPing'),
          fn: () => {
            openMentionPopover();
            composerInput.focus();
          },
        },
        {
          label: t('quickBackToChief'),
          fn: () => selectEntity('chief'),
        }
      );
    }

    chips.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'scenario-chip';
      btn.textContent = c.label;
      btn.addEventListener('click', c.fn);
      chipsWrap.appendChild(btn);
    });

    scenarioBarEl.appendChild(chipsWrap);
  }

  // --- Message Feed Rendering ---
  function renderMessageFeed(forceScrollBottom = false, { skipPreSave = false } = {}) {
    const entity = getActiveEntity();
    if (entity && !forceScrollBottom && !skipPreSave && state.renderedFeedThreadId === entity.id) {
      saveThreadScrollState(entity.id);
    }

    const clearSeq = beginFeedScrollSuppression();
    try {
      messageFeedEl.innerHTML = '';
    } finally {
      endFeedScrollSuppression(clearSeq);
    }

    if (!entity) {
      state.renderedFeedThreadId = null;
      state.renderedFeedMsgCount = 0;
      messageFeedEl.innerHTML += `<div class="empty-feed-hint">${escapeHtml(t('backendConnecting'))}</div>`;
      updateScrollToBottomButton(null);
      return;
    }

    state.renderedFeedThreadId = entity.id;
    const messages = getThreadMessages(entity.id);
    if (!messages.length) {
      state.renderedFeedMsgCount = 0;
      messageFeedEl.innerHTML += `<div class="empty-feed-hint">${escapeHtml(t('emptyFeedHint', { name: getDisplayName(entity) }))}</div>`;
      updateScrollToBottomButton(entity.id);
      return;
    }
    state.renderedFeedMsgCount = messages.length;

    const pageState = state.threadPagination[entity.id];
    if (pageState && pageState.hasMoreBefore && pageState.oldestCursor) {
      const olderWrap = document.createElement('div');
      olderWrap.className = 'load-older-wrap';
      const olderBtn = document.createElement('button');
      olderBtn.type = 'button';
      olderBtn.id = 'load-older-messages-btn';
      olderBtn.className = 'load-older-btn';
      olderBtn.disabled = Boolean(pageState.loading);
      olderBtn.textContent = pageState.loading ? t('loadingOlderMessages') : t('loadOlderMessages');
      olderBtn.addEventListener('click', () => loadOlderMessages(entity.id));
      olderWrap.appendChild(olderBtn);
      messageFeedEl.appendChild(olderWrap);
    }

    let lastDayKey = null;
    messages.forEach((msg, msgIndex) => {
      const msgDayKey = getLocalDayKey(msg.createdAt);
      if (msgDayKey && msgDayKey !== lastDayKey) {
        const dayLabel = formatDayDividerLabel(msg.createdAt);
        if (dayLabel) {
          const dividerEl = document.createElement('div');
          dividerEl.className = 'date-divider';
          dividerEl.textContent = dayLabel;
          messageFeedEl.appendChild(dividerEl);
        }
        lastDayKey = msgDayKey;
      }

      const meta = parseMeta(msg.meta);
      const domMsgKey = getMessageDomKey(msg, msgIndex);

      if (msg.type === 'routing_trace') {
        const steps = Array.isArray(meta.steps)
          ? meta.steps
          : Array.isArray(msg.steps)
            ? msg.steps
            : [];
        const doneCount = steps.filter(
          (s) => s.done || s.error || s.status === 'done' || s.status === 'completed' || s.status === 'error' || s.status === 'failed'
        ).length;
        const running = steps.length > 0 && doneCount < steps.length;
        const msgKey = String(msg.id ?? msg.createdAt ?? meta.summaryTitle ?? 'trace');
        const defaultOpen = meta.open !== undefined ? Boolean(meta.open) : running;
        const isOpen = state.traceOpenOverrides.has(msgKey) ? state.traceOpenOverrides.get(msgKey) : defaultOpen;
        const summaryTitle = meta.summaryTitle || msg.summaryTitle || msg.text || t('routingDoneTitle');

        const traceBox = document.createElement('div');
        traceBox.className = 'routing-trace-box';
        traceBox.setAttribute('data-msg-id', domMsgKey);
        traceBox.innerHTML = `
          <button type="button" class="routing-trace-head" aria-expanded="${String(isOpen)}">
            <span class="routing-trace-status">
              <span class="trace-indicator ${running ? 'running' : ''}"></span>
              <span class="routing-trace-title">${running ? escapeHtml(t('routingRunning', { done: doneCount, total: steps.length })) : escapeHtml(summaryTitle)}</span>
            </span>
            <span class="routing-trace-toggle">${escapeHtml(isOpen ? t('routingCollapse') : t('routingExpand'))}</span>
          </button>
          <div class="routing-trace-body ${isOpen ? '' : 'hidden'}">
            ${steps
              .map((st) => {
                const isErr = Boolean(st.error || st.status === 'error' || st.status === 'failed');
                const isDone = Boolean(st.done || st.status === 'done' || st.status === 'completed');
                const cls = isErr ? 'error' : isDone ? '' : 'pending';
                const stateText = isErr ? t('stepError') : isDone ? t('stepDone') : t('stepRunning');
                return `
                  <div class="routing-step ${cls}">
                    <span>${escapeHtml(st.label || '')}</span>
                    <span class="routing-step-state">${escapeHtml(stateText)}</span>
                  </div>
                `;
              })
              .join('')}
          </div>
        `;
        traceBox.querySelector('.routing-trace-head').addEventListener('click', () => {
          state.traceOpenOverrides.set(msgKey, !isOpen);
          renderMessageFeed(false);
        });
        messageFeedEl.appendChild(traceBox);
        return;
      }

      const row = document.createElement('div');
      row.className = `msg-row ${msg.role === 'user' ? 'out' : 'in'}`;
      row.setAttribute('data-msg-id', domMsgKey);

      const sender = msg.senderId ? getEntity(msg.senderId) || entity : entity;
      const showMiniAvatar = msg.role !== 'user' && (entity.kind === 'group' || entity.kind === 'chief');

      let html = '';
      if (showMiniAvatar && sender) {
        html += `<div class="msg-mini-avatar">${buildBotAvatarInnerHtml(sender)}</div>`;
      }

      let extraInner = '';
      const createdBotId = meta.createdBotId || msg.createdBotId;
      if (createdBotId) {
        const created = getEntity(createdBotId);
        if (created) {
          extraInner += `
            <div class="creation-card">
              <div class="creation-card-left">
                ${renderEntityAvatarHtml(created, 'sm')}
                <div class="creation-info">
                  <div class="creation-name">${escapeHtml(getDisplayName(created))}</div>
                  <div class="creation-meta">${escapeHtml(getDisplayRole(created) || t('roleSpecialistFallback'))} · ${escapeHtml(formatModelDisplay(created))}</div>
                </div>
              </div>
              <button type="button" class="creation-enter-btn" data-jump-id="${escapeHtml(created.id)}">${escapeHtml(t('enterPrivateChat'))}</button>
            </div>
          `;
        }
      }

      const jumpTargets = Array.isArray(meta.jumpTargets)
        ? meta.jumpTargets
        : Array.isArray(msg.jumpTargets)
          ? msg.jumpTargets
          : [];
      if (jumpTargets.length) {
        extraInner += `
          <div class="jump-chips">
            ${jumpTargets.map((j) => `<button type="button" class="jump-chip" data-jump-id="${escapeHtml(j.id)}">${escapeHtml(j.label)}</button>`).join('')}
          </div>
        `;
      }

      const isErrorBubble = Boolean(meta.error || msg.type === 'error');
      const canForwardToChief = msg.role === 'bot' && entity.kind === 'bot' && !isErrorBubble;
      const canResume = Boolean(
        msg.role === 'bot' &&
          (meta.recovery === true ||
            (isErrorBubble &&
              (meta.partialProgress?.conversationId ||
                meta.partialProgress?.sessionEvicted ||
                Number(meta.partialProgress?.completedToolCount || 0) > 0)))
      );

      const reasoning = meta.reasoning;
      const hasReasoning = Boolean(
        msg.role === 'bot' &&
          reasoning &&
          (String(reasoning.thinking || '').trim() ||
            (Array.isArray(reasoning.steps) && reasoning.steps.length > 0) ||
            (Array.isArray(reasoning.toolCalls) && reasoning.toolCalls.length > 0))
      );
      const reasoningKey = `msg:${msg.id ?? msg.createdAt ?? row.className}`;
      const reasoningOpen =
        hasReasoning && state.traceOpenOverrides.has(reasoningKey)
          ? state.traceOpenOverrides.get(reasoningKey)
          : false;
      const reasoningHtml = hasReasoning
        ? buildReasoningPanelHtml({
            key: reasoningKey,
            reasoning,
            isLive: false,
            isOpen: reasoningOpen,
          })
        : '';

      const displayMsgText = getDisplayMessageText(msg);
      const localImages = msg.role === 'bot' ? extractLocalImages(displayMsgText) : [];
      const msgAttachments = Array.isArray(meta.attachments) ? meta.attachments : [];
      const attImages = msgAttachments.filter((a) => a && a.kind === 'image' && a.path);
      const attFiles = msgAttachments.filter((a) => a && a.kind !== 'image');

      const seenImgPaths = new Set();
      const allImageCards = [];
      for (const att of attImages) {
        if (seenImgPaths.has(att.path)) continue;
        seenImgPaths.add(att.path);
        allImageCards.push({ path: att.path, name: att.name || att.path.split(/[\\/]/).pop() || 'image' });
      }
      for (const imgPath of localImages) {
        if (seenImgPaths.has(imgPath)) continue;
        seenImgPaths.add(imgPath);
        allImageCards.push({ path: imgPath, name: imgPath.split(/[\\/]/).pop() || imgPath });
      }

      const imageGalleryHtml = allImageCards.length
        ? `<div class="msg-image-gallery">${allImageCards
            .map(({ path: imgPath, name: fileName }) => {
              const mediaUrl = buildMediaUrl(imgPath);
              return `
                <button type="button" class="msg-image-card" data-preview-image="${escapeHtml(imgPath)}" title="${escapeHtml(imgPath)}">
                  <img src="${escapeHtml(mediaUrl)}" alt="${escapeHtml(fileName)}" loading="lazy" />
                  <div class="msg-image-caption">
                    <span class="msg-image-name">${escapeHtml(fileName)}</span>
                    <span class="msg-image-hint">${escapeHtml(t('previewHint'))}</span>
                  </div>
                </button>
              `;
            })
            .join('')}</div>`
        : '';

      const fileChipsHtml = attFiles.length
        ? `<div class="msg-attachments">${attFiles
            .map((att) => `
              <span class="msg-file-chip" title="${escapeHtml(att.path || att.name || '')}">
                <span class="msg-file-chip-name">${escapeHtml(att.name || 'file')}</span>
                ${att.size ? `<span class="msg-file-chip-size">${escapeHtml(formatFileSize(att.size))}</span>` : ''}
              </span>
            `)
            .join('')}</div>`
        : '';

      html += `
        <div class="bubble ${isErrorBubble ? 'bubble-error' : ''}">
          ${msg.role === 'bot' && entity.kind === 'group' && sender ? `
            <div class="bubble-sender" style="color:${escapeHtml(sender.color || '#5EB5F7')}">
              <span>${escapeHtml(getDisplayName(sender))}</span>
              ${getDisplayRole(sender) ? `<span class="bubble-sender-role">${escapeHtml(getDisplayRole(sender))}</span>` : ''}
            </div>
          ` : ''}
          ${reasoningHtml}
          ${displayMsgText ? `<div class="bubble-text">${formatMessageText(displayMsgText)}</div>` : ''}
          ${imageGalleryHtml}
          ${fileChipsHtml}
          ${extraInner}
          <div class="bubble-footer">
            ${canResume ? `<button type="button" class="bubble-resume-btn" data-resume-thread="1">${escapeHtml(t('resumeTurn'))}</button>` : ''}
            ${canForwardToChief ? `<button type="button" class="bubble-cc-btn" data-cc-chief="1">${escapeHtml(t('ccToChief'))}</button>` : ''}
            ${(() => {
              const bubbleTime = formatMessageTime(msg.createdAt, msg.time || nowHHMM());
              const bubbleFullTime = formatFullLocalTimestamp(msg.createdAt) || msg.time || '';
              return `<span class="bubble-time"${bubbleFullTime ? ` title="${escapeHtml(bubbleFullTime)}"` : ''}>${escapeHtml(bubbleTime)}</span>`;
            })()}
          </div>
        </div>
      `;

      row.innerHTML = html;

      row.querySelectorAll('.msg-image-card img').forEach((imgEl) => {
        imgEl.addEventListener('load', () => {
          if (state.activeId !== entity.id || state.renderedFeedThreadId !== entity.id) return;
          if (getThreadScrollState(entity.id).atBottom !== false) {
            restoreThreadScrollPosition(entity.id, { forceBottom: true });
          } else {
            updateScrollToBottomButton(entity.id);
          }
        });
        imgEl.addEventListener('error', () => {
          const card = imgEl.closest('.msg-image-card');
          if (!card || card.querySelector('.msg-image-fallback')) return;
          imgEl.classList.add('hidden');
          const fb = document.createElement('div');
          fb.className = 'msg-image-fallback';
          fb.textContent = t('previewFallback');
          card.insertBefore(fb, card.firstChild);
        });
      });

      const reasoningHead = row.querySelector('.reasoning-head');
      if (reasoningHead && hasReasoning) {
        reasoningHead.addEventListener('click', () => {
          state.traceOpenOverrides.set(reasoningKey, !reasoningOpen);
          renderMessageFeed(false);
        });
      }

      row.querySelectorAll('[data-jump-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const jid = btn.getAttribute('data-jump-id');
          if (jid) selectEntity(jid);
        });
      });

      const resumeBtn = row.querySelector('[data-resume-thread]');
      if (resumeBtn) {
        resumeBtn.addEventListener('click', () => {
          resumeBtn.disabled = true;
          submitUserText(t('resumePrompt'), [], { restoreOnError: false });
        });
      }

      const ccBtn = row.querySelector('[data-cc-chief]');
      if (ccBtn) {
        ccBtn.addEventListener('click', async () => {
          ccBtn.disabled = true;
          try {
            await apiFetch('/api/threads/chief/ingest', {
              method: 'POST',
              body: JSON.stringify({
                fromBotId: entity.id,
                text: displayMsgText,
              }),
            });
            showToast(t('ccSuccess', { name: getDisplayName(entity) }));
          } catch (err) {
            showToast(t('ccFailed', { msg: err.message }));
          } finally {
            ccBtn.disabled = false;
          }
        });
      }

      messageFeedEl.appendChild(row);
    });

    renderLiveThinkingCard({ deferScroll: true });
    restoreThreadScrollPosition(entity.id, { forceBottom: forceScrollBottom });
  }

  let activeLightboxPath = '';

  function closeMediaLightbox() {
    if (!mediaLightboxEl) return;
    mediaLightboxEl.classList.add('hidden');
    if (mediaLightboxImgEl) {
      mediaLightboxImgEl.removeAttribute('src');
    }
    activeLightboxPath = '';
  }

  function openMediaLightbox(imgPath) {
    if (!mediaLightboxEl || !imgPath) return;
    activeLightboxPath = imgPath;
    const fileName = imgPath.split(/[\\/]/).pop() || imgPath;
    const mediaUrl = buildMediaUrl(imgPath);

    if (mediaLightboxNameEl) mediaLightboxNameEl.textContent = fileName;
    if (mediaLightboxDimsEl) mediaLightboxDimsEl.textContent = t('lightboxLoading');
    if (mediaLightboxOpenLink) mediaLightboxOpenLink.href = mediaUrl;
    if (mediaLightboxErrEl) mediaLightboxErrEl.classList.add('hidden');
    if (mediaLightboxImgEl) {
      mediaLightboxImgEl.classList.remove('hidden');
      mediaLightboxImgEl.alt = fileName;
      mediaLightboxImgEl.src = mediaUrl;
    }
    mediaLightboxEl.classList.remove('hidden');
  }

  if (mediaLightboxImgEl) {
    mediaLightboxImgEl.addEventListener('load', () => {
      if (mediaLightboxDimsEl && mediaLightboxImgEl.naturalWidth) {
        mediaLightboxDimsEl.textContent = `${mediaLightboxImgEl.naturalWidth} x ${mediaLightboxImgEl.naturalHeight}`;
      }
    });
    mediaLightboxImgEl.addEventListener('error', () => {
      if (mediaLightboxDimsEl) mediaLightboxDimsEl.textContent = '';
      mediaLightboxImgEl.classList.add('hidden');
      mediaLightboxErrEl?.classList.remove('hidden');
    });
  }

  mediaLightboxCloseBtn?.addEventListener('click', closeMediaLightbox);
  mediaLightboxStageEl?.addEventListener('click', (ev) => {
    if (ev.target === mediaLightboxStageEl) closeMediaLightbox();
  });
  mediaLightboxCopyBtn?.addEventListener('click', () => {
    if (!activeLightboxPath) return;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(activeLightboxPath).catch(() => {});
    }
    showToast(t('copiedPath', { path: activeLightboxPath }));
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      if (mediaLightboxEl && !mediaLightboxEl.classList.contains('hidden')) {
        closeMediaLightbox();
      } else if (grokImportModalEl && !grokImportModalEl.classList.contains('hidden')) {
        closeGrokImportModal();
      } else if (qrLightboxModalEl && !qrLightboxModalEl.classList.contains('hidden')) {
        closeQrLightbox();
      }
    }
  });

  messageFeedEl.addEventListener('click', (ev) => {
    const imgBtn = ev.target?.closest?.('[data-preview-image]');
    if (imgBtn) {
      const imgPath = imgBtn.getAttribute('data-preview-image');
      if (imgPath) openMediaLightbox(imgPath);
      return;
    }

    const fileBtn = ev.target?.closest?.('.md-file-ref[data-copy-path]');
    if (!fileBtn) return;
    const copyPath = fileBtn.getAttribute('data-copy-path');
    if (!copyPath) return;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(copyPath).catch(() => {});
    }
    showToast(t('copiedPath', { path: copyPath }));
  });

  messageFeedEl.addEventListener(
    'scroll',
    () => {
      if (isRestoringFeedScroll || !state.activeId) return;
      saveThreadScrollState(state.activeId);
      updateScrollToBottomButton(state.activeId);
    },
    { passive: true }
  );

  if (scrollToBottomBtn) {
    scrollToBottomBtn.addEventListener('click', () => {
      scrollActiveFeedToBottom();
    });
  }

  if (typeof ResizeObserver === 'function' && messageFeedEl) {
    const feedResizeObserver = new ResizeObserver(() => {
      const nextHeight = Number(messageFeedEl.clientHeight) || 0;
      const prevHeight = lastFeedClientHeight;
      lastFeedClientHeight = nextHeight;
      if (nextHeight <= 0) {
        if (state.renderedFeedThreadId) {
          needsFeedScrollRestoreOnVisible = true;
        }
        return;
      }
      if (!state.activeId || state.renderedFeedThreadId !== state.activeId) return;
      if (prevHeight <= 0 || needsFeedScrollRestoreOnVisible) {
        restoreThreadScrollPosition(state.activeId);
        return;
      }
      if (nextHeight !== prevHeight) {
        if (getThreadScrollState(state.activeId).atBottom !== false) {
          restoreThreadScrollPosition(state.activeId, { forceBottom: true });
        } else {
          if (isNearBottom(messageFeedEl)) {
            saveThreadScrollState(state.activeId);
          }
          updateScrollToBottomButton(state.activeId);
        }
      }
    });
    feedResizeObserver.observe(messageFeedEl);
  }

  function applyThreadCleared(threadId, entityPayload) {
    if (!threadId) return;
    state.messagesByThread[threadId] = [];
    state.threadPagination[threadId] = { hasMoreBefore: false, oldestCursor: null, loading: false };
    state.scrollStateByThread.delete(threadId);
    if (entityPayload) {
      upsertEntity(entityPayload);
    }
    for (const [runId, run] of Array.from(state.activeRuns.entries())) {
      if (run?.threadId === threadId) {
        state.activeRuns.delete(runId);
      }
    }
    renderRoster();
    if (threadId === state.activeId) {
      renderMessageFeed(true);
      renderRunStatusBanner();
      renderLiveThinkingCard();
      renderChatHeader();
      if (state.inspectorOpen) {
        renderInspector();
      }
    }
  }

  function formatFileSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () => reject(new Error('Failed to read file'));
      reader.readAsDataURL(file);
    });
  }

  function loadPersistedTextDrafts() {
    try {
      const raw = window.sessionStorage?.getItem(COMPOSER_DRAFTS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      let count = 0;
      for (const [threadId, text] of Object.entries(parsed)) {
        if (!threadId || typeof text !== 'string' || !text) continue;
        state.draftsByThread.set(threadId, { text, attachments: [] });
        count += 1;
        if (count >= MAX_PERSISTED_TEXT_DRAFTS) break;
      }
    } catch {
      // ignore storage restrictions
    }
  }

  function persistTextDrafts() {
    try {
      const entries = [];
      for (const [threadId, draft] of state.draftsByThread.entries()) {
        if (!threadId || !draft || typeof draft.text !== 'string' || !draft.text) continue;
        entries.push([threadId, draft.text]);
      }
      const recent = entries.slice(-MAX_PERSISTED_TEXT_DRAFTS);
      while (recent.length > 0) {
        const out = Object.create(null);
        for (const [tid, text] of recent) {
          out[tid] = text;
        }
        try {
          window.sessionStorage?.setItem(COMPOSER_DRAFTS_STORAGE_KEY, JSON.stringify(out));
          return;
        } catch {
          // Drop the oldest draft on QuotaExceededError so stale snapshots never freeze.
          recent.shift();
        }
      }
      window.sessionStorage?.removeItem(COMPOSER_DRAFTS_STORAGE_KEY);
    } catch {
      // ignore storage restrictions
    }
  }

  function getThreadDraft(threadId) {
    if (!threadId) return { text: '', attachments: [] };
    const stored = state.draftsByThread.get(threadId);
    if (!stored) return { text: '', attachments: [] };
    return {
      text: typeof stored.text === 'string' ? stored.text : '',
      attachments: Array.isArray(stored.attachments) ? stored.attachments : [],
    };
  }

  function setThreadDraft(threadId, patch = {}) {
    if (!threadId) return;
    const prev = getThreadDraft(threadId);
    const hasTextUpdate = Object.prototype.hasOwnProperty.call(patch, 'text');
    const nextText = hasTextUpdate ? String(patch.text ?? '') : prev.text;
    const nextAtts = Object.prototype.hasOwnProperty.call(patch, 'attachments')
      ? (Array.isArray(patch.attachments) ? patch.attachments : [])
      : prev.attachments;

    state.draftsByThread.delete(threadId);
    if (nextText || nextAtts.length > 0) {
      state.draftsByThread.set(threadId, { text: nextText, attachments: nextAtts });
    }
    if (hasTextUpdate) {
      persistTextDrafts();
    }
  }

  function bumpThreadCounter(counterMap, threadId, delta) {
    if (!threadId || !counterMap) return;
    const next = Math.max(0, (counterMap.get(threadId) || 0) + delta);
    if (next === 0) counterMap.delete(threadId);
    else counterMap.set(threadId, next);
  }

  function syncComposerActionButtons(threadId = state.activeId) {
    if (sendMsgBtn) {
      sendMsgBtn.disabled = Boolean(threadId && (state.sendingThreads?.get(threadId) || 0) > 0);
    }
    if (attachFileBtn) {
      attachFileBtn.disabled = Boolean(threadId && (state.uploadingThreads?.get(threadId) || 0) > 0);
    }
  }

  function resizeComposerInput() {
    if (!composerInput) return;
    composerInput.style.height = 'auto';
    composerInput.style.height = `${Math.min(composerInput.scrollHeight, 120)}px`;
  }

  function saveActiveComposerDraft(threadId = state.activeId) {
    if (!threadId || !composerInput) return;
    setThreadDraft(threadId, { text: composerInput.value });
  }

  function restoreActiveComposerDraft(threadId = state.activeId) {
    const draft = getThreadDraft(threadId);
    if (composerInput) {
      composerInput.value = draft.text;
      resizeComposerInput();
    }
    if (mentionPopover) {
      mentionPopover.classList.add('hidden');
    }
    renderPendingAttachments(threadId);
    syncComposerActionButtons(threadId);
  }

  function clearThreadDraft(threadId) {
    if (!threadId) return;
    const hadText = Boolean(state.draftsByThread.get(threadId)?.text);
    state.draftsByThread.delete(threadId);
    if (hadText) {
      persistTextDrafts();
    }
    if (threadId === state.activeId) {
      if (composerInput) {
        composerInput.value = '';
        resizeComposerInput();
      }
      if (mentionPopover) {
        mentionPopover.classList.add('hidden');
      }
      renderPendingAttachments();
    }
  }

  function renderPendingAttachments(threadId = state.activeId) {
    if (!composerAttachmentsEl) return;
    const targetThreadId = threadId;
    const list = getThreadDraft(targetThreadId).attachments;
    if (!list.length) {
      composerAttachmentsEl.innerHTML = '';
      composerAttachmentsEl.classList.add('hidden');
      return;
    }
    composerAttachmentsEl.innerHTML = list
      .map(
        (att, idx) => `
      <div class="composer-att-chip" title="${escapeHtml(att.path || att.name || '')}">
        ${att.kind === 'image' && att.path ? `<img class="composer-att-thumb" src="${escapeHtml(buildMediaUrl(att.path))}" alt="" />` : ''}
        <span class="composer-att-name">${escapeHtml(att.name || 'file')}</span>
        ${att.size ? `<span class="composer-att-size">${escapeHtml(formatFileSize(att.size))}</span>` : ''}
        <button type="button" class="composer-att-remove" data-remove-att="${idx}" aria-label="${escapeHtml(t('attachRemoveAria'))}">&times;</button>
      </div>
    `
      )
      .join('');
    composerAttachmentsEl.querySelectorAll('[data-remove-att]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (targetThreadId !== state.activeId) return;
        const idx = Number(btn.getAttribute('data-remove-att'));
        if (!Number.isNaN(idx)) {
          const cur = getThreadDraft(targetThreadId).attachments.slice();
          if (idx >= 0 && idx < cur.length) {
            cur.splice(idx, 1);
            setThreadDraft(targetThreadId, { attachments: cur });
            renderPendingAttachments();
          }
        }
      });
    });
    composerAttachmentsEl.classList.remove('hidden');
  }

  async function uploadComposerFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    const targetThreadId = state.activeId;
    if (!files.length || !targetThreadId || state.authLocked || !getEntity(targetThreadId)) return;
    bumpThreadCounter(state.uploadingThreads, targetThreadId, 1);
    syncComposerActionButtons(state.activeId);
    showToast(t('attachUploading'));
    try {
      for (const file of files) {
        if (getThreadDraft(targetThreadId).attachments.length >= 5) {
          showToast(t('attachTooMany'));
          break;
        }
        if (file.size > 8 * 1024 * 1024) {
          showToast(t('attachTooLarge', { name: file.name || 'file' }));
          continue;
        }
        const dataBase64 = await readFileAsBase64(file);
        const res = await apiFetch('/api/uploads', {
          method: 'POST',
          body: JSON.stringify({
            name: file.name || `pasted-${Date.now()}.png`,
            mimeType: file.type || 'application/octet-stream',
            dataBase64,
          }),
        });
        if (res && res.attachment && getEntity(targetThreadId)) {
          const cur = getThreadDraft(targetThreadId).attachments;
          if (cur.length < 5) {
            setThreadDraft(targetThreadId, { attachments: [...cur, res.attachment] });
            if (state.activeId === targetThreadId) {
              renderPendingAttachments();
            }
          }
        }
      }
    } catch (err) {
      showToast(t('attachUploadFail', { msg: err.message }));
    } finally {
      bumpThreadCounter(state.uploadingThreads, targetThreadId, -1);
      syncComposerActionButtons(state.activeId);
    }
  }

  // --- Send Message to Backend ---
  async function submitUserText(rawText, attachments = [], opts = {}) {
    const text = String(rawText || '').trim();
    const attList = Array.isArray(attachments) ? attachments : [];
    if (!text && attList.length === 0) return;
    const explicitThreadId = opts && typeof opts === 'object' ? opts.threadId || null : null;
    const restoreOnError = opts && typeof opts === 'object' ? opts.restoreOnError !== false : true;
    const entity = explicitThreadId ? getEntity(explicitThreadId) : getActiveEntity();
    if (!entity) return;
    const targetThreadId = entity.id;

    bumpThreadCounter(state.sendingThreads, targetThreadId, 1);
    syncComposerActionButtons(state.activeId);
    const clientMsgId = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      const res = await apiFetch(`/api/threads/${encodeURIComponent(targetThreadId)}/messages`, {
        method: 'POST',
        retryOnNetworkError: true,
        body: JSON.stringify({ text, attachments: attList, lang: getLocale(), clientMsgId }),
      });

      if (res && res.cleared) {
        applyThreadCleared(res.threadId || targetThreadId, res.entity || null);
        showToast(t('historyClearedToast', { name: getDisplayName(entity) }));
        return;
      }

      if (res && res.userMessage) {
        upsertMessage(targetThreadId, res.userMessage);
        if (state.activeId === targetThreadId) {
          renderMessageFeed(false);
        }
      }
      if (res && res.runId) {
        if (!state.activeRuns.has(res.runId) && !state.terminalRunIds.has(res.runId)) {
          const initialStatus = res.status || (getThreadRuns(targetThreadId).runningRun ? 'queued' : 'running');
          state.activeRuns.set(res.runId, {
            runId: res.runId,
            threadId: targetThreadId,
            botId: targetThreadId,
            botName: getDisplayName(entity),
            status: initialStatus,
            label: t('botThinking', { name: getDisplayName(entity) }),
          });
          renderRunStatusBanner();
          if (!lastSseEventAt) lastSseEventAt = Date.now();
          ensureSseWatchdog();
        }
      }
    } catch (err) {
      if (restoreOnError && getEntity(targetThreadId)) {
        const existing = getThreadDraft(targetThreadId);
        const patch = {};
        if (existing.text === '' && text) {
          patch.text = text;
        }
        if (existing.attachments.length === 0 && attList.length > 0) {
          patch.attachments = attList;
        }
        if (Object.keys(patch).length > 0) {
          setThreadDraft(targetThreadId, patch);
          if (state.activeId === targetThreadId) {
            if (patch.text !== undefined) {
              restoreActiveComposerDraft(targetThreadId);
            } else {
              renderPendingAttachments();
            }
          }
        }
      }
      showToast(t('sendFailedToast', { msg: err.message }));
    } finally {
      bumpThreadCounter(state.sendingThreads, targetThreadId, -1);
      syncComposerActionButtons(state.activeId);
    }
  }

  // --- Composer Interactions ---
  function handleSendFromInput() {
    const targetThreadId = state.activeId;
    if (
      !targetThreadId ||
      state.authLocked ||
      !getEntity(targetThreadId) ||
      (state.sendingThreads?.get(targetThreadId) || 0) > 0
    ) {
      return;
    }
    const val = composerInput.value;
    const atts = getThreadDraft(targetThreadId).attachments.slice();
    if (!val.trim() && atts.length === 0) return;
    clearThreadDraft(targetThreadId);
    submitUserText(val, atts, { threadId: targetThreadId, restoreOnError: true });
  }

  sendMsgBtn.addEventListener('click', handleSendFromInput);
  composerInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      if (sendMsgBtn?.disabled || (state.sendingThreads?.get(state.activeId) || 0) > 0) return;
      handleSendFromInput();
    }
  });

  composerInput.addEventListener('input', () => {
    resizeComposerInput();
    saveActiveComposerDraft(state.activeId);
    if (composerInput.value.endsWith('@')) {
      openMentionPopover();
    } else if (!composerInput.value.includes('@')) {
      mentionPopover.classList.add('hidden');
    }
  });

  function openMentionPopover() {
    const active = getActiveEntity();
    let bots = state.entities.filter((e) => e.kind === 'bot' || e.kind === 'chief');
    if (active && active.kind === 'group' && Array.isArray(active.members) && active.members.length) {
      const mSet = new Set(active.members);
      const scoped = bots.filter((b) => mSet.has(b.id));
      if (scoped.length) bots = scoped;
    }

    mentionPopover.innerHTML = bots
      .map(
        (b) => `
      <button type="button" class="mention-item" data-mention-name="${escapeHtml(b.name)}">
        <span>@${escapeHtml(getDisplayName(b))}</span>
        <span class="mention-role">${escapeHtml(getDisplayRole(b))}</span>
      </button>
    `
      )
      .join('');

    mentionPopover.querySelectorAll('.mention-item').forEach((item) => {
      item.addEventListener('click', () => {
        const name = item.getAttribute('data-mention-name');
        const cur = composerInput.value;
        composerInput.value = cur.endsWith('@') ? `${cur}${name} ` : `${cur}@${name} `;
        resizeComposerInput();
        saveActiveComposerDraft(state.activeId);
        mentionPopover.classList.add('hidden');
        composerInput.focus();
      });
    });
    mentionPopover.classList.remove('hidden');
  }

  mentionTriggerBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (mentionPopover.classList.contains('hidden')) openMentionPopover();
    else mentionPopover.classList.add('hidden');
  });

  if (attachFileBtn && composerFileInput) {
    attachFileBtn.addEventListener('click', () => {
      composerFileInput.value = '';
      composerFileInput.click();
    });
    composerFileInput.addEventListener('change', () => {
      if (composerFileInput.files?.length) {
        uploadComposerFiles(composerFileInput.files);
      }
    });
  }

  composerInput.addEventListener('paste', (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedImages = items
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (pastedImages.length > 0) {
      e.preventDefault();
      uploadComposerFiles(pastedImages);
    }
  });

  document.addEventListener('click', (e) => {
    if (
      !mentionPopover.classList.contains('hidden') &&
      !mentionPopover.contains(e.target) &&
      !mentionTriggerBtn.contains(e.target)
    ) {
      mentionPopover.classList.add('hidden');
    }
  });

  // --- Right Inspector Drawer ---
  function buildPermissionGrantsSectionHtml() {
    const grants = Array.isArray(state.permissionGrants) ? state.permissionGrants : [];
    return `
      <div class="drawer-section" id="inspector-permission-grants-section">
        <div class="drawer-section-title">${escapeHtml(t('permGrantsSection'))}</div>
        <div id="perm-grants-list" class="perm-grants-list">
          ${
            grants.length
              ? grants
                  .map((grant) => {
                    const scopeLabel =
                      grant.scope === 'thread' ? t('permGrantScopeThread') : t('permGrantScopeGlobal');
                    return `
                      <div class="perm-grant-row" data-grant-id="${escapeHtml(grant.id)}">
                        <div class="perm-grant-meta">
                          <div class="perm-grant-title-row">
                            <span class="perm-grant-label">${escapeHtml(grant.displayLabel || grant.signature)}</span>
                            <span class="perm-grant-scope">${escapeHtml(scopeLabel)}</span>
                          </div>
                          <div class="perm-grant-sig">${escapeHtml(grant.signature)}</div>
                          <div class="perm-grant-hits">${escapeHtml(t('permGrantHits', { n: Number(grant.hitCount || 0) }))}</div>
                        </div>
                        <button type="button" class="btn-danger-ghost perm-grant-revoke-btn" data-revoke-grant-id="${escapeHtml(grant.id)}">${escapeHtml(t('permGrantRevoke'))}</button>
                      </div>
                    `;
                  })
                  .join('')
              : `<div class="drawer-text">${escapeHtml(t('permGrantsEmpty'))}</div>`
          }
        </div>
        ${
          grants.length
            ? `<div class="conv-session-row" style="margin-top:8px;"><span></span><button type="button" id="perm-grants-clear-btn" class="btn-danger-ghost">${escapeHtml(t('permGrantsClearAll'))}</button></div>`
            : ''
        }
      </div>
    `;
  }

  function bindPermissionGrantsEvents() {
    const clearBtn = document.getElementById('perm-grants-clear-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', async () => {
        clearBtn.disabled = true;
        try {
          await apiFetch('/api/settings/permission-grants', { method: 'DELETE' });
          state.permissionGrants = [];
          refreshPermissionGrantsSectionDom();
          showToast(t('permGrantsClearedToast'));
        } catch (err) {
          clearBtn.disabled = false;
          showToast(t('saveFailed', { msg: err.message }));
        }
      });
    }

    inspectorBody.querySelectorAll('.perm-grant-revoke-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const grantId = btn.getAttribute('data-revoke-grant-id');
        if (!grantId) return;
        btn.disabled = true;
        try {
          await apiFetch(`/api/settings/permission-grants/${encodeURIComponent(grantId)}`, {
            method: 'DELETE',
          });
          state.permissionGrants = state.permissionGrants.filter((g) => g.id !== grantId);
          refreshPermissionGrantsSectionDom();
          showToast(t('permGrantRevokedToast'));
        } catch (err) {
          btn.disabled = false;
          showToast(t('saveFailed', { msg: err.message }));
        }
      });
    });
  }

  function refreshPermissionGrantsSectionDom() {
    const sectionEl = document.getElementById('inspector-permission-grants-section');
    if (!sectionEl) return;
    const temp = document.createElement('div');
    temp.innerHTML = buildPermissionGrantsSectionHtml().trim();
    const nextEl = temp.firstElementChild;
    if (nextEl) {
      sectionEl.replaceWith(nextEl);
      bindPermissionGrantsEvents();
    }
  }

  function renderInspectorRoutingHtml(entity) {
    const bots = state.entities.filter((e) => e.kind === 'bot');
    const title = entity && entity.kind === 'chief' ? t('routingSectionChief') : t('routingSectionGeneral');

    return `
      <div class="drawer-section" id="inspector-routing-section">
        <div class="drawer-section-title">${escapeHtml(title)}</div>
        ${bots.length ? bots.map((b) => `
          <div class="route-row">
            <span class="route-kw">${escapeHtml(b.keywords || b.role || '')}</span>
            <button type="button" class="route-target" data-route-jump="${escapeHtml(b.id)}">-> ${escapeHtml(getDisplayName(b))}</button>
          </div>
        `).join('') : `<div class="drawer-text">${escapeHtml(t('routingEmpty'))}</div>`}
      </div>
    `;
  }

  function bindInspectorRoutingClicks() {
    inspectorBody.querySelectorAll('[data-route-jump]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetId = btn.getAttribute('data-route-jump');
        if (targetId) selectEntity(targetId);
      });
    });
  }

  function refreshInspectorNonDestructive() {
    const entity = getActiveEntity();
    if (!entity || !state.inspectorOpen) return;

    const convEl = document.getElementById('inspector-conv-id');
    if (convEl) {
      convEl.textContent = entity.agyConversationId || t('sessionUnbound');
      convEl.title = entity.agyConversationId || t('sessionUnboundTitle');
    }

    const routingSection = document.getElementById('inspector-routing-section');
    if (routingSection) {
      const temp = document.createElement('div');
      temp.innerHTML = renderInspectorRoutingHtml(entity).trim();
      const nextEl = temp.firstElementChild;
      if (nextEl) {
        routingSection.replaceWith(nextEl);
        bindInspectorRoutingClicks();
      }
    }
  }

  function formatAcpProxyStatus(proxyCfg) {
    const cfg = proxyCfg || {};
    if (cfg.mode === 'direct') {
      return { text: t('acpProxyStatusDirect'), ok: true };
    }
    if (cfg.effectiveUrl && cfg.reachable !== false) {
      return {
        text: t('acpProxyStatusActive', {
          source: cfg.source || cfg.mode || 'auto',
          url: cfg.effectiveUrl,
        }),
        ok: true,
      };
    }
    if (cfg.detectedUrl && cfg.reachable === false) {
      return {
        text: t('acpProxyStatusUnreachable', { url: cfg.detectedUrl }),
        ok: false,
      };
    }
    return { text: t('acpProxyStatusNone'), ok: true };
  }

  function buildAcpProxySectionHtml() {
    const cfg = state.acpProxy || {};
    const mode = cfg.mode || 'auto';
    const status = formatAcpProxyStatus(cfg);
    return `
      <div class="drawer-section" id="inspector-acp-proxy-section">
        <div class="drawer-section-title">${escapeHtml(t('acpProxySection'))}</div>
        <form id="acp-proxy-form" class="drawer-form">
          <label class="drawer-field">
            <span>${escapeHtml(t('acpProxyModeLabel'))}</span>
            <select id="acp-proxy-mode" name="acpProxyMode">
              <option value="auto" ${mode === 'auto' ? 'selected' : ''}>${escapeHtml(t('acpProxyAuto'))}</option>
              <option value="direct" ${mode === 'direct' ? 'selected' : ''}>${escapeHtml(t('acpProxyDirect'))}</option>
              <option value="custom" ${mode === 'custom' ? 'selected' : ''}>${escapeHtml(t('acpProxyCustom'))}</option>
            </select>
          </label>
          <label class="drawer-field ${mode === 'custom' ? '' : 'hidden'}" id="acp-proxy-url-wrap">
            <span>${escapeHtml(t('acpProxyUrlLabel'))}</span>
            <input type="text" id="acp-proxy-url-input" value="${escapeHtml(cfg.customUrl || cfg.detectedUrl || 'http://127.0.0.1:10808')}" placeholder="http://127.0.0.1:10808" />
          </label>
          <div id="acp-proxy-status" class="local-endpoint-status ${status.ok ? 'ok' : ''}">${escapeHtml(status.text)}</div>
          <div class="drawer-text">${escapeHtml(t('acpProxyHint'))}</div>
          <div class="drawer-actions">
            <button type="submit" id="acp-proxy-save-btn" class="btn-solid">${escapeHtml(t('acpProxySave'))}</button>
          </div>
        </form>
      </div>
    `;
  }

  function buildLocalEndpointSectionHtml(hidden = false) {
    const cfg = state.localSettings || {};
    const presets = Array.isArray(cfg.presets) && cfg.presets.length ? cfg.presets : DEFAULT_LOCAL_PRESETS;
    const statusText = state.localAvailable
      ? t('localSavedOk', { url: cfg.baseUrl || '', count: state.localModels.length })
      : t('localSavedOffline', { url: cfg.baseUrl || 'http://127.0.0.1:8000' });

    return `
      <div class="drawer-section${hidden ? ' hidden' : ''}" id="inspector-local-endpoint-section">
        <div class="drawer-section-title">${escapeHtml(t('localEndpointSection'))}</div>
        <form id="local-endpoint-form" class="drawer-form">
          <div class="drawer-field">
            <span>${escapeHtml(t('localPresetLabel'))}</span>
            <div class="preset-pills">
              ${presets.map((p) => `
                <button type="button" class="preset-pill ${cfg.preset === p.id ? 'active' : ''}" data-preset-id="${escapeHtml(p.id)}" data-preset-url="${escapeHtml(p.defaultUrl)}">${escapeHtml(p.label)}</button>
              `).join('')}
            </div>
          </div>
          <label class="drawer-field">
            <span>${escapeHtml(t('localBaseUrlLabel'))}</span>
            <input type="text" id="local-base-url-input" value="${escapeHtml(cfg.baseUrl || 'http://127.0.0.1:8000')}" placeholder="http://127.0.0.1:8000" />
          </label>
          <label class="drawer-field">
            <span>${escapeHtml(t('localApiKeyLabel'))}</span>
            <input type="password" id="local-api-key-input" value="" placeholder="${escapeHtml(cfg.hasApiKey ? cfg.apiKeyMasked : t('localApiKeyPlaceholder'))}" autocomplete="off" />
          </label>
          <div id="local-endpoint-status" class="local-endpoint-status ${state.localAvailable ? 'ok' : ''}">${escapeHtml(statusText)}</div>
          <div class="drawer-actions">
            <button type="submit" id="local-endpoint-save-btn" class="btn-solid">${escapeHtml(t('localSaveTest'))}</button>
          </div>
        </form>
      </div>
    `;
  }

  function formatCountdownSeconds(sec) {
    const clamped = Math.max(0, Math.floor(sec));
    const m = String(Math.floor(clamped / 60)).padStart(2, '0');
    const s = String(clamped % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  function formatShortIsoTime(isoStr) {
    if (!isoStr) return '—';
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return '—';
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  }

  function stopPairingQrTimer() {
    if (pairingQrTimer) {
      clearInterval(pairingQrTimer);
      pairingQrTimer = null;
    }
  }

  function syncPairingQrCountdown() {
    const el = document.getElementById('pairing-qr-countdown');
    const activeQr = state.pairing.activeQr;
    if (!el || !activeQr?.expiresAt) {
      stopPairingQrTimer();
      return;
    }
    const remSec = Math.ceil((new Date(activeQr.expiresAt).getTime() - Date.now()) / 1000);
    if (remSec <= 0) {
      el.textContent = t('pairingExpired');
      el.classList.add('expired');
      stopPairingQrTimer();
    } else {
      el.textContent = t('pairingExpiresIn', { time: formatCountdownSeconds(remSec) });
      el.classList.remove('expired');
    }
  }

  function startPairingQrTimer() {
    stopPairingQrTimer();
    if (!state.pairing.activeQr?.expiresAt) return;
    syncPairingQrCountdown();
    pairingQrTimer = setInterval(syncPairingQrCountdown, 1000);
  }

  function refreshPairingSectionDom() {
    const existing = document.getElementById('inspector-pairing-section');
    if (!existing) return false;
    const temp = document.createElement('div');
    temp.innerHTML = buildPairingSectionHtml().trim();
    const replacement = temp.firstElementChild;
    if (!replacement) return false;
    existing.replaceWith(replacement);
    bindPairingSectionEvents();
    return true;
  }

  async function loadPairingData({ force = false } = {}) {
    if (!state.auth.isLocalHost) return;
    if (state.pairing.loading) return;
    if (state.pairing.loaded && !force) return;
    state.pairing.loading = true;
    try {
      const [infoRes, tokensRes] = await Promise.all([
        apiFetch('/api/pairing/info'),
        apiFetch('/api/auth/tokens'),
      ]);
      state.pairing.info = infoRes || null;
      if (!state.pairing.customUrl && infoRes?.recommendedUrl) {
        state.pairing.customUrl = infoRes.recommendedUrl;
      }
      if (infoRes?.authMode) {
        state.auth.mode = infoRes.authMode;
      }
      state.pairing.tokens = Array.isArray(tokensRes?.tokens) ? tokensRes.tokens : [];
      state.pairing.loaded = true;
    } catch (err) {
      showToast(t('pairingLoadFailed', { msg: err.message }));
    } finally {
      state.pairing.loading = false;
      if (state.inspectorOpen) {
        if (!refreshPairingSectionDom() && !state.inspectorDirty) {
          renderInspector();
        }
      }
    }
  }

  function buildPairingSectionHtml() {
    if (!state.auth.isLocalHost) {
      const dev = state.auth.device;
      return `
        <div class="drawer-section" id="inspector-pairing-section">
          <div class="drawer-section-title">${escapeHtml(t('pairingSection'))}</div>
          <div class="pairing-card">
            ${
              dev
                ? `<div class="local-endpoint-status ok">${escapeHtml(
                    t('pairingRemoteConnectedAs', { name: dev.name, platform: dev.platform })
                  )}</div>`
                : `<div class="drawer-text">${escapeHtml(t('pairingRemoteOptionalNote'))}</div>`
            }
            ${
              state.auth.authenticated && state.auth.via === 'cookie'
                ? `<div class="drawer-actions"><button type="button" id="pairing-signout-btn" class="btn-danger-ghost">${escapeHtml(t('pairingSignOutBtn'))}</button></div>`
                : ''
            }
          </div>
        </div>
      `;
    }

    const mode = state.auth.mode || 'remote_optional';
    const info = state.pairing.info;
    const urlValue = state.pairing.customUrl || info?.recommendedUrl || state.standaloneUrl || '';
    const urlHint = info?.tailscaleServeConfigured
      ? t('pairingUrlDetectedTs')
      : info?.tailscaleDnsName
        ? t('pairingUrlSuggestedTs')
        : t('pairingUrlFallbackLocal');
    const activeQr = state.pairing.activeQr;
    const tokens = Array.isArray(state.pairing.tokens) ? state.pairing.tokens : [];
    const activeTokensCount = tokens.filter((tk) => tk.active).length;
    const onceToken = state.pairing.createdTokenOnce;

    return `
      <div class="drawer-section" id="inspector-pairing-section">
        <div class="drawer-section-title">${escapeHtml(t('pairingSection'))}</div>
        <div class="pairing-card">
          <label class="drawer-field">
            <span>${escapeHtml(t('pairingRemotePolicyLabel'))}</span>
            <select id="pairing-auth-mode-select">
              <option value="remote_optional" ${mode === 'remote_optional' ? 'selected' : ''}>${escapeHtml(t('pairingModeOptional'))}</option>
              <option value="remote_required" ${mode === 'remote_required' ? 'selected' : ''}>${escapeHtml(t('pairingModeRequired'))}</option>
            </select>
          </label>
          <div class="drawer-text">${escapeHtml(mode === 'remote_required' ? t('pairingModeRequiredHint') : t('pairingModeOptionalHint'))}</div>

          <label class="drawer-field">
            <span>${escapeHtml(t('pairingUrlLabel'))}</span>
            <div class="pairing-url-row">
              <input type="text" id="pairing-base-url-input" value="${escapeHtml(urlValue)}" placeholder="${escapeHtml(t('pairingUrlPlaceholder'))}" />
              <button type="button" id="pairing-refresh-info-btn" class="btn-ghost">${escapeHtml(t('pairingRefreshBtn'))}</button>
            </div>
          </label>
          <div class="local-endpoint-status ${info?.tailscaleServeConfigured ? 'ok' : ''}">${escapeHtml(urlHint)}</div>

          <div class="drawer-actions">
            <button type="button" id="pairing-generate-qr-btn" class="btn-solid">${escapeHtml(t('pairingGenerateQrBtn'))}</button>
          </div>

          ${
            activeQr
              ? `
                <div class="pairing-qr-panel" id="pairing-qr-panel">
                  <button type="button" id="pairing-qr-enlarge-btn" class="pairing-qr-box" title="${escapeHtml(t('pairingQrTapEnlarge'))}">
                    ${activeQr.qrSvg}
                  </button>
                  <div class="drawer-text">${escapeHtml(t('pairingQrTapEnlarge'))}</div>
                  <div class="pairing-code-pill">${escapeHtml(activeQr.code)}</div>
                  <div id="pairing-qr-countdown" class="pairing-countdown"></div>
                  <div class="pairing-inline-actions">
                    <button type="button" id="pairing-copy-code-btn" class="btn-ghost">${escapeHtml(t('pairingCopyCode'))}</button>
                    <button type="button" id="pairing-copy-uri-btn" class="btn-ghost">${escapeHtml(t('pairingCopyUri'))}</button>
                  </div>
                </div>
              `
              : ''
          }

          <div class="drawer-field">
            <span>${escapeHtml(t('pairingScriptTokenTitle'))}</span>
            <form id="pairing-script-token-form" class="pairing-script-form">
              <input type="text" id="pairing-script-name-input" placeholder="${escapeHtml(t('pairingScriptNamePlaceholder'))}" />
              <button type="submit" id="pairing-create-token-btn" class="btn-ghost">${escapeHtml(t('pairingCreateTokenBtn'))}</button>
            </form>
          </div>

          ${
            onceToken
              ? `
                <div class="pairing-token-once" id="pairing-token-once-box">
                  <div class="drawer-text">${escapeHtml(t('pairingTokenOnceNotice'))}</div>
                  <code>${escapeHtml(onceToken.token)}</code>
                  <div class="pairing-inline-actions">
                    <button type="button" id="pairing-copy-once-token-btn" class="btn-solid">${escapeHtml(t('pairingCopyToken'))}</button>
                  </div>
                </div>
              `
              : ''
          }

          <div class="drawer-field">
            <span>${escapeHtml(t('pairingDevicesTitle', { count: activeTokensCount }))}</span>
            <div class="pairing-device-list" id="pairing-device-list">
              ${
                tokens.length
                  ? tokens
                      .map(
                        (tk) => `
                          <div class="pairing-device-row ${tk.active ? '' : 'is-revoked'}">
                            <div class="pairing-device-info">
                              <div class="pairing-device-name-row">
                                <span class="pairing-device-name">${escapeHtml(tk.name)}</span>
                                <span class="pairing-platform-tag">${escapeHtml(tk.platform || 'api')}</span>
                              </div>
                              <div class="pairing-device-meta">${escapeHtml(tk.tokenPrefix)}… · ${escapeHtml(
                                tk.active
                                  ? t('pairingLastSeen', { time: formatShortIsoTime(tk.lastSeenAt || tk.createdAt) })
                                  : t('pairingDeviceRevoked')
                              )}</div>
                            </div>
                            ${
                              tk.active
                                ? `<button type="button" class="btn-danger-ghost pairing-revoke-btn" data-revoke-token-id="${escapeHtml(tk.id)}" data-revoke-token-name="${escapeHtml(tk.name)}">${escapeHtml(t('pairingDeviceRevoke'))}</button>`
                                : ''
                            }
                          </div>
                        `
                      )
                      .join('')
                  : `<div class="drawer-text">${escapeHtml(t('pairingDevicesEmpty'))}</div>`
              }
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function bindPairingSectionEvents() {
    stopPairingQrTimer();

    const signOutBtn = document.getElementById('pairing-signout-btn');
    if (signOutBtn) {
      signOutBtn.addEventListener('click', async () => {
        try {
          await apiFetch('/api/auth/logout', { method: 'POST', body: JSON.stringify({}) });
          state.auth.authenticated = false;
          state.auth.via = null;
          state.auth.device = null;
          showToast(t('pairingSignedOutToast'));
          if (state.auth.mode === 'remote_required') {
            showAuthGate('required');
          } else {
            renderInspector();
          }
        } catch (err) {
          showToast(err.message);
        }
      });
    }

    if (!state.auth.isLocalHost) return;

    if (state.pairing.activeQr) {
      startPairingQrTimer();
    }

    const modeSelect = document.getElementById('pairing-auth-mode-select');
    if (modeSelect) {
      modeSelect.addEventListener('change', async () => {
        const nextMode = modeSelect.value;
        try {
          const res = await apiFetch('/api/settings/auth', {
            method: 'PATCH',
            body: JSON.stringify({ mode: nextMode }),
          });
          state.auth.mode = res?.mode || nextMode;
          showToast(t('pairingPolicySavedToast'));
          refreshPairingSectionDom();
        } catch (err) {
          showToast(t('saveFailed', { msg: err.message }));
        }
      });
    }

    const urlInput = document.getElementById('pairing-base-url-input');
    if (urlInput) {
      urlInput.addEventListener('input', () => {
        state.pairing.customUrl = urlInput.value.trim();
      });
    }

    const refreshBtn = document.getElementById('pairing-refresh-info-btn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => {
        state.pairing.customUrl = '';
        loadPairingData({ force: true });
      });
    }

    const genBtn = document.getElementById('pairing-generate-qr-btn');
    if (genBtn) {
      genBtn.addEventListener('click', async () => {
        genBtn.disabled = true;
        genBtn.textContent = t('pairingGenerating');
        try {
          const customUrl = urlInput ? urlInput.value.trim() : state.pairing.customUrl;
          const res = await apiFetch('/api/pairing/codes', {
            method: 'POST',
            body: JSON.stringify({
              ...(customUrl ? { url: customUrl } : {}),
              ...(state.pairing.info?.hostName ? { hostName: state.pairing.info.hostName } : {}),
            }),
          });
          state.pairing.activeQr = res;
          if (res?.url) state.pairing.customUrl = res.url;
          refreshPairingSectionDom();
        } catch (err) {
          showToast(t('pairingLoadFailed', { msg: err.message }));
          genBtn.disabled = false;
          genBtn.textContent = t('pairingGenerateQrBtn');
        }
      });
    }

    const enlargeBtn = document.getElementById('pairing-qr-enlarge-btn');
    if (enlargeBtn) {
      enlargeBtn.addEventListener('click', () => openQrLightbox(state.pairing.activeQr));
    }
    const copyCodeBtn = document.getElementById('pairing-copy-code-btn');
    if (copyCodeBtn) {
      copyCodeBtn.addEventListener('click', () => copyToClipboard(state.pairing.activeQr?.code));
    }
    const copyUriBtn = document.getElementById('pairing-copy-uri-btn');
    if (copyUriBtn) {
      copyUriBtn.addEventListener('click', () => copyToClipboard(state.pairing.activeQr?.uri));
    }

    const scriptForm = document.getElementById('pairing-script-token-form');
    const scriptNameInput = document.getElementById('pairing-script-name-input');
    if (scriptForm && scriptNameInput) {
      scriptForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const name = scriptNameInput.value.trim();
        if (!name) return;
        const submitBtn = document.getElementById('pairing-create-token-btn');
        if (submitBtn) submitBtn.disabled = true;
        try {
          const res = await apiFetch('/api/auth/tokens', {
            method: 'POST',
            body: JSON.stringify({ name, platform: 'cli' }),
          });
          state.pairing.createdTokenOnce = { token: res.token, device: res.device };
          await loadPairingData({ force: true });
          showToast(t('pairingTokenCreatedToast', { name }));
        } catch (err) {
          showToast(t('saveFailed', { msg: err.message }));
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    const copyOnceBtn = document.getElementById('pairing-copy-once-token-btn');
    if (copyOnceBtn) {
      copyOnceBtn.addEventListener('click', () =>
        copyToClipboard(state.pairing.createdTokenOnce?.token)
      );
    }

    inspectorBody.querySelectorAll('.pairing-revoke-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const tokenId = btn.getAttribute('data-revoke-token-id');
        const tokenName = btn.getAttribute('data-revoke-token-name') || '';
        if (!tokenId) return;
        btn.disabled = true;
        try {
          await apiFetch(`/api/auth/tokens/${encodeURIComponent(tokenId)}`, { method: 'DELETE' });
          showToast(t('pairingDeviceRevokedToast', { name: tokenName }));
          await loadPairingData({ force: true });
        } catch (err) {
          showToast(t('saveFailed', { msg: err.message }));
          btn.disabled = false;
        }
      });
    });
  }

  function renderInspector() {
    const entity = getActiveEntity();
    if (!entity) {
      inspectorBody.innerHTML = `<div class="drawer-text">${escapeHtml(t('inspectorNone'))}</div>`;
      return;
    }

    const isGroup = entity.kind === 'group';
    const isChief = entity.kind === 'chief';
    const engine = isChief ? 'acp' : normalizeEngine(entity.engine);
    const normalizedModel =
      engine === 'acp' ? normalizeAcpModel(entity.model) : String(entity.model || '').trim();
    const isCustomAcp = engine === 'acp' && !isKnownAcpModel(normalizedModel);
    const localSelectedIsCustom =
      !isKnownAcpModel(normalizedModel) &&
      Boolean(normalizedModel) &&
      !state.localModels.some((m) => m.id === normalizedModel);
    const isCustomLocal = engine === 'local' && (state.localModels.length === 0 || localSelectedIsCustom);
    const sandboxChecked = isTruthyFlag(entity.sandbox);
    const convIdText = entity.agyConversationId || t('sessionUnbound');
    const skills = Array.isArray(entity.skills) ? entity.skills : [];

    const currentColor = String(entity.color || '').toUpperCase();
    const swatchesHtml = !isGroup
      ? `
          <div class="avatar-color-swatches" role="group" aria-label="${escapeHtml(t('avatarColorLabel'))}">
            ${AVATAR_COLOR_THEMES.map((theme) => {
              const active = !entity.avatarUrl && currentColor === theme.color.toUpperCase();
              return `<button type="button" class="avatar-color-swatch ${active ? 'active' : ''}" data-avatar-color="${escapeHtml(theme.color)}" data-avatar-bg1="${escapeHtml(theme.bg1)}" data-avatar-bg2="${escapeHtml(theme.bg2)}" style="background:${escapeHtml(theme.color)}" title="${escapeHtml(t('avatarColorLabel'))}"></button>`;
            }).join('')}
          </div>
        `
      : '';

    let bodyHtml = `
      <div class="drawer-profile">
        <button type="button" id="inspector-avatar-trigger" class="drawer-avatar-btn" title="${escapeHtml(t('avatarUploadBtn'))}">
          ${renderEntityAvatarHtml(entity)}
          <span class="drawer-avatar-badge" aria-hidden="true">
            <svg viewBox="0 0 20 20" width="16" height="16" fill="none">
              <path d="M4.5 13.5V15.5H6.5L13.8 8.2L11.8 6.2L4.5 13.5Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>
              <path d="M10.7 7.3L12.7 9.3" stroke="currentColor" stroke-width="1.5"/>
            </svg>
          </span>
        </button>
        <input type="file" id="inspector-avatar-input" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden" />
        <div class="drawer-profile-meta">
          <div class="drawer-profile-name">${escapeHtml(getDisplayName(entity))}</div>
          <div class="drawer-profile-role">${escapeHtml(getDisplayRole(entity))}</div>
          <div class="drawer-avatar-actions">
            <button type="button" id="inspector-avatar-upload-btn" class="avatar-action-btn">${escapeHtml(t('avatarUploadBtn'))}</button>
            ${entity.avatarUrl ? `<button type="button" id="inspector-avatar-reset-btn" class="avatar-action-btn ghost">${escapeHtml(t('avatarResetBtn'))}</button>` : ''}
          </div>
          ${swatchesHtml}
        </div>
      </div>
    `;

    if (isGroup) {
      const memberIds = new Set(Array.isArray(entity.members) ? entity.members : []);
      const allBots = state.entities.filter((e) => e.kind !== 'group');
      bodyHtml += `
        <div class="drawer-section">
          <div class="drawer-section-title">${escapeHtml(t('groupMembersSection', { n: memberIds.size }))}</div>
          <div class="skill-tags">
            ${Array.from(memberIds).map((mid) => {
              const m = getEntity(mid);
              return m
                ? `<button type="button" class="member-chip" data-route-jump="${escapeHtml(m.id)}">${escapeHtml(getDisplayName(m))}</button>`
                : '';
            }).join('')}
          </div>
          <div class="drawer-text">${escapeHtml(t('groupMembersHint'))}</div>
          <form id="group-members-form" class="drawer-form">
            <div class="member-check-list">
              ${allBots.map((b) => `
                <label class="member-check-item">
                  <span class="member-check-left">
                    <input type="checkbox" name="groupMember" value="${escapeHtml(b.id)}" ${memberIds.has(b.id) ? 'checked' : ''} />
                    <span>${escapeHtml(getDisplayName(b))}</span>
                  </span>
                  <span class="member-check-role">${escapeHtml(getDisplayRole(b))}</span>
                </label>
              `).join('')}
            </div>
            <div class="drawer-actions">
              <button type="submit" id="save-group-members-btn" class="btn-solid">${escapeHtml(t('groupSaveMembers'))}</button>
            </div>
          </form>
        </div>
        <div class="drawer-section">
          <div class="drawer-section-title">${escapeHtml(t('historySection'))}</div>
          <div class="conv-session-row">
            <span class="drawer-text">${t('historyResetHint')}</span>
            <button type="button" id="inspector-clear-btn" class="btn-danger-ghost">${escapeHtml(t('historyClearBtn'))}</button>
          </div>
          <div class="conv-session-row">
            <span></span>
            <button type="button" id="inspector-delete-group-btn" class="btn-danger-ghost">${escapeHtml(t('groupDeleteBtn'))}</button>
          </div>
        </div>
      `;
    } else {
      const localStatusLabel = state.localAvailable ? t('localOnline') : t('localOffline');

      bodyHtml += `
        <div class="drawer-section">
          <div class="drawer-section-title">${escapeHtml(t('inspectorProfileSection'))}</div>
          <form id="inspector-edit-form" class="drawer-form">
            <label class="drawer-field">
              <span>${escapeHtml(t('inspectorEngine'))}</span>
              <select id="inspector-engine" name="engine" ${isChief ? 'disabled' : ''}>
                <option value="acp" ${engine === 'acp' ? 'selected' : ''}>${escapeHtml(t('engineAcpOption'))}</option>
                ${isChief ? '' : `<option value="local" ${engine === 'local' ? 'selected' : ''}>${escapeHtml(t('engineLocalOption'))}</option>`}
              </select>
            </label>

            <label class="drawer-field ${engine === 'acp' ? '' : 'hidden'}" id="inspector-model-preset-wrap">
              <span>${escapeHtml(t('inspectorCloudModel'))}</span>
              <select id="inspector-model-select" name="modelSelect">
                ${buildAcpModelOptionsHtml(engine === 'acp' ? normalizedModel : 'gemini-4-hydrogen-medium')}
              </select>
            </label>

            <label class="drawer-field ${isCustomAcp ? '' : 'hidden'}" id="inspector-acp-custom-wrap">
              <span>${escapeHtml(t('inspectorCustomCloudModel'))}</span>
              <input type="text" id="inspector-acp-custom" name="acpCustom" value="${escapeHtml(isCustomAcp ? normalizedModel : '')}" placeholder="gemini-4-carbon-high" />
            </label>

            <label class="drawer-field ${engine === 'local' ? '' : 'hidden'}" id="inspector-local-select-wrap">
              <span>${escapeHtml(t('inspectorLocalModel', { status: localStatusLabel }))}<span id="inspector-local-limit-hint" class="${engine === 'local' ? '' : 'hidden'}">${renderLocalLimitBadgeHtml(t('localModelLimitHint'))}</span></span>
              <select id="inspector-local-select" name="localSelect">
                ${buildLocalModelOptionsHtml(engine === 'local' ? normalizedModel : '')}
              </select>
            </label>

            <label class="drawer-field ${isCustomLocal ? '' : 'hidden'}" id="inspector-model-custom-wrap">
              <span>${escapeHtml(t('inspectorCustomLocalModel'))}</span>
              <input type="text" id="inspector-model-custom" name="modelCustom" value="${escapeHtml(localSelectedIsCustom ? normalizedModel : '')}" placeholder="qwen3-coder-next" />
            </label>

            <label class="drawer-field">
              <span>${escapeHtml(t('inspectorRole'))}</span>
              <input type="text" id="inspector-role" name="role" value="${escapeHtml(entity.role || '')}" />
            </label>

            <label class="drawer-field">
              <span>${escapeHtml(t('inspectorTone'))}</span>
              <textarea id="inspector-tone" name="tone" rows="3">${escapeHtml(entity.tone || '')}</textarea>
            </label>

            <label class="drawer-field">
              <span>${escapeHtml(t('inspectorInstructions'))}</span>
              <textarea id="inspector-instructions" name="instructions" rows="4" placeholder="${escapeHtml(t('inspectorInstructionsPlaceholder'))}">${escapeHtml(entity.instructions || '')}</textarea>
            </label>

            <label class="drawer-field">
              <span>${escapeHtml(t('inspectorMemory'))}</span>
              <textarea id="inspector-memory" name="memory" rows="3" placeholder="${escapeHtml(t('inspectorMemoryPlaceholder'))}">${escapeHtml(entity.memory || '')}</textarea>
            </label>

            ${entity.kind === 'bot' ? `
              <label class="drawer-field">
                <span>${escapeHtml(t('inspectorKeywords'))}</span>
                <input type="text" id="inspector-keywords" name="keywords" value="${escapeHtml(entity.keywords || '')}" />
              </label>
            ` : ''}

            <label class="form-toggle-row">
              <input type="checkbox" id="inspector-sandbox" name="sandbox" ${sandboxChecked ? 'checked' : ''} />
              <span>${escapeHtml(t('inspectorSandbox'))}</span>
            </label>

            <div class="drawer-actions">
              <button type="submit" id="inspector-save-btn" class="btn-solid">${escapeHtml(t('saveConfig'))}</button>
            </div>
          </form>
        </div>

        ${isChief ? buildAcpProxySectionHtml() : buildLocalEndpointSectionHtml(engine !== 'local')}

        <div class="drawer-section">
          <div class="drawer-section-title">${escapeHtml(t('sessionSection'))}</div>
          <div class="conv-session-row">
            <code id="inspector-conv-id" class="conv-id-pill" title="${escapeHtml(entity.agyConversationId || t('sessionUnboundTitle'))}">${escapeHtml(convIdText)}</code>
            <button type="button" id="inspector-reset-btn" class="btn-danger-ghost">${escapeHtml(t('sessionResetBtn'))}</button>
          </div>
          <div class="drawer-text">${escapeHtml(t('sessionResetHint'))}</div>
        </div>

        <div class="drawer-section">
          <div class="drawer-section-title">${escapeHtml(t('historySection'))}</div>
          <div class="conv-session-row">
            <span class="drawer-text">${t('historyResetHint')}</span>
            <button type="button" id="inspector-clear-btn" class="btn-danger-ghost">${escapeHtml(t('historyClearBtn'))}</button>
          </div>
        </div>
      `;

      if (skills.length) {
        bodyHtml += `
          <div class="drawer-section">
            <div class="drawer-section-title">${escapeHtml(t('skillsSection'))}</div>
            <div class="skill-tags">
              ${skills.map((s) => `<span class="skill-tag">${escapeHtml(s)}</span>`).join('')}
            </div>
          </div>
        `;
      }

      const pausedRoutines = Array.isArray(entity.pausedRoutines) ? entity.pausedRoutines : [];
      if (pausedRoutines.length) {
        bodyHtml += `
          <div class="drawer-section" id="inspector-paused-routines-section">
            <div class="drawer-section-title">${escapeHtml(t('inspectorPausedRoutinesSection'))}</div>
            <div class="drawer-text">${escapeHtml(t('inspectorPausedRoutinesHint'))}</div>
            <div class="grok-routines-list">
              ${pausedRoutines
                .map(
                  (r) => `
                  <div class="grok-routine-item">
                    <div class="grok-routine-head">
                      <span class="grok-routine-title">${escapeHtml(r.title || 'Routine')}</span>
                      <span class="grok-badge-muted">${escapeHtml(r.schedule || t('inspectorPausedBadge'))}</span>
                    </div>
                    ${r.description ? `<div class="grok-routine-desc">${escapeHtml(r.description)}</div>` : ''}
                  </div>
                `
                )
                .join('')}
            </div>
          </div>
        `;
      }
    }

    bodyHtml += renderInspectorRoutingHtml(entity);
    const totalJobsCount = Array.isArray(state.scheduledJobs) ? state.scheduledJobs.length : 0;
    bodyHtml += `
      <div class="drawer-section" id="inspector-scheduled-jobs-section">
        <div class="drawer-section-title">${escapeHtml(t('jobsSection'))}</div>
        <div class="drawer-text">${escapeHtml(t('jobsSectionDesc'))}</div>
        <div class="drawer-actions">
          <button type="button" id="inspector-open-jobs-btn" class="btn-solid">${escapeHtml(t('jobsOpenBtn', { count: totalJobsCount }))}</button>
          ${entity.kind !== 'group' && Array.isArray(entity.pausedRoutines) && entity.pausedRoutines.length > 0
            ? `<button type="button" id="inspector-convert-routines-btn" class="btn-ghost">${escapeHtml(t('jobsConvertRoutinesBtn'))}</button>`
            : ''}
        </div>
      </div>
    `;
    bodyHtml += `
      <div class="drawer-section" id="inspector-grok-import-section">
        <div class="drawer-section-title">${escapeHtml(t('grokImportSection'))}</div>
        <div class="drawer-text">${escapeHtml(t('grokImportDesc'))}</div>
        <div class="drawer-actions">
          <button type="button" id="inspector-open-grok-import-btn" class="btn-solid">${escapeHtml(t('grokImportOpenBtn'))}</button>
        </div>
      </div>
    `;
    bodyHtml += buildPermissionGrantsSectionHtml();
    bodyHtml += buildPairingSectionHtml();
    inspectorBody.innerHTML = bodyHtml;

    const openJobsBtn = document.getElementById('inspector-open-jobs-btn');
    if (openJobsBtn) {
      openJobsBtn.addEventListener('click', () => openJobsModal());
    }
    const convertRoutinesBtn = document.getElementById('inspector-convert-routines-btn');
    if (convertRoutinesBtn) {
      convertRoutinesBtn.addEventListener('click', async () => {
        try {
          const res = await apiFetch(`/api/bots/${encodeURIComponent(entity.id)}/routines/convert`, { method: 'POST' });
          await refreshScheduledJobsList();
          showToast(t('jobsConvertedToast', { count: (res.created || []).length }));
          openJobsModal();
        } catch (err) {
          showToast(err.message || 'Convert failed');
        }
      });
    }
    const openGrokImportBtn = document.getElementById('inspector-open-grok-import-btn');
    if (openGrokImportBtn) {
      openGrokImportBtn.addEventListener('click', () => openGrokImportModal());
    }

    bindInspectorRoutingClicks();
    bindPermissionGrantsEvents();
    bindPairingSectionEvents();

    // Avatar upload, reset, and theme color swatch handlers
    const avatarTriggerBtn = document.getElementById('inspector-avatar-trigger');
    const avatarUploadBtn = document.getElementById('inspector-avatar-upload-btn');
    const avatarResetBtn = document.getElementById('inspector-avatar-reset-btn');
    const avatarFileInput = document.getElementById('inspector-avatar-input');

    const triggerAvatarPicker = () => {
      if (avatarFileInput && !avatarUploadBtn?.disabled) {
        avatarFileInput.value = '';
        avatarFileInput.click();
      }
    };
    if (avatarTriggerBtn) avatarTriggerBtn.addEventListener('click', triggerAvatarPicker);
    if (avatarUploadBtn) avatarUploadBtn.addEventListener('click', triggerAvatarPicker);

    if (avatarFileInput) {
      avatarFileInput.addEventListener('change', async () => {
        const file = avatarFileInput.files?.[0];
        if (!file) return;
        if (avatarUploadBtn) {
          avatarUploadBtn.disabled = true;
          avatarUploadBtn.textContent = t('avatarUploading');
        }
        try {
          const dataUrl = await prepareAvatarDataUrl(file);
          const res = await apiFetch(`/api/bots/${encodeURIComponent(entity.id)}/avatar`, {
            method: 'POST',
            body: JSON.stringify({ dataUrl }),
          });
          const updated = (res && (res.entity || res.bot)) || null;
          if (updated) upsertEntity(updated);
          renderRoster();
          renderChatHeader();
          renderMessageFeed(false);
          renderInspector();
          showToast(t('avatarUpdatedToast', { name: getDisplayName(entity) }));
        } catch (err) {
          showToast(t('avatarUploadFailed', { msg: err.message }));
        } finally {
          if (avatarUploadBtn) {
            avatarUploadBtn.disabled = false;
            avatarUploadBtn.textContent = t('avatarUploadBtn');
          }
        }
      });
    }

    if (avatarResetBtn) {
      avatarResetBtn.addEventListener('click', async () => {
        avatarResetBtn.disabled = true;
        try {
          const res = await apiFetch(`/api/bots/${encodeURIComponent(entity.id)}/avatar`, {
            method: 'DELETE',
          });
          const updated = (res && (res.entity || res.bot)) || null;
          if (updated) upsertEntity(updated);
          renderRoster();
          renderChatHeader();
          renderMessageFeed(false);
          renderInspector();
          showToast(t('avatarResetToast', { name: getDisplayName(entity) }));
        } catch (err) {
          showToast(t('avatarUploadFailed', { msg: err.message }));
        } finally {
          avatarResetBtn.disabled = false;
        }
      });
    }

    inspectorBody.querySelectorAll('[data-avatar-color]').forEach((swatchBtn) => {
      swatchBtn.addEventListener('click', async () => {
        const color = swatchBtn.getAttribute('data-avatar-color');
        const bg1 = swatchBtn.getAttribute('data-avatar-bg1');
        const bg2 = swatchBtn.getAttribute('data-avatar-bg2');
        try {
          if (entity.avatarUrl) {
            await apiFetch(`/api/bots/${encodeURIComponent(entity.id)}/avatar`, {
              method: 'DELETE',
            });
          }
          const res = await apiFetch(`/api/bots/${encodeURIComponent(entity.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ color, bg1, bg2 }),
          });
          const updated = (res && (res.entity || res.bot)) || null;
          if (updated) upsertEntity(updated);
          renderRoster();
          renderChatHeader();
          renderMessageFeed(false);
          renderInspector();
        } catch (err) {
          showToast(t('avatarUploadFailed', { msg: err.message }));
        }
      });
    });

    // Group member edit handler
    const groupMembersForm = document.getElementById('group-members-form');
    if (groupMembersForm) {
      groupMembersForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const checked = Array.from(groupMembersForm.querySelectorAll('input[name="groupMember"]:checked')).map(
          (el) => el.value
        );
        if (!checked.length) {
          showToast(t('selectOneMember'));
          return;
        }
        const saveBtn = document.getElementById('save-group-members-btn');
        if (saveBtn) saveBtn.disabled = true;
        try {
          const res = await apiFetch(`/api/bots/${encodeURIComponent(entity.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ members: checked }),
          });
          const updated = (res && (res.entity || res.bot)) || null;
          if (updated) upsertEntity(updated);
          renderRoster();
          renderChatHeader();
          renderInspector();
          showToast(t('groupMembersUpdated'));
        } catch (err) {
          showToast(t('saveFailed', { msg: err.message }));
        } finally {
          if (saveBtn) saveBtn.disabled = false;
        }
      });
    }

    const deleteGroupBtn = document.getElementById('inspector-delete-group-btn');
    if (deleteGroupBtn) {
      deleteGroupBtn.addEventListener('click', () => handleDeleteBot(entity.id));
    }

    // ACP Upstream Proxy Settings handler (Chief inspector)
    const acpProxyForm = document.getElementById('acp-proxy-form');
    if (acpProxyForm) {
      const modeSelectEl = document.getElementById('acp-proxy-mode');
      const urlWrapEl = document.getElementById('acp-proxy-url-wrap');
      const urlInputEl = document.getElementById('acp-proxy-url-input');
      const statusEl = document.getElementById('acp-proxy-status');
      const saveProxyBtn = document.getElementById('acp-proxy-save-btn');

      if (modeSelectEl && urlWrapEl) {
        modeSelectEl.addEventListener('change', () => {
          urlWrapEl.classList.toggle('hidden', modeSelectEl.value !== 'custom');
        });
      }

      acpProxyForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (saveProxyBtn) {
          saveProxyBtn.disabled = true;
          saveProxyBtn.textContent = t('acpProxySaving');
        }
        try {
          const mode = modeSelectEl ? modeSelectEl.value : 'auto';
          const customUrl = urlInputEl ? urlInputEl.value.trim() : '';
          const res = await apiFetch('/api/settings/acp-proxy', {
            method: 'PATCH',
            body: JSON.stringify({ mode, ...(mode === 'custom' ? { customUrl } : {}) }),
          });
          if (res) {
            state.acpProxy = {
              mode: res.mode || 'auto',
              customUrl: res.customUrl || '',
              effectiveUrl: res.effectiveUrl || '',
              source: res.source || 'none',
              detectedUrl: res.detectedUrl || '',
              reachable: res.reachable !== false,
            };
          }
          const status = formatAcpProxyStatus(state.acpProxy);
          if (statusEl) {
            statusEl.textContent = status.text;
            statusEl.classList.toggle('ok', status.ok);
          }
          renderInspector();
          showToast(t('acpProxySavedToast'));
        } catch (err) {
          showToast(t('acpProxySaveFailed', { msg: err.message }));
        } finally {
          if (saveProxyBtn) {
            saveProxyBtn.disabled = false;
            saveProxyBtn.textContent = t('acpProxySave');
          }
        }
      });
    }

    // Local Endpoint Settings handler
    const localForm = document.getElementById('local-endpoint-form');
    if (localForm) {
      const baseInput = document.getElementById('local-base-url-input');
      const keyInput = document.getElementById('local-api-key-input');
      const statusEl = document.getElementById('local-endpoint-status');
      const saveLocalBtn = document.getElementById('local-endpoint-save-btn');
      let selectedPreset = state.localSettings?.preset || 'omlx';

      localForm.querySelectorAll('[data-preset-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedPreset = btn.getAttribute('data-preset-id') || 'custom';
          const defaultUrl = btn.getAttribute('data-preset-url');
          localForm.querySelectorAll('[data-preset-id]').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          if (defaultUrl && baseInput) baseInput.value = defaultUrl;
        });
      });

      localForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        if (saveLocalBtn) {
          saveLocalBtn.disabled = true;
          saveLocalBtn.textContent = t('localTesting');
        }
        try {
          const bodyPayload = {
            preset: selectedPreset,
            baseUrl: baseInput ? baseInput.value.trim() : '',
          };
          const rawKey = keyInput ? keyInput.value.trim() : '';
          if (rawKey) {
            bodyPayload.apiKey = rawKey;
          }
          const res = await apiFetch('/api/settings/local-llm', {
            method: 'PATCH',
            body: JSON.stringify(bodyPayload),
          });
          if (res) {
            state.localSettings = {
              preset: res.preset,
              baseUrl: res.baseUrl,
              hasApiKey: Boolean(res.hasApiKey),
              apiKeyMasked: res.apiKeyMasked || '',
              presets: res.presets || DEFAULT_LOCAL_PRESETS,
            };
            state.localAvailable = Boolean(res.localLlm?.ok);
            state.localModels = Array.isArray(res.localLlm?.models) ? res.localLlm.models : [];
          }
          const msg = state.localAvailable
            ? t('localSavedOk', { url: state.localSettings.baseUrl, count: state.localModels.length })
            : t('localSavedOffline', { url: state.localSettings.baseUrl });
          if (statusEl) {
            statusEl.textContent = msg;
            statusEl.classList.toggle('ok', state.localAvailable);
          }
          const prevEngine = document.getElementById('inspector-engine')?.value;
          renderInspector();
          if (prevEngine && prevEngine !== normalizeEngine(entity.engine)) {
            const restoredEngineEl = document.getElementById('inspector-engine');
            if (restoredEngineEl) {
              restoredEngineEl.value = prevEngine;
              restoredEngineEl.dispatchEvent(new Event('change'));
            }
          }
          renderChatHeader();
          showToast(msg);
        } catch (err) {
          showToast(t('localSaveFailed', { msg: err.message }));
        } finally {
          if (saveLocalBtn) {
            saveLocalBtn.disabled = false;
            saveLocalBtn.textContent = t('localSaveTest');
          }
        }
      });
    }

    const editForm = document.getElementById('inspector-edit-form');
    if (editForm) {
      const engineEl = document.getElementById('inspector-engine');
      const presetWrap = document.getElementById('inspector-model-preset-wrap');
      const acpCustomWrap = document.getElementById('inspector-acp-custom-wrap');
      const localSelectWrap = document.getElementById('inspector-local-select-wrap');
      const customWrap = document.getElementById('inspector-model-custom-wrap');
      const localEndpointSection = document.getElementById('inspector-local-endpoint-section');
      const localLimitHintEl = document.getElementById('inspector-local-limit-hint');
      const modelSelectEl = document.getElementById('inspector-model-select');
      const acpCustomEl = document.getElementById('inspector-acp-custom');
      const localSelectEl = document.getElementById('inspector-local-select');
      const modelCustomEl = document.getElementById('inspector-model-custom');
      const roleEl = document.getElementById('inspector-role');
      const toneEl = document.getElementById('inspector-tone');
      const instructionsEl = document.getElementById('inspector-instructions');
      const memoryEl = document.getElementById('inspector-memory');
      const keywordsEl = document.getElementById('inspector-keywords');
      const sandboxEl = document.getElementById('inspector-sandbox');
      const saveBtn = document.getElementById('inspector-save-btn');

      const syncInspectorModelFields = () => {
        const isLocal = engineEl.value === 'local';
        presetWrap.classList.toggle('hidden', isLocal);
        if (localSelectWrap) localSelectWrap.classList.toggle('hidden', !isLocal);
        customWrap.classList.toggle(
          'hidden',
          !isLocal || (localSelectEl ? localSelectEl.value !== '__custom__' : false)
        );
        if (acpCustomWrap) {
          acpCustomWrap.classList.toggle('hidden', isLocal || modelSelectEl.value !== '__custom__');
        }
        if (localEndpointSection) {
          localEndpointSection.classList.toggle('hidden', !isLocal);
        }
        if (localLimitHintEl) {
          localLimitHintEl.classList.toggle('hidden', !isLocal);
        }
      };

      editForm.addEventListener('input', () => {
        state.inspectorDirty = true;
      });
      editForm.addEventListener('change', () => {
        state.inspectorDirty = true;
      });

      engineEl.addEventListener('change', syncInspectorModelFields);
      modelSelectEl.addEventListener('change', syncInspectorModelFields);
      if (localSelectEl) localSelectEl.addEventListener('change', syncInspectorModelFields);

      editForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const selectedEngine = isChief ? 'acp' : engineEl.value;
        let selectedModel;
        if (selectedEngine === 'local') {
          if (localSelectEl && localSelectEl.value && localSelectEl.value !== '__custom__') {
            selectedModel = localSelectEl.value;
          } else {
            selectedModel = modelCustomEl.value.trim() || state.localModels[0]?.id || 'default';
          }
        } else if (modelSelectEl.value === '__custom__') {
          selectedModel = acpCustomEl?.value.trim() || 'gemini-4-hydrogen-medium';
        } else {
          selectedModel = modelSelectEl.value;
        }

        const payload = {
          engine: selectedEngine,
          model: selectedModel,
          role: roleEl.value.trim(),
          tone: toneEl.value.trim(),
          instructions: instructionsEl ? instructionsEl.value.trim() : '',
          memory: memoryEl ? memoryEl.value.trim() : '',
          sandbox: Boolean(sandboxEl.checked),
        };
        if (keywordsEl) {
          payload.keywords = keywordsEl.value.trim();
        }

        saveBtn.disabled = true;
        saveBtn.textContent = t('saving');
        try {
          const res = await apiFetch(`/api/bots/${encodeURIComponent(entity.id)}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          });
          const updated = (res && (res.entity || res.bot)) || null;
          if (updated) {
            upsertEntity(updated);
          }
          state.inspectorDirty = false;
          renderRoster();
          renderChatHeader();
          renderInspector();
          showToast(
            res?.sessionReset
              ? t('savedResetToast', { name: getDisplayName(entity) })
              : t('savedToast', { name: getDisplayName(entity) })
          );
        } catch (err) {
          showToast(t('saveFailed', { msg: err.message }));
        } finally {
          saveBtn.disabled = false;
          saveBtn.textContent = t('saveConfig');
        }
      });
    }

    const resetBtn = document.getElementById('inspector-reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        resetBtn.disabled = true;
        try {
          const res = await apiFetch(`/api/bots/${encodeURIComponent(entity.id)}/reset`, {
            method: 'POST',
          });
          const updated = (res && (res.entity || res.bot)) || null;
          if (updated) {
            upsertEntity(updated);
          } else {
            entity.agyConversationId = null;
          }
          refreshInspectorNonDestructive();
          showToast(t('sessionResetToast', { name: getDisplayName(entity) }));
        } catch (err) {
          showToast(t('sessionResetFail', { msg: err.message }));
        } finally {
          resetBtn.disabled = false;
        }
      });
    }

    const clearBtn = document.getElementById('inspector-clear-btn');
    if (clearBtn) {
      clearBtn.addEventListener('click', async () => {
        clearBtn.disabled = true;
        try {
          const res = await apiFetch(`/api/threads/${encodeURIComponent(entity.id)}/clear`, {
            method: 'POST',
          });
          applyThreadCleared(res?.threadId || entity.id, res?.entity || null);
          showToast(t('historyClearedToast', { name: getDisplayName(entity) }));
        } catch (err) {
          showToast(t('historyClearFail', { msg: err.message }));
        } finally {
          clearBtn.disabled = false;
        }
      });
    }
  }

  toggleInspectorBtn.addEventListener('click', () => {
    state.inspectorOpen = !state.inspectorOpen;
    inspectorDrawer.classList.toggle('hidden', !state.inspectorOpen);
    toggleInspectorBtn.setAttribute('aria-expanded', String(state.inspectorOpen));
    if (state.inspectorOpen) {
      state.inspectorDirty = false;
      renderInspector();
      if (state.auth.isLocalHost) {
        loadPairingData({ force: false });
      }
    } else {
      stopPairingQrTimer();
    }
  });

  closeInspectorBtn.addEventListener('click', () => {
    state.inspectorOpen = false;
    state.inspectorDirty = false;
    stopPairingQrTimer();
    inspectorDrawer.classList.add('hidden');
    toggleInspectorBtn.setAttribute('aria-expanded', 'false');
  });

  // --- Create Specialist Bot & Group Chat Modal ---
  function syncModalEngineFields() {
    const isLocal = newBotEngineEl.value === 'local';
    newBotModelPresetWrap.classList.toggle('hidden', isLocal);
    if (newBotLocalSelectWrap) {
      newBotLocalSelectWrap.classList.toggle('hidden', !isLocal);
    }
    const showLocalCustom = isLocal && (newBotLocalSelect ? newBotLocalSelect.value === '__custom__' : true);
    newBotModelCustomWrap.classList.toggle('hidden', !showLocalCustom);
    if (newBotLocalHint) {
      newBotLocalHint.classList.toggle('hidden', !showLocalCustom);
    }
    if (newBotLocalLimitHint) {
      newBotLocalLimitHint.classList.toggle('hidden', !isLocal);
    }
    if (newBotAcpCustomWrap) {
      newBotAcpCustomWrap.classList.toggle('hidden', isLocal || newBotModelSelect.value !== '__custom__');
    }
  }

  function switchModalTab(tab) {
    state.modalTab = tab === 'group' ? 'group' : 'bot';
    const isGroup = state.modalTab === 'group';
    tabCreateBotBtn?.classList.toggle('active', !isGroup);
    tabCreateBotBtn?.setAttribute('aria-selected', String(!isGroup));
    tabCreateGroupBtn?.classList.toggle('active', isGroup);
    tabCreateGroupBtn?.setAttribute('aria-selected', String(isGroup));
    createBotForm?.classList.toggle('hidden', isGroup);
    createGroupForm?.classList.toggle('hidden', !isGroup);
    if (isGroup) {
      renderGroupMemberPicker();
      document.getElementById('new-group-name')?.focus();
    } else {
      document.getElementById('new-bot-name')?.focus();
    }
  }

  function renderGroupMemberPicker() {
    if (!newGroupMembersListEl) return;
    const bots = state.entities.filter((e) => e.kind !== 'group');
    newGroupMembersListEl.innerHTML = bots
      .map(
        (b) => `
      <label class="member-check-item">
        <span class="member-check-left">
          <input type="checkbox" name="newGroupMember" value="${escapeHtml(b.id)}" checked />
          <span>${escapeHtml(getDisplayName(b))}</span>
        </span>
        <span class="member-check-role">${escapeHtml(getDisplayRole(b))}</span>
      </label>
    `
      )
      .join('');
  }

  newBotEngineEl.addEventListener('change', syncModalEngineFields);
  newBotModelSelect.addEventListener('change', syncModalEngineFields);
  if (newBotLocalSelect) newBotLocalSelect.addEventListener('change', syncModalEngineFields);
  tabCreateBotBtn?.addEventListener('click', () => switchModalTab('bot'));
  tabCreateGroupBtn?.addEventListener('click', () => switchModalTab('group'));

  function openCreateModal(initialTab = 'bot') {
    applyStaticChromeTranslations();
    newBotModelSelect.innerHTML = buildAcpModelOptionsHtml(newBotModelSelect.value || 'gemini-4-hydrogen-medium');
    if (newBotLocalSelect) {
      newBotLocalSelect.innerHTML = buildLocalModelOptionsHtml(newBotLocalSelect.value || '');
    }
    createModalBackdrop.classList.remove('hidden');
    syncModalEngineFields();
    switchModalTab(initialTab);
  }

  function closeCreateModal() {
    createModalBackdrop.classList.add('hidden');
    createBotForm.reset();
    createGroupForm?.reset();
    newBotModelSelect.innerHTML = buildAcpModelOptionsHtml('gemini-4-hydrogen-medium');
    if (newBotLocalSelect) {
      newBotLocalSelect.innerHTML = buildLocalModelOptionsHtml('');
    }
    syncModalEngineFields();
  }

  openCreateModalBtn.addEventListener('click', () => openCreateModal('bot'));
  closeModalBtn.addEventListener('click', closeCreateModal);
  cancelModalBtn.addEventListener('click', closeCreateModal);
  cancelGroupModalBtn?.addEventListener('click', closeCreateModal);

  createModalBackdrop.addEventListener('click', (e) => {
    if (e.target === createModalBackdrop) closeCreateModal();
  });

  createBotForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('new-bot-name').value.trim();
    const role = document.getElementById('new-bot-role').value.trim();
    const tone = document.getElementById('new-bot-tone').value.trim();
    const engine = newBotEngineEl.value;
    let model;
    if (engine === 'local') {
      if (newBotLocalSelect && newBotLocalSelect.value && newBotLocalSelect.value !== '__custom__') {
        model = newBotLocalSelect.value;
      } else {
        model = newBotModelCustom.value.trim() || state.localModels[0]?.id || 'default';
      }
    } else if (newBotModelSelect.value === '__custom__') {
      model = newBotAcpCustom?.value.trim() || 'gemini-4-hydrogen-medium';
    } else {
      model = newBotModelSelect.value;
    }
    const keywords = document.getElementById('new-bot-keywords').value.trim();
    const sandbox = Boolean(document.getElementById('new-bot-sandbox').checked);

    if (!name) return;

    submitCreateBtn.disabled = true;
    submitCreateBtn.textContent = t('creating');
    try {
      const res = await apiFetch('/api/bots', {
        method: 'POST',
        body: JSON.stringify({ name, role, tone, engine, model, keywords, sandbox }),
      });
      const created = (res && (res.bot || res.entity)) || res;
      if (created && created.id) {
        upsertEntity(created);
        if (!state.messagesByThread[created.id]) {
          state.messagesByThread[created.id] = [];
        }
        closeCreateModal();
        await selectEntity(created.id);
        showToast(t('createdBotToast', { name: getDisplayName(created) }));
      } else {
        closeCreateModal();
      }
    } catch (err) {
      showToast(t('createFailedToast', { msg: err.message }));
    } finally {
      submitCreateBtn.disabled = false;
      submitCreateBtn.textContent = t('createBotSubmit');
    }
  });

  if (createGroupForm) {
    createGroupForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = document.getElementById('new-group-name').value.trim();
      const subtitle = document.getElementById('new-group-desc').value.trim();
      const members = Array.from(
        createGroupForm.querySelectorAll('input[name="newGroupMember"]:checked')
      ).map((el) => el.value);

      if (!name) return;
      if (!members.length) {
        showToast(t('selectOneMember'));
        return;
      }

      submitCreateGroupBtn.disabled = true;
      submitCreateGroupBtn.textContent = t('creating');
      try {
        const res = await apiFetch('/api/groups', {
          method: 'POST',
          body: JSON.stringify({ name, subtitle, members }),
        });
        const created = (res && (res.entity || res.group)) || res;
        if (created && created.id) {
          upsertEntity(created);
          if (!state.messagesByThread[created.id]) {
            state.messagesByThread[created.id] = [];
          }
          closeCreateModal();
          await selectEntity(created.id);
          showToast(t('createdGroupToast', { name: created.name }));
        } else {
          closeCreateModal();
        }
      } catch (err) {
        showToast(t('createFailedToast', { msg: err.message }));
      } finally {
        submitCreateGroupBtn.disabled = false;
        submitCreateGroupBtn.textContent = t('createGroupSubmit');
      }
    });
  }

  // --- SSE Event Subscription ---
  function handleSsePayload(eventName, payload) {
    if (!payload || typeof payload !== 'object') return;

    if (eventName === 'theme_updated') {
      const nextTheme = payload.theme;
      if (nextTheme === 'light' || nextTheme === 'dark') {
        applyTheme(nextTheme);
      }
      return;
    }

    if (eventName === 'acp_proxy_updated') {
      state.acpProxy = {
        mode: payload.mode || 'auto',
        customUrl: payload.customUrl || '',
        effectiveUrl: payload.effectiveUrl || '',
        source: payload.source || 'none',
        detectedUrl: payload.detectedUrl || '',
        reachable: payload.reachable !== false,
      };
      if (state.inspectorOpen && !state.inspectorDirty) renderInspector();
      return;
    }

    if (eventName === 'local_settings_updated') {
      state.localSettings = {
        preset: payload.preset || 'omlx',
        baseUrl: payload.baseUrl || state.localSettings.baseUrl,
        hasApiKey: Boolean(payload.hasApiKey),
        apiKeyMasked: payload.apiKeyMasked || '',
        presets: payload.presets || state.localSettings.presets,
      };
      state.localAvailable = Boolean(payload.localLlm?.ok);
      state.localModels = Array.isArray(payload.localLlm?.models) ? payload.localLlm.models : [];
      if (state.inspectorOpen && !state.inspectorDirty) renderInspector();
      return;
    }

    if (eventName === 'notification_settings_updated') {
      state.notificationSettings = { ...(state.notificationSettings || {}), ...payload };
      if (document.hidden && !shouldKeepBackgroundSseAlive()) {
        disconnectSse();
        stopFallbackPoll();
      }
      updateGlobalUnreadIndicators();
      if (notifSettingsPopoverEl && !notifSettingsPopoverEl.classList.contains('hidden')) {
        renderNotifSettingsPopover();
      }
      return;
    }

    if (eventName === 'auth_settings_updated') {
      if (payload.mode) {
        state.auth.mode = payload.mode;
      }
      if (!state.auth.isLocalHost && state.auth.mode === 'remote_required' && !state.auth.authenticated) {
        showAuthGate('required');
        return;
      }
      if (state.inspectorOpen && !state.inspectorDirty) renderInspector();
      return;
    }

    if (eventName === 'auth_tokens_updated') {
      if (state.auth.isLocalHost && state.inspectorOpen) {
        loadPairingData({ force: true });
      }
      return;
    }

    if (eventName === 'thread_cleared') {
      const threadId = payload.threadId || payload.id;
      if (!threadId) return;
      applyThreadCleared(threadId, payload.entity || null);
      return;
    }

    if (eventName === 'message_added') {
      const msg = payload.message || payload;
      const threadId = payload.threadId || msg.threadId;
      if (!threadId || !msg) return;

      const wasAppended = upsertMessage(threadId, msg);
      state.loadedThreads.add(threadId);

      const entity = getEntity(threadId);
      const isTrace = msg.type === 'routing_trace';
      const meta = parseMeta(msg.meta);
      const isTerminalBotReply = msg.role === 'bot' && !isTrace && meta.streaming !== true;

      if (entity && !isTrace) {
        if (msg.time) entity.lastTime = msg.time;
        if (msg.createdAt) entity.lastMessageAt = msg.createdAt;
        else entity.lastMessageAt = new Date().toISOString();
        if (msg.text && !entity.lastPreview) {
          entity.lastPreview = String(msg.text).replace(/\s+/g, ' ').slice(0, 56);
        }
      }

      if (wasAppended && !isTrace) {
        if (threadId === state.activeId) {
          saveThreadScrollState(threadId);
        }
        const savedScroll = state.scrollStateByThread.get(threadId);
        if (savedScroll && savedScroll.atBottom === false && msg.role !== 'user') {
          savedScroll.unseenBelowCount = Math.max(0, Number(savedScroll.unseenBelowCount || 0)) + 1;
        }
      }

      if (threadId === state.activeId) {
        renderMessageFeed(false);
      }

      if (isTerminalBotReply && wasAppended && msg.id && !state.notifiedMessageIds.has(msg.id)) {
        state.notifiedMessageIds.add(msg.id);
        if (state.notifiedMessageIds.size > 500) {
          const oldest = state.notifiedMessageIds.values().next().value;
          if (oldest) state.notifiedMessageIds.delete(oldest);
        }
        if (!isActivelyViewingThread(threadId)) {
          state.freshReplyThreads.set(threadId, Date.now() + 1400);
          scheduleFreshReplyCleanup();
        }

        const sender = msg.senderId ? getEntity(msg.senderId) || entity : entity;
        const senderName =
          entity?.kind === 'group' && sender && sender.id !== entity.id
            ? `${getDisplayName(entity)} · ${getDisplayName(sender)}`
            : getDisplayName(sender || entity || { name: 'Agent' });
        dispatchAgentNotification({
          threadId,
          kind: 'reply',
          title: senderName,
          body: String(msg.text || '').replace(/\s+/g, ' ').trim().slice(0, 120),
          entity: sender || entity,
        });
      }

      if (isActivelyViewingThread(threadId) && entity && Number(entity.unread) > 0) {
        markThreadRead(threadId, { render: false });
      }

      renderRoster();
      updateGlobalUnreadIndicators();
      return;
    }

    if (eventName === 'message_updated') {
      const msg = payload.message || payload;
      const threadId = payload.threadId || msg.threadId;
      if (!threadId || !msg) return;

      upsertMessage(threadId, msg);
      if (threadId === state.activeId) {
        renderMessageFeed(false);
      }
      return;
    }

    if (eventName === 'entity_updated') {
      const entity = payload.entity || payload.bot || payload;
      if (!entity || !entity.id) return;

      upsertEntity(entity);

      if (isActivelyViewingThread(entity.id) && Number(entity.unread) > 0) {
        markThreadRead(entity.id, { render: false });
      }

      renderRoster();
      updateGlobalUnreadIndicators();
      const activeEntity = getActiveEntity();
      if (entity.id === state.activeId) {
        renderChatHeader();
        renderMessageFeed(false);
        if (state.inspectorOpen) {
          if (state.inspectorDirty) {
            refreshInspectorNonDestructive();
          } else {
            renderInspector();
          }
        }
      } else {
        if (
          activeEntity &&
          activeEntity.kind === 'group' &&
          Array.isArray(activeEntity.members) &&
          activeEntity.members.includes(entity.id)
        ) {
          renderChatHeader();
          renderMessageFeed(false);
        }
        if (state.inspectorOpen) {
          refreshInspectorNonDestructive();
        }
      }
      return;
    }

    if (eventName === 'bot_created') {
      const bot = payload.bot || payload.entity || payload;
      if (!bot || !bot.id) return;

      upsertEntity(bot);
      if (!state.messagesByThread[bot.id]) {
        state.messagesByThread[bot.id] = [];
      }
      renderRoster();
      if (state.activeId === 'chief') {
        renderMessageFeed(false);
      }
      if (state.inspectorOpen) {
        refreshInspectorNonDestructive();
      }
      return;
    }

    if (eventName === 'bot_deleted') {
      const delId = payload.id || payload.botId;
      if (!delId) return;
      removeBotFromState(delId);
      return;
    }

    if (eventName === 'permission_request') {
      const permId = payload.id;
      if (!permId) return;
      state.pendingPermissions.set(permId, payload);
      renderPermissionDock();
      syncRosterLiveIndicators();
      updateGlobalUnreadIndicators();
      if (!state.notifiedPermIds.has(permId)) {
        state.notifiedPermIds.add(permId);
        if (state.notifiedPermIds.size > 200) {
          const oldest = state.notifiedPermIds.values().next().value;
          if (oldest) state.notifiedPermIds.delete(oldest);
        }
        const targetThreadId = payload.threadId || payload.botId || state.activeId;
        const sender = getEntity(payload.botId || targetThreadId);
        dispatchAgentNotification({
          threadId: targetThreadId,
          kind: 'permission',
          title: t('notifBannerPermTitle', { name: payload.botName || getDisplayName(sender || { name: 'Agent' }) }),
          body: formatPermissionDetail(payload.toolCall),
          entity: sender,
        });
      }
      return;
    }

    if (eventName === 'permission_resolved') {
      const permId = payload.id;
      if (permId) {
        state.pendingPermissions.delete(permId);
        renderPermissionDock();
        syncRosterLiveIndicators();
        updateGlobalUnreadIndicators();
      }
      return;
    }

    if (eventName === 'permission_grants_changed') {
      if (Array.isArray(payload.grants)) {
        state.permissionGrants = payload.grants;
        refreshPermissionGrantsSectionDom();
      }
      return;
    }

    if (eventName === 'jobs_updated') {
      if (Array.isArray(payload.jobs)) {
        state.scheduledJobs = payload.jobs;
        renderJobsModalIfOpen();
      }
      return;
    }

    if (eventName === 'job_run_updated') {
      if (payload.run && payload.run.id) {
        const idx = state.scheduledJobRuns.findIndex((r) => r.id === payload.run.id);
        if (idx >= 0) state.scheduledJobRuns[idx] = payload.run;
        else state.scheduledJobRuns.unshift(payload.run);
        if (state.scheduledJobRuns.length > 50) state.scheduledJobRuns = state.scheduledJobRuns.slice(0, 50);
        renderJobsModalIfOpen();
      }
      return;
    }

    if (eventName === 'job_approval_updated') {
      if (Array.isArray(payload.pendingApprovals)) {
        state.scheduledJobApprovals = payload.pendingApprovals;
        renderJobsModalIfOpen();
      }
      return;
    }

    if (eventName === 'permission_auto_granted') {
      if (payload.grantId) {
        const idx = state.permissionGrants.findIndex((g) => g.id === payload.grantId);
        if (idx >= 0) {
          const prev = state.permissionGrants[idx];
          state.permissionGrants[idx] = {
            ...prev,
            hitCount: typeof payload.hitCount === 'number' ? payload.hitCount : Number(prev.hitCount || 0) + 1,
            lastUsedAt: payload.lastUsedAt || prev.lastUsedAt,
          };
          refreshPermissionGrantsSectionDom();
        }
      }
      return;
    }

    if (eventName === 'run_status') {
      const runId = payload.runId || payload.id;
      if (!runId) return;
      const status = String(payload.status || '').toLowerCase();
      const isTerminal =
        payload.active === false ||
        ['done', 'completed', 'idle', 'cancelled', 'canceled', 'error', 'failed'].includes(status);

      if (isTerminal) {
        markRunTerminal(runId);
        state.activeRuns.delete(runId);
      } else {
        const prev = state.activeRuns.get(runId);
        state.activeRuns.set(runId, {
          runId,
          threadId: payload.threadId || prev?.threadId || state.activeId,
          botId: payload.botId ?? prev?.botId,
          botName: payload.botName ?? prev?.botName,
          status: payload.status || 'running',
          label: payload.label || payload.message || prev?.label || '',
          toolCalls: payload.toolCalls ?? prev?.toolCalls ?? [],
          thinking: payload.thinking ?? prev?.thinking ?? '',
          steps: payload.steps ?? prev?.steps ?? [],
          usage: payload.usage ?? prev?.usage ?? null,
          partialText: payload.partialText ?? prev?.partialText ?? '',
          model: payload.model ?? prev?.model ?? null,
          startedAt: payload.startedAt || prev?.startedAt || Date.now(),
        });
      }
      renderRunStatusBanner();
      renderLiveThinkingCard();
      syncRosterLiveIndicators();
      updateGlobalUnreadIndicators();
      ensureElapsedTicker();
    }
  }

  function stopFallbackPoll() {
    if (fallbackPollTimer) {
      clearInterval(fallbackPollTimer);
      fallbackPollTimer = null;
    }
  }

  function stopSseWatchdog() {
    if (sseWatchdogTimer) {
      clearInterval(sseWatchdogTimer);
      sseWatchdogTimer = null;
    }
  }

  function ensureSseWatchdog() {
    if (sseWatchdogTimer || document.hidden) return;
    sseWatchdogTimer = setInterval(() => {
      if (document.hidden) {
        stopSseWatchdog();
        return;
      }
      const silentMs = lastSseEventAt > 0 ? Date.now() - lastSseEventAt : 0;
      if (state.activeRuns.size > 0 && silentMs > 4000) {
        refreshSnapshot();
        if (silentMs > 8000) {
          connectSse({ force: true });
        }
      } else if (state.sseConnected && silentMs > 25000) {
        connectSse({ force: true });
        refreshSnapshot();
      }
    }, 3000);
  }

  function disconnectSse() {
    stopSseWatchdog();
    if (eventSource) {
      try {
        eventSource.close();
      } catch {
        // ignore
      }
      eventSource = null;
    }
    if (state.sseConnected) {
      state.sseConnected = false;
      renderConnectionStatus();
    }
  }

  function evaluateBackgroundSsePolicy({
    notificationSettings = {},
    notificationPermission = 'unsupported',
    hasSidecarToken = false,
    isEmbeddedFrame = false,
    isPrimaryAuxPort = false,
    isCompactViewport = false,
    isMobileOrTouch = false,
  } = {}) {
    if (
      notificationSettings.enabled === false ||
      notificationSettings.scope === 'muted' ||
      notificationSettings.desktop === false
    ) {
      return false;
    }
    if (notificationPermission !== 'granted') {
      return false;
    }
    if (hasSidecarToken || isEmbeddedFrame || isPrimaryAuxPort || isCompactViewport || isMobileOrTouch) {
      return false;
    }
    return true;
  }

  function shouldKeepBackgroundSseAlive() {
    let isEmbeddedFrame = false;
    try {
      isEmbeddedFrame = window.self !== window.top;
    } catch {
      isEmbeddedFrame = true;
    }

    let isPrimaryAuxPort = false;
    if (state.standaloneUrl) {
      try {
        const host = window.location.hostname;
        const isLoopbackPage = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
        const targetPort = new URL(state.standaloneUrl).port;
        isPrimaryAuxPort = isLoopbackPage && window.location.port !== targetPort;
      } catch {
        isPrimaryAuxPort = false;
      }
    }

    const isCompactViewport =
      (typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 720px)').matches) ||
      (typeof window.innerWidth === 'number' && window.innerWidth > 0 && window.innerWidth <= 720);

    const ua = String(window.navigator?.userAgent || '');
    const isMobileOrTouch =
      window.navigator?.standalone === true ||
      /Mobi|Android|iPhone|iPad|iPod/i.test(ua) ||
      (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches);

    const notificationPermission =
      typeof window.Notification === 'function' ? window.Notification.permission : 'unsupported';

    return evaluateBackgroundSsePolicy({
      notificationSettings: state.notificationSettings || {},
      notificationPermission,
      hasSidecarToken: Boolean(SIDECAR_TOKEN),
      isEmbeddedFrame,
      isPrimaryAuxPort,
      isCompactViewport,
      isMobileOrTouch,
    });
  }

  function startFallbackPoll() {
    if (fallbackPollTimer || document.hidden || state.sseConnected) return;
    fallbackPollTimer = setInterval(() => {
      if (document.hidden || state.sseConnected) {
        stopFallbackPoll();
        return;
      }
      refreshSnapshot();
    }, 4000);
  }

  function connectSse({ force = false } = {}) {
    if (document.hidden && !shouldKeepBackgroundSseAlive()) {
      disconnectSse();
      return;
    }

    if (!force && eventSource && eventSource.readyState === EventSource.OPEN) {
      ensureSseWatchdog();
      return;
    }

    if (eventSource) {
      try {
        eventSource.close();
      } catch {
        // ignore
      }
      eventSource = null;
    }

    sseSuperseded = false;
    if (state.authLocked) return;
    const eventsUrl = new URL('./api/events', window.location.href);
    eventsUrl.searchParams.set('clientId', SSE_CLIENT_ID);
    if (state.lastSseEventId) {
      eventsUrl.searchParams.set('lastEventId', String(state.lastSseEventId));
    }
    if (SIDECAR_TOKEN) {
      eventsUrl.searchParams.set('token', SIDECAR_TOKEN);
    }
    eventSource = new EventSource(eventsUrl.href, { withCredentials: true });

    const markSseAlive = () => {
      lastSseEventAt = Date.now();
      ensureSseWatchdog();
      const changed = !state.sseConnected || !state.backendReachable;
      state.sseConnected = true;
      state.backendReachable = true;
      sseSuperseded = false;
      stopFallbackPoll();
      if (changed) {
        renderConnectionStatus();
      }
    };

    eventSource.onopen = markSseAlive;
    eventSource.addEventListener('ready', (ev) => {
      markSseAlive();
      try {
        const info = JSON.parse(ev.data || '{}');
        if (info?.latestEventId) {
          state.lastSseEventId = info.latestEventId;
        }
        const instanceChanged =
          Boolean(state.serverInstanceId && info?.serverInstanceId && state.serverInstanceId !== info.serverInstanceId);
        if (info?.serverInstanceId) {
          state.serverInstanceId = info.serverInstanceId;
        }
        if (info?.syncRequired || instanceChanged) {
          refreshSnapshot();
        }
      } catch {
        // ignore
      }
    });
    eventSource.addEventListener('ping', () => {
      lastSseEventAt = Date.now();
      if (!state.sseConnected) markSseAlive();
    });

    eventSource.addEventListener('auth_revoked', () => {
      showAuthGate('revoked');
    });

    eventSource.onerror = () => {
      state.sseConnected = false;
      renderConnectionStatus();
      if (sseSuperseded || (document.hidden && !shouldKeepBackgroundSseAlive())) {
        disconnectSse();
      } else if (!document.hidden) {
        startFallbackPoll();
      }
    };

    eventSource.addEventListener('superseded', (ev) => {
      let reason = '';
      try {
        reason = JSON.parse(ev.data || '{}')?.reason || '';
      } catch {
        // ignore
      }
      if (reason === 'replaced') {
        return;
      }
      sseSuperseded = true;
      disconnectSse();
      if (!document.hidden) {
        startFallbackPoll();
      }
    });

    const eventNames = [
      'message_added',
      'message_updated',
      'thread_cleared',
      'entity_updated',
      'bot_created',
      'bot_deleted',
      'permission_request',
      'permission_resolved',
      'permission_grants_changed',
      'permission_auto_granted',
      'jobs_updated',
      'job_run_updated',
      'job_approval_updated',
      'notification_settings_updated',
      'auth_settings_updated',
      'auth_tokens_updated',
      'local_settings_updated',
      'acp_proxy_updated',
      'theme_updated',
      'run_status',
    ];

    eventNames.forEach((evName) => {
      eventSource.addEventListener(evName, (ev) => {
        lastSseEventAt = Date.now();
        if (ev.lastEventId) state.lastSseEventId = ev.lastEventId;
        if (!state.sseConnected) markSseAlive();
        try {
          const parsed = JSON.parse(ev.data);
          handleSsePayload(evName, parsed);
        } catch {
          // ignore
        }
      });
    });

    eventSource.onmessage = (ev) => {
      lastSseEventAt = Date.now();
      if (!state.sseConnected) markSseAlive();
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed && parsed.event) {
          handleSsePayload(parsed.event, parsed.data || parsed.payload || parsed);
        }
      } catch {
        // ignore
      }
    };
  }

  function scheduleSseAfterLoad() {
    if (document.readyState === 'complete') {
      connectSse();
      return;
    }
    let started = false;
    const startOnce = () => {
      if (started) return;
      started = true;
      clearTimeout(fallbackTimer);
      connectSse();
    };
    const fallbackTimer = setTimeout(startOnce, 1500);
    window.addEventListener('load', startOnce, { once: true });
  }

  // --- Bootstrap & Snapshot Sync ---
  function applyBootstrapData(data, { scrollToBottom = false } = {}) {
    const prevMsgIdsByScrolledThread = new Map();
    for (const [tid, scrollSt] of state.scrollStateByThread.entries()) {
      if (scrollSt && scrollSt.atBottom === false) {
        const prevList = Array.isArray(state.messagesByThread[tid]) ? state.messagesByThread[tid] : [];
        const idSet = new Set();
        for (const m of prevList) {
          if (m && m.id != null) idSet.add(String(m.id));
        }
        prevMsgIdsByScrolledThread.set(tid, idSet);
      }
    }
    state.entities = Array.isArray(data.entities) ? data.entities : [];
    state.messagesByThread = Object.create(null);
    state.threadPagination = Object.create(null);
    state.loadedThreads.clear();

    if (data.serverInstanceId) {
      state.serverInstanceId = data.serverInstanceId;
    }
    if (data.auth && typeof data.auth === 'object') {
      state.auth = {
        mode: data.auth.mode || 'remote_optional',
        isLocalHost: data.auth.isLocalHost !== false,
        authenticated: Boolean(data.auth.authenticated),
        via: data.auth.via || null,
        device: data.auth.device || null,
      };
    }

    const wasBootstrapped = state.bootstrapped;
    const hadBootstrapData = state.hasBootstrapData;
    const map = data.messagesByThread || {};
    const metaMap = data.threadMeta || {};
    Object.keys(map).forEach((tid) => {
      const list = Array.isArray(map[tid]) ? map[tid] : [];
      state.messagesByThread[tid] = list.map((m) => {
        if (!wasBootstrapped && m && m.id) {
          state.notifiedMessageIds.add(m.id);
        }
        return {
          ...m,
          threadId: tid,
          meta: parseMeta(m.meta),
        };
      });
      const tm = metaMap[tid] || null;
      state.threadPagination[tid] = {
        hasMoreBefore: Boolean(tm?.hasMoreBefore),
        oldestCursor: tm?.oldestCursor || (list.length && list[0].seq ? String(list[0].seq) : null),
        loading: false,
      };
      state.loadedThreads.add(tid);
    });

    if (data.notificationSettings && typeof data.notificationSettings === 'object') {
      state.notificationSettings = {
        ...state.notificationSettings,
        ...data.notificationSettings,
      };
    }
    if (Array.isArray(data.scheduledJobs)) state.scheduledJobs = data.scheduledJobs;
    if (Array.isArray(data.scheduledJobRuns)) state.scheduledJobRuns = data.scheduledJobRuns;
    if (Array.isArray(data.scheduledJobApprovals)) state.scheduledJobApprovals = data.scheduledJobApprovals;

    state.cloudEngine = data.cloudEngine || (data.acpAvailable ? 'acp' : 'none');
    state.acpAvailable = Boolean(data.acpAvailable);
    state.acpModels = Array.isArray(data.acpModels) ? data.acpModels : [];
    state.mockEngine = Boolean(data.mockEngine);
    state.standaloneUrl = data.standaloneUrl || null;
    if (data.uiTheme === 'light' || data.uiTheme === 'dark') {
      applyTheme(data.uiTheme);
    }

    if (data.acpProxy) {
      state.acpProxy = {
        mode: data.acpProxy.mode || 'auto',
        customUrl: data.acpProxy.customUrl || '',
        effectiveUrl: data.acpProxy.effectiveUrl || '',
        source: data.acpProxy.source || 'none',
        detectedUrl: data.acpProxy.detectedUrl || '',
        reachable: data.acpProxy.reachable !== false,
      };
    }

    if (data.localSettings) {
      state.localSettings = {
        preset: data.localSettings.preset || 'omlx',
        baseUrl: data.localSettings.baseUrl || 'http://127.0.0.1:8000',
        hasApiKey: Boolean(data.localSettings.hasApiKey),
        apiKeyMasked: data.localSettings.apiKeyMasked || '',
        presets: data.localSettings.presets || DEFAULT_LOCAL_PRESETS,
      };
    }

    const localPayload = data.localLlm || data.omlx || {};
    state.localAvailable = Boolean(localPayload.ok);
    state.localModels = Array.isArray(localPayload.models) ? localPayload.models : [];

    if (createModalBackdrop.classList.contains('hidden')) {
      newBotModelSelect.innerHTML = buildAcpModelOptionsHtml(
        newBotModelSelect.value || 'gemini-4-hydrogen-medium'
      );
      if (newBotLocalSelect) {
        newBotLocalSelect.innerHTML = buildLocalModelOptionsHtml(newBotLocalSelect.value || '');
      }
    }

    state.activeRuns.clear();
    if (Array.isArray(data.activeRuns)) {
      data.activeRuns.forEach((run) => {
        const runId = run.runId || run.id;
        if (runId) state.activeRuns.set(runId, { ...run, runId });
      });
    }

    state.pendingPermissions.clear();
    if (Array.isArray(data.pendingPermissions)) {
      data.pendingPermissions.forEach((perm) => {
        if (perm && perm.id) {
          state.pendingPermissions.set(perm.id, perm);
          if (!wasBootstrapped) state.notifiedPermIds.add(perm.id);
        }
      });
    }

    if (Array.isArray(data.permissionGrants)) {
      state.permissionGrants = data.permissionGrants;
      refreshPermissionGrantsSectionDom();
    }

    const prevActiveId = state.activeId;
    if (!hadBootstrapData) {
      try {
        const savedId = window.localStorage?.getItem(LAST_ACTIVE_STORAGE_KEY);
        if (savedId && getEntity(savedId)) {
          state.activeId = savedId;
        }
      } catch {
        // ignore
      }
    }

    if (!getEntity(state.activeId) && state.entities.length) {
      const chief = getEntity('chief');
      state.activeId = chief ? chief.id : state.entities[0].id;
    }

    // Prune drafts belonging to threads deleted on another client before restoring the active draft.
    const activeDraftWasPruned = Boolean(
      state.activeId && !getEntity(state.activeId) && state.draftsByThread.has(state.activeId)
    );
    let prunedDrafts = false;
    for (const draftThreadId of Array.from(state.draftsByThread.keys())) {
      if (!getEntity(draftThreadId)) {
        state.draftsByThread.delete(draftThreadId);
        prunedDrafts = true;
      }
    }
    if (prunedDrafts) {
      persistTextDrafts();
    }
    for (const scrollThreadId of Array.from(state.scrollStateByThread.keys())) {
      const hasThreadInMap = Object.prototype.hasOwnProperty.call(map, scrollThreadId);
      const nextList = Array.isArray(state.messagesByThread[scrollThreadId]) ? state.messagesByThread[scrollThreadId] : [];
      if (!getEntity(scrollThreadId) || (hasThreadInMap && !nextList.length)) {
        state.scrollStateByThread.delete(scrollThreadId);
        continue;
      }
      const savedScroll = state.scrollStateByThread.get(scrollThreadId);
      const prevIds = prevMsgIdsByScrolledThread.get(scrollThreadId);
      if (hasThreadInMap && savedScroll && savedScroll.atBottom === false && prevIds) {
        let addedReplies = 0;
        for (const m of nextList) {
          if (!m || m.type === 'routing_trace' || m.role === 'user') continue;
          if (m.id != null && !prevIds.has(String(m.id))) {
            addedReplies += 1;
          }
        }
        if (addedReplies > 0) {
          savedScroll.unseenBelowCount = Math.max(0, Number(savedScroll.unseenBelowCount || 0)) + addedReplies;
        }
      }
    }
    if (prevActiveId && prevActiveId === state.activeId && !scrollToBottom) {
      saveThreadScrollState(prevActiveId);
    }

    state.bootstrapped = true;
    state.hasBootstrapData = true;
    if (!hadBootstrapData || prevActiveId !== state.activeId || activeDraftWasPruned) {
      if (
        !hadBootstrapData &&
        prevActiveId === state.activeId &&
        !activeDraftWasPruned &&
        composerInput &&
        composerInput.value &&
        state.activeId &&
        getEntity(state.activeId) &&
        !getThreadDraft(state.activeId).text
      ) {
        saveActiveComposerDraft(state.activeId);
      } else {
        restoreActiveComposerDraft(state.activeId);
      }
    }
    const active = getActiveEntity();
    if (active && Number(active.unread) > 0 && isActivelyViewingThread(active.id)) {
      markThreadRead(active.id, { render: false });
    }
    applyStaticChromeTranslations();
    renderConnectionStatus();
    renderRoster();
    renderChatHeader();
    renderScenarioBar();
    renderMessageFeed(scrollToBottom);
    renderPermissionDock();
    renderRunStatusBanner();
    updateGlobalUnreadIndicators();
    ensureElapsedTicker();
  }

  let snapshotRefreshing = false;
  async function refreshSnapshot() {
    if (snapshotRefreshing || state.authLocked) return;
    snapshotRefreshing = true;
    try {
      const data = await apiFetch(`/api/bootstrap?messagesLimit=${WEB_PAGE_SIZE}`);
      state.backendReachable = true;
      applyBootstrapData(data, { scrollToBottom: false });
    } catch {
      state.backendReachable = false;
      renderConnectionStatus();
    } finally {
      snapshotRefreshing = false;
    }
  }

  async function bootstrap() {
    applyStaticChromeTranslations();
    try {
      const data = await apiFetch(`/api/bootstrap?messagesLimit=${WEB_PAGE_SIZE}`);
      hideAuthGate();
      state.backendReachable = true;
      applyBootstrapData(data, { scrollToBottom: true });
      scheduleSseAfterLoad();
    } catch (err) {
      if (err?.status === 401 && (err?.code === 'AUTH_REQUIRED' || err?.code === 'INVALID_TOKEN')) {
        state.bootstrapped = true;
        state.backendReachable = true;
        renderConnectionStatus();
        return;
      }
      state.bootstrapped = true;
      state.backendReachable = false;
      state.acpAvailable = false;
      renderConnectionStatus();
      headerSubtitleEl.textContent = t('backendFailedSubtitle');
      messageFeedEl.innerHTML = `<div class="empty-feed-hint">${escapeHtml(t('backendFailedHint', { msg: err.message }))}</div>`;
      showToast(t('initFailedToast', { msg: err.message }));
    }
  }

  let lastKnownLocalDayKey = getLocalDayKey(new Date());
  function refreshIfLocalDayChanged() {
    const currentKey = getLocalDayKey(new Date());
    if (currentKey && currentKey !== lastKnownLocalDayKey) {
      lastKnownLocalDayKey = currentKey;
      if (state.bootstrapped) {
        renderRoster();
        renderMessageFeed(false);
      }
    }
  }
  setInterval(refreshIfLocalDayChanged, 60_000);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopFallbackPoll();
      if (shouldKeepBackgroundSseAlive()) {
        stopSseWatchdog();
      } else {
        disconnectSse();
      }
    } else if (state.bootstrapped) {
      refreshIfLocalDayChanged();
      if (
        needsFeedScrollRestoreOnVisible &&
        state.activeId &&
        state.renderedFeedThreadId === state.activeId &&
        (Number(messageFeedEl?.clientHeight) || 0) > 0
      ) {
        restoreThreadScrollPosition(state.activeId);
      }
      refreshSnapshot();
      connectSse();
      const active = getActiveEntity();
      if (active && Number(active.unread) > 0 && isActivelyViewingThread(active.id)) {
        markThreadRead(active.id);
      }
    }
  });

  window.addEventListener('focus', () => {
    if (!state.bootstrapped) return;
    const active = getActiveEntity();
    if (active && Number(active.unread) > 0 && isActivelyViewingThread(active.id)) {
      markThreadRead(active.id);
    }
  });

  window.addEventListener('pagehide', () => {
    if (state.bootstrapped && state.activeId) saveActiveComposerDraft(state.activeId);
    disconnectSse();
    stopFallbackPoll();
  });

  window.addEventListener('beforeunload', () => {
    if (state.bootstrapped && state.activeId) saveActiveComposerDraft(state.activeId);
    disconnectSse();
    stopFallbackPoll();
  });

  // === Scheduled Jobs Manager Modal (v0.5.0) ===
  const jobsModalEl = document.getElementById('jobs-modal');
  const closeJobsModalBtn = document.getElementById('close-jobs-modal-btn');
  const jobsNewBtn = document.getElementById('jobs-new-btn');
  const jobsEditorForm = document.getElementById('jobs-editor-form');
  const jobEditIdInput = document.getElementById('job-edit-id');
  const jobTitleInput = document.getElementById('job-title-input');
  const jobBotSelect = document.getElementById('job-bot-select');
  const jobTargetSelect = document.getElementById('job-target-select');
  const jobKindSelect = document.getElementById('job-kind-select');
  const jobExprInput = document.getElementById('job-expr-input');
  const jobPromptInput = document.getElementById('job-prompt-input');
  const jobSilentCheck = document.getElementById('job-silent-check');
  const jobEscalateCheck = document.getElementById('job-escalate-check');
  const jobsFormErrorEl = document.getElementById('jobs-form-error');
  const jobEditorCancelBtn = document.getElementById('job-editor-cancel-btn');
  const jobsListWrap = document.getElementById('jobs-list-wrap');
  const jobsHistoryList = document.getElementById('jobs-history-list');
  const jobsApprovalsWrap = document.getElementById('jobs-approvals-wrap');

  async function refreshScheduledJobsList() {
    try {
      const [jobsRes, runsRes] = await Promise.all([
        apiFetch('/api/jobs'),
        apiFetch('/api/job-runs?limit=30'),
      ]);
      if (Array.isArray(jobsRes?.jobs)) state.scheduledJobs = jobsRes.jobs;
      if (Array.isArray(jobsRes?.pendingApprovals)) state.scheduledJobApprovals = jobsRes.pendingApprovals;
      if (Array.isArray(runsRes?.runs)) state.scheduledJobRuns = runsRes.runs;
      renderJobsModalIfOpen();
    } catch {
      // ignore transient error
    }
  }

  function populateJobFormSelects(selectedBotId, selectedTargetId) {
    if (!jobBotSelect || !jobTargetSelect) return;
    const bots = state.entities.filter((e) => e && e.kind !== 'group');
    jobBotSelect.innerHTML = bots
      .map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`)
      .join('');
    jobTargetSelect.innerHTML = state.entities
      .map((e) => `<option value="${escapeHtml(e.id)}">${escapeHtml(e.kind === 'group' ? `# ${e.name}` : e.name)}</option>`)
      .join('');
    if (selectedBotId) jobBotSelect.value = selectedBotId;
    if (selectedTargetId) jobTargetSelect.value = selectedTargetId;
  }

  function formatJobLocalTime(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(5, 16).replace('T', ' ');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${min}`;
  }

  function openJobEditor(job = null) {
    if (!jobsEditorForm) return;
    const activeEntity = getActiveEntity();
    const defaultBot =
      job?.botId ||
      (activeEntity && activeEntity.kind !== 'group' ? activeEntity.id : null) ||
      state.entities.find((e) => e && e.kind !== 'group')?.id ||
      'chief';
    populateJobFormSelects(defaultBot, job?.targetThreadId || defaultBot);
    if (jobEditIdInput) jobEditIdInput.value = job?.id || '';
    if (jobTitleInput) jobTitleInput.value = job?.title || '';
    if (jobKindSelect) jobKindSelect.value = job?.scheduleKind || 'daily';
    if (jobExprInput) jobExprInput.value = job?.scheduleExpr || '09:00';
    if (jobPromptInput) jobPromptInput.value = job?.prompt || '';
    if (jobSilentCheck) jobSilentCheck.checked = job?.notifyPolicy === 'silent_if_nothing_to_report';
    if (jobEscalateCheck) jobEscalateCheck.checked = Boolean(job?.escalateToChief);
    if (jobsFormErrorEl) {
      jobsFormErrorEl.textContent = '';
      jobsFormErrorEl.classList.add('hidden');
    }
    jobsEditorForm.classList.remove('hidden');
  }

  function closeJobEditor() {
    jobsEditorForm?.classList.add('hidden');
  }

  function renderJobsModalIfOpen() {
    if (!jobsModalEl || jobsModalEl.classList.contains('hidden')) return;
    const titleEl = document.getElementById('jobs-modal-title');
    if (titleEl) titleEl.textContent = t('jobsModalTitle');
    if (jobsNewBtn) jobsNewBtn.textContent = `+ ${t('jobsNewBtn')}`;
    const histTitle = document.getElementById('jobs-history-title');
    if (histTitle) histTitle.textContent = t('jobsHistoryTitle');
    const lblMap = {
      'lbl-job-title': 'jobsFieldTitle',
      'lbl-job-bot': 'jobsFieldBot',
      'lbl-job-target': 'jobsFieldTarget',
      'lbl-job-kind': 'jobsFieldKind',
      'lbl-job-expr': 'jobsFieldExpr',
      'lbl-job-prompt': 'jobsFieldPrompt',
      'lbl-job-silent': 'jobsSilentLabel',
      'lbl-job-escalate': 'jobsEscalateLabel',
      'job-editor-save-btn': 'jobsSaveBtn',
      'job-editor-cancel-btn': 'cancel',
    };
    for (const [id, key] of Object.entries(lblMap)) {
      const el = document.getElementById(id);
      if (el) el.textContent = t(key);
    }

    if (jobsApprovalsWrap) {
      const approvals = Array.isArray(state.scheduledJobApprovals) ? state.scheduledJobApprovals : [];
      if (approvals.length === 0) {
        jobsApprovalsWrap.innerHTML = '';
        jobsApprovalsWrap.classList.add('hidden');
      } else {
        jobsApprovalsWrap.classList.remove('hidden');
        jobsApprovalsWrap.innerHTML =
          `<div class="drawer-section-title">${escapeHtml(t('jobsPendingApprovals', { count: approvals.length }))}</div>` +
          approvals
            .map(
              (a) => `
              <div class="job-approval-card">
                <div><strong>${escapeHtml(getEntity(a.botId)?.name || a.botId)}</strong> — ${escapeHtml(a.summary)}</div>
                <div class="job-card-actions">
                  <button type="button" class="btn-solid" data-job-approve="${escapeHtml(a.id)}">${escapeHtml(t('jobsApproveBtn'))}</button>
                  <button type="button" class="btn-ghost" data-job-reject="${escapeHtml(a.id)}">${escapeHtml(t('jobsRejectBtn'))}</button>
                </div>
              </div>
            `
            )
            .join('');
      }
    }

    if (jobsListWrap) {
      const jobs = Array.isArray(state.scheduledJobs) ? state.scheduledJobs : [];
      if (jobs.length === 0) {
        jobsListWrap.innerHTML = `<div class="drawer-text">${escapeHtml(t('jobsEmpty'))}</div>`;
      } else {
        jobsListWrap.innerHTML = jobs
          .map((job) => {
            const botName = getEntity(job.botId)?.name || job.botId;
            const statusClass =
              job.lastStatus === 'succeeded'
                ? 'ok'
                : job.lastStatus === 'waiting_approval'
                  ? 'warn'
                  : job.lastStatus === 'failed' || job.lastStatus === 'timeout'
                    ? 'err'
                    : '';
            return `
              <div class="job-card">
                <div class="job-card-head">
                  <div class="job-card-title-row">
                    <input type="checkbox" ${job.enabled ? 'checked' : ''} data-job-toggle="${escapeHtml(job.id)}" />
                    <span>${escapeHtml(job.title)}</span>
                    <span class="job-pill">${escapeHtml(botName)}</span>
                    ${job.source === 'grok_import' ? `<span class="job-pill grok">${escapeHtml(t('jobsSourceGrok'))}</span>` : ''}
                    ${job.lastStatus ? `<span class="job-pill ${statusClass}">${escapeHtml(job.lastStatus)}</span>` : ''}
                  </div>
                  <div class="job-card-actions">
                    <button type="button" class="btn-ghost" data-job-run="${escapeHtml(job.id)}">${escapeHtml(t('jobsRunNowBtn'))}</button>
                    <button type="button" class="btn-ghost" data-job-edit="${escapeHtml(job.id)}">${escapeHtml(t('jobsEditBtn'))}</button>
                    <button type="button" class="btn-ghost" data-job-delete="${escapeHtml(job.id)}">${escapeHtml(t('jobsDeleteBtn'))}</button>
                  </div>
                </div>
                <div class="job-card-meta">
                  <span>${escapeHtml(job.scheduleKind)}: ${escapeHtml(job.scheduleExpr)}</span>
                  ${job.nextRunAt && job.enabled ? `<span>Next: ${escapeHtml(formatJobLocalTime(job.nextRunAt))}</span>` : ''}
                  ${job.escalateToChief && job.targetThreadId !== 'chief' ? '<span>CC Chief</span>' : ''}
                </div>
                <div class="job-card-prompt">${escapeHtml(job.prompt)}</div>
              </div>
            `;
          })
          .join('');
      }
    }

    if (jobsHistoryList) {
      const runs = Array.isArray(state.scheduledJobRuns) ? state.scheduledJobRuns.slice(0, 15) : [];
      if (runs.length === 0) {
        jobsHistoryList.innerHTML = `<div class="drawer-text">${escapeHtml(t('jobsHistoryEmpty'))}</div>`;
      } else {
        jobsHistoryList.innerHTML = runs
          .map((r) => {
            const jobObj = state.scheduledJobs.find((j) => j.id === r.jobId);
            const st = r.suppressedSilent ? 'suppressed_silent' : r.status;
            const cls = st === 'succeeded' ? 'ok' : st === 'waiting_approval' ? 'warn' : st === 'failed' || st === 'timeout' ? 'err' : '';
            return `
              <div class="job-run-row">
                <div>
                  <span class="job-pill ${cls}">${escapeHtml(st)}</span>
                  <strong>${escapeHtml(jobObj?.title || r.jobId)}</strong>
                  <span>· ${escapeHtml(r.triggerType)}</span>
                  ${r.outputPreview ? `<div class="drawer-text">${escapeHtml(r.outputPreview)}</div>` : ''}
                  ${r.error ? `<div class="drawer-text">${escapeHtml(r.error)}</div>` : ''}
                </div>
                <span>${escapeHtml(formatJobLocalTime(r.startedAt))}</span>
              </div>
            `;
          })
          .join('');
      }
    }
  }

  function openJobsModal() {
    if (!jobsModalEl) return;
    closeJobEditor();
    jobsModalEl.classList.remove('hidden');
    renderJobsModalIfOpen();
    refreshScheduledJobsList();
  }

  function closeJobsModal() {
    jobsModalEl?.classList.add('hidden');
  }

  if (closeJobsModalBtn) closeJobsModalBtn.addEventListener('click', closeJobsModal);
  if (jobsNewBtn) jobsNewBtn.addEventListener('click', () => openJobEditor(null));
  if (jobEditorCancelBtn) jobEditorCancelBtn.addEventListener('click', closeJobEditor);
  if (jobsModalEl) {
    jobsModalEl.addEventListener('click', async (ev) => {
      if (ev.target === jobsModalEl) {
        closeJobsModal();
        return;
      }
      const target = ev.target instanceof Element ? ev.target : null;
      if (!target) return;
      const runId = target.getAttribute('data-job-run');
      if (runId) {
        try {
          await apiFetch(`/api/jobs/${encodeURIComponent(runId)}/run`, { method: 'POST' });
          showToast(t('jobsRunStartedToast'));
          await refreshScheduledJobsList();
        } catch (err) {
          showToast(err.message || 'Run failed');
        }
        return;
      }
      const editId = target.getAttribute('data-job-edit');
      if (editId) {
        const job = state.scheduledJobs.find((j) => j.id === editId);
        if (job) openJobEditor(job);
        return;
      }
      const delId = target.getAttribute('data-job-delete');
      if (delId) {
        try {
          await apiFetch(`/api/jobs/${encodeURIComponent(delId)}`, { method: 'DELETE' });
          showToast(t('jobsDeletedToast'));
          await refreshScheduledJobsList();
        } catch (err) {
          showToast(err.message || 'Delete failed');
        }
        return;
      }
      const approveId = target.getAttribute('data-job-approve');
      if (approveId) {
        await apiFetch(`/api/jobs/approvals/${encodeURIComponent(approveId)}/resolve`, {
          method: 'POST',
          body: JSON.stringify({ decision: 'approve' }),
        });
        await refreshScheduledJobsList();
        return;
      }
      const rejectId = target.getAttribute('data-job-reject');
      if (rejectId) {
        await apiFetch(`/api/jobs/approvals/${encodeURIComponent(rejectId)}/resolve`, {
          method: 'POST',
          body: JSON.stringify({ decision: 'reject' }),
        });
        await refreshScheduledJobsList();
      }
    });

    jobsModalEl.addEventListener('change', async (ev) => {
      const target = ev.target instanceof HTMLInputElement ? ev.target : null;
      if (!target) return;
      const toggleId = target.getAttribute('data-job-toggle');
      if (toggleId) {
        try {
          await apiFetch(`/api/jobs/${encodeURIComponent(toggleId)}`, {
            method: 'PATCH',
            body: JSON.stringify({ enabled: target.checked }),
          });
          await refreshScheduledJobsList();
        } catch (err) {
          showToast(err.message || 'Toggle failed');
        }
      }
    });
  }

  if (jobsEditorForm) {
    jobsEditorForm.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (jobsFormErrorEl) jobsFormErrorEl.classList.add('hidden');
      const editId = jobEditIdInput?.value?.trim() || '';
      const payload = {
        botId: jobBotSelect?.value || 'chief',
        targetThreadId: jobTargetSelect?.value || jobBotSelect?.value || 'chief',
        title: jobTitleInput?.value?.trim() || '',
        prompt: jobPromptInput?.value?.trim() || '',
        scheduleKind: jobKindSelect?.value || 'daily',
        scheduleExpr: jobExprInput?.value?.trim() || '09:00',
        notifyPolicy: jobSilentCheck?.checked ? 'silent_if_nothing_to_report' : 'always',
        escalateToChief: Boolean(jobEscalateCheck?.checked),
      };
      try {
        if (editId) {
          await apiFetch(`/api/jobs/${encodeURIComponent(editId)}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          });
        } else {
          await apiFetch('/api/jobs', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
        }
        closeJobEditor();
        showToast(t('jobsSavedToast'));
        await refreshScheduledJobsList();
      } catch (err) {
        if (jobsFormErrorEl) {
          jobsFormErrorEl.textContent = err.message || 'Invalid job settings';
          jobsFormErrorEl.classList.remove('hidden');
        }
      }
    });
  }

  loadPersistedTextDrafts();
  try {
    const savedId = window.localStorage?.getItem(LAST_ACTIVE_STORAGE_KEY);
    if (savedId) state.activeId = savedId;
  } catch {
    // ignore storage restrictions
  }
  restoreActiveComposerDraft(state.activeId);
  applyTheme(detectInitialTheme(), { persistLocal: false });
  bootstrap();
})();
