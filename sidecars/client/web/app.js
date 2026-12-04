(() => {
  'use strict';

  const { t, getLocale, setLocale } = window.AgyBotI18n;

  const ACP_MODEL_GROUPS = [
    {
      label: 'Orchestrator',
      options: [
        { value: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' },
        { value: 'gemini-pro-orchestrator', label: 'Orchestrator (Default)' },
      ],
    },
    {
      label: 'Gemini 4 Neon',
      options: [
        { value: 'gemini-4-neon-xhigh', label: 'Gemini 4 Neon (XHigh)' },
        { value: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
        { value: 'gemini-4-neon-medium', label: 'Gemini 4 Neon (Medium)' },
      ],
    },
    {
      label: 'Gemini 4 Carbon',
      options: [
        { value: 'gemini-4-carbon-xhigh', label: 'Gemini 4 Carbon (XHigh)' },
        { value: 'gemini-4-carbon-high', label: 'Gemini 4 Carbon (High)' },
        { value: 'gemini-4-carbon-medium', label: 'Gemini 4 Carbon (Medium)' },
      ],
    },
    {
      label: 'Gemini 4 Hydrogen',
      options: [
        { value: 'gemini-4-hydrogen-tiered-xhigh', label: 'Gemini 4 Hydrogen Tiered (XHigh)' },
        { value: 'gemini-4-hydrogen-tiered-high', label: 'Gemini 4 Hydrogen Tiered (High)' },
        { value: 'gemini-4-hydrogen-xhigh', label: 'Gemini 4 Hydrogen (XHigh)' },
        { value: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' },
      ],
    },
    {
      label: 'Claude (Official ACP)',
      options: [
        { value: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
        { value: 'claude-opus-5-5-medium', label: 'Claude Opus 5.5 (Medium)' },
        { value: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
        { value: 'claude-sonnet-5-5-medium', label: 'Claude Sonnet 5.5 (Medium)' },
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
    mockEngine: false,
    standaloneUrl: null,
    permissionCatalog: [],
    permissionModes: [],
    hostPermissions: null,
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
    pendingPermissions: new Map(),
    pendingAttachments: [],
    traceOpenOverrides: new Map(),
    sseConnected: false,
    backendReachable: false,
    bootstrapped: false,
    modalTab: 'bot',
  };

  let svgSeq = 0;
  let eventSource = null;
  let sseSuperseded = false;
  let fallbackPollTimer = null;
  let elapsedTickerTimer = null;
  let toastTimer = null;
  let lastSseEventAt = 0;
  let sseWatchdogTimer = null;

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
  const themeToggleBtn = document.getElementById('theme-toggle-btn');
  const langToggleBtn = document.getElementById('lang-toggle-btn');
  const toggleSearchBtn = document.getElementById('toggle-search-btn');
  const rosterSearchWrap = document.getElementById('roster-search-wrap');
  const rosterSearchInput = document.getElementById('roster-search-input');
  const openCreateModalBtn = document.getElementById('open-create-modal-btn');
  const compactBackBtn = document.getElementById('compact-back-btn');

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
  const headerPermPillEl = document.getElementById('header-perm-pill');
  const modelSwitcherPopoverEl = document.getElementById('model-switcher-popover');
  const permSwitcherPopoverEl = document.getElementById('perm-switcher-popover');
  const headerSubtitleEl = document.getElementById('header-subtitle');
  const restartSidecarBtn = document.getElementById('restart-sidecar-btn');
  const restartBtnLabel = document.getElementById('restart-btn-label');
  const inspectorBtnLabel = document.getElementById('inspector-btn-label');
  const inspectorDrawerTitle = document.getElementById('inspector-drawer-title');
  const scenarioBarEl = document.getElementById('scenario-bar');
  const messageFeedEl = document.getElementById('message-feed');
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
  const LOCAL_IMAGE_PATH_RE = /(?:file:\/\/)?(\/(?:Users|home|tmp|var|private)\/[^\s"'`<>()[\]]+\.(?:png|jpe?g|webp|gif|svg|avif))/gi;

  function buildMediaUrl(absPath) {
    const url = new URL('./api/media', window.location.href);
    url.searchParams.set('path', absPath);
    if (SIDECAR_TOKEN) {
      url.searchParams.set('token', SIDECAR_TOKEN);
    }
    return url.href;
  }

  function extractLocalImages(text) {
    const found = [];
    const seen = new Set();
    const src = String(text || '');
    let match;
    LOCAL_IMAGE_PATH_RE.lastIndex = 0;
    while ((match = LOCAL_IMAGE_PATH_RE.exec(src)) !== null) {
      const cleaned = match[1].replace(/[.,;:!?)]+$/, '');
      if (cleaned && !seen.has(cleaned)) {
        seen.add(cleaned);
        found.push(cleaned);
      }
    }
    return found.slice(0, 6);
  }

  function formatInlineMarkdown(rawLine) {
    const tokens = [];
    const stash = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000MD${idx}\u0000`;
    };

    let text = String(rawLine || '');

    text = text.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) =>
      stash(
        `<a class="md-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`
      )
    );

    text = text.replace(/\[([^\]]+)\]\((file:\/\/[^\s)]+)\)/g, (_, label, rawFileUrl) => {
      const filePath = decodeFileUri(rawFileUrl) || rawFileUrl.replace(/^file:\/\//, '');
      const cleanPath = filePath.split('#')[0];
      const lineMatch = rawFileUrl.match(/#(L\d+(?:-L\d+)?)$/);
      const isImg = IMAGE_EXT_RE.test(cleanPath);
      if (isImg) {
        return stash(
          `<button type="button" class="md-file-ref md-image-ref" data-preview-image="${escapeHtml(cleanPath)}" title="${escapeHtml(cleanPath)}"><code>${escapeHtml(label)}</code></button>`
        );
      }
      return stash(
        `<button type="button" class="md-file-ref" data-copy-path="${escapeHtml(cleanPath)}" title="${escapeHtml(cleanPath)}"><code>${escapeHtml(label)}</code>${lineMatch ? `<span class="md-file-line">#${escapeHtml(lineMatch[1])}</span>` : ''}</button>`
      );
    });

    text = text.replace(/`([^`\n]+)`/g, (_, codeText) => {
      const trimmed = codeText.trim();
      if (/^\/(?:Users|home|tmp|var|private)\/[^\s]+\.\w+$/i.test(trimmed) && IMAGE_EXT_RE.test(trimmed)) {
        return stash(
          `<button type="button" class="md-file-ref md-image-ref" data-preview-image="${escapeHtml(trimmed)}" title="${escapeHtml(trimmed)}"><code>${escapeHtml(trimmed.split('/').pop() || trimmed)}</code></button>`
        );
      }
      return stash(`<code>${escapeHtml(codeText)}</code>`);
    });

    text = text.replace(/(^|[\s(（【])(https?:\/\/[^\s<>()]+)(?=$|[\s.,;!?。，；！？）)】])/g, (m, lead, url) =>
      `${lead}${stash(`<a class="md-link" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`)}`
    );

    text = escapeHtml(text);
    text = text.replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_]+?)__/g, '<strong>$1</strong>');
    text = text.replace(/~~([^~]+?)~~/g, '<del>$1</del>');
    text = text.replace(/(^|[\s(>])\*([^*\n]+?)\*(?=[\s.,;:!?<)]|$)/g, '$1<em>$2</em>');
    text = text.replace(/\u0000MD(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
    return text;
  }

  function splitTableRow(rowLine) {
    let trimmed = rowLine.trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
    return trimmed.split('|').map((c) => c.trim());
  }

  function isTableSeparator(line) {
    return /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*(?:\s*:?-{3,}:?\s*)?\|?\s*$/.test(line);
  }

  function renderMarkdownSegment(segment) {
    const lines = String(segment || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i += 1;
        continue;
      }

      if (/^(?:[-*_])\s*(?:[-*_])\s*(?:[-*_])+$/.test(trimmed) && !trimmed.includes('|')) {
        out.push('<hr class="md-hr" />');
        i += 1;
        continue;
      }

      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        out.push(`<h${level} class="md-h md-h${level}">${formatInlineMarkdown(hMatch[2])}</h${level}>`);
        i += 1;
        continue;
      }

      if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const headers = splitTableRow(lines[i]);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        const thead = `<thead><tr>${headers.map((h) => `<th>${formatInlineMarkdown(h)}</th>`).join('')}</tr></thead>`;
        const tbody = rows.length
          ? `<tbody>${rows
              .map(
                (r) =>
                  `<tr>${headers
                    .map((_, colIdx) => `<td>${formatInlineMarkdown(r[colIdx] || '')}</td>`)
                    .join('')}</tr>`
              )
              .join('')}</tbody>`
          : '';
        out.push(`<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`);
        continue;
      }

      if (trimmed.startsWith('>')) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i += 1;
        }
        out.push(`<blockquote class="md-quote">${quoteLines.map((q) => formatInlineMarkdown(q)).join('<br>')}</blockquote>`);
        continue;
      }

      const ulMatch = line.match(/^(\s*)([-*•])\s+(.+)$/);
      if (ulMatch) {
        const items = [];
        while (i < lines.length) {
          const m = lines[i].match(/^(\s*)([-*•])\s+(.+)$/);
          if (!m) break;
          const nested = m[1].length >= 2;
          items.push(`<li class="${nested ? 'md-li-sub' : ''}">${formatInlineMarkdown(m[3])}</li>`);
          i += 1;
        }
        out.push(`<ul class="md-list md-ul">${items.join('')}</ul>`);
        continue;
      }

      const olMatch = line.match(/^(\s*)(\d+)[.)]\s+(.+)$/);
      if (olMatch) {
        const items = [];
        while (i < lines.length) {
          const m = lines[i].match(/^(\s*)(\d+)[.)]\s+(.+)$/);
          if (!m) break;
          const nested = m[1].length >= 2;
          items.push(`<li class="${nested ? 'md-li-sub' : ''}">${formatInlineMarkdown(m[3])}</li>`);
          i += 1;
        }
        out.push(`<ol class="md-list md-ol">${items.join('')}</ol>`);
        continue;
      }

      const paraLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (
          !curTrim ||
          /^(#{1,4})\s+/.test(curTrim) ||
          curTrim.startsWith('>') ||
          /^(\s*)([-*•])\s+/.test(cur) ||
          /^(\s*)(\d+)[.)]\s+/.test(cur) ||
          (/^(?:[-*_])\s*(?:[-*_])\s*(?:[-*_])+$/.test(curTrim) && !curTrim.includes('|')) ||
          (curTrim.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
        ) {
          break;
        }
        paraLines.push(cur);
        i += 1;
      }
      if (paraLines.length) {
        out.push(`<p>${paraLines.map((l) => formatInlineMarkdown(l)).join('<br>')}</p>`);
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
    const model = entity.model || 'gemini-4-neon-high';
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
      throw new Error(msg);
    }
    return data;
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
    return el.scrollHeight - el.scrollTop - el.clientHeight < threshold;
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
    setPlaceholder('new-bot-tone', 'newBotTonePlaceholder');
    setText('lbl-new-bot-engine', 'newBotEngineLabel');
    setText('lbl-new-bot-cloud-model', 'newBotCloudModelLabel');
    setText('lbl-new-bot-local-model', 'newBotLocalModelLabel');
    setText('lbl-new-bot-local-custom', 'inspectorCustomLocalModel');
    setText('new-bot-local-hint', 'newBotLocalCustomHint');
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
  function getActiveRunForThread(threadId) {
    let matched = null;
    for (const run of state.activeRuns.values()) {
      if (run.threadId === threadId) {
        matched = run;
      }
    }
    return matched;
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
                ${tools.length > 0 ? `
                  <div class="reasoning-tools">
                    ${tools.map((tl) => `<span class="reasoning-tool-chip">${escapeHtml(tl.summary || tl.name || 'tool')}</span>`).join('')}
                  </div>
                ` : ''}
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
          ${fallbackTools.length > 0 ? `
            <div class="reasoning-tools">
              ${fallbackTools.map((tl) => `<span class="reasoning-tool-chip">${escapeHtml(tl.summary || tl.name || 'tool')}</span>`).join('')}
            </div>
          ` : ''}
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

  function renderLiveThinkingCard() {
    const entity = getActiveEntity();
    const activeRun = entity ? getActiveRunForThread(entity.id) : null;
    const existingRow = document.getElementById('live-thinking-row');

    if (!activeRun || !entity) {
      if (existingRow) existingRow.remove();
      return;
    }

    const shouldScroll = isNearBottom(messageFeedEl);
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

    if (shouldScroll) {
      messageFeedEl.scrollTop = messageFeedEl.scrollHeight;
    }
  }

  function renderRunStatusBanner() {
    const activeRun = getActiveRunForThread(state.activeId);
    if (!activeRun) {
      runStatusBannerEl.classList.add('hidden');
      cancelRunBtn.removeAttribute('data-run-id');
      ensureElapsedTicker();
      return;
    }
    const label = activeRun.label || t('runningDefault');
    if (activeRun.startedAt) {
      runStatusTextEl.innerHTML = `${escapeHtml(label)} <span class="run-status-elapsed" data-elapsed-start="${escapeHtml(activeRun.startedAt)}">${escapeHtml(formatDuration(Date.now() - activeRun.startedAt))}</span>`;
    } else {
      runStatusTextEl.textContent = label;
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

  compactBackBtn.addEventListener('click', () => {
    messengerShell.classList.toggle('roster-open');
  });

  rosterScrim.addEventListener('click', () => {
    messengerShell.classList.remove('roster-open');
  });

  async function markThreadRead(id) {
    const target = getEntity(id);
    if (!target || !(Number(target.unread) > 0)) return;
    target.unread = 0;
    renderRoster();
    try {
      await apiFetch(`/api/threads/${encodeURIComponent(id)}/read`, { method: 'POST' });
    } catch {
      // Non-fatal
    }
  }

  async function selectEntity(id) {
    const target = getEntity(id);
    if (!target) return;

    const changed = state.activeId !== id;
    state.activeId = id;
    try {
      window.localStorage?.setItem(LAST_ACTIVE_STORAGE_KEY, id);
    } catch {
      // ignore storage restrictions
    }
    if (changed) {
      state.inspectorDirty = false;
    }
    if (modelSwitcherPopoverEl) {
      modelSwitcherPopoverEl.classList.add('hidden');
    }
    closePermSwitcher();
    messengerShell.classList.remove('roster-open');

    if (Number(target.unread) > 0) {
      markThreadRead(id);
    }

    renderRoster();
    renderChatHeader();
    renderScenarioBar();
    renderMessageFeed(true);
    renderPermissionDock();
    renderRunStatusBanner();
    if (state.inspectorOpen) renderInspector();

    if (!state.loadedThreads.has(id)) {
      try {
        const res = await apiFetch(`/api/threads/${encodeURIComponent(id)}/messages`);
        const list = Array.isArray(res) ? res : (Array.isArray(res?.messages) ? res.messages : []);
        state.messagesByThread[id] = list.map((m) => ({
          ...m,
          threadId: id,
          meta: parseMeta(m.meta),
        }));
        state.loadedThreads.add(id);
        if (state.activeId === id) {
          renderMessageFeed(true);
        }
      } catch (err) {
        showToast(t('loadHistoryFailed', { msg: err.message }));
      }
    }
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

    const chiefList = filtered.filter((e) => e.kind === 'chief');
    const botList = filtered.filter((e) => e.kind === 'bot');
    const groupList = filtered.filter((e) => e.kind === 'group');

    rosterListEl.innerHTML = '';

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
        row.className = `roster-item ${entity.id === state.activeId ? 'active' : ''}`;
        row.setAttribute('data-entity-id', entity.id);
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(entity.id === state.activeId));
        row.tabIndex = 0;

        const isPinned = isTruthyFlag(entity.pinned);
        const canDelete = entity.kind !== 'chief' && entity.id !== 'chief';
        const unread = Number(entity.unread) || 0;
        const displayName = getDisplayName(entity);
        const preview =
          entity.id === 'chief' && (!entity.lastPreview || entity.lastPreview.startsWith('Ready.'))
            ? t('chiefDefaultRole')
            : entity.lastPreview || '';

        row.innerHTML = `
          ${renderEntityAvatarHtml(entity)}
          <div class="roster-item-body">
            <div class="roster-item-top">
              <div class="roster-name-wrap">
                <span class="roster-name">${escapeHtml(displayName)}</span>
                ${isPinned ? `<span class="pin-icon" title="${escapeHtml(t('pinTitle'))}">${buildPinSvg()}</span>` : ''}
              </div>
              <span class="roster-time">${escapeHtml(entity.lastTime || '')}</span>
            </div>
            <div class="roster-item-bottom">
              <span class="roster-preview">${escapeHtml(preview)}</span>
              ${state.editMode && canDelete
                ? `<button type="button" class="roster-delete-btn" data-del-id="${escapeHtml(entity.id)}">${escapeHtml(t('remove'))}</button>`
                : (unread > 0 ? `<span class="unread-pill">${unread}</span>` : '')}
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

    for (const grp of state.entities.filter((e) => e.kind === 'group')) {
      if (Array.isArray(grp.members) && grp.members.includes(botId)) {
        grp.members = grp.members.filter((m) => m !== botId);
      }
    }

    if (state.activeId === botId) {
      const fallback = getEntity('chief') || state.entities[0];
      state.activeId = fallback ? fallback.id : '';
      state.inspectorDirty = false;
      renderChatHeader();
      renderScenarioBar();
      renderMessageFeed(true);
      renderRunStatusBanner();
    } else {
      renderChatHeader();
    }
    renderRoster();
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

  function resolveBotEffectiveMode(entity) {
    if (!entity) {
      return { mode: 'auto', configuredMode: 'inherit', fromSettings: false, hostMode: null };
    }
    const rawConfigured = String(entity.permissionMode || '').trim().toLowerCase();
    const configuredMode = ['request-review', 'default', 'auto', 'turbo'].includes(rawConfigured)
      ? rawConfigured
      : 'inherit';
    const hostMode =
      state.hostPermissions?.available &&
      ['request-review', 'default', 'auto', 'turbo'].includes(state.hostPermissions.mode)
        ? state.hostPermissions.mode
        : null;
    if (configuredMode !== 'inherit') {
      return { mode: configuredMode, configuredMode, fromSettings: false, hostMode };
    }
    if (entity.permissions?.['auto.turbo'] === true) {
      return { mode: 'turbo', configuredMode: 'inherit', fromSettings: false, hostMode };
    }
    if (hostMode) {
      return { mode: hostMode, configuredMode: 'inherit', fromSettings: true, hostMode };
    }
    return { mode: 'auto', configuredMode: 'inherit', fromSettings: false, hostMode: null };
  }

  function getPermModeLabel(modeId) {
    const isZh = getLocale() === 'zh';
    const entry = Array.isArray(state.permissionModes)
      ? state.permissionModes.find((m) => m.id === modeId)
      : null;
    if (entry) {
      return isZh ? entry.labelZh || entry.labelEn : entry.labelEn;
    }
    const fallback = {
      'request-review': isZh ? '逐条审核' : 'Request Review',
      default: isZh ? '默认' : 'Default',
      auto: isZh ? '自动' : 'Auto',
      turbo: 'Turbo',
    };
    return fallback[modeId] || modeId;
  }

  function renderHeaderPermPill(entity) {
    if (!headerPermPillEl) return;
    if (!entity || entity.kind === 'group' || normalizeEngine(entity.engine) !== 'acp') {
      headerPermPillEl.className = 'header-perm-pill hidden';
      headerPermPillEl.textContent = '';
      headerPermPillEl.removeAttribute('title');
      return;
    }
    const resolved = resolveBotEffectiveMode(entity);
    const label = getPermModeLabel(resolved.mode);
    const settingsMark = resolved.fromSettings ? ' · Sync' : '';
    headerPermPillEl.textContent = `${label}${settingsMark}`;
    headerPermPillEl.className = `header-perm-pill mode-${resolved.mode}`;
    headerPermPillEl.title = t('permPillTitle', { mode: label });
  }

  function closePermSwitcher() {
    if (permSwitcherPopoverEl) {
      permSwitcherPopoverEl.classList.add('hidden');
    }
  }

  async function quickSwitchBotPermMode(entity, mode) {
    if (!entity || entity.kind === 'group') return;
    closePermSwitcher();
    const payload = { permissionMode: mode };
    if (mode !== 'inherit') {
      const nextPerms = { ...(entity.permissions || {}), 'auto.turbo': mode === 'turbo' };
      payload.permissions = nextPerms;
    }
    try {
      const res = await apiFetch(`/api/bots/${encodeURIComponent(entity.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const updated = (res && (res.bot || res.entity)) || res;
      if (updated && updated.id) {
        upsertEntity(updated);
      }
      renderRoster();
      renderChatHeader();
      renderPermissionDock();
      if (state.inspectorOpen) renderInspector();
      const eff = resolveBotEffectiveMode(updated || { ...entity, permissionMode: mode });
      const label = getPermModeLabel(eff.mode);
      const count = Number(res?.autoResolvedCount || 0);
      showToast(
        count > 0
          ? t('permModeSwitchedToast', { name: getDisplayName(entity), mode: label, n: count })
          : t('permModeSwitchedSimpleToast', { name: getDisplayName(entity), mode: label })
      );
    } catch (err) {
      showToast(t('permModeSwitchFailToast', { msg: err.message }));
    }
  }

  function openPermSwitcher(entity) {
    if (!permSwitcherPopoverEl || !entity || entity.kind === 'group') return;
    closeModelSwitcher();
    const isZh = getLocale() === 'zh';
    const resolved = resolveBotEffectiveMode(entity);
    const modes =
      Array.isArray(state.permissionModes) && state.permissionModes.length
        ? state.permissionModes
        : [
            {
              id: 'request-review',
              labelEn: 'Request Review',
              labelZh: '逐条审核',
              descEn: 'Every command requires approval.',
              descZh: '每条命令执行前都需人工确认。',
            },
            {
              id: 'default',
              labelEn: 'Default',
              labelZh: '默认',
              descEn: 'Ask before sensitive operations.',
              descZh: '执行敏感操作前弹窗确认。',
            },
            {
              id: 'auto',
              labelEn: 'Auto',
              labelZh: '自动',
              descEn: 'Automatically decide if commands run.',
              descZh: '由引擎自动判断是否直接执行。',
            },
            {
              id: 'turbo',
              labelEn: 'Turbo',
              labelZh: 'Turbo',
              descEn: 'Run all commands without restrictions.',
              descZh: '无确认限制，自动放行所有已授权操作。',
            },
          ];

    const hostMode = state.hostPermissions?.available ? state.hostPermissions.mode : null;
    const hostModeLabel = hostMode ? getPermModeLabel(hostMode) : null;

    let html = `<div class="perm-switch-header">${escapeHtml(t('permPopoverTitle'))}</div>`;
    html += modes
      .map((m) => {
        const active = resolved.mode === m.id && resolved.configuredMode === m.id;
        const fromHost = hostMode === m.id;
        const title = isZh ? m.labelZh || m.labelEn : m.labelEn;
        const desc = isZh ? m.descZh || m.descEn : m.descEn;
        return `
          <button type="button" class="perm-switch-item ${active || (resolved.fromSettings && fromHost) ? 'active' : ''}" data-perm-mode="${escapeHtml(m.id)}">
            <div class="perm-switch-main">
              <div class="perm-switch-title-row">
                <span class="perm-switch-title">${escapeHtml(title)}</span>
                ${fromHost ? `<span class="perm-switch-host-badge">${escapeHtml(t('permSourceSettingsBadge'))}</span>` : ''}
              </div>
              <div class="perm-switch-desc">${escapeHtml(desc)}</div>
            </div>
            <span class="perm-switch-check">${active || (resolved.fromSettings && fromHost) ? '✓' : ''}</span>
          </button>
        `;
      })
      .join('');

    html += `
      <div class="perm-switch-divider"></div>
      <button type="button" class="perm-switch-item ${resolved.configuredMode === 'inherit' ? 'active' : ''}" data-perm-mode="inherit">
        <div class="perm-switch-main">
          <div class="perm-switch-title-row">
            <span class="perm-switch-title">${escapeHtml(t('permModeInherit'))}</span>
          </div>
          <div class="perm-switch-desc">${escapeHtml(
            hostModeLabel ? t('permModeInheritHint', { mode: hostModeLabel }) : t('permSyncHostNoneToast')
          )}</div>
        </div>
        <span class="perm-switch-check">${resolved.configuredMode === 'inherit' ? '✓' : ''}</span>
      </button>
      <div class="perm-switch-footer">
        <button type="button" class="perm-sync-host-btn" id="perm-sync-host-btn">${escapeHtml(t('permSyncHostBtn'))}</button>
      </div>
    `;

    permSwitcherPopoverEl.innerHTML = html;
    permSwitcherPopoverEl.querySelectorAll('[data-perm-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        quickSwitchBotPermMode(entity, btn.getAttribute('data-perm-mode'));
      });
    });

    const syncBtn = document.getElementById('perm-sync-host-btn');
    if (syncBtn) {
      syncBtn.addEventListener('click', async () => {
        syncBtn.disabled = true;
        syncBtn.textContent = t('permSyncingHost');
        try {
          const res = await apiFetch('/api/permissions/sync-host', {
            method: 'POST',
            body: JSON.stringify({}),
          });
          if (res?.hostPermissions) {
            state.hostPermissions = res.hostPermissions;
          }
          renderChatHeader();
          renderPermissionDock();
          if (state.inspectorOpen) renderInspector();
          openPermSwitcher(entity);
          if (res?.hostPermissions?.available && res.hostPermissions.mode) {
            showToast(t('permSyncHostDoneToast', { mode: getPermModeLabel(res.hostPermissions.mode) }));
          } else {
            showToast(t('permSyncHostNoneToast'));
          }
        } catch (err) {
          showToast(t('permSyncHostFailToast', { msg: err.message }));
        } finally {
          syncBtn.disabled = false;
          syncBtn.textContent = t('permSyncHostBtn');
        }
      });
    }

    permSwitcherPopoverEl.classList.remove('hidden');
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
                  const kind = String(opt.kind || opt.optionId || '').toLowerCase();
                  const cls = kind.includes('reject') || kind.includes('deny') ? 'reject' : 'allow';
                  return `<button type="button" class="permission-opt-btn ${cls}" data-perm-id="${escapeHtml(perm.id)}" data-opt-id="${escapeHtml(opt.optionId)}">${escapeHtml(opt.name || opt.optionId)}</button>`;
                })
                .join('')}
              <button type="button" class="permission-opt-btn reject" data-perm-id="${escapeHtml(perm.id)}" data-perm-cancel="1">${escapeHtml(t('permCancel'))}</button>
              ${
                perm.botId && resolveBotEffectiveMode(getEntity(perm.botId)).mode !== 'turbo'
                  ? `<button type="button" class="perm-dock-turbo-btn" data-perm-turbo-bot="${escapeHtml(perm.botId)}">${escapeHtml(t('permSwitchTurboAllow'))}</button>`
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');

    permissionDockEl.querySelectorAll('.perm-dock-turbo-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const botId = btn.getAttribute('data-perm-turbo-bot');
        const targetEntity = botId ? getEntity(botId) : null;
        if (!botId) return;
        btn.disabled = true;
        btn.textContent = t('permSwitchingTurbo');
        try {
          const nextPerms = { ...(targetEntity?.permissions || {}), 'auto.turbo': true };
          const res = await apiFetch(`/api/bots/${encodeURIComponent(botId)}`, {
            method: 'PATCH',
            body: JSON.stringify({ permissionMode: 'turbo', permissions: nextPerms }),
          });
          const updated = (res && (res.bot || res.entity)) || null;
          if (updated && updated.id) {
            upsertEntity(updated);
          }
          renderRoster();
          renderChatHeader();
          renderPermissionDock();
          if (state.inspectorOpen) renderInspector();
          const n = Number(res?.autoResolvedCount || 0);
          const name = targetEntity ? getDisplayName(targetEntity) : botId;
          showToast(
            n > 0
              ? t('permSwitchedTurboToast', { name, n })
              : t('permSwitchedTurboSimpleToast', { name })
          );
        } catch (err) {
          btn.disabled = false;
          btn.textContent = t('permSwitchTurboAllow');
          showToast(t('permModeSwitchFailToast', { msg: err.message }));
        }
      });
    });

    permissionDockEl.querySelectorAll('.permission-opt-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const permId = btn.getAttribute('data-perm-id');
        const optionId = btn.getAttribute('data-opt-id');
        const cancelled = btn.getAttribute('data-perm-cancel') === '1';
        btn.disabled = true;
        try {
          await apiFetch(`/api/permissions/${encodeURIComponent(permId)}`, {
            method: 'POST',
            body: JSON.stringify(cancelled ? { cancelled: true } : { optionId }),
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

  function openModelSwitcher(entity) {
    if (!modelSwitcherPopoverEl || !entity || entity.kind === 'group') return;
    closePermSwitcher();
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
            { value: 'gemini-4-neon-high', label: 'Gemini 4 Neon (High)' },
            { value: 'gemini-4-hydrogen-high', label: 'Gemini 4 Hydrogen (High)' },
            { value: 'claude-opus-5-5-high', label: 'Claude Opus 5.5 (High)' },
            { value: 'claude-sonnet-5-5-high', label: 'Claude Sonnet 5.5 (High)' },
            { value: 'pro', label: 'Pro (Auto)' },
            { value: 'flash', label: 'Flash (Auto)' },
          ];

    const presetLabel = getLocalPresetLabel();
    let html = '';
    if (entity.kind !== 'chief' && localList.length > 0) {
      html += `<div class="model-switch-group-label">${escapeHtml(t('modelSwitchLocalGroup', { preset: presetLabel }))}</div>`;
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

  if (headerPermPillEl) {
    headerPermPillEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const entity = getActiveEntity();
      if (!entity || entity.kind === 'group') return;
      if (permSwitcherPopoverEl && !permSwitcherPopoverEl.classList.contains('hidden')) {
        closePermSwitcher();
      } else {
        openPermSwitcher(entity);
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
      permSwitcherPopoverEl &&
      !permSwitcherPopoverEl.classList.contains('hidden') &&
      !permSwitcherPopoverEl.contains(e.target) &&
      !headerPermPillEl?.contains(e.target)
    ) {
      closePermSwitcher();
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
      renderHeaderPermPill(null);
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
    renderHeaderPermPill(entity);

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
          fn: () => submitUserText(t('quickCreateCoderPrompt')),
        },
        {
          label: t('quickCreateWriter'),
          fn: () => submitUserText(t('quickCreateWriterPrompt')),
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
  function renderMessageFeed(forceScrollBottom = false) {
    const entity = getActiveEntity();
    const shouldScroll = forceScrollBottom || isNearBottom(messageFeedEl);

    messageFeedEl.innerHTML = `<div class="date-divider">${escapeHtml(formatTodayDivider())}</div>`;

    if (!entity) {
      messageFeedEl.innerHTML += `<div class="empty-feed-hint">${escapeHtml(t('backendConnecting'))}</div>`;
      return;
    }

    const messages = getThreadMessages(entity.id);
    if (!messages.length) {
      messageFeedEl.innerHTML += `<div class="empty-feed-hint">${escapeHtml(t('emptyFeedHint', { name: getDisplayName(entity) }))}</div>`;
      return;
    }

    messages.forEach((msg) => {
      const meta = parseMeta(msg.meta);

      if (msg.type === 'routing_trace') {
        const steps = Array.isArray(meta.steps)
          ? meta.steps
          : Array.isArray(msg.steps)
            ? msg.steps
            : [];
        const doneCount = steps.filter((s) => s.done || s.status === 'done' || s.status === 'completed').length;
        const running = steps.length > 0 && doneCount < steps.length;
        const msgKey = String(msg.id ?? msg.createdAt ?? meta.summaryTitle ?? 'trace');
        const defaultOpen = meta.open !== undefined ? Boolean(meta.open) : running;
        const isOpen = state.traceOpenOverrides.has(msgKey) ? state.traceOpenOverrides.get(msgKey) : defaultOpen;
        const summaryTitle = meta.summaryTitle || msg.summaryTitle || msg.text || t('routingDoneTitle');

        const traceBox = document.createElement('div');
        traceBox.className = 'routing-trace-box';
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
        allImageCards.push({ path: att.path, name: att.name || att.path.split('/').pop() || 'image' });
      }
      for (const imgPath of localImages) {
        if (seenImgPaths.has(imgPath)) continue;
        seenImgPaths.add(imgPath);
        allImageCards.push({ path: imgPath, name: imgPath.split('/').pop() || imgPath });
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
            ${canForwardToChief ? `<button type="button" class="bubble-cc-btn" data-cc-chief="1">${escapeHtml(t('ccToChief'))}</button>` : ''}
            <span class="bubble-time">${escapeHtml(msg.time || nowHHMM())}</span>
          </div>
        </div>
      `;

      row.innerHTML = html;

      row.querySelectorAll('.msg-image-card img').forEach((imgEl) => {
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

    renderLiveThinkingCard();

    if (shouldScroll) {
      messageFeedEl.scrollTop = messageFeedEl.scrollHeight;
    }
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
    const fileName = imgPath.split('/').pop() || imgPath;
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
    if (ev.key === 'Escape' && mediaLightboxEl && !mediaLightboxEl.classList.contains('hidden')) {
      closeMediaLightbox();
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

  function applyThreadCleared(threadId, entityPayload) {
    if (!threadId) return;
    state.messagesByThread[threadId] = [];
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

  function renderPendingAttachments() {
    if (!composerAttachmentsEl) return;
    const list = state.pendingAttachments;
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
        const idx = Number(btn.getAttribute('data-remove-att'));
        if (!Number.isNaN(idx)) {
          state.pendingAttachments.splice(idx, 1);
          renderPendingAttachments();
        }
      });
    });
    composerAttachmentsEl.classList.remove('hidden');
  }

  async function uploadComposerFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    if (attachFileBtn) attachFileBtn.disabled = true;
    showToast(t('attachUploading'));
    try {
      for (const file of files) {
        if (state.pendingAttachments.length >= 5) {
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
        if (res && res.attachment) {
          state.pendingAttachments.push(res.attachment);
        }
      }
      renderPendingAttachments();
    } catch (err) {
      showToast(t('attachUploadFail', { msg: err.message }));
    } finally {
      if (attachFileBtn) attachFileBtn.disabled = false;
    }
  }

  // --- Send Message to Backend ---
  async function submitUserText(rawText, attachments = []) {
    const text = String(rawText || '').trim();
    const attList = Array.isArray(attachments) ? attachments : [];
    if (!text && attList.length === 0) return;
    const entity = getActiveEntity();
    if (!entity) return;

    sendMsgBtn.disabled = true;
    const clientMsgId = `m_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      const res = await apiFetch(`/api/threads/${encodeURIComponent(entity.id)}/messages`, {
        method: 'POST',
        retryOnNetworkError: true,
        body: JSON.stringify({ text, attachments: attList, lang: getLocale(), clientMsgId }),
      });

      if (res && res.cleared) {
        applyThreadCleared(res.threadId || entity.id, res.entity || null);
        showToast(t('historyClearedToast', { name: getDisplayName(entity) }));
        return;
      }

      if (res && res.userMessage) {
        upsertMessage(entity.id, res.userMessage);
        renderMessageFeed(true);
      }
      if (res && res.runId) {
        if (!state.activeRuns.has(res.runId)) {
          state.activeRuns.set(res.runId, {
            runId: res.runId,
            threadId: entity.id,
            botId: entity.id,
            botName: getDisplayName(entity),
            status: 'running',
            label: t('botThinking', { name: getDisplayName(entity) }),
          });
          renderRunStatusBanner();
          if (!lastSseEventAt) lastSseEventAt = Date.now();
          ensureSseWatchdog();
        }
      }
    } catch (err) {
      if (composerInput && composerInput.value === '' && text) {
        composerInput.value = text;
        composerInput.style.height = 'auto';
        composerInput.style.height = `${Math.min(composerInput.scrollHeight, 120)}px`;
      }
      showToast(t('sendFailedToast', { msg: err.message }));
    } finally {
      sendMsgBtn.disabled = false;
    }
  }

  // --- Composer Interactions ---
  function handleSendFromInput() {
    const val = composerInput.value;
    const atts = state.pendingAttachments.slice();
    if (!val.trim() && atts.length === 0) return;
    composerInput.value = '';
    composerInput.style.height = 'auto';
    state.pendingAttachments = [];
    renderPendingAttachments();
    mentionPopover.classList.add('hidden');
    submitUserText(val, atts);
  }

  sendMsgBtn.addEventListener('click', handleSendFromInput);
  composerInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      handleSendFromInput();
    }
  });

  composerInput.addEventListener('input', () => {
    composerInput.style.height = 'auto';
    composerInput.style.height = `${Math.min(composerInput.scrollHeight, 120)}px`;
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
                ${buildAcpModelOptionsHtml(engine === 'acp' ? normalizedModel : 'gemini-4-neon-high')}
              </select>
            </label>

            <label class="drawer-field ${isCustomAcp ? '' : 'hidden'}" id="inspector-acp-custom-wrap">
              <span>${escapeHtml(t('inspectorCustomCloudModel'))}</span>
              <input type="text" id="inspector-acp-custom" name="acpCustom" value="${escapeHtml(isCustomAcp ? normalizedModel : '')}" placeholder="gemini-4-carbon-high" />
            </label>

            <label class="drawer-field ${engine === 'local' ? '' : 'hidden'}" id="inspector-local-select-wrap">
              <span>${escapeHtml(t('inspectorLocalModel', { status: localStatusLabel }))}</span>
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

            ${(() => {
              const isZh = getLocale() === 'zh';
              const resolved = resolveBotEffectiveMode(entity);
              const hostModeLabel = resolved.hostMode ? getPermModeLabel(resolved.hostMode) : null;
              const catalog = Array.isArray(state.permissionCatalog) ? state.permissionCatalog : [];
              const botPerms = entity.permissions && typeof entity.permissions === 'object' ? entity.permissions : {};
              const groupOrder = ['general', 'external'];
              const groupLabels = {
                general: t('permGroupGeneral'),
                external: t('permGroupExternal'),
              };
              const riskLabel = (risk) => {
                if (risk === 'read') return t('permRiskRead');
                if (risk === 'write') return t('permRiskWrite');
                return t('permRiskDanger');
              };

              const groupsHtml = groupOrder
                .map((gKey) => {
                  const items = catalog.filter((item) => item.group === gKey);
                  if (!items.length) return '';
                  return `
                    <div class="perm-group-label">${escapeHtml(groupLabels[gKey] || gKey)}</div>
                    ${items
                      .map((item) => {
                        const checked =
                          item.key === 'auto.turbo'
                            ? resolved.mode === 'turbo' || botPerms[item.key] === true
                            : botPerms[item.key] === true;
                        const label = isZh ? item.labelZh || item.labelEn : item.labelEn;
                        const desc = isZh ? item.descZh || item.descEn : item.descEn;
                        return `
                          <label class="perm-item">
                            <input type="checkbox" data-perm-key="${escapeHtml(item.key)}" ${checked ? 'checked' : ''} />
                            <div class="perm-item-body">
                              <div class="perm-item-head">
                                <span class="perm-item-label">${escapeHtml(label)}</span>
                                <span class="perm-risk-badge risk-${escapeHtml(item.risk || 'danger')}">${escapeHtml(riskLabel(item.risk))}</span>
                              </div>
                              <div class="perm-item-desc">${escapeHtml(desc)}</div>
                            </div>
                          </label>
                        `;
                      })
                      .join('')}
                  `;
                })
                .join('');

              const modeOptions = [
                `<option value="inherit" ${resolved.configuredMode === 'inherit' ? 'selected' : ''}>${escapeHtml(
                  hostModeLabel
                    ? `${t('permModeInherit')} (${hostModeLabel})`
                    : t('permModeInherit')
                )}</option>`,
                ...(Array.isArray(state.permissionModes) ? state.permissionModes : []).map(
                  (m) =>
                    `<option value="${escapeHtml(m.id)}" ${resolved.configuredMode === m.id ? 'selected' : ''}>${escapeHtml(
                      isZh ? m.labelZh || m.labelEn : m.labelEn
                    )}</option>`
                ),
              ].join('');

              return `
                <div class="perm-section">
                  <div class="perm-section-title">${escapeHtml(t('permPopoverTitle'))}</div>
                  <label class="drawer-field">
                    <span>${escapeHtml(t('permModeLabel'))}</span>
                    <select id="inspector-perm-mode" name="permissionMode">${modeOptions}</select>
                  </label>
                  <div class="drawer-text">${escapeHtml(t('permModeHint'))}</div>
                  ${
                    catalog.length
                      ? `
                        <div class="perm-section-title">${escapeHtml(t('inspectorPermissions'))}</div>
                        <div class="drawer-text">${escapeHtml(t('inspectorPermissionsHint'))}</div>
                        ${groupsHtml}
                      `
                      : ''
                  }
                </div>
              `;
            })()}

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
    }

    bodyHtml += renderInspectorRoutingHtml(entity);
    inspectorBody.innerHTML = bodyHtml;

    bindInspectorRoutingClicks();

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
      const modelSelectEl = document.getElementById('inspector-model-select');
      const acpCustomEl = document.getElementById('inspector-acp-custom');
      const localSelectEl = document.getElementById('inspector-local-select');
      const modelCustomEl = document.getElementById('inspector-model-custom');
      const roleEl = document.getElementById('inspector-role');
      const toneEl = document.getElementById('inspector-tone');
      const keywordsEl = document.getElementById('inspector-keywords');
      const sandboxEl = document.getElementById('inspector-sandbox');
      const permModeEl = document.getElementById('inspector-perm-mode');
      const permCheckEls = Array.from(editForm.querySelectorAll('[data-perm-key]'));
      const saveBtn = document.getElementById('inspector-save-btn');

      if (permModeEl) {
        const turboCheckEl = permCheckEls.find((el) => el.getAttribute('data-perm-key') === 'auto.turbo');
        permModeEl.addEventListener('change', () => {
          if (turboCheckEl && permModeEl.value !== 'inherit') {
            turboCheckEl.checked = permModeEl.value === 'turbo';
          }
        });
        if (turboCheckEl) {
          turboCheckEl.addEventListener('change', () => {
            if (turboCheckEl.checked) {
              permModeEl.value = 'turbo';
            } else if (permModeEl.value === 'turbo') {
              permModeEl.value = 'auto';
            }
          });
        }
      }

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
          selectedModel = acpCustomEl?.value.trim() || 'gemini-4-hydrogen-high';
        } else {
          selectedModel = modelSelectEl.value;
        }

        const payload = {
          engine: selectedEngine,
          model: selectedModel,
          role: roleEl.value.trim(),
          tone: toneEl.value.trim(),
          sandbox: Boolean(sandboxEl.checked),
        };
        if (keywordsEl) {
          payload.keywords = keywordsEl.value.trim();
        }
        if (permModeEl) {
          payload.permissionMode = permModeEl.value;
        }
        if (permCheckEls.length) {
          const nextPerms = { ...(entity.permissions || {}) };
          for (const cb of permCheckEls) {
            const key = cb.getAttribute('data-perm-key');
            if (key) nextPerms[key] = Boolean(cb.checked);
          }
          payload.permissions = nextPerms;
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
    }
  });

  closeInspectorBtn.addEventListener('click', () => {
    state.inspectorOpen = false;
    state.inspectorDirty = false;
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
    newBotModelSelect.innerHTML = buildAcpModelOptionsHtml(newBotModelSelect.value || 'gemini-4-neon-high');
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
    newBotModelSelect.innerHTML = buildAcpModelOptionsHtml('gemini-4-neon-high');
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
      model = newBotAcpCustom?.value.trim() || 'gemini-4-hydrogen-high';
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

    if (eventName === 'host_permissions_updated') {
      state.hostPermissions = payload.hostPermissions || null;
      renderChatHeader();
      renderPermissionDock();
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
      if (entity && msg.type !== 'routing_trace') {
        if (msg.time) entity.lastTime = msg.time;
        if (msg.text && !entity.lastPreview) {
          entity.lastPreview = String(msg.text).replace(/\s+/g, ' ').slice(0, 56);
        }
      }

      if (threadId === state.activeId) {
        renderMessageFeed(wasAppended);
        if (entity && Number(entity.unread) > 0) {
          markThreadRead(threadId);
        }
      }
      renderRoster();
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

      if (entity.id === state.activeId && Number(entity.unread) > 0) {
        markThreadRead(entity.id);
      }

      renderRoster();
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
      return;
    }

    if (eventName === 'permission_resolved') {
      const permId = payload.id;
      if (permId) {
        state.pendingPermissions.delete(permId);
        renderPermissionDock();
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
    if (document.hidden) {
      disconnectSse();
      return;
    }

    if (!force && eventSource && eventSource.readyState === EventSource.OPEN) {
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
    const eventsUrl = new URL('./api/events', window.location.href);
    eventsUrl.searchParams.set('clientId', SSE_CLIENT_ID);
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
    eventSource.addEventListener('ready', markSseAlive);
    eventSource.addEventListener('ping', () => {
      lastSseEventAt = Date.now();
      if (!state.sseConnected) markSseAlive();
    });

    eventSource.onerror = () => {
      state.sseConnected = false;
      renderConnectionStatus();
      if (sseSuperseded || document.hidden) {
        disconnectSse();
      } else {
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
      startFallbackPoll();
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
      'host_permissions_updated',
      'local_settings_updated',
      'acp_proxy_updated',
      'theme_updated',
      'run_status',
    ];

    eventNames.forEach((evName) => {
      eventSource.addEventListener(evName, (ev) => {
        lastSseEventAt = Date.now();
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
    state.entities = Array.isArray(data.entities) ? data.entities : [];
    state.messagesByThread = Object.create(null);
    state.loadedThreads.clear();

    const map = data.messagesByThread || {};
    Object.keys(map).forEach((tid) => {
      const list = Array.isArray(map[tid]) ? map[tid] : [];
      state.messagesByThread[tid] = list.map((m) => ({
        ...m,
        threadId: tid,
        meta: parseMeta(m.meta),
      }));
      state.loadedThreads.add(tid);
    });

    state.cloudEngine = data.cloudEngine || (data.acpAvailable ? 'acp' : 'none');
    state.acpAvailable = Boolean(data.acpAvailable);
    state.acpModels = Array.isArray(data.acpModels) ? data.acpModels : [];
    state.mockEngine = Boolean(data.mockEngine);
    state.standaloneUrl = data.standaloneUrl || null;
    if (Array.isArray(data.permissionCatalog)) {
      state.permissionCatalog = data.permissionCatalog;
    }
    if (Array.isArray(data.permissionModes)) {
      state.permissionModes = data.permissionModes;
    }
    if (data.hostPermissions !== undefined) {
      state.hostPermissions = data.hostPermissions || null;
    }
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
        newBotModelSelect.value || 'gemini-4-neon-high'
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
        if (perm && perm.id) state.pendingPermissions.set(perm.id, perm);
      });
    }

    if (!state.bootstrapped) {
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

    state.bootstrapped = true;
    applyStaticChromeTranslations();
    renderConnectionStatus();
    renderRoster();
    renderChatHeader();
    renderScenarioBar();
    renderMessageFeed(scrollToBottom);
    renderPermissionDock();
    renderRunStatusBanner();
    ensureElapsedTicker();

    const active = getActiveEntity();
    if (active && Number(active.unread) > 0) {
      markThreadRead(active.id);
    }
  }

  let snapshotRefreshing = false;
  async function refreshSnapshot() {
    if (snapshotRefreshing) return;
    snapshotRefreshing = true;
    try {
      const data = await apiFetch('/api/bootstrap');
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
      const data = await apiFetch('/api/bootstrap');
      state.backendReachable = true;
      applyBootstrapData(data, { scrollToBottom: true });
      scheduleSseAfterLoad();
    } catch (err) {
      state.bootstrapped = true;
      state.backendReachable = false;
      state.acpAvailable = false;
      renderConnectionStatus();
      headerSubtitleEl.textContent = t('backendFailedSubtitle');
      messageFeedEl.innerHTML = `<div class="empty-feed-hint">${escapeHtml(t('backendFailedHint', { msg: err.message }))}</div>`;
      showToast(t('initFailedToast', { msg: err.message }));
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      disconnectSse();
      stopFallbackPoll();
    } else if (state.bootstrapped) {
      refreshSnapshot();
      connectSse();
    }
  });

  window.addEventListener('pagehide', () => {
    disconnectSse();
    stopFallbackPoll();
  });

  window.addEventListener('beforeunload', () => {
    disconnectSse();
    stopFallbackPoll();
  });

  applyTheme(detectInitialTheme(), { persistLocal: false });
  bootstrap();
})();
