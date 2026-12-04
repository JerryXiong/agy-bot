/**
 * Single-source-of-truth per-agent capability & permission catalog,
 * Antigravity host preset sync reader, and ACP tool classifier.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const PERMISSION_MODES = ['request-review', 'default', 'auto', 'turbo'];

export const PERMISSION_MODE_CATALOG = [
  {
    id: 'request-review',
    labelEn: 'Request Review',
    labelZh: '逐条审核',
    descEn: 'Every command requires approval.',
    descZh: '每条命令执行前都需人工确认。',
    acpModeId: 'default',
    cliPreset: 'request-review',
  },
  {
    id: 'default',
    labelEn: 'Default',
    labelZh: '默认',
    descEn: 'Ask before sensitive operations.',
    descZh: '执行敏感操作前弹窗确认。',
    acpModeId: 'default',
    cliPreset: 'default',
  },
  {
    id: 'auto',
    labelEn: 'Auto',
    labelZh: '自动',
    descEn: 'Automatically decide if commands run.',
    descZh: '由引擎自动判断是否直接执行。',
    acpModeId: 'auto',
    cliPreset: 'auto',
  },
  {
    id: 'turbo',
    labelEn: 'Turbo',
    labelZh: 'Turbo',
    descEn: 'Run all commands without restrictions.',
    descZh: '无确认限制，自动放行所有已授权操作。',
    acpModeId: 'auto',
    cliPreset: 'turbo',
  },
];

const VALID_PERMISSION_MODES = new Set(PERMISSION_MODES);

const HOST_PRESET_MAP = {
  AGENT_PERMISSION_PRESET_REQUEST_REVIEW: 'request-review',
  AGENT_PERMISSION_PRESET_DEFAULT: 'default',
  AGENT_PERMISSION_PRESET_AUTO: 'auto',
  AGENT_PERMISSION_PRESET_TURBO: 'turbo',
};

const HOST_AUTO_EXEC_MAP = {
  CASCADE_COMMANDS_AUTO_EXECUTION_OFF: 'request-review',
  CASCADE_COMMANDS_AUTO_EXECUTION_AUTO: 'auto',
  CASCADE_COMMANDS_AUTO_EXECUTION_EAGER: 'turbo',
};

export function normalizePermissionMode(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (clean === 'inherit' || !clean) return 'inherit';
  if (VALID_PERMISSION_MODES.has(clean)) return clean;
  if (clean === 'request_review') return 'request-review';
  return 'inherit';
}

export function readAntigravityHostPermissions({ configPath, homeDir } = {}) {
  const resolvedPath =
    configPath ||
    (!homeDir && process.env.AGY_BOT_HOST_CONFIG ? process.env.AGY_BOT_HOST_CONFIG : '') ||
    path.join(homeDir || os.homedir(), '.gemini', 'config', 'config.json');
  const fallback = {
    available: false,
    mode: null,
    rawPreset: null,
    autoExecutionPolicy: null,
    enableTerminalSandbox: null,
    sourceLabel: '~/.gemini/config/config.json',
  };
  try {
    if (!fs.existsSync(resolvedPath)) return fallback;
    const rawText = fs.readFileSync(resolvedPath, 'utf8');
    const parsed = JSON.parse(rawText);
    const userSettings = parsed && typeof parsed === 'object' ? parsed.userSettings : null;
    if (!userSettings || typeof userSettings !== 'object') {
      return fallback;
    }
    const rawPreset = typeof userSettings.permissionPreset === 'string' ? userSettings.permissionPreset.trim() : null;
    const autoExecutionPolicy =
      typeof userSettings.autoExecutionPolicy === 'string' ? userSettings.autoExecutionPolicy.trim() : null;
    const enableTerminalSandbox =
      typeof userSettings.enableTerminalSandbox === 'boolean' ? userSettings.enableTerminalSandbox : null;

    const mappedMode =
      (rawPreset && HOST_PRESET_MAP[rawPreset]) ||
      (autoExecutionPolicy && HOST_AUTO_EXEC_MAP[autoExecutionPolicy]) ||
      null;

    return {
      available: Boolean(mappedMode),
      mode: mappedMode,
      rawPreset,
      autoExecutionPolicy,
      enableTerminalSandbox,
      sourceLabel: '~/.gemini/config/config.json',
    };
  } catch {
    return fallback;
  }
}

export function resolveEffectivePermissionMode(bot = {}, hostPerms = null) {
  const configuredMode = normalizePermissionMode(bot?.permissionMode);
  const hostMode = hostPerms?.mode && VALID_PERMISSION_MODES.has(hostPerms.mode) ? hostPerms.mode : null;

  if (configuredMode !== 'inherit') {
    return {
      mode: configuredMode,
      configuredMode,
      source: 'bot',
      hostMode,
      fromSettings: false,
    };
  }
  if (bot?.permissions?.['auto.turbo'] === true) {
    return {
      mode: 'turbo',
      configuredMode: 'inherit',
      source: 'legacy-turbo',
      hostMode,
      fromSettings: false,
    };
  }
  if (hostMode) {
    return {
      mode: hostMode,
      configuredMode: 'inherit',
      source: 'antigravity-settings',
      hostMode,
      fromSettings: true,
    };
  }
  return {
    mode: 'auto',
    configuredMode: 'inherit',
    source: 'default',
    hostMode: null,
    fromSettings: false,
  };
}

export const PERMISSION_CATALOG = [
  {
    key: 'auto.turbo',
    group: 'general',
    risk: 'danger',
    labelEn: 'Turbo mode (auto-approve allowed tools)',
    labelZh: 'Turbo 模式（已勾选权限免确认自动放行）',
    descEn: 'Auto-approve ACP tool calls whose capability is checked below without pausing to ask; unchecked capabilities remain blocked.',
    descZh: '对下方已勾选允许的能力自动放行，无需每次弹窗停下确认；未勾选的敏感能力仍会被拦截。',
  },
  {
    key: 'fs.read',
    group: 'general',
    risk: 'read',
    labelEn: 'Read local files',
    labelZh: '读取本地文件',
    descEn: 'Inspect workspace files, directories, and read-only reports.',
    descZh: '查看工作区目录、代码与只读报告文件。',
  },
  {
    key: 'fs.write',
    group: 'general',
    risk: 'write',
    labelEn: 'Edit / write local files',
    labelZh: '写入与修改文件',
    descEn: 'Create, modify, or patch local files inside workspace.',
    descZh: '在工作区内创建、修改或写入本地文件。',
  },
  {
    key: 'shell.exec',
    group: 'general',
    risk: 'danger',
    labelEn: 'Run terminal commands',
    labelZh: '执行终端命令',
    descEn: 'Invoke shell, PowerShell, build scripts, or CLI tools.',
    descZh: '运行终端命令、构建脚本或 CLI 工具。',
  },
  {
    key: 'web.search',
    group: 'general',
    risk: 'read',
    labelEn: 'Web search & fetch',
    labelZh: '联网检索与抓取',
    descEn: 'Query public web pages, search APIs, or feeds.',
    descZh: '访问搜索工具与网页抓取公开资料。',
  },
  {
    key: 'external.write',
    group: 'external',
    risk: 'danger',
    labelEn: 'External platform writes',
    labelZh: '外部平台写操作',
    descEn: 'Publish comments, PRs, or external submissions.',
    descZh: '在 GitHub 等外部平台发表评论或提交变更。',
  },
];

export const VALID_PERMISSION_KEYS = new Set(PERMISSION_CATALOG.map((item) => item.key));

export function getDefaultPermissionsForBot(bot = {}) {
  const sandboxed = bot?.sandbox === undefined ? true : Boolean(bot.sandbox);
  return {
    'auto.turbo': false,
    'fs.read': true,
    'fs.write': !sandboxed,
    'shell.exec': !sandboxed,
    'web.search': true,
    'external.write': false,
  };
}

export function normalizePermissions(raw, bot = {}) {
  const base = getDefaultPermissionsForBot(bot);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return base;
  }
  for (const [k, v] of Object.entries(raw)) {
    if (VALID_PERMISSION_KEYS.has(k) && typeof v === 'boolean') {
      base[k] = v;
    }
  }
  return base;
}

export function classifyAcpToolPermission(toolCall) {
  if (!toolCall || typeof toolCall !== 'object') return null;
  const descriptor = [
    toolCall.name,
    toolCall.title,
    toolCall.kind,
    toolCall.toolName,
    toolCall.rawInput?.command,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (!descriptor) return null;

  if (/(run_command|shell|terminal|bash|powershell|pwsh|cmd\.exe|\bexec\b|spawn)/i.test(descriptor)) {
    return 'shell.exec';
  }
  if (/(write_file|edit_file|replace_file|create_file|delete_file|unlink|mkdir|\bpatch\b|\bmove\b|\bwrite\b|\bedit\b|\bremove\b|\bdelete\b)/i.test(descriptor)) {
    return 'fs.write';
  }
  if (/(read_file|view_file|list_dir|find_by_name|grep_search|search_files|\bglob\b|\bcat\b|\bread\b|\blist\b)/i.test(descriptor)) {
    return 'fs.read';
  }
  if (/(search_web|web_search|web_fetch|fetch_url|read_url|browser|http_get|\bcurl\b|\bweb\b|\bfetch\b)/i.test(descriptor)) {
    return 'web.search';
  }
  if (/(comment|create_issue|open_pr|pull_request|publish|submit|post_message)/i.test(descriptor)) {
    return 'external.write';
  }
  return null;
}
