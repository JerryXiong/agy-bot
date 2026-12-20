/**
 * Official Antigravity Agent Client Protocol (ACP) stdio JSON-RPC 2.0 engine.
 * Pure Node ESM, zero external dependencies.
 */

import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ACP_CLIENT_VERSION = (() => {
  try {
    const manifestPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'plugin.json');
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (typeof parsed?.version === 'string' && parsed.version.trim()) {
      return parsed.version.trim();
    }
  } catch {
    // Fallback if manifest unavailable
  }
  return '0.0.0';
})();

let defaultProxyConfigGetter = null;

export function setAcpProxyConfigGetter(fn) {
  defaultProxyConfigGetter = typeof fn === 'function' ? fn : null;
}

export function validateProxyUrl(raw, { allowEmpty = false } = {}) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    if (allowEmpty) return '';
    throw new Error('Proxy URL is required');
  }
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid proxy URL');
  }
  if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(parsed.protocol)) {
    throw new Error('Proxy URL must use http, https, or socks5 protocol');
  }
  if (!parsed.hostname) {
    throw new Error('Proxy URL must include a hostname');
  }
  return parsed.toString().replace(/\/+$/, '');
}

export function normalizeAcpProxyConfig(raw) {
  const modeRaw = String(raw?.mode || 'auto').trim().toLowerCase();
  const mode = modeRaw === 'direct' || modeRaw === 'custom' ? modeRaw : 'auto';
  let customUrl = '';
  try {
    customUrl = validateProxyUrl(raw?.customUrl || raw?.url || '', { allowEmpty: true });
  } catch {
    customUrl = '';
  }
  return { mode, customUrl };
}

export function parseScutilProxyOutput(text) {
  const map = new Map();
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const m = rawLine.match(/^\s*([A-Za-z0-9_]+)\s*:\s*(.+?)\s*$/);
    if (m) map.set(m[1], m[2]);
  }
  const pick = (enableKey, hostKey, portKey, scheme) => {
    if (map.get(enableKey) !== '1') return '';
    const host = String(map.get(hostKey) || '').trim();
    const port = String(map.get(portKey) || '').trim();
    if (!host || !port || !/^\d+$/.test(port)) return '';
    const hostPart = host.includes(':') && !host.startsWith('[') ? `[${host}]` : host;
    return `${scheme}://${hostPart}:${port}`;
  };
  return (
    pick('HTTPSEnable', 'HTTPSProxy', 'HTTPSPort', 'http') ||
    pick('HTTPEnable', 'HTTPProxy', 'HTTPPort', 'http') ||
    pick('SOCKSEnable', 'SOCKSProxy', 'SOCKSPort', 'socks5') ||
    ''
  );
}

export async function probeLocalProxyReachable(proxyUrl, timeoutMs = 150) {
  let parsed;
  try {
    parsed = new URL(proxyUrl);
  } catch {
    return false;
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const isLoopback = hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
  if (!isLoopback) return true;
  const port = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
  if (!Number.isFinite(port) || port <= 0) return false;
  return new Promise((resolve) => {
    let settled = false;
    const socket = net.connect({ host: hostname === '::1' ? '::1' : '127.0.0.1', port });
    const done = (ok) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

export async function resolveEffectiveAcpProxy(rawConfig, env = process.env, platform = process.platform) {
  const cfg = normalizeAcpProxyConfig(rawConfig);
  if (cfg.mode === 'direct') {
    return { mode: 'direct', customUrl: cfg.customUrl, effectiveUrl: '', source: 'direct', detectedUrl: '', reachable: true };
  }
  if (cfg.mode === 'custom') {
    if (!cfg.customUrl) {
      return { mode: 'custom', customUrl: '', effectiveUrl: '', source: 'none', detectedUrl: '', reachable: false };
    }
    const reachable = await probeLocalProxyReachable(cfg.customUrl, 350);
    return {
      mode: 'custom',
      customUrl: cfg.customUrl,
      effectiveUrl: cfg.customUrl,
      source: 'custom',
      detectedUrl: cfg.customUrl,
      reachable,
    };
  }

  const candidates = [];
  const seenUrls = new Set();
  const pushCandidate = (url, src) => {
    if (url && !seenUrls.has(url)) {
      seenUrls.add(url);
      candidates.push({ url, source: src });
    }
  };

  const envProxy =
    env.AGY_BOT_UPSTREAM_PROXY ||
    env.HTTPS_PROXY ||
    env.https_proxy ||
    env.HTTP_PROXY ||
    env.http_proxy ||
    '';
  if (String(envProxy).trim()) {
    try {
      pushCandidate(validateProxyUrl(envProxy, { allowEmpty: true }), 'env');
    } catch {
      // ignore invalid env proxy URL
    }
  }

  if (platform === 'darwin') {
    try {
      const scutilOut = execFileSync('scutil', ['--proxy'], { encoding: 'utf8', timeout: 1500 });
      pushCandidate(parseScutilProxyOutput(scutilOut), 'system');
    } catch {
      // ignore scutil failure
    }
  }

  if (candidates.length === 0) {
    return { mode: 'auto', customUrl: cfg.customUrl, effectiveUrl: '', source: 'none', detectedUrl: '', reachable: true };
  }

  for (const item of candidates) {
    const reachable = await probeLocalProxyReachable(item.url, 150);
    if (reachable) {
      return {
        mode: 'auto',
        customUrl: cfg.customUrl,
        effectiveUrl: item.url,
        source: item.source,
        detectedUrl: item.url,
        reachable: true,
      };
    }
  }

  return {
    mode: 'auto',
    customUrl: cfg.customUrl,
    effectiveUrl: '',
    source: 'unreachable',
    detectedUrl: candidates[0].url,
    reachable: false,
  };
}

export function buildAcpChildEnv(baseEnv = process.env, proxyResolution = null) {
  const out = { ...(baseEnv || {}) };
  for (const certVar of [
    'GRPC_DEFAULT_SSL_ROOTS_FILE_PATH',
    'SSL_CERT_FILE',
    'NODE_EXTRA_CA_CERTS',
    'CURL_CA_BUNDLE',
    'REQUESTS_CA_BUNDLE',
  ]) {
    if (out[certVar] && !isExistingFile(out[certVar])) {
      delete out[certVar];
    }
  }
  const effectiveUrl = String(proxyResolution?.effectiveUrl || '').trim();
  if (proxyResolution?.mode === 'direct' || (proxyResolution && !effectiveUrl)) {
    delete out.HTTP_PROXY;
    delete out.HTTPS_PROXY;
    delete out.ALL_PROXY;
    delete out.http_proxy;
    delete out.https_proxy;
    delete out.all_proxy;
    return out;
  }
  if (effectiveUrl) {
    out.HTTP_PROXY = effectiveUrl;
    out.HTTPS_PROXY = effectiveUrl;
    out.http_proxy = effectiveUrl;
    out.https_proxy = effectiveUrl;
    delete out.ALL_PROXY;
    delete out.all_proxy;
    const existingNoProxy = String(out.NO_PROXY || out.no_proxy || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedNoProxy = Array.from(new Set([...existingNoProxy, '127.0.0.1', 'localhost', '::1', '*.local'])).join(',');
    out.NO_PROXY = mergedNoProxy;
    out.no_proxy = mergedNoProxy;
  }
  return out;
}

const TERMINAL_TOOL_STATUSES = new Set([
  'completed',
  'failed',
  'error',
  'cancelled',
  'canceled',
  'rejected',
  'denied',
]);

function isExistingFile(filePath) {
  try {
    return Boolean(filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile());
  } catch {
    return false;
  }
}

function extractRuntimeAcpConfig(runtimeConfig) {
  if (!runtimeConfig || typeof runtimeConfig !== 'object') return null;
  if (runtimeConfig.acp && typeof runtimeConfig.acp === 'object') {
    return runtimeConfig.acp;
  }
  return runtimeConfig;
}

function findBinaryInPath(exeNames, env) {
  const pathEnv = String(env?.PATH || '');
  for (const dir of pathEnv.split(path.delimiter).filter(Boolean)) {
    for (const exe of exeNames) {
      const candidate = path.join(dir, exe);
      if (isExistingFile(candidate)) {
        return candidate;
      }
    }
  }
  return '';
}

function getStandardAgyFallbacks(env, platform) {
  const home = os.homedir();
  return platform === 'win32'
    ? [
        path.join(env?.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', 'Antigravity', 'bin', 'agy.cmd'),
        path.join(env?.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Programs', 'Antigravity', 'bin', 'agy.exe'),
        path.join(home, '.local', 'bin', 'agy.exe'),
      ]
    : [
        path.join(home, '.local', 'bin', 'agy'),
        '/opt/homebrew/bin/agy',
        '/usr/local/bin/agy',
      ];
}

function resolveConfiguredBinary(rawBin, env, platform) {
  const trimmed = String(rawBin || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('/') || trimmed.includes('\\') || isExistingFile(trimmed)) {
    return trimmed;
  }
  const hasExt = /\.[a-z0-9]+$/i.test(trimmed);
  const exeNames =
    platform === 'win32' && !hasExt
      ? [`${trimmed}.exe`, `${trimmed}.cmd`, `${trimmed}.bat`, trimmed]
      : [trimmed];
  const fromPath = findBinaryInPath(exeNames, env);
  if (fromPath) {
    return fromPath;
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'agy' || (platform === 'win32' && (lower === 'agy.exe' || lower === 'agy.cmd' || lower === 'agy.bat'))) {
    for (const candidate of getStandardAgyFallbacks(env, platform)) {
      if (isExistingFile(candidate)) {
        return candidate;
      }
    }
  }
  return trimmed;
}

export function resolveAcpBinary(env = process.env, platform = process.platform, runtimeConfig = null) {
  const customBin = String(env?.AGY_BOT_ACP_BIN || '').trim();
  if (customBin) {
    return resolveConfiguredBinary(customBin, env, platform);
  }

  const runtimeBin = String(extractRuntimeAcpConfig(runtimeConfig)?.bin || '').trim();
  if (runtimeBin) {
    return resolveConfiguredBinary(runtimeBin, env, platform);
  }

  const exeNames = platform === 'win32' ? ['agy.exe', 'agy.cmd', 'agy.bat', 'agy'] : ['agy'];
  const fromPath = findBinaryInPath(exeNames, env);
  if (fromPath) {
    return fromPath;
  }

  for (const candidate of getStandardAgyFallbacks(env, platform)) {
    if (isExistingFile(candidate)) {
      return candidate;
    }
  }

  return '';
}

export function resolveAcpCommand(env = process.env, runtimeConfig = null, platform = process.platform) {
  const runtimeAcp = extractRuntimeAcpConfig(runtimeConfig);
  const file = resolveAcpBinary(env, platform, runtimeAcp);

  let args = Array.isArray(runtimeAcp?.args) ? runtimeAcp.args.map((a) => String(a)) : ['acp', '--stdio'];
  const rawArgs = String(env?.AGY_BOT_ACP_ARGS || '').trim();
  if (rawArgs) {
    try {
      const parsed = JSON.parse(rawArgs);
      if (Array.isArray(parsed)) {
        args = parsed.map((a) => String(a));
      }
    } catch {
      // ignore invalid override JSON and keep lower-precedence args
    }
  }

  const runtimeMaxTurnMs = parseAcpDurationMs(runtimeAcp?.maxTurnMs, 5400000, { allowZero: true });
  const maxTurnMs = parseAcpDurationMs(env?.AGY_BOT_ACP_MAX_TURN_MS, runtimeMaxTurnMs, { allowZero: true });

  return { file, args, maxTurnMs };
}

export function isAcpAvailable(env = process.env, runtimeConfig = null, platform = process.platform) {
  try {
    const { file } = resolveAcpCommand(env, runtimeConfig, platform);
    return isExistingFile(file);
  } catch {
    return false;
  }
}

export function mapAcpModelId(model) {
  const raw = String(model || '').trim();
  if (!raw) return 'gemini-4-hydrogen-medium';
  const lower = raw.toLowerCase();
  if (lower === 'pro' || lower === 'gemini 4 pro') return 'gemini-4-neon-medium';
  if (lower === 'helium' || lower === 'gemini helium') return 'gemini-helium-medium';
  if (lower === 'flash' || lower === 'gemini 4 flash') return 'gemini-4-hydrogen-medium';
  if (lower === 'flash_lite' || lower === 'flash-lite' || lower === 'gemini 4 flash lite') {
    return 'gemini-4-hydrogen-low';
  }
  return raw;
}

const MAX_SAFE_TIMEOUT_MS = 2_147_400_000;

function parseAcpDurationMs(raw, fallback, { allowZero = false, min = 1 } = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  if (parsed === 0) {
    return allowZero ? 0 : fallback;
  }
  return Math.min(MAX_SAFE_TIMEOUT_MS, Math.max(min, parsed));
}

function resolveAcpTurnTimeouts(opts = {}, clientOpts = {}, env = process.env) {
  const effectiveIdleTimeoutMs =
    opts.idleTimeoutMs !== undefined
      ? parseAcpDurationMs(opts.idleTimeoutMs, 300000)
      : opts.timeoutMs !== undefined
        ? parseAcpDurationMs(opts.timeoutMs, 300000)
        : 300000;
  const runtimeAcp = extractRuntimeAcpConfig(clientOpts?.runtimeConfig);
  const runtimeMaxTurnMs = parseAcpDurationMs(runtimeAcp?.maxTurnMs, 5400000, { allowZero: true });
  const envDefaultMaxTurnMs = parseAcpDurationMs(env?.AGY_BOT_ACP_MAX_TURN_MS, runtimeMaxTurnMs, { allowZero: true });
  const clientDefaultMaxTurnMs = parseAcpDurationMs(clientOpts?.maxTurnMs, envDefaultMaxTurnMs, { allowZero: true });
  const effectiveMaxTurnMs = parseAcpDurationMs(opts.maxTurnMs, clientDefaultMaxTurnMs, { allowZero: true });
  const effectiveCancelDrainMs = parseAcpDurationMs(
    opts.cancelDrainTimeoutMs ?? clientOpts.cancelDrainTimeoutMs,
    10000
  );
  const rawDefaultToolIdleMs = Math.max(effectiveIdleTimeoutMs, 900000);
  const defaultToolIdleMs =
    effectiveMaxTurnMs > 0 ? Math.min(effectiveMaxTurnMs, rawDefaultToolIdleMs) : rawDefaultToolIdleMs;
  const rawToolIdleMs = parseAcpDurationMs(opts.toolIdleTimeoutMs, defaultToolIdleMs);
  const effectiveToolIdleTimeoutMs =
    effectiveMaxTurnMs > 0 ? Math.min(effectiveMaxTurnMs, rawToolIdleMs) : rawToolIdleMs;

  return {
    effectiveIdleTimeoutMs,
    effectiveMaxTurnMs,
    effectiveCancelDrainMs,
    effectiveToolIdleTimeoutMs,
  };
}

function makeAbortError(message = 'ACP turn cancelled') {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function makeTimeoutError(timeoutMs, reason = '') {
  const err = new Error(reason || `ACP turn timed out after ${timeoutMs}ms`);
  err.name = 'TimeoutError';
  return err;
}

function makeTransportError(message, kind = 'conn_drop', cause = null) {
  const err = new Error(message);
  err.acpErrorKind = kind;
  if (cause) err.cause = cause;
  return err;
}

function isSessionDeadRpcError(err) {
  return /Session not found|process serving this session exited|session (?:was )?(?:closed|terminated|expired|destroyed)/i.test(
    String(err?.message || '')
  );
}

function classifyAcpError(err) {
  if (err?.acpErrorKind === 'conn_drop') return 'conn_drop';
  if (err?.acpErrorKind === 'closed') return 'closed';
  if (err?.acpErrorKind === 'model_switch_failed') return 'model_switch_failed';
  if (isSessionDeadRpcError(err)) return 'session_dead';
  return 'other';
}

function raceWithSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) {
    promise.catch(() => {});
    return Promise.reject(signal.reason || makeAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason || makeAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

function buildRecoverySystemPrompt(systemPrompt, history) {
  const parts = [];
  if (systemPrompt) {
    parts.push(String(systemPrompt).trim());
  }
  if (Array.isArray(history) && history.length > 0) {
    const lines = [];
    const recent = history.filter(
      (item) =>
        item &&
        item.type !== 'routing_trace' &&
        !item.meta?.error &&
        String(item.content ?? item.text ?? '').trim()
    );
    for (const item of recent.slice(-8)) {
      const speaker = item.role === 'user' ? 'User' : 'Assistant';
      const content = String(item.content ?? item.text ?? '')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 300);
      if (content) {
        lines.push(`- ${speaker}: ${content}`);
      }
    }
    if (lines.length > 0) {
      parts.push(`[Conversation History Summary]\n${lines.join('\n')}`);
    }
  }
  return parts.filter(Boolean).join('\n\n');
}

function formatAcpToolSummary(tc) {
  const name = String(tc?.name || tc?.title || 'tool').trim();
  const args = tc?.args && typeof tc.args === 'object' ? tc.args : {};

  if (name === 'read_file' || name === 'edit_file' || name === 'write_file') {
    const filePath = String(args.Path || args.path || args.file || '').trim();
    if (filePath) return `${name} ${path.basename(filePath)}`;
    return name;
  }
  if (name === 'run_command') {
    const label = String(args.toolSummary || args.CommandLine || args.command || '').trim();
    if (label) return `run_command ${label.slice(0, 60)}`;
    return name;
  }
  if (name === 'search_web' || name === 'web_search') {
    const query = String(args.query || args.q || '').trim();
    if (query) return `${name} ${query.slice(0, 60)}`;
    return name;
  }
  if (tc?.title && tc.title !== name) {
    return `${name} ${String(tc.title).slice(0, 60)}`.trim();
  }
  return name;
}

function normalizeUsage(rawUsage, fallbackUsed = 0, contextWindow = 0) {
  if (!rawUsage || typeof rawUsage !== 'object') {
    if (fallbackUsed > 0) {
      return {
        inputTokens: fallbackUsed,
        outputTokens: 0,
        cacheReadTokens: 0,
        contextUsed: fallbackUsed,
        contextWindow: contextWindow > 0 ? contextWindow : 0,
      };
    }
    return null;
  }
  return {
    inputTokens: Number(rawUsage.inputTokens ?? rawUsage.input_tokens ?? fallbackUsed ?? 0),
    outputTokens: Number(rawUsage.outputTokens ?? rawUsage.output_tokens ?? 0),
    cacheReadTokens: Number(
      rawUsage.cachedReadTokens ?? rawUsage.cacheReadTokens ?? rawUsage.cache_read_tokens ?? 0
    ),
    thoughtTokens: Number(rawUsage.thoughtTokens ?? rawUsage.thought_tokens ?? 0),
    totalTokens: Number(rawUsage.totalTokens ?? rawUsage.total_tokens ?? 0),
    contextUsed: fallbackUsed > 0 ? fallbackUsed : 0,
    contextWindow: contextWindow > 0 ? contextWindow : 0,
  };
}

const DEFAULT_ACP_MAX_WARM_SESSIONS = 6;
const MAX_ACP_WARM_SESSIONS = 128;
const DEFAULT_ACP_SESSION_IDLE_TTL_MS = 30 * 60 * 1000;
const MAX_ACP_TIMER_MS = 2_147_400_000;

function parseBoundedWarmPoolInt(raw, fallback, { min = 1, max = MAX_ACP_TIMER_MS, allowZero = true } = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  if (parsed === 0) return allowZero ? 0 : fallback;
  return Math.max(min, Math.min(max, Math.floor(parsed)));
}

export function resolveAcpWarmPoolConfig(clientOpts = {}, env = process.env) {
  const rawMax =
    clientOpts.maxWarmSessions !== undefined ? clientOpts.maxWarmSessions : env?.AGY_BOT_ACP_MAX_WARM_SESSIONS;
  const rawTtl =
    clientOpts.sessionIdleTtlMs !== undefined ? clientOpts.sessionIdleTtlMs : env?.AGY_BOT_ACP_SESSION_IDLE_TTL_MS;
  return {
    maxWarmSessions: parseBoundedWarmPoolInt(rawMax, DEFAULT_ACP_MAX_WARM_SESSIONS, {
      min: 1,
      max: MAX_ACP_WARM_SESSIONS,
      allowZero: true,
    }),
    sessionIdleTtlMs: parseBoundedWarmPoolInt(rawTtl, DEFAULT_ACP_SESSION_IDLE_TTL_MS, {
      min: 1,
      max: MAX_ACP_TIMER_MS,
      allowZero: true,
    }),
  };
}

export function createAcpClient(clientOpts = {}) {
  let child = null;
  let lastSpawnedProc = null;
  let initPromise = null;
  let closed = false;
  let seq = 0;
  let accessSeq = 0;
  let stdoutBuf = '';
  let cachedModels = [];
  let cachedTier = null;
  let respawnCount = 0;
  let hadPreviousChild = false;
  let lastExitReason = null;
  let lastExitAt = null;
  let setModelUnsupported = false;
  let evictedLruCount = 0;
  let evictedIdleCount = 0;
  let idleSweepTimer = null;

  const warmPoolConfig = resolveAcpWarmPoolConfig(clientOpts, clientOpts.env || process.env);
  const nowFn = typeof clientOpts.nowFn === 'function' ? clientOpts.nowFn : () => Date.now();

  const pendingRpcs = new Map();
  const sessions = new Map();
  const sessionQueues = new Map();
  const sessionListeners = new Map();
  const preparingSessions = new Map();

  function acquirePreparing(sessionId) {
    if (!sessionId) return;
    preparingSessions.set(sessionId, (preparingSessions.get(sessionId) || 0) + 1);
  }

  function releasePreparing(sessionId) {
    if (!sessionId) return;
    const count = (preparingSessions.get(sessionId) || 0) - 1;
    if (count > 0) {
      preparingSessions.set(sessionId, count);
    } else {
      preparingSessions.delete(sessionId);
    }
  }

  function getOrCreateSession(sessionId) {
    let entry = sessions.get(sessionId);
    if (!entry) {
      entry = {
        loaded: false,
        model: null,
        failedModel: null,
        mode: null,
        phase: 'idle',
        drainPromise: null,
        poisoned: false,
        contextUsed: 0,
        contextWindow: 0,
        lastUsedAt: nowFn(),
        lastUsedSeq: ++accessSeq,
      };
      sessions.set(sessionId, entry);
    }
    return entry;
  }

  function touchSession(sessionId) {
    const entry = sessions.get(sessionId);
    if (!entry) return null;
    entry.lastUsedAt = nowFn();
    entry.lastUsedSeq = ++accessSeq;
    return entry;
  }

  function isSessionEvictable(sessionId, entry) {
    return Boolean(
      entry &&
        entry.loaded &&
        entry.phase === 'idle' &&
        !entry.drainPromise &&
        !sessionListeners.has(sessionId) &&
        !preparingSessions.has(sessionId)
    );
  }

  function stopIdleSweepTimer() {
    if (idleSweepTimer) {
      clearInterval(idleSweepTimer);
      idleSweepTimer = null;
    }
  }

  function countLoadedSessions() {
    let count = 0;
    for (const entry of sessions.values()) {
      if (entry?.loaded) count += 1;
    }
    return count;
  }

  function ensureIdleSweepTimer() {
    if (closed || warmPoolConfig.sessionIdleTtlMs <= 0) {
      stopIdleSweepTimer();
      return;
    }
    if (countLoadedSessions() === 0) {
      stopIdleSweepTimer();
      return;
    }
    if (idleSweepTimer) return;
    const intervalMs = Math.min(Math.max(25, Math.floor(warmPoolConfig.sessionIdleTtlMs / 2)), 60_000);
    idleSweepTimer = setInterval(() => {
      evictIdleSessions(nowFn());
    }, intervalMs);
    idleSweepTimer.unref?.();
  }

  function evictWarmSession(sessionId, reason) {
    sessions.delete(sessionId);
    if (reason === 'idle_ttl') evictedIdleCount += 1;
    else if (reason === 'lru') evictedLruCount += 1;
    if (typeof clientOpts.onSessionEvict === 'function') {
      try {
        clientOpts.onSessionEvict({ sessionId, reason });
      } catch {
        // ignore observer errors
      }
    }
  }

  function evictIdleSessions(nowMs = nowFn(), excludeSessionId = null) {
    if (warmPoolConfig.sessionIdleTtlMs <= 0) return 0;
    let evicted = 0;
    for (const [sid, entry] of Array.from(sessions.entries())) {
      if (sid === excludeSessionId) continue;
      if (!isSessionEvictable(sid, entry)) continue;
      if (nowMs - (entry.lastUsedAt || 0) >= warmPoolConfig.sessionIdleTtlMs) {
        evictWarmSession(sid, 'idle_ttl');
        evicted += 1;
      }
    }
    if (countLoadedSessions() === 0) {
      stopIdleSweepTimer();
    }
    return evicted;
  }

  function evictLruSessions(excludeSessionId = null) {
    if (warmPoolConfig.maxWarmSessions <= 0) return 0;
    let loadedCount = countLoadedSessions();
    if (loadedCount <= warmPoolConfig.maxWarmSessions) return 0;
    const candidates = [];
    for (const [sid, entry] of sessions.entries()) {
      if (sid === excludeSessionId) continue;
      if (!isSessionEvictable(sid, entry)) continue;
      candidates.push({ sid, lastUsedAt: entry.lastUsedAt || 0, lastUsedSeq: entry.lastUsedSeq || 0 });
    }
    candidates.sort((a, b) => a.lastUsedAt - b.lastUsedAt || a.lastUsedSeq - b.lastUsedSeq);
    let evicted = 0;
    for (const c of candidates) {
      if (loadedCount <= warmPoolConfig.maxWarmSessions) break;
      evictWarmSession(c.sid, 'lru');
      loadedCount -= 1;
      evicted += 1;
    }
    if (loadedCount === 0) {
      stopIdleSweepTimer();
    }
    return evicted;
  }

  function enforceWarmPoolLimits(excludeSessionId = null) {
    evictIdleSessions(nowFn(), excludeSessionId);
    evictLruSessions(excludeSessionId);
    ensureIdleSweepTimer();
  }

  function recordLoadedSession(sessionId, res) {
    const entry = getOrCreateSession(sessionId);
    entry.loaded = true;
    entry.poisoned = false;
    entry.failedModel = null;
    entry.lastUsedAt = nowFn();
    entry.lastUsedSeq = ++accessSeq;
    cacheSessionMetadata(res);
    if (res?.models?.currentModelId) {
      entry.model = res.models.currentModelId;
    }
    if (res?.modes?.currentModeId) {
      entry.mode = res.modes.currentModeId;
    }
    enforceWarmPoolLimits(sessionId);
    return entry;
  }

  function evictSession(sessionId, { poisoned = false } = {}) {
    if (!sessionId) return;
    sessions.set(sessionId, {
      loaded: false,
      model: null,
      failedModel: null,
      mode: null,
      phase: 'idle',
      drainPromise: null,
      poisoned,
      contextUsed: 0,
      contextWindow: 0,
      lastUsedAt: nowFn(),
      lastUsedSeq: ++accessSeq,
    });
    if (countLoadedSessions() === 0) {
      stopIdleSweepTimer();
    }
  }

  function isChildAlive(proc = child) {
    return Boolean(
      proc &&
        !proc.killed &&
        proc.exitCode === null &&
        proc.signalCode === null &&
        proc.stdin &&
        !proc.stdin.destroyed &&
        !proc.stdin.writableEnded &&
        proc.stdin.writable
    );
  }

  async function drainSessionIfCancelling(sessionId) {
    const state = sessionId ? sessions.get(sessionId) : null;
    if (state?.drainPromise) {
      await state.drainPromise;
    }
  }

  function getBinaryConfig() {
    const baseEnv = clientOpts.env || process.env;
    const resolved = resolveAcpCommand(baseEnv, clientOpts.runtimeConfig);
    return {
      file: clientOpts.bin || resolved.file,
      args: Array.isArray(clientOpts.args) ? clientOpts.args : resolved.args,
      env: baseEnv,
    };
  }

function cloneAcpError(err, fallbackMessage = 'ACP server process closed') {
  const cloned = new Error(err?.message || fallbackMessage);
  if (err?.name && err.name !== 'Error') cloned.name = err.name;
  if (err?.code !== undefined) cloned.code = err.code;
  if (err?.data !== undefined) cloned.data = err.data;
  if (err?.acpErrorKind) cloned.acpErrorKind = err.acpErrorKind;
  if (err?.cause) cloned.cause = err.cause;
  return cloned;
}

function rejectAllPending(err) {
    for (const [id, entry] of pendingRpcs.entries()) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.reject(cloneAcpError(err));
      pendingRpcs.delete(id);
    }
  }

  function teardownChild(proc, err, { kind = 'conn_drop', kill = true } = {}) {
    const transportErr = err?.acpErrorKind
      ? err
      : makeTransportError(err?.message || 'ACP server process closed', kind, err || null);
    if (!proc || child === proc) {
      child = null;
      initPromise = null;
      stdoutBuf = '';
      setModelUnsupported = false;
      stopIdleSweepTimer();
      preparingSessions.clear();
      sessions.clear();
      rejectAllPending(transportErr);
    }
    if (kill && proc && !proc.killed && proc.exitCode === null && proc.signalCode === null) {
      try {
        proc.kill('SIGTERM');
      } catch {}
    }
    return transportErr;
  }

  function writeJsonRpc(payload) {
    if (!isChildAlive(child)) {
      throw makeTransportError('ACP process stdin is unavailable', 'conn_drop');
    }
    try {
      child.stdin.write(`${JSON.stringify(payload)}\n`);
    } catch (err) {
      throw teardownChild(
        child,
        makeTransportError(`ACP process stdin is unavailable: ${err?.message || err}`, 'conn_drop', err),
        { kind: 'conn_drop', kill: true }
      );
    }
  }

  function sendNotification(method, params) {
    try {
      if (isChildAlive(child)) {
        writeJsonRpc({ jsonrpc: '2.0', method, params });
      }
    } catch {
      // best-effort notification
    }
  }

  function sendRequest(method, params, timeoutMs = 60000) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      let timer = null;
      if (timeoutMs > 0 && Number.isFinite(timeoutMs)) {
        timer = setTimeout(() => {
          pendingRpcs.delete(id);
          reject(new Error(`ACP RPC timeout (${method}) after ${timeoutMs}ms`));
        }, timeoutMs);
        timer.unref?.();
      }

      pendingRpcs.set(id, { resolve, reject, timer, method });
      try {
        writeJsonRpc({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        if (timer) clearTimeout(timer);
        pendingRpcs.delete(id);
        reject(err);
      }
    });
  }

  function handleIncomingLine(line) {
    if (!line) return;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }

    // Response to one of our outgoing requests
    if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) {
      const entry = pendingRpcs.get(msg.id);
      if (!entry) return;
      pendingRpcs.delete(msg.id);
      if (entry.timer) clearTimeout(entry.timer);
      if (msg.error) {
        const err = new Error(msg.error.message || `ACP error ${msg.error.code || ''}`.trim());
        err.code = msg.error.code;
        err.data = msg.error.data;
        entry.reject(err);
      } else {
        entry.resolve(msg.result);
      }
      return;
    }

    // Server -> Client RPC Request (e.g. session/request_permission)
    if (msg.id !== undefined && msg.method) {
      if (msg.method === 'session/request_permission') {
        const sessionId = msg.params?.sessionId;
        const listener = sessionId ? sessionListeners.get(sessionId) : null;
        if (listener && typeof listener.onPermission === 'function') {
          Promise.resolve(listener.onPermission(msg.params))
            .then((decision) => {
              if (decision && decision.optionId && !decision.cancelled) {
                writeJsonRpc({
                  jsonrpc: '2.0',
                  id: msg.id,
                  result: { outcome: { outcome: 'selected', optionId: decision.optionId } },
                });
              } else {
                writeJsonRpc({
                  jsonrpc: '2.0',
                  id: msg.id,
                  result: { outcome: { outcome: 'cancelled' } },
                });
              }
            })
            .catch(() => {
              try {
                writeJsonRpc({
                  jsonrpc: '2.0',
                  id: msg.id,
                  result: { outcome: { outcome: 'cancelled' } },
                });
              } catch {
                // ignore write failure if process exited
              }
            });
        } else {
          try {
            writeJsonRpc({
              jsonrpc: '2.0',
              id: msg.id,
              result: { outcome: { outcome: 'cancelled' } },
            });
          } catch {
            // ignore
          }
        }
        return;
      }

      // Unknown server-to-client request -> reply method not found
      try {
        writeJsonRpc({
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32601, message: `Unsupported client method: ${msg.method}` },
        });
      } catch {
        // ignore
      }
      return;
    }

    // Notification (session/update)
    if (msg.method === 'session/update') {
      const sessionId = msg.params?.sessionId;
      const listener = sessionId ? sessionListeners.get(sessionId) : null;
      if (listener && typeof listener.onUpdate === 'function') {
        listener.onUpdate(msg.params?.update);
      }
    }
  }

  async function ensureInitialized() {
    if (closed) {
      throw makeTransportError('ACP client closed', 'closed');
    }
    if (child !== null && !isChildAlive(child)) {
      teardownChild(child, makeTransportError('ACP child process unavailable', 'conn_drop'), {
        kind: 'conn_drop',
        kill: true,
      });
    }
    if (initPromise) return initPromise;

    let spawnedProc = null;
    const currentInit = Promise.resolve()
      .then(async () => {
        const { file, args, env } = getBinaryConfig();
        if (!isExistingFile(file)) {
          throw new Error('ACP binary (agy) not found in PATH or standard Antigravity install paths');
        }

        let spawnEnv = env;
        if (!clientOpts.env) {
          const proxyGetter =
            typeof clientOpts.getProxyConfig === 'function'
              ? clientOpts.getProxyConfig
              : defaultProxyConfigGetter;
          let rawProxyCfg = null;
          if (proxyGetter) {
            try {
              rawProxyCfg = proxyGetter();
            } catch {
              rawProxyCfg = null;
            }
          }
          const proxyResolution = await resolveEffectiveAcpProxy(rawProxyCfg, env);
          spawnEnv = buildAcpChildEnv(env, proxyResolution);
        }

        if (closed || initPromise !== currentInit) {
          throw makeTransportError('ACP client closed', 'closed');
        }
      if (hadPreviousChild) {
        respawnCount += 1;
      }
      hadPreviousChild = true;

      const spawnOpts = {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: spawnEnv,
        ...(process.platform === 'win32' && /\.(cmd|bat)$/i.test(file) ? { shell: true } : {}),
      };
      const proc = spawn(file, args, spawnOpts);
      spawnedProc = proc;
      child = proc;
      lastSpawnedProc = proc;

      let stderrTail = '';
      proc.stderr.on('data', (chunk) => {
        stderrTail = (stderrTail + chunk.toString()).slice(-1500);
      });

      proc.stdout.on('data', (chunk) => {
        if (child !== proc) return;
        stdoutBuf += chunk.toString();
        let idx;
        while ((idx = stdoutBuf.indexOf('\n')) !== -1) {
          const line = stdoutBuf.slice(0, idx).trim();
          stdoutBuf = stdoutBuf.slice(idx + 1);
          handleIncomingLine(line);
        }
      });

      proc.stdin.on('error', (err) => {
        if (child === proc) {
          teardownChild(
            proc,
            makeTransportError(`ACP process stdin is unavailable: ${err?.message || err}`, 'conn_drop', err),
            { kind: 'conn_drop', kill: true }
          );
        }
      });

      proc.on('error', (err) => {
        if (child === proc) {
          teardownChild(
            proc,
            makeTransportError(err?.message || 'ACP child process error', 'conn_drop', err),
            { kind: 'conn_drop', kill: true }
          );
        }
      });

      proc.on('exit', (code, sig) => {
        const reason = stderrTail.trim()
          ? `ACP server exited (${code ?? sig}): ${stderrTail.trim().slice(-240)}`
          : `ACP server exited (${code ?? sig})`;
        if (child === proc || lastSpawnedProc === proc) {
          lastExitReason = reason;
          lastExitAt = new Date().toISOString();
        }
        if (child === proc) {
          teardownChild(proc, makeTransportError(reason, 'conn_drop'), { kind: 'conn_drop', kill: false });
        }
      });

      await sendRequest(
        'initialize',
        {
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: false, writeTextFile: false },
            terminal: false,
          },
          clientInfo: {
            name: 'agy-bot-acp',
            version: ACP_CLIENT_VERSION,
          },
        },
        20000
      );
      })
      .catch((err) => {
      if (initPromise === currentInit) {
        initPromise = null;
      }
      if (spawnedProc && child === spawnedProc) {
        teardownChild(spawnedProc, err, { kind: 'conn_drop', kill: true });
      }
      throw err;
    });

    initPromise = currentInit;
    return currentInit;
  }

  function cacheSessionMetadata(res) {
    if (Array.isArray(res?.models?.availableModels) && res.models.availableModels.length > 0) {
      cachedModels = res.models.availableModels.map((m) => ({
        modelId: m.modelId,
        name: m.name || m.modelId,
      }));
    }
    if (res?._meta?.antigravity?.tier) {
      cachedTier = res._meta.antigravity.tier;
    }
  }

  async function ensureSession({ bot, systemPrompt, history, cwd, signal }) {
    if (signal?.aborted) {
      throw signal.reason || makeAbortError();
    }
    const workdir = cwd || process.cwd();
    const existingId = bot?.agyConversationId ? String(bot.agyConversationId).trim() : '';
    evictIdleSessions(nowFn());
    const existingEntry = existingId ? sessions.get(existingId) : null;
    const isPoisoned = Boolean(existingEntry?.poisoned);

    if (existingId && !isPoisoned && existingEntry?.loaded) {
      acquirePreparing(existingId);
      touchSession(existingId);
      return { sessionId: existingId, reused: true };
    }

    if (existingId && !isPoisoned) {
      try {
        const resumed = await raceWithSignal(
          sendRequest('session/resume', { sessionId: existingId, cwd: workdir, mcpServers: [] }, 20000),
          signal
        );
        acquirePreparing(existingId);
        recordLoadedSession(existingId, resumed);
        return { sessionId: existingId, reused: true };
      } catch (err) {
        if (signal?.aborted) {
          throw signal.reason || makeAbortError();
        }
        const errKind = classifyAcpError(err);
        if (errKind === 'conn_drop' || errKind === 'closed') {
          throw err;
        }
        if (err?.code === -32601 || /not implemented|unsupported/i.test(String(err?.message || ''))) {
          try {
            const loaded = await raceWithSignal(
              sendRequest('session/load', { sessionId: existingId, cwd: workdir, mcpServers: [] }, 20000),
              signal
            );
            acquirePreparing(existingId);
            recordLoadedSession(existingId, loaded);
            return { sessionId: existingId, reused: true };
          } catch (loadErr) {
            if (signal?.aborted) {
              throw signal.reason || makeAbortError();
            }
            const loadKind = classifyAcpError(loadErr);
            if (loadKind === 'conn_drop' || loadKind === 'closed') {
              throw loadErr;
            }
          }
        }
      }
    }

    if (signal?.aborted) {
      throw signal.reason || makeAbortError();
    }

    const recoveryPrompt = existingId
      ? buildRecoverySystemPrompt(systemPrompt, history)
      : String(systemPrompt || '').trim();

    const meta = recoveryPrompt
      ? { antigravity: { systemPrompt: { append: recoveryPrompt } } }
      : undefined;

    const created = await raceWithSignal(
      sendRequest(
        'session/new',
        {
          cwd: workdir,
          mcpServers: [],
          ...(meta ? { _meta: meta } : {}),
        },
        25000
      ),
      signal
    );

    const sessionId = created?.sessionId;
    if (!sessionId) {
      throw new Error('ACP session/new returned no sessionId');
    }

    if (existingId && existingId !== sessionId && isPoisoned) {
      sessions.delete(existingId);
    }
    acquirePreparing(sessionId);
    recordLoadedSession(sessionId, created);
    return { sessionId, reused: false };
  }

  async function syncModelAndMode(sessionId, bot, signal, { reused = false } = {}) {
    const entry = getOrCreateSession(sessionId);
    const targetModel = mapAcpModelId(bot?.model);
    if (targetModel && !setModelUnsupported && entry.model !== targetModel && entry.failedModel !== targetModel) {
      try {
        await raceWithSignal(sendRequest('session/set_model', { sessionId, modelId: targetModel }, 10000), signal);
        entry.model = targetModel;
        entry.failedModel = null;
      } catch (err) {
        if (signal?.aborted) {
          throw signal.reason || makeAbortError();
        }
        const kind = classifyAcpError(err);
        if (kind === 'conn_drop' || kind === 'closed' || kind === 'session_dead') {
          throw err;
        }
        const isMethodUnsupported =
          err?.code === -32601 || /method not found|not implemented|unsupported method/i.test(String(err?.message || ''));
        if (isMethodUnsupported) {
          setModelUnsupported = true;
          console.warn(
            `[agy-bot/acp] session/set_model is unsupported by ACP server (${err?.message || err}); skipping in-place model switches for this process.`
          );
        } else {
          console.warn(
            `[agy-bot/acp] session/set_model failed on ${reused ? 'warm' : 'fresh'} session ${sessionId} (target=${targetModel}, current=${entry.model || 'unknown'}): ${err?.message || err}`
          );
          if (reused) {
            throw makeTransportError(
              `ACP session/set_model failed on warm session for ${targetModel}: ${err?.message || err}`,
              'model_switch_failed'
            );
          }
          entry.failedModel = targetModel;
        }
      }
    }

    if (signal?.aborted) {
      throw signal.reason || makeAbortError();
    }

    const targetMode = bot?.mode === 'strict' ? 'default' : 'auto';
    if (entry.mode !== targetMode) {
      try {
        await raceWithSignal(sendRequest('session/set_mode', { sessionId, modeId: targetMode }, 10000), signal);
        entry.mode = targetMode;
      } catch (err) {
        if (signal?.aborted) {
          throw signal.reason || makeAbortError();
        }
        const kind = classifyAcpError(err);
        if (kind === 'conn_drop' || kind === 'closed' || kind === 'session_dead') {
          throw err;
        }
      }
    }
  }

  async function prepareSession({ bot, systemPrompt, history, cwd, signal }) {
    if (signal?.aborted) {
      return { ok: false, error: signal.reason || makeAbortError(), sessionId: null };
    }
    const preExistingId = bot?.agyConversationId ? String(bot.agyConversationId).trim() : '';
    let sessionId = null;
    try {
      if (preExistingId) {
        await raceWithSignal(drainSessionIfCancelling(preExistingId), signal);
        if (signal?.aborted) {
          throw signal.reason || makeAbortError();
        }
      }

      await raceWithSignal(ensureInitialized(), signal);
      const ensured = await ensureSession({ bot, systemPrompt, history, cwd, signal });
      sessionId = ensured.sessionId;
      await raceWithSignal(drainSessionIfCancelling(sessionId), signal);
      if (signal?.aborted) {
        throw signal.reason || makeAbortError();
      }
      await syncModelAndMode(sessionId, bot, signal, { reused: ensured.reused });
      if (signal?.aborted) {
        throw signal.reason || makeAbortError();
      }
      return { ok: true, sessionId };
    } catch (error) {
      if (sessionId) {
        const errKind = !signal?.aborted ? classifyAcpError(error) : 'other';
        if (errKind === 'session_dead') {
          evictSession(sessionId, { poisoned: false });
        } else if (errKind === 'model_switch_failed') {
          evictSession(sessionId, { poisoned: true });
        }
        releasePreparing(sessionId);
        enforceWarmPoolLimits();
      }
      return { ok: false, error, sessionId };
    }
  }

  async function executePromptTurn({
    sessionId,
    bot,
    userPrompt,
    signal,
    timeouts,
    onProgress,
    onPermissionRequest,
  }) {
    if (signal?.aborted) {
      releasePreparing(sessionId);
      enforceWarmPoolLimits();
      throw signal.reason || makeAbortError();
    }

    const sessionEntry = getOrCreateSession(sessionId);
    sessionEntry.phase = 'running';
    sessionEntry.drainPromise = null;
    sessionEntry.poisoned = false;
    sessionEntry.lastUsedAt = nowFn();
    sessionEntry.lastUsedSeq = ++accessSeq;
    releasePreparing(sessionId);

    let partialText = '';
    let thinking = '';
    let usedTokens = sessionEntry.contextUsed || 0;
    let contextWindowSize = sessionEntry.contextWindow || 0;
    const toolMap = new Map();
    const toolOrder = [];
    let settled = false;
    let timeoutError = null;
    let onAbort = null;
    let idleHandle = null;
    let maxTurnHandle = null;
    let promptRpcPromise = null;
    let promptSettled = false;
    let waitPhase = 'waiting_model';

    const buildProgressPayload = (status) => {
      const toolCalls = toolOrder.map((id) => toolMap.get(id)).filter(Boolean);
      const completedToolCount = toolCalls.filter((t) => t.status === 'completed').length;
      return {
        status,
        toolCalls,
        partialText,
        thinking,
        steps: [],
        completedToolCount,
        model: sessions.get(sessionId)?.model || mapAcpModelId(bot?.model),
        usage:
          usedTokens > 0
            ? {
                inputTokens: usedTokens,
                outputTokens: 0,
                cacheReadTokens: 0,
                contextUsed: usedTokens,
                contextWindow: contextWindowSize,
              }
            : null,
      };
    };

    const hasActiveTools = () =>
      Array.from(toolMap.values()).some(
        (t) => !TERMINAL_TOOL_STATUSES.has(String(t?.status || '').toLowerCase())
      );

    const pauseIdleWatchdog = () => {
      if (idleHandle) {
        clearTimeout(idleHandle);
        idleHandle = null;
      }
    };

    let rejectTimeout = null;
    const timeoutPromise = new Promise((_, reject) => {
      rejectTimeout = reject;
    });

    const triggerTimeout = (err) => {
      if (settled) return;
      settled = true;
      timeoutError = err;
      pauseIdleWatchdog();
      if (maxTurnHandle) clearTimeout(maxTurnHandle);
      sendNotification('session/cancel', { sessionId });
      rejectTimeout(err);
    };

    const resetIdleWatchdog = () => {
      pauseIdleWatchdog();
      if (settled || waitPhase === 'waiting_permission') return;
      const limitMs =
        waitPhase === 'waiting_tool' ? timeouts.effectiveToolIdleTimeoutMs : timeouts.effectiveIdleTimeoutMs;
      const msg =
        waitPhase === 'waiting_tool'
          ? `ACP tool call stalled after ${limitMs}ms without activity`
          : `ACP turn stalled after ${limitMs}ms without activity`;
      idleHandle = setTimeout(() => {
        triggerTimeout(makeTimeoutError(limitMs, msg));
      }, limitMs);
      idleHandle.unref?.();
    };

    const abortPromise = new Promise((_, reject) => {
      onAbort = () => {
        if (settled) return;
        settled = true;
        sendNotification('session/cancel', { sessionId });
        reject(timeoutError || signal?.reason || makeAbortError());
      };
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });

    onProgress?.(buildProgressPayload('running'));

    if (timeouts.effectiveMaxTurnMs > 0) {
      maxTurnHandle = setTimeout(() => {
        triggerTimeout(makeTimeoutError(timeouts.effectiveMaxTurnMs));
      }, timeouts.effectiveMaxTurnMs);
      maxTurnHandle.unref?.();
    }

    resetIdleWatchdog();

    sessionListeners.set(sessionId, {
      onUpdate(update) {
        if (!update || typeof update !== 'object') return;
        const kind = update.sessionUpdate;

        if (kind === 'agent_thought_chunk') {
          if (waitPhase !== 'waiting_permission') {
            waitPhase = 'waiting_model';
          }
          const chunkText = String(update.content?.text || '');
          if (chunkText) {
            thinking += chunkText;
            onProgress?.(buildProgressPayload('thinking'));
          }
        } else if (kind === 'agent_message_chunk') {
          if (waitPhase !== 'waiting_permission') {
            waitPhase = 'waiting_model';
          }
          const chunkText = String(update.content?.text || '');
          if (chunkText) {
            partialText += chunkText;
            onProgress?.(buildProgressPayload('streaming'));
          }
        } else if (kind === 'tool_call' || kind === 'tool_call_update') {
          const tcId = String(update.toolCallId || `tc_${toolOrder.length + 1}`);
          const prev = toolMap.get(tcId) || { id: tcId, name: 'tool', args: {}, status: 'in_progress' };
          const next = {
            ...prev,
            name: update.name || prev.name,
            args: update.args && typeof update.args === 'object' ? update.args : prev.args,
            title: update.title || prev.title,
            status: update.status || prev.status,
          };
          next.summary = formatAcpToolSummary(next);
          if (!toolMap.has(tcId)) {
            toolOrder.push(tcId);
          }
          toolMap.set(tcId, next);
          if (waitPhase !== 'waiting_permission') {
            waitPhase = hasActiveTools() ? 'waiting_tool' : 'waiting_model';
          }
          onProgress?.(buildProgressPayload('tool_use'));
        } else if (kind === 'usage_update') {
          if (typeof update.used === 'number' && update.used >= 0) {
            usedTokens = update.used;
            sessionEntry.contextUsed = update.used;
          }
          const rawSize = update.size ?? update.limit ?? update.contextWindow ?? update.maxTokens;
          if (typeof rawSize === 'number' && rawSize > 0) {
            contextWindowSize = rawSize;
            sessionEntry.contextWindow = rawSize;
          }
        }

        if (kind) {
          resetIdleWatchdog();
        }
      },
      async onPermission(params) {
        waitPhase = 'waiting_permission';
        pauseIdleWatchdog();
        try {
          if (typeof onPermissionRequest === 'function') {
            return await onPermissionRequest({
              sessionId,
              toolCall: params?.toolCall || null,
              options: Array.isArray(params?.options) ? params.options : [],
              signal,
            });
          }
          const options = Array.isArray(params?.options) ? params.options : [];
          const allowOpt =
            options.find((o) => /allow/i.test(String(o?.kind || o?.optionId || o?.name || ''))) ||
            options[0];
          return allowOpt?.optionId ? { optionId: allowOpt.optionId } : { cancelled: true };
        } finally {
          waitPhase = hasActiveTools() ? 'waiting_tool' : 'waiting_model';
          resetIdleWatchdog();
        }
      },
    });

    try {
      promptRpcPromise = sendRequest(
        'session/prompt',
        {
          sessionId,
          prompt: [{ type: 'text', text: String(userPrompt || '') }],
        },
        timeouts.effectiveMaxTurnMs > 0 ? timeouts.effectiveMaxTurnMs + 5000 : 0
      );
      promptRpcPromise.then(
        () => {
          promptSettled = true;
        },
        () => {
          promptSettled = true;
        }
      );

      const promptRes = await Promise.race([promptRpcPromise, abortPromise, timeoutPromise]);
      settled = true;
      const toolCalls = toolOrder.map((id) => toolMap.get(id)).filter(Boolean);
      const completedToolCount = toolCalls.filter((t) => t.status === 'completed').length;

      return {
        ok: true,
        result: {
          text: partialText.trim(),
          thinking: thinking.trim(),
          steps: [],
          toolCalls,
          completedToolCount,
          conversationId: sessionId,
          model: sessions.get(sessionId)?.model || mapAcpModelId(bot?.model),
          usage: normalizeUsage(promptRes?.usage, usedTokens, contextWindowSize),
          stopReason: promptRes?.stopReason || 'end_turn',
        },
      };
    } catch (err) {
      const toolCalls = toolOrder.map((id) => toolMap.get(id)).filter(Boolean);
      const completedToolCount = toolCalls.filter((t) => t.status === 'completed').length;
      const lastTool = toolCalls.length
        ? toolCalls[toolCalls.length - 1].summary || toolCalls[toolCalls.length - 1].name
        : null;
      const errKind = !signal?.aborted ? classifyAcpError(err) : 'other';
      if (errKind === 'session_dead') {
        evictSession(sessionId, { poisoned: false });
      }
      const hasSideEffects = toolOrder.length > 0 || partialText.length > 0;
      const partialProgress = {
        conversationId: sessionId,
        sessionEvicted: errKind === 'session_dead',
        completedToolCount,
        totalToolCount: toolCalls.length,
        lastTool,
        partialText: partialText.slice(-400),
      };
      return { ok: false, error: err, hasSideEffects, partialProgress };
    } finally {
      settled = true;
      pauseIdleWatchdog();
      if (maxTurnHandle) clearTimeout(maxTurnHandle);
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
      sessionListeners.delete(sessionId);

      if (promptRpcPromise && !promptSettled) {
        const activePrompt = promptRpcPromise;
        const drainPromise = Promise.race([
          activePrompt.then(
            () => ({ drained: true }),
            () => ({ drained: true })
          ),
          new Promise((resolve) => {
            const t = setTimeout(() => resolve({ drained: false }), timeouts.effectiveCancelDrainMs);
            t.unref?.();
          }),
        ]).then((outcome) => {
          const cur = sessions.get(sessionId);
          if (cur && cur.drainPromise === drainPromise) {
            if (outcome.drained) {
              cur.phase = 'idle';
              cur.drainPromise = null;
              cur.poisoned = false;
              cur.lastUsedAt = nowFn();
              cur.lastUsedSeq = ++accessSeq;
              enforceWarmPoolLimits();
            } else {
              evictSession(sessionId, { poisoned: true });
              enforceWarmPoolLimits();
            }
          }
        });
        const cur = getOrCreateSession(sessionId);
        cur.phase = 'cancelling';
        cur.drainPromise = drainPromise;
        cur.poisoned = false;
      } else {
        const cur = sessions.get(sessionId);
        if (cur?.phase === 'running') {
          cur.phase = 'idle';
          cur.drainPromise = null;
          cur.lastUsedAt = nowFn();
          cur.lastUsedSeq = ++accessSeq;
          enforceWarmPoolLimits(sessionId);
        } else {
          enforceWarmPoolLimits();
        }
      }
    }
  }

  function enqueueForSession(queueKey, taskFn) {
    const prev = sessionQueues.get(queueKey) || Promise.resolve();
    const next = prev.then(taskFn, taskFn);
    sessionQueues.set(queueKey, next.catch(() => {}));
    return next;
  }

  async function runTurn({
    bot,
    systemPrompt = '',
    history = [],
    userPrompt,
    cwd,
    onProgress,
    onPermissionRequest,
    signal,
    timeoutMs,
    idleTimeoutMs,
    toolIdleTimeoutMs,
    maxTurnMs,
    cancelDrainTimeoutMs,
  }) {
    if (signal?.aborted) {
      throw signal.reason || makeAbortError();
    }

    const timeouts = resolveAcpTurnTimeouts(
      { timeoutMs, idleTimeoutMs, toolIdleTimeoutMs, maxTurnMs, cancelDrainTimeoutMs },
      clientOpts,
      clientOpts.env || process.env
    );
    const preExistingId = bot?.agyConversationId ? String(bot.agyConversationId).trim() : '';
    const queueKey = bot?.id || preExistingId || 'default';

    return enqueueForSession(queueKey, async () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const prepared = await prepareSession({ bot, systemPrompt, history, cwd, signal });
        let outcome;
        if (!prepared.ok) {
          outcome = {
            ok: false,
            error: prepared.error,
            sessionId: prepared.sessionId,
            hasSideEffects: false,
            partialProgress: null,
          };
        } else {
          const promptOutcome = await executePromptTurn({
            sessionId: prepared.sessionId,
            bot,
            userPrompt,
            signal,
            timeouts,
            onProgress,
            onPermissionRequest,
          });
          if (promptOutcome.ok) {
            return promptOutcome.result;
          }
          outcome = {
            ...promptOutcome,
            sessionId: prepared.sessionId,
          };
        }

        const err = outcome.error;
        const errKind = !signal?.aborted ? classifyAcpError(err) : 'other';
        if (errKind === 'session_dead') {
          evictSession(outcome.sessionId || preExistingId, { poisoned: false });
        } else if (errKind === 'model_switch_failed') {
          evictSession(outcome.sessionId || preExistingId, { poisoned: true });
        }
        const canRetry =
          attempt === 0 &&
          !signal?.aborted &&
          !outcome.hasSideEffects &&
          (errKind === 'conn_drop' || errKind === 'session_dead' || errKind === 'model_switch_failed');
        if (canRetry) {
          continue;
        }
        const turnErr = cloneAcpError(err, String(err || 'ACP turn failed'));
        turnErr.partialProgress = outcome.partialProgress || {
          conversationId: outcome.sessionId || preExistingId || null,
          sessionEvicted: errKind === 'session_dead' || errKind === 'model_switch_failed',
          completedToolCount: 0,
          totalToolCount: 0,
          lastTool: null,
          partialText: '',
        };
        throw turnErr;
      }
    });
  }

  async function close() {
    closed = true;
    stopIdleSweepTimer();
    const proc = child;
    teardownChild(proc, makeTransportError('ACP client closed', 'closed'), { kind: 'closed', kill: true });
  }

  return {
    runTurn,
    close,
    evictIdleSessions: () => evictIdleSessions(nowFn()),
    getAvailableModels: () => [...cachedModels],
    getTier: () => cachedTier,
    getSessionContextUsage: (sessionId) => {
      if (!sessionId) return null;
      const entry = sessions.get(String(sessionId));
      if (!entry || (!entry.contextUsed && !entry.contextWindow)) return null;
      return {
        used: Number(entry.contextUsed || 0),
        windowSize: Number(entry.contextWindow || 0),
      };
    },
    getConnectionState: () => ({
      connected: isChildAlive(child),
      pid: child?.pid || null,
      respawnCount,
      lastExitReason,
      lastExitAt,
      loadedSessionsCount: countLoadedSessions(),
      maxWarmSessions: warmPoolConfig.maxWarmSessions,
      sessionIdleTtlMs: warmPoolConfig.sessionIdleTtlMs,
      evictedLruCount,
      evictedIdleCount,
    }),
  };
}

let defaultClient = null;

function getDefaultClient() {
  if (!defaultClient) {
    defaultClient = createAcpClient();
  }
  return defaultClient;
}

export function getAcpAvailableModels() {
  return defaultClient ? defaultClient.getAvailableModels() : [];
}

export function getAcpSessionContextUsage(sessionId) {
  return defaultClient ? defaultClient.getSessionContextUsage(sessionId) : null;
}

export function getAcpConnectionState() {
  if (defaultClient) {
    return defaultClient.getConnectionState();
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
}

export async function runAcpTurn(opts) {
  return getDefaultClient().runTurn(opts);
}

export async function closeAcpClient() {
  if (!defaultClient) return;
  const c = defaultClient;
  defaultClient = null;
  await c.close();
}
