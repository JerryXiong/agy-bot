/**
 * Authentication, Host/Remote Request Classification, Pairing Codes & Tailscale Discovery.
 * Pure Node.js ESM, zero external dependencies.
 */

import crypto from 'node:crypto';
import net from 'node:net';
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
  'scheduled_jobs',
]);

export const LOOPBACK_HOST_RE = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
export const TAILSCALE_HOST_RE =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.ts\.net(:\d+)?$/i;
const TAILSCALE_HOSTNAME_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.ts\.net$/i;
const DNS_HOSTNAME_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/i;
const TAILSCALE_IPV6_RE = /^fd7a:115c:a1e0:[0-9a-f:]*$/i;

const EXTERNAL_TUNNEL_HEADERS = Object.freeze([
  'cf-connecting-ip',
  'cf-connecting-ipv6',
  'cf-ray',
  'cf-visitor',
  'cf-tunnel-id',
  'cdn-loop',
  'true-client-ip',
  'fastly-client-ip',
  'fly-client-ip',
  'via',
  'x-client-ip',
  'client-ip',
  'x-cluster-client-ip',
]);

const PROXY_HOST_HEADERS = Object.freeze([
  'x-forwarded-host',
  'x-original-host',
  'x-host',
  'x-forwarded-server',
]);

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

function headerToString(value) {
  if (Array.isArray(value)) return value.join(',');
  return String(value ?? '');
}

export function isLoopbackRemoteAddress(remoteAddress) {
  const addr = String(remoteAddress || '').trim();
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function parseValidPort(portStr) {
  if (!/^\d{1,5}$/.test(portStr)) return null;
  const num = Number(portStr);
  return num >= 1 && num <= 65535 ? num : null;
}

export function parseHostAndPort(rawHost) {
  const clean = String(rawHost || '').trim();
  if (!clean || /[\s/?#@\\]/.test(clean)) return null;

  if (clean.startsWith('[')) {
    const m = clean.match(/^\[([^\]]+)\](?::(\d+))?$/);
    if (!m) return null;
    const ip = m[1].toLowerCase();
    if (net.isIP(ip) !== 6) return null;
    const port = m[2] !== undefined ? parseValidPort(m[2]) : null;
    if (m[2] !== undefined && port === null) return null;
    return {
      hostOnly: ip,
      bareHost: `[${ip}]`,
      port,
      isBracketedIpv6: true,
      isIpv4: false,
      normalized: port ? `[${ip}]:${port}` : `[${ip}]`,
    };
  }

  const firstColon = clean.indexOf(':');
  let hostPart = clean;
  let port = null;
  if (firstColon !== -1) {
    if (clean.indexOf(':', firstColon + 1) !== -1) return null; // unbracketed IPv6
    hostPart = clean.slice(0, firstColon);
    const portStr = clean.slice(firstColon + 1);
    port = parseValidPort(portStr);
    if (port === null) return null;
  }

  const lowerHost = hostPart.toLowerCase();
  const isIpv4 = net.isIPv4(lowerHost);
  if (!isIpv4 && !DNS_HOSTNAME_RE.test(lowerHost)) return null;

  return {
    hostOnly: lowerHost,
    bareHost: lowerHost,
    port,
    isBracketedIpv6: false,
    isIpv4,
    normalized: port ? `${lowerHost}:${port}` : lowerHost,
  };
}

function resolveParsedHost(hostOrParsed) {
  if (hostOrParsed && typeof hostOrParsed === 'object' && typeof hostOrParsed.hostOnly === 'string') {
    return hostOrParsed;
  }
  return parseHostAndPort(hostOrParsed);
}

export function unwrapValidatedIp(rawIp) {
  let clean = String(rawIp || '').trim();
  if (!clean) return null;
  if (clean.startsWith('[') && clean.endsWith(']')) {
    clean = clean.slice(1, -1);
  }
  const family = net.isIP(clean);
  if (family === 4) {
    return { family: 4, ip: clean };
  }
  if (family === 6) {
    const lower = clean.toLowerCase();
    const v4Mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4Mapped && net.isIPv4(v4Mapped[1])) {
      return { family: 4, ip: v4Mapped[1] };
    }
    return { family: 6, ip: lower };
  }
  return null;
}

export function isTailscaleIp(rawIp) {
  const info = unwrapValidatedIp(rawIp);
  if (!info) return false;
  if (info.family === 6) {
    return TAILSCALE_IPV6_RE.test(info.ip);
  }
  const nums = info.ip.split('.').map(Number);
  // Tailscale CGNAT 100.64.0.0/10
  return nums[0] === 100 && nums[1] >= 64 && nums[1] <= 127;
}

export function isLoopbackHost(hostOrParsed) {
  const parsed = resolveParsedHost(hostOrParsed);
  if (!parsed) return false;
  if (parsed.isBracketedIpv6) {
    return parsed.hostOnly === '::1';
  }
  return parsed.hostOnly === '127.0.0.1' || parsed.hostOnly === 'localhost';
}

export function isTailscaleHost(hostOrParsed) {
  const parsed = resolveParsedHost(hostOrParsed);
  if (!parsed) return false;
  if (TAILSCALE_HOSTNAME_RE.test(parsed.hostOnly)) return true;
  return isTailscaleIp(parsed.bareHost);
}

function isTrustedLoopbackOrTailnetIp(rawIp) {
  const info = unwrapValidatedIp(rawIp);
  if (!info) return false;
  if (info.ip === '127.0.0.1' || info.ip === '::1') return true;
  return isTailscaleIp(info.ip);
}

function stripPortFromForwardedFor(token) {
  const raw = String(token || '').trim();
  if (!raw) return '';
  const wasQuoted = raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2;
  const clean = (wasQuoted ? raw.slice(1, -1) : raw).trim();
  if (!clean || /[\s/"\\]/.test(clean)) return '';
  if (clean.startsWith('[')) {
    const m = clean.match(/^\[([^\]]+)\](?::(\d+))?$/);
    if (!m) return '';
    if (m[2] !== undefined && parseValidPort(m[2]) === null) return '';
    return m[1];
  }
  const v4Port = clean.match(/^(\d{1,3}(?:\.\d{1,3}){3}):(\d+)$/);
  if (v4Port) {
    return parseValidPort(v4Port[2]) !== null ? v4Port[1] : '';
  }
  return clean;
}

export function hasExternalProxyIndicators(req) {
  const headers = req?.headers || {};
  for (const name of EXTERNAL_TUNNEL_HEADERS) {
    if (headers[name] !== undefined) return true;
  }

  if (headers['x-forwarded-for'] !== undefined) {
    const xff = headerToString(headers['x-forwarded-for']).trim();
    if (!xff) return true;
    for (const part of xff.split(',')) {
      const token = stripPortFromForwardedFor(part);
      if (!token || !isTrustedLoopbackOrTailnetIp(token)) return true;
    }
  }

  if (headers['x-real-ip'] !== undefined) {
    const xRealIp = stripPortFromForwardedFor(headerToString(headers['x-real-ip']));
    if (!xRealIp || !isTrustedLoopbackOrTailnetIp(xRealIp)) return true;
  }

  for (const hostHeaderKey of PROXY_HOST_HEADERS) {
    if (headers[hostHeaderKey] !== undefined) {
      const xfHost = headerToString(headers[hostHeaderKey]).trim();
      if (!xfHost) return true;
      for (const part of xfHost.split(',')) {
        const h = part.trim();
        if (!h || (!isLoopbackHost(h) && !isTailscaleHost(h))) return true;
      }
    }
  }

  if (headers.forwarded !== undefined) {
    const forwarded = headerToString(headers.forwarded).trim();
    if (!forwarded) return true;
    for (const entry of forwarded.split(',')) {
      const params = entry.split(';').map((s) => s.trim()).filter(Boolean);
      if (params.length === 0) return true;
      let sawValidTrustedFor = false;
      for (const param of params) {
        const eq = param.indexOf('=');
        if (eq === -1) return true;
        const k = param.slice(0, eq).trim().toLowerCase();
        const v = param.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1').trim();
        if (k === 'for') {
          const ip = stripPortFromForwardedFor(v);
          if (!ip || !isTrustedLoopbackOrTailnetIp(ip)) return true;
          sawValidTrustedFor = true;
        } else if (k === 'host') {
          if (!v || (!isLoopbackHost(v) && !isTailscaleHost(v))) return true;
        } else if (k === 'by') {
          const ip = stripPortFromForwardedFor(v);
          if (!ip || !isTrustedLoopbackOrTailnetIp(ip)) return true;
        }
      }
      if (!sawValidTrustedFor) return true;
    }
  }

  return false;
}

export function parseAllowedHosts(raw) {
  if (Array.isArray(raw)) {
    return raw
      .map((item) => String(item || '').trim().toLowerCase())
      .filter(Boolean);
  }
  return String(raw || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function matchesAllowedHostEntry(hostOrParsed, entry) {
  const parsedHost = resolveParsedHost(hostOrParsed);
  const cleanEntry = String(entry || '').trim().toLowerCase();
  if (!parsedHost || !cleanEntry) return false;
  if (cleanEntry.startsWith('*.')) {
    if (parsedHost.isIpv4 || parsedHost.isBracketedIpv6) return false;
    const suffix = cleanEntry.slice(1);
    if (suffix.length < 2) return false;
    return parsedHost.hostOnly.endsWith(suffix) && parsedHost.hostOnly.length > suffix.length;
  }
  return parsedHost.normalized === cleanEntry || parsedHost.bareHost === cleanEntry;
}

export function isAllowedHost(hostHeader, remoteAddress, allowedHosts, { viaExternalProxy = false } = {}) {
  const parsedHost = resolveParsedHost(hostHeader);
  if (!parsedHost) return false;
  if (!isLoopbackRemoteAddress(remoteAddress)) return false;
  if (!viaExternalProxy) {
    if (isLoopbackHost(parsedHost)) return true;
    if (isTailscaleHost(parsedHost)) return true;
  }
  return Array.isArray(allowedHosts) && allowedHosts.some((entry) => matchesAllowedHostEntry(parsedHost, entry));
}

export function isAllowedOrigin(originHeader, hostHeader) {
  const rawOrigin = String(originHeader || '').trim();
  if (!rawOrigin) return true;
  if (rawOrigin === 'null') return false;
  try {
    const originUrl = new URL(rawOrigin);
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') return false;
    if (originUrl.username || originUrl.password) return false;
    if (originUrl.pathname !== '/' || originUrl.search || originUrl.hash) return false;
    const parsedHost = resolveParsedHost(hostHeader);
    if (!parsedHost) return false;

    const originHost = originUrl.host.toLowerCase();
    const cleanHost = parsedHost.normalized;
    const defaultPort = originUrl.protocol === 'https:' ? 443 : 80;
    const normalizedReqHost = parsedHost.port === defaultPort ? parsedHost.bareHost : cleanHost;

    if (originHost === cleanHost || originHost === normalizedReqHost) return true;
    return isLoopbackHost(originHost) && isLoopbackHost(parsedHost);
  } catch {
    return false;
  }
}

export function classifyRequest(req, allowedHosts = []) {
  const headers = req?.headers || {};
  const hostHeader = String(headers.host || '').trim();
  const parsedHost = parseHostAndPort(hostHeader);
  const remoteAddress = String(req?.socket?.remoteAddress || '').trim();
  const isLoopbackSocket = isLoopbackRemoteAddress(remoteAddress);
  const loopbackHost = isLoopbackHost(parsedHost);
  const viaExternalProxy = hasExternalProxyIndicators(req);

  const hasProxyHeaders = Boolean(
    viaExternalProxy ||
      headers['x-forwarded-for'] !== undefined ||
      headers['x-forwarded-host'] !== undefined ||
      headers['x-forwarded-proto'] !== undefined ||
      headers['x-real-ip'] !== undefined ||
      headers.forwarded !== undefined ||
      headers['x-original-host'] !== undefined ||
      headers['x-host'] !== undefined ||
      headers['x-forwarded-server'] !== undefined ||
      headers['tailscale-user-login'] ||
      headers['tailscale-user-name']
  );

  const isDirectLocalHost = isLoopbackSocket && loopbackHost && !hasProxyHeaders;
  const hostAllowed = isAllowedHost(parsedHost, remoteAddress, allowedHosts, { viaExternalProxy });

  const xfProto = headerToString(headers['x-forwarded-proto']).split(',')[0].trim().toLowerCase();
  const isHttps = Boolean(
    xfProto === 'https' ||
      (parsedHost && TAILSCALE_HOSTNAME_RE.test(parsedHost.hostOnly)) ||
      req?.socket?.encrypted
  );

  const xfFor = headerToString(headers['x-forwarded-for']).split(',')[0].trim();
  const tsLogin = headerToString(headers['tailscale-user-login']).trim();
  const clientIpKey = [xfFor || remoteAddress || 'unknown', tsLogin].filter(Boolean).join('|');

  return {
    hostHeader,
    parsedHost,
    remoteAddress,
    isLoopbackSocket,
    isLoopbackHost: loopbackHost,
    hasProxyHeaders,
    viaExternalProxy,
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
      proxyIsLoopback = isLoopbackHost(u.host);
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
