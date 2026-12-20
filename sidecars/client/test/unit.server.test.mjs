/**
 * Fast Backend Unit Tests for Agy Bot Sidecar modules.
 * Covers prompts.mjs, db.mjs, orchestrator.mjs parsers, engine-acp.mjs,
 * engine-local.mjs (including streaming idle watchdog), and sse-hub.mjs.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import {
  INITIAL_BOTS,
  buildChiefSystemPrompt,
  buildGroupSystemPrompt,
  buildSpecialistSystemPrompt,
  writeBotPromptFile,
} from '../server/prompts.mjs';
import { createDatabase, normalizeEngineKind, resolveDataDir } from '../server/db.mjs';
import {
  extractPermissionSignature,
  isAlwaysAllowOption,
  isRejectOption,
  pickAllowOption,
  pickOnceEquivalentOption,
  tokenizeSimpleCommand,
} from '../server/permission-grants.mjs';
import {
  createOrchestrator,
  parseActionBlocks,
  parseCreateBotIntent,
  stripStreamingActionTags,
} from '../server/orchestrator.mjs';
import { startServer } from '../main.mjs';
import {
  RUNTIME_CONFIG_FILENAME,
  loadRuntimeConfig,
  parseRuntimeConfig,
  resolveRuntimeConfigPath,
} from '../server/runtime-config.mjs';
import {
  buildAcpChildEnv,
  closeAcpClient,
  createAcpClient,
  isAcpAvailable,
  mapAcpModelId,
  normalizeAcpProxyConfig,
  parseScutilProxyOutput,
  resolveAcpBinary,
  resolveAcpCommand,
  resolveAcpWarmPoolConfig,
} from '../server/engine-acp.mjs';
import {
  isLocalWebSearchAvailable,
  normalizeLocalBaseUrl,
  resolveLocalConfig,
  runLocalTurn,
} from '../server/engine-local.mjs';
import { createSseHub } from '../server/sse-hub.mjs';
import { readTranscriptContextUsage, computeEntityContextUsage } from '../server/context-usage.mjs';
import { encodeQrMatrix, renderQrSvg } from '../server/qr.mjs';
import {
  buildPairingUri,
  classifyRequest,
  createRateLimiter,
  extractAuthCredential,
  generateClientToken,
  generatePairingCode,
  hasExternalProxyIndicators,
  isAllowedHost,
  isAllowedOrigin,
  matchesAllowedHostEntry,
  normalizePairingCode,
  parseTailscaleServeJson,
  sha256Hex,
} from '../server/auth.mjs';

async function createTempDir(prefix = 'agy-bot-unit-') {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

test('prompts.mjs seeds only Chief and renders bilingual prompts cleanly', async () => {
  assert.equal(INITIAL_BOTS.length, 1);
  assert.equal(INITIAL_BOTS[0].id, 'chief');
  assert.equal(INITIAL_BOTS[0].kind, 'chief');
  assert.equal(INITIAL_BOTS[0].engine, 'acp');

  const chiefEmptyEn = buildChiefSystemPrompt([], 'en');
  assert.match(chiefEmptyEn, /No specialist bots created yet/);
  assert.match(chiefEmptyEn, /CREATE_BOT/);
  assert.match(chiefEmptyEn, /DELEGATE/);

  const chiefWithBotsZh = buildChiefSystemPrompt(
    [
      {
        id: 'coder',
        kind: 'bot',
        name: '技术官',
        role: 'Architecture',
        keywords: 'ts, node',
        model: 'claude-opus-5-5-high',
        sandbox: 0,
      },
    ],
    'zh',
    { id: 'chief', kind: 'chief', tone: '优先读取本地数据库' }
  );
  assert.match(chiefWithBotsZh, /botId="coder"/);
  assert.match(chiefWithBotsZh, /可执行工程任务/);
  assert.match(chiefWithBotsZh, /优先读取本地数据库/);

  const chiefWithToneEn = buildChiefSystemPrompt(
    [{ id: 'chief', kind: 'chief', tone: 'Always cite exact line numbers.' }],
    'en'
  );
  assert.match(chiefWithToneEn, /Custom guidelines & tone:/);
  assert.match(chiefWithToneEn, /Always cite exact line numbers\./);

  const sandboxedSpec = buildSpecialistSystemPrompt(
    { name: 'Auditor', role: 'Security', sandbox: true, skills: ['search'] },
    'en'
  );
  assert.match(sandboxedSpec, /Sandbox enabled/);

  const workspaceSpecZh = buildSpecialistSystemPrompt(
    { name: '技术官', role: '工程', sandbox: false },
    'zh'
  );
  assert.match(workspaceSpecZh, /工程执行权限/);

  const groupPrompt = buildGroupSystemPrompt(
    { name: 'Core', role: 'Review', subtitle: '3 members' },
    { name: 'Coder', role: 'Code' },
    [{ role: 'user', text: 'Check PR', time: '10:00' }],
    'en'
  );
  assert.match(groupPrompt, /Core/);
  assert.match(groupPrompt, /\[10:00\] User: Check PR/);

  const tmpDir = await createTempDir();
  try {
    const promptPath = writeBotPromptFile(tmpDir, {
      id: 'custom/bot:1',
      name: 'Coder',
      role: 'Code',
      engine: 'acp',
      model: 'gemini-4-neon-high',
      sandbox: true,
    });
    const content = await fs.readFile(promptPath, 'utf8');
    assert.ok(promptPath.endsWith('custom_bot_1.md'));
    assert.match(content, /^# Coder/m);
    assert.match(content, /## System Prompt/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('db.mjs normalizes engines, persists settings, manages group members, and clears threads cleanly', async () => {
  assert.equal(normalizeEngineKind('resident'), 'acp');
  assert.equal(normalizeEngineKind('acp'), 'acp');
  assert.equal(normalizeEngineKind('unknown'), 'acp');
  assert.equal(normalizeEngineKind(''), 'acp');
  assert.equal(normalizeEngineKind('omlx'), 'local');
  assert.equal(normalizeEngineKind('lmstudio'), 'local');
  assert.equal(normalizeEngineKind('ollama'), 'local');
  assert.equal(normalizeEngineKind('local'), 'local');

  const tmpDir = await createTempDir();
  let db = createDatabase(tmpDir);
  try {
    assert.equal(db.getSetting('missing_key', 'fallback'), 'fallback');
    db.setSetting('local_llm', { preset: 'ollama', baseUrl: 'http://127.0.0.1:11434', apiKey: '' });
    assert.deepEqual(db.getSetting('local_llm'), {
      preset: 'ollama',
      baseUrl: 'http://127.0.0.1:11434',
      apiKey: '',
    });

    const coder = db.createBot({ id: 'coder', name: 'Coder', role: 'Code', engine: 'resident' });
    assert.equal(coder.engine, 'acp');

    db.updateBot(coder.id, { unreadDelta: 3, agyConversationId: 'conv-123' });
    assert.equal(db.getEntity(coder.id).unread, 3);
    db.updateBot(coder.id, { unreadDelta: -99 });
    assert.equal(db.getEntity(coder.id).unread, 0);

    // Group creation deduplicates and drops invalid/group member IDs
    const grp = db.createGroup({
      id: 'grp_1',
      name: 'Eng',
      members: ['chief', 'coder', 'coder', 'nonexistent'],
    });
    assert.deepEqual(grp.members, ['chief', 'coder']);

    // Trying to inject a group ID into members is stripped
    const updatedGrp = db.updateBot('grp_1', { members: ['chief', 'coder', 'grp_1'] });
    assert.deepEqual(updatedGrp.members, ['chief', 'coder']);
    assert.equal(updatedGrp.role, '2 members');
    assert.equal(updatedGrp.subtitle, '2 members');

    // Stale auto-count subtitle (e.g., "4 members" or "4位成员") syncs on member change,
    // while genuine custom descriptions are preserved.
    db.updateBot('grp_1', { subtitle: '4位成员' });
    const syncedFromZh = db.updateBot('grp_1', { members: ['chief'] });
    assert.equal(syncedFromZh.role, '1 members');
    assert.equal(syncedFromZh.subtitle, '1 members');

    db.updateBot('grp_1', { subtitle: 'Custom Channel Description' });
    const keptCustom = db.updateBot('grp_1', { members: ['chief', 'coder'] });
    assert.equal(keptCustom.role, '2 members');
    assert.equal(keptCustom.subtitle, 'Custom Channel Description');

    // Chief cannot be deleted; deleting specialist removes it from groups cleanly
    assert.equal(db.deleteBot('chief'), false);
    db.addMessage({ threadId: coder.id, role: 'user', text: 'Ping' });
    assert.equal(db.getMessages(coder.id).length, 1);

    db.clearThreadMessages(coder.id);
    assert.equal(db.getMessages(coder.id).length, 0);
    assert.equal(db.getEntity(coder.id).agyConversationId, null);

    assert.equal(db.deleteBot(coder.id), true);
    assert.deepEqual(db.getEntity('grp_1').members, ['chief']);

    assert.equal(db.deleteBot('grp_1'), true);
    assert.equal(db.getEntity('grp_1'), null);

    // Reopen DB to verify persistence
    db.close();
    db = createDatabase(tmpDir);
    assert.equal(db.getSetting('local_llm')?.preset, 'ollama');
  } finally {
    db.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('db.mjs migrates legacy bots table lacking avatar_url and persists avatarUrl + colors', async () => {
  const legacyDir = await createTempDir('agy-bot-migrate-');
  const dbPath = path.join(legacyDir, 'agy-bot.db');
  const rawDb = new DatabaseSync(dbPath);
  rawDb.exec(`
    CREATE TABLE bots (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'bot',
      name TEXT NOT NULL,
      short TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT '',
      subtitle TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#5EB5F7',
      bg1 TEXT NOT NULL DEFAULT '#1E3A5F',
      bg2 TEXT NOT NULL DEFAULT '#0F223A',
      pinned INTEGER NOT NULL DEFAULT 0,
      unread INTEGER NOT NULL DEFAULT 0,
      last_time TEXT NOT NULL DEFAULT '',
      last_preview TEXT NOT NULL DEFAULT '',
      engine TEXT NOT NULL DEFAULT 'acp',
      model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen-high',
      tone TEXT NOT NULL DEFAULT '',
      sandbox INTEGER NOT NULL DEFAULT 1,
      skills_json TEXT NOT NULL DEFAULT '[]',
      keywords TEXT NOT NULL DEFAULT '',
      members_json TEXT NOT NULL DEFAULT '[]',
      agy_conversation_id TEXT,
      custom INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 100,
      created_at TEXT NOT NULL
    );
    INSERT INTO bots (id, kind, name, short, created_at) VALUES ('chief', 'chief', 'Chief', 'CH', '2026-01-01T00:00:00.000Z');
  `);
  rawDb.close();

  const db = createDatabase(legacyDir);
  try {
    const chief = db.getEntity('chief');
    assert.equal(chief.avatarUrl, '');
    const updated = db.updateBot('chief', {
      avatarUrl: '/api/avatars/chief-1.png',
      color: '#10B981',
      bg1: '#133A2E',
      bg2: '#0A211A',
    });
    assert.equal(updated.avatarUrl, '/api/avatars/chief-1.png');
    assert.equal(updated.color, '#10B981');
    assert.equal(updated.bg1, '#133A2E');
    assert.equal(updated.bg2, '#0A211A');
  } finally {
    db.close();
    await fs.rm(legacyDir, { recursive: true, force: true });
  }
});

test('orchestrator.mjs parseActionBlocks & parseCreateBotIntent handle valid and malformed inputs', () => {
  const valid = parseActionBlocks(
    'Dispatching now.\n<<<ACTION:DELEGATE {"tasks":[{"botId":"coder","brief":"Check SSE"}]}>>>'
  );
  assert.equal(valid.visibleText, 'Dispatching now.');
  assert.equal(valid.actions.length, 1);
  assert.equal(valid.actions[0].type, 'DELEGATE');

  const malformed = parseActionBlocks(
    'Hello world\n<<<ACTION:CREATE_BOT {broken json>>>\nTrailing line'
  );
  assert.equal(malformed.visibleText, 'Hello world\n\nTrailing line');
  assert.equal(malformed.actions.length, 0);

  const enIntent1 = parseCreateBotIntent('Create a Security Auditor bot focused on OAuth and TLS');
  assert.equal(enIntent1?.name, 'Security Auditor');
  assert.match(enIntent1?.role || '', /OAuth and TLS/);

  const enIntent2 = parseCreateBotIntent('Add an SQL Analyst specialist for query optimization');
  assert.equal(enIntent2?.name, 'SQL Analyst');

  const zhIntent = parseCreateBotIntent('帮我新建一个测试官，负责端到端回归测试');
  assert.equal(zhIntent?.name, '测试官');
  assert.match(zhIntent?.role || '', /端到端回归测试/);

  assert.equal(parseCreateBotIntent('What is the weather today?'), null);
});

test('engine-acp.mjs resolves binary across platforms and maps model aliases', async () => {
  assert.equal(mapAcpModelId(''), 'gemini-4-hydrogen-medium');
  assert.equal(mapAcpModelId('pro'), 'gemini-4-neon-medium');
  assert.equal(mapAcpModelId('helium'), 'gemini-helium-medium');
  assert.equal(mapAcpModelId('Gemini Helium'), 'gemini-helium-medium');
  assert.equal(mapAcpModelId('gemini-helium-high'), 'gemini-helium-high');
  assert.equal(mapAcpModelId('flash'), 'gemini-4-hydrogen-medium');
  assert.equal(mapAcpModelId('flash_lite'), 'gemini-4-hydrogen-low');
  assert.equal(mapAcpModelId('claude-sonnet-5-5-high'), 'claude-sonnet-5-5-high');

  const tmpDir = await createTempDir();
  const winDir = path.join(tmpDir, 'winbin');
  const posixDir = path.join(tmpDir, 'posixbin');
  await fs.mkdir(winDir, { recursive: true });
  await fs.mkdir(posixDir, { recursive: true });

  const winExe = path.join(winDir, 'agy.cmd');
  const posixBin = path.join(posixDir, 'agy');
  await fs.writeFile(winExe, '@echo off\r\n', 'utf8');
  await fs.writeFile(posixBin, '#!/bin/sh\n', { mode: 0o755 });

  try {
    assert.equal(resolveAcpBinary({ AGY_BOT_ACP_BIN: '/custom/agy', PATH: '' }, 'linux'), '/custom/agy');
    assert.equal(resolveAcpBinary({ PATH: posixDir }, 'linux'), posixBin);
    assert.equal(resolveAcpBinary({ PATH: winDir }, 'win32'), winExe);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('engine-acp.mjs parses macOS scutil proxy output, normalizes proxy config, and builds child env safely', () => {
  const scutilHttps = `
    <dictionary> {
      HTTPEnable : 1
      HTTPPort : 10809
      HTTPProxy : 127.0.0.1
      HTTPSEnable : 1
      HTTPSPort : 10808
      HTTPSProxy : 127.0.0.1
      SOCKSEnable : 1
      SOCKSPort : 10808
      SOCKSProxy : 127.0.0.1
    }
  `;
  assert.equal(parseScutilProxyOutput(scutilHttps), 'http://127.0.0.1:10808');

  const scutilSocksOnly = `
    <dictionary> {
      HTTPEnable : 0
      HTTPSEnable : 0
      SOCKSEnable : 1
      SOCKSPort : 7891
      SOCKSProxy : 127.0.0.1
    }
  `;
  assert.equal(parseScutilProxyOutput(scutilSocksOnly), 'socks5://127.0.0.1:7891');
  assert.equal(parseScutilProxyOutput('HTTPEnable : 0\nHTTPSEnable : 0\n'), '');

  assert.deepEqual(normalizeAcpProxyConfig({ mode: 'INVALID', customUrl: 'ftp://bad' }), {
    mode: 'auto',
    customUrl: '',
  });
  assert.deepEqual(normalizeAcpProxyConfig({ mode: 'custom', customUrl: '127.0.0.1:7890/' }), {
    mode: 'custom',
    customUrl: 'http://127.0.0.1:7890',
  });

  const activeEnv = buildAcpChildEnv(
    { PATH: '/usr/bin', NO_PROXY: 'internal.corp' },
    { mode: 'auto', effectiveUrl: 'http://127.0.0.1:10808' }
  );
  assert.equal(activeEnv.HTTPS_PROXY, 'http://127.0.0.1:10808');
  assert.equal(activeEnv.HTTP_PROXY, 'http://127.0.0.1:10808');
  assert.match(activeEnv.NO_PROXY, /internal\.corp/);
  assert.match(activeEnv.NO_PROXY, /127\.0\.0\.1/);

  const directEnv = buildAcpChildEnv(
    { PATH: '/usr/bin', HTTPS_PROXY: 'http://127.0.0.1:10808', http_proxy: 'http://127.0.0.1:10808' },
    { mode: 'direct', effectiveUrl: '' }
  );
  assert.equal(directEnv.HTTPS_PROXY, undefined);
  assert.equal(directEnv.http_proxy, undefined);

  // Unreachable auto proxy and non-existent ephemeral CA bundles must be stripped instead of poisoning agy acp
  const unreachableEnv = buildAcpChildEnv(
    {
      PATH: '/usr/bin',
      HTTPS_PROXY: 'http://127.0.0.1:59999',
      ALL_PROXY: 'socks5://127.0.0.1:59999',
      GRPC_DEFAULT_SSL_ROOTS_FILE_PATH: '/nonexistent/ephemeral_proxy_cert.pem',
    },
    { mode: 'auto', effectiveUrl: '', source: 'unreachable', reachable: false }
  );
  assert.equal(unreachableEnv.HTTPS_PROXY, undefined);
  assert.equal(unreachableEnv.ALL_PROXY, undefined);
  assert.equal(unreachableEnv.GRPC_DEFAULT_SSL_ROOTS_FILE_PATH, undefined);
});

test('engine-acp.mjs idle watchdog resets on activity & permissions while enforcing stall & maxTurnMs caps', async () => {
  const tmpDir = await createTempDir('agy-bot-acp-watchdog-');
  const mockAcpBin = path.join(tmpDir, 'mock-acp-watchdog.mjs');
  const logFile = path.join(tmpDir, 'acp-watchdog.jsonl');

  await fs.writeFile(
    mockAcpBin,
    `#!/usr/bin/env node
import fs from 'node:fs';
const logPath = ${JSON.stringify(logFile)};
const record = (obj) => fs.appendFileSync(logPath, JSON.stringify(obj) + '\\n');
let buf = '';
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
let permSeq = 10;
const pendingPerm = new Map();
const activeIntervals = new Map();
const activePrompts = new Map();

process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    record(msg);

    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    } else if (msg.method === 'session/new') {
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-wd-1' } });
    } else if (msg.method === 'session/set_model' || msg.method === 'session/set_mode') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      const sid = msg.params.sessionId;
      const text = msg.params.prompt?.[0]?.text || '';
      activePrompts.set(sid, msg.id);

      if (text === 'PERIODIC_UPDATES') {
        const events = [
          { delay: 65, update: { sessionUpdate: 'agent_thought_chunk', content: { text: 'plan ' } } },
          { delay: 130, update: { sessionUpdate: 'tool_call', toolCallId: 't1', name: 'run_command', status: 'in_progress' } },
          { delay: 195, update: { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed' } },
          { delay: 260, update: { sessionUpdate: 'usage_update', used: 42 } },
          { delay: 325, update: { sessionUpdate: 'agent_message_chunk', content: { text: 'All done.' } } },
        ];
        for (const ev of events) {
          setTimeout(() => {
            if (activePrompts.get(sid) === msg.id) {
              send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: ev.update } });
            }
          }, ev.delay);
        }
        setTimeout(() => {
          if (activePrompts.get(sid) === msg.id) {
            activePrompts.delete(sid);
            send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
          }
        }, 350);
      } else if (text === 'PERMISSION_WAIT') {
        const permId = ++permSeq;
        pendingPerm.set(permId, { promptId: msg.id, sid });
        setTimeout(() => {
          send({
            jsonrpc: '2.0',
            id: permId,
            method: 'session/request_permission',
            params: {
              sessionId: sid,
              toolCall: { toolCallId: 'tc_p', name: 'run_command' },
              options: [{ optionId: 'allow_once', kind: 'allow_once' }],
            },
          });
        }, 40);
      } else if (text === 'ENDLESS_CHUNKS') {
        const timer = setInterval(() => {
          if (activePrompts.get(sid) !== msg.id) {
            clearInterval(timer);
            return;
          }
          send({
            jsonrpc: '2.0',
            method: 'session/update',
            params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { text: 'tick ' } } },
          });
        }, 55);
        activeIntervals.set(sid, timer);
      }
      // STALL_FOREVER leaves activePrompts pending with zero updates
    } else if (msg.method === 'session/cancel') {
      const sid = msg.params?.sessionId;
      const iv = activeIntervals.get(sid);
      if (iv) {
        clearInterval(iv);
        activeIntervals.delete(sid);
      }
      const promptId = activePrompts.get(sid);
      if (promptId) {
        activePrompts.delete(sid);
        send({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'cancelled' } });
      }
    } else if (msg.id && pendingPerm.has(msg.id)) {
      const { promptId, sid } = pendingPerm.get(msg.id);
      pendingPerm.delete(msg.id);
      setTimeout(() => {
        if (activePrompts.get(sid) === promptId) {
          send({
            jsonrpc: '2.0',
            method: 'session/update',
            params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { text: 'After perm.' } } },
          });
          activePrompts.delete(sid);
          send({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'end_turn' } });
        }
      }, 65);
    }
  }
});
`,
    { mode: 0o755 }
  );

  const client = createAcpClient({ bin: process.execPath, args: [mockAcpBin] });
  try {
    // 1. Total runtime ~350ms > idleTimeoutMs=120ms succeeds when updates keep arriving
    const okPeriodic = await client.runTurn({
      bot: { id: 'b1', name: 'B1', model: 'flash' },
      userPrompt: 'PERIODIC_UPDATES',
      idleTimeoutMs: 120,
      maxTurnMs: 2000,
    });
    assert.equal(okPeriodic.text, 'All done.');
    assert.equal(okPeriodic.thinking, 'plan');
    assert.equal(okPeriodic.completedToolCount, 1);
    assert.equal(okPeriodic.usage?.inputTokens, 42);

    // 2. Backward-compatible timeoutMs acts as idleTimeoutMs
    const okCompat = await client.runTurn({
      bot: { id: 'b1', name: 'B1', model: 'flash' },
      userPrompt: 'PERIODIC_UPDATES',
      timeoutMs: 120,
    });
    assert.equal(okCompat.text, 'All done.');

    // 3. Slow interactive permission (> idleTimeoutMs) pauses idle timer and resumes cleanly
    const okPerm = await client.runTurn({
      bot: { id: 'b1', name: 'B1', model: 'flash' },
      userPrompt: 'PERMISSION_WAIT',
      idleTimeoutMs: 120,
      maxTurnMs: 2000,
      onPermissionRequest: async ({ options }) => {
        await new Promise((r) => setTimeout(r, 180));
        return { optionId: options[0].optionId };
      },
    });
    assert.equal(okPerm.text, 'After perm.');

    // 4. True stall with no updates triggers idle timeout and sends session/cancel
    await assert.rejects(
      () =>
        client.runTurn({
          bot: { id: 'b1', name: 'B1', model: 'flash' },
          userPrompt: 'STALL_FOREVER',
          idleTimeoutMs: 110,
          maxTurnMs: 2000,
        }),
      (err) => err?.name === 'TimeoutError' && /stalled/i.test(err.message)
    );

    // 5. Continuous activity exceeding maxTurnMs still hits hard wall-clock cap
    await assert.rejects(
      () =>
        client.runTurn({
          bot: { id: 'b1', name: 'B1', model: 'flash' },
          userPrompt: 'ENDLESS_CHUNKS',
          idleTimeoutMs: 120,
          maxTurnMs: 220,
        }),
      (err) => err?.name === 'TimeoutError' && /timed out after 220ms/i.test(err.message)
    );

    let cancelCount = 0;
    const deadline = Date.now() + 500;
    while (Date.now() < deadline) {
      const logLines = (await fs.readFile(logFile, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
      cancelCount = logLines.filter((m) => m.method === 'session/cancel').length;
      if (cancelCount >= 2) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(cancelCount, 2);
  } finally {
    await client.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('engine-acp.mjs drains cancelled prompts before sending queued turns and recovers from wedged cancellations', async () => {
  const tmpDir = await createTempDir('agy-bot-acp-drain-');
  const mockAcpBin = path.join(tmpDir, 'mock-acp-drain.mjs');
  const logFile = path.join(tmpDir, 'acp-drain.jsonl');

  await fs.writeFile(
    mockAcpBin,
    `import fs from 'node:fs';
const logPath = ${JSON.stringify(logFile)};
const record = (obj) => fs.appendFileSync(logPath, JSON.stringify(obj) + '\\n');
let buf = '';
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
let sessSeq = 0;
const activePrompts = new Map();
const cancellingSessions = new Set();

process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    record(msg);

    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    } else if (msg.method === 'session/new') {
      const sid = 'sess-' + (++sessSeq);
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: sid } });
    } else if (msg.method === 'session/resume' || msg.method === 'session/load') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/set_model' || msg.method === 'session/set_mode') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      const sid = msg.params.sessionId;
      const text = msg.params.prompt?.[0]?.text || '';

      if (cancellingSessions.has(sid)) {
        send({
          jsonrpc: '2.0',
          id: msg.id,
          error: {
            code: -32000,
            message: \`Can't add this prompt to session \${sid}: the running prompt is being cancelled; wait for it to finish, then send this prompt again.\`,
          },
        });
        continue;
      }
      if (activePrompts.has(sid)) {
        send({
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32000, message: \`Concurrent prompt on \${sid}\` },
        });
        continue;
      }

      activePrompts.set(sid, { id: msg.id, mode: text });
      if (text === 'FOLLOW_UP' || text === 'RECOVER_AFTER_WEDGE') {
        setTimeout(() => {
          activePrompts.delete(sid);
          send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { text: text + ':' + sid } } } });
          send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
        }, 25);
      } else if (text === 'BIND_SLOW') {
        setTimeout(() => {
          activePrompts.delete(sid);
          send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { text: 'bound:' + sid } } } });
          send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
        }, 120);
      }
    } else if (msg.method === 'session/cancel') {
      const sid = msg.params?.sessionId;
      const active = activePrompts.get(sid);
      if (!active) continue;
      if (active.mode === 'DELAYED_CANCEL') {
        cancellingSessions.add(sid);
        setTimeout(() => {
          cancellingSessions.delete(sid);
          activePrompts.delete(sid);
          send({ jsonrpc: '2.0', id: active.id, result: { stopReason: 'cancelled' } });
        }, 120);
      }
      // WEDGED_CANCEL ignores session/cancel forever
    }
  }
});
`,
    { mode: 0o755 }
  );

  const client = createAcpClient({ bin: process.execPath, args: [mockAcpBin] });
  try {
    // 1. Delayed cancel rejects turn 1 immediately, drains backend cancel before queued turn 2 runs on same session
    const initTurn = await client.runTurn({
      bot: { id: 'b-drain', name: 'BDrain', model: 'flash' },
      userPrompt: 'FOLLOW_UP',
      idleTimeoutMs: 500,
    });
    assert.equal(initTurn.conversationId, 'sess-1');

    const tStart = Date.now();
    const p1 = client.runTurn({
      bot: { id: 'b-drain', agyConversationId: 'sess-1', model: 'flash' },
      userPrompt: 'DELAYED_CANCEL',
      idleTimeoutMs: 80,
      cancelDrainTimeoutMs: 500,
    });
    const p2 = client.runTurn({
      bot: { id: 'b-drain', agyConversationId: 'sess-1', model: 'flash' },
      userPrompt: 'FOLLOW_UP',
      idleTimeoutMs: 500,
      cancelDrainTimeoutMs: 500,
    });

    await assert.rejects(
      () => p1,
      (err) => err?.name === 'TimeoutError' && /stalled/i.test(err.message)
    );
    assert.ok(Date.now() - tStart < 175, 'Turn 1 timeout should not wait for cancel drain');

    const res2 = await p2;
    assert.equal(res2.conversationId, 'sess-1');
    assert.equal(res2.text, 'FOLLOW_UP:sess-1');

    // 2. Wedged cancel times out drain, poisons sess-1, and recovers transparently on fresh sess-2
    const p3 = client.runTurn({
      bot: { id: 'b-drain', agyConversationId: 'sess-1', model: 'flash' },
      userPrompt: 'WEDGED_CANCEL',
      idleTimeoutMs: 70,
      cancelDrainTimeoutMs: 110,
    });
    const p4 = client.runTurn({
      bot: { id: 'b-drain', agyConversationId: 'sess-1', model: 'flash' },
      userPrompt: 'RECOVER_AFTER_WEDGE',
      idleTimeoutMs: 500,
      cancelDrainTimeoutMs: 110,
    });
    await assert.rejects(() => p3, (err) => err?.name === 'TimeoutError');
    const res4 = await p4;
    assert.equal(res4.conversationId, 'sess-2');
    assert.equal(res4.text, 'RECOVER_AFTER_WEDGE:sess-2');

    // 3. Queue key stays stable on bot.id before and after agyConversationId is assigned
    const p5 = client.runTurn({
      bot: { id: 'b-stable', model: 'flash' },
      userPrompt: 'BIND_SLOW',
      idleTimeoutMs: 500,
    });
    const p6 = client.runTurn({
      bot: { id: 'b-stable', agyConversationId: 'sess-3', model: 'flash' },
      userPrompt: 'FOLLOW_UP',
      idleTimeoutMs: 500,
    });
    const [res5, res6] = await Promise.all([p5, p6]);
    assert.equal(res5.text, 'bound:sess-3');
    assert.equal(res6.text, 'FOLLOW_UP:sess-3');
  } finally {
    await client.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('engine-acp.mjs uses toolIdleTimeoutMs while tools run and reverts to idleTimeoutMs when model streams', async () => {
  const tmpDir = await createTempDir('agy-bot-acp-toolwd-');
  const mockAcpBin = path.join(tmpDir, 'mock-acp-toolwd.mjs');
  const logFile = path.join(tmpDir, 'acp-toolwd.jsonl');

  await fs.writeFile(
    mockAcpBin,
    `import fs from 'node:fs';
const logPath = ${JSON.stringify(logFile)};
const record = (obj) => fs.appendFileSync(logPath, JSON.stringify(obj) + '\\n');
let buf = '';
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
const activePrompts = new Map();

process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    record(msg);

    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    } else if (msg.method === 'session/new') {
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-tool-1' } });
    } else if (msg.method === 'session/set_model' || msg.method === 'session/set_mode') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      const sid = msg.params.sessionId;
      const text = msg.params.prompt?.[0]?.text || '';
      activePrompts.set(sid, msg.id);

      if (text === 'LONG_TOOL') {
        send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'tool_call', toolCallId: 'tc_long', name: 'run_command', status: 'in_progress' } } });
        setTimeout(() => {
          if (activePrompts.get(sid) !== msg.id) return;
          send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'tool_call_update', toolCallId: 'tc_long', status: 'completed' } } });
          send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { text: 'Tool finished cleanly.' } } } });
          activePrompts.delete(sid);
          send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
        }, 220);
      } else if (text === 'STALLED_TOOL') {
        send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'tool_call', toolCallId: 'tc_stuck', name: 'run_command', status: 'in_progress' } } });
      } else if (text === 'MISSED_TOOL_END_THEN_MODEL_STALL') {
        send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'tool_call', toolCallId: 'tc_leak', name: 'run_command', status: 'in_progress' } } });
        setTimeout(() => {
          if (activePrompts.get(sid) !== msg.id) return;
          send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { text: 'Streaming after unclosed tool...' } } } });
        }, 40);
      }
    } else if (msg.method === 'session/cancel') {
      const sid = msg.params?.sessionId;
      const promptId = activePrompts.get(sid);
      if (promptId) {
        activePrompts.delete(sid);
        send({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'cancelled' } });
      }
    }
  }
});
`,
    { mode: 0o755 }
  );

  const client = createAcpClient({ bin: process.execPath, args: [mockAcpBin] });
  try {
    // 1. Tool execution silence > idleTimeoutMs (110ms) but < toolIdleTimeoutMs (450ms) succeeds
    const okLongTool = await client.runTurn({
      bot: { id: 'b-tool', model: 'flash' },
      userPrompt: 'LONG_TOOL',
      idleTimeoutMs: 110,
      toolIdleTimeoutMs: 450,
      maxTurnMs: 2000,
    });
    assert.equal(okLongTool.text, 'Tool finished cleanly.');
    assert.equal(okLongTool.completedToolCount, 1);

    // 2. Truly hung tool still trips toolIdleTimeoutMs cap and emits session/cancel
    await assert.rejects(
      () =>
        client.runTurn({
          bot: { id: 'b-tool', model: 'flash' },
          userPrompt: 'STALLED_TOOL',
          idleTimeoutMs: 90,
          toolIdleTimeoutMs: 190,
          maxTurnMs: 2000,
        }),
      (err) => err?.name === 'TimeoutError' && /tool call stalled after 190ms/i.test(err.message)
    );

    // 3. Model chunk after a missed terminal tool update reverts phase to waiting_model (100ms, not 600ms)
    const t0 = Date.now();
    await assert.rejects(
      () =>
        client.runTurn({
          bot: { id: 'b-tool', model: 'flash' },
          userPrompt: 'MISSED_TOOL_END_THEN_MODEL_STALL',
          idleTimeoutMs: 100,
          toolIdleTimeoutMs: 600,
          maxTurnMs: 2000,
        }),
      (err) => err?.name === 'TimeoutError' && /turn stalled after 100ms/i.test(err.message)
    );
    assert.ok(Date.now() - t0 < 350, 'Model stall after unclosed tool must use idleTimeoutMs, not toolIdleTimeoutMs');

    let cancelCount = 0;
    const deadline = Date.now() + 500;
    while (Date.now() < deadline) {
      const logLines = (await fs.readFile(logFile, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
      cancelCount = logLines.filter((m) => m.method === 'session/cancel').length;
      if (cancelCount >= 2) break;
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(cancelCount, 2);
  } finally {
    await client.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('engine-local.mjs normalizes URLs, ignores legacy OMLX_* env vars, checks optional AGY_BOT_WEB_SEARCH_SCRIPT, and enforces streaming idle watchdog', async () => {
  assert.equal(normalizeLocalBaseUrl('http://127.0.0.1:1234/v1/'), 'http://127.0.0.1:1234');
  assert.equal(normalizeLocalBaseUrl('http://localhost:11434///'), 'http://localhost:11434');
  assert.equal(normalizeLocalBaseUrl(''), 'http://127.0.0.1:8000');

  const prevEnv = {
    LOCAL_LLM_URL: process.env.LOCAL_LLM_URL,
    LOCAL_LLM_API_KEY: process.env.LOCAL_LLM_API_KEY,
    OMLX_URL: process.env.OMLX_URL,
    OMLX_API_KEY: process.env.OMLX_API_KEY,
  };
  try {
    delete process.env.LOCAL_LLM_URL;
    delete process.env.LOCAL_LLM_API_KEY;
    process.env.OMLX_URL = 'http://127.0.0.1:8012';
    process.env.OMLX_API_KEY = 'legacy-key';

    const cleanCfg = resolveLocalConfig();
    assert.equal(cleanCfg.baseUrl, 'http://127.0.0.1:8000');
    assert.equal(cleanCfg.apiKey, '');

    process.env.LOCAL_LLM_URL = 'http://127.0.0.1:1234/v1';
    process.env.LOCAL_LLM_API_KEY = 'explicit-local-key';
    const explicitCfg = resolveLocalConfig();
    assert.equal(explicitCfg.baseUrl, 'http://127.0.0.1:1234');
    assert.equal(explicitCfg.apiKey, 'explicit-local-key');
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  const cfg = resolveLocalConfig({ preset: 'lmstudio', baseUrl: 'http://127.0.0.1:1234/v1', apiKey: ' k1 ' });
  assert.equal(cfg.preset, 'lmstudio');
  assert.equal(cfg.baseUrl, 'http://127.0.0.1:1234');
  assert.equal(cfg.apiKey, 'k1');

  const prevScript = process.env.AGY_BOT_WEB_SEARCH_SCRIPT;
  const scriptTmpDir = await createTempDir('agy-bot-web-hook-');
  const tempScriptPath = path.join(scriptTmpDir, 'custom_search.py');
  try {
    delete process.env.AGY_BOT_WEB_SEARCH_SCRIPT;
    assert.equal(isLocalWebSearchAvailable(), false);

    await fs.writeFile(tempScriptPath, '#!/usr/bin/env python3\n', 'utf8');
    process.env.AGY_BOT_WEB_SEARCH_SCRIPT = tempScriptPath;
    assert.equal(isLocalWebSearchAvailable(), true);
  } finally {
    if (prevScript === undefined) delete process.env.AGY_BOT_WEB_SEARCH_SCRIPT;
    else process.env.AGY_BOT_WEB_SEARCH_SCRIPT = prevScript;
    await fs.rm(scriptTmpDir, { recursive: true, force: true });
  }

  // Inline <think> extraction + periodic streaming chunk resets idle watchdog
  let mode = 'periodic';
  const mockServer = http.createServer(async (req, res) => {
    if (req.url === '/v1/chat/completions') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (mode === 'periodic') {
        // Send 3 chunks spaced 90ms apart (total 270ms > idleTimeoutMs=160ms) -> must succeed!
        res.write(`data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { content: '<think>plan' } }] })}\n\n`);
        await new Promise((r) => setTimeout(r, 90));
        res.write(`data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { content: ' done</think>Final ' } }] })}\n\n`);
        await new Promise((r) => setTimeout(r, 90));
        res.write(`data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { content: 'Answer' } }] })}\n\n`);
        res.end('data: [DONE]\n\n');
        return;
      }
      if (mode === 'endless') {
        const iv = setInterval(() => {
          if (res.writableEnded) {
            clearInterval(iv);
            return;
          }
          res.write(`data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { content: 'loop ' } }] })}\n\n`);
        }, 25);
        res.on('close', () => clearInterval(iv));
        return;
      }
      // Stalled mode: emit nothing and hang so idleTimeoutMs triggers
      res.write(': keep-open\n\n');
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const port = mockServer.address().port;

  try {
    const okRes = await runLocalTurn({
      bot: { id: 'b1', name: 'B1', model: 'm1', skills: [] },
      config: { baseUrl: `http://127.0.0.1:${port}`, apiKey: '' },
      userPrompt: 'hello',
      idleTimeoutMs: 160,
    });
    assert.equal(okRes.thinking, 'plan done');
    assert.equal(okRes.text, 'Final Answer');

    const okOptOut = await runLocalTurn({
      bot: { id: 'b1', name: 'B1', model: 'm1', skills: [] },
      config: { baseUrl: `http://127.0.0.1:${port}`, apiKey: '' },
      userPrompt: 'hello',
      timeoutMs: 0,
      idleTimeoutMs: 160,
    });
    assert.equal(okOptOut.text, 'Final Answer');

    mode = 'endless';
    await assert.rejects(
      () =>
        runLocalTurn({
          bot: { id: 'b1', name: 'B1', model: 'm1', skills: [] },
          config: { baseUrl: `http://127.0.0.1:${port}`, apiKey: '' },
          userPrompt: 'hello',
          timeoutMs: 100,
          idleTimeoutMs: 500,
        }),
      (err) => err?.name === 'TimeoutError' && /timed out after 100ms/i.test(err.message)
    );

    mode = 'stalled';
    await assert.rejects(
      () =>
        runLocalTurn({
          bot: { id: 'b1', name: 'B1', model: 'm1', skills: [] },
          config: { baseUrl: `http://127.0.0.1:${port}`, apiKey: '' },
          userPrompt: 'hello',
          timeoutMs: 2000,
          idleTimeoutMs: 150,
        }),
      (err) => err?.name === 'TimeoutError' && /stalled/i.test(err.message)
    );
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
  }
});

test('sse-hub.mjs enforces per-port client cap, replaces matching clientId, emits event ping, and broadcasts events', async () => {
  const hub = createSseHub({ maxClientsPerPort: 2, keepaliveMs: 40 });

  function makeMockClient(localPort = 8790) {
    const req = new EventEmitter();
    req.socket = new EventEmitter();
    req.socket.localPort = localPort;

    const res = new EventEmitter();
    res.chunks = [];
    res.writableEnded = false;
    res.destroyed = false;
    res.writeHead = () => {};
    res.flushHeaders = () => {};
    res.write = (chunk) => {
      res.chunks.push(String(chunk));
      return true;
    };
    res.end = () => {
      res.writableEnded = true;
    };
    return { req, res };
  }

  try {
    const c1 = makeMockClient(8790);
    const c2 = makeMockClient(8790);
    const c1Reconnect = makeMockClient(8790);
    const c3 = makeMockClient(8790);

    hub.addClient(c1.req, c1.res, { clientId: 'tab-a' });
    assert.ok(c1.res.chunks.some((ch) => ch.includes('event: ready') && ch.includes('"ok":true')));
    hub.addClient(c2.req, c2.res, { clientId: 'tab-b' });
    assert.equal(hub.clientCount(), 2);

    // Reconnecting with the same clientId must evict only c1 (reason: "replaced"), leaving c2 alive
    hub.addClient(c1Reconnect.req, c1Reconnect.res, { clientId: 'tab-a' });
    assert.equal(hub.clientCount(), 2);
    assert.ok(c1.res.writableEnded);
    assert.ok(c1.res.chunks.some((ch) => ch.includes('event: superseded') && ch.includes('"replaced"')));
    assert.ok(!c2.res.writableEnded);

    // Adding a third distinct client on the same port must evict oldest (c2) with reason: "max_clients"
    hub.addClient(c3.req, c3.res, { clientId: 'tab-c' });
    assert.equal(hub.clientCount(), 2);
    assert.ok(c2.res.writableEnded);
    assert.ok(c2.res.chunks.some((ch) => ch.includes('event: superseded') && ch.includes('"max_clients"')));

    hub.broadcast('bot_created', { id: 'coder' });
    assert.ok(c1Reconnect.res.chunks.some((ch) => ch.includes('event: bot_created') && ch.includes('"coder"')));
    assert.ok(c3.res.chunks.some((ch) => ch.includes('event: bot_created') && ch.includes('"coder"')));

    // Keepalive emits named event: ping
    await new Promise((r) => setTimeout(r, 90));
    assert.ok(c3.res.chunks.some((ch) => ch.includes('event: ping')));

    // Per-call maxClients override permits higher concurrency on standalone port
    const c4 = makeMockClient(8790);
    hub.addClient(c4.req, c4.res, { clientId: 'tab-d', maxClients: 8 });
    assert.equal(hub.clientCount(), 3);
    assert.ok(!c1Reconnect.res.writableEnded);
  } finally {
    hub.closeAll();
    assert.equal(hub.clientCount(), 0);
  }
});

test('engine-acp.mjs auto-respawns once before side effects, refuses replay after tool call, and returns partialProgress on timeout/disconnect', async () => {
  const tmpDir = await createTempDir('agy-bot-acp-robust-');
  const mockAcpBin = path.join(tmpDir, 'mock-acp-robust.mjs');
  const logFile = path.join(tmpDir, 'acp-robust.jsonl');

  await fs.writeFile(
    mockAcpBin,
    `import fs from 'node:fs';
const logPath = ${JSON.stringify(logFile)};
const record = (obj) => fs.appendFileSync(logPath, JSON.stringify({ pid: process.pid, ...obj }) + '\\n');
let buf = '';
let toolCount = 0;
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');

process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    record(msg);
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    } else if (msg.method === 'session/new') {
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-robust-' + process.pid } });
    } else if (msg.method === 'session/set_model' || msg.method === 'session/set_mode') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      const sid = msg.params?.sessionId;
      const text = String(msg.params?.prompt?.[0]?.text || '');
      if (text.includes('CRASH_PRE_SIDE_EFFECT')) {
        const marker = logPath + '.crashed_once';
        if (!fs.existsSync(marker)) {
          fs.writeFileSync(marker, '1');
          process.exit(1);
        }
        send({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'recovered-clean' } } },
        });
        send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
      } else if (text.includes('CRASH_AFTER_TOOL')) {
        toolCount += 1;
        send({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId: sid,
            update: {
              sessionUpdate: 'tool_call',
              toolCallId: 'tc-' + toolCount,
              title: 'run_command side_effect',
              kind: 'execute',
              status: 'completed',
            },
          },
        });
        setTimeout(() => process.exit(1), 25);
      } else if (text.includes('PERIODIC_UNBOUNDED_PROGRESS')) {
        let step = 0;
        const tick = () => {
          step += 1;
          send({
            jsonrpc: '2.0',
            method: 'session/update',
            params: {
              sessionId: sid,
              update: {
                sessionUpdate: 'tool_call',
                toolCallId: 'tc-unbounded-' + step,
                title: 'run_command step_' + step,
                kind: 'execute',
                status: 'completed',
              },
            },
          });
          if (step < 4) {
            setTimeout(tick, 45);
          } else {
            send({
              jsonrpc: '2.0',
              method: 'session/update',
              params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'unbounded-ok' } } },
            });
            send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
          }
        };
        setTimeout(tick, 45);
      } else if (text.includes('WALL_TIMEOUT_AFTER_TOOL')) {
        send({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId: sid,
            update: {
              sessionUpdate: 'tool_call',
              toolCallId: 'tc-wall-1',
              title: 'run_command long_step',
              kind: 'execute',
              status: 'completed',
            },
          },
        });
        send({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'partial-step-output' } } },
        });
      }
    } else if (msg.method === 'session/cancel') {
      send({ jsonrpc: '2.0', id: msg.id, result: { cancelled: true } });
    }
  }
});
`
  );

  const client = createAcpClient({
    bin: process.execPath,
    args: [mockAcpBin],
  });

  try {
    // 1. Pre-side-effect pipe drop must auto-respawn and complete without user intervention
    const res1 = await client.runTurn({
      bot: { id: 'b-retry', model: 'flash' },
      userPrompt: 'CRASH_PRE_SIDE_EFFECT',
      idleTimeoutMs: 500,
    });
    assert.equal(res1.text, 'recovered-clean');
    assert.ok(client.getConnectionState().respawnCount >= 1);

    // 2. Post-tool-call pipe drop must NOT replay the side effect and must preserve partialProgress
    await assert.rejects(
      () =>
        client.runTurn({
          bot: { id: 'b-noreplay', model: 'flash' },
          userPrompt: 'CRASH_AFTER_TOOL',
          idleTimeoutMs: 500,
        }),
      (err) => {
        assert.equal(err?.partialProgress?.completedToolCount, 1);
        assert.ok(err?.partialProgress?.conversationId);
        return true;
      }
    );

    // Count prompts across the log: CRASH_AFTER_TOOL must appear only once (never replayed)
    const rawLog = await fs.readFile(logFile, 'utf8');
    const postToolPrompts = rawLog
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((m) => m.method === 'session/prompt' && String(m.params?.prompt?.[0]?.text || '').includes('CRASH_AFTER_TOOL'));
    assert.equal(postToolPrompts.length, 1);

    // 3. Max-turn wall-clock timeout attaches partialProgress + conversationId for resume
    await assert.rejects(
      () =>
        client.runTurn({
          bot: { id: 'b-wall', model: 'flash' },
          userPrompt: 'WALL_TIMEOUT_AFTER_TOOL',
          idleTimeoutMs: 5000,
          toolIdleTimeoutMs: 5000,
          maxTurnMs: 120,
        }),
      (err) => {
        assert.equal(err?.name, 'TimeoutError');
        assert.equal(err?.partialProgress?.completedToolCount, 1);
        assert.equal(err?.partialProgress?.partialText, 'partial-step-output');
        assert.ok(err?.partialProgress?.conversationId);
        return true;
      }
    );

    // 4. Unbounded default maxTurnMs (0) lets active progress run past idleTimeoutMs without wall-clock kill
    const res4 = await client.runTurn({
      bot: { id: 'b-unbounded', model: 'flash' },
      userPrompt: 'PERIODIC_UNBOUNDED_PROGRESS',
      idleTimeoutMs: 90,
      toolIdleTimeoutMs: 90,
    });
    assert.equal(res4.text, 'unbounded-ok');
    assert.equal(res4.completedToolCount, 4);
  } finally {
    await client.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('orchestrator.mjs serializes rapid concurrent turns on the same thread and recovers stale active runs on restart', async () => {
  const dir = await createTempDir('agy-bot-orch-serial-');
  const capturedBodies = [];
  let releaseFirstRequest = null;
  let server = null;
  let db1 = null;
  let db2 = null;

  try {
    // 1. Seed a stale active_interactive_runs row before orchestrator boot to verify restart recovery notice
    db1 = createDatabase(dir);
    db1.upsertActiveInteractiveRun({
      runId: 'run_interrupted_1',
      threadId: 'chief',
      botId: 'chief',
      kind: 'chief',
      status: 'running',
    });
    const events1 = [];
    createOrchestrator({
      db: db1,
      dataDir: dir,
      sseHub: { broadcast: (event, payload) => events1.push({ event, payload }) },
      mockEngine: true,
    });
    assert.equal(db1.listActiveInteractiveRuns().length, 0);
    assert.ok(db1.getMessages('chief').some((m) => m.text.includes('[Recovery Notice]') && m.meta?.recovery === true));
    db1.close();
    db1 = null;

    // 2. Start local mock HTTP LLM server to hold Turn 1 open while Turn 2 arrives on the same thread
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const parsed = JSON.parse(body);
        capturedBodies.push(parsed);
        const callIndex = capturedBodies.length;
        const sendDone = () => {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.write(`data: ${JSON.stringify({ model: parsed.model || 'test-local', choices: [{ delta: { content: `reply-${callIndex}` } }] })}\n\n`);
          res.end('data: [DONE]\n\n');
        };
        if (callIndex === 1) {
          releaseFirstRequest = sendDone;
        } else {
          sendDone();
        }
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    db2 = createDatabase(dir);
    db2.createBot({
      id: 'worker-1',
      name: 'Worker 1',
      engine: 'local',
      model: 'local-test',
      tone: 'concise',
      permissions: { fileRead: true, fileWrite: false, shellExec: false, netWeb: false },
    });

    const sseEvents = [];
    const orch = createOrchestrator({
      db: db2,
      dataDir: dir,
      sseHub: { broadcast: (event, payload) => sseEvents.push({ event, payload }) },
      getLocalConfig: () => ({ baseUrl: `http://127.0.0.1:${port}`, apiKey: 'test', model: 'local-test' }),
      mockEngine: false,
    });

    const turn1 = orch.handleUserMessage('worker-1', 'first-question');
    // Wait until HTTP request 1 is in-flight
    for (let i = 0; i < 40 && capturedBodies.length < 1; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(capturedBodies.length, 1);

    // Send second message while Turn 1 is still active -> must queue and NOT call server concurrently
    const turn2 = orch.handleUserMessage('worker-1', 'second-question');
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(capturedBodies.length, 1, 'Turn 2 must wait in per-thread queue while Turn 1 is running');
    assert.ok(sseEvents.some((e) => e.event === 'run_status' && e.payload.runId === turn2.runId && e.payload.status === 'queued' && e.payload.active === true));

    // Complete Turn 1 -> Turn 2 must execute next and observe fresh history containing reply-1
    releaseFirstRequest();
    for (let i = 0; i < 60 && !sseEvents.some((e) => e.event === 'run_status' && e.payload.runId === turn2.runId && e.payload.status === 'done'); i++) {
      await new Promise((r) => setTimeout(r, 20));
    }

    assert.equal(capturedBodies.length, 2);
    assert.ok(capturedBodies[1].messages.some((m) => m.role === 'assistant' && m.content.includes('reply-1')));
    assert.equal(db2.listActiveInteractiveRuns().length, 0);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    try { db1?.close?.(); } catch {}
    try { db2?.close?.(); } catch {}
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('db.mjs migrates legacy bots lacking last_message_at and orders specialists newest-first while keeping Chief pinned first', async () => {
  const dir = await createTempDir('agy-bot-legacy-lastmsg-');
  const dbPath = path.join(dir, 'agy-bot.db');
  try {
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE bots (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL DEFAULT 'bot',
        name TEXT NOT NULL,
        short TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT '',
        subtitle TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#5EB5F7',
        bg1 TEXT NOT NULL DEFAULT '#1E3A5F',
        bg2 TEXT NOT NULL DEFAULT '#0F223A',
        pinned INTEGER NOT NULL DEFAULT 0,
        unread INTEGER NOT NULL DEFAULT 0,
        last_time TEXT NOT NULL DEFAULT '',
        last_preview TEXT NOT NULL DEFAULT '',
        engine TEXT NOT NULL DEFAULT 'acp',
        model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen-high',
        tone TEXT NOT NULL DEFAULT '',
        sandbox INTEGER NOT NULL DEFAULT 1,
        skills_json TEXT NOT NULL DEFAULT '[]',
        keywords TEXT NOT NULL DEFAULT '',
        members_json TEXT NOT NULL DEFAULT '[]',
        agy_conversation_id TEXT,
        custom INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 100,
        created_at TEXT NOT NULL
      );
      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        role TEXT NOT NULL,
        sender_id TEXT,
        type TEXT NOT NULL DEFAULT 'text',
        text TEXT NOT NULL DEFAULT '',
        meta_json TEXT,
        time TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      INSERT INTO bots (id, kind, name, short, pinned, created_at) VALUES
        ('chief', 'chief', 'Chief', 'CH', 1, '2026-12-01T00:00:00.000Z'),
        ('alpha', 'bot', 'Alpha', 'AL', 0, '2026-12-01T01:00:00.000Z'),
        ('beta', 'bot', 'Beta', 'BE', 0, '2026-12-01T02:00:00.000Z');
      INSERT INTO messages (id, thread_id, role, text, time, created_at) VALUES
        ('m_alpha', 'alpha', 'bot', 'Alpha latest reply', '10:00', '2026-12-02T10:00:00.000Z');
    `);
    legacy.close();

    const db = createDatabase(dir);
    try {
      const migratedAlpha = db.getEntity('alpha');
      assert.equal(migratedAlpha.lastMessageAt, '2026-12-02T10:00:00.000Z');

      // Alpha has newer message than Beta so Alpha sorts before Beta; Chief stays pinned first
      let orderedBots = db.listEntities().filter((e) => e.kind !== 'group').map((e) => e.id);
      assert.deepEqual(orderedBots, ['chief', 'alpha', 'beta']);

      // New message on Beta bumps Beta above Alpha
      const betaMsg = db.addMessage({
        threadId: 'beta',
        role: 'bot',
        senderId: 'beta',
        text: 'Beta fresh reply',
        time: '11:00',
        createdAt: '2026-12-03T11:00:00.000Z',
        incrementUnread: true,
      });
      orderedBots = db.listEntities().filter((e) => e.kind !== 'group').map((e) => e.id);
      assert.deepEqual(orderedBots, ['chief', 'beta', 'alpha']);
      assert.equal(db.getEntity('beta').unread, 1);

      db.updateMessage(betaMsg.id, { text: 'Beta edited reply' });
      const betaAfterEdit = db.getEntity('beta');
      assert.equal(betaAfterEdit.lastPreview, 'Beta edited reply');
      assert.equal(betaAfterEdit.lastMessageAt, '2026-12-03T11:00:00.000Z');
    } finally {
      db.close();
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('orchestrator.mjs increments unread and updates lastMessageAt on Chief, specialist, and group terminal replies', async () => {
  const dir = await createTempDir('agy-bot-unread-replies-');
  let db = null;
  try {
    db = createDatabase(dir);
    db.createBot({
      id: 'spec-one',
      name: 'Spec One',
      engine: 'acp',
      model: 'gemini-4-hydrogen-high',
    });
    const sseEvents = [];
    const orch = createOrchestrator({
      db,
      dataDir: dir,
      sseHub: { broadcast: (event, payload) => sseEvents.push({ event, payload }) },
      mockEngine: true,
    });

    // Direct specialist reply increments unread
    const specLaunch = orch.handleUserMessage('spec-one', 'hello specialist');
    for (let i = 0; i < 40 && !sseEvents.some((e) => e.event === 'run_status' && e.payload.runId === specLaunch.runId && e.payload.status === 'done'); i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(db.getEntity('spec-one').unread, 1);
    assert.ok(db.getEntity('spec-one').lastMessageAt);

    // Chief direct reply increments unread (user message did not double-increment)
    const chiefLaunch = orch.handleUserMessage('chief', 'hello chief directly');
    for (let i = 0; i < 40 && !sseEvents.some((e) => e.event === 'run_status' && e.payload.runId === chiefLaunch.runId && e.payload.status === 'done'); i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.ok(db.getEntity('chief').unread >= 1);

    // Group reply increments group unread
    const grp = db.createGroup({ name: 'Test Group', members: ['chief', 'spec-one'] });
    const grpLaunch = orch.handleUserMessage(grp.id, '@spec-one check status');
    for (let i = 0; i < 40 && !sseEvents.some((e) => e.event === 'run_status' && e.payload.runId === grpLaunch.runId && e.payload.status === 'done'); i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(db.getEntity(grp.id).unread, 1);
  } finally {
    try { db?.close?.(); } catch {}
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('engine-acp.mjs evicts dead sessions and uses Evict-then-Rehydrate (session/resume before session/new fallback)', async () => {
  const tmpDir = await createTempDir('agy-bot-acp-dead-sess-');
  const mockAcpBin = path.join(tmpDir, 'mock-acp-dead-sess.mjs');
  const logFile = path.join(tmpDir, 'acp-dead-sess.jsonl');

  await fs.writeFile(
    mockAcpBin,
    `import fs from 'node:fs';
const logPath = ${JSON.stringify(logFile)};
const record = (obj) => fs.appendFileSync(logPath, JSON.stringify(obj) + '\\n');
let buf = '';
let sessionSeq = 0;
const aliveSessions = new Set();
const resumableCheckpoints = new Set();
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');

process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    record(msg);
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    } else if (msg.method === 'session/new') {
      sessionSeq += 1;
      const sid = 'sess-' + sessionSeq;
      aliveSessions.add(sid);
      resumableCheckpoints.add(sid);
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: sid } });
    } else if (msg.method === 'session/resume' || msg.method === 'session/load') {
      const sid = msg.params?.sessionId;
      if (aliveSessions.has(sid) || resumableCheckpoints.has(sid)) {
        aliveSessions.add(sid);
        send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: sid } });
      } else {
        send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Session not found: ' + sid } });
      }
    } else if (msg.method === 'session/set_model' || msg.method === 'session/set_mode') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      const sid = msg.params?.sessionId;
      const text = String(msg.params?.prompt?.[0]?.text || '');
      if (!aliveSessions.has(sid)) {
        send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Session not found: ' + sid } });
        continue;
      }
      if (text.includes('FAIL_NOT_FOUND_RESUME_OK') && !aliveSessions.has('rehydrated-' + sid)) {
        aliveSessions.delete(sid);
        aliveSessions.add('rehydrated-' + sid);
        send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Session not found: ' + sid } });
        continue;
      }
      if (text.includes('FAIL_NOT_FOUND_UNRESUMABLE') && sid === 'sess-1') {
        aliveSessions.delete(sid);
        resumableCheckpoints.delete(sid);
        send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Session not found: ' + sid } });
        continue;
      }
      if (text.includes('CRASH_SUBPROCESS_AFTER_TOOL') && sid === 'sess-2') {
        send({
          jsonrpc: '2.0',
          method: 'session/update',
          params: {
            sessionId: sid,
            update: {
              sessionUpdate: 'tool_call',
              toolCallId: 'tc-dead-1',
              title: 'run_command critical_step',
              kind: 'execute',
              status: 'completed',
            },
          },
        });
        aliveSessions.delete(sid);
        resumableCheckpoints.delete(sid);
        send({
          jsonrpc: '2.0',
          id: msg.id,
          error: { code: -32000, message: 'The Antigravity process serving this session exited unexpectedly' },
        });
        continue;
      }
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok:' + sid } } },
      });
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
    }
  }
});
`
  );

  const client = createAcpClient({
    bin: process.execPath,
    args: [mockAcpBin],
  });

  try {
    const warm = await client.runTurn({
      bot: { id: 'bot-dead', model: 'flash' },
      userPrompt: 'WARM',
      idleTimeoutMs: 500,
    });
    assert.equal(warm.conversationId, 'sess-1');
    assert.equal(warm.text, 'ok:sess-1');

    const resRehydrated = await client.runTurn({
      bot: { id: 'bot-dead', agyConversationId: 'sess-1', model: 'flash' },
      history: [{ role: 'user', text: 'earlier context' }],
      userPrompt: 'FAIL_NOT_FOUND_RESUME_OK',
      idleTimeoutMs: 500,
    });
    assert.equal(resRehydrated.conversationId, 'sess-1');
    assert.equal(resRehydrated.text, 'ok:sess-1');

    const resFallback = await client.runTurn({
      bot: { id: 'bot-dead', agyConversationId: 'sess-1', model: 'flash' },
      history: [{ role: 'user', text: 'earlier context' }],
      userPrompt: 'FAIL_NOT_FOUND_UNRESUMABLE',
      idleTimeoutMs: 500,
    });
    assert.equal(resFallback.conversationId, 'sess-2');
    assert.equal(resFallback.text, 'ok:sess-2');

    await assert.rejects(
      () =>
        client.runTurn({
          bot: { id: 'bot-dead', agyConversationId: 'sess-2', model: 'flash' },
          userPrompt: 'CRASH_SUBPROCESS_AFTER_TOOL',
          idleTimeoutMs: 500,
        }),
      (err) => {
        assert.match(err?.message || '', /exited unexpectedly/i);
        assert.equal(err?.partialProgress?.completedToolCount, 1);
        assert.equal(err?.partialProgress?.conversationId, 'sess-2');
        assert.equal(err?.partialProgress?.sessionEvicted, true);
        return true;
      }
    );

    const resNext = await client.runTurn({
      bot: { id: 'bot-dead', agyConversationId: 'sess-2', model: 'flash' },
      history: [{ role: 'user', text: 'resume me' }],
      userPrompt: 'CONTINUE_NOW',
      idleTimeoutMs: 500,
    });
    assert.equal(resNext.conversationId, 'sess-3');
    assert.equal(resNext.text, 'ok:sess-3');
  } finally {
    await client.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('orchestrator.mjs preserves active runs on graceful shutdown, deletes queued runs on manual Stop, isolates group history, and resets startedAt on dequeue', async () => {
  const dir = await createTempDir('agy-bot-orch-lifecycle-');
  const capturedBodies = [];
  const releaseQueue = [];
  let server = null;
  let db1 = null;
  let db2 = null;

  try {
    let holdBudget = 0;
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const parsed = JSON.parse(body);
        capturedBodies.push(parsed);
        const sendDone = () => {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.write(
            `data: ${JSON.stringify({
              model: parsed.model || 'test-local',
              choices: [{ delta: { reasoning_content: 'think', content: `resp-${capturedBodies.length}` } }],
            })}\n\n`
          );
          res.end('data: [DONE]\n\n');
        };
        if (holdBudget > 0) {
          holdBudget -= 1;
          releaseQueue.push(sendDone);
        } else {
          sendDone();
        }
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    db1 = createDatabase(dir);
    db1.createBot({ id: 'b1', name: 'Bot1', engine: 'local', model: 'm1' });
    db1.createBot({ id: 'b2', name: 'Bot2', engine: 'local', model: 'm1' });
    db1.createGroup({ id: 'g1', name: 'Group1', memberIds: ['b1', 'b2'] });

    const sseEvents = [];
    const orch1 = createOrchestrator({
      db: db1,
      dataDir: dir,
      sseHub: { broadcast: (event, data) => sseEvents.push({ event, data }) },
      getLocalConfig: () => ({ baseUrl: `http://127.0.0.1:${port}`, apiKey: 'test', model: 'm1' }),
      mockEngine: false,
    });

    holdBudget = 1;
    orch1.handleUserMessage('g1', '@Bot1 @Bot2 group-first');
    for (let i = 0; i < 40 && releaseQueue.length < 1; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(releaseQueue.length, 1);

    await new Promise((r) => setTimeout(r, 120));
    const gTurn2 = orch1.handleUserMessage('g1', '@Bot1 QUEUED_FOLLOWUP_LEAK_CHECK');
    assert.equal(gTurn2.status, 'queued');

    releaseQueue.shift()();
    for (let i = 0; i < 60 && capturedBodies.length < 3; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    assert.equal(capturedBodies.length, 3);
    const bot2SystemPrompt = String(capturedBodies[1].messages?.[0]?.content || '');
    assert.equal(bot2SystemPrompt.includes('QUEUED_FOLLOWUP_LEAK_CHECK'), false);

    for (let i = 0; i < 60 && db1.listActiveInteractiveRuns().length > 0; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }

    holdBudget = 1;
    const beforeCancelCount = capturedBodies.length;
    const gTurnHold = orch1.handleUserMessage('g1', '@Bot1 @Bot2 cancel-check');
    for (let i = 0; i < 40 && releaseQueue.length < 1; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    const gTurnQueued = orch1.handleUserMessage('g1', '@Bot1 CANCELLED_QUEUED_LEAK_CHECK');
    assert.equal(gTurnQueued.status, 'queued');
    const manualCancel = orch1.cancelRun(gTurnQueued.runId);
    assert.equal(manualCancel.cancelled, true);
    assert.deepEqual(
      db1.listActiveInteractiveRuns().map((r) => r.runId),
      [gTurnHold.runId]
    );
    releaseQueue.shift()();
    for (let i = 0; i < 60 && db1.listActiveInteractiveRuns().length > 0; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const bot2AfterCancelPrompt = String(capturedBodies[beforeCancelCount + 1]?.messages?.[0]?.content || '');
    assert.equal(bot2AfterCancelPrompt.includes('CANCELLED_QUEUED_LEAK_CHECK'), false);
    const cancelledEventsForQueued = sseEvents.filter(
      (e) => e.event === 'run_status' && e.data?.runId === gTurnQueued.runId && e.data?.status === 'cancelled'
    );
    assert.equal(cancelledEventsForQueued.length, 1);

    holdBudget = 1;
    orch1.handleUserMessage('b1', 'direct-1');
    for (let i = 0; i < 40 && releaseQueue.length < 1; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    const dTurn2 = orch1.handleUserMessage('b1', 'direct-2');
    assert.equal(dTurn2.status, 'queued');
    const queuedRowBefore = db1.listActiveInteractiveRuns().find((r) => r.runId === dTurn2.runId);
    await new Promise((r) => setTimeout(r, 140));
    holdBudget = 1;
    releaseQueue.shift()();
    for (let i = 0; i < 40 && releaseQueue.length < 1; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    const runningRowAfterDequeue = db1.listActiveInteractiveRuns().find((r) => r.runId === dTurn2.runId);
    assert.ok(
      runningRowAfterDequeue && queuedRowBefore && runningRowAfterDequeue.startedAt > queuedRowBefore.startedAt,
      'active_interactive_runs.started_at should update when queued turn dequeues'
    );
    releaseQueue.shift()();

    for (let i = 0; i < 60 && db1.getMessages('b1').filter((m) => m.role === 'bot').length < 2; i++) {
      await new Promise((r) => setTimeout(r, 20));
    }
    const directBotMsgs = db1.getMessages('b1').filter((m) => m.role === 'bot');
    assert.ok(directBotMsgs[1]?.meta?.reasoning?.durationMs < 110, `durationMs=${directBotMsgs[1]?.meta?.reasoning?.durationMs} should exclude queue wait`);

    holdBudget = 1;
    const inflight = orch1.handleUserMessage('b2', 'graceful-restart');
    for (let i = 0; i < 40 && releaseQueue.length < 1; i++) {
      await new Promise((r) => setTimeout(r, 15));
    }
    const sseBeforeShutdown = sseEvents.length;
    await orch1.shutdown();
    const shutdownEvents = sseEvents.slice(sseBeforeShutdown);
    assert.equal(
      shutdownEvents.some((e) => e.event === 'run_status' && e.data?.runId === inflight.runId && e.data?.status === 'cancelled'),
      false
    );
    assert.throws(
      () => orch1.handleUserMessage('b2', 'after-shutdown'),
      (err) => err?.statusCode === 503
    );
    db1.close();
    db1 = null;

    db2 = createDatabase(dir);
    assert.ok(db2.listActiveInteractiveRuns().some((r) => r.runId === inflight.runId));
    createOrchestrator({
      db: db2,
      dataDir: dir,
      sseHub: { broadcast: () => {} },
      mockEngine: true,
    });
    assert.ok(db2.getMessages('b2').some((m) => m.text.includes('[Recovery Notice]') && m.meta?.recovery === true));
  } finally {
    while (releaseQueue.length) releaseQueue.shift()();
    if (server) await new Promise((resolve) => server.close(resolve));
    try { db1?.close?.(); } catch {}
    try { db2?.close?.(); } catch {}
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('engine-acp.mjs retries pipe drops during ensureSession/syncModelAndMode, clears stale state on dead child, and honors AGY_BOT_ACP_MAX_TURN_MS', async () => {
  const tmpDir = await createTempDir('agy-bot-acp-ensure-retry-');
  const mockAcpBin = path.join(tmpDir, 'mock-acp-ensure.mjs');
  const newMarker = path.join(tmpDir, 'session-new-crashed');
  const resumeMarker = path.join(tmpDir, 'session-resume-crashed');
  const modelMarker = path.join(tmpDir, 'session-model-crashed');
  const prevMaxEnv = process.env.AGY_BOT_ACP_MAX_TURN_MS;

  await fs.writeFile(
    mockAcpBin,
    `import fs from 'node:fs';
let buf = '';
const intervals = new Map();
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    } else if (msg.method === 'session/resume') {
      if (!fs.existsSync(${JSON.stringify(resumeMarker)})) {
        fs.writeFileSync(${JSON.stringify(resumeMarker)}, '1');
        process.exit(1);
      }
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: msg.params?.sessionId } });
    } else if (msg.method === 'session/new') {
      if (!fs.existsSync(${JSON.stringify(newMarker)})) {
        fs.writeFileSync(${JSON.stringify(newMarker)}, '1');
        process.exit(1);
      }
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-ensure-' + process.pid } });
    } else if (msg.method === 'session/set_model') {
      if (msg.params?.modelId && /pro/i.test(String(msg.params.modelId)) && !fs.existsSync(${JSON.stringify(modelMarker)})) {
        fs.writeFileSync(${JSON.stringify(modelMarker)}, '1');
        process.exit(1);
      }
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/set_mode') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      const sid = msg.params?.sessionId;
      const text = String(msg.params?.prompt?.[0]?.text || '');
      if (text === 'ENDLESS') {
        const iv = setInterval(() => {
          send({
            jsonrpc: '2.0',
            method: 'session/update',
            params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'x' } } },
          });
        }, 25);
        iv.unref?.();
        intervals.set(sid, iv);
      } else {
        send({
          jsonrpc: '2.0',
          method: 'session/update',
          params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ensure-recovered' } } },
        });
        send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
      }
    } else if (msg.method === 'session/cancel') {
      const sid = msg.params?.sessionId;
      const iv = intervals.get(sid);
      if (iv) {
        clearInterval(iv);
        intervals.delete(sid);
      }
      send({ jsonrpc: '2.0', id: msg.id, result: { cancelled: true } });
    }
  }
});`
  );

  const client = createAcpClient({ bin: process.execPath, args: [mockAcpBin] });
  try {
    const ok = await client.runTurn({
      bot: { id: 'b-ensure', model: 'flash' },
      userPrompt: 'HELLO',
      idleTimeoutMs: 500,
    });
    assert.equal(ok.text, 'ensure-recovered');
    assert.ok(client.getConnectionState().respawnCount >= 1);

    const resumed = await client.runTurn({
      bot: { id: 'b-resume', model: 'flash', agyConversationId: 'conv-persisted-1' },
      userPrompt: 'HELLO',
      idleTimeoutMs: 500,
    });
    assert.equal(resumed.text, 'ensure-recovered');
    assert.equal(resumed.conversationId, 'conv-persisted-1');

    const modelRetry = await client.runTurn({
      bot: { id: 'b-model-drop', model: 'pro' },
      userPrompt: 'HELLO',
      idleTimeoutMs: 500,
    });
    assert.equal(modelRetry.text, 'ensure-recovered');

    process.env.AGY_BOT_ACP_MAX_TURN_MS = '90';
    await assert.rejects(
      () =>
        client.runTurn({
          bot: { id: 'b-cap', model: 'flash' },
          userPrompt: 'ENDLESS',
          idleTimeoutMs: 500,
        }),
      (err) => err?.name === 'TimeoutError' && /timed out after 90ms/i.test(err.message)
    );

    process.env.AGY_BOT_ACP_MAX_TURN_MS = '0';
    const okUnlimited = await client.runTurn({
      bot: { id: 'b-cap-off', model: 'flash' },
      userPrompt: 'HELLO',
      idleTimeoutMs: 500,
    });
    assert.equal(okUnlimited.text, 'ensure-recovered');

    const okWithCustomEnv = await (async () => {
      const envClient = createAcpClient({ bin: process.execPath, args: [mockAcpBin], env: { ...process.env } });
      try {
        return await envClient.runTurn({
          bot: { id: 'b-custom-env', model: 'flash' },
          userPrompt: 'HELLO',
          idleTimeoutMs: 500,
        });
      } finally {
        await envClient.close();
      }
    })();
    assert.equal(okWithCustomEnv.text, 'ensure-recovered');

    // Overflow maxTurnMs must never trigger Node 32-bit 1ms instant timeout
    const okOverflow = await client.runTurn({
      bot: { id: 'b-overflow', model: 'flash' },
      userPrompt: 'HELLO',
      idleTimeoutMs: 500,
      maxTurnMs: 1e15,
    });
    assert.equal(okOverflow.text, 'ensure-recovered');
  } finally {
    if (prevMaxEnv === undefined) delete process.env.AGY_BOT_ACP_MAX_TURN_MS;
    else process.env.AGY_BOT_ACP_MAX_TURN_MS = prevMaxEnv;
    await client.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('engine-acp.mjs abort during syncModelAndMode never dispatches session/prompt or auto-approves permissions', async () => {
  const tmpDir = await createTempDir('agy-bot-acp-abort-setup-');
  const mockAcpBin = path.join(tmpDir, 'mock-acp-abort-setup.mjs');
  const logFile = path.join(tmpDir, 'rpc-log.jsonl');

  await fs.writeFile(
    mockAcpBin,
    `import fs from 'node:fs';
let buf = '';
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
const record = (obj) => fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify(obj) + '\\n');
process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.method) record({ method: msg.method, id: msg.id ?? null });
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    } else if (msg.method === 'session/new') {
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-abort-setup' } });
    } else if (msg.method === 'session/set_model') {
      setTimeout(() => {
        send({ jsonrpc: '2.0', id: msg.id, result: {} });
      }, 150);
    } else if (msg.method === 'session/set_mode') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
    }
  }
});`
  );

  const client = createAcpClient({ bin: process.execPath, args: [mockAcpBin] });
  try {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 50);
    await assert.rejects(
      () =>
        client.runTurn({
          bot: { id: 'b-abort-setup', model: 'pro' },
          userPrompt: 'SHOULD_NEVER_SEND',
          signal: ac.signal,
          idleTimeoutMs: 500,
        }),
      (err) => err?.name === 'AbortError'
    );
    await new Promise((r) => setTimeout(r, 220));
    const entries = (await fs.readFile(logFile, 'utf8'))
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    assert.equal(entries.some((e) => e.method === 'session/prompt'), false);
    assert.equal(entries.some((e) => e.method === 'session/cancel'), false);
  } finally {
    await client.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('engine-acp.mjs isolates concurrent turn errors on child crash and does not respawn after client.close() during setup', async () => {
  const tmpDir = await createTempDir('agy-bot-acp-concurrent-crash-');
  const mockAcpBin = path.join(tmpDir, 'mock-acp-concurrent.mjs');
  const promptLog = path.join(tmpDir, 'prompts.jsonl');

  await fs.writeFile(
    mockAcpBin,
    `import fs from 'node:fs';
let buf = '';
let sessionSeq = 0;
let activePrompts = 0;
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    } else if (msg.method === 'session/new') {
      sessionSeq += 1;
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-conc-' + sessionSeq } });
    } else if (msg.method === 'session/set_model') {
      if (String(msg.params?.modelId || '') === 'hold-for-close') {
        return;
      }
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/set_mode') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      const sid = msg.params?.sessionId;
      const text = String(msg.params?.prompt?.[0]?.text || '');
      fs.appendFileSync(${JSON.stringify(promptLog)}, JSON.stringify({ sid, pid: process.pid }) + '\\n');
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId: sid, update: { sessionUpdate: 'tool_call', toolCallId: 'tc-' + sid, name: 'run_command', status: 'completed' } },
      });
      if (text === 'WAIT_ABORT') {
        return;
      }
      activePrompts += 1;
      if (activePrompts === 2) {
        setTimeout(() => process.exit(1), 40);
      }
    }
  }
});`
  );

  const client1 = createAcpClient({ bin: process.execPath, args: [mockAcpBin] });
  const client2 = createAcpClient({ bin: process.execPath, args: [mockAcpBin] });
  const client3 = createAcpClient({ bin: process.execPath, args: [mockAcpBin] });
  try {
    const [resA, resB] = await Promise.allSettled([
      client1.runTurn({ bot: { id: 'bot-A', model: 'flash' }, userPrompt: 'A', idleTimeoutMs: 1000 }),
      client1.runTurn({ bot: { id: 'bot-B', model: 'flash' }, userPrompt: 'B', idleTimeoutMs: 1000 }),
    ]);
    assert.equal(resA.status, 'rejected');
    assert.equal(resB.status, 'rejected');
    const convA = resA.reason?.partialProgress?.conversationId;
    const convB = resB.reason?.partialProgress?.conversationId;
    assert.ok(convA && convB && convA !== convB, `expected distinct sessionIds, got ${convA} and ${convB}`);
    const loggedPrompts = (await fs.readFile(promptLog, 'utf8'))
      .trim()
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    assert.equal(loggedPrompts.length, 2, 'neither side-effecting turn should replay after child exit');

    const sharedAbort = new AbortController();
    setTimeout(() => sharedAbort.abort(), 140);
    const [abortA, abortB] = await Promise.allSettled([
      client3.runTurn({ bot: { id: 'bot-abort-A', model: 'flash' }, userPrompt: 'WAIT_ABORT', signal: sharedAbort.signal, idleTimeoutMs: 1000 }),
      client3.runTurn({ bot: { id: 'bot-abort-B', model: 'flash' }, userPrompt: 'WAIT_ABORT', signal: sharedAbort.signal, idleTimeoutMs: 1000 }),
    ]);
    assert.equal(abortA.status, 'rejected');
    assert.equal(abortB.status, 'rejected');
    assert.equal(abortA.reason?.name, 'AbortError');
    assert.equal(abortB.reason?.name, 'AbortError');
    assert.notEqual(abortA.reason, abortB.reason);
    const abortConvA = abortA.reason?.partialProgress?.conversationId;
    const abortConvB = abortB.reason?.partialProgress?.conversationId;
    assert.ok(abortConvA && abortConvB && abortConvA !== abortConvB, `shared signal abort must preserve distinct sessionIds, got ${abortConvA} and ${abortConvB}`);

    const turnPromise = client2.runTurn({
      bot: { id: 'bot-close-setup', model: 'hold-for-close' },
      userPrompt: 'SHOULD_ABORT_ON_CLOSE',
      idleTimeoutMs: 1000,
    });
    await new Promise((r) => setTimeout(r, 120));
    await client2.close();
    await assert.rejects(() => turnPromise, /ACP client closed/i);
    assert.equal(client2.getConnectionState().connected, false);
    assert.equal(client2.getConnectionState().respawnCount, 0);
  } finally {
    await client1.close();
    await client2.close();
    await client3.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('HTTP notification settings endpoints expose defaults, validate scope, and persist updates', async () => {
  const dir = await createTempDir('agy-bot-http-notifs-');
  const srv = await startServer({
    port: 0,
    standalonePort: 0,
    dataDir: dir,
    mockEngine: true,
  });

  try {
    const bootRes = await fetch(`${srv.url}api/bootstrap`);
    assert.equal(bootRes.status, 200);
    const boot = await bootRes.json();
    assert.deepEqual(boot.notificationSettings, {
      enabled: true,
      sound: true,
      desktop: true,
      scope: 'background_or_other',
      notifyOnPermission: true,
    });

    const getRes = await fetch(`${srv.url}api/settings/notifications`);
    assert.equal(getRes.status, 200);
    assert.equal((await getRes.json()).scope, 'background_or_other');

    const badPatch = await fetch(`${srv.url}api/settings/notifications`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'everywhere' }),
    });
    assert.equal(badPatch.status, 400);

    const goodPatch = await fetch(`${srv.url}api/settings/notifications`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sound: false, scope: 'always', notifyOnPermission: false }),
    });
    assert.equal(goodPatch.status, 200);
    const updated = await goodPatch.json();
    assert.deepEqual(updated, {
      enabled: true,
      sound: false,
      desktop: true,
      scope: 'always',
      notifyOnPermission: false,
    });

    const getAfter = await fetch(`${srv.url}api/settings/notifications`);
    assert.deepEqual(await getAfter.json(), updated);
  } finally {
    await srv.close();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('qr.mjs encodes ISO/IEC 18004 matrices across versions (including v>=7 & UTF-8) and renders crisp SVG', () => {
  const shortQr = encodeQrMatrix('HELLO-AGY', { ecLevel: 'M' });
  assert.equal(shortQr.version, 1);
  assert.equal(shortQr.size, 21);
  // Top-left, top-right, bottom-left finder centers must be dark (1)
  assert.equal(shortQr.modules[3][3], 1);
  assert.equal(shortQr.modules[3][shortQr.size - 4], 1);
  assert.equal(shortQr.modules[shortQr.size - 4][3], 1);
  // Always-dark module at (size - 8, 8)
  assert.equal(shortQr.modules[shortQr.size - 8][8], 1);
  // Timing pattern alternation along row 6
  assert.equal(shortQr.modules[6][8], 1);
  assert.equal(shortQr.modules[6][9], 0);
  assert.equal(shortQr.modules[6][10], 1);

  const pairingUri = buildPairingUri({
    baseUrl: 'https://demo-node.tail1234.ts.net:8790',
    code: 'AB3K-9PQ2-MN7X',
    hostName: '测试主机-Mac',
  });
  const pairQr = encodeQrMatrix(pairingUri, { ecLevel: 'M' });
  assert.ok(pairQr.version >= 4 && pairQr.version <= 8);

  // Force Version >= 7 to exercise Version Info BCH bit placement
  const longPayload = `agybot://pair?v=1&url=${encodeURIComponent('https://very-long-hostname-example.tail123456.ts.net:8790')}&code=AB3K-9PQ2-MN7X&host=${'A'.repeat(90)}`;
  const v7Qr = encodeQrMatrix(longPayload, { ecLevel: 'M' });
  assert.ok(v7Qr.version >= 7);
  assert.equal(v7Qr.size, 17 + v7Qr.version * 4);

  const svg = renderQrSvg(pairingUri, { margin: 4 });
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 \d+ \d+"/);
  assert.match(svg, /<rect width="100%" height="100%" fill="#FFFFFF"\/>/);
  assert.match(svg, /<path d="M\d+ \d+h\d+v1h-\d+z/);

  assert.throws(() => encodeQrMatrix('X'.repeat(500), { ecLevel: 'M' }), /too large/i);
});

test('auth.mjs classifies host vs remote requests, parses Tailscale Serve JSON, builds URIs, and rate-limits failures', () => {
  const tok = generateClientToken();
  assert.match(tok.token, /^agy_tok_[A-Za-z0-9_-]{40,}$/);
  assert.equal(tok.hash, sha256Hex(tok.token));
  assert.equal(tok.prefix, tok.token.slice(0, 14));

  for (let i = 0; i < 200; i += 1) {
    const sample = generatePairingCode();
    assert.match(sample.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  }
  const code = generatePairingCode();
  assert.match(code.code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(normalizePairingCode(` ${code.code.toLowerCase()} `), code.normalized);
  assert.equal(code.hash, sha256Hex(code.normalized));

  const uri = buildPairingUri({
    baseUrl: 'https://demo.tail1234.ts.net:8790/',
    code: code.code,
    hostName: 'Mac Studio',
  });
  const parsedUri = new URL(uri);
  assert.equal(parsedUri.protocol, 'agybot:');
  assert.equal(parsedUri.searchParams.get('v'), '1');
  assert.equal(parsedUri.searchParams.get('url'), 'https://demo.tail1234.ts.net:8790');
  assert.equal(parsedUri.searchParams.get('code'), code.code);
  assert.equal(parsedUri.searchParams.get('host'), 'Mac Studio');

  // Request classification: direct local vs Tailscale proxied
  const localInfo = classifyRequest(
    { headers: { host: '127.0.0.1:8790' }, socket: { remoteAddress: '127.0.0.1' } },
    []
  );
  assert.equal(localInfo.isDirectLocalHost, true);
  assert.equal(localInfo.isAllowedHost, true);

  const tailscaleInfo = classifyRequest(
    {
      headers: {
        host: 'demo.tail1234.ts.net:8790',
        'x-forwarded-for': '100.64.0.9',
        'tailscale-user-login': 'user@example.com',
      },
      socket: { remoteAddress: '127.0.0.1' },
    },
    []
  );
  assert.equal(tailscaleInfo.isDirectLocalHost, false);
  assert.equal(tailscaleInfo.isAllowedHost, true);
  assert.equal(tailscaleInfo.isHttps, true);

  const proxiedLoopback = classifyRequest(
    {
      headers: { host: '127.0.0.1:8790', 'x-forwarded-for': '203.0.113.5' },
      socket: { remoteAddress: '127.0.0.1' },
    },
    []
  );
  assert.equal(proxiedLoopback.isDirectLocalHost, false);
  assert.equal(proxiedLoopback.viaExternalProxy, true);
  assert.equal(proxiedLoopback.hasProxyHeaders, true);
  assert.equal(proxiedLoopback.isAllowedHost, false);

  // External proxy carrying allowed custom host is permitted, but never treated as direct localhost
  const cfAllowed = classifyRequest(
    {
      headers: { host: 'bot.example.com:443', 'cf-connecting-ip': '203.0.113.10' },
      socket: { remoteAddress: '127.0.0.1' },
    },
    ['bot.example.com']
  );
  assert.equal(cfAllowed.viaExternalProxy, true);
  assert.equal(cfAllowed.hasProxyHeaders, true);
  assert.equal(cfAllowed.isDirectLocalHost, false);
  assert.equal(cfAllowed.isAllowedHost, true);

  // Non-loopback socket remoteAddress is rejected even for loopback Host headers
  assert.equal(isAllowedHost('127.0.0.1:8790', '192.168.1.50', []), false);
  assert.equal(isAllowedHost('127.0.0.1:8790', '127.0.0.1', []), true);
  assert.equal(hasExternalProxyIndicators({ headers: { 'x-forwarded-for': '100.64.0.9' } }), false);
  assert.equal(hasExternalProxyIndicators({ headers: { 'x-forwarded-for': '' } }), true);
  assert.equal(matchesAllowedHostEntry('agy.corp.example.com', '*.corp.example.com'), true);
  assert.equal(matchesAllowedHostEntry('evil.com/@.corp.example.com', '*.corp.example.com'), false);
  assert.equal(isAllowedOrigin('https://bot.example.com', 'bot.example.com:443'), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:41234', 'localhost:8790'), true);
  assert.equal(isAllowedOrigin('https://bot.example.com/path', 'bot.example.com'), false);

  // Credential extraction priority: Authorization > X-Agy-Bot-Token > Cookie
  assert.deepEqual(
    extractAuthCredential({
      headers: {
        authorization: 'Bearer agy_tok_header',
        'x-agy-bot-token': 'agy_tok_custom',
        cookie: 'agy_bot_session=agy_tok_cookie',
      },
    }),
    { token: 'agy_tok_header', via: 'header' }
  );
  assert.deepEqual(
    extractAuthCredential({
      headers: {
        'x-agy-bot-token': 'agy_tok_custom',
        cookie: 'agy_bot_session=agy_tok_cookie',
      },
    }),
    { token: 'agy_tok_custom', via: 'header' }
  );
  assert.deepEqual(
    extractAuthCredential({ headers: { cookie: 'foo=bar; agy_bot_session=agy_tok_cookie' } }),
    { token: 'agy_tok_cookie', via: 'cookie' }
  );

  // Tailscale Serve parser
  const serveMatches = parseTailscaleServeJson(
    {
      Web: {
        'node-a.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:9999' } } },
        'node-a.tail1234.ts.net:8790': { Handlers: { '/': { Proxy: 'http://127.0.0.1:8790' } } },
      },
    },
    8790
  );
  assert.equal(serveMatches.length, 1);
  assert.equal(serveMatches[0].url, 'https://node-a.tail1234.ts.net:8790');
  assert.equal(serveMatches[0].exactPortMatch, true);

  const serve443 = parseTailscaleServeJson(
    { Web: { 'node-b.tail1234.ts.net:443': { Handlers: { '/': { Proxy: 'http://127.0.0.1:8790' } } } } },
    8790
  );
  assert.equal(serve443[0].url, 'https://node-b.tail1234.ts.net');

  // Rate limiter
  const rl = createRateLimiter({ windowMs: 1000, maxAttempts: 2 });
  assert.equal(rl.check('ip1', 100).allowed, true);
  rl.recordFailure('ip1', 100);
  rl.recordFailure('ip1', 200);
  const blocked = rl.check('ip1', 300);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(rl.check('ip1', 1200).allowed, true);
});

test('db.mjs migrates legacy messages to monotonic seq/updated_seq, paginates cursors, computes sync deltas, and exchanges pairing codes atomically', async () => {
  const dir = await createTempDir('agy-bot-db-sync-');
  try {
    // Seed a legacy v0.2.3 schema without seq / updated_seq / cleared_seq
    const legacy = new DatabaseSync(path.join(dir, 'agy-bot.db'));
    legacy.exec(`
      CREATE TABLE bots (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL DEFAULT 'bot',
        name TEXT NOT NULL,
        short TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT '',
        subtitle TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#5EB5F7',
        bg1 TEXT NOT NULL DEFAULT '#1E3A5F',
        bg2 TEXT NOT NULL DEFAULT '#0F223A',
        avatar_url TEXT NOT NULL DEFAULT '',
        pinned INTEGER NOT NULL DEFAULT 0,
        unread INTEGER NOT NULL DEFAULT 0,
        last_time TEXT NOT NULL DEFAULT '',
        last_preview TEXT NOT NULL DEFAULT '',
        last_message_at TEXT NOT NULL DEFAULT '',
        engine TEXT NOT NULL DEFAULT 'acp',
        model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen-high',
        tone TEXT NOT NULL DEFAULT '',
        sandbox INTEGER NOT NULL DEFAULT 1,
        skills_json TEXT NOT NULL DEFAULT '[]',
        keywords TEXT NOT NULL DEFAULT '',
        members_json TEXT NOT NULL DEFAULT '[]',
        agy_conversation_id TEXT,
        custom INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 100,
        created_at TEXT NOT NULL
      );
      CREATE TABLE messages (
        id TEXT PRIMARY KEY,
        thread_id TEXT NOT NULL,
        role TEXT NOT NULL,
        sender_id TEXT,
        type TEXT NOT NULL DEFAULT 'text',
        text TEXT NOT NULL DEFAULT '',
        meta_json TEXT,
        time TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      INSERT INTO bots (id, kind, name, short, pinned, created_at) VALUES
        ('chief', 'chief', 'Chief', 'CH', 1, '2026-12-01T00:00:00.000Z');
      INSERT INTO messages (id, thread_id, role, text, time, created_at) VALUES
        ('leg_1', 'chief', 'user', 'one', '10:00', '2026-12-01T10:00:00.000Z'),
        ('leg_2', 'chief', 'bot', 'two', '10:01', '2026-12-01T10:01:00.000Z'),
        ('leg_3', 'chief', 'user', 'three', '10:02', '2026-12-01T10:02:00.000Z');
    `);
    legacy.close();

    const db = createDatabase(dir);
    try {
      const migrated = db.getMessages('chief');
      assert.deepEqual(
        migrated.map((m) => [m.id, m.seq, m.updatedSeq]),
        [
          ['leg_1', 1, 1],
          ['leg_2', 2, 2],
          ['leg_3', 3, 3],
        ]
      );

      const m4 = db.addMessage({ threadId: 'chief', role: 'bot', text: 'four' });
      const m5 = db.addMessage({ threadId: 'chief', role: 'user', text: 'five' });
      assert.equal(m4.seq, 4);
      assert.equal(m5.seq, 5);

      // Page newest 2
      const p1 = db.getMessagesPage('chief', { limit: 2 });
      assert.deepEqual(p1.messages.map((m) => m.id), [m4.id, m5.id]);
      assert.equal(p1.hasMoreBefore, true);
      assert.equal(p1.hasMoreAfter, false);
      assert.equal(p1.oldestCursor, '4');
      assert.equal(p1.newestCursor, '5');

      // Page before cursor (by seq and by message id)
      const p2 = db.getMessagesPage('chief', { before: p1.oldestCursor, limit: 2 });
      assert.deepEqual(p2.messages.map((m) => m.id), ['leg_2', 'leg_3']);
      assert.equal(p2.hasMoreBefore, true);
      assert.equal(p2.hasMoreAfter, true);

      const pById = db.getMessagesPage('chief', { before: 'leg_2', limit: 5 });
      assert.deepEqual(pById.messages.map((m) => m.id), ['leg_1']);
      assert.equal(pById.hasMoreBefore, false);

      // Page after cursor
      const pAfter = db.getMessagesPage('chief', { after: 'leg_2', limit: 2 });
      assert.deepEqual(pAfter.messages.map((m) => m.id), ['leg_3', m4.id]);
      assert.equal(pAfter.hasMoreAfter, true);

      // Invalid combinations reject with 400
      assert.throws(() => db.getMessagesPage('chief', { before: '2', after: '1' }), (err) => err.statusCode === 400);
      assert.throws(() => db.getMessagesPage('chief', { before: 'nonexistent_id' }), (err) => err.statusCode === 400);

      // updateMessage advances updatedSeq while keeping seq unchanged!
      const cursorBeforeEdit = db.getSyncCursor();
      const edited = db.updateMessage('leg_2', { text: 'two edited' });
      assert.equal(edited.seq, 2);
      assert.ok(edited.updatedSeq > cursorBeforeEdit);

      const delta1 = db.getSyncDelta({ since: cursorBeforeEdit, limit: 10 });
      assert.equal(delta1.hasMore, false);
      assert.deepEqual(delta1.messages.map((m) => m.id), ['leg_2']);
      assert.equal(delta1.messages[0].text, 'two edited');

      // clearThreadMessages advances clearedSeq and reports in clearedThreads
      const cursorBeforeClear = delta1.syncCursor;
      const clearedEntity = db.clearThreadMessages('chief');
      assert.ok(clearedEntity.clearedSeq > cursorBeforeClear);
      const delta2 = db.getSyncDelta({ since: cursorBeforeClear, limit: 10 });
      assert.deepEqual(delta2.clearedThreads, [{ threadId: 'chief', clearedSeq: clearedEntity.clearedSeq }]);

      // Atomic pairing code exchange: valid once, then consumed; expired rejected
      const pCode = generatePairingCode();
      db.createPairingCode({
        codeHash: pCode.hash,
        label: 'test',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      });
      const tok1 = generateClientToken();
      const ex1 = db.exchangePairingCode({
        codeHash: pCode.hash,
        deviceName: 'Test Mac',
        platform: 'macos',
        tokenHash: tok1.hash,
        tokenPrefix: tok1.prefix,
      });
      assert.equal(ex1.ok, true);
      assert.equal(ex1.device.name, 'Test Mac');
      assert.equal(db.findActiveTokenByHash(tok1.hash).id, ex1.device.id);

      const tok2 = generateClientToken();
      const ex2 = db.exchangePairingCode({
        codeHash: pCode.hash,
        deviceName: 'Replay Mac',
        platform: 'macos',
        tokenHash: tok2.hash,
        tokenPrefix: tok2.prefix,
      });
      assert.equal(ex2.ok, false);
      assert.equal(ex2.reason, 'consumed');

      const expCode = generatePairingCode();
      db.createPairingCode({
        codeHash: expCode.hash,
        expiresAt: new Date(Date.now() - 5_000).toISOString(),
      });
      const exExp = db.exchangePairingCode({
        codeHash: expCode.hash,
        deviceName: 'Late Device',
        platform: 'ios',
        tokenHash: tok2.hash,
        tokenPrefix: tok2.prefix,
      });
      assert.equal(exExp.ok, false);
      assert.equal(exExp.reason, 'expired');
    } finally {
      db.close();
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('sse-hub.mjs assigns monotonic event IDs, replays missed events via Last-Event-ID, signals syncRequired on overflow, and disconnects revoked token clients', () => {
  const hub = createSseHub({ keepaliveMs: 60_000, maxClientsPerPort: 4, replayBufferSize: 3 });

  const makeMockClient = (headers = {}) => {
    const req = new EventEmitter();
    req.socket = Object.assign(new EventEmitter(), {
      localPort: 8790,
      destroyed: false,
      destroy() {
        this.destroyed = true;
      },
    });
    req.headers = headers;
    const chunks = [];
    const res = new EventEmitter();
    res.socket = req.socket;
    res.writableEnded = false;
    res.destroyed = false;
    res.writeHead = () => {};
    res.flushHeaders = () => {};
    res.write = (s) => chunks.push(String(s));
    res.end = () => { res.writableEnded = true; };
    return { req, res, chunks };
  };

  try {
    const id1 = hub.broadcast('message_added', { n: 1 });
    const id2 = hub.broadcast('message_added', { n: 2 });
    const id3 = hub.broadcast('message_added', { n: 3 });
    assert.deepEqual([id1, id2, id3], [1, 2, 3]);

    // Client reconnecting with Last-Event-ID: 1 replays events 2 and 3
    const c1 = makeMockClient({ 'last-event-id': '1' });
    hub.addClient(c1.req, c1.res, { clientId: 'dev-1', tokenId: 'tok-a' });
    const joined1 = c1.chunks.join('');
    assert.match(joined1, /"replayed":2,"syncRequired":false/);
    assert.match(joined1, /id: 2\nevent: message_added/);
    assert.match(joined1, /id: 3\nevent: message_added/);

    // Overflow buffer (capacity 3): broadcast 4 & 5 -> oldest buffered is now 3
    hub.broadcast('message_added', { n: 4 });
    hub.broadcast('message_added', { n: 5 });

    const c2 = makeMockClient({ 'last-event-id': '1' });
    hub.addClient(c2.req, c2.res, { clientId: 'dev-2', tokenId: 'tok-b' });
    assert.match(c2.chunks.join(''), /"replayed":0,"syncRequired":true/);

    // Revoking tok-a sends auth_revoked and disconnects c1 only
    const kicked = hub.disconnectByTokenId('tok-a');
    assert.equal(kicked, 1);
    assert.match(c1.chunks.join(''), /event: auth_revoked/);
    assert.equal(c1.res.writableEnded, true);
    assert.equal(c2.res.writableEnded, false);
    assert.equal(hub.clientCount(), 1);
  } finally {
    hub.closeAll();
  }
});

test('orchestrator.mjs supports mode="interrupt" and promoteRun() to interrupt running turns while preserving queued turns', async () => {
  const dir = await createTempDir('agy-bot-orch-interrupt-');
  const receivedPrompts = [];
  const heldResponses = new Map();
  let server = null;
  let db = null;
  let orch = null;

  try {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        const parsed = JSON.parse(body);
        const lastUser = [...(parsed.messages || [])].reverse().find((m) => m.role === 'user')?.content || '';
        receivedPrompts.push(lastUser);

        const finish = () => {
          if (res.writableEnded || res.destroyed) return;
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.write(
            `data: ${JSON.stringify({
              model: parsed.model || 'test-local',
              choices: [{ delta: { content: `reply:${lastUser}` } }],
            })}\n\n`
          );
          res.end('data: [DONE]\n\n');
        };

        if (lastUser.includes('HOLD_TURN')) {
          heldResponses.set(lastUser, { res, finish });
          req.on('close', () => {
            heldResponses.delete(lastUser);
          });
        } else {
          finish();
        }
      });
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    db = createDatabase(dir);
    db.createBot({ id: 'b1', name: 'Bot1', engine: 'local', model: 'm1' });
    const events = [];
    const mockHub = {
      broadcast(event, data) {
        events.push({ event, data });
      },
    };
    orch = createOrchestrator({
      db,
      dataDir: dir,
      sseHub: mockHub,
      getLocalConfig: () => ({ baseUrl: `http://127.0.0.1:${port}/v1`, apiKey: 'test', defaultModel: 'm1' }),
      mockEngine: false,
    });

    // 1. Start a long-running turn (held) and queue a follow-up behind it
    const r1 = orch.handleUserMessage('b1', 'HOLD_TURN_1', { mode: 'queue' });
    assert.equal(r1.status, 'running');
    await new Promise((r) => setTimeout(r, 80));

    const r2 = orch.handleUserMessage('b1', 'QUEUED_AFTER_1', { mode: 'queue' });
    assert.equal(r2.status, 'queued');
    assert.ok(orch.getActiveRuns().some((x) => x.runId === r2.runId && x.promptPreview === 'QUEUED_AFTER_1'));

    // 2. Interrupt with a brand-new urgent message (mode: 'interrupt')
    //    Should cancel r1, run r3 IMMEDIATELY, and STILL run r2 right after r3!
    const r3 = orch.handleUserMessage('b1', 'URGENT_NOW', { mode: 'interrupt' });
    assert.equal(r3.status, 'running');
    assert.equal(r3.mode, 'interrupt');

    for (let i = 0; i < 40; i += 1) {
      if (orch.getActiveRuns().length === 0) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(orch.getActiveRuns().length, 0);

    const botReplies = db
      .getMessages('b1')
      .filter((m) => m.role === 'bot')
      .map((m) => m.text);
    assert.ok(botReplies.includes('reply:URGENT_NOW'), `expected URGENT_NOW reply, got ${JSON.stringify(botReplies)}`);
    assert.ok(botReplies.includes('reply:QUEUED_AFTER_1'), `expected preserved QUEUED_AFTER_1 reply, got ${JSON.stringify(botReplies)}`);
    assert.ok(
      botReplies.indexOf('reply:URGENT_NOW') < botReplies.indexOf('reply:QUEUED_AFTER_1'),
      'interrupt message should execute before previously queued turn'
    );

    // 3. Test promoteRun(): hold turn A, queue B and C, promote C -> interrupts A and executes C before B
    const rA = orch.handleUserMessage('b1', 'HOLD_TURN_A', { mode: 'queue' });
    await new Promise((r) => setTimeout(r, 80));
    const rB = orch.handleUserMessage('b1', 'QUEUED_B', { mode: 'queue' });
    const rC = orch.handleUserMessage('b1', 'QUEUED_C', { mode: 'queue' });
    assert.equal(rB.status, 'queued');
    assert.equal(rC.status, 'queued');

    const promoted = orch.promoteRun(rC.runId);
    assert.equal(promoted.promoted, true);
    assert.deepEqual(promoted.interruptedRunIds, [rA.runId]);

    for (let i = 0; i < 40; i += 1) {
      if (orch.getActiveRuns().length === 0) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(orch.getActiveRuns().length, 0);

    const finalReplies = db
      .getMessages('b1')
      .filter((m) => m.role === 'bot')
      .map((m) => m.text);
    assert.ok(finalReplies.includes('reply:QUEUED_C'));
    assert.ok(finalReplies.includes('reply:QUEUED_B'));
    assert.ok(
      finalReplies.indexOf('reply:QUEUED_C') < finalReplies.indexOf('reply:QUEUED_B'),
      'promoted queued run C should execute ahead of B'
    );
  } finally {
    if (orch) await orch.shutdown().catch(() => {});
    if (db) db.close();
    if (server) await new Promise((resolve) => server.close(resolve));
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('db.mjs bot_sessions lifecycle archives/restores sessions and context-usage.mjs reads transcript.jsonl accurately', async () => {
  const dir = await createTempDir('agy-bot-sessions-ctx-');
  const prevRoot = process.env.AGY_BOT_TRANSCRIPT_ROOT;
  let db = null;
  try {
    db = createDatabase(dir);
    db.createBot({ id: 'bot-s', name: 'SessionBot', engine: 'acp', model: 'gemini-pro-orchestrator-neon' });
    db.updateBot('bot-s', { agyConversationId: 'conv-alpha-1111' });
    db.addMessage({ threadId: 'bot-s', role: 'user', text: 'First topic question' });
    db.addMessage({ threadId: 'bot-s', role: 'bot', senderId: 'bot-s', text: 'First topic answer' });
    assert.equal(db.getMessages('bot-s').length, 2);

    // Start new session -> archives session 1 & leaves fresh blank active canvas
    const created = db.createNewBotSession('bot-s', { contextUsed: 191652, contextWindow: 1_000_000 });
    assert.equal(created.reusedEmpty, false);
    assert.equal(created.entity.agyConversationId, null);
    assert.equal(db.getMessages('bot-s').length, 0);

    // Add message to session 2
    db.addMessage({ threadId: 'bot-s', role: 'user', text: 'Second fresh topic' });
    assert.equal(db.getMessages('bot-s').length, 1);

    const sessions = db.listBotSessions('bot-s');
    assert.equal(sessions.length, 2);
    assert.equal(sessions[0].isActive, true);
    assert.equal(sessions[1].isActive, false);
    assert.equal(sessions[1].agyConversationId, 'conv-alpha-1111');
    assert.equal(sessions[1].contextUsed, 191652);
    assert.equal(sessions[1].messageCount, 2);

    // Switch back to archived session 1 -> restores messages & agyConversationId
    const switched = db.activateBotSession('bot-s', sessions[1].id);
    assert.equal(switched.entity.agyConversationId, 'conv-alpha-1111');
    assert.equal(switched.messages.length, 2);
    assert.equal(db.getMessages('bot-s').length, 2);

    // Deleting active session fails; deleting archived session succeeds
    assert.equal(db.deleteBotSession('bot-s', sessions[1].id).deleted, false);
    assert.equal(db.deleteBotSession('bot-s', sessions[0].id).deleted, true);
    assert.equal(db.listBotSessions('bot-s').length, 1);

    // Verify transcript.jsonl tail parsing
    const brainRoot = path.join(dir, 'brain');
    const logDir = path.join(brainRoot, 'conv-alpha-1111', '.system_generated', 'logs');
    await fs.mkdir(logDir, { recursive: true });
    await fs.writeFile(
      path.join(logDir, 'transcript.jsonl'),
      [
        JSON.stringify({ step_index: 0, type: 'USER_INPUT', content: 'hi' }),
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          model: 'gemini-pro-orchestrator-neon',
          input_tokens: 3286,
          cache_read_tokens: 188242,
          output_tokens: 124,
        }),
      ].join('\n') + '\n',
      'utf8'
    );
    process.env.AGY_BOT_TRANSCRIPT_ROOT = brainRoot;
    const rawCtx = readTranscriptContextUsage('conv-alpha-1111');
    assert.equal(rawCtx.used, 191652);
    assert.equal(rawCtx.cacheReadTokens, 188242);

    const computed = computeEntityContextUsage(switched.entity);
    assert.equal(computed.used, 191652);
    assert.equal(computed.windowSize, 1_000_000);
    assert.equal(computed.percent, 19.2);
  } finally {
    if (prevRoot === undefined) delete process.env.AGY_BOT_TRANSCRIPT_ROOT;
    else process.env.AGY_BOT_TRANSCRIPT_ROOT = prevRoot;
    if (db) db.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('engine-local.mjs captures SSE usage via stream_options (with 400 retry) and context-usage.mjs estimates local fallback', async () => {
  const seenPayloads = [];
  let rejectStreamOptionsOnce = true;

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      seenPayloads.push(body);
      if (rejectStreamOptionsOnce && body.stream_options) {
        rejectStreamOptionsOnce = false;
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'Unsupported parameter: stream_options' } }));
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
      });
      res.write(`data: ${JSON.stringify({
        choices: [{ delta: { content: 'Local answer.' }, finish_reason: null }],
      })}\n\n`);
      res.write(`data: ${JSON.stringify({
        choices: [],
        usage: {
          prompt_tokens: 1200,
          completion_tokens: 240,
          total_tokens: 1440,
          prompt_tokens_details: { cached_tokens: 800 },
        },
      })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/v1`;

  try {
    // 1. First request fails 400 on stream_options, automatically retries without stream_options, still captures usage
    const r1 = await runLocalTurn({
      bot: { id: 'local-1', name: 'Local', engine: 'local', model: 'demo-local-8b' },
      systemPrompt: 'You are concise.',
      historyMessages: [],
      userPrompt: 'Explain tokens briefly.',
      config: { baseUrl, apiKey: 'test', model: 'demo-local-8b' },
    });
    assert.equal(r1.text, 'Local answer.');
    assert.equal(seenPayloads.length, 2);
    assert.deepEqual(seenPayloads[0].stream_options, { include_usage: true });
    assert.equal(seenPayloads[1].stream_options, undefined);
    assert.deepEqual(r1.usage, {
      inputTokens: 1200,
      outputTokens: 240,
      cacheReadTokens: 800,
      totalTokens: 1440,
    });

    // 2. computeEntityContextUsage uses exact local_usage when present, and sliding-window estimate otherwise
    const localBot = { id: 'local-1', kind: 'bot', name: 'Local', engine: 'local', model: 'demo-local-8b' };
    const localModels = [{ id: 'demo-local-8b', maxModelLen: 65536 }];
    const exactCtx = computeEntityContextUsage(localBot, {
      localModels,
      lastMessageUsage: r1.usage,
      recentMessages: [{ role: 'user', text: 'hello' }],
    });
    assert.equal(exactCtx.source, 'local_usage');
    assert.equal(exactCtx.used, 1440);
    assert.equal(exactCtx.cacheReadTokens, 800);
    assert.equal(exactCtx.windowSize, 65536);

    const estCtx = computeEntityContextUsage(localBot, {
      localModels,
      lastMessageUsage: null,
      recentMessages: [
        { role: 'user', text: '请帮我总结本地模型上下文统计方案，包含中英文混排。' },
        { role: 'bot', text: 'Sure, here is a sliding-window token estimate covering recent history.' },
      ],
    });
    assert.equal(estCtx.source, 'estimated');
    assert.ok(estCtx.used > 160);
    assert.equal(estCtx.windowSize, 65536);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('db.mjs resolveDataDir defaults to ~/.agy-bot/data and migrates live WAL plugin DB atomically without overwriting', async () => {
  const tmpRoot = await createTempDir('agy-bot-migrate-');
  const prevOverride = process.env.AGY_BOT_DATA_DIR;
  let liveWriter = null;
  try {
    delete process.env.AGY_BOT_DATA_DIR;
    const fakeHome = path.join(tmpRoot, 'home');
    const legacyDir = path.join(tmpRoot, 'legacy-plugin-data');
    await fs.mkdir(legacyDir, { recursive: true });

    // Seed a real WAL-mode SQLite DB and keep an open writer holding uncheckpointed WAL data
    const legacySeedDb = createDatabase(legacyDir);
    legacySeedDb.createBot({ id: 'bot_before_wal', name: 'BeforeWAL', role: 'Tester' });
    legacySeedDb.close();

    const legacyDbPath = path.join(legacyDir, 'agy-bot.db');
    liveWriter = new DatabaseSync(legacyDbPath);
    liveWriter.exec('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;');
    liveWriter
      .prepare('INSERT INTO messages (id, thread_id, role, text, time, created_at, seq, updated_seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('msg_uncheckpointed_wal', 'bot_before_wal', 'user', 'live-wal-row', '12:00', new Date().toISOString(), 999, 999);

    await fs.mkdir(path.join(legacyDir, 'avatars'), { recursive: true });
    await fs.writeFile(path.join(legacyDir, 'avatars', 'chief.png'), 'pngdata', 'utf8');
    await fs.mkdir(path.join(legacyDir, 'uploads'), { recursive: true });
    await fs.writeFile(path.join(legacyDir, 'uploads', 'att_1-photo.png'), 'imgdata', 'utf8');

    const resolved = resolveDataDir({ homeDir: fakeHome, legacyDir });
    assert.equal(resolved, path.join(fakeHome, '.agy-bot', 'data'));

    // Companion -wal / -shm / .migrating temp files must NOT be blindly copied into targetDir
    const targetFiles = await fs.readdir(resolved);
    assert.ok(!targetFiles.some((f) => f.endsWith('-wal') || f.endsWith('-shm') || f.includes('.migrating.')));

    // Migrated DB must contain the uncheckpointed WAL row intact
    const migratedDb = createDatabase(resolved);
    try {
      assert.ok(migratedDb.getEntity('bot_before_wal'));
      assert.ok(migratedDb.getMessages('bot_before_wal').some((m) => m.id === 'msg_uncheckpointed_wal' && m.text === 'live-wal-row'));
    } finally {
      migratedDb.close();
    }
    assert.equal(await fs.readFile(path.join(resolved, 'avatars', 'chief.png'), 'utf8'), 'pngdata');
    assert.equal(await fs.readFile(path.join(resolved, 'uploads', 'att_1-photo.png'), 'utf8'), 'imgdata');

    // Subsequent calls never overwrite existing ~/.agy-bot/data/agy-bot.db
    liveWriter
      .prepare('INSERT INTO messages (id, thread_id, role, text, time, created_at, seq, updated_seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('msg_after_migration', 'bot_before_wal', 'user', 'should-not-overwrite', '12:01', new Date().toISOString(), 1000, 1000);
    resolveDataDir({ homeDir: fakeHome, legacyDir });
    const migratedDb2 = createDatabase(resolved);
    try {
      assert.ok(!migratedDb2.getMessages('bot_before_wal').some((m) => m.id === 'msg_after_migration'));
    } finally {
      migratedDb2.close();
    }

    // Explicit AGY_BOT_DATA_DIR always takes precedence
    const explicitDir = path.join(tmpRoot, 'custom');
    process.env.AGY_BOT_DATA_DIR = explicitDir;
    assert.equal(resolveDataDir({ homeDir: fakeHome, legacyDir }), explicitDir);
  } finally {
    if (liveWriter) {
      try {
        liveWriter.close();
      } catch {
        // ignore
      }
    }
    if (prevOverride === undefined) delete process.env.AGY_BOT_DATA_DIR;
    else process.env.AGY_BOT_DATA_DIR = prevOverride;
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('db.mjs one-time upload path migration rewrites legacy sidecar_data paths to current dataDir/uploads', async () => {
  const tmpDir = await createTempDir('agy-bot-upload-mig-');
  const db1 = createDatabase(tmpDir);
  try {
    const uploadsDir = path.join(tmpDir, 'uploads');
    await fs.mkdir(uploadsDir, { recursive: true });
    await fs.writeFile(path.join(uploadsDir, 'att_legacy1-shot.png'), 'pngbytes', 'utf8');

    db1.addMessage({
      id: 'msg_legacy_att',
      threadId: 'chief',
      role: 'user',
      text: 'look',
      meta: {
        attachments: [
          {
            id: 'att_legacy1',
            name: 'shot.png',
            path: '/Users/olduser/.gemini/antigravity/sidecar_data/agy-bot/client/data/uploads/att_legacy1-shot.png',
            mimeType: 'image/png',
            kind: 'image',
          },
          {
            id: 'att_other',
            name: 'local.png',
            path: '/tmp/custom-other/local.png',
            mimeType: 'image/png',
            kind: 'image',
          },
        ],
      },
    });
  } finally {
    db1.close();
  }

  const rawDb = new DatabaseSync(path.join(tmpDir, 'agy-bot.db'));
  rawDb.prepare("DELETE FROM app_settings WHERE key = 'migration_rewrite_legacy_upload_paths_v1'").run();
  rawDb.close();

  const db2 = createDatabase(tmpDir);
  try {
    const msgs = db2.getMessages('chief');
    const target = msgs.find((m) => m.id === 'msg_legacy_att');
    assert.equal(target.meta.attachments[0].path, path.join(tmpDir, 'uploads', 'att_legacy1-shot.png'));
    assert.equal(target.meta.attachments[1].path, '/tmp/custom-other/local.png');
    assert.equal(db2.getSetting('migration_rewrite_legacy_upload_paths_v1'), '1');
  } finally {
    db2.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('orchestrator.mjs isolates group ACP sessions from 1-on-1 DMs, injects group history into prompts, and routes via Chief dispatch status card', async () => {
  // Verify streaming action tag stripping & GROUP_DELEGATE parsing first
  assert.equal(
    stripStreamingActionTags('Hello <<<ACTION:GROUP_DELEGATE {"tasks":[{"botId":"b1"}]'),
    'Hello'
  );
  assert.equal(stripStreamingActionTags('<<<ACTION:GROUP_DELEGATE {"tasks":[]}>>>'), '');
  assert.equal(stripStreamingActionTags('Draft <<'), 'Draft');
  const parsedGroupAct = parseActionBlocks(
    '<<<ACTION:GROUP_DELEGATE {"tasks":[{"botId":"bot_travel","brief":"Plan HK hotel"}]}>>>'
  );
  assert.equal(parsedGroupAct.visibleText, '');
  assert.equal(parsedGroupAct.actions.length, 1);
  assert.equal(parsedGroupAct.actions[0].type, 'GROUP_DELEGATE');

  const tmpDir = await createTempDir('agy-bot-group-routing-');
  const mockAcpBin = path.join(tmpDir, 'mock-acp-group.mjs');
  const logFile = path.join(tmpDir, 'acp-group.jsonl');

  await fs.writeFile(
    mockAcpBin,
    `import fs from 'node:fs';
const logPath = ${JSON.stringify(logFile)};
const record = (obj) => fs.appendFileSync(logPath, JSON.stringify(obj) + '\\n');
let buf = '';
let seq = 0;
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');

process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    record(msg);
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    } else if (msg.method === 'session/new') {
      seq += 1;
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'grp-sess-' + seq } });
    } else if (msg.method === 'session/resume' || msg.method === 'session/load') {
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: msg.params?.sessionId } });
    } else if (msg.method === 'session/set_model' || msg.method === 'session/set_mode') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      const sid = msg.params?.sessionId;
      const text = String(msg.params?.prompt?.[0]?.text || '');
      const latest = text.split('[用户最新消息]').pop() || text;
      let reply = 'ok:' + sid;
      if (text.includes('[群聊调度上下文') && latest.includes('香港住哪')) {
        reply = '<<<ACTION:GROUP_DELEGATE {"tasks":[{"botId":"bot_travel","brief":"结合航班截图和汇丰进度推荐香港高性价比安全住宿"}]}>>>';
      } else if (text.includes('[群聊调度上下文') && latest.includes('帮我拍个板')) {
        reply = '综合来看直接周三去周五回最稳。';
      } else if (text.includes('你的身份：内容官')) {
        reply = '内容官收到汇丰参考编号 ND7RQ55G，属在港线上激活通道。';
      } else if (text.includes('你的身份：行程官')) {
        reply = '行程官建议优先东涌福朋喜来登或诺富特东荟城，离机场近且方便次日早班机。';
      }
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: reply } } },
      });
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
    }
  }
});
`
  );

  const prevBin = process.env.AGY_BOT_ACP_BIN;
  const prevArgs = process.env.AGY_BOT_ACP_ARGS;
  let db = null;
  let orch = null;

  try {
    await closeAcpClient();
    process.env.AGY_BOT_ACP_BIN = process.execPath;
    process.env.AGY_BOT_ACP_ARGS = JSON.stringify([mockAcpBin]);

    db = createDatabase(tmpDir);
    db.setSetting('ui_lang', 'zh');
    db.updateBot('chief', { agyConversationId: 'dm-chief-sess' });
    db.createBot({
      id: 'bot_content',
      name: '内容官',
      role: '自媒体内容推荐',
      keywords: '内容官, 自媒体, 推特',
      engine: 'acp',
      model: 'gemini-4-hydrogen-high',
      agyConversationId: 'dm-content-sess',
    });
    db.createBot({
      id: 'bot_travel',
      name: '行程官',
      role: '负责日程管理',
      keywords: '行程官, 机票, 酒店, 住宿',
      engine: 'acp',
      model: 'gemini-4-hydrogen-high',
      agyConversationId: 'dm-travel-sess',
    });
    // Reproduce exact member ordering where 内容官 is listed BEFORE Chief and 行程官
    const grp = db.createGroup({
      id: 'grp_hk',
      name: '香港之行',
      members: ['bot_content', 'chief', 'bot_travel'],
    });

    const sseEvents = [];
    orch = createOrchestrator({
      db,
      dataDir: tmpDir,
      sseHub: { broadcast: (event, data) => sseEvents.push({ event, data }) },
      mockEngine: false,
    });

    const waitForRunDone = async (runId) => {
      for (let i = 0; i < 150; i += 1) {
        if (sseEvents.some((e) => e.event === 'run_status' && e.data?.runId === runId && e.data?.status === 'done')) {
          return;
        }
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error(`Timed out waiting for run ${runId}`);
    };

    // 1. Explicit @内容官: only 内容官 replies, using an isolated group session (NOT dm-content-sess)
    const r1 = orch.handleUserMessage(grp.id, '@内容官 汇丰参考编号 ND7RQ55G 怎么激活？', { lang: 'zh' });
    await waitForRunDone(r1.runId);

    const msgsAfter1 = db.getMessages(grp.id);
    const botMsgs1 = msgsAfter1.filter((m) => m.role === 'bot');
    assert.equal(botMsgs1.length, 1);
    assert.equal(botMsgs1[0].senderId, 'bot_content');
    assert.equal(db.getEntity('bot_content').agyConversationId, 'dm-content-sess');
    const contentGrpSess = db.getGroupBotConversationId(grp.id, 'bot_content');
    assert.ok(contentGrpSess && contentGrpSess !== 'dm-content-sess');

    // 2. Unmentioned message: Chief evaluates & delegates to 行程官 via routing_trace card ONLY (no duplicate Chief text, no 内容官!)
    const r2 = orch.handleUserMessage(grp.id, '我在香港住哪比较合适，性价比高的，安全的。', { lang: 'zh' });
    await waitForRunDone(r2.runId);

    const msgsAfter2 = db.getMessages(grp.id).slice(msgsAfter1.length);
    const botMsgs2 = msgsAfter2.filter((m) => m.role === 'bot');
    assert.equal(botMsgs2.length, 2, 'Should emit exactly 1 routing_trace card + 1 specialist reply');
    assert.equal(botMsgs2[0].type, 'routing_trace');
    assert.equal(botMsgs2[0].senderId, 'chief');
    assert.equal(botMsgs2[0].meta?.summaryTitle, '已派发给 行程官');
    assert.equal(botMsgs2[0].meta?.steps?.every((s) => s.done), true);
    assert.equal(botMsgs2[1].type, 'text');
    assert.equal(botMsgs2[1].senderId, 'bot_travel');
    assert.match(botMsgs2[1].text, /行程官建议/);

    // Verify zero Chief prose message and zero 内容官 message on Turn 2
    assert.equal(botMsgs2.some((m) => m.senderId === 'chief' && m.type === 'text'), false);
    assert.equal(botMsgs2.some((m) => m.senderId === 'bot_content'), false);

    // Verify all 1-on-1 DM sessions remain strictly untouched while group sessions are stored separately
    assert.equal(db.getEntity('chief').agyConversationId, 'dm-chief-sess');
    assert.equal(db.getEntity('bot_travel').agyConversationId, 'dm-travel-sess');
    assert.ok(db.getGroupBotConversationId(grp.id, 'chief') && db.getGroupBotConversationId(grp.id, 'chief') !== 'dm-chief-sess');
    assert.ok(db.getGroupBotConversationId(grp.id, 'bot_travel') && db.getGroupBotConversationId(grp.id, 'bot_travel') !== 'dm-travel-sess');

    // Verify ACP session/prompt payloads actually carried group history (including earlier @内容官 ND7RQ55G)
    const rawLog = (await fs.readFile(logFile, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
    const prompts = rawLog.filter((m) => m.method === 'session/prompt').map((m) => String(m.params?.prompt?.[0]?.text || ''));
    const chiefRouterPrompt = prompts.find((p) => p.includes('[群聊调度上下文') && p.includes('香港住哪'));
    const travelPrompt = prompts.find((p) => p.includes('你的身份：行程官'));
    assert.ok(chiefRouterPrompt && chiefRouterPrompt.includes('ND7RQ55G'), 'Chief router must see earlier @内容官 group message');
    assert.ok(travelPrompt && travelPrompt.includes('ND7RQ55G'), 'Delegated 行程官 must see earlier group history');
    assert.ok(travelPrompt && travelPrompt.includes('首席派单要求：结合航班截图和汇丰进度推荐香港高性价比安全住宿'));

    // Verify raw <<<ACTION:GROUP_DELEGATE>>> was never leaked into run_status partialText
    const leakedStatus = sseEvents.some(
      (e) => e.event === 'run_status' && String(e.data?.partialText || '').includes('<<<ACTION:')
    );
    assert.equal(leakedStatus, false);

    // 3. Unmentioned executive question: Chief answers directly with ZERO extra specialist dragged in
    const countBefore3 = db.getMessages(grp.id).length;
    const r3 = orch.handleUserMessage(grp.id, '整体你帮我拍个板吧', { lang: 'zh' });
    await waitForRunDone(r3.runId);
    const botMsgs3 = db.getMessages(grp.id).slice(countBefore3).filter((m) => m.role === 'bot');
    assert.equal(botMsgs3.length, 1);
    assert.equal(botMsgs3[0].senderId, 'chief');
    assert.equal(botMsgs3[0].type, 'text');
    assert.match(botMsgs3[0].text, /周三去周五回/);

    // 4. Clearing group thread clears isolated group_bot_sessions without touching 1-on-1 DM sessions
    orch.clearThread(grp.id);
    assert.equal(db.getGroupBotConversationId(grp.id, 'chief'), null);
    assert.equal(db.getGroupBotConversationId(grp.id, 'bot_travel'), null);
    assert.equal(db.getEntity('chief').agyConversationId, 'dm-chief-sess');
    assert.equal(db.getEntity('bot_travel').agyConversationId, 'dm-travel-sess');

    // 5. Group without Chief picks ONLY the single best-matched specialist (never 2 overlapping replies)
    const noChiefGrp = db.createGroup({
      id: 'grp_no_chief',
      name: '专员群',
      members: ['bot_content', 'bot_travel'],
    });
    const r4 = orch.handleUserMessage(noChiefGrp.id, '帮我选一家香港酒店', { lang: 'zh' });
    await waitForRunDone(r4.runId);
    const noChiefBotMsgs = db.getMessages(noChiefGrp.id).filter((m) => m.role === 'bot');
    assert.equal(noChiefBotMsgs.length, 1);
    assert.equal(noChiefBotMsgs[0].senderId, 'bot_travel');
  } finally {
    await orch?.shutdown?.();
    await closeAcpClient();
    try { db?.close?.(); } catch {}
    if (prevBin === undefined) delete process.env.AGY_BOT_ACP_BIN;
    else process.env.AGY_BOT_ACP_BIN = prevBin;
    if (prevArgs === undefined) delete process.env.AGY_BOT_ACP_ARGS;
    else process.env.AGY_BOT_ACP_ARGS = prevArgs;
    await fs.rm(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('permission-grants.mjs extracts fail-closed signatures and picks Sidecar-authoritative options', () => {
  // Safe plugin CLI commands
  const gcal = extractPermissionSignature({
    name: 'run_command',
    kind: 'execute',
    rawInput: { CommandLine: 'gcalendar events list --from 2026-12-08' },
  });
  assert.equal(gcal.grantable, true);
  assert.equal(gcal.signature, 'cmd:gcalendar');
  assert.equal(gcal.displayLabel, 'gcalendar');
  assert.equal(gcal.matchKind, 'cmd');

  const gmailEnv = extractPermissionSignature({
    name: 'run_command',
    rawInput: { CommandLine: 'AGY_ACCOUNT=work gmail search "from:foo subject:(a OR b)"' },
  });
  assert.equal(gmailEnv.grantable, true);
  assert.equal(gmailEnv.signature, 'cmd:gmail');

  const safeQuoted = extractPermissionSignature({
    name: 'run_command',
    rawInput: { CommandLine: 'gcalendar mutate create --description "Line 1\\nLine 2" --title "A && B" --note "Cost: \\$50"' },
  });
  assert.equal(safeQuoted.grantable, true);
  assert.equal(safeQuoted.signature, 'cmd:gcalendar');

  const absPath = extractPermissionSignature({
    name: 'run_command',
    rawInput: { CommandLine: '/opt/homebrew/bin/gcalendar list' },
  });
  assert.equal(absPath.grantable, true);
  assert.equal(absPath.signature, 'cmd_path:/opt/homebrew/bin/gcalendar');

  // Multi-purpose CLI subcommand scoping
  const ghPr = extractPermissionSignature({
    name: 'run_command',
    rawInput: { CommandLine: 'gh pr view 12' },
  });
  assert.equal(ghPr.grantable, true);
  assert.equal(ghPr.signature, 'cmd:gh:pr');
  assert.equal(ghPr.displayLabel, 'gh pr');

  assert.equal(
    extractPermissionSignature({ name: 'run_command', rawInput: { CommandLine: 'gh --version' } }).grantable,
    false
  );

  // Fail-closed compound / injection / unsafe env / disallowed binary rejections
  const unsafeCmds = [
    'gcalendar list && rm -rf /',
    'gcalendar list || true',
    'gcalendar list; whoami',
    'gmail list | cat',
    'gcalendar list > /tmp/out',
    'gcalendar list < /etc/passwd',
    'gcalendar list\nrm -rf /',
    '$SHELL -c "rm -rf /"',
    "gcalendar $'\\x3b'id",
    'gcalendar "`id`"',
    'gcalendar "$(id)"',
    'gcalendar "${IFS}"',
    'gcalendar\\;rm',
    '"PATH=/tmp" gcalendar',
    'PATH=/tmp gcalendar list',
    'NODE_OPTIONS=--require=/tmp/evil.js gcalendar list',
    'bash -c "gcalendar list"',
    '/bin/bash -c "gcalendar list"',
    'python3 -c "import os"',
    'find . -exec rm {} +',
    'cp a b',
    'open /Applications/Calculator.app',
    'rm -rf /tmp/test',
    'sudo gcalendar list',
    'agy plugin install evil',
    './gcalendar list',
    '/opt/homebrew/bin/gcalendar/ list',
    'gcalendar "unclosed',
  ];
  for (const cmd of unsafeCmds) {
    const res = extractPermissionSignature({ name: 'run_command', rawInput: { CommandLine: cmd } });
    assert.equal(res.grantable, false, `Expected command to be rejected: ${cmd}`);
  }
  assert.equal(tokenizeSimpleCommand('gcalendar\x00list').ok, false);

  // MCP tool
  const mcp = extractPermissionSignature({
    name: 'call_mcp_tool',
    rawInput: { ServerName: 'google-calendar', ToolName: 'create_event' },
  });
  assert.equal(mcp.grantable, true);
  assert.equal(mcp.signature, 'mcp:google-calendar/create_event');

  // Read-only safe tool allowlist vs mutating/unknown tool rejection
  const readTool = extractPermissionSignature({ name: 'read_file', kind: 'read', rawInput: { Path: '/tmp/a.txt' } });
  assert.equal(readTool.grantable, true);
  assert.equal(readTool.signature, 'tool:read_file');

  assert.equal(
    extractPermissionSignature({ name: 'write_file', kind: 'edit', rawInput: { Path: '~/.zshrc' } }).grantable,
    false
  );
  assert.equal(
    extractPermissionSignature({ name: 'execute_command', kind: 'other', rawInput: { cmd: 'rm -rf /' } }).grantable,
    false
  );

  // Option selection: allow_once preferred over allow_always for Sidecar revocability
  const opts = [
    { optionId: 'allow_always', name: 'Always', kind: 'allow_always' },
    { optionId: 'allow_once', name: 'Once', kind: 'allow_once' },
    { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' },
  ];
  assert.equal(pickAllowOption(opts)?.optionId, 'allow_once');
  assert.equal(pickOnceEquivalentOption(opts, 'allow_always'), 'allow_once');
  assert.equal(isAlwaysAllowOption(opts, 'allow_always'), true);
  assert.equal(isRejectOption(opts, 'reject_once'), true);
  assert.equal(pickAllowOption([])?.optionId, 'allow_once');
  assert.equal(pickAllowOption([{ optionId: 'reject_once', kind: 'reject_once' }]), null);
});

test('db.mjs permission_grants CRUD preserves id/hitCount on conflict, respects scope, and cleans up on deleteBot', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-bot-grants-db-'));
  const db = createDatabase(tmpDir);
  try {
    const g1 = db.upsertPermissionGrant({
      signature: 'cmd:gcalendar',
      scope: 'global',
      scopeId: '',
      toolName: 'run_command',
      displayLabel: 'gcalendar',
      matchKind: 'cmd',
      sampleDetail: 'gcalendar events list',
    });
    assert.ok(g1.id.startsWith('grant_'));
    assert.equal(g1.hitCount, 0);

    assert.equal(db.touchPermissionGrantHit(g1.id), true);
    const g1Updated = db.upsertPermissionGrant({
      signature: 'cmd:gcalendar',
      scope: 'global',
      scopeId: '',
      toolName: 'run_command',
      displayLabel: 'gcalendar',
      matchKind: 'cmd',
      sampleDetail: 'gcalendar mutate create',
    });
    assert.equal(g1Updated.id, g1.id);
    assert.equal(g1Updated.hitCount, 1);
    assert.equal(g1Updated.sampleDetail, 'gcalendar mutate create');

    // Empty threadId matches global cleanly; thread-scoped overrides global for matching thread
    assert.equal(db.findMatchingPermissionGrant('cmd:gcalendar', '')?.id, g1.id);
    const bot = db.createBot({ id: 'bot_scoped', name: 'Scoped', role: 'Tester' });
    const gThread = db.upsertPermissionGrant({
      signature: 'cmd:gcalendar',
      scope: 'thread',
      scopeId: bot.id,
      toolName: 'run_command',
      displayLabel: 'gcalendar',
      matchKind: 'cmd',
      sampleDetail: 'gcalendar thread',
    });
    assert.equal(db.findMatchingPermissionGrant('cmd:gcalendar', bot.id)?.id, gThread.id);
    assert.equal(db.findMatchingPermissionGrant('cmd:gcalendar', 'chief')?.id, g1.id);

    // Deleting bot removes thread-scoped grants but keeps global grants
    assert.equal(db.deleteBot(bot.id), true);
    assert.equal(db.getPermissionGrant(gThread.id), null);
    assert.ok(db.getPermissionGrant(g1.id));

    assert.equal(db.deletePermissionGrant(g1.id), true);
    assert.equal(db.deletePermissionGrant(g1.id), false);

    db.upsertPermissionGrant({ signature: 'cmd:gmail', displayLabel: 'gmail' });
    assert.equal(db.clearPermissionGrants(), 1);
    assert.deepEqual(db.listPermissionGrants(), []);
  } finally {
    db.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('prompts.mjs avoids formulaic conclusion-first templates across all prompt builders', () => {
  const forbidden = /结论先行|先给结论|conclusions first/i;
  const spec = { id: 'spec1', kind: 'bot', name: 'Spec', role: 'Analyst', sandbox: true };
  const grp = { id: 'grp1', kind: 'group', name: 'Team', role: 'Collab', members: ['chief', 'spec1'] };

  for (const lang of ['en', 'zh']) {
    const chiefPrompt = buildChiefSystemPrompt([spec], lang, INITIAL_BOTS[0]);
    const specPrompt = buildSpecialistSystemPrompt(spec, lang);
    const groupChiefPrompt = buildGroupSystemPrompt(grp, INITIAL_BOTS[0], [], lang, {
      mode: 'chief_router',
      members: [INITIAL_BOTS[0], spec],
    });
    const groupSpecPrompt = buildGroupSystemPrompt(grp, spec, [], lang, {
      mode: 'responder',
      members: [INITIAL_BOTS[0], spec],
    });
    assert.doesNotMatch(chiefPrompt, forbidden);
    assert.doesNotMatch(specPrompt, forbidden);
    assert.doesNotMatch(groupChiefPrompt, forbidden);
    assert.doesNotMatch(groupSpecPrompt, forbidden);
  }
  assert.doesNotMatch(INITIAL_BOTS[0].tone, forbidden);
  assert.equal(INITIAL_BOTS[0].model, 'gemini-4-neon-medium');
});

test('db.mjs one-time tone migration strips legacy boilerplate while preserving custom rules and bot models', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-bot-tone-mig-'));
  const db1 = createDatabase(tmpDir);
  db1.close();

  const dbPath = path.join(tmpDir, 'agy-bot.db');
  const rawDb = new DatabaseSync(dbPath);
  rawDb.prepare("DELETE FROM app_settings WHERE key = 'migration_strip_legacy_bluf_tone_v1'").run();
  rawDb.prepare("UPDATE bots SET model = ?, tone = ?, agy_conversation_id = ? WHERE id = 'chief'").run(
    'gemini-4-neon-xhigh',
    'Direct, practical, conclusions first, no fluff.\nCustom Chief Rule',
    'conv_chief_legacy'
  );
  rawDb.close();

  const db2 = createDatabase(tmpDir);
  try {
    const customSpec = db2.createBot({
      id: 'spec_legacy',
      name: '内容官',
      role: 'Content',
      model: 'gemini-pro-orchestrator-neon',
      tone: '结论先行，聚焦事实与可执行建议。\n保留我的自定义规则',
      agyConversationId: 'conv_spec_legacy',
    });
    db2.setGroupBotConversationId('grp_1', customSpec.id, 'conv_grp_legacy');
    db2.addMessage({ threadId: 'chief', role: 'user', text: 'keep me' });
  } finally {
    db2.close();
  }

  // Re-clear migration flag once to test migrating spec_legacy alongside chief
  const rawDb2 = new DatabaseSync(dbPath);
  rawDb2.prepare("DELETE FROM app_settings WHERE key = 'migration_strip_legacy_bluf_tone_v1'").run();
  rawDb2.close();

  const db3 = createDatabase(tmpDir);
  try {
    const chief = db3.getEntity('chief');
    assert.equal(chief.model, 'gemini-4-neon-xhigh');
    assert.equal(chief.tone, 'Clear, practical, and natural.\nCustom Chief Rule');
    assert.equal(chief.agyConversationId, null);
    assert.ok(db3.getMessages('chief').some((m) => m.text === 'keep me'));

    const spec = db3.getEntity('spec_legacy');
    assert.equal(spec.model, 'gemini-pro-orchestrator-neon');
    assert.equal(spec.tone, '清晰自然，聚焦事实与实用建议。\n保留我的自定义规则');
    assert.equal(spec.agyConversationId, null);
    assert.equal(db3.getGroupBotConversationId('grp_1', 'spec_legacy'), null);
    assert.equal(db3.getSetting('migration_strip_legacy_bluf_tone_v1'), '1');

    // Subsequent manual user edits must NOT be touched once migration flag is set
    db3.updateBot('spec_legacy', { tone: '结论先行，聚焦事实与可执行建议。' });
  } finally {
    db3.close();
  }

  const db4 = createDatabase(tmpDir);
  try {
    assert.equal(db4.getEntity('spec_legacy').tone, '结论先行，聚焦事实与可执行建议。');
  } finally {
    db4.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('HTTP security: enforces Host allowlist across GET/SSE/static routes, blocks proxy Host spoofing, and preserves Tailscale Serve + Bearer auth', async () => {
  const dir = await createTempDir('agy-bot-host-security-');
  const srv = await startServer({
    port: 0,
    standalonePort: 0,
    dataDir: dir,
    allowedHosts: 'bot.example.com, *.corp.example.com',
    mockEngine: true,
  });

  function rawReq({ method = 'GET', reqPath = '/', headers = {}, body = null }) {
    return new Promise((resolve, reject) => {
      const parsed = new URL(srv.url);
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: parsed.port,
          path: reqPath,
          method,
          headers,
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            resolve({
              status: res.statusCode,
              body: Buffer.concat(chunks).toString('utf8'),
            });
          });
        }
      );
      req.on('error', reject);
      if (body) req.write(body);
      req.end();
    });
  }

  try {
    // 1. DNS-rebinding & unapproved Host blocked on GET routes (HTML, static, API, SSE)
    for (const reqPath of ['/', '/app.js', '/api/bootstrap', '/api/events']) {
      const reb = await rawReq({ reqPath, headers: { Host: 'evil.example.com' } });
      assert.equal(reb.status, 403, `Expected 403 for ${reqPath} with evil Host`);
      assert.equal(JSON.parse(reb.body).code, 'FORBIDDEN_HOST');
    }

    // 2. External reverse-proxy indicators cannot spoof localhost or Tailscale hosts
    const spoofPayloads = [
      { Host: '127.0.0.1', 'CF-Connecting-IP': '203.0.113.10' },
      { Host: 'localhost:8790', 'CF-Ray': 'abc-LAX' },
      { Host: 'mac-studio.tail1234.ts.net:8790', 'X-Forwarded-For': '203.0.113.10' },
      { Host: 'mac-studio.tail1234.ts.net:8790', 'X-Forwarded-For': '100.94.10.20, 203.0.113.10' },
      { Host: 'mac-studio.tail1234.ts.net:8790', 'X-Forwarded-For': '::ffff:fd7a:115c:a1e0::1' },
      { Host: 'mac-studio.tail1234.ts.net:8790', 'X-Forwarded-For': '' },
      { Host: 'mac-studio.tail1234.ts.net:8790', 'X-Forwarded-Host': 'public.tunnel.example' },
      { Host: 'mac-studio.tail1234.ts.net:8790', 'X-Original-Host': 'public.tunnel.example' },
      { Host: '127.0.0.1:8790', Forwarded: 'for=203.0.113.10;proto=https' },
      { Host: '127.0.0.1:8790', Forwarded: 'by=203.0.113.10;proto=https' },
      { Host: '127.0.0.1:8790', Forwarded: 'invalid' },
      { Host: '127.0.0.1:8790', Forwarded: '' },
      { Host: '127.0.0.1:8790', 'X-Real-IP': '203.0.113.10' },
      { Host: '127.0.0.1:8790', 'X-Real-IP': '' },
      { Host: '127.0.0.1:8790', Via: '1.1 external-proxy' },
    ];
    for (const hdrs of spoofPayloads) {
      const res = await rawReq({ reqPath: '/api/bootstrap', headers: hdrs });
      assert.equal(res.status, 403, `Expected 403 for spoofed headers ${JSON.stringify(hdrs)}`);
      assert.equal(JSON.parse(res.body).code, 'FORBIDDEN_HOST');
    }

    // 3. Invalid CGNAT, octal IPv4, out-of-range ports, wildcard parser-differential payloads, and bad IPv6 rejected with 403
    for (const badHost of [
      '100.64.999.1:8790',
      '100.128.0.1:8790',
      '100.63.0.1:8790',
      '100.064.0.1:8790',
      '100.099.0.1:8790',
      'fd7a:115c:a1e0::1',
      '[fd7a:115c:a1e0:::::]',
      '127.0.0.1:99999',
      '127.0.0.1:0',
      'mac-studio.tail1234.ts.net:99999',
      'bot.example.com:99999',
      'evil.com/@.corp.example.com',
      'evil.com?.corp.example.com',
      'evil.com#.corp.example.com',
      'evil.com\\.corp.example.com',
      'bad host.corp.example.com',
    ]) {
      const res = await rawReq({ reqPath: '/api/bootstrap', headers: { Host: badHost } });
      assert.equal(res.status, 403, `Expected 403 for invalid host ${badHost}`);
      assert.equal(JSON.parse(res.body).code, 'FORBIDDEN_HOST');
    }

    // 4. Legitimate Tailscale Serve (*.ts.net, 100.64.0.0/10, IPv4-mapped & bracketed IPv6) works including SSE
    const tsGet = await rawReq({
      reqPath: '/api/bootstrap',
      headers: {
        Host: 'mac-studio.tail1234.ts.net:8790',
        'X-Forwarded-For': '100.94.10.20',
        'X-Forwarded-Host': 'mac-studio.tail1234.ts.net:8790',
        'X-Forwarded-Proto': 'https',
      },
    });
    assert.equal(tsGet.status, 200);

    const sseStatus = await new Promise((resolve, reject) => {
      const parsed = new URL(srv.url);
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: parsed.port,
          path: '/api/events',
          method: 'GET',
          headers: {
            Host: 'mac-studio.tail1234.ts.net:8790',
            Origin: 'https://mac-studio.tail1234.ts.net:8790',
            'X-Forwarded-For': '100.94.10.20',
          },
        },
        (res) => {
          const code = res.statusCode;
          res.destroy();
          resolve(code);
        }
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(sseStatus, 200);

    const tsPost = await rawReq({
      method: 'POST',
      reqPath: '/api/settings/theme',
      headers: {
        Host: 'mac-studio.tail1234.ts.net:8790',
        Origin: 'https://mac-studio.tail1234.ts.net:8790',
        'Content-Type': 'application/json',
        'X-Forwarded-For': '100.94.10.20',
      },
      body: JSON.stringify({ theme: 'light' }),
    });
    assert.equal(tsPost.status, 200);

    const tsCgnat = await rawReq({
      reqPath: '/api/bootstrap',
      headers: { Host: '100.94.10.20:8790', 'X-Real-IP': '100.94.10.21' },
    });
    assert.equal(tsCgnat.status, 200);

    const tsIpv4Mapped = await rawReq({
      reqPath: '/api/bootstrap',
      headers: { Host: '[::ffff:100.94.10.20]:8790', 'X-Real-IP': '::ffff:100.94.10.21' },
    });
    assert.equal(tsIpv4Mapped.status, 200);

    const tsIpv6 = await rawReq({
      reqPath: '/api/bootstrap',
      headers: { Host: '[fd7a:115c:a1e0::1]:8790', 'X-Real-IP': 'fd7a:115c:a1e0::2' },
    });
    assert.equal(tsIpv6.status, 200);

    // 5. Explicitly allowed custom proxy hosts work and enforce strict Origin checks
    const proxyOk = await rawReq({
      reqPath: '/api/bootstrap',
      headers: {
        Host: 'bot.example.com:443',
        Origin: 'https://bot.example.com',
        'CF-Connecting-IP': '203.0.113.10',
      },
    });
    assert.equal(proxyOk.status, 200);

    const wildcardOk = await rawReq({
      reqPath: '/',
      headers: { Host: 'agy.corp.example.com', 'CF-Connecting-IP': '203.0.113.10' },
    });
    assert.equal(wildcardOk.status, 200);

    for (const badOrigin of [
      'null',
      'ftp://bot.example.com',
      'https://user@bot.example.com',
      'https://evil.example.com',
      'https://bot.example.com/extra',
    ]) {
      const crossOrigin = await rawReq({
        reqPath: '/api/events',
        headers: {
          Host: 'bot.example.com',
          Origin: badOrigin,
          'CF-Connecting-IP': '203.0.113.10',
        },
      });
      assert.equal(crossOrigin.status, 403, `Expected 403 for bad Origin ${badOrigin}`);
      assert.equal(JSON.parse(crossOrigin.body).code, 'FORBIDDEN_ORIGIN');
    }

    // 6. Preserves v0.3.2 remote_required Bearer/GET handling and HOST_ONLY isolation behind external proxy
    const hostPort = new URL(srv.url).port;
    const auxPaneLoopback = await rawReq({
      reqPath: '/api/bootstrap',
      headers: {
        Host: `127.0.0.1:${hostPort}`,
        Origin: 'http://localhost:41234',
      },
    });
    assert.equal(auxPaneLoopback.status, 200);

    const createTok = await rawReq({
      method: 'POST',
      reqPath: '/api/auth/tokens',
      headers: { Host: `127.0.0.1:${hostPort}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test Native Client', platform: 'macos' }),
    });
    assert.equal(createTok.status, 201);
    const bearerToken = JSON.parse(createTok.body).token;

    const enableStrict = await rawReq({
      method: 'PATCH',
      reqPath: '/api/settings/auth',
      headers: { Host: `127.0.0.1:${hostPort}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: 'remote_required' }),
    });
    assert.equal(enableStrict.status, 200);

    const unauthProxyGet = await rawReq({
      reqPath: '/api/bootstrap',
      headers: { Host: 'bot.example.com', 'CF-Connecting-IP': '203.0.113.10' },
    });
    assert.equal(unauthProxyGet.status, 401);
    assert.equal(JSON.parse(unauthProxyGet.body).code, 'AUTH_REQUIRED');

    const bearerProxyGet = await rawReq({
      reqPath: '/api/bootstrap',
      headers: {
        Host: 'bot.example.com',
        'CF-Connecting-IP': '203.0.113.10',
        Authorization: `Bearer ${bearerToken}`,
      },
    });
    assert.equal(bearerProxyGet.status, 200);

    const bearerCrossOriginGet = await rawReq({
      reqPath: '/api/bootstrap',
      headers: {
        Host: 'bot.example.com',
        Origin: 'https://evil.example.com',
        'CF-Connecting-IP': '203.0.113.10',
        Authorization: `Bearer ${bearerToken}`,
      },
    });
    assert.equal(bearerCrossOriginGet.status, 403);
    assert.equal(JSON.parse(bearerCrossOriginGet.body).code, 'FORBIDDEN_ORIGIN');

    const proxyHostOnlyBlocked = await rawReq({
      method: 'POST',
      reqPath: '/api/pairing/codes',
      headers: {
        Host: 'bot.example.com',
        'CF-Connecting-IP': '203.0.113.10',
        Authorization: `Bearer ${bearerToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(proxyHostOnlyBlocked.status, 403);
    assert.equal(JSON.parse(proxyHostOnlyBlocked.body).code, 'HOST_ONLY');
  } finally {
    await srv.close();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('startServer retries transient EADDRINUSE on standalonePort during reload and falls back cleanly when exhausted', async () => {
  const dir1 = await createTempDir('agy-bot-standalone-retry-');
  const holder1 = net.createServer();
  await new Promise((resolve) => holder1.listen(0, '127.0.0.1', resolve));
  const heldPort = holder1.address().port;

  const releaseTimer = setTimeout(() => {
    holder1.close();
  }, 220);

  let srv1 = null;
  try {
    srv1 = await startServer({
      port: 0,
      standalonePort: heldPort,
      standaloneBindRetries: 15,
      standaloneBindRetryDelayMs: 40,
      dataDir: dir1,
      mockEngine: true,
    });
    assert.equal(srv1.standalonePort, heldPort);
    const res = await fetch(`http://127.0.0.1:${heldPort}/api/health`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.standalonePort, heldPort);
  } finally {
    clearTimeout(releaseTimer);
    await new Promise((resolve) => {
      if (!holder1.listening) return resolve();
      holder1.close(() => resolve());
    });
    if (srv1) await srv1.close();
    await fs.rm(dir1, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }

  // Persistent occupancy falls back cleanly to primary port within the shortened default retry window (~5x150ms)
  const dir2 = await createTempDir('agy-bot-standalone-fallback-');
  const holder2 = net.createServer();
  await new Promise((resolve) => holder2.listen(0, '127.0.0.1', resolve));
  const occupiedPort = holder2.address().port;
  let srv2 = null;
  try {
    const startMs = Date.now();
    srv2 = await startServer({
      port: 0,
      standalonePort: occupiedPort,
      dataDir: dir2,
      mockEngine: true,
    });
    const elapsedMs = Date.now() - startMs;
    assert.ok(
      elapsedMs >= 500 && elapsedMs < 2500,
      `Expected default standalone bind fallback in ~750ms window, got ${elapsedMs}ms`
    );
    assert.equal(srv2.standalonePort, null);
    assert.equal(srv2.secondaryServer, null);
    assert.equal(srv2.standaloneUrl, srv2.url);
    const primaryRes = await fetch(`${srv2.url}api/health`);
    assert.equal(primaryRes.status, 200);
    const primaryData = await primaryRes.json();
    assert.equal(primaryData.standalonePort, null);
  } finally {
    await new Promise((resolve) => {
      if (!holder2.listening) return resolve();
      holder2.close(() => resolve());
    });
    if (srv2) await srv2.close();
    await fs.rm(dir2, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('runtime-config.mjs loads optional <dataDir>/runtime-config.json and fails closed on invalid JSON or schema', async () => {
  const tmpDir = await createTempDir('agy-bot-runtime-cfg-');
  const cfgPath = resolveRuntimeConfigPath(tmpDir);
  assert.equal(path.basename(cfgPath), RUNTIME_CONFIG_FILENAME);
  assert.equal(path.dirname(cfgPath), tmpDir);

  try {
    // Absent file is a clean no-op
    const absent = loadRuntimeConfig(tmpDir);
    assert.equal(absent.exists, false);
    assert.equal(absent.version, 1);
    assert.equal(absent.standalonePort, null);
    assert.equal(absent.allowedHosts, null);
    assert.equal(absent.mediaRoots, null);
    assert.deepEqual(absent.acp, { bin: null, args: null, maxTurnMs: null });
    assert.equal(Object.isFrozen(absent), true);
    assert.equal(Object.isFrozen(absent.acp), true);

    // Valid v1 config with UTF-8 BOM, mixed-case/duplicate hosts, and zero maxTurnMs
    await fs.writeFile(
      cfgPath,
      `\uFEFF${JSON.stringify({
        version: 1,
        standalonePort: 8795,
        allowedHosts: ['Bot.Example.com', '*.Internal.Test', 'bot.example.com'],
        mediaRoots: ['  /Volumes/Media  ', '/Volumes/Media', '/opt/assets'],
        acp: {
          bin: '  /opt/custom/agy  ',
          args: ['acp', '--stdio', '--disable-telemetry'],
          maxTurnMs: 0,
        },
      })}`,
      'utf8'
    );
    const loaded = loadRuntimeConfig(tmpDir);
    assert.equal(loaded.exists, true);
    assert.equal(loaded.version, 1);
    assert.equal(loaded.standalonePort, 8795);
    assert.deepEqual(loaded.allowedHosts, ['bot.example.com', '*.internal.test']);
    assert.deepEqual(loaded.mediaRoots, ['/Volumes/Media', '/opt/assets']);
    assert.deepEqual(loaded.acp, {
      bin: '/opt/custom/agy',
      args: ['acp', '--stdio', '--disable-telemetry'],
      maxTurnMs: 0,
    });
    assert.equal(Object.isFrozen(loaded.allowedHosts), true);
    assert.equal(Object.isFrozen(loaded.mediaRoots), true);
    assert.equal(Object.isFrozen(loaded.acp.args), true);

    // Omitted version defaults to 1
    const minimal = parseRuntimeConfig({ allowedHosts: [] });
    assert.equal(minimal.version, 1);
    assert.deepEqual(minimal.allowedHosts, []);

    // Malformed JSON fails closed with config path diagnostic
    await fs.writeFile(cfgPath, '{ "allowedHosts": [ ', 'utf8');
    assert.throws(
      () => loadRuntimeConfig(tmpDir),
      (err) => err?.name === 'RuntimeConfigError' && err?.code === 'ERR_PARSE_RUNTIME_CONFIG' && err.message.includes(cfgPath)
    );

    // Fail-closed schema & type validation cases
    const invalidCases = [
      [[], /root value must be a JSON object/],
      ['not-an-object', /root value must be a JSON object/],
      [{ version: 2 }, /"version" must be integer 1/],
      [{ version: '1' }, /"version" must be integer 1/],
      [{ dataDir: '/tmp/other' }, /unsupported key "dataDir"/],
      [{ cleanOauthEnv: true }, /unsupported key "cleanOauthEnv"/],
      [{ acp: { cleanOauthEnv: true } }, /unsupported key "acp\.cleanOauthEnv"/],
      [{ standalonePort: 0 }, /"standalonePort" must be an integer between 1 and 65535/],
      [{ standalonePort: 65536 }, /"standalonePort" must be an integer between 1 and 65535/],
      [{ standalonePort: '8790' }, /"standalonePort" must be an integer between 1 and 65535/],
      [{ standalonePort: 8790.5 }, /"standalonePort" must be an integer between 1 and 65535/],
      [{ allowedHosts: 'bot.example.com' }, /"allowedHosts" must be an array/],
      [{ allowedHosts: [''] }, /"allowedHosts\[0\]" must be a non-empty string/],
      [{ allowedHosts: [123] }, /"allowedHosts\[0\]" must be a non-empty string/],
      [{ allowedHosts: ['a.com,b.com'] }, /bare host pattern/],
      [{ allowedHosts: ['https://bot.example.com'] }, /bare host pattern/],
      [{ allowedHosts: ['*'] }, /bare host pattern/],
      [{ allowedHosts: ['*.'] }, /bare host pattern/],
      [{ allowedHosts: ['*.example.com:8790'] }, /bare host pattern/],
      [{ allowedHosts: ['*.127.0.0.1'] }, /bare host pattern/],
      [{ allowedHosts: ['bot.example.com:99999'] }, /bare host pattern/],
      [{ allowedHosts: ['user@bot.example.com'] }, /bare host pattern/],
      [{ allowedHosts: ['-bad.example.com'] }, /bare host pattern/],
      [{ allowedHosts: ['bot.example.com\u0000'] }, /control or NUL bytes/],
      [{ mediaRoots: '/Volumes/Media' }, /"mediaRoots" must be an array/],
      [{ mediaRoots: [''] }, /"mediaRoots\[0\]" must be a non-empty string/],
      [{ mediaRoots: [123] }, /"mediaRoots\[0\]" must be a non-empty string/],
      [{ mediaRoots: ['./relative'] }, /absolute directory path/],
      [{ mediaRoots: ['\\\\.\\C:\\shot'] }, /device namespace/],
      [{ mediaRoots: ['/tmp/bad\u0000dir'] }, /NUL bytes/],
      [{ acp: [] }, /"acp" must be a JSON object/],
      [{ acp: { bin: '   ' } }, /"acp\.bin" must be a non-empty string/],
      [{ acp: { bin: '/usr/bin/agy\u0000evil' } }, /control or NUL bytes/],
      [{ acp: { args: '--stdio' } }, /"acp\.args" must be an array of strings/],
      [{ acp: { args: ['acp', 42] } }, /"acp\.args" must be an array of strings/],
      [{ acp: { args: ['acp', '--flag\u0000bad'] } }, /NUL bytes/],
      [{ acp: { maxTurnMs: -1 } }, /"acp\.maxTurnMs" must be an integer/],
      [{ acp: { maxTurnMs: '60000' } }, /"acp\.maxTurnMs" must be an integer/],
      [{ acp: { maxTurnMs: 1e15 } }, /"acp\.maxTurnMs" must be an integer/],
    ];
    for (const [payload, pattern] of invalidCases) {
      assert.throws(() => parseRuntimeConfig(payload, { configPath: cfgPath }), pattern);
    }

    // Unreadable path (directory at runtime-config.json) fails closed
    await fs.rm(cfgPath, { force: true });
    await fs.mkdir(cfgPath);
    assert.throws(
      () => loadRuntimeConfig(tmpDir),
      (err) => err?.name === 'RuntimeConfigError' && err?.code === 'ERR_READ_RUNTIME_CONFIG'
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('engine-acp.mjs resolves runtimeConfig explicitly with env precedence and zero process.env leakage', async () => {
  const tmpDir = await createTempDir('agy-bot-acp-runtime-cfg-');
  const binDir = path.join(tmpDir, 'bin');
  const customExeName = process.platform === 'win32' ? 'custom-agy.cmd' : 'custom-agy';
  const customExePath = path.join(binDir, customExeName);
  const mockScript = path.join(tmpDir, 'mock-acp-echo.mjs');

  await fs.mkdir(binDir, { recursive: true });
  await fs.writeFile(customExePath, '#!/bin/sh\nexit 0\n', 'utf8');
  await fs.writeFile(
    mockScript,
    `let buf = '';
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
process.stdin.on('data', (chunk) => {
  buf += chunk.toString();
  let idx;
  while ((idx = buf.indexOf('\\n')) !== -1) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.method === 'initialize') {
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    } else if (msg.method === 'session/new') {
      send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'sess-rc-1' } });
    } else if (msg.method === 'session/set_model' || msg.method === 'session/set_mode' || msg.method === 'session/cancel') {
      if (msg.id !== undefined) send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      const text = msg.params?.prompt?.[0]?.text || '';
      if (text.includes('STALL')) {
        return;
      }
      const report = JSON.stringify({
        argv: process.argv.slice(2),
        envBin: process.env.AGY_BOT_ACP_BIN ?? null,
        envArgs: process.env.AGY_BOT_ACP_ARGS ?? null,
        envMaxTurnMs: process.env.AGY_BOT_ACP_MAX_TURN_MS ?? null,
      });
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId: 'sess-rc-1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: report } } },
      });
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
    }
  }
});
`,
    'utf8'
  );

  const runtimeConfig = parseRuntimeConfig({
    version: 1,
    acp: {
      bin: process.execPath,
      args: [mockScript, '--from-runtime-config'],
      maxTurnMs: 250,
    },
  });

  const cleanEnv = { PATH: binDir };
  const bareRuntimeCfg = parseRuntimeConfig({ acp: { bin: 'custom-agy', args: ['acp', '--stdio', '--flag'] } });

  try {
    // Bare binary name in runtimeConfig resolves through PATH
    assert.equal(resolveAcpBinary(cleanEnv, process.platform, bareRuntimeCfg), customExePath);
    assert.equal(isAcpAvailable(cleanEnv, bareRuntimeCfg, process.platform), true);

    // Env overrides runtimeConfig for bin, args, and maxTurnMs
    const cmdFromRuntime = resolveAcpCommand(cleanEnv, runtimeConfig, process.platform);
    assert.equal(cmdFromRuntime.file, process.execPath);
    assert.deepEqual(cmdFromRuntime.args, [mockScript, '--from-runtime-config']);
    assert.equal(cmdFromRuntime.maxTurnMs, 250);

    const envOverride = {
      PATH: binDir,
      AGY_BOT_ACP_BIN: customExePath,
      AGY_BOT_ACP_ARGS: '["--from-env"]',
      AGY_BOT_ACP_MAX_TURN_MS: '999',
    };
    const cmdFromEnv = resolveAcpCommand(envOverride, runtimeConfig, process.platform);
    assert.equal(cmdFromEnv.file, customExePath);
    assert.deepEqual(cmdFromEnv.args, ['--from-env']);
    assert.equal(cmdFromEnv.maxTurnMs, 999);

    // Empty/whitespace env vars fall through cleanly to runtimeConfig
    const emptyEnvOverride = {
      PATH: binDir,
      AGY_BOT_ACP_BIN: '   ',
      AGY_BOT_ACP_ARGS: '',
      AGY_BOT_ACP_MAX_TURN_MS: '  ',
    };
    const cmdFromFallback = resolveAcpCommand(emptyEnvOverride, runtimeConfig, process.platform);
    assert.equal(cmdFromFallback.file, process.execPath);
    assert.deepEqual(cmdFromFallback.args, [mockScript, '--from-runtime-config']);
    assert.equal(cmdFromFallback.maxTurnMs, 250);

    // Spawned ACP child receives runtimeConfig args & maxTurnMs WITHOUT mutating/leaking env vars
    const childEnv = { ...process.env };
    delete childEnv.AGY_BOT_ACP_BIN;
    delete childEnv.AGY_BOT_ACP_ARGS;
    delete childEnv.AGY_BOT_ACP_MAX_TURN_MS;

    const client = createAcpClient({ runtimeConfig, env: childEnv });
    try {
      const res = await client.runTurn({
        bot: { id: 'b-rc', model: 'flash' },
        userPrompt: 'HELLO',
        idleTimeoutMs: 2000,
      });
      const parsed = JSON.parse(res.text);
      assert.deepEqual(parsed.argv, ['--from-runtime-config']);
      assert.equal(parsed.envBin, null);
      assert.equal(parsed.envArgs, null);
      assert.equal(parsed.envMaxTurnMs, null);

      // runtimeConfig.acp.maxTurnMs cap (250ms) applies when env/opts don't override
      await assert.rejects(
        () =>
          client.runTurn({
            bot: { id: 'b-rc-stall', model: 'flash' },
            userPrompt: 'STALL',
            idleTimeoutMs: 5000,
          }),
        (err) => err?.name === 'TimeoutError' && /timed out after \d+ms/i.test(err.message)
      );
    } finally {
      await client.close();
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('startServer honors <dataDir>/runtime-config.json precedence, fails closed on bad config, and isolates concurrent instances', async () => {
  const dirA = await createTempDir('agy-bot-srv-rc-a-');
  const dirB = await createTempDir('agy-bot-srv-rc-b-');
  const dirBad = await createTempDir('agy-bot-srv-rc-bad-');
  const dirPort = await createTempDir('agy-bot-srv-rc-port-');

  const fakeAcpBinA = path.join(dirA, 'fake-acp-a.mjs');
  await fs.writeFile(fakeAcpBinA, '// fake acp bin for isolation check\n', 'utf8');

  const prevEnv = {
    AGY_BOT_ALLOWED_HOSTS: process.env.AGY_BOT_ALLOWED_HOSTS,
    AGY_BOT_MEDIA_ROOTS: process.env.AGY_BOT_MEDIA_ROOTS,
    AGY_BOT_STANDALONE_PORT: process.env.AGY_BOT_STANDALONE_PORT,
    ANTIGRAVITY_SIDECAR_WEB_PORT: process.env.ANTIGRAVITY_SIDECAR_WEB_PORT,
    AGY_BOT_ACP_BIN: process.env.AGY_BOT_ACP_BIN,
    AGY_BOT_ACP_ARGS: process.env.AGY_BOT_ACP_ARGS,
    AGY_BOT_ACP_MAX_TURN_MS: process.env.AGY_BOT_ACP_MAX_TURN_MS,
  };

  function requestWithHost(port, hostHeader, urlPath = '/api/health') {
    return new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port,
          path: urlPath,
          method: 'GET',
          headers: { Host: hostHeader },
        },
        (res) => {
          let body = '';
          res.on('data', (c) => {
            body += c;
          });
          res.on('end', () => {
            resolve({ status: res.statusCode, body: body ? JSON.parse(body) : null });
          });
        }
      );
      req.on('error', reject);
      req.end();
    });
  }

  function findFreePort() {
    return new Promise((resolve, reject) => {
      const srv = http.createServer();
      srv.listen(0, '127.0.0.1', () => {
        const { port } = srv.address();
        srv.close((err) => (err ? reject(err) : resolve(port)));
      });
      srv.on('error', reject);
    });
  }

  delete process.env.AGY_BOT_ALLOWED_HOSTS;
  delete process.env.AGY_BOT_MEDIA_ROOTS;
  delete process.env.AGY_BOT_STANDALONE_PORT;
  delete process.env.ANTIGRAVITY_SIDECAR_WEB_PORT;
  delete process.env.AGY_BOT_ACP_BIN;
  delete process.env.AGY_BOT_ACP_ARGS;
  delete process.env.AGY_BOT_ACP_MAX_TURN_MS;

  try {
    // 1. Fail-closed on malformed JSON before creating DB or binding ports
    await fs.writeFile(resolveRuntimeConfigPath(dirBad), '{ invalid json', 'utf8');
    await assert.rejects(
      () => startServer({ port: 0, standalonePort: 0, dataDir: dirBad, mockEngine: true }),
      (err) => err?.name === 'RuntimeConfigError' && err?.code === 'ERR_PARSE_RUNTIME_CONFIG'
    );
    await assert.rejects(() => fs.access(path.join(dirBad, 'agy-bot.db')));

    // 2. Concurrent multi-instance isolation: dirA has runtime-config.json, dirB has none
    await fs.writeFile(
      resolveRuntimeConfigPath(dirA),
      JSON.stringify({
        version: 1,
        allowedHosts: ['alpha.example.com'],
        acp: { bin: fakeAcpBinA, args: ['--alpha'] },
      }),
      'utf8'
    );

    const srvA = await startServer({ port: 0, standalonePort: 0, dataDir: dirA, mockEngine: true });
    const srvB = await startServer({ port: 0, standalonePort: 0, dataDir: dirB, mockEngine: true });
    try {
      // process.env must never be mutated by startServer
      assert.equal(process.env.AGY_BOT_ALLOWED_HOSTS, undefined);
      assert.equal(process.env.AGY_BOT_ACP_BIN, undefined);
      assert.equal(process.env.AGY_BOT_ACP_ARGS, undefined);

      // srvA accepts alpha.example.com and reports its own acpBin
      const okA = await requestWithHost(srvA.port, 'alpha.example.com');
      assert.equal(okA.status, 200);
      const localHealthA = await requestWithHost(srvA.port, `127.0.0.1:${srvA.port}`);
      assert.equal(localHealthA.status, 200);
      assert.equal(localHealthA.body.acpBin, fakeAcpBinA);
      assert.equal(localHealthA.body.acpAvailable, true);

      // srvB rejects alpha.example.com and does NOT inherit srvA's acpBin
      const blockedB = await requestWithHost(srvB.port, 'alpha.example.com');
      assert.equal(blockedB.status, 403);
      const localHealthB = await requestWithHost(srvB.port, `127.0.0.1:${srvB.port}`);
      assert.equal(localHealthB.status, 200);
      assert.notEqual(localHealthB.body.acpBin, fakeAcpBinA);

      // Closing srvB must not affect srvA
      await srvB.close();
      const stillOkA = await requestWithHost(srvA.port, 'alpha.example.com');
      assert.equal(stillOkA.status, 200);
    } finally {
      await srvB.close();
      await srvA.close();
    }

    // 3. Precedence for allowedHosts: opts > env > runtime-config.json
    process.env.AGY_BOT_ALLOWED_HOSTS = 'env.example.com';
    const srvEnvHosts = await startServer({ port: 0, standalonePort: 0, dataDir: dirA, mockEngine: true });
    try {
      assert.equal((await requestWithHost(srvEnvHosts.port, 'env.example.com')).status, 200);
      assert.equal((await requestWithHost(srvEnvHosts.port, 'alpha.example.com')).status, 403);
    } finally {
      await srvEnvHosts.close();
    }

    const srvOptsHosts = await startServer({
      port: 0,
      standalonePort: 0,
      dataDir: dirA,
      allowedHosts: ['opts.example.com'],
      mockEngine: true,
    });
    try {
      assert.equal((await requestWithHost(srvOptsHosts.port, 'opts.example.com')).status, 200);
      assert.equal((await requestWithHost(srvOptsHosts.port, 'env.example.com')).status, 403);
      assert.equal((await requestWithHost(srvOptsHosts.port, 'alpha.example.com')).status, 403);
    } finally {
      await srvOptsHosts.close();
    }
    delete process.env.AGY_BOT_ALLOWED_HOSTS;

    // 4. Precedence for standalonePort: opts > AGY_BOT_STANDALONE_PORT > runtime-config.json
    const cfgPort = await findFreePort();
    const envPort = await findFreePort();
    const sidecarPort = await findFreePort();
    await fs.writeFile(
      resolveRuntimeConfigPath(dirPort),
      JSON.stringify({ version: 1, standalonePort: cfgPort }),
      'utf8'
    );

    // Standalone mode uses runtime-config.json standalonePort
    const srvCfgPort = await startServer({ dataDir: dirPort, mockEngine: true });
    try {
      assert.equal(srvCfgPort.port, cfgPort);
      assert.equal(srvCfgPort.standalonePort, null);
    } finally {
      await srvCfgPort.close();
    }

    // AGY_BOT_STANDALONE_PORT overrides runtime-config.json standalonePort
    process.env.AGY_BOT_STANDALONE_PORT = String(envPort);
    const srvEnvPort = await startServer({ dataDir: dirPort, mockEngine: true });
    try {
      assert.equal(srvEnvPort.port, envPort);
    } finally {
      await srvEnvPort.close();
    }
    delete process.env.AGY_BOT_STANDALONE_PORT;

    // IDE sidecar mode uses runtime-config.json standalonePort as secondary listener
    process.env.ANTIGRAVITY_SIDECAR_WEB_PORT = String(sidecarPort);
    const srvSidecarCfgPort = await startServer({ dataDir: dirPort, mockEngine: true });
    try {
      assert.equal(srvSidecarCfgPort.port, sidecarPort);
      assert.equal(srvSidecarCfgPort.standalonePort, cfgPort);
    } finally {
      await srvSidecarCfgPort.close();
    }

    // And opts.standalonePort overrides runtime-config.json in sidecar mode
    const srvSidecarOptsPort = await startServer({
      dataDir: dirPort,
      standalonePort: 0,
      mockEngine: true,
    });
    try {
      assert.equal(srvSidecarOptsPort.port, sidecarPort);
      assert.equal(srvSidecarOptsPort.standalonePort, null);
    } finally {
      await srvSidecarOptsPort.close();
    }
    delete process.env.ANTIGRAVITY_SIDECAR_WEB_PORT;

    // 5. Precedence for mediaRoots: opts > AGY_BOT_MEDIA_ROOTS > runtime-config.json (without mutating process.env)
    const mediaCfgRoot = await createTempDir('agy-bot-rc-media-cfg-');
    const mediaEnvRoot = await createTempDir('agy-bot-rc-media-env-');
    const mediaOptsRoot = await createTempDir('agy-bot-rc-media-opts-');
    const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const cfgImg = path.join(mediaCfgRoot, 'cfg.png');
    const envImg = path.join(mediaEnvRoot, 'env.png');
    const optsImg = path.join(mediaOptsRoot, 'opts.png');
    await fs.writeFile(cfgImg, pngBytes);
    await fs.writeFile(envImg, pngBytes);
    await fs.writeFile(optsImg, pngBytes);

    try {
      await fs.writeFile(
        resolveRuntimeConfigPath(dirPort),
        JSON.stringify({ version: 1, mediaRoots: [mediaCfgRoot] }),
        'utf8'
      );

      // runtime-config.json mediaRoots authorizes cfgImg when env/opts are unset
      const srvMediaCfg = await startServer({
        port: 0,
        standalonePort: 0,
        dataDir: dirPort,
        includeDefaultMediaRoots: false,
        mockEngine: true,
      });
      try {
        assert.equal(process.env.AGY_BOT_MEDIA_ROOTS, undefined);
        assert.equal((await fetch(`${srvMediaCfg.url}api/media?path=${encodeURIComponent(cfgImg)}`)).status, 200);
        assert.equal((await fetch(`${srvMediaCfg.url}api/media?path=${encodeURIComponent(envImg)}`)).status, 403);
      } finally {
        await srvMediaCfg.close();
      }

      // AGY_BOT_MEDIA_ROOTS overrides runtime-config.json mediaRoots
      process.env.AGY_BOT_MEDIA_ROOTS = mediaEnvRoot;
      const srvMediaEnv = await startServer({
        port: 0,
        standalonePort: 0,
        dataDir: dirPort,
        includeDefaultMediaRoots: false,
        mockEngine: true,
      });
      try {
        assert.equal((await fetch(`${srvMediaEnv.url}api/media?path=${encodeURIComponent(envImg)}`)).status, 200);
        assert.equal((await fetch(`${srvMediaEnv.url}api/media?path=${encodeURIComponent(cfgImg)}`)).status, 403);
      } finally {
        await srvMediaEnv.close();
      }

      // opts.mediaRoots overrides both env and runtime-config.json
      const srvMediaOpts = await startServer({
        port: 0,
        standalonePort: 0,
        dataDir: dirPort,
        mediaRoots: [mediaOptsRoot],
        includeDefaultMediaRoots: false,
        mockEngine: true,
      });
      try {
        assert.equal((await fetch(`${srvMediaOpts.url}api/media?path=${encodeURIComponent(optsImg)}`)).status, 200);
        assert.equal((await fetch(`${srvMediaOpts.url}api/media?path=${encodeURIComponent(envImg)}`)).status, 403);
        assert.equal((await fetch(`${srvMediaOpts.url}api/media?path=${encodeURIComponent(cfgImg)}`)).status, 403);
      } finally {
        await srvMediaOpts.close();
      }
      // Passing an already-parsed loadRuntimeConfig() object directly to startServer({ runtimeConfig }) succeeds cleanly
      delete process.env.AGY_BOT_MEDIA_ROOTS;
      const preloadedCfg = loadRuntimeConfig(dirPort);
      const srvPreloaded = await startServer({
        port: 0,
        standalonePort: 0,
        dataDir: dirB,
        runtimeConfig: preloadedCfg,
        includeDefaultMediaRoots: false,
        mockEngine: true,
      });
      try {
        assert.equal((await fetch(`${srvPreloaded.url}api/media?path=${encodeURIComponent(cfgImg)}`)).status, 200);
      } finally {
        await srvPreloaded.close();
      }

      // Empty/whitespace env vars fall through to runtime-config.json for mediaRoots, allowedHosts, and standalonePort
      process.env.AGY_BOT_MEDIA_ROOTS = '   ';
      const srvMediaEmptyEnv = await startServer({
        port: 0,
        standalonePort: 0,
        dataDir: dirPort,
        includeDefaultMediaRoots: false,
        mockEngine: true,
      });
      try {
        assert.equal((await fetch(`${srvMediaEmptyEnv.url}api/media?path=${encodeURIComponent(cfgImg)}`)).status, 200);
      } finally {
        await srvMediaEmptyEnv.close();
      }
      delete process.env.AGY_BOT_MEDIA_ROOTS;
    } finally {
      await fs.rm(mediaCfgRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      await fs.rm(mediaEnvRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      await fs.rm(mediaOptsRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  } finally {
    for (const [key, val] of Object.entries(prevEnv)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
    await fs.rm(dirA, { recursive: true, force: true });
    await fs.rm(dirB, { recursive: true, force: true });
    await fs.rm(dirBad, { recursive: true, force: true });
    await fs.rm(dirPort, { recursive: true, force: true });
  }
});

test('PATCH /api/bots/:id preserves warm ACP agyConversationId on same-engine model switches and resets on engine/role/tone/sandbox changes', async () => {
  const dir = await createTempDir('agy-bot-patch-model-');
  const srv = await startServer({ port: 0, standalonePort: 0, dataDir: dir, mockEngine: true });
  try {
    const createRes = await fetch(`${srv.url}api/bots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Switcher', role: 'Analyst', engine: 'acp', model: 'gemini-4-neon-high' }),
    });
    assert.equal(createRes.status, 201);
    const botId = (await createRes.json()).entity.id;
    srv.db.updateBot(botId, { agyConversationId: 'warm-conv-1' });

    // 1. Same-engine ACP model-only switch preserves agyConversationId (sessionReset: false)
    const r1 = await fetch(`${srv.url}api/bots/${encodeURIComponent(botId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'claude-sonnet-5-5-high' }),
    });
    assert.equal(r1.status, 200);
    const d1 = await r1.json();
    assert.equal(d1.sessionReset, false);
    assert.equal(d1.entity.agyConversationId, 'warm-conv-1');
    assert.equal(d1.entity.model, 'claude-sonnet-5-5-high');

    // 2. Explicit same-engine alias ('antigravity' -> 'acp') + model change also preserves warm session
    const r2 = await fetch(`${srv.url}api/bots/${encodeURIComponent(botId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ engine: 'antigravity', model: 'gemini-4-hydrogen-high' }),
    });
    assert.equal(r2.status, 200);
    const d2 = await r2.json();
    assert.equal(d2.sessionReset, false);
    assert.equal(d2.entity.agyConversationId, 'warm-conv-1');

    // 3. Model + tone change resets session
    const r3 = await fetch(`${srv.url}api/bots/${encodeURIComponent(botId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gemini-4-neon-high', tone: 'Be terse.' }),
    });
    assert.equal(r3.status, 200);
    const d3 = await r3.json();
    assert.equal(d3.sessionReset, true);
    assert.equal(d3.entity.agyConversationId, null);

    // 4. Role, sandbox, and engine changes still reset bound session
    for (const patchBody of [
      { role: 'Principal Reviewer' },
      { sandbox: true },
      { engine: 'local', model: 'qwen3-coder-next' },
    ]) {
      srv.db.updateBot(botId, { engine: 'acp', agyConversationId: 'warm-conv-2', sandbox: 0 });
      const res = await fetch(`${srv.url}api/bots/${encodeURIComponent(botId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patchBody),
      });
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.sessionReset, true, `Expected sessionReset=true for ${JSON.stringify(patchBody)}`);
      assert.equal(data.entity.agyConversationId, null);
    }

    // 5. Local-to-local model switch with stale agyConversationId still resets
    srv.db.updateBot(botId, { engine: 'local', model: 'qwen3-coder-next', agyConversationId: 'stale-conv' });
    const rLocal = await fetch(`${srv.url}api/bots/${encodeURIComponent(botId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'llama-4-local' }),
    });
    assert.equal(rLocal.status, 200);
    const dLocal = await rLocal.json();
    assert.equal(dLocal.sessionReset, true);
    assert.equal(dLocal.entity.agyConversationId, null);
  } finally {
    await srv.close();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('engine-acp.mjs switches models in-place on warm sessions via session/set_model and falls back to fresh session rebuild on set_model error', async () => {
  const dir = await createTempDir('agy-bot-acp-set-model-');
  const scriptPath = path.join(dir, 'mock-acp-set-model.mjs');
  const logPath = path.join(dir, 'rpc-log.jsonl');
  await fs.writeFile(
    scriptPath,
    `
import fs from 'node:fs';
import readline from 'node:readline';

const logFile = ${JSON.stringify(logPath)};
let sessionSeq = 0;
const sessionModels = new Map();

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + '\\n');
}

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  fs.appendFileSync(logFile, JSON.stringify({ method: msg.method, params: msg.params }) + '\\n');

  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
    return;
  }
  if (msg.method === 'session/new') {
    sessionSeq += 1;
    const sid = 'sess-' + sessionSeq;
    sessionModels.set(sid, 'model-default');
    send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        sessionId: sid,
        models: { currentModelId: 'model-default', availableModels: [] },
        modes: { currentModeId: 'auto' },
      },
    });
    return;
  }
  if (msg.method === 'session/set_model') {
    const { sessionId, modelId } = msg.params || {};
    // Simulate warm-session state mismatch error ONLY on sess-1 when switching to model-rebuild
    if (sessionId === 'sess-1' && modelId === 'model-rebuild') {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'Cannot switch to model-rebuild on warm session' } });
      return;
    }
    // Simulate permanently unsupported model on any session
    if (modelId === 'model-unsupported-everywhere') {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32602, message: 'Unsupported model everywhere' } });
      return;
    }
    sessionModels.set(sessionId, modelId);
    send({ jsonrpc: '2.0', id: msg.id, result: {} });
    return;
  }
  if (msg.method === 'session/set_mode') {
    send({ jsonrpc: '2.0', id: msg.id, result: {} });
    return;
  }
  if (msg.method === 'session/prompt') {
    const sid = msg.params?.sessionId;
    const activeModel = sessionModels.get(sid) || 'unknown';
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: sid,
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: sid + ':' + activeModel } },
      },
    });
    send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
  }
});
`,
    'utf8'
  );

  const client = createAcpClient({
    bin: process.execPath,
    args: [scriptPath],
    env: process.env,
  });

  try {
    // 1. Initial turn creates sess-1 and sets model-a
    const t1 = await client.runTurn({
      bot: { id: 'b1', model: 'model-a', agyConversationId: null },
      systemPrompt: 'sys',
      history: [],
      userPrompt: 'hello 1',
      cwd: dir,
    });
    assert.equal(t1.conversationId, 'sess-1');
    assert.equal(t1.text, 'sess-1:model-a');

    // 2. Same-engine model switch to model-b reuses warm sess-1 via in-place session/set_model (zero session/new!)
    const t2 = await client.runTurn({
      bot: { id: 'b1', model: 'model-b', agyConversationId: 'sess-1' },
      systemPrompt: 'sys',
      history: [{ role: 'user', content: 'hello 1' }, { role: 'bot', content: t1.text }],
      userPrompt: 'hello 2',
      cwd: dir,
    });
    assert.equal(t2.conversationId, 'sess-1');
    assert.equal(t2.text, 'sess-1:model-b');
    assert.equal(t2.model, 'model-b');

    // 3. Warm session set_model failure triggers poison + fresh session/new (sess-2) rebuild with recovery prompt
    const t3 = await client.runTurn({
      bot: { id: 'b1', model: 'model-rebuild', agyConversationId: 'sess-1' },
      systemPrompt: 'sys',
      history: [{ role: 'user', content: 'remember-42' }],
      userPrompt: 'hello 3',
      cwd: dir,
    });
    assert.equal(t3.conversationId, 'sess-2');
    assert.equal(t3.text, 'sess-2:model-rebuild');
    assert.equal(t3.model, 'model-rebuild');

    // 4. Permanently unsupported model on warm sess-2 tries rebuild (sess-3), logs warning, and does not falsely claim unsupported model
    const t4 = await client.runTurn({
      bot: { id: 'b1', model: 'model-unsupported-everywhere', agyConversationId: 'sess-2' },
      systemPrompt: 'sys',
      history: [],
      userPrompt: 'hello 4',
      cwd: dir,
    });
    assert.equal(t4.conversationId, 'sess-3');
    assert.equal(t4.text, 'sess-3:model-default');
    assert.equal(t4.model, 'model-default');

    // 5. Subsequent turn with the same permanently rejected model reuses sess-3 without infinite rebuild loop
    const t5 = await client.runTurn({
      bot: { id: 'b1', model: 'model-unsupported-everywhere', agyConversationId: 'sess-3' },
      systemPrompt: 'sys',
      history: [],
      userPrompt: 'hello 5',
      cwd: dir,
    });
    assert.equal(t5.conversationId, 'sess-3');
    assert.equal(t5.text, 'sess-3:model-default');

    // 6. Switching to a valid model clears failedModel and succeeds in-place on sess-3
    const t6 = await client.runTurn({
      bot: { id: 'b1', model: 'model-a', agyConversationId: 'sess-3' },
      systemPrompt: 'sys',
      history: [],
      userPrompt: 'hello 6',
      cwd: dir,
    });
    assert.equal(t6.conversationId, 'sess-3');
    assert.equal(t6.text, 'sess-3:model-a');
    assert.equal(t6.model, 'model-a');

    // Verify RPC call sequence: exactly 3 session/new calls (sess-1, rebuild sess-2, rebuild sess-3), ZERO session/resume on poisoned rebuilds
    const rpcLines = (await fs.readFile(logPath, 'utf8')).trim().split(/\r?\n/).map((l) => JSON.parse(l));
    const newCalls = rpcLines.filter((r) => r.method === 'session/new');
    assert.equal(newCalls.length, 3);
    assert.match(newCalls[1].params?._meta?.antigravity?.systemPrompt?.append || '', /remember-42/);
    assert.equal(rpcLines.filter((r) => r.method === 'session/resume').length, 0);

    // 7. Older ACP backend returning -32601 (Method not found) for session/set_model must NEVER rebuild warm sessions
    const legacyScript = path.join(dir, 'mock-acp-no-set-model.mjs');
    const legacyLog = path.join(dir, 'legacy-rpc.jsonl');
    await fs.writeFile(
      legacyScript,
      `
import fs from 'node:fs';
import readline from 'node:readline';
const logFile = ${JSON.stringify(legacyLog)};
let seq = 0;
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\\n'); }
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  fs.appendFileSync(logFile, msg.method + '\\n');
  if (msg.method === 'initialize') return send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
  if (msg.method === 'session/new') {
    seq += 1;
    return send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'legacy-' + seq } });
  }
  if (msg.method === 'session/set_model') {
    return send({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } });
  }
  if (msg.method === 'session/set_mode') return send({ jsonrpc: '2.0', id: msg.id, result: {} });
  if (msg.method === 'session/prompt') {
    const sid = msg.params?.sessionId;
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok:' + sid } } } });
    return send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
  }
});
`,
      'utf8'
    );
    const legacyClient = createAcpClient({ bin: process.execPath, args: [legacyScript], env: process.env });
    try {
      const l1 = await legacyClient.runTurn({ bot: { id: 'legacy', model: 'model-a' }, userPrompt: 'u1', cwd: dir });
      const l2 = await legacyClient.runTurn({ bot: { id: 'legacy', model: 'model-b', agyConversationId: l1.conversationId }, userPrompt: 'u2', cwd: dir });
      assert.equal(l1.conversationId, 'legacy-1');
      assert.equal(l2.conversationId, 'legacy-1');
      const methods = (await fs.readFile(legacyLog, 'utf8')).trim().split(/\r?\n/);
      assert.equal(methods.filter((m) => m === 'session/new').length, 1);
      assert.equal(methods.filter((m) => m === 'session/set_model').length, 1);
    } finally {
      await legacyClient.close();
    }
  } finally {
    await client.close();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('engine-acp.mjs enforces bounded warm-session LRU + idle TTL without evicting active sessions and rehydrates cleanly', async () => {
  // 1. Env/option parsing and clamping
  assert.deepEqual(resolveAcpWarmPoolConfig({}, {}), { maxWarmSessions: 6, sessionIdleTtlMs: 30 * 60 * 1000 });
  assert.deepEqual(
    resolveAcpWarmPoolConfig({}, { AGY_BOT_ACP_MAX_WARM_SESSIONS: '0', AGY_BOT_ACP_SESSION_IDLE_TTL_MS: '0' }),
    { maxWarmSessions: 0, sessionIdleTtlMs: 0 }
  );
  assert.deepEqual(
    resolveAcpWarmPoolConfig({}, { AGY_BOT_ACP_MAX_WARM_SESSIONS: '-5', AGY_BOT_ACP_SESSION_IDLE_TTL_MS: 'NaN' }),
    { maxWarmSessions: 6, sessionIdleTtlMs: 30 * 60 * 1000 }
  );
  assert.deepEqual(
    resolveAcpWarmPoolConfig({}, { AGY_BOT_ACP_MAX_WARM_SESSIONS: '0.5', AGY_BOT_ACP_SESSION_IDLE_TTL_MS: '0.5' }),
    { maxWarmSessions: 1, sessionIdleTtlMs: 1 }
  );
  assert.deepEqual(
    resolveAcpWarmPoolConfig(
      { maxWarmSessions: 999, sessionIdleTtlMs: 9_999_999_999 },
      { AGY_BOT_ACP_MAX_WARM_SESSIONS: '2' }
    ),
    { maxWarmSessions: 128, sessionIdleTtlMs: 2_147_400_000 }
  );

  // 2. Live LRU + active-session protection + idle TTL + transparent rehydration via session/resume
  const dir = await createTempDir('agy-bot-warm-pool-');
  const scriptPath = path.join(dir, 'mock-acp-pool.mjs');
  const logPath = path.join(dir, 'pool-rpc.jsonl');
  await fs.writeFile(
    scriptPath,
    `
import fs from 'node:fs';
import readline from 'node:readline';

const logFile = ${JSON.stringify(logPath)};
let seq = 0;
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\\n'); }

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  fs.appendFileSync(logFile, JSON.stringify({ method: msg.method, sid: msg.params?.sessionId || null }) + '\\n');
  if (msg.method === 'initialize') return send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
  if (msg.method === 'session/new') {
    seq += 1;
    return send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'pool-' + seq } });
  }
  if (msg.method === 'session/resume') {
    return send({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
  if (msg.method === 'session/set_model') {
    const delayMs = msg.params?.modelId === 'slow-prep-model' ? 140 : 0;
    if (delayMs > 0) {
      return setTimeout(() => send({ jsonrpc: '2.0', id: msg.id, result: {} }), delayMs);
    }
    return send({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
  if (msg.method === 'session/set_mode') {
    return send({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
  if (msg.method === 'session/prompt') {
    const sid = msg.params?.sessionId;
    const text = msg.params?.prompt?.[0]?.text || '';
    const delayMs = text === 'SLOW_TURN' ? 180 : 5;
    setTimeout(() => {
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok:' + sid } } },
      });
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
    }, delayMs);
  }
});
`,
    'utf8'
  );

  let fakeNow = 10_000;
  const evictions = [];
  const client = createAcpClient({
    bin: process.execPath,
    args: [scriptPath],
    env: process.env,
    maxWarmSessions: 2,
    sessionIdleTtlMs: 1000,
    nowFn: () => fakeNow,
    onSessionEvict: (ev) => evictions.push(ev),
  });

  try {
    const a1 = await client.runTurn({ bot: { id: 'botA', model: 'flash' }, userPrompt: 'a1', cwd: dir });
    fakeNow += 10;
    const b1 = await client.runTurn({ bot: { id: 'botB', model: 'flash' }, userPrompt: 'b1', cwd: dir });
    assert.equal(a1.conversationId, 'pool-1');
    assert.equal(b1.conversationId, 'pool-2');
    assert.equal(client.getConnectionState().loadedSessionsCount, 2);

    // Touch botA (pool-1) so pool-2 becomes LRU
    fakeNow += 10;
    await client.runTurn({ bot: { id: 'botA', model: 'flash', agyConversationId: 'pool-1' }, userPrompt: 'a2', cwd: dir });

    // Loading botC (pool-3) must evict LRU pool-2 (not pool-1)
    fakeNow += 10;
    const c1 = await client.runTurn({ bot: { id: 'botC', model: 'flash' }, userPrompt: 'c1', cwd: dir });
    assert.equal(c1.conversationId, 'pool-3');
    assert.equal(client.getConnectionState().loadedSessionsCount, 2);
    assert.equal(client.getConnectionState().evictedLruCount, 1);
    assert.deepEqual(evictions[0], { sessionId: 'pool-2', reason: 'lru' });

    // Active-session protection: while pool-1 is running SLOW_TURN, loading pool-4 must evict idle pool-3, NOT busy pool-1
    fakeNow += 10;
    const slowPromise = client.runTurn({
      bot: { id: 'botA', model: 'flash', agyConversationId: 'pool-1' },
      userPrompt: 'SLOW_TURN',
      cwd: dir,
    });
    await new Promise((r) => setTimeout(r, 35));
    fakeNow += 10;
    const d1 = await client.runTurn({ bot: { id: 'botD', model: 'flash' }, userPrompt: 'd1', cwd: dir });
    await slowPromise;
    assert.equal(d1.conversationId, 'pool-4');
    assert.deepEqual(evictions[1], { sessionId: 'pool-3', reason: 'lru' });

    // Preparing-window protection: while pool-1 is awaiting slow session/set_model inside prepareSession,
    // concurrent pool-5 load must evict idle pool-4 and NEVER evict preparing pool-1
    fakeNow += 10;
    const prepSlowPromise = client.runTurn({
      bot: { id: 'botA', model: 'slow-prep-model', agyConversationId: 'pool-1' },
      userPrompt: 'after-slow-prep',
      cwd: dir,
    });
    await new Promise((r) => setTimeout(r, 35));
    fakeNow += 10;
    const e1 = await client.runTurn({ bot: { id: 'botE', model: 'flash' }, userPrompt: 'e1', cwd: dir });
    await prepSlowPromise;
    assert.equal(e1.conversationId, 'pool-5');
    assert.deepEqual(evictions[2], { sessionId: 'pool-4', reason: 'lru' });
    assert.equal(client.getConnectionState().loadedSessionsCount, 2);

    // Idle TTL eviction: advancing fake clock past 1000ms evicts both idle sessions cleanly
    fakeNow += 1500;
    const idleCount = client.evictIdleSessions();
    assert.equal(idleCount, 2);
    assert.equal(client.getConnectionState().loadedSessionsCount, 0);
    assert.equal(client.getConnectionState().evictedIdleCount, 2);

    // Next turn on evicted pool-2 rehydrates transparently via session/resume
    const b2 = await client.runTurn({ bot: { id: 'botB', model: 'flash', agyConversationId: 'pool-2' }, userPrompt: 'b2', cwd: dir });
    assert.equal(b2.conversationId, 'pool-2');
    const rpcLog = (await fs.readFile(logPath, 'utf8')).trim().split(/\r?\n/).map((l) => JSON.parse(l));
    assert.ok(rpcLog.some((r) => r.method === 'session/resume' && r.sid === 'pool-2'));
  } finally {
    await client.close();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('group_bot_sessions migrates last_synced_seq and orchestrator sends incremental group context deltas on warm ACP sessions', async () => {
  const dir = await createTempDir('agy-bot-group-delta-');
  // 1. Verify additive migration on a legacy DB lacking group_bot_sessions.last_synced_seq
  const legacyDbFile = path.join(dir, 'agy-bot.db');
  const raw = new DatabaseSync(legacyDbFile);
  raw.exec(`
    CREATE TABLE group_bot_sessions (
      group_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      bot_id TEXT NOT NULL,
      agy_conversation_id TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (group_id, session_id, bot_id)
    );
  `);
  raw.close();

  const db = createDatabase(dir);
  const sseEvents = [];
  const sseHub = { broadcast: (event, data) => sseEvents.push({ event, data }) };
  const mockAcpBin = path.join(dir, 'mock-acp-delta.mjs');
  const promptLog = path.join(dir, 'delta-prompts.jsonl');
  const prevBin = process.env.AGY_BOT_ACP_BIN;
  const prevArgs = process.env.AGY_BOT_ACP_ARGS;
  let orch = null;
  try {
    const botA = db.createBot({ id: 'spec_a', name: 'Alpha', role: 'Backend', engine: 'acp', model: 'flash', keywords: 'backend,api' });
    const botB = db.createBot({ id: 'spec_b', name: 'Beta', role: 'Frontend', engine: 'acp', model: 'flash', keywords: 'ui,css' });
    const grp = db.createGroup({ id: 'grp_delta', name: 'Delta Squad', role: 'Engineering', members: ['chief', botA.id, botB.id] });

    // Verify DB watermark invariants: same conv preserves/advances, changed conv resets to 0, mismatched conv advance ignored
    db.setGroupBotConversationId(grp.id, botA.id, 'conv-old', { lastSyncedSeq: 5 });
    assert.deepEqual(db.getGroupBotSession(grp.id, botA.id), { agyConversationId: 'conv-old', lastSyncedSeq: 5 });
    assert.equal(db.advanceGroupBotSyncedSeq(grp.id, botA.id, 'conv-wrong', 9), false);
    assert.equal(db.getGroupBotSession(grp.id, botA.id).lastSyncedSeq, 5);
    assert.equal(db.advanceGroupBotSyncedSeq(grp.id, botA.id, 'conv-old', 8), true);
    assert.equal(db.getGroupBotSession(grp.id, botA.id).lastSyncedSeq, 8);
    db.setGroupBotConversationId(grp.id, botA.id, 'conv-new');
    assert.deepEqual(db.getGroupBotSession(grp.id, botA.id), { agyConversationId: 'conv-new', lastSyncedSeq: 0 });
    db.clearGroupBotSessions(grp.id);

    // 2. End-to-end orchestrator + engine-acp incremental delta sync verification
    await fs.writeFile(
      mockAcpBin,
      `
import fs from 'node:fs';
import readline from 'node:readline';
const logFile = ${JSON.stringify(promptLog)};
let seq = 0;
let turns = 0;
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
  if (msg.method === 'session/new') {
    seq += 1;
    return send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: 'grp-conv-' + seq } });
  }
  if (msg.method === 'session/resume' || msg.method === 'session/set_model' || msg.method === 'session/set_mode') {
    return send({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
  if (msg.method === 'session/prompt') {
    turns += 1;
    const sid = msg.params?.sessionId;
    const promptText = msg.params?.prompt?.[0]?.text || '';
    fs.appendFileSync(logFile, JSON.stringify({ sid, promptText }) + '\\n');
    const isChiefRouter = promptText.includes('[Group Routing Context') || promptText.includes('[群聊调度上下文');
    const isBeta = promptText.includes('Your role: Beta') || promptText.includes('你的身份：Beta');
    const reply = isChiefRouter
      ? '<<<ACTION:GROUP_DELEGATE {"tasks":[{"botId":"${botB.id}","brief":"Handle UI"}]}>>>'
      : 'Reply from ' + (isBeta ? 'Beta' : 'Alpha') + ' (' + turns + ')';
    const delayMs = promptText.includes('SLOW_ALPHA_QUEUE_TEST') ? 120 : 0;
    const finish = () => {
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: reply } } },
      });
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
    };
    if (delayMs > 0) return setTimeout(finish, delayMs);
    return finish();
  }
});
`,
      'utf8'
    );

    await closeAcpClient();
    process.env.AGY_BOT_ACP_BIN = process.execPath;
    process.env.AGY_BOT_ACP_ARGS = JSON.stringify([mockAcpBin]);

    orch = createOrchestrator({
      db,
      dataDir: dir,
      sseHub,
      mockEngine: false,
    });

    const waitForRunDone = async (runId) => {
      for (let i = 0; i < 150; i += 1) {
        if (sseEvents.some((e) => e.event === 'run_status' && e.data?.runId === runId && e.data?.status === 'done')) {
          return;
        }
        await new Promise((r) => setTimeout(r, 15));
      }
      throw new Error(`Timed out waiting for run ${runId}`);
    };

    // Turn 1: @Alpha cold start -> saves (conv, lastSyncedSeq >= Alpha reply seq)
    const r1 = orch.handleUserMessage(grp.id, '@Alpha first backend task', { lang: 'en' });
    await waitForRunDone(r1.runId);
    const alphaState1 = db.getGroupBotSession(grp.id, botA.id);
    assert.ok(alphaState1?.agyConversationId);
    assert.ok(alphaState1.lastSyncedSeq > 0);

    // Turn 2: @Alpha again with NO intervening messages -> warm delta omits redundant history block completely!
    const r2 = orch.handleUserMessage(grp.id, '@Alpha second backend task', { lang: 'en' });
    await waitForRunDone(r2.runId);

    // Turn 3: Chief routes (no @mention) -> delegates to Beta; Chief advances watermark to Turn 3 user msg (NOT past Beta reply)
    const r3 = orch.handleUserMessage(grp.id, 'Please polish the CSS layout', { lang: 'en' });
    await waitForRunDone(r3.runId);

    // Turn 4: @Alpha returns -> must receive ONLY the delta since Turn 2 (Turn 3 user msg + Beta reply), NOT Turn 1 or Turn 2!
    const r4 = orch.handleUserMessage(grp.id, '@Alpha review Beta work', { lang: 'en' });
    await waitForRunDone(r4.runId);

    // Turn 5: Chief routes again -> must see Beta's Turn 3 reply & Alpha's Turn 4 reply as delta (not Turn 1)
    const r5 = orch.handleUserMessage(grp.id, 'Next UI tweak', { lang: 'en' });
    await waitForRunDone(r5.runId);

    const calls = (await fs.readFile(promptLog, 'utf8')).trim().split(/\r?\n/).map((l) => JSON.parse(l));
    // calls[0]=Alpha T1, calls[1]=Alpha T2, calls[2]=Chief T3, calls[3]=Beta T3, calls[4]=Alpha T4, calls[5]=Chief T5, calls[6]=Beta T5
    assert.equal(calls[1].sid, alphaState1.agyConversationId);
    assert.equal(calls[1].promptText.includes('first backend task'), false, 'Turn 2 warm Alpha must not re-inject synced Turn 1');
    assert.equal(calls[1].promptText.includes('[New Group Messages Since Last Turn]'), false);
    assert.equal(calls[1].promptText.includes('[Recent Group Messages]'), false);

    assert.equal(calls[3].promptText.includes('first backend task'), true, 'Cold Beta must receive full recent group history');

    assert.equal(calls[4].promptText.includes('[New Group Messages Since Last Turn]'), true);
    assert.equal(calls[4].promptText.includes('Reply from Beta'), true, 'Warm Alpha must receive Beta delta reply');
    assert.equal(calls[4].promptText.includes('first backend task'), false, 'Warm Alpha must NOT re-inject old Turn 1');
    assert.equal(calls[4].promptText.includes('second backend task'), false, 'Warm Alpha must NOT re-inject old Turn 2');

    assert.equal(calls[5].promptText.includes('[New Group Messages Since Last Turn]'), true);
    assert.equal(calls[5].promptText.includes('Reply from Beta'), true, 'Warm Chief must see delegated Beta reply as delta');
    assert.equal(calls[5].promptText.includes('first backend task'), false, 'Warm Chief must NOT re-inject old Turn 1');

    // Turn 6+7 (Queued user message gap protection):
    // Start slow @Alpha turn, immediately queue @Beta turn while Alpha is running.
    // Alpha's reply gets a seq AFTER queued Beta user message, so Alpha's contiguous watermark must NOT skip queued Beta msg!
    const r6 = orch.handleUserMessage(grp.id, '@Alpha SLOW_ALPHA_QUEUE_TEST', { lang: 'en' });
    const r7 = orch.handleUserMessage(grp.id, '@Beta QUEUED_GAP_SECRET_99', { lang: 'en' });
    await waitForRunDone(r6.runId);
    await waitForRunDone(r7.runId);
    const r8 = orch.handleUserMessage(grp.id, '@Alpha did you see queued Beta message?', { lang: 'en' });
    await waitForRunDone(r8.runId);

    const updatedCalls = (await fs.readFile(promptLog, 'utf8')).trim().split(/\r?\n/).map((l) => JSON.parse(l));
    const alphaTurn8 = updatedCalls[updatedCalls.length - 1];
    assert.equal(
      alphaTurn8.promptText.includes('QUEUED_GAP_SECRET_99'),
      true,
      'Contiguous watermark must NOT skip user messages that were queued while Alpha was running'
    );

    // Turn 9+10 (>12 history window truncation test):
    // Seed 14 intervening messages so group history exceeds the 12-message getTurnHistory cap;
    // cold/quiet bot must still advance last_synced_seq past its reply (never wedged by truncated pre-window history).
    for (let i = 1; i <= 14; i += 1) {
      db.addMessage({ threadId: grp.id, role: 'user', text: `bulk history msg ${i}` });
    }
    const r9 = orch.handleUserMessage(grp.id, '@Beta after 14 bulk messages', { lang: 'en' });
    await waitForRunDone(r9.runId);
    const msgsAfter9 = db.getMessages(grp.id);
    const latestSeqAfter9 = msgsAfter9[msgsAfter9.length - 1].seq;
    const betaStateAfter9 = db.getGroupBotSession(grp.id, botB.id);
    assert.equal(
      betaStateAfter9.lastSyncedSeq,
      latestSeqAfter9,
      'last_synced_seq must advance cleanly past reply even when >12 messages preceded the turn'
    );

    const r10 = orch.handleUserMessage(grp.id, '@Beta immediate follow-up', { lang: 'en' });
    await waitForRunDone(r10.runId);
    const finalCalls = (await fs.readFile(promptLog, 'utf8')).trim().split(/\r?\n/).map((l) => JSON.parse(l));
    const betaTurn10 = finalCalls[finalCalls.length - 1];
    assert.equal(betaTurn10.promptText.includes('bulk history msg 14'), false, 'Follow-up turn after >12-msg advance must omit already-synced history');
    assert.equal(betaTurn10.promptText.includes('[New Group Messages Since Last Turn]'), false);
  } finally {
    await orch?.shutdown?.().catch(() => {});
    await closeAcpClient();
    if (prevBin === undefined) delete process.env.AGY_BOT_ACP_BIN;
    else process.env.AGY_BOT_ACP_BIN = prevBin;
    if (prevArgs === undefined) delete process.env.AGY_BOT_ACP_ARGS;
    else process.env.AGY_BOT_ACP_ARGS = prevArgs;
    db.close();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('engine-acp.mjs releases preparingSessions and preserves warm-pool limits on model_switch_failed and preparation aborts', async () => {
  const dir = await createTempDir('agy-bot-pool-model-switch-');
  const scriptPath = path.join(dir, 'mock-acp-pool-switch.mjs');
  await fs.writeFile(
    scriptPath,
    `
import readline from 'node:readline';

let seq = 0;
const sessionModels = new Map();
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
const rl = readline.createInterface({ input: process.stdin });

rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    return send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
  }
  if (msg.method === 'session/new') {
    const appendPrompt = msg.params?._meta?.antigravity?.systemPrompt?.append || '';
    if (appendPrompt.includes('FAIL_REBUILD_NEW')) {
      return send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'rebuild session/new failed' } });
    }
    seq += 1;
    const sid = 'sw-' + seq;
    sessionModels.set(sid, 'model-default');
    return send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        sessionId: sid,
        models: { currentModelId: 'model-default', availableModels: [] },
        modes: { currentModeId: 'auto' },
      },
    });
  }
  if (msg.method === 'session/resume') {
    const sid = msg.params?.sessionId;
    return send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        models: { currentModelId: sessionModels.get(sid) || 'model-default', availableModels: [] },
        modes: { currentModeId: 'auto' },
      },
    });
  }
  if (msg.method === 'session/set_model') {
    const { sessionId, modelId } = msg.params || {};
    if (sessionId === 'sw-1' && modelId === 'model-rebuild') {
      return send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'warm switch rejected on sw-1' } });
    }
    if (modelId === 'model-fail-resume-switch') {
      return send({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: 'warm switch rejected after resume' } });
    }
    if (modelId === 'model-slow-abort') {
      return setTimeout(() => {
        sessionModels.set(sessionId, modelId);
        send({ jsonrpc: '2.0', id: msg.id, result: {} });
      }, 200);
    }
    sessionModels.set(sessionId, modelId);
    return send({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
  if (msg.method === 'session/set_mode') {
    return send({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
  if (msg.method === 'session/prompt') {
    const sid = msg.params?.sessionId;
    const text = msg.params?.prompt?.[0]?.text || '';
    const delayMs = text === 'SLOW_TURN' ? 180 : 5;
    setTimeout(() => {
      send({
        jsonrpc: '2.0',
        method: 'session/update',
        params: {
          sessionId: sid,
          update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: sid + ':' + (sessionModels.get(sid) || 'unknown') } },
        },
      });
      send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
    }, delayMs);
  }
});
`,
    'utf8'
  );

  // Part 1: model_switch_failed on warm sw-1 rebuilds to sw-3 without falsely evicting healthy sw-2 or leaking preparingSessions
  let fakeNow = 50_000;
  const evictions = [];
  const client = createAcpClient({
    bin: process.execPath,
    args: [scriptPath],
    env: process.env,
    maxWarmSessions: 2,
    sessionIdleTtlMs: 1000,
    nowFn: () => fakeNow,
    onSessionEvict: (ev) => evictions.push(ev),
  });

  // Part 2: maxWarmSessions=1 verifies error-path preparingSessions release & pool enforcement for both model_switch_failed and abort
  let fakeNow2 = 80_000;
  const evictions2 = [];
  const tightClient = createAcpClient({
    bin: process.execPath,
    args: [scriptPath],
    env: process.env,
    maxWarmSessions: 1,
    sessionIdleTtlMs: 1000,
    nowFn: () => fakeNow2,
    onSessionEvict: (ev) => evictions2.push(ev),
  });

  try {
    const a1 = await client.runTurn({ bot: { id: 'botA', model: 'model-a' }, userPrompt: 'a1', cwd: dir });
    fakeNow += 10;
    const b1 = await client.runTurn({ bot: { id: 'botB', model: 'model-a' }, userPrompt: 'b1', cwd: dir });
    assert.equal(a1.conversationId, 'sw-1');
    assert.equal(b1.conversationId, 'sw-2');
    assert.equal(client.getConnectionState().loadedSessionsCount, 2);

    fakeNow += 10;
    const a2 = await client.runTurn({
      bot: { id: 'botA', model: 'model-rebuild', agyConversationId: 'sw-1' },
      userPrompt: 'a2',
      cwd: dir,
    });
    assert.equal(a2.conversationId, 'sw-3');
    assert.equal(a2.text, 'sw-3:model-rebuild');
    assert.equal(client.getConnectionState().loadedSessionsCount, 2);
    assert.equal(client.getConnectionState().evictedLruCount, 0);
    assert.equal(evictions.length, 0);

    // Next bot load evicts LRU sw-2 (proving pool accounting stays exact and preparingSessions was not leaked)
    fakeNow += 10;
    const c1 = await client.runTurn({ bot: { id: 'botC', model: 'model-a' }, userPrompt: 'c1', cwd: dir });
    assert.equal(c1.conversationId, 'sw-4');
    assert.equal(client.getConnectionState().loadedSessionsCount, 2);
    assert.equal(client.getConnectionState().evictedLruCount, 1);
    assert.deepEqual(evictions[0], { sessionId: 'sw-2', reason: 'lru' });

    fakeNow += 1500;
    assert.equal(client.evictIdleSessions(), 2);
    assert.equal(client.getConnectionState().loadedSessionsCount, 0);

    // Tight pool (maxWarmSessions=1): load sw-1, then sw-2 (evicts sw-1)
    const t1 = await tightClient.runTurn({ bot: { id: 'botA', model: 'model-a' }, userPrompt: 't1', cwd: dir });
    fakeNow2 += 10;
    const t2 = await tightClient.runTurn({ bot: { id: 'botB', model: 'model-a' }, userPrompt: 't2', cwd: dir });
    assert.equal(t1.conversationId, 'sw-1');
    assert.equal(t2.conversationId, 'sw-2');
    assert.equal(tightClient.getConnectionState().loadedSessionsCount, 1);
    assert.equal(tightClient.getConnectionState().evictedLruCount, 1);

    // While sw-2 runs SLOW_TURN, resume sw-1 -> model_switch_failed -> rebuild session/new fails
    fakeNow2 += 10;
    const busyTurn = tightClient.runTurn({
      bot: { id: 'botB', model: 'model-a', agyConversationId: 'sw-2' },
      userPrompt: 'SLOW_TURN',
      cwd: dir,
    });
    await new Promise((r) => setTimeout(r, 30));
    fakeNow2 += 10;
    await assert.rejects(
      tightClient.runTurn({
        bot: { id: 'botA', model: 'model-fail-resume-switch', agyConversationId: 'sw-1' },
        systemPrompt: 'FAIL_REBUILD_NEW',
        userPrompt: 'fail-switch',
        cwd: dir,
      }),
      /rebuild session\/new failed/
    );
    assert.equal(tightClient.getConnectionState().loadedSessionsCount, 1);
    assert.equal(tightClient.getConnectionState().evictedLruCount, 1);
    await busyTurn;

    // While sw-2 runs SLOW_TURN again, abort a concurrent session during slow session/set_model ->
    // prepareSession catch must release preparingSessions and immediately enforce maxWarmSessions=1 via LRU
    fakeNow2 += 10;
    const busyTurn2 = tightClient.runTurn({
      bot: { id: 'botB', model: 'model-a', agyConversationId: 'sw-2' },
      userPrompt: 'SLOW_TURN',
      cwd: dir,
    });
    await new Promise((r) => setTimeout(r, 30));
    fakeNow2 += 10;
    const abortCtrl = new AbortController();
    const abortedTurn = tightClient.runTurn({
      bot: { id: 'botC', model: 'model-slow-abort' },
      userPrompt: 'abort-me',
      cwd: dir,
      signal: abortCtrl.signal,
    });
    setTimeout(() => abortCtrl.abort(), 40);
    await assert.rejects(abortedTurn, (err) => err?.name === 'AbortError');
    assert.equal(tightClient.getConnectionState().loadedSessionsCount, 1);
    assert.equal(tightClient.getConnectionState().evictedLruCount, 2);
    assert.deepEqual(evictions2[1], { sessionId: 'sw-3', reason: 'lru' });
    await busyTurn2;

    fakeNow2 += 1500;
    assert.equal(tightClient.evictIdleSessions(), 1);
    assert.equal(tightClient.getConnectionState().loadedSessionsCount, 0);
  } finally {
    await tightClient.close();
    await client.close();
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});

test('main.mjs exposes consistent acpConnection warm-pool fields on /api/health and /api/bootstrap before and after first ACP turn', async () => {
  const dir = await createTempDir('agy-bot-cold-warm-conn-');
  const scriptPath = path.join(dir, 'mock-acp-health.mjs');
  const prevBin = process.env.AGY_BOT_ACP_BIN;
  const prevArgs = process.env.AGY_BOT_ACP_ARGS;
  const prevMax = process.env.AGY_BOT_ACP_MAX_WARM_SESSIONS;
  const prevTtl = process.env.AGY_BOT_ACP_SESSION_IDLE_TTL_MS;
  let srv = null;

  try {
    delete process.env.AGY_BOT_ACP_BIN;
    delete process.env.AGY_BOT_ACP_ARGS;
    await fs.writeFile(
      scriptPath,
      `
import readline from 'node:readline';
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1 } });
  if (msg.method === 'session/new') {
    return send({
      jsonrpc: '2.0',
      id: msg.id,
      result: {
        sessionId: 'health-sess-1',
        models: { currentModelId: 'gemini-3-flash', availableModels: [] },
        modes: { currentModeId: 'auto' },
      },
    });
  }
  if (msg.method === 'session/set_model' || msg.method === 'session/set_mode') {
    return send({ jsonrpc: '2.0', id: msg.id, result: {} });
  }
  if (msg.method === 'session/prompt') {
    const sid = msg.params?.sessionId;
    send({
      jsonrpc: '2.0',
      method: 'session/update',
      params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'pong' } } },
    });
    return send({ jsonrpc: '2.0', id: msg.id, result: { stopReason: 'end_turn' } });
  }
});
`,
      'utf8'
    );

    process.env.AGY_BOT_ACP_MAX_WARM_SESSIONS = '4';
    process.env.AGY_BOT_ACP_SESSION_IDLE_TTL_MS = '45000';

    srv = await startServer({
      port: 0,
      standalonePort: 0,
      dataDir: dir,
      mockEngine: false,
      runtimeConfig: {
        version: 1,
        acp: {
          bin: process.execPath,
          args: [scriptPath],
        },
      },
    });
    srv.db.setSetting('acp_proxy', { mode: 'direct', customUrl: '' });

    const expectedCold = {
      connected: false,
      pid: null,
      respawnCount: 0,
      lastExitReason: null,
      lastExitAt: null,
      loadedSessionsCount: 0,
      maxWarmSessions: 4,
      sessionIdleTtlMs: 45000,
      evictedLruCount: 0,
      evictedIdleCount: 0,
    };

    const coldHealthRes = await fetch(`${srv.url}api/health`);
    assert.equal(coldHealthRes.status, 200);
    const coldHealth = await coldHealthRes.json();
    assert.deepEqual(coldHealth.acpConnection, expectedCold);

    const coldBootstrapRes = await fetch(`${srv.url}api/bootstrap`);
    assert.equal(coldBootstrapRes.status, 200);
    const coldBootstrap = await coldBootstrapRes.json();
    assert.deepEqual(coldBootstrap.acpConnection, expectedCold);

    // Run one real ACP turn so acpClient is lazily instantiated, then verify warm schema matches cold keys exactly
    const sendRes = await fetch(`${srv.url}api/threads/chief/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'ping', lang: 'en' }),
    });
    assert.equal(sendRes.status, 202);
    const sendBody = await sendRes.json();
    assert.ok(sendBody.runId);

    for (let i = 0; i < 150; i += 1) {
      if (srv.orchestrator.getActiveRuns().length === 0) {
        const msgs = srv.db.getMessages('chief');
        if (msgs.some((m) => m.role === 'bot' && m.text.includes('pong'))) break;
      }
      await new Promise((r) => setTimeout(r, 20));
    }

    const warmHealthRes = await fetch(`${srv.url}api/health`);
    const warmHealth = await warmHealthRes.json();
    const warmBootstrapRes = await fetch(`${srv.url}api/bootstrap`);
    const warmBootstrap = await warmBootstrapRes.json();

    assert.deepEqual(Object.keys(warmHealth.acpConnection).sort(), Object.keys(expectedCold).sort());
    assert.deepEqual(Object.keys(warmBootstrap.acpConnection).sort(), Object.keys(expectedCold).sort());
    assert.equal(warmHealth.acpConnection.connected, true);
    assert.equal(typeof warmHealth.acpConnection.pid, 'number');
    assert.equal(warmHealth.acpConnection.loadedSessionsCount, 1);
    assert.equal(warmHealth.acpConnection.maxWarmSessions, 4);
    assert.equal(warmHealth.acpConnection.sessionIdleTtlMs, 45000);
    assert.equal(warmHealth.acpConnection.evictedLruCount, 0);
    assert.equal(warmHealth.acpConnection.evictedIdleCount, 0);
    assert.deepEqual(warmBootstrap.acpConnection, warmHealth.acpConnection);
  } finally {
    if (srv) await srv.close();
    if (prevBin === undefined) delete process.env.AGY_BOT_ACP_BIN;
    else process.env.AGY_BOT_ACP_BIN = prevBin;
    if (prevArgs === undefined) delete process.env.AGY_BOT_ACP_ARGS;
    else process.env.AGY_BOT_ACP_ARGS = prevArgs;
    if (prevMax === undefined) delete process.env.AGY_BOT_ACP_MAX_WARM_SESSIONS;
    else process.env.AGY_BOT_ACP_MAX_WARM_SESSIONS = prevMax;
    if (prevTtl === undefined) delete process.env.AGY_BOT_ACP_SESSION_IDLE_TTL_MS;
    else process.env.AGY_BOT_ACP_SESSION_IDLE_TTL_MS = prevTtl;
    await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
});
