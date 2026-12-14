/**
 * Optional per-dataDir runtime configuration loader (`<dataDir>/runtime-config.json`).
 * Pure Node ESM, zero external dependencies.
 *
 * Precedence (enforced by callers):
 *   startServer(opts) > process.env.AGY_BOT_* > <dataDir>/runtime-config.json > built-in defaults
 *
 * Security & isolation invariants:
 *   - Strictly scoped to `<dataDir>/runtime-config.json` (`AGY_BOT_DATA_DIR` remains env-only).
 *   - Never mutates `process.env`.
 *   - Absent file (`ENOENT`) is a no-op.
 *   - Malformed JSON, unreadable file, unsupported version, unknown keys, or invalid types fail closed.
 */

import fs from 'node:fs';
import path from 'node:path';
import { parseHostAndPort } from './auth.mjs';
import { isWin32DeviceNamespace } from './media.mjs';

export const RUNTIME_CONFIG_FILENAME = 'runtime-config.json';
export const SUPPORTED_RUNTIME_CONFIG_VERSION = 1;

const PARSED_RUNTIME_CONFIG = Symbol('agy-bot.runtimeConfig');
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

const MAX_PORT = 65535;
const MAX_SAFE_TIMEOUT_MS = 2_147_400_000;

const ALLOWED_TOP_LEVEL_KEYS = new Set(['version', 'standalonePort', 'allowedHosts', 'mediaRoots', 'acp']);
const ALLOWED_ACP_KEYS = new Set(['bin', 'args', 'maxTurnMs']);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function makeRuntimeConfigError(detail, { configPath = null, code = 'ERR_INVALID_RUNTIME_CONFIG', cause = null } = {}) {
  const prefix = configPath ? `Invalid runtime config (${configPath})` : 'Invalid runtime config';
  const err = new Error(`${prefix}: ${detail}`);
  err.name = 'RuntimeConfigError';
  err.code = code;
  err.configPath = configPath;
  if (cause) {
    err.cause = cause;
  }
  return err;
}

export function resolveRuntimeConfigPath(dataDir) {
  if (typeof dataDir !== 'string' || !dataDir.trim()) {
    throw makeRuntimeConfigError('dataDir must be a non-empty string');
  }
  return path.join(dataDir, RUNTIME_CONFIG_FILENAME);
}

export function createEmptyRuntimeConfig(configPath = null) {
  const cfg = {
    version: SUPPORTED_RUNTIME_CONFIG_VERSION,
    path: configPath,
    exists: false,
    standalonePort: null,
    allowedHosts: null,
    mediaRoots: null,
    acp: Object.freeze({
      bin: null,
      args: null,
      maxTurnMs: null,
    }),
  };
  Object.defineProperty(cfg, PARSED_RUNTIME_CONFIG, { value: true, enumerable: false });
  return Object.freeze(cfg);
}

function validateAllowedHosts(rawHosts, configPath) {
  if (!Array.isArray(rawHosts)) {
    throw makeRuntimeConfigError('"allowedHosts" must be an array of non-empty host strings', { configPath });
  }
  const normalized = [];
  const seen = new Set();
  for (let i = 0; i < rawHosts.length; i += 1) {
    const entry = rawHosts[i];
    if (typeof entry !== 'string') {
      throw makeRuntimeConfigError(`"allowedHosts[${i}]" must be a non-empty string`, { configPath });
    }
    if (CONTROL_CHAR_RE.test(entry)) {
      throw makeRuntimeConfigError(`"allowedHosts[${i}]" must not contain control or NUL bytes`, { configPath });
    }
    const clean = entry.trim().toLowerCase();
    if (!clean) {
      throw makeRuntimeConfigError(`"allowedHosts[${i}]" must be a non-empty string`, { configPath });
    }
    let validHost = false;
    if (clean.startsWith('*.')) {
      const base = clean.slice(2);
      const parsed = parseHostAndPort(base);
      validHost = Boolean(
        parsed &&
          parsed.port === null &&
          !parsed.isIpv4 &&
          !parsed.isBracketedIpv6 &&
          parsed.hostOnly === base
      );
    } else {
      validHost = parseHostAndPort(clean) !== null;
    }
    if (!validHost) {
      throw makeRuntimeConfigError(
        `"allowedHosts[${i}]" must be a valid bare host pattern (e.g. "bot.example.com", "*.example.com", or "bot.example.com:8443"), got ${JSON.stringify(entry)}`,
        { configPath }
      );
    }
    if (!seen.has(clean)) {
      seen.add(clean);
      normalized.push(clean);
    }
  }
  return Object.freeze(normalized);
}

function isAbsoluteCrossPlatformMediaRoot(clean) {
  if (clean.startsWith('/')) return true;
  if (/^[A-Za-z]:[\\/]/.test(clean)) return true;
  if (/^\\\\[^\\/]+\\[^\\/]+/.test(clean)) return true;
  return false;
}

function validateMediaRoots(rawRoots, configPath) {
  if (!Array.isArray(rawRoots)) {
    throw makeRuntimeConfigError('"mediaRoots" must be an array of non-empty directory paths', { configPath });
  }
  const normalized = [];
  const seen = new Set();
  for (let i = 0; i < rawRoots.length; i += 1) {
    const entry = rawRoots[i];
    if (typeof entry !== 'string') {
      throw makeRuntimeConfigError(`"mediaRoots[${i}]" must be a non-empty string`, { configPath });
    }
    if (entry.includes('\0')) {
      throw makeRuntimeConfigError(`"mediaRoots[${i}]" must not contain NUL bytes`, { configPath });
    }
    const clean = entry.trim();
    if (!clean) {
      throw makeRuntimeConfigError(`"mediaRoots[${i}]" must be a non-empty string`, { configPath });
    }
    if (isWin32DeviceNamespace(clean)) {
      throw makeRuntimeConfigError(`"mediaRoots[${i}]" must not be a Win32 device namespace path`, { configPath });
    }
    if (!isAbsoluteCrossPlatformMediaRoot(clean)) {
      throw makeRuntimeConfigError(`"mediaRoots[${i}]" must be an absolute directory path`, { configPath });
    }
    if (!seen.has(clean)) {
      seen.add(clean);
      normalized.push(clean);
    }
  }
  return Object.freeze(normalized);
}

function validateAcpConfig(rawAcp, configPath) {
  if (!isPlainObject(rawAcp)) {
    throw makeRuntimeConfigError('"acp" must be a JSON object', { configPath });
  }
  for (const key of Object.keys(rawAcp)) {
    if (!ALLOWED_ACP_KEYS.has(key)) {
      throw makeRuntimeConfigError(
        `unsupported key "acp.${key}" (supported keys: ${Array.from(ALLOWED_ACP_KEYS).join(', ')})`,
        { configPath }
      );
    }
  }

  let bin = null;
  if (rawAcp.bin !== undefined) {
    if (typeof rawAcp.bin !== 'string' || !rawAcp.bin.trim()) {
      throw makeRuntimeConfigError('"acp.bin" must be a non-empty string', { configPath });
    }
    if (CONTROL_CHAR_RE.test(rawAcp.bin)) {
      throw makeRuntimeConfigError('"acp.bin" must not contain control or NUL bytes', { configPath });
    }
    bin = rawAcp.bin.trim();
  }

  let args = null;
  if (rawAcp.args !== undefined) {
    if (!Array.isArray(rawAcp.args) || !rawAcp.args.every((item) => typeof item === 'string')) {
      throw makeRuntimeConfigError('"acp.args" must be an array of strings', { configPath });
    }
    for (let i = 0; i < rawAcp.args.length; i += 1) {
      if (rawAcp.args[i].includes('\0')) {
        throw makeRuntimeConfigError(`"acp.args[${i}]" must not contain NUL bytes`, { configPath });
      }
    }
    args = Object.freeze([...rawAcp.args]);
  }

  let maxTurnMs = null;
  if (rawAcp.maxTurnMs !== undefined) {
    if (
      typeof rawAcp.maxTurnMs !== 'number' ||
      !Number.isInteger(rawAcp.maxTurnMs) ||
      rawAcp.maxTurnMs < 0 ||
      rawAcp.maxTurnMs > MAX_SAFE_TIMEOUT_MS
    ) {
      throw makeRuntimeConfigError(
        `"acp.maxTurnMs" must be an integer between 0 and ${MAX_SAFE_TIMEOUT_MS}`,
        { configPath }
      );
    }
    maxTurnMs = rawAcp.maxTurnMs;
  }

  return Object.freeze({ bin, args, maxTurnMs });
}

export function parseRuntimeConfig(raw, { configPath = null, exists = true } = {}) {
  if (raw && typeof raw === 'object' && raw[PARSED_RUNTIME_CONFIG] === true) {
    return raw;
  }
  if (!isPlainObject(raw)) {
    throw makeRuntimeConfigError('root value must be a JSON object', { configPath });
  }

  for (const key of Object.keys(raw)) {
    if (!ALLOWED_TOP_LEVEL_KEYS.has(key)) {
      throw makeRuntimeConfigError(
        `unsupported key "${key}" (supported keys: ${Array.from(ALLOWED_TOP_LEVEL_KEYS).join(', ')})`,
        { configPath }
      );
    }
  }

  let version = SUPPORTED_RUNTIME_CONFIG_VERSION;
  if (raw.version !== undefined) {
    if (
      typeof raw.version !== 'number' ||
      !Number.isInteger(raw.version) ||
      raw.version !== SUPPORTED_RUNTIME_CONFIG_VERSION
    ) {
      throw makeRuntimeConfigError(
        `"version" must be integer ${SUPPORTED_RUNTIME_CONFIG_VERSION}, got ${JSON.stringify(raw.version)}`,
        { configPath }
      );
    }
    version = raw.version;
  }

  let standalonePort = null;
  if (raw.standalonePort !== undefined) {
    if (
      typeof raw.standalonePort !== 'number' ||
      !Number.isInteger(raw.standalonePort) ||
      raw.standalonePort < 1 ||
      raw.standalonePort > MAX_PORT
    ) {
      throw makeRuntimeConfigError(`"standalonePort" must be an integer between 1 and ${MAX_PORT}`, {
        configPath,
      });
    }
    standalonePort = raw.standalonePort;
  }

  let allowedHosts = null;
  if (raw.allowedHosts !== undefined) {
    allowedHosts = validateAllowedHosts(raw.allowedHosts, configPath);
  }

  let mediaRoots = null;
  if (raw.mediaRoots !== undefined) {
    mediaRoots = validateMediaRoots(raw.mediaRoots, configPath);
  }

  const acp =
    raw.acp !== undefined
      ? validateAcpConfig(raw.acp, configPath)
      : Object.freeze({ bin: null, args: null, maxTurnMs: null });

  const cfg = {
    version,
    path: configPath,
    exists: Boolean(exists),
    standalonePort,
    allowedHosts,
    mediaRoots,
    acp,
  };
  Object.defineProperty(cfg, PARSED_RUNTIME_CONFIG, { value: true, enumerable: false });
  return Object.freeze(cfg);
}

export function loadRuntimeConfig(dataDir) {
  const configPath = resolveRuntimeConfigPath(dataDir);
  let rawText;
  try {
    rawText = fs.readFileSync(configPath, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return createEmptyRuntimeConfig(configPath);
    }
    throw makeRuntimeConfigError(`failed to read file: ${err?.message || err}`, {
      configPath,
      code: 'ERR_READ_RUNTIME_CONFIG',
      cause: err,
    });
  }

  let parsed;
  try {
    const cleanText = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
    parsed = JSON.parse(cleanText);
  } catch (err) {
    throw makeRuntimeConfigError(`malformed JSON: ${err?.message || err}`, {
      configPath,
      code: 'ERR_PARSE_RUNTIME_CONFIG',
      cause: err,
    });
  }

  return parseRuntimeConfig(parsed, { configPath, exists: true });
}
