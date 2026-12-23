import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const MAX_READ_BYTES = 512 * 1024;
const MAX_OUTPUT_CHARS = 8000;
const MAX_LINE_PREVIEW_CHARS = 240;
const DEFAULT_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '.build',
  'dist',
  '.next',
  'vendor',
]);

function clampInt(raw, fallback, min, max) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(num)));
}

function truncateOutput(rawText, maxChars = MAX_OUTPUT_CHARS, suffix = '\n...[truncated]') {
  const text = String(rawText || '');
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}${suffix}`;
}

function resolveSafePath(rawPath, cwd) {
  const input = String(rawPath ?? '').trim();
  if (!input) {
    return { ok: false, error: 'path is required' };
  }
  if (input.includes('\0')) {
    return { ok: false, error: 'Invalid path containing null byte' };
  }
  const base = cwd || process.cwd();
  const resolved = path.resolve(base, input);
  return { ok: true, resolved };
}

function parseJsonArgs(rawArgs) {
  if (rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)) {
    return { ok: true, args: rawArgs };
  }
  const str = typeof rawArgs === 'string' ? rawArgs.trim() : '';
  if (!str) {
    return { ok: true, args: {} };
  }
  try {
    const parsed = JSON.parse(str);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Tool arguments must be a JSON object' };
    }
    return { ok: true, args: parsed };
  } catch {
    return { ok: false, error: 'Invalid JSON tool arguments' };
  }
}

function sortJsonValue(value) {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortJsonValue(value[key]);
    }
    return out;
  }
  return value;
}

export function canonicalizeToolCallKey(name, rawArgs) {
  const toolName = String(name || '').trim().toLowerCase();
  const parsed = parseJsonArgs(rawArgs);
  if (parsed.ok) {
    try {
      return `${toolName}:${JSON.stringify(sortJsonValue(parsed.args))}`;
    } catch {
      // fall through
    }
  }
  return `${toolName}:${String(rawArgs || '').trim()}`;
}

const READONLY_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a text file with line numbers.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path (absolute or relative to workspace)' },
          start_line: { type: 'integer', description: '1-based start line (default 1)' },
          end_line: { type: 'integer', description: '1-based end line (inclusive, max 400 lines)' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: 'List files and subdirectories in a directory.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Directory path (defaults to workspace root)' },
          max_entries: { type: 'integer', description: 'Max entries to return (1-200, default 100)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_by_name',
      description: 'Recursively find files matching a name substring or simple glob (*, ?).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Search root directory (defaults to workspace root)' },
          pattern: { type: 'string', description: 'Filename substring or glob pattern (e.g. *.mjs)' },
          max_results: { type: 'integer', description: 'Max results (1-100, default 60)' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'grep_search',
      description: 'Search text files recursively for a substring or regex.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search text or regex pattern' },
          path: { type: 'string', description: 'File or directory path (defaults to workspace root)' },
          is_regex: { type: 'boolean', description: 'Treat query as regex (default false)' },
          case_sensitive: { type: 'boolean', description: 'Case-sensitive match (default false)' },
          max_results: { type: 'integer', description: 'Max matching lines (1-80, default 40)' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_fetch_detail',
      description: 'Fetch extracted plain text for an HTTP/HTTPS URL.',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Target HTTP/HTTPS URL' },
          max_chars: { type: 'integer', description: 'Max characters to return (500-10000, default 4000)' },
        },
        required: ['url'],
      },
    },
  },
];

const WEB_SEARCH_TOOL_DEF = {
  type: 'function',
  function: {
    name: 'web_search',
    description: 'Search the live web for recent news, docs, or verifiable facts.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query keywords' },
        freshness: {
          type: 'string',
          enum: ['pd', 'pw', 'pm'],
          description: 'Optional freshness filter: pd (day), pw (week), pm (month)',
        },
        count: { type: 'integer', description: 'Number of results (1-10, default 6)' },
      },
      required: ['query'],
    },
  },
};

const MUTATING_TOOL_DEFS = [
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create or overwrite a UTF-8 file (requires user approval).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Target file path' },
          content: { type: 'string', description: 'Full file content' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Replace exact target text in an existing file (requires user approval).',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Target file path' },
          target: { type: 'string', description: 'Exact text to replace' },
          replacement: { type: 'string', description: 'Replacement text' },
          replace_all: { type: 'boolean', description: 'Replace all occurrences (default false)' },
        },
        required: ['path', 'target', 'replacement'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Execute a shell command in the workspace (requires user approval).',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'Shell command line to run' },
          cwd: { type: 'string', description: 'Optional working directory' },
          timeout_ms: { type: 'integer', description: 'Timeout in ms (1000-120000, default 30000)' },
        },
        required: ['command'],
      },
    },
  },
];

const MUTATING_TOOL_NAMES = new Set(['write_file', 'edit_file', 'run_command']);

export function getLocalToolDefinitions({
  sandbox = true,
  webSearchAvailable = false,
  allowMutations = false,
} = {}) {
  const defs = [...READONLY_TOOL_DEFS];
  if (webSearchAvailable) {
    defs.push(WEB_SEARCH_TOOL_DEF);
  }
  if (!sandbox && allowMutations) {
    defs.push(...MUTATING_TOOL_DEFS);
  }
  return defs;
}

export function describeLocalToolsCatalog({ webSearchAvailable = false } = {}) {
  const readOnly = [...READONLY_TOOL_DEFS, ...(webSearchAvailable ? [WEB_SEARCH_TOOL_DEF] : [])].map((def) => ({
    name: def.function.name,
    kind: 'read',
    requiresApproval: false,
  }));
  const engineeringKindMap = {
    write_file: 'write',
    edit_file: 'edit',
    run_command: 'execute',
  };
  const engineering = MUTATING_TOOL_DEFS.map((def) => ({
    name: def.function.name,
    kind: engineeringKindMap[def.function.name] || 'execute',
    requiresApproval: true,
  }));
  return { readOnly, engineering };
}

export function formatLocalToolSummary(name, parsedArgs) {
  const args = parsedArgs && typeof parsedArgs === 'object' ? parsedArgs : {};
  if (name === 'web_search') {
    const q = String(args.query || '').trim();
    return q ? `web_search "${q.slice(0, 48)}"` : 'web_search';
  }
  if (name === 'web_fetch_detail') {
    const url = String(args.url || '').trim();
    if (!url) return 'web_fetch_detail';
    try {
      return `web_fetch_detail ${new URL(url).hostname}`;
    } catch {
      return `web_fetch_detail ${url.slice(0, 48)}`;
    }
  }
  if (name === 'read_file' || name === 'write_file' || name === 'edit_file') {
    const p = String(args.path || '').trim();
    return p ? `${name} ${path.basename(p)}` : name;
  }
  if (name === 'list_dir' || name === 'find_by_name') {
    const p = String(args.path || '.').trim();
    const pat = name === 'find_by_name' && args.pattern ? ` "${String(args.pattern).slice(0, 32)}"` : '';
    return `${name} ${p.slice(0, 40)}${pat}`;
  }
  if (name === 'grep_search') {
    const q = String(args.query || '').trim();
    return q ? `grep_search "${q.slice(0, 40)}"` : 'grep_search';
  }
  if (name === 'run_command') {
    const cmd = String(args.command || '').trim();
    return cmd ? `run_command "${cmd.slice(0, 48)}"` : 'run_command';
  }
  return name || 'tool';
}

function isBinaryBuffer(buf) {
  const checkLen = Math.min(buf.length, 4096);
  for (let i = 0; i < checkLen; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

async function readTextBufferLimited(filePath, maxBytes = MAX_READ_BYTES) {
  const fh = await fs.open(filePath, 'r');
  try {
    const stat = await fh.stat();
    if (stat.isDirectory()) {
      return { ok: false, error: 'Path is a directory' };
    }
    const readLen = Math.min(stat.size, maxBytes);
    const buf = Buffer.alloc(readLen);
    if (readLen > 0) {
      await fh.read(buf, 0, readLen, 0);
    }
    if (isBinaryBuffer(buf)) {
      return { ok: false, error: 'Binary file cannot be read as text' };
    }
    return {
      ok: true,
      text: buf.toString('utf8'),
      truncatedBytes: stat.size > maxBytes,
      totalBytes: stat.size,
    };
  } finally {
    await fh.close();
  }
}

function escapeRegexChar(ch) {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function compileNameMatcher(pattern) {
  const raw = String(pattern || '').trim();
  if (!raw) return null;
  if (/[*?]/.test(raw)) {
    let re = '^';
    for (const ch of raw) {
      if (ch === '*') re += '.*';
      else if (ch === '?') re += '.';
      else re += escapeRegexChar(ch);
    }
    re += '$';
    const compiled = new RegExp(re, 'i');
    return (name) => compiled.test(name);
  }
  const needle = raw.toLowerCase();
  return (name) => name.toLowerCase().includes(needle);
}

function stripHtmlToText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?(?:p|div|br|li|tr|h[1-6]|blockquote|pre|section|article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isPermissionAllowed(decision) {
  if (!decision || decision.cancelled) return false;
  const optionId = String(decision.optionId || '').trim().toLowerCase();
  if (!optionId) return false;
  return !/(reject|deny|cancel)/.test(optionId);
}

async function askPermission({
  onPermissionRequest,
  onBeforeExternalWait,
  onAfterExternalWait,
  toolCall,
  options,
  signal,
}) {
  if (typeof onPermissionRequest !== 'function') {
    return false;
  }
  onBeforeExternalWait?.();
  try {
    const decision = await onPermissionRequest({ toolCall, options, signal });
    return isPermissionAllowed(decision);
  } finally {
    onAfterExternalWait?.();
  }
}

async function execReadFile(args, cwd) {
  const safe = resolveSafePath(args.path, cwd);
  if (!safe.ok) return JSON.stringify({ ok: false, error: safe.error });

  const readRes = await readTextBufferLimited(safe.resolved, MAX_READ_BYTES);
  if (!readRes.ok) return JSON.stringify({ ok: false, error: readRes.error, path: safe.resolved });

  const lines = readRes.text.split(/\r?\n/);
  const totalLines = lines.length;
  const startLine = clampInt(args.start_line, 1, 1, Math.max(1, totalLines));
  const rawEnd = args.end_line === undefined ? startLine + 249 : clampInt(args.end_line, startLine + 249, startLine, totalLines);
  const endLine = Math.min(totalLines, Math.min(rawEnd, startLine + 399));

  const outLines = [];
  for (let i = startLine - 1; i < endLine; i += 1) {
    outLines.push(`L${i + 1}: ${lines[i]}`);
  }
  const header = `File: ${safe.resolved} (lines ${startLine}-${endLine} of ${totalLines}${readRes.truncatedBytes ? ', file capped at 512KB' : ''})`;
  const body = truncateOutput(
    `${header}\n${outLines.join('\n')}`,
    MAX_OUTPUT_CHARS,
    '\n...[truncated, pass start_line/end_line to read more]'
  );
  return body;
}

async function execListDir(args, cwd) {
  const safe = resolveSafePath(args.path || '.', cwd);
  if (!safe.ok) return JSON.stringify({ ok: false, error: safe.error });

  const maxEntries = clampInt(args.max_entries, 100, 1, 200);
  const dirents = await fs.readdir(safe.resolved, { withFileTypes: true });
  const items = [];
  for (const d of dirents) {
    const full = path.join(safe.resolved, d.name);
    let size = 0;
    if (!d.isDirectory()) {
      try {
        const st = await fs.stat(full);
        size = st.size;
      } catch {
        size = 0;
      }
    }
    items.push({ name: d.name, isDir: d.isDirectory(), size });
  }
  items.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const shown = items.slice(0, maxEntries);
  const lines = shown.map((it) => (it.isDir ? `[dir] ${it.name}/` : `${it.name} (${it.size} B)`));
  const extra = items.length > shown.length ? `\n...(${items.length - shown.length} more entries)` : '';
  return truncateOutput(`Dir: ${safe.resolved} (${items.length} entries)\n${lines.join('\n')}${extra}`);
}

async function execFindByName(args, cwd) {
  const safe = resolveSafePath(args.path || '.', cwd);
  if (!safe.ok) return JSON.stringify({ ok: false, error: safe.error });

  const root = safe.resolved;
  const matcher = compileNameMatcher(args.pattern);
  const maxResults = clampInt(args.max_results, 60, 1, 100);
  const maxDepth = 8;
  const results = [];

  const walk = async (dir, depth) => {
    if (depth > maxDepth || results.length >= maxResults) return;
    let dirents;
    try {
      dirents = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of dirents) {
      if (results.length >= maxResults) break;
      if (d.isDirectory() && DEFAULT_SKIP_DIRS.has(d.name)) continue;
      const full = path.join(dir, d.name);
      const rel = path.relative(root, full) || d.name;
      if (!matcher || matcher(d.name)) {
        results.push(d.isDirectory() ? `${rel}/` : rel);
      }
      if (d.isDirectory()) {
        await walk(full, depth + 1);
      }
    }
  };

  await walk(root, 0);
  if (results.length === 0) {
    return `No matches found under ${root}`;
  }
  const suffix = results.length >= maxResults ? `\n...(capped at ${maxResults} results)` : '';
  return truncateOutput(`${results.join('\n')}${suffix}`);
}

async function execGrepSearch(args, cwd) {
  const query = String(args.query ?? '');
  if (!query) {
    return JSON.stringify({ ok: false, error: 'query is required' });
  }
  const safe = resolveSafePath(args.path || '.', cwd);
  if (!safe.ok) return JSON.stringify({ ok: false, error: safe.error });

  const caseSensitive = Boolean(args.case_sensitive);
  const maxResults = clampInt(args.max_results, 40, 1, 80);
  let regex = null;
  const needle = caseSensitive ? query : query.toLowerCase();
  if (args.is_regex) {
    try {
      regex = new RegExp(query, caseSensitive ? '' : 'i');
    } catch (err) {
      return JSON.stringify({ ok: false, error: `Invalid regex: ${err?.message || String(err)}` });
    }
  }

  const stat = await fs.stat(safe.resolved);
  const baseRoot = stat.isDirectory() ? safe.resolved : path.dirname(safe.resolved);
  const matches = [];
  const maxDepth = 8;

  const searchFile = async (filePath) => {
    if (matches.length >= maxResults) return;
    let st;
    try {
      st = await fs.stat(filePath);
    } catch {
      return;
    }
    if (!st.isFile() || st.size > MAX_READ_BYTES) return;
    const readRes = await readTextBufferLimited(filePath, MAX_READ_BYTES);
    if (!readRes.ok) return;
    const rel = path.relative(baseRoot, filePath) || path.basename(filePath);
    const lines = readRes.text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const hit = regex
        ? regex.test(line)
        : (caseSensitive ? line : line.toLowerCase()).includes(needle);
      if (hit) {
        const preview = line.trim().slice(0, MAX_LINE_PREVIEW_CHARS);
        matches.push(`${rel}:${i + 1}: ${preview}`);
        if (matches.length >= maxResults) break;
      }
    }
  };

  const walk = async (dir, depth) => {
    if (depth > maxDepth || matches.length >= maxResults) return;
    let dirents;
    try {
      dirents = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const d of dirents) {
      if (matches.length >= maxResults) break;
      if (d.isDirectory()) {
        if (DEFAULT_SKIP_DIRS.has(d.name)) continue;
        await walk(path.join(dir, d.name), depth + 1);
      } else if (d.isFile()) {
        await searchFile(path.join(dir, d.name));
      }
    }
  };

  if (stat.isFile()) {
    await searchFile(safe.resolved);
  } else {
    await walk(safe.resolved, 0);
  }

  if (matches.length === 0) {
    return `No matches for "${query}" in ${safe.resolved}`;
  }
  const suffix = matches.length >= maxResults ? `\n...(capped at ${maxResults} matches)` : '';
  return truncateOutput(`${matches.join('\n')}${suffix}`);
}

async function execWebFetchDetail(args, { signal, runWebSearchScript }) {
  const url = String(args.url || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return JSON.stringify({ ok: false, error: 'Valid http/https url is required' });
  }
  const maxChars = clampInt(args.max_chars, 4000, 500, 10000);

  if (typeof runWebSearchScript === 'function') {
    const out = await runWebSearchScript([url, '--detail', '--max-chars', String(maxChars)], signal, 15000);
    return truncateOutput(out, maxChars + 500);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  timer.unref?.();
  const onAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw signal.reason || new Error('Aborted');
    }
    signal.addEventListener('abort', onAbort, { once: true });
  }

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'AgyBot/1.0 (+local-tool-fetch)',
        Accept: 'text/html,text/plain,application/json;q=0.9,*/*;q=0.5',
      },
    });
    if (!res.ok) {
      return JSON.stringify({ ok: false, error: `HTTP ${res.status} ${res.statusText}`, url });
    }
    const contentType = String(res.headers.get('content-type') || '').toLowerCase();
    const rawBuf = Buffer.from(await res.arrayBuffer());
    const sliced = rawBuf.length > MAX_READ_BYTES ? rawBuf.subarray(0, MAX_READ_BYTES) : rawBuf;
    const rawText = sliced.toString('utf8');
    const extracted = contentType.includes('html') ? stripHtmlToText(rawText) : rawText.trim();
    return truncateOutput(extracted, maxChars, '\n...[truncated]');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function execWebSearch(args, { signal, runWebSearchScript }) {
  const query = String(args.query || '').trim();
  if (!query) {
    return JSON.stringify({ ok: false, error: 'query is required' });
  }
  if (typeof runWebSearchScript !== 'function') {
    return JSON.stringify({ ok: false, error: 'web_search helper script is not configured' });
  }
  const cliArgs = [query];
  const count = clampInt(args.count, 6, 1, 10);
  cliArgs.push('--count', String(count));
  if (['pd', 'pw', 'pm'].includes(String(args.freshness || ''))) {
    cliArgs.push('--freshness', String(args.freshness));
  }
  const out = await runWebSearchScript(cliArgs, signal, 20000);
  return truncateOutput(out, 5000);
}

async function execWriteFile(args, ctx) {
  const safe = resolveSafePath(args.path, ctx.cwd);
  if (!safe.ok) return JSON.stringify({ ok: false, error: safe.error });
  if (typeof args.content !== 'string') {
    return JSON.stringify({ ok: false, error: 'content must be a string' });
  }
  const bytes = Buffer.byteLength(args.content, 'utf8');
  const allowed = await askPermission({
    onPermissionRequest: ctx.onPermissionRequest,
    onBeforeExternalWait: ctx.onBeforeExternalWait,
    onAfterExternalWait: ctx.onAfterExternalWait,
    signal: ctx.signal,
    toolCall: {
      name: 'write_file',
      kind: 'write',
      title: `write_file ${safe.resolved}`,
      rawInput: { path: safe.resolved, bytes },
    },
    options: [
      { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' },
    ],
  });
  if (!allowed) {
    return JSON.stringify({ ok: false, denied: true, error: 'User denied write_file permission' });
  }
  await fs.mkdir(path.dirname(safe.resolved), { recursive: true });
  await fs.writeFile(safe.resolved, args.content, 'utf8');
  return JSON.stringify({ ok: true, path: safe.resolved, bytes });
}

async function execEditFile(args, ctx) {
  const safe = resolveSafePath(args.path, ctx.cwd);
  if (!safe.ok) return JSON.stringify({ ok: false, error: safe.error });
  const target = typeof args.target === 'string' ? args.target : '';
  const replacement = typeof args.replacement === 'string' ? args.replacement : '';
  if (!target) {
    return JSON.stringify({ ok: false, error: 'target must be a non-empty string' });
  }
  const replaceAll = Boolean(args.replace_all);

  const original = await fs.readFile(safe.resolved, 'utf8');
  const parts = original.split(target);
  const occurrences = parts.length - 1;
  if (occurrences === 0) {
    return JSON.stringify({ ok: false, error: 'target text not found in file', path: safe.resolved });
  }
  if (!replaceAll && occurrences > 1) {
    return JSON.stringify({
      ok: false,
      error: `target text matched ${occurrences} times; provide more context or set replace_all: true`,
      path: safe.resolved,
    });
  }

  const allowed = await askPermission({
    onPermissionRequest: ctx.onPermissionRequest,
    onBeforeExternalWait: ctx.onBeforeExternalWait,
    onAfterExternalWait: ctx.onAfterExternalWait,
    signal: ctx.signal,
    toolCall: {
      name: 'edit_file',
      kind: 'edit',
      title: `edit_file ${safe.resolved}`,
      rawInput: {
        path: safe.resolved,
        occurrences,
        replace_all: replaceAll,
        target_preview: target.slice(0, 120),
      },
    },
    options: [
      { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' },
    ],
  });
  if (!allowed) {
    return JSON.stringify({ ok: false, denied: true, error: 'User denied edit_file permission' });
  }

  const updated = replaceAll
    ? parts.join(replacement)
    : `${parts[0]}${replacement}${original.slice(parts[0].length + target.length)}`;
  await fs.writeFile(safe.resolved, updated, 'utf8');
  return JSON.stringify({
    ok: true,
    path: safe.resolved,
    replacements: replaceAll ? occurrences : 1,
  });
}

async function execRunCommand(args, ctx) {
  const command = String(args.command || '').trim();
  if (!command) {
    return JSON.stringify({ ok: false, error: 'command is required' });
  }
  let execCwd = ctx.cwd || process.cwd();
  if (args.cwd) {
    const safe = resolveSafePath(args.cwd, ctx.cwd);
    if (!safe.ok) return JSON.stringify({ ok: false, error: safe.error });
    execCwd = safe.resolved;
  }
  const timeoutMs = clampInt(args.timeout_ms, 30000, 1000, 120000);

  const allowed = await askPermission({
    onPermissionRequest: ctx.onPermissionRequest,
    onBeforeExternalWait: ctx.onBeforeExternalWait,
    onAfterExternalWait: ctx.onAfterExternalWait,
    signal: ctx.signal,
    toolCall: {
      name: 'run_command',
      kind: 'execute',
      title: `run_command: ${command.slice(0, 80)}`,
      rawInput: { command, cwd: execCwd },
    },
    options: [
      { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
      { optionId: 'allow_always', name: 'Always allow', kind: 'allow_always' },
      { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' },
    ],
  });
  if (!allowed) {
    return JSON.stringify({ ok: false, denied: true, error: 'User denied run_command permission' });
  }

  const shell = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
  const flag = process.platform === 'win32' ? '/c' : '-c';
  try {
    const { stdout, stderr } = await execFileAsync(shell, [flag, command], {
      cwd: execCwd,
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      signal: ctx.signal,
      env: process.env,
    });
    const combined = [
      stdout ? String(stdout).trimEnd() : '',
      stderr ? `[stderr]\n${String(stderr).trimEnd()}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    return truncateOutput(combined || '(exit 0, no output)', MAX_OUTPUT_CHARS);
  } catch (err) {
    if (ctx.signal?.aborted) {
      throw err;
    }
    const exitCode = Number.isInteger(err?.code) ? err.code : null;
    const parts = [
      `Command failed${exitCode !== null ? ` (exit ${exitCode})` : ''}: ${err?.message || String(err)}`,
      err?.stdout ? `[stdout]\n${String(err.stdout).trimEnd()}` : '',
      err?.stderr ? `[stderr]\n${String(err.stderr).trimEnd()}` : '',
    ].filter(Boolean);
    return truncateOutput(parts.join('\n'), MAX_OUTPUT_CHARS);
  }
}

export async function executeLocalTool({
  name,
  rawArgs,
  cwd = process.cwd(),
  sandbox = true,
  signal,
  onPermissionRequest = null,
  onBeforeExternalWait = null,
  onAfterExternalWait = null,
  runWebSearchScript = null,
}) {
  const toolName = String(name || '').trim();
  const parsed = parseJsonArgs(rawArgs);
  if (!parsed.ok) {
    return JSON.stringify({ ok: false, error: parsed.error });
  }
  const args = parsed.args;

  if (MUTATING_TOOL_NAMES.has(toolName) && sandbox) {
    return JSON.stringify({
      ok: false,
      sandbox_blocked: true,
      error: `${toolName} is blocked while sandbox mode is enabled`,
    });
  }

  try {
    switch (toolName) {
      case 'read_file':
        return await execReadFile(args, cwd);
      case 'list_dir':
        return await execListDir(args, cwd);
      case 'find_by_name':
        return await execFindByName(args, cwd);
      case 'grep_search':
        return await execGrepSearch(args, cwd);
      case 'web_fetch_detail':
        return await execWebFetchDetail(args, { signal, runWebSearchScript });
      case 'web_search':
        return await execWebSearch(args, { signal, runWebSearchScript });
      case 'write_file':
        return await execWriteFile(args, { cwd, signal, onPermissionRequest, onBeforeExternalWait, onAfterExternalWait });
      case 'edit_file':
        return await execEditFile(args, { cwd, signal, onPermissionRequest, onBeforeExternalWait, onAfterExternalWait });
      case 'run_command':
        return await execRunCommand(args, { cwd, signal, onPermissionRequest, onBeforeExternalWait, onAfterExternalWait });
      default:
        return JSON.stringify({ ok: false, error: `Unsupported local tool: ${toolName}` });
    }
  } catch (err) {
    if (err?.name === 'AbortError' || signal?.aborted) {
      throw err;
    }
    return JSON.stringify({ ok: false, error: err?.message || String(err) });
  }
}
