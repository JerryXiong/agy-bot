/**
 * Fail-closed tool/command signature extraction & option matching for persistent permission grants.
 * Pure Node ESM, zero external dependencies.
 */

import path from 'node:path';

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const UNSAFE_UNQUOTED_CHAR_RE = /[;&|><`()$*?!{}[\]~]/;
const SAFE_ENV_ASSIGNMENT_KEY_RE = /^(AGY_[A-Z0-9_]+|LANG|LC_[A-Z0-9_]+|TZ|NO_COLOR|CLICOLOR|TERM)$/;
const SAFE_EXEC_TOKEN_RE = /^[A-Za-z0-9._/@:+-]+$/;
const SAFE_SUBCOMMAND_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const DISALLOWED_CMD_BASENAMES = new Set([
  'sh',
  'bash',
  'zsh',
  'fish',
  'dash',
  'ksh',
  'csh',
  'tcsh',
  'ash',
  'env',
  'sudo',
  'su',
  'doas',
  'eval',
  'exec',
  'xargs',
  'nohup',
  'timeout',
  'command',
  'builtin',
  'python',
  'python2',
  'python3',
  'node',
  'nodejs',
  'deno',
  'bun',
  'ruby',
  'perl',
  'php',
  'osascript',
  'swift',
  'awk',
  'gawk',
  'sed',
  'rm',
  'rmdir',
  'unlink',
  'mv',
  'cp',
  'ln',
  'install',
  'dd',
  'mkfs',
  'chmod',
  'chown',
  'chgrp',
  'kill',
  'killall',
  'pkill',
  'find',
  'open',
  'security',
  'curl',
  'wget',
  'nc',
  'ncat',
  'socat',
  'ssh',
  'scp',
  'sftp',
  'rsync',
  'git',
  'docker',
  'podman',
  'kubectl',
  'helm',
  'terraform',
  'pulumi',
  'npx',
  'uv',
  'pip',
  'pip3',
  'make',
  'tsx',
  'expect',
  'tclsh',
  'lua',
  'tmux',
  'nice',
  'time',
  'caffeinate',
  'tar',
  'unzip',
  'launchctl',
  'defaults',
  'diskutil',
  'sqlite3',
  'agy',
]);

export const SUBCOMMAND_SCOPED_CLIS = new Set(['gh', 'gcloud', 'firebase']);

export const SAFE_READONLY_TOOL_NAMES = new Set([
  'read_file',
  'view_file',
  'list_dir',
  'find_by_name',
  'grep_search',
  'search_web',
  'web_search',
]);

const MUTATING_OR_EXEC_KINDS = new Set(['edit', 'write', 'delete', 'execute']);

function nonGrantable(reason, toolName = '') {
  return {
    grantable: false,
    signature: '',
    matchKind: 'none',
    toolName,
    displayLabel: '',
    sampleDetail: '',
    reason,
  };
}

/**
 * Quote-aware fail-closed shell tokenizer for single simple commands.
 * Rejects compound operators, expansions, globs, and control characters.
 */
export function tokenizeSimpleCommand(cmdLine) {
  const input = String(cmdLine ?? '');
  if (!input.trim()) {
    return { ok: false, reason: 'empty_command', tokens: [] };
  }
  if (CONTROL_CHAR_RE.test(input)) {
    return { ok: false, reason: 'control_chars_in_command', tokens: [] };
  }

  const tokens = [];
  let current = '';
  let inToken = false;
  let wasQuoted = false;
  let inSingle = false;
  let inDouble = false;
  let escaped = false;

  const flush = () => {
    if (inToken) {
      tokens.push({ value: current, wasQuoted });
      current = '';
      inToken = false;
      wasQuoted = false;
    }
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      } else {
        current += ch;
      }
      continue;
    }

    if (inDouble) {
      if (escaped) {
        if (ch === '"' || ch === '\\' || ch === '$' || ch === '`') {
          current += ch;
        } else {
          current += `\\${ch}`;
        }
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '`') {
        return { ok: false, reason: 'command_substitution', tokens: [] };
      }
      if (ch === '$') {
        return { ok: false, reason: 'command_or_var_expansion', tokens: [] };
      }
      if (ch === '"') {
        inDouble = false;
      } else {
        current += ch;
      }
      continue;
    }

    // Outside quotes
    if (escaped) {
      if (UNSAFE_UNQUOTED_CHAR_RE.test(ch)) {
        return { ok: false, reason: 'compound_or_unsafe_shell', tokens: [] };
      }
      if (ch !== ' ' && ch !== '\t' && ch !== "'" && ch !== '"' && ch !== '\\') {
        return { ok: false, reason: 'unsupported_unquoted_escape', tokens: [] };
      }
      inToken = true;
      current += ch;
      escaped = false;
      continue;
    }

    if (ch === '\\') {
      escaped = true;
      inToken = true;
      continue;
    }

    if (UNSAFE_UNQUOTED_CHAR_RE.test(ch)) {
      return { ok: false, reason: 'compound_or_unsafe_shell', tokens: [] };
    }

    if (ch === ' ' || ch === '\t') {
      flush();
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      inToken = true;
      wasQuoted = true;
      continue;
    }

    if (ch === '"') {
      inDouble = true;
      inToken = true;
      wasQuoted = true;
      continue;
    }

    inToken = true;
    current += ch;
  }

  if (inSingle || inDouble || escaped) {
    return { ok: false, reason: 'unclosed_quote', tokens: [] };
  }

  flush();
  if (tokens.length === 0) {
    return { ok: false, reason: 'empty_command', tokens: [] };
  }
  return { ok: true, tokens };
}

function isCommandLikeTool(lowerName, rawKind, rawInput) {
  if (
    lowerName === 'run_command' ||
    lowerName.includes('command') ||
    lowerName.includes('shell') ||
    lowerName.includes('exec') ||
    lowerName === 'bash' ||
    lowerName === 'terminal' ||
    rawKind === 'execute'
  ) {
    return true;
  }
  if (rawInput && typeof rawInput === 'object') {
    return (
      rawInput.CommandLine !== undefined ||
      rawInput.commandLine !== undefined ||
      rawInput.command !== undefined ||
      rawInput.cmd !== undefined ||
      rawInput.script !== undefined ||
      Array.isArray(rawInput.argv)
    );
  }
  return false;
}

export function extractPermissionSignature(toolCall) {
  if (!toolCall || typeof toolCall !== 'object') {
    return nonGrantable('missing_tool_call');
  }

  const rawName = String(toolCall.name || '').trim();
  const lowerName = rawName.toLowerCase();
  const rawKind = String(toolCall.kind || '').trim().toLowerCase();
  const rawInput =
    toolCall.rawInput && typeof toolCall.rawInput === 'object'
      ? toolCall.rawInput
      : toolCall.args && typeof toolCall.args === 'object'
        ? toolCall.args
        : null;

  // 1. Command / Shell execution path
  if (isCommandLikeTool(lowerName, rawKind, rawInput)) {
    const cmdLine = String(
      rawInput?.CommandLine ?? rawInput?.commandLine ?? rawInput?.command ?? rawInput?.cmd ?? ''
    ).trim();

    if (!cmdLine || rawInput?.script !== undefined || Array.isArray(rawInput?.argv)) {
      return nonGrantable('empty_or_unsupported_command', rawName);
    }

    const tokRes = tokenizeSimpleCommand(cmdLine);
    if (!tokRes.ok) {
      return nonGrantable(tokRes.reason, rawName);
    }

    const tokens = tokRes.tokens;
    let idx = 0;
    while (idx < tokens.length) {
      const tk = tokens[idx];
      if (!tk.wasQuoted && /^[A-Za-z_][A-Za-z0-9_]*=.*$/.test(tk.value)) {
        const eqIdx = tk.value.indexOf('=');
        const envKey = tk.value.slice(0, eqIdx);
        if (!SAFE_ENV_ASSIGNMENT_KEY_RE.test(envKey)) {
          return nonGrantable('unsafe_env_override', rawName);
        }
        idx += 1;
        continue;
      }
      break;
    }

    const execTokenObj = tokens[idx];
    if (!execTokenObj || !execTokenObj.value) {
      return nonGrantable('missing_executable', rawName);
    }
    if (execTokenObj.wasQuoted) {
      return nonGrantable('quoted_executable_rejected', rawName);
    }

    const execToken = execTokenObj.value;
    if (execToken.includes('\\')) {
      return nonGrantable('invalid_path_separator', rawName);
    }
    if (execToken.endsWith('/')) {
      return nonGrantable('invalid_executable_path', rawName);
    }
    if (!SAFE_EXEC_TOKEN_RE.test(execToken)) {
      return nonGrantable('unsafe_executable_token', rawName);
    }

    const baseName = path.posix.basename(execToken).toLowerCase();
    if (!baseName || DISALLOWED_CMD_BASENAMES.has(baseName)) {
      return nonGrantable('disallowed_generic_or_dangerous_cmd', rawName);
    }

    let signature;
    let displayLabel;
    if (execToken.includes('/')) {
      if (!execToken.startsWith('/')) {
        return nonGrantable('relative_path_command', rawName);
      }
      const normPath = path.posix.normalize(execToken);
      if (normPath === '/' || normPath.endsWith('/')) {
        return nonGrantable('invalid_executable_path', rawName);
      }
      signature = `cmd_path:${normPath}`;
      displayLabel = normPath;
    } else {
      signature = `cmd:${execToken}`;
      displayLabel = execToken;
    }

    if (SUBCOMMAND_SCOPED_CLIS.has(baseName)) {
      const subTok = tokens[idx + 1];
      if (!subTok || subTok.wasQuoted || !SAFE_SUBCOMMAND_RE.test(subTok.value)) {
        return nonGrantable('missing_subcommand', rawName);
      }
      const sub = subTok.value.toLowerCase();
      signature = `${signature}:${sub}`;
      displayLabel = `${displayLabel} ${sub}`;
    }

    return {
      grantable: true,
      signature,
      matchKind: 'cmd',
      toolName: rawName || 'run_command',
      displayLabel,
      sampleDetail: cmdLine.slice(0, 220),
    };
  }

  // 2. MCP Tool Path
  if (lowerName === 'call_mcp_tool' && rawInput?.ServerName && rawInput?.ToolName) {
    const server = String(rawInput.ServerName).trim();
    const tool = String(rawInput.ToolName).trim();
    if (
      !server ||
      !tool ||
      /\s/.test(server) ||
      /\s/.test(tool) ||
      CONTROL_CHAR_RE.test(server) ||
      CONTROL_CHAR_RE.test(tool)
    ) {
      return nonGrantable('invalid_mcp_target', rawName);
    }
    return {
      grantable: true,
      signature: `mcp:${server}/${tool}`,
      matchKind: 'mcp',
      toolName: rawName,
      displayLabel: `${server}/${tool}`,
      sampleDetail: `${server}/${tool}`,
    };
  }

  // 3. Fail-closed Read-Only Safe Tool Allowlist
  if (
    rawName &&
    !CONTROL_CHAR_RE.test(rawName) &&
    !/\s/.test(rawName) &&
    SAFE_READONLY_TOOL_NAMES.has(lowerName) &&
    !MUTATING_OR_EXEC_KINDS.has(rawKind)
  ) {
    const sample =
      rawInput?.Path ?? rawInput?.path ?? rawInput?.query ?? rawInput?.q ?? rawName;
    return {
      grantable: true,
      signature: `tool:${lowerName}`,
      matchKind: 'tool',
      toolName: rawName,
      displayLabel: rawName,
      sampleDetail: String(sample).slice(0, 220),
    };
  }

  return nonGrantable('unidentifiable_or_mutating_tool', rawName);
}

function optionText(opt, fallbackId = '') {
  return `${String(opt?.kind || '')} ${String(opt?.optionId || fallbackId || '')}`.toLowerCase();
}

export function isRejectOption(options, optionId) {
  const targetId = String(optionId || '');
  const list = Array.isArray(options) ? options : [];
  const matched = list.find((o) => o && String(o.optionId || '') === targetId);
  return /(reject|deny|cancel)/i.test(optionText(matched, targetId));
}

export function isAlwaysAllowOption(options, optionId) {
  if (isRejectOption(options, optionId)) return false;
  const targetId = String(optionId || '');
  const list = Array.isArray(options) ? options : [];
  const matched = list.find((o) => o && String(o.optionId || '') === targetId);
  return /allow_always/i.test(optionText(matched, targetId));
}

/**
 * Picks the safest allow option for Sidecar-authoritative auto-grants.
 * Prefers allow_once over allow_always so Sidecar revocation works immediately even in active ACP sessions.
 */
export function pickAllowOption(options) {
  if (!Array.isArray(options) || options.length === 0) {
    return { optionId: 'allow_once', kind: 'allow_once' };
  }

  const valid = options.filter((o) => o && o.optionId && !isRejectOption([o], o.optionId));
  if (valid.length === 0) {
    return null;
  }

  const onceOpt = valid.find((o) => /allow_once/i.test(optionText(o)));
  if (onceOpt) {
    return { optionId: String(onceOpt.optionId), kind: onceOpt.kind || 'allow_once' };
  }

  const otherAllow = valid.find((o) => /allow/i.test(optionText(o)) && !/allow_always/i.test(optionText(o)));
  if (otherAllow) {
    return { optionId: String(otherAllow.optionId), kind: otherAllow.kind || 'allow' };
  }

  const alwaysOpt = valid.find((o) => /allow_always/i.test(optionText(o)));
  if (alwaysOpt) {
    return { optionId: String(alwaysOpt.optionId), kind: alwaysOpt.kind || 'allow_always' };
  }

  return null;
}

export function pickOnceEquivalentOption(options, selectedOptionId) {
  const picked = pickAllowOption(options);
  if (picked?.optionId && !isAlwaysAllowOption(options, picked.optionId)) {
    return picked.optionId;
  }
  return String(selectedOptionId || picked?.optionId || 'allow_once');
}
