/**
 * Agy Bot Sidecar HTTP & SSE Server.
 * Pure Node ESM (>=22.13 for node:sqlite), zero external dependencies.
 */

const [nodeMaj, nodeMin] = process.versions.node.split('.').map(Number);
if (nodeMaj < 22 || (nodeMaj === 22 && nodeMin < 13)) {
  console.error(
    `[agy-bot] Node.js >= 22.13.0 is required (for built-in node:sqlite). Current version: v${process.versions.node}`
  );
  process.exit(1);
}

import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createDatabase, normalizeEngineKind, resolveDataDir } from './server/db.mjs';
import {
  createEmptyRuntimeConfig,
  loadRuntimeConfig,
  parseRuntimeConfig,
  resolveRuntimeConfigPath,
} from './server/runtime-config.mjs';
import { writeBotPromptFile } from './server/prompts.mjs';
import {
  getGrokImportPrompt,
  parseGrokBotExport,
  redactSecrets,
  MAX_GROK_IMPORT_BYTES,
} from './server/grok-import.mjs';
import {
  createAcpClient,
  isAcpAvailable,
  resolveAcpBinary,
  resolveAcpWarmPoolConfig,
  normalizeAcpProxyConfig,
  resolveEffectiveAcpProxy,
  validateProxyUrl,
} from './server/engine-acp.mjs';
import { computeEntityContextUsage, inferContextWindow, readTranscriptContextUsage } from './server/context-usage.mjs';
import {
  LOCAL_LLM_PRESETS,
  resolveLocalConfig,
  normalizeLocalBaseUrl,
  normalizeManualModels,
  normalizeModelProvider,
  listLocalModels,
  listProviderModels,
  listAllProvidersModels,
  isLocalWebSearchAvailable,
  getModelsWithoutTools,
} from './server/engine-local.mjs';
import { describeLocalToolsCatalog } from './server/local-tools.mjs';
import { createSseHub } from './server/sse-hub.mjs';
import { createOrchestrator, nowHHMM } from './server/orchestrator.mjs';
import { createJobScheduler } from './server/scheduler.mjs';
import { renderQrSvg } from './server/qr.mjs';
import {
  PROTOCOL_VERSION,
  SERVER_CAPABILITIES,
  DEFAULT_PAIRING_TTL_SECONDS,
  MIN_PAIRING_TTL_SECONDS,
  MAX_PAIRING_TTL_SECONDS,
  VALID_AUTH_MODES,
  normalizeAuthMode,
  sha256Hex,
  generateClientToken,
  generatePairingCode,
  normalizePairingCode,
  normalizeBaseUrl,
  buildPairingUri,
  parseAllowedHosts,
  isAllowedOrigin,
  classifyRequest,
  extractAuthCredential,
  formatSessionCookie,
  formatClearSessionCookie,
  createRateLimiter,
  detectPairingInfo,
} from './server/auth.mjs';
import {
  MEDIA_CSP_HEADER,
  isPathWithinRoot,
  parseMediaRoots,
  resolveAuthorizedMediaFile,
} from './server/media.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.join(__dirname, 'web');
const ASSETS_DIR = path.resolve(__dirname, '..', '..', 'assets');
const PLUGIN_MANIFEST_PATH = path.resolve(__dirname, '..', '..', 'plugin.json');
const BUILD_META_PATH = path.resolve(__dirname, '..', '..', 'build-meta.json');

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const VALID_NOTIFICATION_SCOPES = new Set(['background_or_other', 'always', 'muted']);
const DEFAULT_NOTIFICATION_SETTINGS = {
  enabled: true,
  sound: true,
  desktop: true,
  scope: 'background_or_other',
  notifyOnPermission: true,
};

function normalizeNotificationSettings(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const scopeRaw = typeof src.scope === 'string' ? src.scope.trim().toLowerCase() : '';
  return {
    enabled: src.enabled === undefined ? DEFAULT_NOTIFICATION_SETTINGS.enabled : Boolean(src.enabled),
    sound: src.sound === undefined ? DEFAULT_NOTIFICATION_SETTINGS.sound : Boolean(src.sound),
    desktop: src.desktop === undefined ? DEFAULT_NOTIFICATION_SETTINGS.desktop : Boolean(src.desktop),
    scope: VALID_NOTIFICATION_SCOPES.has(scopeRaw) ? scopeRaw : DEFAULT_NOTIFICATION_SETTINGS.scope,
    notifyOnPermission:
      src.notifyOnPermission === undefined
        ? DEFAULT_NOTIFICATION_SETTINGS.notifyOnPermission
        : Boolean(src.notifyOnPermission),
  };
}
const MIME_DEFAULT_EXT = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['text/plain', '.txt'],
  ['text/markdown', '.md'],
  ['application/json', '.json'],
  ['application/pdf', '.pdf'],
]);

const ALLOWED_AVATAR_TYPES = {
  'image/png': {
    ext: 'png',
    mime: 'image/png',
    check: (buf) =>
      buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47,
  },
  'image/jpeg': {
    ext: 'jpg',
    mime: 'image/jpeg',
    check: (buf) => buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
  },
  'image/webp': {
    ext: 'webp',
    mime: 'image/webp',
    check: (buf) =>
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP',
  },
  'image/gif': {
    ext: 'gif',
    mime: 'image/gif',
    check: (buf) =>
      buf.length >= 6 &&
      (buf.subarray(0, 6).toString('ascii') === 'GIF87a' ||
        buf.subarray(0, 6).toString('ascii') === 'GIF89a'),
  },
};

const AVATAR_EXT_MIME = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif'],
]);

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_TEXT_INLINE_BYTES = 256 * 1024;
const TEXT_FILE_EXTS = new Set([
  '.txt', '.md', '.json', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.py', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.cpp', '.h',
  '.css', '.html', '.xml', '.yaml', '.yml', '.toml', '.sh', '.zsh',
  '.sql', '.csv', '.log', '.ini', '.conf',
]);

function isTextAttachment(buf, ext, mimeType) {
  if (!buf || !buf.length || buf.length > MAX_TEXT_INLINE_BYTES) return false;
  if (buf.includes(0)) return false;
  const cleanMime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (
    cleanMime.startsWith('text/') ||
    cleanMime === 'application/json' ||
    cleanMime === 'application/javascript' ||
    cleanMime === 'application/xml'
  ) {
    return true;
  }
  return TEXT_FILE_EXTS.has(String(ext || '').toLowerCase());
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const STATIC_ROUTES = new Map([
  ['/', { file: path.join(WEB_DIR, 'index.html'), type: 'text/html; charset=utf-8' }],
  ['/index.html', { file: path.join(WEB_DIR, 'index.html'), type: 'text/html; charset=utf-8' }],
  ['/manifest.webmanifest', { file: path.join(WEB_DIR, 'manifest.webmanifest'), type: 'application/manifest+json; charset=utf-8' }],
  ['/styles.css', { file: path.join(WEB_DIR, 'styles.css'), type: 'text/css; charset=utf-8' }],
  ['/i18n.js', { file: path.join(WEB_DIR, 'i18n.js'), type: 'application/javascript; charset=utf-8' }],
  ['/app.js', { file: path.join(WEB_DIR, 'app.js'), type: 'application/javascript; charset=utf-8' }],
  ['/logo.svg', { file: path.join(ASSETS_DIR, 'logo.svg'), type: 'image/svg+xml' }],
  ['/favicon.svg', { file: path.join(ASSETS_DIR, 'logo.svg'), type: 'image/svg+xml' }],
  ['/favicon.ico', { file: path.join(ASSETS_DIR, 'logo.svg'), type: 'image/svg+xml' }],
  ['/icon-180.png', { file: path.join(ASSETS_DIR, 'icon-180.png'), type: 'image/png' }],
  ['/icon-192.png', { file: path.join(ASSETS_DIR, 'icon-192.png'), type: 'image/png' }],
  ['/icon-512.png', { file: path.join(ASSETS_DIR, 'icon-512.png'), type: 'image/png' }],
  ['/apple-touch-icon.png', { file: path.join(ASSETS_DIR, 'icon-180.png'), type: 'image/png' }],
]);

const BOT_PALETTES = [
  { color: '#10B981', bg1: '#133A2E', bg2: '#0A211A' },
  { color: '#F472B6', bg1: '#461C36', bg2: '#291020' },
  { color: '#60A5FA', bg1: '#1B365D', bg2: '#0E1E36' },
  { color: '#F59E0B', bg1: '#422C10', bg2: '#271908' },
  { color: '#A78BFA', bg1: '#2E1F4F', bg2: '#1A112C' },
  { color: '#2DD4BF', bg1: '#123A36', bg2: '#09201E' },
];

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function readRawBody(req, maxBytes = MAX_UPLOAD_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('Request payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (err) => reject(err));
  });
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('Request payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        const err = new Error('Invalid JSON payload');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', (err) => reject(err));
  });
}

function listenOn(server, port, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      const addr = server.address();
      resolve(typeof addr === 'object' && addr ? addr.port : port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

function closeHttpServer(server) {
  return new Promise((resolve) => {
    if (!server) {
      resolve();
      return;
    }
    try {
      server.close(() => resolve());
      if (typeof server.closeAllConnections === 'function') {
        server.closeAllConnections();
      }
    } catch {
      resolve();
    }
  });
}

function decodeParam(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function maskApiKey(key) {
  const clean = String(key || '').trim();
  if (!clean) return '';
  if (clean.length <= 6) return '••••••';
  return `${clean.slice(0, 3)}••••${clean.slice(-2)}`;
}

export async function startServer(opts = {}) {
  const host = opts.host || '127.0.0.1';
  const startedAt = new Date().toISOString();
  const onRestart = typeof opts.onRestart === 'function' ? opts.onRestart : null;
  const dataDir = opts.dataDir || resolveDataDir();
  const runtimeConfig =
    opts.runtimeConfig !== undefined
      ? opts.runtimeConfig === null
        ? createEmptyRuntimeConfig(resolveRuntimeConfigPath(dataDir))
        : parseRuntimeConfig(opts.runtimeConfig, { configPath: resolveRuntimeConfigPath(dataDir) })
      : loadRuntimeConfig(dataDir);

  const envAllowedHosts =
    process.env.AGY_BOT_ALLOWED_HOSTS !== undefined &&
    String(process.env.AGY_BOT_ALLOWED_HOSTS).trim() !== ''
      ? process.env.AGY_BOT_ALLOWED_HOSTS
      : null;
  const allowedHosts = parseAllowedHosts(
    opts.allowedHosts !== undefined
      ? opts.allowedHosts
      : envAllowedHosts !== null
        ? envAllowedHosts
        : runtimeConfig.allowedHosts ?? []
  );

  const envMediaRoots =
    process.env.AGY_BOT_MEDIA_ROOTS !== undefined &&
    String(process.env.AGY_BOT_MEDIA_ROOTS).trim() !== ''
      ? process.env.AGY_BOT_MEDIA_ROOTS
      : null;
  const extraMediaRoots = parseMediaRoots(
    opts.mediaRoots !== undefined
      ? opts.mediaRoots
      : envMediaRoots !== null
        ? envMediaRoots
        : runtimeConfig.mediaRoots ?? []
  );
  const includeDefaultMediaRoots = opts.includeDefaultMediaRoots !== false;
  const AVATARS_DIR = path.join(dataDir, 'avatars');
  const UPLOADS_DIR = path.join(dataDir, 'uploads');

  let appVersion = '0.3.2';
  let appCommit = null;
  let appBuiltAt = null;
  try {
    const manifestRaw = await fs.readFile(PLUGIN_MANIFEST_PATH, 'utf8');
    const parsedManifest = JSON.parse(manifestRaw);
    if (parsedManifest?.version) {
      appVersion = String(parsedManifest.version).trim();
    }
  } catch {
    // fallback version
  }
  try {
    const buildMetaRaw = await fs.readFile(BUILD_META_PATH, 'utf8');
    const parsedMeta = JSON.parse(buildMetaRaw);
    if (parsedMeta?.commit) appCommit = String(parsedMeta.commit).trim();
    if (parsedMeta?.builtAt) appBuiltAt = String(parsedMeta.builtAt).trim();
  } catch {
    // Fallback to live git rev-parse when running directly inside a git checkout
    try {
      const repoRoot = path.resolve(__dirname, '..', '..');
      const rev = execFileSync('git', ['-C', repoRoot, 'rev-parse', '--short', 'HEAD'], {
        encoding: 'utf8',
        timeout: 500,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (rev) appCommit = rev;
    } catch {
      // non-git install without build-meta.json
    }
  }

  async function deleteAvatarFileIfManaged(avatarUrl) {
    const raw = String(avatarUrl || '').trim();
    if (!raw.startsWith('/api/avatars/')) return;
    const filename = raw.slice('/api/avatars/'.length);
    if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.includes('..')) return;
    await fs.unlink(path.join(AVATARS_DIR, filename)).catch(() => {});
  }
  const mockEngine =
    opts.mockEngine !== undefined
      ? Boolean(opts.mockEngine)
      : process.env.AGY_BOT_MOCK_ENGINE === '1';

  const envSidecarPort =
    process.env.ANTIGRAVITY_SIDECAR_WEB_PORT !== undefined &&
    process.env.ANTIGRAVITY_SIDECAR_WEB_PORT !== ''
      ? Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT)
      : null;

  const envStandalonePort =
    process.env.AGY_BOT_STANDALONE_PORT !== undefined &&
    String(process.env.AGY_BOT_STANDALONE_PORT).trim() !== ''
      ? Number(process.env.AGY_BOT_STANDALONE_PORT)
      : null;

  const effectiveStandalonePort =
    opts.standalonePort !== undefined
      ? Number(opts.standalonePort)
      : envStandalonePort !== null
        ? envStandalonePort
        : runtimeConfig.standalonePort !== null
          ? runtimeConfig.standalonePort
          : 8790;

  let primaryRequestedPort;
  let secondaryRequestedPort = 0;

  if (opts.port !== undefined) {
    primaryRequestedPort = Number(opts.port);
    if (opts.standalonePort !== undefined) {
      secondaryRequestedPort = Number(opts.standalonePort) || 0;
    }
  } else if (envSidecarPort !== null && !Number.isNaN(envSidecarPort)) {
    primaryRequestedPort = envSidecarPort;
    if (opts.standalonePort !== undefined) {
      secondaryRequestedPort = Number(opts.standalonePort) || 0;
    } else if (!Number.isNaN(effectiveStandalonePort) && effectiveStandalonePort > 0 && effectiveStandalonePort !== primaryRequestedPort) {
      secondaryRequestedPort = effectiveStandalonePort;
    }
  } else {
    primaryRequestedPort = !Number.isNaN(effectiveStandalonePort) && effectiveStandalonePort > 0 ? effectiveStandalonePort : 8790;
    secondaryRequestedPort = 0;
  }

  const db = createDatabase(dataDir);
  const sseHub = createSseHub({
    maxClientsPerPort: opts.maxSseClientsPerPort ?? 2,
    replayBufferSize: opts.sseReplayBufferSize,
  });
  const pairingRateLimiter = createRateLimiter({
    windowMs: opts.pairingRateWindowMs ?? 60_000,
    maxAttempts: opts.pairingRateMaxAttempts ?? 10,
  });
  const tokenLastTouchMap = new Map();
  const TOKEN_TOUCH_THROTTLE_MS = 60_000;
  const recentClientMessages = new Map();
  const CLIENT_MSG_TTL_MS = 60_000;

  function touchTokenThrottled(tokenId) {
    if (!tokenId) return;
    const now = Date.now();
    const prev = tokenLastTouchMap.get(tokenId) || 0;
    if (now - prev >= TOKEN_TOUCH_THROTTLE_MS) {
      tokenLastTouchMap.set(tokenId, now);
      try {
        db.touchClientToken(tokenId, new Date(now).toISOString());
      } catch {
        // best effort
      }
    }
  }

  function getAuthSettings() {
    const stored = db.getSetting('auth_settings', null);
    const mode = normalizeAuthMode(stored?.mode);
    return { mode };
  }

  function pruneRecentClientMessages(now = Date.now()) {
    for (const [k, entry] of recentClientMessages.entries()) {
      if (now - entry.at > CLIENT_MSG_TTL_MS) {
        recentClientMessages.delete(k);
      }
    }
    while (recentClientMessages.size > 200) {
      const oldestKey = recentClientMessages.keys().next().value;
      if (oldestKey === undefined) break;
      recentClientMessages.delete(oldestKey);
    }
  }

  function getLocalLlmConfig() {
    const stored = db.getSetting('local_llm', null);
    return resolveLocalConfig(stored);
  }

  function getModelProviders() {
    const stored = db.getSetting('model_providers', null);
    if (Array.isArray(stored) && stored.length > 0) {
      return stored.map((p, idx) => normalizeModelProvider(p, idx));
    }
    const legacy = getLocalLlmConfig();
    const presetMeta = LOCAL_LLM_PRESETS[legacy.preset] || LOCAL_LLM_PRESETS.omlx;
    return [
      normalizeModelProvider(
        {
          id: 'default',
          name: presetMeta.label,
          preset: legacy.preset,
          baseUrl: legacy.baseUrl,
          apiKey: legacy.apiKey,
          enabled: true,
          manualModels: [],
        },
        0
      ),
    ];
  }

  function saveModelProviders(list) {
    const normalized = (Array.isArray(list) ? list : [])
      .map((p, idx) => normalizeModelProvider(p, idx))
      .slice(0, 24);
    db.setSetting('model_providers', normalized);
    const primary = normalized.find((p) => p.id === 'default') || normalized[0];
    if (primary) {
      db.setSetting('local_llm', {
        preset: primary.preset,
        baseUrl: primary.baseUrl,
        apiKey: primary.apiKey,
      });
    }
    return normalized;
  }

  function serializeProvider(p) {
    const hasApiKey = Boolean(p.apiKey);
    return {
      id: p.id,
      name: p.name,
      preset: p.preset,
      baseUrl: p.baseUrl,
      hasApiKey,
      apiKeyMasked: hasApiKey ? maskApiKey(p.apiKey) : '',
      enabled: p.enabled !== false,
      manualModels: Array.isArray(p.manualModels) ? p.manualModels : [],
    };
  }

  function validateHttpBaseUrl(rawUrl) {
    const candidate = normalizeLocalBaseUrl(rawUrl);
    let parsed;
    try {
      parsed = new URL(candidate);
    } catch {
      return { ok: false, error: 'Invalid baseUrl format' };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { ok: false, error: 'baseUrl must use http:// or https://' };
    }
    return { ok: true, baseUrl: candidate };
  }

  function getAcpProxyConfig() {
    try {
      return normalizeAcpProxyConfig(db.getSetting('acp_proxy', null));
    } catch {
      return normalizeAcpProxyConfig(null);
    }
  }

  function getNotificationSettings() {
    try {
      return normalizeNotificationSettings(db.getSetting('notification_settings', null));
    } catch {
      return normalizeNotificationSettings(null);
    }
  }

  let closed = false;
  let acpClient = null;

  function getOrCreateAcpClient() {
    if (closed) {
      throw new Error('Server is closed');
    }
    if (!acpClient) {
      acpClient = createAcpClient({
        runtimeConfig,
        getProxyConfig: () => getAcpProxyConfig(),
      });
    }
    return acpClient;
  }

  async function resetAcpClient() {
    if (!acpClient) return;
    const current = acpClient;
    acpClient = null;
    await current.close();
  }

  const acpEngine = {
    isAvailable: () => isAcpAvailable(process.env, runtimeConfig),
    resolveBinary: () => resolveAcpBinary(process.env, process.platform, runtimeConfig),
    getAvailableModels: () => (acpClient ? acpClient.getAvailableModels() : []),
    getSessionContextUsage: (sessionId) => (acpClient ? acpClient.getSessionContextUsage(sessionId) : null),
    getConnectionState: () => {
      if (acpClient) {
        return acpClient.getConnectionState();
      }
      const poolDefaults = resolveAcpWarmPoolConfig({}, process.env);
      return {
        connected: false,
        pid: null,
        respawnCount: 0,
        lastExitReason: null,
        lastExitAt: null,
        loadedSessionsCount: 0,
        maxWarmSessions: poolDefaults.maxWarmSessions,
        sessionIdleTtlMs: poolDefaults.sessionIdleTtlMs,
        evictedLruCount: 0,
        evictedIdleCount: 0,
      };
    },
    runTurn: (turnOpts) => getOrCreateAcpClient().runTurn(turnOpts),
    close: resetAcpClient,
  };

  function serializeLocalSettings(cfg) {
    const hasApiKey = Boolean(cfg.apiKey);
    return {
      preset: cfg.preset,
      baseUrl: cfg.baseUrl,
      hasApiKey,
      apiKeyMasked: hasApiKey ? maskApiKey(cfg.apiKey) : '',
      presets: Object.values(LOCAL_LLM_PRESETS),
    };
  }

  const orchestrator = createOrchestrator({
    db,
    dataDir,
    sseHub,
    getLocalConfig: getLocalLlmConfig,
    getModelProviders,
    mockEngine,
    acpEngine,
  });

  const jobScheduler = createJobScheduler({
    db,
    sseHub,
    getAcpProxyConfig,
    getModelProviders,
    getLocalLlmConfig,
    runtimeConfig,
    mockEngine,
    maxSleepMs: opts.jobMaxSleepMs ?? 15 * 60_000,
    autoStart: opts.enableScheduler !== false,
  });

  function resolveCloudEngineKind() {
    return acpEngine.isAvailable() ? 'acp' : 'none';
  }

  function enrichEntity(entity, { localModelsList = null, recentMessages = null } = {}) {
    if (!entity || entity.kind === 'group') return entity;
    const list =
      recentMessages ??
      (entity.engine === 'local' ? db.getMessages(entity.id, { limit: 20 }) : []);
    const lastMsgUsage = list.length
      ? [...list].reverse().find((m) => m?.meta?.reasoning?.usage)?.meta?.reasoning?.usage || null
      : null;
    return {
      ...entity,
      contextUsage: computeEntityContextUsage(entity, {
        liveAcpUsage: acpEngine.getSessionContextUsage(entity.agyConversationId),
        localModels: localModelsList || [],
        lastMessageUsage: lastMsgUsage,
        recentMessages: list,
      }),
    };
  }

  let primaryPort = 0;
  let secondaryPort = 0;

  function getStandaloneUrl() {
    if (secondaryPort > 0) {
      return `http://${host}:${secondaryPort}/`;
    }
    if (primaryPort > 0) {
      return `http://${host}:${primaryPort}/`;
    }
    return null;
  }

  function isHostOnlyApiRoute(pathname) {
    return (
      pathname === '/api/settings/auth' ||
      pathname === '/api/pairing/info' ||
      pathname === '/api/pairing/codes' ||
      pathname === '/api/auth/tokens' ||
      /^\/api\/auth\/tokens\/[^/]+$/.test(pathname)
    );
  }

  function isPublicRemoteApiRoute(method, pathname) {
    if (method === 'GET' && (pathname === '/api/health' || pathname === '/api/auth/status')) return true;
    if (
      method === 'POST' &&
      (pathname === '/api/pairing/exchange' || pathname === '/api/auth/session' || pathname === '/api/auth/logout')
    ) {
      return true;
    }
    return false;
  }

  async function handleRequest(req, res) {
    if (closed) {
      sendJson(res, 503, { error: 'Server is shutting down' });
      return;
    }
    const method = (req.method || 'GET').toUpperCase();
    const reqInfo = classifyRequest(req, allowedHosts);
    if (!reqInfo.isAllowedHost) {
      sendJson(res, 403, { error: 'Forbidden non-loopback Host header', code: 'FORBIDDEN_HOST' });
      return;
    }

    let parsedUrl;
    try {
      parsedUrl = new URL(req.url || '/', `http://${reqInfo.hostHeader || '127.0.0.1'}`);
    } catch {
      sendJson(res, 400, { error: 'Invalid request URL' });
      return;
    }
    const pathname = parsedUrl.pathname;
    const authSettings = getAuthSettings();
    const authMode = authSettings.mode;
    const cred = extractAuthCredential(req);

    let authContext = { authenticated: false, via: null, device: null };
    let staleCookie = false;

    if (pathname.startsWith('/api/')) {
      if (!isAllowedOrigin(req.headers.origin, reqInfo.parsedHost || reqInfo.hostHeader)) {
        sendJson(res, 403, { error: 'Forbidden cross-origin request', code: 'FORBIDDEN_ORIGIN' });
        return;
      }

      if (cred.via === 'header') {
        if (cred.malformed || !cred.token) {
          sendJson(
            res,
            401,
            { error: 'Invalid Authorization header', code: 'INVALID_TOKEN' },
            { 'WWW-Authenticate': 'Bearer realm="agy-bot"' }
          );
          return;
        }
        const matched = db.findActiveTokenByHash(sha256Hex(cred.token));
        if (!matched) {
          sendJson(
            res,
            401,
            { error: 'Invalid or revoked token', code: 'INVALID_TOKEN' },
            { 'WWW-Authenticate': 'Bearer realm="agy-bot"' }
          );
          return;
        }
        authContext = { authenticated: true, via: 'header', device: matched };
        touchTokenThrottled(matched.id);
      } else if (cred.via === 'cookie') {
        const matched = db.findActiveTokenByHash(sha256Hex(cred.token));
        if (matched) {
          authContext = { authenticated: true, via: 'cookie', device: matched };
          touchTokenThrottled(matched.id);
        } else {
          staleCookie = true;
        }
      }

      if (isHostOnlyApiRoute(pathname)) {
        if (!reqInfo.isDirectLocalHost) {
          sendJson(res, 403, { error: 'Host-local access required', code: 'HOST_ONLY' });
          return;
        }
      } else if (
        !reqInfo.isDirectLocalHost &&
        authMode === 'remote_required' &&
        !authContext.authenticated &&
        !isPublicRemoteApiRoute(method, pathname)
      ) {
        const extraHeaders = { 'WWW-Authenticate': 'Bearer realm="agy-bot"' };
        if (staleCookie) {
          extraHeaders['Set-Cookie'] = formatClearSessionCookie({ secure: reqInfo.isHttps });
        }
        sendJson(
          res,
          401,
          { error: 'Authentication required', code: 'AUTH_REQUIRED', authMode },
          extraHeaders
        );
        return;
      }
    }

    if (method === 'GET' || method === 'HEAD') {
      const staticEntry = STATIC_ROUTES.get(pathname);
      if (staticEntry) {
        try {
          const buf = await fs.readFile(staticEntry.file);
          res.writeHead(200, {
            'Content-Type': staticEntry.type,
            'Cache-Control': 'no-store',
            'Content-Length': buf.length,
          });
          if (method === 'HEAD') {
            res.end();
          } else {
            res.end(buf);
          }
        } catch {
          sendJson(res, 404, { error: 'Static asset not found' });
        }
        return;
      }
    }

    try {
      // GET/HEAD /api/media?path=<absPath>
      if ((method === 'GET' || method === 'HEAD') && pathname === '/api/media') {
        const rawQueryPath = String(parsedUrl.searchParams.get('path') || '').trim();
        const media = await resolveAuthorizedMediaFile(rawQueryPath, {
          extraRoots: [dataDir, ...extraMediaRoots],
          includeDefaults: includeDefaultMediaRoots,
          uploadsFallbackDir: UPLOADS_DIR,
        });
        if (!media.ok) {
          sendJson(res, media.status, { error: media.error });
          return;
        }

        const buf = await fs.readFile(media.resolvedPath);
        res.writeHead(200, {
          'Content-Type': media.mimeType,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': MEDIA_CSP_HEADER,
          'Content-Length': buf.length,
        });
        if (method === 'HEAD') {
          res.end();
        } else {
          res.end(buf);
        }
        return;
      }

      // GET/HEAD /api/avatars/:filename
      const avatarServeMatch = pathname.match(/^\/api\/avatars\/([^/]+)$/);
      if ((method === 'GET' || method === 'HEAD') && avatarServeMatch) {
        const filename = decodeParam(avatarServeMatch[1]);
        if (!filename || !/^[a-zA-Z0-9._-]+$/.test(filename) || filename.includes('..')) {
          sendJson(res, 400, { error: 'Invalid avatar filename' });
          return;
        }
        const ext = path.extname(filename).toLowerCase();
        const mimeType = AVATAR_EXT_MIME.get(ext);
        if (!mimeType) {
          sendJson(res, 403, { error: 'Only allowed avatar extensions may be served' });
          return;
        }
        let avatarsRealRoot;
        let resolvedAvatar;
        try {
          avatarsRealRoot = await fs.realpath(AVATARS_DIR);
          resolvedAvatar = await fs.realpath(path.join(AVATARS_DIR, filename));
        } catch {
          sendJson(res, 404, { error: 'Avatar not found' });
          return;
        }
        if (!isPathWithinRoot(resolvedAvatar, avatarsRealRoot)) {
          sendJson(res, 403, { error: 'Access to requested avatar path is forbidden' });
          return;
        }
        const buf = await fs.readFile(resolvedAvatar);
        res.writeHead(200, {
          'Content-Type': mimeType,
          'Cache-Control': 'public, max-age=31536000, immutable',
          'X-Content-Type-Options': 'nosniff',
          'Content-Length': buf.length,
        });
        if (method === 'HEAD') {
          res.end();
        } else {
          res.end(buf);
        }
        return;
      }

      // GET /api/health
      if (method === 'GET' && pathname === '/api/health') {
        const authRequired = !reqInfo.isDirectLocalHost && authMode === 'remote_required';
        if (authRequired && !authContext.authenticated) {
          sendJson(res, 200, {
            ok: true,
            version: appVersion,
            buildCommit: appCommit,
            builtAt: appBuiltAt,
            protocolVersion: PROTOCOL_VERSION,
            serverInstanceId: sseHub.getServerInstanceId(),
            authMode,
            authRequired: true,
            authenticated: false,
            isLocalHost: false,
            capabilities: SERVER_CAPABILITIES,
          });
          return;
        }

        const cloudEngine = resolveCloudEngineKind();
        const localCfg = getLocalLlmConfig();
        const acpProxy = await resolveEffectiveAcpProxy(getAcpProxyConfig());
        sendJson(res, 200, {
          ok: true,
          version: appVersion,
          buildCommit: appCommit,
          builtAt: appBuiltAt,
          protocolVersion: PROTOCOL_VERSION,
          serverInstanceId: sseHub.getServerInstanceId(),
          capabilities: SERVER_CAPABILITIES,
          authMode,
          authRequired,
          authenticated: authContext.authenticated,
          isLocalHost: reqInfo.isDirectLocalHost,
          pid: process.pid,
          startedAt,
          cloudEngine,
          acpAvailable: acpEngine.isAvailable(),
          acpBin: acpEngine.resolveBinary() || null,
          acpProxy,
          acpConnection: acpEngine.getConnectionState(),
          localWebSearchAvailable: isLocalWebSearchAvailable(),
          localSettings: serializeLocalSettings(localCfg),
          mockEngine,
          port: primaryPort,
          standalonePort: secondaryPort || null,
          standaloneUrl: getStandaloneUrl(),
          sseClients: sseHub.clientCount(),
          uiTheme: db.getSetting('ui_theme', 'dark'),
          notificationSettings: getNotificationSettings(),
          activeRunsCount: orchestrator.getActiveRuns().length,
          pendingPermissionsCount: orchestrator.getPendingPermissions().length,
        });
        return;
      }

      // GET /api/auth/status
      if (method === 'GET' && pathname === '/api/auth/status') {
        const extraHeaders = staleCookie
          ? { 'Set-Cookie': formatClearSessionCookie({ secure: reqInfo.isHttps }) }
          : {};
        sendJson(
          res,
          200,
          {
            authMode,
            authRequired: !reqInfo.isDirectLocalHost && authMode === 'remote_required',
            isLocalHost: reqInfo.isDirectLocalHost,
            authenticated: authContext.authenticated,
            via: authContext.via,
            device: authContext.device,
          },
          extraHeaders
        );
        return;
      }

      // GET /api/settings/auth & PATCH /api/settings/auth (Host-only)
      if (pathname === '/api/settings/auth') {
        if (method === 'GET') {
          sendJson(res, 200, getAuthSettings());
          return;
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const modeRaw = String(body?.mode || '').trim().toLowerCase();
          if (!VALID_AUTH_MODES.has(modeRaw)) {
            sendJson(res, 400, { error: "mode must be 'remote_optional' or 'remote_required'" });
            return;
          }
          const next = { mode: modeRaw };
          db.setSetting('auth_settings', next);
          sseHub.broadcast('auth_settings_updated', next);
          sendJson(res, 200, next);
          return;
        }
      }

      // GET /api/pairing/info (Host-only)
      if (method === 'GET' && pathname === '/api/pairing/info') {
        const targetPort = secondaryPort || primaryPort || 8790;
        const info = await detectPairingInfo({
          targetPort,
          standaloneUrl: getStandaloneUrl(),
          execFileImpl: opts.execFileImpl,
        });
        sendJson(res, 200, {
          ...info,
          authMode,
          protocolVersion: PROTOCOL_VERSION,
          version: appVersion,
        });
        return;
      }

      // POST /api/pairing/codes (Host-only)
      if (method === 'POST' && pathname === '/api/pairing/codes') {
        const body = await readJsonBody(req);
        const targetPort = secondaryPort || primaryPort || 8790;
        let baseUrl = normalizeBaseUrl(body?.url);
        let hostName = String(body?.hostName || '').trim().slice(0, 64);

        if (!baseUrl || !hostName) {
          const detected = await detectPairingInfo({
            targetPort,
            standaloneUrl: getStandaloneUrl(),
            execFileImpl: opts.execFileImpl,
          });
          if (!baseUrl) baseUrl = detected.recommendedUrl;
          if (!hostName) hostName = detected.hostName;
        }
        if (!baseUrl) {
          sendJson(res, 400, { error: 'Valid http:// or https:// pairing URL is required' });
          return;
        }

        const rawTtl = Number(body?.ttlSeconds);
        const ttlSeconds = Number.isFinite(rawTtl)
          ? Math.max(MIN_PAIRING_TTL_SECONDS, Math.min(MAX_PAIRING_TTL_SECONDS, Math.floor(rawTtl)))
          : DEFAULT_PAIRING_TTL_SECONDS;
        const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
        const generated = generatePairingCode();
        const created = db.createPairingCode({
          codeHash: generated.hash,
          label: String(body?.label || '').trim().slice(0, 80),
          expiresAt,
        });
        const uri = buildPairingUri({ baseUrl, code: generated.code, hostName });
        const qrSvg = renderQrSvg(uri, { ecLevel: 'M', margin: 4 });

        sendJson(res, 201, {
          ok: true,
          id: created.id,
          code: generated.code,
          uri,
          qrSvg,
          url: baseUrl,
          hostName,
          expiresAt,
          ttlSeconds,
        });
        return;
      }

      // POST /api/pairing/exchange (Remote-accessible, rate-limited)
      if (method === 'POST' && pathname === '/api/pairing/exchange') {
        const limitCheck = pairingRateLimiter.check(reqInfo.clientIpKey);
        if (!limitCheck.allowed) {
          sendJson(
            res,
            429,
            { error: 'Too many pairing attempts. Please try again later.', code: 'RATE_LIMITED' },
            { 'Retry-After': String(limitCheck.retryAfterSec) }
          );
          return;
        }

        const body = await readJsonBody(req);
        const normalized = normalizePairingCode(body?.code);
        if (normalized.length < 8) {
          pairingRateLimiter.recordFailure(reqInfo.clientIpKey);
          sendJson(res, 400, { error: 'Invalid pairing code format', code: 'INVALID_CODE' });
          return;
        }

        const issued = generateClientToken();
        const deviceName = String(body?.deviceName || body?.name || 'Paired Device').trim().slice(0, 80) || 'Paired Device';
        const platform = String(body?.platform || 'unknown').trim().toLowerCase().slice(0, 32) || 'unknown';
        const exchanged = db.exchangePairingCode({
          codeHash: sha256Hex(normalized),
          deviceName,
          platform,
          tokenHash: issued.hash,
          tokenPrefix: issued.prefix,
        });

        if (!exchanged.ok) {
          pairingRateLimiter.recordFailure(reqInfo.clientIpKey);
          const status = exchanged.reason === 'expired' ? 410 : exchanged.reason === 'consumed' ? 409 : 401;
          const code =
            exchanged.reason === 'expired'
              ? 'CODE_EXPIRED'
              : exchanged.reason === 'consumed'
                ? 'CODE_CONSUMED'
                : 'INVALID_CODE';
          sendJson(res, status, { error: `Pairing code is ${exchanged.reason}`, code });
          return;
        }

        pairingRateLimiter.reset(reqInfo.clientIpKey);
        sseHub.broadcast('auth_tokens_updated', { reason: 'paired', deviceId: exchanged.device.id });
        sendJson(res, 201, {
          ok: true,
          token: issued.token,
          device: exchanged.device,
          server: {
            version: appVersion,
            protocolVersion: PROTOCOL_VERSION,
            serverInstanceId: sseHub.getServerInstanceId(),
            capabilities: SERVER_CAPABILITIES,
          },
        });
        return;
      }

      // POST /api/auth/session (Web/PWA cookie unlock via token or one-time pairing code)
      if (method === 'POST' && pathname === '/api/auth/session') {
        const limitCheck = pairingRateLimiter.check(reqInfo.clientIpKey);
        if (!limitCheck.allowed) {
          sendJson(
            res,
            429,
            { error: 'Too many authentication attempts. Please try again later.', code: 'RATE_LIMITED' },
            { 'Retry-After': String(limitCheck.retryAfterSec) }
          );
          return;
        }

        const body = await readJsonBody(req);
        const rawCode = String(body?.code || '').trim();
        const rawToken = String(body?.token || '').trim();

        let sessionToken = '';
        let device = null;

        if (rawCode) {
          const normalized = normalizePairingCode(rawCode);
          if (normalized.length < 8) {
            pairingRateLimiter.recordFailure(reqInfo.clientIpKey);
            sendJson(res, 400, { error: 'Invalid pairing code format', code: 'INVALID_CODE' });
            return;
          }
          const issued = generateClientToken();
          const deviceName = String(body?.deviceName || 'Web / PWA Browser').trim().slice(0, 80) || 'Web / PWA Browser';
          const platform = String(body?.platform || 'web').trim().toLowerCase().slice(0, 32) || 'web';
          const exchanged = db.exchangePairingCode({
            codeHash: sha256Hex(normalized),
            deviceName,
            platform,
            tokenHash: issued.hash,
            tokenPrefix: issued.prefix,
          });
          if (!exchanged.ok) {
            pairingRateLimiter.recordFailure(reqInfo.clientIpKey);
            const status = exchanged.reason === 'expired' ? 410 : exchanged.reason === 'consumed' ? 409 : 401;
            sendJson(res, status, {
              error: `Pairing code is ${exchanged.reason}`,
              code: exchanged.reason === 'expired' ? 'CODE_EXPIRED' : exchanged.reason === 'consumed' ? 'CODE_CONSUMED' : 'INVALID_CODE',
            });
            return;
          }
          sessionToken = issued.token;
          device = exchanged.device;
          sseHub.broadcast('auth_tokens_updated', { reason: 'paired', deviceId: device.id });
        } else if (rawToken) {
          const matched = db.findActiveTokenByHash(sha256Hex(rawToken));
          if (!matched) {
            pairingRateLimiter.recordFailure(reqInfo.clientIpKey);
            sendJson(res, 401, { error: 'Invalid or revoked token', code: 'INVALID_TOKEN' });
            return;
          }
          sessionToken = rawToken;
          device = matched;
          touchTokenThrottled(matched.id);
        } else {
          sendJson(res, 400, { error: 'Either code or token is required' });
          return;
        }

        pairingRateLimiter.reset(reqInfo.clientIpKey);
        sendJson(
          res,
          200,
          { ok: true, device, authMode },
          { 'Set-Cookie': formatSessionCookie(sessionToken, { secure: reqInfo.isHttps }) }
        );
        return;
      }

      // POST /api/auth/logout
      if (method === 'POST' && pathname === '/api/auth/logout') {
        const body = await readJsonBody(req).catch(() => ({}));
        if (body?.revoke === true && authContext.authenticated && authContext.via === 'cookie' && authContext.device?.id) {
          db.revokeClientToken(authContext.device.id);
          sseHub.disconnectByTokenId(authContext.device.id);
          sseHub.broadcast('auth_tokens_updated', { reason: 'revoked', deviceId: authContext.device.id });
        }
        sendJson(
          res,
          200,
          { ok: true },
          { 'Set-Cookie': formatClearSessionCookie({ secure: reqInfo.isHttps }) }
        );
        return;
      }

      // GET /api/auth/tokens & POST /api/auth/tokens (Host-only)
      if (pathname === '/api/auth/tokens') {
        if (method === 'GET') {
          sendJson(res, 200, { tokens: db.listClientTokens() });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const name = String(body?.name || '').trim().slice(0, 80);
          if (!name) {
            sendJson(res, 400, { error: 'Token name is required' });
            return;
          }
          const platform = String(body?.platform || 'cli').trim().toLowerCase().slice(0, 32) || 'cli';
          const issued = generateClientToken();
          const device = db.createClientToken({
            name,
            platform,
            tokenHash: issued.hash,
            tokenPrefix: issued.prefix,
          });
          sseHub.broadcast('auth_tokens_updated', { reason: 'created', deviceId: device.id });
          sendJson(res, 201, { ok: true, token: issued.token, device });
          return;
        }
      }

      // DELETE /api/auth/tokens/:id (Host-only)
      const tokenDeleteMatch = pathname.match(/^\/api\/auth\/tokens\/([^/]+)$/);
      if (method === 'DELETE' && tokenDeleteMatch) {
        const tokenId = decodeParam(tokenDeleteMatch[1]);
        const revoked = db.revokeClientToken(tokenId);
        if (!revoked) {
          sendJson(res, 404, { error: 'Token not found or already revoked' });
          return;
        }
        const disconnectedSse = sseHub.disconnectByTokenId(revoked.id);
        sseHub.broadcast('auth_tokens_updated', { reason: 'revoked', deviceId: revoked.id });
        sendJson(res, 200, { ok: true, device: revoked, disconnectedSse });
        return;
      }

      // POST /api/system/restart
      if (method === 'POST' && pathname === '/api/system/restart') {
        sendJson(res, 202, {
          ok: true,
          restarting: true,
          pid: process.pid,
          startedAt,
        });
        if (onRestart) {
          setImmediate(() => onRestart());
        } else {
          setTimeout(async () => {
            try {
              await close();
            } finally {
              process.exit(0);
            }
          }, 120);
        }
        return;
      }

      // GET /api/settings/local-llm & PATCH /api/settings/local-llm
      if (pathname === '/api/settings/local-llm') {
        if (method === 'GET') {
          const cfg = getLocalLlmConfig();
          sendJson(res, 200, serializeLocalSettings(cfg));
          return;
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const current = getLocalLlmConfig();
          const nextPresetRaw = String(body.preset ?? current.preset).trim().toLowerCase();
          const preset = Object.prototype.hasOwnProperty.call(LOCAL_LLM_PRESETS, nextPresetRaw)
            ? nextPresetRaw
            : 'custom';

          let nextBaseUrl = current.baseUrl;
          if (body.baseUrl !== undefined && String(body.baseUrl).trim()) {
            const candidate = normalizeLocalBaseUrl(body.baseUrl);
            let parsed;
            try {
              parsed = new URL(candidate);
            } catch {
              sendJson(res, 400, { error: 'Invalid baseUrl format' });
              return;
            }
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
              sendJson(res, 400, { error: 'baseUrl must use http:// or https://' });
              return;
            }
            nextBaseUrl = candidate;
          } else if (body.preset && LOCAL_LLM_PRESETS[preset] && body.baseUrl === undefined) {
            nextBaseUrl = LOCAL_LLM_PRESETS[preset].defaultUrl;
          }

          let nextApiKey = current.apiKey;
          if (body.clearApiKey === true) {
            nextApiKey = '';
          } else if (typeof body.apiKey === 'string') {
            const trimmed = body.apiKey.trim();
            if (trimmed !== maskApiKey(current.apiKey)) {
              nextApiKey = trimmed;
            }
          }

          db.setSetting('local_llm', {
            preset,
            baseUrl: nextBaseUrl,
            apiKey: nextApiKey,
          });
          // Sync with default model provider group
          const existingProviders = getModelProviders();
          const defIdx = existingProviders.findIndex((p) => p.id === 'default');
          const presetMeta = LOCAL_LLM_PRESETS[preset] || LOCAL_LLM_PRESETS.custom;
          if (defIdx >= 0) {
            existingProviders[defIdx] = normalizeModelProvider(
              {
                ...existingProviders[defIdx],
                preset,
                baseUrl: nextBaseUrl,
                apiKey: nextApiKey,
              },
              0
            );
          } else {
            existingProviders.unshift(
              normalizeModelProvider(
                {
                  id: 'default',
                  name: presetMeta.label,
                  preset,
                  baseUrl: nextBaseUrl,
                  apiKey: nextApiKey,
                  enabled: true,
                  manualModels: [],
                },
                0
              )
            );
          }
          const savedProviders = saveModelProviders(existingProviders);

          const updatedCfg = getLocalLlmConfig();
          const localModels = await listAllProvidersModels(savedProviders, { timeoutMs: 4500 });
          const payload = {
            ...serializeLocalSettings(updatedCfg),
            localLlm: localModels,
            providers: savedProviders.map(serializeProvider),
          };
          sseHub.broadcast('local_settings_updated', payload);
          sseHub.broadcast('model_providers_updated', {
            providers: savedProviders.map(serializeProvider),
            localLlm: localModels,
          });
          sendJson(res, 200, payload);
          return;
        }
      }

      // GET /api/settings/providers & POST /api/settings/providers (Custom OpenAI-Compatible Model Groups)
      if (pathname === '/api/settings/providers') {
        if (method === 'GET') {
          const providers = getModelProviders();
          const localLlm = await listAllProvidersModels(providers, { timeoutMs: 4500 });
          sendJson(res, 200, {
            providers: providers.map(serializeProvider),
            presets: Object.values(LOCAL_LLM_PRESETS),
            localLlm,
          });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          const presetRaw = String(body.preset || 'custom').trim().toLowerCase();
          const preset = Object.prototype.hasOwnProperty.call(LOCAL_LLM_PRESETS, presetRaw)
            ? presetRaw
            : 'custom';
          const presetMeta = LOCAL_LLM_PRESETS[preset];
          const urlCheck = validateHttpBaseUrl(body.baseUrl || presetMeta.defaultUrl);
          if (!urlCheck.ok) {
            sendJson(res, 400, { error: urlCheck.error });
            return;
          }
          const name = String(body.name || '').trim().slice(0, 64) || presetMeta.label;
          const id = `prov_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
          const newProvider = normalizeModelProvider({
            id,
            name,
            preset,
            baseUrl: urlCheck.baseUrl,
            apiKey: typeof body.apiKey === 'string' ? body.apiKey.trim() : '',
            enabled: body.enabled !== false,
            manualModels: normalizeManualModels(body.manualModels),
          });
          const saved = saveModelProviders([...getModelProviders(), newProvider]);
          const localLlm = await listAllProvidersModels(saved, { timeoutMs: 4500 });
          const probe = localLlm.providers.find((r) => r.providerId === newProvider.id) || null;
          const serialized = saved.map(serializeProvider);
          sseHub.broadcast('model_providers_updated', { providers: serialized, localLlm });
          sendJson(res, 201, {
            ok: true,
            provider: serializeProvider(newProvider),
            probe,
            providers: serialized,
            localLlm,
          });
          return;
        }
      }

      // POST /api/settings/providers/:id/test
      const providerTestMatch = pathname.match(/^\/api\/settings\/providers\/([^/]+)\/test$/);
      if (method === 'POST' && providerTestMatch) {
        const provId = decodeParam(providerTestMatch[1]);
        const target = getModelProviders().find((p) => p.id === provId);
        if (!target) {
          sendJson(res, 404, { error: 'Model provider not found' });
          return;
        }
        const t0 = Date.now();
        const probe = await listProviderModels(target, { timeoutMs: 4500 });
        sendJson(res, 200, { ...probe, latencyMs: Date.now() - t0 });
        return;
      }

      // PATCH /api/settings/providers/:id & DELETE /api/settings/providers/:id
      const providerItemMatch = pathname.match(/^\/api\/settings\/providers\/([^/]+)$/);
      if (providerItemMatch) {
        const provId = decodeParam(providerItemMatch[1]);
        const list = getModelProviders();
        const idx = list.findIndex((p) => p.id === provId);
        if (idx < 0) {
          sendJson(res, 404, { error: 'Model provider not found' });
          return;
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const current = list[idx];
          const nextPresetRaw = String(body.preset ?? current.preset).trim().toLowerCase();
          const preset = Object.prototype.hasOwnProperty.call(LOCAL_LLM_PRESETS, nextPresetRaw)
            ? nextPresetRaw
            : 'custom';
          let nextBaseUrl = current.baseUrl;
          if (body.baseUrl !== undefined && String(body.baseUrl).trim()) {
            const urlCheck = validateHttpBaseUrl(body.baseUrl);
            if (!urlCheck.ok) {
              sendJson(res, 400, { error: urlCheck.error });
              return;
            }
            nextBaseUrl = urlCheck.baseUrl;
          }
          let nextApiKey = current.apiKey;
          if (body.clearApiKey === true) {
            nextApiKey = '';
          } else if (typeof body.apiKey === 'string') {
            const trimmed = body.apiKey.trim();
            if (trimmed !== maskApiKey(current.apiKey)) {
              nextApiKey = trimmed;
            }
          }
          const nextName =
            body.name !== undefined
              ? String(body.name).trim().slice(0, 64) || current.name
              : current.name;
          const nextEnabled = body.enabled !== undefined ? Boolean(body.enabled) : current.enabled;
          const nextManual =
            body.manualModels !== undefined
              ? normalizeManualModels(body.manualModels)
              : current.manualModels;

          list[idx] = normalizeModelProvider(
            {
              ...current,
              name: nextName,
              preset,
              baseUrl: nextBaseUrl,
              apiKey: nextApiKey,
              enabled: nextEnabled,
              manualModels: nextManual,
            },
            idx
          );
          const saved = saveModelProviders(list);
          const localLlm = await listAllProvidersModels(saved, { timeoutMs: 4500 });
          const probe = localLlm.providers.find((r) => r.providerId === provId) || null;
          const serialized = saved.map(serializeProvider);
          sseHub.broadcast('model_providers_updated', { providers: serialized, localLlm });
          sendJson(res, 200, {
            ok: true,
            provider: serializeProvider(saved[idx]),
            probe,
            providers: serialized,
            localLlm,
          });
          return;
        }
        if (method === 'DELETE') {
          if (list.length <= 1) {
            sendJson(res, 400, { error: 'At least one model group must remain configured' });
            return;
          }
          list.splice(idx, 1);
          const saved = saveModelProviders(list);
          const localLlm = await listAllProvidersModels(saved, { timeoutMs: 4500 });
          const serialized = saved.map(serializeProvider);
          sseHub.broadcast('model_providers_updated', { providers: serialized, localLlm });
          sendJson(res, 200, { ok: true, deletedId: provId, providers: serialized, localLlm });
          return;
        }
      }

      // GET /api/settings/acp-proxy & PATCH /api/settings/acp-proxy
      if (pathname === '/api/settings/acp-proxy') {
        if (method === 'GET') {
          const payload = await resolveEffectiveAcpProxy(getAcpProxyConfig());
          sendJson(res, 200, payload);
          return;
        }

        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const current = getAcpProxyConfig();
          const modeRaw =
            body.mode !== undefined ? String(body.mode).trim().toLowerCase() : current.mode;
          if (!['auto', 'direct', 'custom'].includes(modeRaw)) {
            sendJson(res, 400, { error: "Proxy mode must be 'auto', 'direct', or 'custom'" });
            return;
          }
          let nextCustomUrl = current.customUrl;
          if (body.customUrl !== undefined || body.url !== undefined) {
            const rawUrl = body.customUrl !== undefined ? body.customUrl : body.url;
            try {
              nextCustomUrl = validateProxyUrl(rawUrl, { allowEmpty: modeRaw !== 'custom' });
            } catch (err) {
              sendJson(res, 400, { error: err?.message || 'Invalid proxy URL' });
              return;
            }
          } else if (modeRaw === 'custom' && !nextCustomUrl) {
            sendJson(res, 400, { error: 'Proxy URL is required for custom mode' });
            return;
          }

          db.setSetting('acp_proxy', { mode: modeRaw, customUrl: nextCustomUrl });
          await acpEngine.close();
          const payload = await resolveEffectiveAcpProxy(getAcpProxyConfig());
          sseHub.broadcast('acp_proxy_updated', payload);
          sendJson(res, 200, payload);
          return;
        }
      }

      // POST /api/settings/lang
      if (method === 'POST' && pathname === '/api/settings/lang') {
        const body = await readJsonBody(req);
        const lang = body.lang === 'zh' ? 'zh' : 'en';
        db.setSetting('ui_lang', lang);
        sendJson(res, 200, { ok: true, lang });
        return;
      }

      // POST /api/settings/theme
      if (method === 'POST' && pathname === '/api/settings/theme') {
        const body = await readJsonBody(req);
        const theme = typeof body?.theme === 'string' ? body.theme.trim().toLowerCase() : '';
        if (theme !== 'dark' && theme !== 'light') {
          sendJson(res, 400, { error: "Theme must be 'dark' or 'light'" });
          return;
        }
        db.setSetting('ui_theme', theme);
        sseHub.broadcast('theme_updated', { theme });
        sendJson(res, 200, { ok: true, theme });
        return;
      }

      // GET /api/settings/notifications & PATCH /api/settings/notifications
      if (pathname === '/api/settings/notifications') {
        if (method === 'GET') {
          sendJson(res, 200, getNotificationSettings());
          return;
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          if (body.scope !== undefined) {
            const cleanScope = String(body.scope || '').trim().toLowerCase();
            if (!VALID_NOTIFICATION_SCOPES.has(cleanScope)) {
              sendJson(res, 400, { error: "scope must be 'background_or_other', 'always', or 'muted'" });
              return;
            }
          }
          const current = getNotificationSettings();
          const next = normalizeNotificationSettings({ ...current, ...(body || {}) });
          db.setSetting('notification_settings', next);
          sseHub.broadcast('notification_settings_updated', next);
          sendJson(res, 200, next);
          return;
        }
      }

      // GET /api/local/models (and alias /api/omlx/models)
      if (method === 'GET' && (pathname === '/api/local/models' || pathname === '/api/omlx/models')) {
        const localModels = await listAllProvidersModels(getModelProviders(), { timeoutMs: 4500 });
        sendJson(res, 200, localModels);
        return;
      }

      // GET /api/bootstrap
      if (method === 'GET' && pathname === '/api/bootstrap') {
        const rawMsgLimit = parsedUrl.searchParams.get('messagesLimit');
        let messagesLimit = 200;
        if (rawMsgLimit !== null && rawMsgLimit !== '') {
          const parsedLimit = Number(rawMsgLimit);
          if (!Number.isFinite(parsedLimit) || parsedLimit < 0) {
            sendJson(res, 400, { error: 'messagesLimit must be a non-negative integer' });
            return;
          }
          messagesLimit = Math.min(500, Math.floor(parsedLimit));
        }

        const rawEntities = db.listEntities();
        const messagesByThread = {};
        const threadMeta = {};
        for (const entity of rawEntities) {
          const list = messagesLimit === 0 ? [] : db.getMessages(entity.id, { limit: messagesLimit });
          messagesByThread[entity.id] = list;
          threadMeta[entity.id] = db.getThreadMeta(entity.id, list);
        }
        const localCfg = getLocalLlmConfig();
        const modelProviders = getModelProviders();
        const localLlm = await listAllProvidersModels(modelProviders, { timeoutMs: 3500 });
        const localModelsList = Array.isArray(localLlm?.models) ? localLlm.models : [];
        const entities = rawEntities.map((entity) =>
          enrichEntity(entity, {
            localModelsList,
            recentMessages: messagesByThread[entity.id] || [],
          })
        );
        const acpProxy = await resolveEffectiveAcpProxy(getAcpProxyConfig());
        const cloudEngine = resolveCloudEngineKind();
        sendJson(res, 200, {
          version: appVersion,
          protocolVersion: PROTOCOL_VERSION,
          serverInstanceId: sseHub.getServerInstanceId(),
          syncCursor: db.getSyncCursor(),
          entities,
          messagesByThread,
          threadMeta,
          auth: {
            mode: authMode,
            isLocalHost: reqInfo.isDirectLocalHost,
            authenticated: authContext.authenticated,
            via: authContext.via,
            device: authContext.device,
          },
          cloudEngine,
          acpAvailable: acpEngine.isAvailable(),
          acpBin: acpEngine.resolveBinary() || null,
          acpModels: acpEngine.getAvailableModels(),
          acpProxy,
          acpConnection: acpEngine.getConnectionState(),
          localWebSearchAvailable: isLocalWebSearchAvailable(),
          localToolsCatalog: {
            ...describeLocalToolsCatalog({ webSearchAvailable: isLocalWebSearchAvailable() }),
            unsupportedModelKeys: getModelsWithoutTools(),
          },
          localSettings: serializeLocalSettings(localCfg),
          modelProviders: modelProviders.map(serializeProvider),
          localLlm,
          omlx: localLlm,
          uiLang: db.getSetting('ui_lang', null),
          uiTheme: db.getSetting('ui_theme', 'dark'),
          notificationSettings: getNotificationSettings(),
          mockEngine,
          standaloneUrl: getStandaloneUrl(),
          activeRuns: orchestrator.getActiveRuns(),
          pendingPermissions: orchestrator.getPendingPermissions(),
          permissionGrants: db.listPermissionGrants(),
          scheduledJobs: db.listScheduledJobs(),
          scheduledJobRuns: db.listScheduledJobRuns({ limit: 30 }),
          scheduledJobApprovals: db.listScheduledJobApprovals({ status: 'pending', limit: 50 }),
        });
        return;
      }

      // GET /api/sync?since=<int>&limit=<1..500>
      if (method === 'GET' && pathname === '/api/sync') {
        const rawSince = parsedUrl.searchParams.get('since');
        let since = 0;
        if (rawSince !== null && rawSince !== '') {
          const parsedSince = Number(rawSince);
          if (!Number.isFinite(parsedSince) || parsedSince < 0) {
            sendJson(res, 400, { error: 'since must be a non-negative integer' });
            return;
          }
          since = Math.floor(parsedSince);
        }
        const rawLimit = parsedUrl.searchParams.get('limit');
        let limit = 200;
        if (rawLimit !== null && rawLimit !== '') {
          const parsedLimit = Number(rawLimit);
          if (!Number.isFinite(parsedLimit) || parsedLimit < 1) {
            sendJson(res, 400, { error: 'limit must be a positive integer' });
            return;
          }
          limit = Math.min(500, Math.floor(parsedLimit));
        }

        const delta = db.getSyncDelta({ since, limit });
        const enrichedEntities = (delta.entities || []).map((entity) => enrichEntity(entity));
        sendJson(res, 200, {
          serverInstanceId: sseHub.getServerInstanceId(),
          latestEventId: sseHub.getLatestEventId(),
          ...delta,
          entities: enrichedEntities,
          activeRuns: orchestrator.getActiveRuns(),
          pendingPermissions: orchestrator.getPendingPermissions(),
          permissionGrants: db.listPermissionGrants(),
          scheduledJobs: db.listScheduledJobs(),
          scheduledJobApprovals: db.listScheduledJobApprovals({ status: 'pending', limit: 50 }),
        });
        return;
      }

      // GET /api/events (SSE)
      if (method === 'GET' && pathname === '/api/events') {
        const clientId = String(parsedUrl.searchParams.get('clientId') || '').trim().slice(0, 64);
        const lastEventId = parsedUrl.searchParams.get('lastEventId') ?? req.headers['last-event-id'];
        const isStandaloneSocket =
          (secondaryPort > 0 && req.socket?.localPort === secondaryPort) ||
          (secondaryPort === 0 && envSidecarPort === null);
        const maxClients =
          opts.maxSseClientsPerPort !== undefined
            ? opts.maxSseClientsPerPort
            : isStandaloneSocket
              ? 8
              : 2;
        sseHub.addClient(req, res, {
          clientId,
          maxClients,
          lastEventId,
          tokenId: authContext.device?.id || null,
        });
        return;
      }

      // POST /api/groups
      if (method === 'POST' && pathname === '/api/groups') {
        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        if (!name) {
          sendJson(res, 400, { error: 'Group name is required' });
          return;
        }
        const members = Array.isArray(body.members) ? body.members : ['chief'];
        const time = nowHHMM();
        const created = db.createGroup({
          id: body.id ? String(body.id).trim() : undefined,
          name,
          subtitle: body.subtitle ? String(body.subtitle).trim() : undefined,
          members,
          lastTime: time,
        });
        sseHub.broadcast('bot_created', { bot: created, entity: created });
        sendJson(res, 201, { group: created, entity: created });
        return;
      }

      // GET /api/import/grok/prompt
      if (method === 'GET' && pathname === '/api/import/grok/prompt') {
        const defaultLang = db.getSetting('ui_lang', 'en') === 'zh' ? 'zh' : 'en';
        const reqLang = parsedUrl.searchParams.get('lang');
        const lang = reqLang === 'zh' || reqLang === 'en' ? reqLang : defaultLang;
        sendJson(res, 200, { ok: true, ...getGrokImportPrompt(lang) });
        return;
      }

      // POST /api/import/grok/preview
      if (method === 'POST' && pathname === '/api/import/grok/preview') {
        const body = await readJsonBody(req, MAX_GROK_IMPORT_BYTES);
        const defaultLang = db.getSetting('ui_lang', 'en') === 'zh' ? 'zh' : 'en';
        const lang = body.lang === 'zh' || body.lang === 'en' ? body.lang : defaultLang;
        const preview = parseGrokBotExport(body.rawText ?? body.text ?? '', {
          filename: body.filename ? String(body.filename) : '',
          existingEntities: db.listEntities(),
          defaultEngine: body.defaultEngine || 'acp',
          defaultModel: body.defaultModel || 'gemini-4-hydrogen-medium',
          lang,
        });
        sendJson(res, 200, { ok: true, ...preview });
        return;
      }

      // POST /api/import/grok/commit
      if (method === 'POST' && pathname === '/api/import/grok/commit') {
        const body = await readJsonBody(req, MAX_GROK_IMPORT_BYTES);
        const rawItems = Array.isArray(body.items) ? body.items : [];
        if (rawItems.length === 0) {
          sendJson(res, 400, { error: 'At least one bot item is required' });
          return;
        }
        if (rawItems.length > 30) {
          sendJson(res, 400, { error: 'Cannot import more than 30 bots in a single request' });
          return;
        }

        const lang = db.getSetting('ui_lang', 'en') === 'zh' ? 'zh' : 'en';
        const isZh = lang === 'zh';
        const created = [];
        const updated = [];
        const skipped = [];
        let totalRedactions = 0;

        const scrub = (value, maxLen = 32000) => {
          const resScrub = redactSecrets(String(value ?? '').trim());
          totalRedactions += resScrub.count;
          return resScrub.text.slice(0, maxLen);
        };

        const usedNamesLower = new Set(
          db
            .listEntities()
            .filter((e) => e && e.kind !== 'group')
            .map((e) => String(e.name || '').trim().toLowerCase())
        );

        const makeUniqueName = (baseName) => {
          if (!usedNamesLower.has(baseName.toLowerCase())) {
            usedNamesLower.add(baseName.toLowerCase());
            return baseName;
          }
          const suffix = isZh ? '（导入）' : ' (Imported)';
          let candidate = `${baseName}${suffix}`;
          let counter = 2;
          while (usedNamesLower.has(candidate.toLowerCase())) {
            candidate = `${baseName}${suffix} ${counter}`;
            counter += 1;
          }
          usedNamesLower.add(candidate.toLowerCase());
          return candidate;
        };

        for (const item of rawItems) {
          if (!item || item.selected === false || item.conflictAction === 'skip') {
            skipped.push({
              tempId: item?.tempId || null,
              name: String(item?.name || '').trim(),
              reason: item?.conflictAction === 'skip' ? 'conflict_skip' : 'unselected',
            });
            continue;
          }

          const rawName = scrub(item.name || '', 80);
          if (!rawName) {
            skipped.push({
              tempId: item?.tempId || null,
              name: '',
              reason: 'missing_name',
            });
            continue;
          }

          const role = scrub(
            item.role || (isZh ? '导入自 Grok Bot 的专员' : 'Imported Grok Bot Specialist'),
            240
          );
          const tone = scrub(
            item.tone || (isZh ? '清晰自然，聚焦事实与实用建议。' : 'Clear, natural, factual, and helpful.'),
            1000
          );
          const instructions = scrub(item.instructions || '', 64000);
          const memory = scrub(item.memory || '', 64000);
          const skills = Array.isArray(item.skills)
            ? item.skills.map((s) => scrub(s, 80)).filter(Boolean).slice(0, 40)
            : [];
          const keywords = scrub(item.keywords || skills.slice(0, 5).join(', ') || rawName, 400);
          const pausedRoutines = Array.isArray(item.pausedRoutines)
            ? item.pausedRoutines
                .map((r) => ({
                  title: scrub(r?.title || r?.name || '', 120),
                  schedule: scrub(r?.schedule || '', 120),
                  description: scrub(r?.description || '', 1000),
                  status: 'paused',
                }))
                .filter((r) => r.title || r.description || r.schedule)
                .slice(0, 30)
            : [];
          const engine = normalizeEngineKind(item.engine || 'acp');
          const model = String(
            item.model || (engine === 'local' ? '' : 'gemini-4-hydrogen-medium')
          ).trim();
          const sandbox = item.sandbox === undefined ? 1 : item.sandbox ? 1 : 0;

          const conflictAction = item.conflictAction === 'overwrite' ? 'overwrite' : 'create_copy';
          let overwriteTarget = null;
          if (conflictAction === 'overwrite') {
            const candidateId = String(item.overwriteId || item.conflict?.existingId || '').trim();
            if (candidateId) {
              const found = db.getEntity(candidateId);
              if (found && found.kind === 'bot' && found.id !== 'chief') {
                overwriteTarget = found;
              }
            }
            if (!overwriteTarget) {
              overwriteTarget = db
                .listEntities()
                .find(
                  (e) =>
                    e &&
                    e.kind === 'bot' &&
                    e.id !== 'chief' &&
                    String(e.name || '').trim().toLowerCase() === rawName.toLowerCase()
                ) || null;
            }
          }

          if (overwriteTarget) {
            const patch = {
              name: rawName,
              short: rawName.slice(0, 2),
              role,
              subtitle: `${isZh ? '在线' : 'Online'} · ${role}`,
              tone,
              instructions,
              memory,
              pausedRoutines,
              skills,
              keywords,
              engine,
              model,
              sandbox,
            };
            let nextBot = db.updateBot(overwriteTarget.id, patch) || db.getEntity(overwriteTarget.id);
            if (overwriteTarget.agyConversationId) {
              nextBot = db.resetBotConversation(overwriteTarget.id) || nextBot;
            }
            await Promise.resolve(writeBotPromptFile(dataDir, nextBot, lang));
            const enriched = enrichEntity(nextBot);
            sseHub.broadcast('entity_updated', { entity: enriched });
            updated.push(enriched);
            continue;
          }

          const finalName = makeUniqueName(rawName);
          const existingCount = db.listEntities().length;
          const palette = BOT_PALETTES[existingCount % BOT_PALETTES.length];
          const id = `custom_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
          const time = nowHHMM();
          const previewCopy = isZh ? `已从 Grok Bot 导入：${finalName}` : `Imported from Grok Bot: ${finalName}`;

          const createdBot = db.createBot({
            id,
            kind: 'bot',
            name: finalName,
            role,
            subtitle: `${isZh ? '在线' : 'Online'} · ${role}`,
            color: palette.color,
            bg1: palette.bg1,
            bg2: palette.bg2,
            pinned: 0,
            unread: 0,
            lastTime: time,
            lastPreview: previewCopy,
            engine,
            model,
            tone,
            instructions,
            memory,
            pausedRoutines,
            sandbox,
            skills,
            keywords,
            members: [],
            custom: 1,
          });

          await Promise.resolve(writeBotPromptFile(dataDir, createdBot, lang));

          const routinesNote =
            pausedRoutines.length > 0
              ? isZh
                ? `\n\n另外已为你保留 ${pausedRoutines.length} 条原 Grok 例程备注（默认暂停，不会自动执行）。`
                : `\n\nSaved ${pausedRoutines.length} imported routine note(s) in a paused state (they will not auto-run).`
              : '';
          const welcomeText = isZh
            ? `已从 Grok Bot 成功导入专员「${finalName}」，职责为：${role}。人设规则与长期记忆已自动载入系统提示词，可在右侧 Inspector 随时编辑。${routinesNote}`
            : `Imported "${finalName}" (${role}) from Grok Bot. Custom persona instructions and memory notes are active and editable in the Inspector.${routinesNote}`;

          const welcomeMsg = db.addMessage({
            threadId: createdBot.id,
            role: 'bot',
            senderId: createdBot.id,
            type: 'text',
            text: welcomeText,
            time,
            updatePreview: false,
            incrementUnread: false,
          });

          db.updateBot(createdBot.id, {
            unread: 1,
            lastTime: time,
            lastPreview: previewCopy,
          });

          const freshBot = enrichEntity(db.getEntity(createdBot.id) || createdBot);
          sseHub.broadcast('bot_created', { bot: freshBot, entity: freshBot });
          sseHub.broadcast('message_added', { threadId: freshBot.id, message: welcomeMsg });
          created.push(freshBot);
        }

        const updatedBoard = db.getEntity('grp_board');
        if (updatedBoard && created.length > 0) {
          sseHub.broadcast('entity_updated', { entity: enrichEntity(updatedBoard) });
        }

        const importedJobs = [];
        for (const botObj of [...created, ...updated]) {
          if (botObj && Array.isArray(botObj.pausedRoutines) && botObj.pausedRoutines.length > 0) {
            const converted = db.syncPausedRoutinesToJobs(botObj);
            importedJobs.push(...converted.created);
          }
        }
        if (importedJobs.length > 0) {
          jobScheduler.reschedule();
          sseHub.broadcast('jobs_updated', {
            jobs: db.listScheduledJobs(),
            reason: 'grok_import',
          });
        }

        sendJson(res, 200, {
          ok: true,
          created,
          updated,
          skipped,
          importedJobs,
          totalRedactions,
        });
        return;
      }

      // POST /api/bots
      if (method === 'POST' && pathname === '/api/bots') {
        const body = await readJsonBody(req);
        if (body.kind === 'group') {
          const name = String(body.name || '').trim();
          if (!name) {
            sendJson(res, 400, { error: 'Group name is required' });
            return;
          }
          const created = db.createGroup({
            id: body.id ? String(body.id).trim() : undefined,
            name,
            subtitle: body.subtitle ? String(body.subtitle).trim() : undefined,
            members: Array.isArray(body.members) ? body.members : ['chief'],
            lastTime: nowHHMM(),
          });
          sseHub.broadcast('bot_created', { bot: created, entity: created });
          sendJson(res, 201, { bot: created, entity: created });
          return;
        }

        const name = String(body.name || '').trim();
        if (!name) {
          sendJson(res, 400, { error: 'Bot name is required' });
          return;
        }

        const lang = db.getSetting('ui_lang', 'en') === 'zh' ? 'zh' : 'en';
        const isZh = lang === 'zh';
        const existing = db.listEntities();
        const palette = BOT_PALETTES[existing.length % BOT_PALETTES.length];
        const role = String(body.role || (isZh ? '垂直领域专员' : 'Domain Specialist')).trim();
        const tone = String(
          body.tone || (isZh ? '清晰自然，聚焦事实与实用建议。' : 'Clear, natural, factual, and helpful.')
        ).trim();
        const engine = normalizeEngineKind(body.engine || 'acp');
        const model = String(
          body.model || (engine === 'local' ? '' : 'gemini-4-hydrogen-medium')
        ).trim();
        const keywords = String(body.keywords || name).trim();
        const sandbox = body.sandbox === undefined ? 1 : body.sandbox ? 1 : 0;
        const id = body.id
          ? String(body.id).trim()
          : `custom_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
        const time = nowHHMM();

        const previewCopy = isZh ? `你好，我是${name}` : `Hi, I am ${name}`;
        const created = db.createBot({
          id,
          kind: 'bot',
          name,
          short: body.short ? String(body.short).trim() : undefined,
          role,
          subtitle: `${isZh ? '在线' : 'Online'} · ${role}`,
          color: body.color || palette.color,
          bg1: body.bg1 || palette.bg1,
          bg2: body.bg2 || palette.bg2,
          pinned: 0,
          unread: 0,
          lastTime: time,
          lastPreview: previewCopy,
          engine,
          model,
          tone,
          instructions: body.instructions !== undefined ? String(body.instructions) : '',
          memory: body.memory !== undefined ? String(body.memory) : '',
          pausedRoutines: Array.isArray(body.pausedRoutines) ? body.pausedRoutines : [],
          sandbox,
          skills: Array.isArray(body.skills) ? body.skills : [],
          keywords,
          members: [],
          custom: 1,
        });

        await Promise.resolve(writeBotPromptFile(dataDir, created, lang));

        const updatedBoard = db.getEntity('grp_board');
        if (updatedBoard) {
          sseHub.broadcast('entity_updated', { entity: updatedBoard });
        }

        const welcomeText = isZh
          ? `你好，我是新创建的专员「${name}」，职责为：${role}（关键词：${keywords}）。\n\n你可以直接在这里和我对话，也可以由首席统一派单。`
          : `Hi, I am "${name}" (${role}; keywords: ${keywords}).\n\nYou can chat with me 1-on-1 here, or delegate tasks via Chief.`;

        const welcomeMsg = db.addMessage({
          threadId: created.id,
          role: 'bot',
          senderId: created.id,
          type: 'text',
          text: welcomeText,
          time,
          updatePreview: false,
          incrementUnread: false,
        });

        db.updateBot(created.id, {
          unread: 1,
          lastTime: time,
          lastPreview: previewCopy,
        });

        const freshBot = db.getEntity(created.id) || created;
        sseHub.broadcast('bot_created', { bot: freshBot, entity: freshBot });
        sseHub.broadcast('message_added', { threadId: freshBot.id, message: welcomeMsg });

        sendJson(res, 201, { bot: freshBot, entity: freshBot });
        return;
      }

      // POST /api/bots/:id/reset
      const resetMatch = pathname.match(/^\/api\/bots\/([^/]+)\/reset$/);
      if (method === 'POST' && resetMatch) {
        const botId = decodeParam(resetMatch[1]);
        const existing = db.getEntity(botId);
        if (!existing) {
          sendJson(res, 404, { error: 'Bot not found' });
          return;
        }
        const updatedRaw = db.resetBotConversation(botId) || db.getEntity(botId);
        const updated = enrichEntity(updatedRaw);
        sseHub.broadcast('entity_updated', { entity: updated });
        sendJson(res, 200, { ok: true, bot: updated, entity: updated });
        return;
      }

      // GET /api/bots/:id/sessions & POST /api/bots/:id/sessions (new blank session + archive previous)
      const sessionsListMatch = pathname.match(/^\/api\/bots\/([^/]+)\/sessions$/);
      if (sessionsListMatch) {
        const botId = decodeParam(sessionsListMatch[1]);
        const existing = db.getEntity(botId);
        if (!existing) {
          sendJson(res, 404, { error: 'Bot not found' });
          return;
        }
        if (method === 'GET') {
          const activeCtx = enrichEntity(existing)?.contextUsage || null;
          const sessions = db.listBotSessions(botId).map((s) => {
            if (s.isActive && activeCtx) {
              return {
                ...s,
                contextUsed: activeCtx.used ?? s.contextUsed,
                contextWindow: activeCtx.windowSize ?? s.contextWindow,
              };
            }
            if ((!s.contextUsed || s.contextUsed <= 0) && s.agyConversationId) {
              const tx = readTranscriptContextUsage(s.agyConversationId);
              if (tx && tx.used > 0) {
                return {
                  ...s,
                  contextUsed: tx.used,
                  contextWindow: s.contextWindow || inferContextWindow({ model: tx.model || existing.model, engine: 'acp' }),
                };
              }
            }
            return s;
          });
          sendJson(res, 200, { ok: true, botId, sessions });
          return;
        }
        if (method === 'POST') {
          for (const active of orchestrator.getActiveRuns()) {
            if (active.threadId === botId) {
              orchestrator.cancelRun(active.runId);
            }
          }
          const prevCtx = enrichEntity(existing)?.contextUsage || null;
          const created = db.createNewBotSession(botId, {
            contextUsed: prevCtx?.used || 0,
            contextWindow: prevCtx?.windowSize || 0,
          });
          const updatedEntity = enrichEntity(created.entity);
          sseHub.broadcast('thread_cleared', { threadId: botId, entity: updatedEntity });
          sseHub.broadcast('entity_updated', { entity: updatedEntity });
          sendJson(res, 201, {
            ok: true,
            session: created.session,
            previousSession: created.previousSession,
            entity: updatedEntity,
            reusedEmpty: Boolean(created.reusedEmpty),
          });
          return;
        }
      }

      // POST /api/bots/:id/sessions/:sessionId/activate
      const activateSessionMatch = pathname.match(/^\/api\/bots\/([^/]+)\/sessions\/([^/]+)\/activate$/);
      if (method === 'POST' && activateSessionMatch) {
        const botId = decodeParam(activateSessionMatch[1]);
        const sessionId = decodeParam(activateSessionMatch[2]);
        const existing = db.getEntity(botId);
        if (!existing) {
          sendJson(res, 404, { error: 'Bot not found' });
          return;
        }
        for (const active of orchestrator.getActiveRuns()) {
          if (active.threadId === botId) {
            orchestrator.cancelRun(active.runId);
          }
        }
        const curCtx = enrichEntity(existing)?.contextUsage || null;
        const switched = db.activateBotSession(botId, sessionId, {
          currentContextUsed: curCtx?.used || 0,
          currentContextWindow: curCtx?.windowSize || 0,
        });
        if (!switched) {
          sendJson(res, 404, { error: 'Session not found' });
          return;
        }
        const updatedEntity = enrichEntity(switched.entity);
        sseHub.broadcast('entity_updated', { entity: updatedEntity });
        sendJson(res, 200, {
          ok: true,
          session: switched.session,
          entity: updatedEntity,
          messages: switched.messages,
        });
        return;
      }

      // DELETE /api/bots/:id/sessions/:sessionId
      const deleteSessionMatch = pathname.match(/^\/api\/bots\/([^/]+)\/sessions\/([^/]+)$/);
      if (method === 'DELETE' && deleteSessionMatch) {
        const botId = decodeParam(deleteSessionMatch[1]);
        const sessionId = decodeParam(deleteSessionMatch[2]);
        const resDel = db.deleteBotSession(botId, sessionId);
        if (!resDel.deleted) {
          const status = resDel.reason === 'cannot_delete_active' ? 400 : 404;
          sendJson(res, status, { error: resDel.reason === 'cannot_delete_active' ? 'Cannot delete active session' : 'Session not found' });
          return;
        }
        sendJson(res, 200, { ok: true, deleted: true, sessionId });
        return;
      }

      // POST /api/bots/:id/avatar & DELETE /api/bots/:id/avatar
      const avatarMatch = pathname.match(/^\/api\/bots\/([^/]+)\/avatar$/);
      if (avatarMatch) {
        const botId = decodeParam(avatarMatch[1]);
        const existing = db.getEntity(botId);
        if (!existing) {
          sendJson(res, 404, { error: 'Bot not found' });
          return;
        }

        if (method === 'POST') {
          const body = await readJsonBody(req);
          const dataUrl = String(body?.dataUrl || '').trim();
          const m = dataUrl.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/);
          if (!m) {
            sendJson(res, 400, { error: 'Invalid avatar image dataUrl (PNG, JPG, WebP, or GIF required)' });
            return;
          }
          const spec = ALLOWED_AVATAR_TYPES[m[1]];
          if (!spec) {
            sendJson(res, 400, { error: 'Unsupported avatar MIME type' });
            return;
          }
          const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
          if (!buf.length || buf.length > 1024 * 1024) {
            sendJson(res, 400, { error: 'Avatar image must be between 1 byte and 1MB' });
            return;
          }
          if (!spec.check(buf)) {
            sendJson(res, 400, { error: 'Avatar image binary header does not match MIME type' });
            return;
          }

          await fs.mkdir(AVATARS_DIR, { recursive: true });
          const safeId = String(botId).replace(/[^a-zA-Z0-9_-]/g, '_');
          const filename = `${safeId}-${Date.now()}.${spec.ext}`;
          await fs.writeFile(path.join(AVATARS_DIR, filename), buf);
          await deleteAvatarFileIfManaged(existing.avatarUrl);

          const avatarUrl = `/api/avatars/${filename}`;
          const updated = enrichEntity(db.updateBot(botId, { avatarUrl }) || db.getEntity(botId));
          sseHub.broadcast('entity_updated', { entity: updated });
          sendJson(res, 200, { ok: true, avatarUrl, bot: updated, entity: updated });
          return;
        }

        if (method === 'DELETE') {
          await deleteAvatarFileIfManaged(existing.avatarUrl);
          const updated = enrichEntity(db.updateBot(botId, { avatarUrl: '' }) || db.getEntity(botId));
          sseHub.broadcast('entity_updated', { entity: updated });
          sendJson(res, 200, { ok: true, bot: updated, entity: updated });
          return;
        }
      }

      // PATCH /api/bots/:id & DELETE /api/bots/:id
      const botMatch = pathname.match(/^\/api\/bots\/([^/]+)$/);
      if (botMatch) {
        const botId = decodeParam(botMatch[1]);

        if (method === 'PATCH') {
          const existing = db.getEntity(botId);
          if (!existing) {
            sendJson(res, 404, { error: 'Bot not found' });
            return;
          }
          const body = await readJsonBody(req);
          const patch = {};
          const allowed = [
            'name',
            'role',
            'tone',
            'instructions',
            'memory',
            'pausedRoutines',
            'engine',
            'model',
            'keywords',
            'sandbox',
            'subtitle',
            'skills',
            'pinned',
            'members',
            'color',
            'bg1',
            'bg2',
          ];
          for (const key of allowed) {
            if (body[key] !== undefined) {
              patch[key] = key === 'sandbox' ? (body[key] ? 1 : 0) : body[key];
            }
          }
          for (const colorKey of ['color', 'bg1', 'bg2']) {
            if (patch[colorKey] !== undefined) {
              const cleanHex = String(patch[colorKey] || '').trim();
              if (!HEX_COLOR_RE.test(cleanHex)) {
                sendJson(res, 400, { error: `Invalid hex color for ${colorKey}` });
                return;
              }
              patch[colorKey] = cleanHex;
            }
          }
          if (patch.name !== undefined) {
            const cleanName = String(patch.name).trim();
            if (cleanName) {
              patch.name = cleanName;
              patch.short = cleanName.slice(0, 2);
            } else {
              delete patch.name;
            }
          }
          if (patch.engine !== undefined) {
            patch.engine = normalizeEngineKind(patch.engine);
            if ((existing.kind === 'chief' || botId === 'chief') && patch.engine === 'local') {
              sendJson(res, 400, {
                error: 'Chief Orchestrator requires Official Antigravity ACP (cloud) engine',
              });
              return;
            }
          }
          if (patch.role !== undefined && patch.subtitle === undefined && existing.kind === 'bot') {
            const isZh = db.getSetting('ui_lang', 'en') === 'zh';
            patch.subtitle = `${isZh ? '在线' : 'Online'} · ${String(patch.role).trim()}`;
          }

          const existingEngine = normalizeEngineKind(existing.engine);
          const nextEngine = patch.engine !== undefined ? patch.engine : existingEngine;
          const engineChanged = nextEngine !== existingEngine;
          const modelChanged = patch.model !== undefined && patch.model !== existing.model;
          const sameAcpEngine = existingEngine === 'acp' && nextEngine === 'acp';
          const shouldResetSession = Boolean(
            existing.agyConversationId &&
              (engineChanged ||
                (modelChanged && !sameAcpEngine) ||
                (patch.role !== undefined && patch.role !== existing.role) ||
                (patch.tone !== undefined && patch.tone !== existing.tone) ||
                (patch.instructions !== undefined && patch.instructions !== existing.instructions) ||
                (patch.memory !== undefined && patch.memory !== existing.memory) ||
                (patch.sandbox !== undefined && Boolean(patch.sandbox) !== Boolean(existing.sandbox)))
          );

          let updated = db.updateBot(botId, patch) || db.getEntity(botId);
          let sessionReset = false;
          if (shouldResetSession) {
            updated = db.resetBotConversation(botId) || db.getEntity(botId);
            sessionReset = true;
          }
          if (updated && updated.kind !== 'group') {
            const lang = db.getSetting('ui_lang', 'en') === 'zh' ? 'zh' : 'en';
            await Promise.resolve(writeBotPromptFile(dataDir, updated, lang));
          }
          const enrichedUpdated = enrichEntity(updated);
          sseHub.broadcast('entity_updated', { entity: enrichedUpdated });
          sendJson(res, 200, { bot: enrichedUpdated, entity: enrichedUpdated, sessionReset });
          return;
        }

        if (method === 'DELETE') {
          const existing = db.getEntity(botId);
          if (!existing) {
            sendJson(res, 404, { error: 'Bot not found' });
            return;
          }
          if (existing.kind === 'chief' || existing.id === 'chief') {
            sendJson(res, 400, { error: 'Cannot delete Chief orchestrator' });
            return;
          }

          db.deleteBot(botId);
          jobScheduler.reschedule();
          sseHub.broadcast('jobs_updated', {
            jobs: db.listScheduledJobs(),
            reason: 'bot_deleted',
            botId,
          });
          await deleteAvatarFileIfManaged(existing.avatarUrl);

          const updatedBoard = db.getEntity('grp_board');
          if (updatedBoard) {
            sseHub.broadcast('entity_updated', { entity: updatedBoard });
          }

          const safeId = String(botId).replace(/[^a-zA-Z0-9_-]/g, '_');
          const promptPath = path.join(dataDir, 'prompts', `${safeId}.md`);
          await fs.rm(promptPath, { force: true }).catch(() => {});

          sseHub.broadcast('bot_deleted', { id: botId, botId });
          sendJson(res, 200, { ok: true, id: botId });
          return;
        }
      }

      // POST /api/uploads (supports both JSON base64/dataUrl and raw binary body)
      if (method === 'POST' && pathname === '/api/uploads') {
        const contentType = String(req.headers['content-type'] || '')
          .toLowerCase()
          .split(';')[0]
          .trim();
        const isJsonUpload = !contentType || contentType === 'application/json';

        let rawName = 'file';
        let mimeType = '';
        let buf = null;

        if (isJsonUpload) {
          const body = await readJsonBody(req, 12 * 1024 * 1024);
          rawName = String(body?.name || 'file').trim();
          mimeType = String(body?.mimeType || '').trim().toLowerCase();
          let base64Payload = String(body?.dataBase64 || '').trim();
          if (!base64Payload && body?.dataUrl) {
            const dm = String(body.dataUrl).trim().match(/^data:([^;]+);base64,([A-Za-z0-9+/=\s]+)$/);
            if (dm) {
              mimeType = mimeType || dm[1].toLowerCase();
              base64Payload = dm[2];
            }
          }
          if (!base64Payload) {
            sendJson(res, 400, { error: 'Attachment payload is required' });
            return;
          }
          const cleanBase64 = base64Payload.replace(/\s+/g, '');
          buf = Buffer.from(cleanBase64, 'base64');
        } else {
          mimeType = contentType;
          const queryName = String(parsedUrl.searchParams.get('name') || '').trim();
          const headerNameRaw = String(req.headers['x-filename'] || '').trim();
          const headerName = headerNameRaw ? decodeParam(headerNameRaw) : '';
          const fallbackExt = MIME_DEFAULT_EXT.get(mimeType) || '';
          rawName = queryName || headerName || `file${fallbackExt}`;
          buf = await readRawBody(req, MAX_UPLOAD_BYTES);
        }

        if (!buf || !buf.length || buf.length > MAX_UPLOAD_BYTES) {
          sendJson(res, 400, { error: 'Attachment must be between 1 byte and 8MB' });
          return;
        }

        const baseName = path.basename(rawName).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
        const ext = path.extname(baseName).toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 16);
        const stem = (ext ? baseName.slice(0, -ext.length) : baseName).replace(/[^a-zA-Z0-9._\u4e00-\u9fff-]/g, '_').slice(0, 60) || 'file';
        const displayName = `${stem}${ext}`;
        const safeFileName = (stem.replace(/[^\x20-\x7e]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '') || 'file') + ext;

        const avatarImgSpec = ALLOWED_AVATAR_TYPES[mimeType];
        const isImage = Boolean(avatarImgSpec && avatarImgSpec.check(buf));
        const isText = !isImage && isTextAttachment(buf, ext, mimeType);

        await fs.mkdir(UPLOADS_DIR, { recursive: true });
        const id = `att_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
        const diskName = `${id}-${safeFileName}`;
        const filePath = path.join(UPLOADS_DIR, diskName);
        await fs.writeFile(filePath, buf);

        sendJson(res, 201, {
          ok: true,
          attachment: {
            id,
            name: displayName,
            path: filePath,
            mimeType: mimeType || (isImage ? avatarImgSpec.mime : 'application/octet-stream'),
            size: buf.length,
            kind: isImage ? 'image' : 'file',
            isText,
          },
        });
        return;
      }

      // POST /api/threads/chief/ingest
      if (method === 'POST' && pathname === '/api/threads/chief/ingest') {
        const body = await readJsonBody(req);
        if (!body.text || !String(body.text).trim()) {
          sendJson(res, 400, { error: 'Ingest text is required' });
          return;
        }
        const result = orchestrator.ingestToChief({
          fromBotId: body.fromBotId,
          text: body.text,
        });
        sendJson(res, 200, { ok: true, message: result.message, entity: result.entity });
        return;
      }

      // GET /api/threads/:id/messages & POST /api/threads/:id/messages
      const threadMsgMatch = pathname.match(/^\/api\/threads\/([^/]+)\/messages$/);
      if (threadMsgMatch) {
        const threadId = decodeParam(threadMsgMatch[1]);
        const entity = db.getEntity(threadId);
        if (!entity) {
          sendJson(res, 404, { error: 'Thread not found' });
          return;
        }

        if (method === 'GET') {
          const before = parsedUrl.searchParams.get('before');
          const after = parsedUrl.searchParams.get('after');
          const limit = parsedUrl.searchParams.get('limit');
          const page = db.getMessagesPage(threadId, { before, after, limit });
          sendJson(res, 200, { threadId, ...page });
          return;
        }

        if (method === 'POST') {
          const body = await readJsonBody(req);
          const text = String(body.text || '').trim();
          const rawAttachments = Array.isArray(body.attachments) ? body.attachments : [];
          if (!text && rawAttachments.length === 0) {
            sendJson(res, 400, { error: 'Message text or attachment is required' });
            return;
          }
          if (rawAttachments.length > 5) {
            sendJson(res, 400, { error: 'Maximum 5 attachments per message' });
            return;
          }

          const validatedAttachments = [];
          if (rawAttachments.length > 0) {
            let uploadsRealRoot;
            try {
              uploadsRealRoot = await fs.realpath(UPLOADS_DIR);
            } catch {
              sendJson(res, 400, { error: 'Invalid attachment reference' });
              return;
            }
            for (const att of rawAttachments) {
              const rawAttPath = String(att?.path || '').trim();
              if (!rawAttPath || !path.isAbsolute(rawAttPath)) {
                sendJson(res, 400, { error: 'Invalid attachment path' });
                return;
              }
              let resolvedAttPath;
              try {
                resolvedAttPath = await fs.realpath(path.resolve(rawAttPath));
              } catch {
                sendJson(res, 400, { error: 'Attachment file not found' });
                return;
              }
              if (!isPathWithinRoot(resolvedAttPath, uploadsRealRoot)) {
                sendJson(res, 400, { error: 'Attachment path is outside uploads directory' });
                return;
              }
              const st = await fs.stat(resolvedAttPath).catch(() => null);
              if (!st || !st.isFile()) {
                sendJson(res, 400, { error: 'Attachment is not a valid file' });
                return;
              }
              validatedAttachments.push({
                id: String(att?.id || '').slice(0, 64),
                name: String(att?.name || path.basename(resolvedAttPath)).slice(0, 120),
                path: resolvedAttPath,
                mimeType: String(att?.mimeType || 'application/octet-stream').slice(0, 120),
                size: Number(att?.size || st.size || 0),
                kind: att?.kind === 'image' ? 'image' : 'file',
                isText: Boolean(att?.isText),
              });
            }
          }

          const clientMsgId = String(body.clientMsgId || '').trim().slice(0, 64);
          const dedupKey = clientMsgId ? `${threadId}:${clientMsgId}` : '';
          if (dedupKey) {
            pruneRecentClientMessages();
            const cached = recentClientMessages.get(dedupKey);
            if (cached && Date.now() - cached.at <= CLIENT_MSG_TTL_MS) {
              sendJson(res, cached.status, cached.result);
              return;
            }
          }

          const sendMode = body.mode === 'interrupt' ? 'interrupt' : 'queue';
          const result = orchestrator.handleUserMessage(threadId, text, {
            lang: body.lang,
            attachments: validatedAttachments,
            mode: sendMode,
          });
          const status = result?.cleared ? 200 : 202;
          if (dedupKey) {
            recentClientMessages.set(dedupKey, { status, result, at: Date.now() });
          }
          sendJson(res, status, result);
          return;
        }
      }

      // POST /api/threads/:id/read
      const threadReadMatch = pathname.match(/^\/api\/threads\/([^/]+)\/read$/);
      if (method === 'POST' && threadReadMatch) {
        const threadId = decodeParam(threadReadMatch[1]);
        const existing = db.getEntity(threadId);
        if (!existing) {
          sendJson(res, 404, { error: 'Thread not found' });
          return;
        }
        const updated = enrichEntity(db.markRead(threadId) || db.getEntity(threadId));
        sseHub.broadcast('entity_updated', { entity: updated });
        sendJson(res, 200, { ok: true, entity: updated });
        return;
      }

      // POST /api/threads/:id/clear
      const threadClearMatch = pathname.match(/^\/api\/threads\/([^/]+)\/clear$/);
      if (method === 'POST' && threadClearMatch) {
        const threadId = decodeParam(threadClearMatch[1]);
        const existing = db.getEntity(threadId);
        if (!existing) {
          sendJson(res, 404, { error: 'Thread not found' });
          return;
        }
        const result = orchestrator.clearThread(threadId);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      // GET /api/settings/permission-grants & DELETE /api/settings/permission-grants(/:id)
      if (pathname === '/api/settings/permission-grants') {
        if (method === 'GET') {
          sendJson(res, 200, { grants: db.listPermissionGrants() });
          return;
        }
        if (method === 'DELETE') {
          const deleted = db.clearPermissionGrants();
          sseHub.broadcast('permission_grants_changed', { grants: [] });
          sendJson(res, 200, { ok: true, deleted });
          return;
        }
      }

      const permGrantMatch = pathname.match(/^\/api\/settings\/permission-grants\/([^/]+)$/);
      if (method === 'DELETE' && permGrantMatch) {
        const grantId = decodeParam(permGrantMatch[1]);
        const deleted = db.deletePermissionGrant(grantId);
        if (!deleted) {
          sendJson(res, 404, { error: 'Permission grant not found' });
          return;
        }
        sseHub.broadcast('permission_grants_changed', { grants: db.listPermissionGrants() });
        sendJson(res, 200, { ok: true, id: grantId });
        return;
      }

      // POST /api/permissions/:id
      const permMatch = pathname.match(/^\/api\/permissions\/([^/]+)$/);
      if (method === 'POST' && permMatch) {
        const permId = decodeParam(permMatch[1]);
        const body = await readJsonBody(req);
        const result = orchestrator.resolvePermission(permId, {
          optionId: body.optionId,
          cancelled: Boolean(body.cancelled),
          remember: Boolean(body.remember),
          scope: body.scope === 'thread' ? 'thread' : 'global',
        });
        if (result.invalidOption) {
          sendJson(res, 400, { error: 'Invalid permission optionId' });
          return;
        }
        if (!result.ok) {
          sendJson(res, 404, { error: 'Permission request not found or already resolved' });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      // POST /api/runs/:id/cancel
      const cancelMatch = pathname.match(/^\/api\/runs\/([^/]+)\/cancel$/);
      if (method === 'POST' && cancelMatch) {
        const runId = decodeParam(cancelMatch[1]);
        const result = orchestrator.cancelRun(runId);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      // POST /api/runs/:id/promote — interrupt active turn and run this queued item immediately
      const promoteMatch = pathname.match(/^\/api\/runs\/([^/]+)\/promote$/);
      if (method === 'POST' && promoteMatch) {
        const runId = decodeParam(promoteMatch[1]);
        const result = orchestrator.promoteRun(runId);
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      // === Scheduled Jobs & Autonomous Routines (v0.5.0) ===

      // GET /api/jobs/approvals
      if (method === 'GET' && pathname === '/api/jobs/approvals') {
        const status = parsedUrl.searchParams.get('status') || null;
        const limit = Number(parsedUrl.searchParams.get('limit') || 50);
        sendJson(res, 200, {
          ok: true,
          approvals: db.listScheduledJobApprovals({ status, limit }),
        });
        return;
      }

      // POST /api/jobs/approvals/:id/resolve
      const jobApprovalMatch = pathname.match(/^\/api\/jobs\/approvals\/([^/]+)\/resolve$/);
      if (method === 'POST' && jobApprovalMatch) {
        const approvalId = decodeParam(jobApprovalMatch[1]);
        const body = await readJsonBody(req);
        const decision = String(body?.decision || '').trim().toLowerCase();
        if (decision !== 'approve' && decision !== 'approved' && decision !== 'reject' && decision !== 'rejected') {
          sendJson(res, 400, { error: "decision must be 'approve' or 'reject'" });
          return;
        }
        const result = jobScheduler.resolveApproval(approvalId, decision);
        if (result.notFound) {
          sendJson(res, 404, { error: 'Approval not found' });
          return;
        }
        sendJson(res, 200, result);
        return;
      }

      // GET /api/job-runs
      if (method === 'GET' && pathname === '/api/job-runs') {
        const jobId = parsedUrl.searchParams.get('jobId') || null;
        const limit = Number(parsedUrl.searchParams.get('limit') || 30);
        sendJson(res, 200, {
          ok: true,
          runs: db.listScheduledJobRuns({ jobId, limit }),
        });
        return;
      }

      // GET /api/jobs & POST /api/jobs
      if (pathname === '/api/jobs') {
        if (method === 'GET') {
          const botId = parsedUrl.searchParams.get('botId') || null;
          sendJson(res, 200, {
            ok: true,
            jobs: db.listScheduledJobs({ botId }),
            pendingApprovals: db.listScheduledJobApprovals({ status: 'pending', limit: 50 }),
          });
          return;
        }
        if (method === 'POST') {
          const body = await readJsonBody(req);
          try {
            const job = db.createScheduledJob(body || {});
            jobScheduler.reschedule();
            sseHub.broadcast('jobs_updated', { jobs: db.listScheduledJobs(), reason: 'created', jobId: job.id });
            sendJson(res, 201, { ok: true, job });
          } catch (err) {
            sendJson(res, 400, { error: err?.message || 'Invalid scheduled job payload' });
          }
          return;
        }
      }

      // POST /api/jobs/:id/run — manual Run Now
      const jobRunNowMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/run$/);
      if (method === 'POST' && jobRunNowMatch) {
        const jobId = decodeParam(jobRunNowMatch[1]);
        const result = jobScheduler.triggerJobNow(jobId);
        if (result.notFound) {
          sendJson(res, 404, { error: 'Scheduled job not found' });
          return;
        }
        if (result.alreadyRunning) {
          sendJson(res, 409, { error: 'Scheduled job is already running', runId: result.runId });
          return;
        }
        if (!result.ok) {
          sendJson(res, 400, { error: result.error || 'Unable to run scheduled job' });
          return;
        }
        sendJson(res, 202, { ok: true, run: result.run });
        return;
      }

      // GET /api/jobs/:id/runs
      const jobRunsMatch = pathname.match(/^\/api\/jobs\/([^/]+)\/runs$/);
      if (method === 'GET' && jobRunsMatch) {
        const jobId = decodeParam(jobRunsMatch[1]);
        const job = db.getScheduledJob(jobId);
        if (!job) {
          sendJson(res, 404, { error: 'Scheduled job not found' });
          return;
        }
        const limit = Number(parsedUrl.searchParams.get('limit') || 30);
        sendJson(res, 200, {
          ok: true,
          job,
          runs: db.listScheduledJobRuns({ jobId, limit }),
        });
        return;
      }

      // PATCH /api/jobs/:id & DELETE /api/jobs/:id
      const jobIdMatch = pathname.match(/^\/api\/jobs\/([^/]+)$/);
      if (jobIdMatch && (method === 'PATCH' || method === 'DELETE' || method === 'GET')) {
        const jobId = decodeParam(jobIdMatch[1]);
        if (method === 'GET') {
          const job = db.getScheduledJob(jobId);
          if (!job) {
            sendJson(res, 404, { error: 'Scheduled job not found' });
            return;
          }
          sendJson(res, 200, { ok: true, job, runs: db.listScheduledJobRuns({ jobId, limit: 20 }) });
          return;
        }
        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          try {
            const updated = db.updateScheduledJob(jobId, body || {});
            if (!updated) {
              sendJson(res, 404, { error: 'Scheduled job not found' });
              return;
            }
            jobScheduler.reschedule();
            sseHub.broadcast('jobs_updated', { jobs: db.listScheduledJobs(), reason: 'updated', jobId: updated.id });
            sendJson(res, 200, { ok: true, job: updated });
          } catch (err) {
            sendJson(res, 400, { error: err?.message || 'Invalid scheduled job update' });
          }
          return;
        }
        if (method === 'DELETE') {
          const deleted = db.deleteScheduledJob(jobId);
          if (!deleted) {
            sendJson(res, 404, { error: 'Scheduled job not found' });
            return;
          }
          jobScheduler.reschedule();
          sseHub.broadcast('jobs_updated', { jobs: db.listScheduledJobs(), reason: 'deleted', jobId });
          sendJson(res, 200, { ok: true, deleted: true, id: jobId });
          return;
        }
      }

      // POST /api/bots/:id/routines/convert — convert Grok imported pausedRoutines to paused scheduled_jobs
      const convertRoutinesMatch = pathname.match(/^\/api\/bots\/([^/]+)\/routines\/convert$/);
      if (method === 'POST' && convertRoutinesMatch) {
        const botId = decodeParam(convertRoutinesMatch[1]);
        const bot = db.getEntity(botId);
        if (!bot || bot.kind === 'group') {
          sendJson(res, 404, { error: 'Bot not found' });
          return;
        }
        const converted = db.syncPausedRoutinesToJobs(bot);
        if (converted.created.length > 0) {
          jobScheduler.reschedule();
          sseHub.broadcast('jobs_updated', { jobs: db.listScheduledJobs(), reason: 'routines_converted', botId });
        }
        sendJson(res, 200, {
          ok: true,
          created: converted.created,
          jobs: converted.existing,
        });
        return;
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      const code = err?.statusCode || 500;
      sendJson(res, code, { error: err?.message || 'Internal server error' });
    }
  }

  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        sendJson(res, 500, { error: err?.message || 'Unhandled server error' });
      }
    });
  });

  primaryPort = await listenOn(server, primaryRequestedPort, host);

  let secondaryServer = null;
  if (secondaryRequestedPort > 0 && secondaryRequestedPort !== primaryPort) {
    const maxBindRetries = Number.isInteger(opts.standaloneBindRetries)
      ? Math.max(0, opts.standaloneBindRetries)
      : 5;
    const bindRetryDelayMs = Number.isFinite(opts.standaloneBindRetryDelayMs)
      ? Math.max(10, opts.standaloneBindRetryDelayMs)
      : 150;

    for (let attempt = 0; attempt <= maxBindRetries; attempt += 1) {
      if (closed) break;
      const candidate = http.createServer((req, res) => {
        handleRequest(req, res).catch((err) => {
          if (!res.headersSent) {
            sendJson(res, 500, { error: err?.message || 'Unhandled server error' });
          }
        });
      });

      try {
        secondaryPort = await listenOn(candidate, secondaryRequestedPort, host);
        if (closed) {
          secondaryPort = 0;
          await closeHttpServer(candidate);
          break;
        }
        secondaryServer = candidate;
        break;
      } catch (err) {
        await closeHttpServer(candidate);
        if (closed) break;
        if (err && err.code === 'EADDRINUSE') {
          if (attempt < maxBindRetries && !closed) {
            await new Promise((r) => setTimeout(r, bindRetryDelayMs));
            continue;
          }
          console.warn(
            `[agy-bot] Standalone port ${secondaryRequestedPort} is already in use; continuing on primary port ${primaryPort}.`
          );
        } else {
          console.warn(
            `[agy-bot] Failed to bind standalone port ${secondaryRequestedPort}: ${err?.message || err}`
          );
          break;
        }
      }
    }
  }

  async function close() {
    if (closed) return;
    closed = true;

    sseHub.closeAll();
    await Promise.all([closeHttpServer(server), closeHttpServer(secondaryServer)]);
    await jobScheduler.shutdown();
    await orchestrator.shutdown();
    await acpEngine.close();

    try {
      db.close();
    } catch {
      // ignore close errors
    }
  }

  return {
    server,
    secondaryServer,
    port: primaryPort,
    standalonePort: secondaryPort || null,
    url: `http://${host}:${primaryPort}/`,
    standaloneUrl: getStandaloneUrl(),
    db,
    sseHub,
    orchestrator,
    jobScheduler,
    dataDir,
    runtimeConfig,
    acpAvailable: acpEngine.isAvailable(),
    close,
  };
}

const isMainEntry =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainEntry) {
  startServer()
    .then((instance) => {
      console.log(
        `[agy-bot] Listening on ${instance.url}` +
          (instance.secondaryServer ? ` and standalone ${instance.standaloneUrl}` : '') +
          ` (dataDir=${instance.dataDir}, acp=${instance.acpAvailable}, mock=${process.env.AGY_BOT_MOCK_ENGINE === '1'})`
      );

      let shuttingDown = false;
      const shutdown = async (signal) => {
        if (shuttingDown) return;
        shuttingDown = true;
        console.log(`[agy-bot] Received ${signal}, shutting down...`);
        await instance.close();
        process.exit(0);
      };

      process.on('SIGINT', () => shutdown('SIGINT'));
      process.on('SIGTERM', () => shutdown('SIGTERM'));
    })
    .catch((err) => {
      console.error('[agy-bot] Failed to start server:', err);
      process.exit(1);
    });
}
