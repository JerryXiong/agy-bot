/**
 * Authentication, Host/Remote Request Classification, Pairing Codes & Tailscale Discovery.
 * Pure Node.js ESM, zero external dependencies.
 */

import crypto from 'node:crypto';
import os from 'node:os';
import { execFile } from 'node:child_process';

export const PROTOCOL_VERSION = 1;
export const SESSION_COOKIE_NAME = 'agy_bot_session';
export const DEFAULT_AUTH_MODE = 'remote_optional';
export const VALID_AUTH_MODES = new Set(['remote_optional', 'remote_required']);
export const DEFAULT_PAIRING_TTL_SECONDS = 300;
export const MIN_PAIRING_TTL_SECONDS = 60;
export const MAX_PAIRING_TTL_SECONDS = 900;

export const SERVER_CAPABILITIES = Object.freeze([
  'token_auth',
  'pairing_qr',
  'cursor_pagination',
  'incremental_sync',
  'sse_replay',
  'binary_uploads',
  'interrupt_send',
  'bot_sessions',
  'context_usage',
  'permission_grants',
]);

export const LOOPBACK_HOST_RE = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
export const TAILSCALE_HOST_RE =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.ts\.net(:\d+)?$/i;

// Unambiguous 30-char alphabet (excludes 0/O/1/I/L/U)
const PAIRING_ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';

export function normalizeAuthMode(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  return VALID_AUTH_MODES.has(clean) ? clean : DEFAULT_AUTH_MODE;
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input ?? ''), 'utf8').digest('hex');
}

export function generateClientToken() {
  const randomPart = crypto.randomBytes(32).toString('base64url');
  const token = `agy_tok_${randomPart}`;
  return {
    token,
    hash: sha256Hex(token),
    prefix: token.slice(0, 14),
  };
}

export function normalizePairingCode(raw) {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function generatePairingCode() {
  let raw = '';
  for (let i = 0; i < 12; i += 1) {
    raw += PAIRING_ALPHABET[crypto.randomInt(0, PAIRING_ALPHABET.length)];
  }
  const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
  return {
    code: formatted,
    normalized: raw,
    hash: sha256Hex(raw),
  };
}

export function normalizeBaseUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return '';
  }
  parsed.hash = '';
  parsed.search = '';
  return parsed.href.replace(/\/+$/, '');
}

export function buildPairingUri({ baseUrl, code, hostName = '' }) {
  const cleanUrl = normalizeBaseUrl(baseUrl);
  if (!cleanUrl) {
    throw new Error('Valid http:// or https:// baseUrl is required for pairing URI');
  }
  const cleanCode = String(code || '').trim();
  if (!cleanCode) {
    throw new Error('Pairing code is required');
  }
  const params = new URLSearchParams();
  params.set('v', String(PROTOCOL_VERSION));
  params.set('url', cleanUrl);
  params.set('code', cleanCode);
  const cleanHost = String(hostName || '').trim().slice(0, 64);
  if (cleanHost) {
    params.set('host', cleanHost);
  }
  return `agybot://pair?${params.toString()}`;
}

export function isLoopbackRemoteAddress(remoteAddress) {
  const addr = String(remoteAddress || '').trim();
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function parseAllowedHosts(raw) {
  return String(raw || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function matchesAllowedHostEntry(hostHeader, entry) {
  const lowerHost = hostHeader.toLowerCase();
  const hostnameOnly = lowerHost.startsWith('[')
    ? lowerHost.replace(/\]:\d+$/, ']')
    : lowerHost.replace(/:\d+$/, '');
  if (entry.startsWith('*.')) {
    const suffix = entry.slice(1);
    return hostnameOnly.endsWith(suffix) && hostnameOnly.length > suffix.length;
  }
  return lowerHost === entry || hostnameOnly === entry;
}

export function isAllowedHost(hostHeader, remoteAddress, allowedHosts) {
  const cleanHost = String(hostHeader || '').trim();
  if (!cleanHost) return false;
  if (LOOPBACK_HOST_RE.test(cleanHost)) return true;
  if (!isLoopbackRemoteAddress(remoteAddress)) return false;
  if (TAILSCALE_HOST_RE.test(cleanHost)) return true;
  return Array.isArray(allowedHosts) && allowedHosts.some((entry) => matchesAllowedHostEntry(cleanHost, entry));
}

export function isAllowedOrigin(originHeader, hostHeader) {
  const rawOrigin = String(originHeader || '').trim();
  if (!rawOrigin) return true;
  if (rawOrigin === 'null') return false;
  try {
    const originHost = new URL(rawOrigin).host.toLowerCase();
    const cleanHost = String(hostHeader || '').trim().toLowerCase();
    if (!originHost || !cleanHost) return false;
    if (originHost === cleanHost) return true;
    return LOOPBACK_HOST_RE.test(originHost) && LOOPBACK_HOST_RE.test(cleanHost);
  } catch {
    return false;
  }
}

export function classifyRequest(req, allowedHosts = []) {
  const headers = req?.headers || {};
  const hostHeader = String(headers.host || '').trim();
  const remoteAddress = String(req?.socket?.remoteAddress || '').trim();
  const isLoopbackSocket = isLoopbackRemoteAddress(remoteAddress);
  const isLoopbackHost = LOOPBACK_HOST_RE.test(hostHeader);

  const hasProxyHeaders = Boolean(
    headers['x-forwarded-for'] ||
      headers['x-forwarded-host'] ||
      headers['x-real-ip'] ||
      headers['tailscale-user-login'] ||
      headers['tailscale-user-name']
  );

  const isDirectLocalHost = isLoopbackSocket && isLoopbackHost && !hasProxyHeaders;
  const hostAllowed = isAllowedHost(hostHeader, remoteAddress, allowedHosts);

  const xfProto = String(headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const isHttps = Boolean(
    xfProto === 'https' ||
      TAILSCALE_HOST_RE.test(hostHeader) ||
      req?.socket?.encrypted
  );

  const xfFor = String(headers['x-forwarded-for'] || '').split(',')[0].trim();
  const tsLogin = String(headers['tailscale-user-login'] || '').trim();
  const clientIpKey = [xfFor || remoteAddress || 'unknown', tsLogin].filter(Boolean).join('|');

  return {
    hostHeader,
    remoteAddress,
    isLoopbackSocket,
    isLoopbackHost,
    hasProxyHeaders,
    isDirectLocalHost,
    isAllowedHost: hostAllowed,
    isHttps,
    clientIpKey,
  };
}

export function parseCookies(cookieHeader) {
  const out = Object.create(null);
  const raw = String(cookieHeader || '');
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function extractAuthCredential(req) {
  const headers = req?.headers || {};
  const authz = String(headers.authorization || '').trim();
  if (authz) {
    const m = authz.match(/^Bearer\s+(.+)$/i);
    if (m && m[1].trim()) {
      return { token: m[1].trim(), via: 'header' };
    }
    return { token: authz, via: 'header', malformed: true };
  }

  const customHeader = String(headers['x-agy-bot-token'] || '').trim();
  if (customHeader) {
    return { token: customHeader, via: 'header' };
  }

  const cookies = parseCookies(headers.cookie);
  const cookieToken = String(cookies[SESSION_COOKIE_NAME] || '').trim();
  if (cookieToken) {
    return { token: cookieToken, via: 'cookie' };
  }

  return { token: '', via: null };
}

export function formatSessionCookie(token, { secure = false, maxAgeSeconds = 30 * 24 * 3600 } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(String(token || ''))}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.max(60, Math.floor(maxAgeSeconds))}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function formatClearSessionCookie({ secure = false } = {}) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

export function createRateLimiter({ windowMs = 60_000, maxAttempts = 10 } = {}) {
  /** @type {Map<string, number[]>} */
  const buckets = new Map();

  function prune(now) {
    for (const [key, list] of buckets.entries()) {
      const fresh = list.filter((ts) => now - ts < windowMs);
      if (fresh.length === 0) buckets.delete(key);
      else buckets.set(key, fresh);
    }
  }

  function check(key, now = Date.now()) {
    prune(now);
    const list = buckets.get(key) || [];
    if (list.length >= maxAttempts) {
      const oldest = list[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }
    return { allowed: true, remaining: maxAttempts - list.length, retryAfterSec: 0 };
  }

  function recordFailure(key, now = Date.now()) {
    prune(now);
    const list = buckets.get(key) || [];
    list.push(now);
    buckets.set(key, list);
  }

  function reset(key) {
    buckets.delete(key);
  }

  return { check, recordFailure, reset };
}

/**
 * Pure parser for `tailscale serve status --json` output.
 * Extracts HTTPS URLs whose `/` proxy points to loopback `targetPort`.
 */
export function parseTailscaleServeJson(rawJson, targetPort = 8790) {
  let parsed = rawJson;
  if (typeof rawJson === 'string') {
    const trimmed = rawJson.trim();
    if (!trimmed) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!parsed || typeof parsed !== 'object') return [];
  const webMap = parsed.Web;
  if (!webMap || typeof webMap !== 'object') return [];

  const portNum = Number(targetPort);
  const matched = [];
  const other = [];

  for (const [hostPort, cfg] of Object.entries(webMap)) {
    const handlers = cfg?.Handlers;
    if (!handlers || typeof handlers !== 'object') continue;
    const rootHandler = handlers['/'] || Object.values(handlers)[0];
    const proxyTarget = String(rootHandler?.Proxy || '').trim();
    if (!proxyTarget) continue;

    let proxyPort = null;
    let proxyIsLoopback = false;
    try {
      const u = new URL(proxyTarget);
      proxyIsLoopback = LOOPBACK_HOST_RE.test(u.host);
      proxyPort = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
    } catch {
      continue;
    }

    const cleanHostPort = String(hostPort).trim();
    const is443 = cleanHostPort.endsWith(':443');
    const url = `https://${is443 ? cleanHostPort.slice(0, -4) : cleanHostPort}`;

    if (proxyIsLoopback && Number.isFinite(portNum) && proxyPort === portNum) {
      matched.push({ url, source: 'tailscale_serve', exactPortMatch: true, proxyTarget });
    } else if (proxyIsLoopback) {
      other.push({ url, source: 'tailscale_serve_other', exactPortMatch: false, proxyTarget });
    }
  }

  return matched.length ? matched : other;
}

function runCommandQuiet(bin, args, timeoutMs = 2000, execFileImpl = execFile) {
  return new Promise((resolve) => {
    try {
      execFileImpl(bin, args, { timeout: timeoutMs, maxBuffer: 512 * 1024 }, (err, stdout) => {
        if (err) {
          resolve(null);
          return;
        }
        resolve(String(stdout || ''));
      });
    } catch {
      resolve(null);
    }
  });
}

async function runTailscaleCommand(args, execFileImpl = execFile) {
  const candidates =
    process.platform === 'darwin'
      ? ['tailscale', '/Applications/Tailscale.app/Contents/MacOS/tailscale']
      : ['tailscale'];

  for (const bin of candidates) {
    const out = await runCommandQuiet(bin, args, 2000, execFileImpl);
    if (out !== null && out.trim()) {
      return out;
    }
  }
  return null;
}

export async function detectPairingInfo({
  targetPort = 8790,
  standaloneUrl = null,
  execFileImpl = execFile,
} = {}) {
  const hostName = os.hostname().replace(/\.local$/i, '').slice(0, 64) || 'Agy Bot Host';
  const candidates = [];
  let tailscaleServeConfigured = false;
  let tailscaleDnsName = null;

  const serveOut = await runTailscaleCommand(['serve', 'status', '--json'], execFileImpl);
  if (serveOut) {
    const serveMatches = parseTailscaleServeJson(serveOut, targetPort);
    for (const item of serveMatches) {
      if (item.exactPortMatch) {
        tailscaleServeConfigured = true;
        candidates.push({ url: item.url, source: 'tailscale_serve', recommended: true });
      }
    }
  }

  if (!tailscaleServeConfigured) {
    const statusOut = await runTailscaleCommand(['status', '--json'], execFileImpl);
    if (statusOut) {
      try {
        const parsed = JSON.parse(statusOut);
        const rawDns = String(parsed?.Self?.DNSName || '').trim().replace(/\.+$/, '');
        if (rawDns) {
          tailscaleDnsName = rawDns;
          candidates.push({
            url: `https://${rawDns}:${targetPort}`,
            source: 'tailscale_dns_suggested',
            recommended: false,
          });
        }
      } catch {
        // ignore invalid json
      }
    }
  }

  const localFallback = normalizeBaseUrl(standaloneUrl || `http://127.0.0.1:${targetPort}`);
  if (localFallback && !candidates.some((c) => c.url === localFallback)) {
    candidates.push({
      url: localFallback,
      source: 'loopback',
      recommended: candidates.length === 0,
    });
  }

  const recommendedUrl = candidates[0]?.url || localFallback;

  return {
    hostName,
    recommendedUrl,
    tailscaleServeConfigured,
    tailscaleDnsName,
    candidates,
  };
}
