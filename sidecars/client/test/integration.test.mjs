/**
 * Integration & Unit Tests for Agy Bot Open-Source Sidecar.
 * Pure Node ESM using node:test and node:assert/strict.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { startServer } from '../main.mjs';
import { createDatabase, normalizeEngineKind } from '../server/db.mjs';
import { parseActionBlocks, parseCreateBotIntent } from '../server/orchestrator.mjs';
import {
  listLocalModels,
  normalizeLocalBaseUrl,
  runLocalTurn,
} from '../server/engine-local.mjs';
import {
  createAcpClient,
  mapAcpModelId,
  resolveAcpBinary,
  closeAcpClient,
} from '../server/engine-acp.mjs';

async function createTempDir(prefix = 'agy-bot-oss-test-') {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function apiJson(baseUrl, route, opts = {}) {
  const res = await fetch(`${baseUrl}${route}`, {
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.headers || {}),
    },
    ...opts,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, body: json };
}

function connectSseClient(baseUrl) {
  const events = [];
  const waiters = [];
  let req = null;
  let resStream = null;
  let buffer = '';

  const connected = new Promise((resolve, reject) => {
    const parsed = new URL('/api/events', baseUrl);
    req = http.get(
      {
        hostname: parsed.hostname,
        port: parsed.port,
        path: parsed.pathname,
        headers: { Accept: 'text/event-stream' },
      },
      (res) => {
        resStream = res;
        if (res.statusCode !== 200) {
          reject(new Error(`SSE status ${res.statusCode}`));
          return;
        }
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          buffer += chunk;
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const lines = frame.split('\n').map((l) => l.trimEnd());
            let eventName = 'message';
            const dataLines = [];
            for (const line of lines) {
              if (!line || line.startsWith(':')) continue;
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length === 0) continue;
            const rawData = dataLines.join('\n');
            let data = rawData;
            try {
              data = JSON.parse(rawData);
            } catch {
              // keep raw string
            }
            const item = { event: eventName, data };
            events.push(item);
            for (let i = waiters.length - 1; i >= 0; i--) {
              const w = waiters[i];
              if (w.predicate(item)) {
                clearTimeout(w.timer);
                waiters.splice(i, 1);
                w.resolve(item);
              }
            }
          }
        });
        resolve();
      }
    );
    req.on('error', reject);
  });

  function waitFor(predicate, timeoutMs = 8000, label = 'SSE event') {
    const existing = events.find(predicate);
    if (existing) return Promise.resolve(existing);

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = waiters.findIndex((w) => w.resolve === resolve);
        if (idx !== -1) waiters.splice(idx, 1);
        reject(new Error(`Timed out waiting for ${label}; received ${events.length} events`));
      }, timeoutMs);
      waiters.push({ predicate, resolve, reject, timer });
    });
  }

  function close() {
    try {
      resStream?.destroy();
    } catch {
      // ignore
    }
    try {
      req?.destroy();
    } catch {
      // ignore
    }
  }

  return { connected, events, waitFor, close };
}

test('Fresh install seeds ONLY Chief, normalizes engines, serves static assets, and enforces loopback host guard', async () => {
  assert.equal(normalizeEngineKind('resident'), 'acp');
  assert.equal(normalizeEngineKind('omlx'), 'local');
  assert.equal(normalizeEngineKind('lmstudio'), 'local');
  assert.equal(normalizeEngineKind('local'), 'local');

  const dataDir = await createTempDir('agy-bot-fresh-');
  const srv = await startServer({ port: 0, standalonePort: 0, dataDir, mockEngine: true });
  const baseUrl = `http://127.0.0.1:${srv.port}`;

  try {
    const health = await apiJson(baseUrl, '/api/health');
    assert.equal(health.status, 200);
    assert.equal(health.body.ok, true);
    assert.equal(health.body.mockEngine, true);
    assert.equal(health.body.uiTheme, 'dark');

    for (const staticPath of [
      '/',
      '/manifest.webmanifest',
      '/styles.css',
      '/i18n.js',
      '/app.js',
      '/logo.svg',
      '/favicon.ico',
      '/icon-180.png',
      '/icon-192.png',
      '/icon-512.png',
      '/apple-touch-icon.png',
    ]) {
      const res = await fetch(`${baseUrl}${staticPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${staticPath}`);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    }

    const boot = await apiJson(baseUrl, '/api/bootstrap');
    assert.equal(boot.status, 200);
    assert.equal(boot.body.uiTheme, 'dark');
    assert.equal(boot.body.entities.length, 1);
    assert.equal(boot.body.entities[0].id, 'chief');
    assert.equal(boot.body.entities[0].kind, 'chief');
    assert.equal(boot.body.entities[0].engine, 'acp');
    assert.equal(boot.body.messagesByThread.chief.length, 1);
    assert.equal(boot.body.messagesByThread.chief[0].id, 'seed_chief_welcome');

    const postWithHeaders = (headers, payload = '{"lang":"zh"}') =>
      new Promise((resolve, reject) => {
        const parsed = new URL('/api/settings/lang', baseUrl);
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: parsed.port,
            path: parsed.pathname,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
              ...headers,
            },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          }
        );
        req.on('error', reject);
        req.write(payload);
        req.end();
      });

    // Loopback Host header & Tailscale/Origin CSRF guard on mutating /api/ requests
    assert.equal(await postWithHeaders({ Host: 'evil.example.com' }), 403);
    assert.equal(
      await postWithHeaders({
        Host: 'mac-studio.tail1234.ts.net:8790',
        Origin: 'https://mac-studio.tail1234.ts.net:8790',
      }),
      200
    );
    assert.equal(
      await postWithHeaders({
        Host: 'mac-studio.tail1234.ts.net:8790',
        Origin: 'https://evil.example.com',
      }),
      403
    );
  } finally {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Chief dynamic bot creation (EN + ZH), parallel delegation without default groups, and manual group lifecycle', async () => {
  const dataDir = await createTempDir('agy-bot-flow-');
  const srv = await startServer({ port: 0, standalonePort: 0, dataDir, mockEngine: true });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const sse = connectSseClient(baseUrl);

  try {
    await sse.connected;

    // 1. Parse intents
    const enSpec = parseCreateBotIntent('Create a Coder bot focused on TypeScript');
    assert.equal(enSpec?.name, 'Coder');
    const zhSpec = parseCreateBotIntent('帮我新建一个调研官，负责技术对比与摘要');
    assert.equal(zhSpec?.name, '调研官');

    const { visibleText, actions } = parseActionBlocks(
      'Done.\n<<<ACTION:CREATE_BOT {"name":"QA","role":"Testing"}>>>'
    );
    assert.equal(visibleText, 'Done.');
    assert.equal(actions.length, 1);

    // 2. Ask Chief with 0 specialists first -> no crash, friendly reply (+ clientMsgId dedup)
    const soloRes = await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'Hello Chief', lang: 'en', clientMsgId: 'idem-solo-1' }),
    });
    assert.equal(soloRes.status, 202);
    const soloDup = await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'Hello Chief', lang: 'en', clientMsgId: 'idem-solo-1' }),
    });
    assert.equal(soloDup.status, 202);
    assert.equal(soloDup.body.userMessage.id, soloRes.body.userMessage.id);
    assert.equal(soloDup.body.runId, soloRes.body.runId);
    await sse.waitFor(
      (e) => e.event === 'message_added' && e.data.threadId === 'chief' && e.data.message.role === 'bot',
      5000,
      'chief direct reply when 0 specialists'
    );
    const afterSoloMsgs = await apiJson(baseUrl, '/api/threads/chief/messages');
    assert.equal(
      afterSoloMsgs.body.messages.filter((m) => m.role === 'user' && m.text === 'Hello Chief').length,
      1
    );

    // 3. Create specialist 1 via Chief chat (English)
    await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'Create a Coder bot focused on TypeScript', lang: 'en' }),
    });
    const botCreated1 = await sse.waitFor((e) => e.event === 'bot_created', 5000, 'bot_created Coder');
    const coderId = botCreated1.data.entity.id;
    assert.equal(botCreated1.data.entity.name, 'Coder');

    // 4. Create specialist 2 via POST /api/bots
    const reviewerRes = await apiJson(baseUrl, '/api/bots', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Reviewer',
        role: 'Security & Code Review',
        engine: 'local',
        model: 'qwen3-coder-next',
        keywords: 'review, audit, typescript',
      }),
    });
    assert.equal(reviewerRes.status, 201);
    const reviewerId = reviewerRes.body.entity.id;
    assert.equal(reviewerRes.body.entity.engine, 'local');

    // 5. Trigger Chief parallel delegation (works cleanly even with 0 groups!)
    const delRes = await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'Review our typescript architecture', lang: 'en' }),
    });
    assert.equal(delRes.status, 202);
    await sse.waitFor(
      (e) => e.event === 'run_status' && e.data.runId === delRes.body.runId && e.data.status === 'done',
      6000,
      'delegation completion'
    );
    const chiefMsgs = (await apiJson(baseUrl, '/api/threads/chief/messages')).body.messages;
    const finalSummary = chiefMsgs[chiefMsgs.length - 1];
    assert.ok(Array.isArray(finalSummary.meta?.jumpTargets));
    assert.ok(finalSummary.meta.jumpTargets.length >= 1);
    assert.ok(!finalSummary.meta.jumpTargets.some((j) => j.id === 'grp_dispatch'));

    // 6. Manual Group creation + member update + @mention + deletion
    const grpRes = await apiJson(baseUrl, '/api/groups', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Core Engineering',
        subtitle: 'Architecture & Reviews',
        members: ['chief', coderId],
      }),
    });
    assert.equal(grpRes.status, 201);
    const grpId = grpRes.body.entity.id;
    assert.deepEqual(grpRes.body.entity.members, ['chief', coderId]);

    const patchGrp = await apiJson(baseUrl, `/api/bots/${encodeURIComponent(grpId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ members: ['chief', coderId, reviewerId] }),
    });
    assert.equal(patchGrp.status, 200);
    assert.equal(patchGrp.body.entity.members.length, 3);
    assert.equal(patchGrp.body.entity.role, '3 members');
    assert.equal(patchGrp.body.entity.subtitle, 'Architecture & Reviews');

    // Group with stale auto-count subtitle ("4 members") syncs when members change
    const autoGrpRes = await apiJson(baseUrl, '/api/groups', {
      method: 'POST',
      body: JSON.stringify({ name: 'Team Auto', members: ['chief', coderId] }),
    });
    assert.equal(autoGrpRes.status, 201);
    const autoGrpId = autoGrpRes.body.entity.id;
    assert.equal(autoGrpRes.body.entity.subtitle, '2 members');
    srv.db.updateBot(autoGrpId, { subtitle: '4 members' });
    const patchAutoGrp = await apiJson(baseUrl, `/api/bots/${encodeURIComponent(autoGrpId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ members: ['chief', coderId, reviewerId] }),
    });
    assert.equal(patchAutoGrp.status, 200);
    assert.equal(patchAutoGrp.body.entity.role, '3 members');
    assert.equal(patchAutoGrp.body.entity.subtitle, '3 members');
    await apiJson(baseUrl, `/api/bots/${encodeURIComponent(autoGrpId)}`, { method: 'DELETE' });

    const grpMsg = await apiJson(baseUrl, `/api/threads/${encodeURIComponent(grpId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text: '@Coder check module boundaries', lang: 'en' }),
    });
    assert.equal(grpMsg.status, 202);
    await sse.waitFor(
      (e) => e.event === 'message_added' && e.data.threadId === grpId && e.data.message.senderId === coderId,
      5000,
      'group @Coder reply'
    );

    // Deleting custom group succeeds; deleting chief is rejected
    const delChief = await apiJson(baseUrl, '/api/bots/chief', { method: 'DELETE' });
    assert.equal(delChief.status, 400);

    const delGrp = await apiJson(baseUrl, `/api/bots/${encodeURIComponent(grpId)}`, { method: 'DELETE' });
    assert.equal(delGrp.status, 200);
    const afterEntities = (await apiJson(baseUrl, '/api/bootstrap')).body.entities;
    assert.ok(!afterEntities.some((e) => e.id === grpId));
  } finally {
    sse.close();
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Local LLM settings persistence, /v1 URL normalization, key masking, and live OpenAI SSE turn', async () => {
  assert.equal(normalizeLocalBaseUrl('http://127.0.0.1:1234/v1/'), 'http://127.0.0.1:1234');
  assert.equal(normalizeLocalBaseUrl('http://127.0.0.1:11434/'), 'http://127.0.0.1:11434');

  const tempDir = await createTempDir('agy-bot-local-');
  const dataDir = path.join(tempDir, 'data');
  let capturedAuth = '';
  let capturedPath = '';

  const mockLocalServer = http.createServer(async (req, res) => {
    if (req.url === '/v1/models') {
      capturedAuth = req.headers.authorization || '';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            { id: 'qwen3-coder-next', model_type: 'chat', max_model_len: 131072 },
            { id: 'bge-m3', model_type: 'embedding' },
          ],
        })
      );
      return;
    }
    if (req.url === '/v1/chat/completions') {
      capturedPath = req.url;
      capturedAuth = req.headers.authorization || '';
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(
        `data: ${JSON.stringify({
          model: 'qwen3-coder-next',
          choices: [{ delta: { reasoning_content: 'Checking constraints' } }],
        })}\n\n`
      );
      res.write(
        `data: ${JSON.stringify({
          model: 'qwen3-coder-next',
          choices: [{ delta: { content: 'Local reply OK.' } }],
        })}\n\n`
      );
      res.end('data: [DONE]\n\n');
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => mockLocalServer.listen(0, '127.0.0.1', resolve));
  const localPort = mockLocalServer.address().port;
  const srv = await startServer({ port: 0, standalonePort: 0, dataDir, mockEngine: false });
  const baseUrl = `http://127.0.0.1:${srv.port}`;

  try {
    // Configure local endpoint with /v1 suffix + API key via PATCH /api/settings/local-llm
    const patchRes = await apiJson(baseUrl, '/api/settings/local-llm', {
      method: 'PATCH',
      body: JSON.stringify({
        preset: 'lmstudio',
        baseUrl: `http://127.0.0.1:${localPort}/v1`,
        apiKey: 'secret-local-token',
      }),
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.preset, 'lmstudio');
    assert.equal(patchRes.body.baseUrl, `http://127.0.0.1:${localPort}`);
    assert.equal(patchRes.body.hasApiKey, true);
    assert.ok(patchRes.body.apiKeyMasked.includes('••••'));
    assert.notEqual(patchRes.body.apiKeyMasked, 'secret-local-token');
    assert.equal(patchRes.body.localLlm.ok, true);
    assert.equal(patchRes.body.localLlm.models.length, 1);
    assert.equal(patchRes.body.localLlm.models[0].id, 'qwen3-coder-next');
    assert.equal(capturedAuth, 'Bearer secret-local-token');

    // Test runLocalTurn directly using saved settings & offline default when no search script is configured
    const prevScript = process.env.AGY_BOT_WEB_SEARCH_SCRIPT;
    process.env.AGY_BOT_WEB_SEARCH_SCRIPT = path.join(tempDir, 'nonexistent-search.py');
    try {
      const turnRes = await runLocalTurn({
        bot: { id: 'local_1', name: 'Local', model: 'qwen3-coder-next', skills: [] },
        config: { preset: 'lmstudio', baseUrl: `http://127.0.0.1:${localPort}`, apiKey: 'secret-local-token' },
        userPrompt: 'Ping',
      });
      assert.equal(capturedPath, '/v1/chat/completions');
      assert.equal(turnRes.text, 'Local reply OK.');
      assert.equal(turnRes.thinking, 'Checking constraints');
      assert.equal(turnRes.completedToolCount, 0);
    } finally {
      if (prevScript === undefined) delete process.env.AGY_BOT_WEB_SEARCH_SCRIPT;
      else process.env.AGY_BOT_WEB_SEARCH_SCRIPT = prevScript;
    }

    const modelsViaAlias = await listLocalModels({
      config: { baseUrl: `http://127.0.0.1:${localPort}`, apiKey: 'secret-local-token' },
    });
    assert.equal(modelsViaAlias.ok, true);
  } finally {
    await srv.close();
    await new Promise((resolve) => mockLocalServer.close(resolve));
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('resolveAcpBinary discovers binary via AGY_BOT_ACP_BIN and PATH', async () => {
  const tempDir = await createTempDir('agy-bot-path-');
  const binDir = path.join(tempDir, 'bin');
  await fs.mkdir(binDir, { recursive: true });
  const fakeBin = path.join(binDir, 'agy');
  await fs.writeFile(fakeBin, '#!/bin/sh\necho ok\n', { mode: 0o755 });

  try {
    const viaEnv = resolveAcpBinary({ AGY_BOT_ACP_BIN: fakeBin, PATH: '' }, 'darwin');
    assert.equal(viaEnv, fakeBin);

    const viaPath = resolveAcpBinary({ PATH: `${binDir}${path.delimiter}/usr/bin` }, 'darwin');
    assert.equal(viaPath, fakeBin);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('ACP engine lifecycle + HTTP/SSE permission & cancel E2E', async () => {
  const tempDir = await createTempDir('agy-bot-acp-e2e-');
  const dataDir = path.join(tempDir, 'data');
  const mockAcpBin = path.join(tempDir, 'mock-acp.mjs');
  const logFile = path.join(tempDir, 'acp.jsonl');

  await fs.writeFile(
    mockAcpBin,
    `#!/usr/bin/env node
import fs from 'node:fs';
const logPath = ${JSON.stringify(logFile)};
const record = (obj) => fs.appendFileSync(logPath, JSON.stringify(obj) + '\\n');
let buf = '';
const send = (obj) => process.stdout.write(JSON.stringify(obj) + '\\n');
let permSeq = 100;
const pendingPerm = new Map();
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
      send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
    } else if (msg.method === 'session/new') {
      send({
        jsonrpc: '2.0',
        id: msg.id,
        result: {
          sessionId: 'acp-sess-1',
          models: {
            currentModelId: 'gemini-4-neon-high',
            availableModels: [{ modelId: 'gemini-4-neon-high', name: 'Gemini 4 Neon (High)' }]
          },
          modes: { currentModeId: 'default' }
        }
      });
    } else if (msg.method === 'session/resume') {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32001, message: 'session not found' } });
    } else if (msg.method === 'session/load') {
      send({ jsonrpc: '2.0', id: msg.id, error: { code: -32001, message: 'not found' } });
    } else if (msg.method === 'session/set_model' || msg.method === 'session/set_mode') {
      send({ jsonrpc: '2.0', id: msg.id, result: {} });
    } else if (msg.method === 'session/prompt') {
      const sid = msg.params.sessionId;
      const text = msg.params.prompt?.[0]?.text || '';
      if (text.includes('SLOW_CANCEL')) {
        activePrompts.set(sid, msg.id);
        return;
      }
      const permId = ++permSeq;
      pendingPerm.set(permId, { promptId: msg.id, sid });
      send({
        jsonrpc: '2.0',
        id: permId,
        method: 'session/request_permission',
        params: {
          sessionId: sid,
          toolCall: { toolCallId: 'tc_1', name: 'run_command', title: 'git status' },
          options: [
            { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
            { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' }
          ]
        }
      });
    } else if (msg.method === 'session/cancel') {
      const sid = msg.params?.sessionId;
      const promptId = activePrompts.get(sid);
      if (promptId) {
        activePrompts.delete(sid);
        send({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'cancelled' } });
      }
    } else if (msg.id && pendingPerm.has(msg.id)) {
      const { promptId, sid } = pendingPerm.get(msg.id);
      pendingPerm.delete(msg.id);
      const chosen = msg.result?.outcome?.optionId || 'cancelled';
      send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'APPROVED:' + chosen } } } });
      send({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'end_turn' } });
    }
  }
});
`,
    { mode: 0o755 }
  );

  const acpLauncher = process.platform === 'win32' ? path.join(tempDir, 'mock-acp.cmd') : mockAcpBin;
  if (process.platform === 'win32') {
    await fs.writeFile(acpLauncher, `@echo off\r\n"${process.execPath}" "${mockAcpBin}" %*\r\n`, 'utf8');
  }

  assert.equal(mapAcpModelId('pro'), 'gemini-4-neon-medium');
  assert.equal(mapAcpModelId('flash'), 'gemini-4-hydrogen-medium');

  const client = createAcpClient({ bin: process.execPath, args: [mockAcpBin] });
  try {
    const staleTurn = await client.runTurn({
      bot: { id: 'b1', name: 'B1', model: 'flash', agyConversationId: 'old-stale-id' },
      systemPrompt: 'System',
      history: [{ role: 'user', text: 'Prev Q' }],
      userPrompt: 'Next Q',
      onPermissionRequest: async ({ options }) => ({ optionId: options[0].optionId }),
    });
    assert.equal(staleTurn.text, 'APPROVED:allow_once');
    const recorded = (await fs.readFile(logFile, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
    const newCall = recorded.find((m) => m.method === 'session/new');
    assert.match(newCall.params._meta.antigravity.systemPrompt.append, /Conversation History Summary/);
  } finally {
    await client.close();
  }

  // HTTP + SSE E2E
  const prevBin = process.env.AGY_BOT_ACP_BIN;
  const prevArgs = process.env.AGY_BOT_ACP_ARGS;
  process.env.AGY_BOT_ACP_BIN = acpLauncher;
  process.env.AGY_BOT_ACP_ARGS = '[]';

  const srv = await startServer({ port: 0, standalonePort: 0, dataDir, mockEngine: false });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const sse = connectSseClient(baseUrl);

  try {
    await sse.connected;

    const p1 = await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'Run git status', lang: 'en' }),
    });
    assert.equal(p1.status, 202);

    const permEv = await sse.waitFor((e) => e.event === 'permission_request', 5000, 'permission_request');
    const approveRes = await apiJson(baseUrl, `/api/permissions/${encodeURIComponent(permEv.data.id)}`, {
      method: 'POST',
      body: JSON.stringify({ optionId: 'allow_once' }),
    });
    assert.equal(approveRes.status, 200);

    await sse.waitFor(
      (e) => e.event === 'message_added' && e.data.threadId === 'chief' && e.data.message.role === 'bot' && e.data.message.text.includes('APPROVED:allow_once'),
      5000,
      'ACP reply after approval'
    );

    const p2 = await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'SLOW_CANCEL test', lang: 'en' }),
    });
    assert.equal(p2.status, 202);
    await new Promise((r) => setTimeout(r, 120));
    const cancelRes = await apiJson(baseUrl, `/api/runs/${encodeURIComponent(p2.body.runId)}/cancel`, {
      method: 'POST',
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.cancelled, true);

    await sse.waitFor(
      (e) => e.event === 'run_status' && e.data.runId === p2.body.runId && e.data.status === 'cancelled',
      5000,
      'ACP cancelled status'
    );
  } finally {
    sse.close();
    await srv.close();
    await closeAcpClient();
    if (prevBin === undefined) delete process.env.AGY_BOT_ACP_BIN;
    else process.env.AGY_BOT_ACP_BIN = prevBin;
    if (prevArgs === undefined) delete process.env.AGY_BOT_ACP_ARGS;
    else process.env.AGY_BOT_ACP_ARGS = prevArgs;
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});

test('/api/media safely serves allowed images and blocks traversal/non-images', async () => {
  const dataDir = await createTempDir('agy-bot-media-');
  const tmpRoot = await createTempDir('agy-bot-img-');
  const pngPath = path.join(tmpRoot, 'sample.png');
  const txtPath = path.join(tmpRoot, 'secret.txt');
  await fs.writeFile(pngPath, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  await fs.writeFile(txtPath, 'nope');

  const srv = await startServer({ port: 0, standalonePort: 0, dataDir, mockEngine: true });
  const baseUrl = `http://127.0.0.1:${srv.port}`;

  try {
    const okRes = await fetch(`${baseUrl}/api/media?path=${encodeURIComponent(pngPath)}`);
    assert.equal(okRes.status, 200);
    assert.equal(okRes.headers.get('content-type'), 'image/png');
    assert.equal(okRes.headers.get('x-content-type-options'), 'nosniff');

    const badRel = await fetch(`${baseUrl}/api/media?path=relative/sample.png`);
    assert.equal(badRel.status, 400);

    const badExt = await fetch(`${baseUrl}/api/media?path=${encodeURIComponent(txtPath)}`);
    assert.equal(badExt.status, 403);

    const symlinkPath = path.join(tmpRoot, 'escape.png');
    let symlinkErr = null;
    try {
      await fs.symlink('/etc/hosts', symlinkPath);
    } catch (err) {
      symlinkErr = err;
    }

    if (!symlinkErr) {
      const badSymlink = await fetch(`${baseUrl}/api/media?path=${encodeURIComponent(symlinkPath)}`);
      assert.equal(badSymlink.status, 403);
    } else if (process.platform === 'win32' && symlinkErr.code === 'EPERM') {
      const jailDir = await createTempDir('agy-bot-jail-');
      const allowedRoot = path.join(jailDir, 'allowed');
      const outsideRoot = path.join(jailDir, 'outside');
      await fs.mkdir(allowedRoot, { recursive: true });
      await fs.mkdir(outsideRoot, { recursive: true });
      await fs.writeFile(path.join(outsideRoot, 'secret.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      const junctionDir = path.join(allowedRoot, 'escape-dir');
      await fs.symlink(outsideRoot, junctionDir, 'junction');
      const scopedSrv = await startServer({
        port: 0,
        standalonePort: 0,
        dataDir: path.join(jailDir, 'data'),
        mediaRoots: [allowedRoot],
        includeDefaultMediaRoots: false,
        mockEngine: true,
      });
      try {
        const badJunction = await fetch(
          `http://127.0.0.1:${scopedSrv.port}/api/media?path=${encodeURIComponent(path.join(junctionDir, 'secret.png'))}`
        );
        assert.equal(badJunction.status, 403);
      } finally {
        await scopedSrv.close();
        await fs.rm(jailDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      }
    } else {
      throw symlinkErr;
    }

    const missingOut = await fetch(`${baseUrl}/api/media?path=${encodeURIComponent('/etc/hosts.png')}`);
    assert.equal(missingOut.status, 404);

    // Legacy v0.2.x upload path fallback resolves matching basename inside current dataDir/uploads
    const uploadsDir = path.join(dataDir, 'uploads');
    await fs.mkdir(uploadsDir, { recursive: true });
    const migratedUploadBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]);
    await fs.writeFile(path.join(uploadsDir, 'att_legacy_test-pic.png'), migratedUploadBytes);

    const legacyUploadPath = '/nonexistent/.gemini/antigravity/sidecar_data/agy-bot/client/data/uploads/att_legacy_test-pic.png';
    const fallbackOk = await fetch(`${baseUrl}/api/media?path=${encodeURIComponent(legacyUploadPath)}`);
    assert.equal(fallbackOk.status, 200);
    assert.equal(fallbackOk.headers.get('content-type'), 'image/png');
    assert.match(fallbackOk.headers.get('content-security-policy') || '', /\bsandbox\b/);
    assert.deepEqual(Buffer.from(await fallbackOk.arrayBuffer()), migratedUploadBytes);

    // Non-uploads parent dir or traversal must never match the uploads fallback
    const badDirFallback = await fetch(
      `${baseUrl}/api/media?path=${encodeURIComponent('/nonexistent/otherdir/att_legacy_test-pic.png')}`
    );
    assert.equal(badDirFallback.status, 404);
    const traversalFallback = await fetch(
      `${baseUrl}/api/media?path=${encodeURIComponent('/nonexistent/uploads/../../etc/passwd.png')}`
    );
    assert.equal(traversalFallback.status, 404);
    const uncUploadsFallback = await fetch(
      `${baseUrl}/api/media?path=${encodeURIComponent('\\\\192.0.2.1\\uploads\\att_legacy_test-pic.png')}`
    );
    assert.equal(uncUploadsFallback.status, 403);
  } finally {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('Custom bot avatar upload, static serving, SVG/traversal rejection, color update, and reset', async () => {
  const dataDir = await createTempDir('agy-bot-avatar-');
  const srv = await startServer({ port: 0, standalonePort: 0, dataDir, mockEngine: true });
  const baseUrl = `http://127.0.0.1:${srv.port}`;

  try {
    const tinyPngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    // Reject SVG to prevent stored XSS
    const svgRes = await apiJson(baseUrl, '/api/bots/chief/avatar', {
      method: 'POST',
      body: JSON.stringify({
        dataUrl: `data:image/svg+xml;base64,${Buffer.from('<svg></svg>').toString('base64')}`,
      }),
    });
    assert.equal(svgRes.status, 400);

    // Reject MIME/magic-byte mismatch (non-PNG payload claiming image/png)
    const spoofRes = await apiJson(baseUrl, '/api/bots/chief/avatar', {
      method: 'POST',
      body: JSON.stringify({
        dataUrl: `data:image/png;base64,${Buffer.from('not-a-png').toString('base64')}`,
      }),
    });
    assert.equal(spoofRes.status, 400);

    // Upload valid PNG avatar
    const uploadRes = await apiJson(baseUrl, '/api/bots/chief/avatar', {
      method: 'POST',
      body: JSON.stringify({ dataUrl: `data:image/png;base64,${tinyPngB64}` }),
    });
    assert.equal(uploadRes.status, 200);
    assert.equal(uploadRes.body.ok, true);
    assert.match(uploadRes.body.avatarUrl, /^\/api\/avatars\/chief-\d+\.png$/);
    assert.equal(uploadRes.body.entity.avatarUrl, uploadRes.body.avatarUrl);

    // Fetch uploaded avatar statically
    const avatarFetch = await fetch(`${baseUrl}${uploadRes.body.avatarUrl}`);
    assert.equal(avatarFetch.status, 200);
    assert.equal(avatarFetch.headers.get('content-type'), 'image/png');
    assert.equal(avatarFetch.headers.get('x-content-type-options'), 'nosniff');

    // Traversal / disallowed extension rejected
    const travRes = await fetch(`${baseUrl}/api/avatars/..%2Fagy-bot.db`);
    assert.equal(travRes.status, 400);

    // Theme color swatch update via PATCH
    const colorRes = await apiJson(baseUrl, '/api/bots/chief', {
      method: 'PATCH',
      body: JSON.stringify({ color: '#10B981', bg1: '#133A2E', bg2: '#0A211A' }),
    });
    assert.equal(colorRes.status, 200);
    assert.equal(colorRes.body.entity.color, '#10B981');

    // Invalid hex color rejected
    const badColorRes = await apiJson(baseUrl, '/api/bots/chief', {
      method: 'PATCH',
      body: JSON.stringify({ color: 'javascript:alert(1)' }),
    });
    assert.equal(badColorRes.status, 400);

    // Delete/reset avatar clears avatarUrl and removes file
    const delRes = await apiJson(baseUrl, '/api/bots/chief/avatar', { method: 'DELETE' });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.body.entity.avatarUrl, '');

    const afterDelFetch = await fetch(`${baseUrl}${uploadRes.body.avatarUrl}`);
    assert.equal(afterDelFetch.status, 404);
  } finally {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('File & image attachment upload (/api/uploads), media preview, attachment-only send, and path boundary guard', async () => {
  const dataDir = await createTempDir('agy-bot-upload-');
  const srv = await startServer({ port: 0, standalonePort: 0, dataDir, mockEngine: true });
  const baseUrl = `http://127.0.0.1:${srv.port}`;

  try {
    const tinyPngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    // 1. Upload PNG image
    const imgUp = await apiJson(baseUrl, '/api/uploads', {
      method: 'POST',
      body: JSON.stringify({
        name: 'screenshot.png',
        mimeType: 'image/png',
        dataBase64: tinyPngB64,
      }),
    });
    assert.equal(imgUp.status, 201);
    assert.equal(imgUp.body.ok, true);
    assert.equal(imgUp.body.attachment.kind, 'image');
    assert.equal(imgUp.body.attachment.isText, false);
    assert.ok(imgUp.body.attachment.path.startsWith(path.join(dataDir, 'uploads')));

    // Uploaded image must be servable via /api/media
    const mediaRes = await fetch(`${baseUrl}/api/media?path=${encodeURIComponent(imgUp.body.attachment.path)}`);
    assert.equal(mediaRes.status, 200);
    assert.equal(mediaRes.headers.get('content-type'), 'image/png');

    // 2. Upload text/code file
    const codeUp = await apiJson(baseUrl, '/api/uploads', {
      method: 'POST',
      body: JSON.stringify({
        name: 'sample.ts',
        mimeType: 'text/plain',
        dataBase64: Buffer.from('export const ok = true;\n', 'utf8').toString('base64'),
      }),
    });
    assert.equal(codeUp.status, 201);
    assert.equal(codeUp.body.attachment.kind, 'file');
    assert.equal(codeUp.body.attachment.isText, true);

    // 3. Send attachment-only message (empty text)
    const msgRes = await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({
        text: '',
        attachments: [imgUp.body.attachment, codeUp.body.attachment],
      }),
    });
    assert.equal(msgRes.status, 202);
    assert.equal(msgRes.body.userMessage.meta.attachments.length, 2);
    assert.equal(msgRes.body.userMessage.meta.attachments[0].name, 'screenshot.png');

    // 4. Reject forged attachment path outside uploads directory
    const forgedRes = await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({
        text: 'Inspect this',
        attachments: [{ name: 'passwd', path: '/etc/hosts', kind: 'file', isText: true }],
      }),
    });
    assert.equal(forgedRes.status, 400);
  } finally {
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('db createDatabase handles legacy data dir without errors', async () => {
  const dataDir = await createTempDir('agy-bot-db-unit-');
  const db = createDatabase(dataDir);
  try {
    const list = db.listEntities();
    assert.equal(list.length, 1);
    assert.equal(list[0].id, 'chief');
    db.setSetting('ui_lang', 'zh');
    assert.equal(db.getSetting('ui_lang'), 'zh');
  } finally {
    db.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Same-engine ACP model switch preserves bound session, engine/tone switch resets, /reset clears thread, CC ingest updates Chief, and lang persists', async () => {
  const dataDir = await createTempDir('agy-bot-session-');
  const srv = await startServer({ port: 0, standalonePort: 0, dataDir, mockEngine: true });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const sse = connectSseClient(baseUrl);

  try {
    await sse.connected;

    // 1. Create specialist with initial bound session ID in DB
    const createRes = await apiJson(baseUrl, '/api/bots', {
      method: 'POST',
      body: JSON.stringify({ name: 'Tester', role: 'QA', engine: 'acp', model: 'gemini-4-neon-high' }),
    });
    assert.equal(createRes.status, 201);
    const botId = createRes.body.entity.id;
    srv.db.updateBot(botId, { agyConversationId: 'bound-session-1' });

    // Switching model within the same ACP engine preserves warm agyConversationId (sessionReset: false)
    const patchRes = await apiJson(baseUrl, `/api/bots/${encodeURIComponent(botId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ model: 'claude-sonnet-5-5-high' }),
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.sessionReset, false);
    assert.equal(patchRes.body.entity.agyConversationId, 'bound-session-1');

    // Switching engine, role, or sandbox still resets agyConversationId and flags sessionReset: true
    const engineSwitchRes = await apiJson(baseUrl, `/api/bots/${encodeURIComponent(botId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ engine: 'local', model: 'qwen3-coder-next' }),
    });
    assert.equal(engineSwitchRes.status, 200);
    assert.equal(engineSwitchRes.body.sessionReset, true);
    assert.equal(engineSwitchRes.body.entity.agyConversationId, null);

    // Chief must stay locked to ACP cloud engine, and tone changes reset bound ACP session
    srv.db.updateBot('chief', { agyConversationId: 'chief-session-1' });
    const chiefToneRes = await apiJson(baseUrl, '/api/bots/chief', {
      method: 'PATCH',
      body: JSON.stringify({ tone: 'Handle is @example_user; read local DB first.' }),
    });
    assert.equal(chiefToneRes.status, 200);
    assert.equal(chiefToneRes.body.sessionReset, true);
    assert.equal(chiefToneRes.body.entity.agyConversationId, null);

    const chiefLockRes = await apiJson(baseUrl, '/api/bots/chief', {
      method: 'PATCH',
      body: JSON.stringify({ engine: 'local', model: 'qwen3-coder-next' }),
    });
    assert.equal(chiefLockRes.status, 400);
    assert.equal(srv.db.getEntity('chief').engine, 'acp');

    // ACP upstream proxy settings API (auto / direct / custom + validation)
    const getProxyRes = await apiJson(baseUrl, '/api/settings/acp-proxy');
    assert.equal(getProxyRes.status, 200);
    assert.equal(getProxyRes.body.mode, 'auto');

    const badProxyRes = await apiJson(baseUrl, '/api/settings/acp-proxy', {
      method: 'PATCH',
      body: JSON.stringify({ mode: 'custom', customUrl: 'ftp://bad.local:21' }),
    });
    assert.equal(badProxyRes.status, 400);

    const directProxyRes = await apiJson(baseUrl, '/api/settings/acp-proxy', {
      method: 'PATCH',
      body: JSON.stringify({ mode: 'direct' }),
    });
    assert.equal(directProxyRes.status, 200);
    assert.equal(directProxyRes.body.mode, 'direct');
    assert.equal(directProxyRes.body.effectiveUrl, '');

    const customProxyRes = await apiJson(baseUrl, '/api/settings/acp-proxy', {
      method: 'PATCH',
      body: JSON.stringify({ mode: 'custom', customUrl: 'http://127.0.0.1:10808' }),
    });
    assert.equal(customProxyRes.status, 200);
    assert.equal(customProxyRes.body.mode, 'custom');
    assert.equal(customProxyRes.body.customUrl, 'http://127.0.0.1:10808');

    // 2. CC ingest to Chief adds summary & increments Chief unread
    const beforeChiefUnread = (await apiJson(baseUrl, '/api/bootstrap')).body.entities.find(
      (e) => e.id === 'chief'
    ).unread;
    const ingestRes = await apiJson(baseUrl, '/api/threads/chief/ingest', {
      method: 'POST',
      body: JSON.stringify({ fromBotId: botId, text: 'All regression checks passed.' }),
    });
    assert.equal(ingestRes.status, 200);
    assert.equal(ingestRes.body.ok, true);
    assert.equal(ingestRes.body.entity.unread, beforeChiefUnread + 1);

    // 3. /reset command clears thread & broadcasts thread_cleared
    const resetCmdRes = await apiJson(baseUrl, `/api/threads/${encodeURIComponent(botId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text: '/reset' }),
    });
    assert.equal(resetCmdRes.status, 200);
    assert.equal(resetCmdRes.body.cleared, true);
    await sse.waitFor(
      (e) => e.event === 'thread_cleared' && e.data.threadId === botId,
      4000,
      'thread_cleared event'
    );
    const msgsAfter = (await apiJson(baseUrl, `/api/threads/${encodeURIComponent(botId)}/messages`)).body.messages;
    assert.equal(msgsAfter.length, 0);

    // 4. Language preference persists across bootstrap
    const langRes = await apiJson(baseUrl, '/api/settings/lang', {
      method: 'POST',
      body: JSON.stringify({ lang: 'zh' }),
    });
    assert.equal(langRes.status, 200);

    // 5. Theme preference validates input, broadcasts SSE, and persists across bootstrap & health
    const badThemeRes = await apiJson(baseUrl, '/api/settings/theme', {
      method: 'POST',
      body: JSON.stringify({ theme: 'solarized' }),
    });
    assert.equal(badThemeRes.status, 400);

    const themeRes = await apiJson(baseUrl, '/api/settings/theme', {
      method: 'POST',
      body: JSON.stringify({ theme: 'light' }),
    });
    assert.equal(themeRes.status, 200);
    assert.equal(themeRes.body.ok, true);
    assert.equal(themeRes.body.theme, 'light');

    await sse.waitFor(
      (e) => e.event === 'theme_updated' && e.data.theme === 'light',
      4000,
      'theme_updated event'
    );

    const bootAfter = await apiJson(baseUrl, '/api/bootstrap');
    assert.equal(bootAfter.body.uiLang, 'zh');
    assert.equal(bootAfter.body.uiTheme, 'light');

    const healthAfter = await apiJson(baseUrl, '/api/health');
    assert.equal(healthAfter.body.uiTheme, 'light');
  } finally {
    sse.close();
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('v0.3.1 native client protocol: QR pairing, token auth, remote enforcement, cookie unlock, revocation, cursor sync, SSE replay & binary uploads', async () => {
  const dataDir = await createTempDir('agy-bot-v031-e2e-');
  const srv = await startServer({
    port: 0,
    standalonePort: 0,
    dataDir,
    mockEngine: true,
    sseReplayBufferSize: 10,
    pairingRateMaxAttempts: 4,
    execFileImpl: (bin, args, _opts, cb) => {
      if (Array.isArray(args) && args[0] === 'serve') {
        cb(
          null,
          JSON.stringify({
            Web: {
              'mock-mac.tail9999.ts.net:8790': {
                Handlers: { '/': { Proxy: `http://127.0.0.1:${srv.port}` } },
              },
            },
          })
        );
        return;
      }
      cb(new Error('not found'));
    },
  });

  const baseUrl = srv.url.replace(/\/$/, '');
  const parsedBase = new URL(baseUrl);

  const rawHttpRequest = (reqPath, { method = 'GET', headers = {}, body = null } = {}) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: parsedBase.hostname,
          port: parsedBase.port,
          path: reqPath,
          method,
          headers,
        },
        (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            const raw = Buffer.concat(chunks).toString('utf8');
            let json = null;
            try {
              json = raw ? JSON.parse(raw) : null;
            } catch {
              json = { raw };
            }
            resolve({ status: res.statusCode, headers: res.headers, body: json });
          });
        }
      );
      req.on('error', reject);
      if (body !== null && body !== undefined) req.write(body);
      req.end();
    });

  const openAuthSse = (reqPath, headers = {}) =>
    new Promise((resolve, reject) => {
      const events = [];
      let buffer = '';
      let ended = false;
      const req = http.get(
        {
          hostname: parsedBase.hostname,
          port: parsedBase.port,
          path: reqPath,
          headers: { Accept: 'text/event-stream', ...headers },
        },
        (res) => {
          if (res.statusCode !== 200) {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
            return;
          }
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            buffer += chunk;
            const frames = buffer.split('\n\n');
            buffer = frames.pop() ?? '';
            for (const frame of frames) {
              let id = null;
              let eventName = 'message';
              const dataLines = [];
              for (const line of frame.split('\n').map((l) => l.trimEnd())) {
                if (!line || line.startsWith(':')) continue;
                if (line.startsWith('id:')) id = line.slice(3).trim();
                else if (line.startsWith('event:')) eventName = line.slice(6).trim();
                else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
              }
              if (dataLines.length) {
                let data = dataLines.join('\n');
                try { data = JSON.parse(data); } catch {}
                events.push({ id, event: eventName, data });
              }
            }
          });
          res.on('end', () => { ended = true; });
          resolve({
            status: 200,
            events,
            isEnded: () => ended,
            close: () => { try { req.destroy(); res.destroy(); } catch {} },
          });
        }
      );
      req.on('error', reject);
    });

  const remoteHeaders = {
    Host: 'mock-mac.tail9999.ts.net:8790',
    'X-Forwarded-For': '100.64.0.42',
    'X-Forwarded-Proto': 'https',
  };

  let nativeSse = null;
  let replaySse = null;

  try {
    // 1. /api/health reports protocolVersion & capabilities
    const healthLocal = await apiJson(baseUrl, '/api/health');
    assert.equal(healthLocal.status, 200);
    assert.equal(healthLocal.body.protocolVersion, 1);
    assert.equal(healthLocal.body.authMode, 'remote_optional');
    assert.equal(healthLocal.body.isLocalHost, true);
    assert.ok(healthLocal.body.capabilities.includes('pairing_qr'));
    assert.ok(healthLocal.body.capabilities.includes('incremental_sync'));
    assert.ok(healthLocal.body.capabilities.includes('binary_uploads'));

    // 2. Host-local pairing info detects mocked Tailscale Serve HTTPS URL
    const pairInfo = await apiJson(baseUrl, '/api/pairing/info');
    assert.equal(pairInfo.status, 200);
    assert.equal(pairInfo.body.tailscaleServeConfigured, true);
    assert.equal(pairInfo.body.recommendedUrl, 'https://mock-mac.tail9999.ts.net:8790');

    // 3. Host generates a one-time pairing QR code
    const genCode = await apiJson(baseUrl, '/api/pairing/codes', {
      method: 'POST',
      body: JSON.stringify({ url: pairInfo.body.recommendedUrl }),
    });
    assert.equal(genCode.status, 201);
    assert.match(genCode.body.uri, /^agybot:\/\/pair\?v=1&/);
    assert.match(genCode.body.qrSvg, /^<svg /);

    // 4. Remote native client exchanges pairing code (without browser Origin header)
    const exchanged = await rawHttpRequest('/api/pairing/exchange', {
      method: 'POST',
      headers: { ...remoteHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: genCode.body.code, deviceName: 'iPhone 17 Pro', platform: 'ios' }),
    });
    assert.equal(exchanged.status, 201);
    assert.match(exchanged.body.token, /^agy_tok_/);
    assert.equal(exchanged.body.device.name, 'iPhone 17 Pro');
    const iosToken = exchanged.body.token;
    const iosTokenId = exchanged.body.device.id;

    // Replay of same pairing code fails with 409 CODE_CONSUMED
    const replayEx = await rawHttpRequest('/api/pairing/exchange', {
      method: 'POST',
      headers: { ...remoteHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: genCode.body.code, deviceName: 'Evil', platform: 'ios' }),
    });
    assert.equal(replayEx.status, 409);
    assert.equal(replayEx.body.code, 'CODE_CONSUMED');

    // 5. Switch auth mode to remote_required from host
    const strictRes = await apiJson(baseUrl, '/api/settings/auth', {
      method: 'PATCH',
      body: JSON.stringify({ mode: 'remote_required' }),
    });
    assert.equal(strictRes.status, 200);
    assert.equal(strictRes.body.mode, 'remote_required');

    // Unauthenticated remote requests are blocked (401), health is redacted, localhost stays open
    const unauthRemoteBoot = await rawHttpRequest('/api/bootstrap', { headers: remoteHeaders });
    assert.equal(unauthRemoteBoot.status, 401);
    assert.equal(unauthRemoteBoot.body.code, 'AUTH_REQUIRED');

    const unauthRemoteSse = await openAuthSse('/api/events', remoteHeaders);
    assert.equal(unauthRemoteSse.status, 401);

    const redactedHealth = await rawHttpRequest('/api/health', { headers: remoteHeaders });
    assert.equal(redactedHealth.status, 200);
    assert.equal(redactedHealth.body.authRequired, true);
    assert.equal(redactedHealth.body.authenticated, false);
    assert.equal(redactedHealth.body.acpBin, undefined);

    const localStillOpen = await apiJson(baseUrl, '/api/bootstrap?messagesLimit=0');
    assert.equal(localStillOpen.status, 200);
    assert.equal(localStillOpen.body.messagesByThread.chief.length, 0);
    assert.ok(localStillOpen.body.threadMeta.chief.totalCount >= 1);

    // 6. Authenticated remote native client succeeds with Bearer & X-Agy-Bot-Token (no Origin)
    const bearerHeaders = { ...remoteHeaders, Authorization: `Bearer ${iosToken}` };
    const nativeBoot = await rawHttpRequest('/api/bootstrap?messagesLimit=5', { headers: bearerHeaders });
    assert.equal(nativeBoot.status, 200);
    assert.equal(nativeBoot.body.auth.authenticated, true);
    assert.equal(nativeBoot.body.auth.via, 'header');
    assert.equal(nativeBoot.body.auth.device.id, iosTokenId);

    const customHdrRes = await rawHttpRequest('/api/auth/status', {
      headers: { ...remoteHeaders, 'X-Agy-Bot-Token': iosToken },
    });
    assert.equal(customHdrRes.status, 200);
    assert.equal(customHdrRes.body.authenticated, true);

    // Remote client with valid token STILL cannot access host-only management routes (403 HOST_ONLY)
    const remoteHostOnly = await rawHttpRequest('/api/pairing/codes', {
      method: 'POST',
      headers: { ...bearerHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(remoteHostOnly.status, 403);
    assert.equal(remoteHostOnly.body.code, 'HOST_ONLY');

    // 7. Native raw binary upload (PNG) + message send without Origin header
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
    ]);
    const binUpload = await rawHttpRequest('/api/uploads?name=native-shot.png', {
      method: 'POST',
      headers: { ...bearerHeaders, 'Content-Type': 'image/png' },
      body: pngBytes,
    });
    assert.equal(binUpload.status, 201);
    assert.equal(binUpload.body.attachment.kind, 'image');
    assert.equal(binUpload.body.attachment.name, 'native-shot.png');
    assert.equal(binUpload.body.attachment.size, pngBytes.length);

    // Native client can fetch uploaded image via /api/media with Bearer header
    const mediaFetch = await rawHttpRequest(
      `/api/media?path=${encodeURIComponent(binUpload.body.attachment.path)}`,
      { headers: bearerHeaders }
    );
    assert.equal(mediaFetch.status, 200);
    assert.equal(mediaFetch.headers['content-type'], 'image/png');

    // 8. Cursor pagination & global /api/sync delta
    const syncStart = nativeBoot.body.syncCursor;
    const msgA = srv.db.addMessage({ threadId: 'chief', role: 'user', text: 'sync-msg-a' });
    const msgB = srv.db.addMessage({ threadId: 'chief', role: 'bot', text: 'sync-msg-b-draft' });
    const msgC = srv.db.addMessage({ threadId: 'chief', role: 'user', text: 'sync-msg-c' });
    srv.db.updateMessage(msgB.id, { text: 'sync-msg-b-final' });

    const pageLatest = await rawHttpRequest('/api/threads/chief/messages?limit=2', { headers: bearerHeaders });
    assert.equal(pageLatest.status, 200);
    assert.deepEqual(pageLatest.body.messages.map((m) => m.id), [msgB.id, msgC.id]);
    assert.equal(pageLatest.body.hasMoreBefore, true);

    const pageOlder = await rawHttpRequest(
      `/api/threads/chief/messages?before=${encodeURIComponent(pageLatest.body.oldestCursor)}&limit=2`,
      { headers: bearerHeaders }
    );
    assert.equal(pageOlder.status, 200);
    assert.equal(pageOlder.body.messages.at(-1).id, msgA.id);

    const syncRes = await rawHttpRequest(`/api/sync?since=${syncStart}&limit=50`, { headers: bearerHeaders });
    assert.equal(syncRes.status, 200);
    const syncedById = new Map(syncRes.body.messages.map((m) => [m.id, m]));
    assert.equal(syncedById.get(msgB.id).text, 'sync-msg-b-final');
    assert.ok(syncedById.has(msgA.id) && syncedById.has(msgC.id));

    // 9. SSE replay via Last-Event-ID + live revocation disconnect
    nativeSse = await openAuthSse('/api/events?clientId=ios-1', bearerHeaders);
    assert.equal(nativeSse.status, 200);
    await new Promise((r) => setTimeout(r, 40));
    const readyEv = nativeSse.events.find((e) => e.event === 'ready');
    assert.ok(readyEv);
    const baselineEventId = readyEv.data.latestEventId;

    srv.sseHub.broadcast('theme_updated', { theme: 'light' });
    srv.sseHub.broadcast('theme_updated', { theme: 'dark' });

    replaySse = await openAuthSse('/api/events?clientId=ios-2', {
      ...bearerHeaders,
      'Last-Event-ID': String(baselineEventId),
    });
    assert.equal(replaySse.status, 200);
    await new Promise((r) => setTimeout(r, 50));
    const replayReady = replaySse.events.find((e) => e.event === 'ready');
    assert.equal(replayReady.data.replayed, 2);
    assert.equal(replayReady.data.syncRequired, false);

    // 10. PWA cookie unlock flow via POST /api/auth/session + CSRF protection + logout
    const manualTokRes = await apiJson(baseUrl, '/api/auth/tokens', {
      method: 'POST',
      body: JSON.stringify({ name: 'Safari PWA', platform: 'web' }),
    });
    assert.equal(manualTokRes.status, 201);

    const cookieLogin = await rawHttpRequest('/api/auth/session', {
      method: 'POST',
      headers: {
        ...remoteHeaders,
        Origin: 'https://mock-mac.tail9999.ts.net:8790',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ token: manualTokRes.body.token }),
    });
    assert.equal(cookieLogin.status, 200);
    const setCookie = String(cookieLogin.headers['set-cookie'] || '');
    assert.match(setCookie, /agy_bot_session=/);
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /SameSite=Strict/i);
    assert.match(setCookie, /Secure/i);
    const cookiePair = setCookie.split(';')[0];

    const cookieBoot = await rawHttpRequest('/api/bootstrap?messagesLimit=1', {
      headers: { ...remoteHeaders, Cookie: cookiePair },
    });
    assert.equal(cookieBoot.status, 200);
    assert.equal(cookieBoot.body.auth.via, 'cookie');

    // Cross-origin POST with cookie is STILL blocked by CSRF Origin guard
    const csrfBlocked = await rawHttpRequest('/api/settings/theme', {
      method: 'POST',
      headers: {
        ...remoteHeaders,
        Cookie: cookiePair,
        Origin: 'https://evil.example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ theme: 'light' }),
    });
    assert.equal(csrfBlocked.status, 403);

    const logoutRes = await rawHttpRequest('/api/auth/logout', {
      method: 'POST',
      headers: {
        ...remoteHeaders,
        Cookie: cookiePair,
        Origin: 'https://mock-mac.tail9999.ts.net:8790',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    });
    assert.equal(logoutRes.status, 200);
    assert.match(String(logoutRes.headers['set-cookie'] || ''), /Max-Age=0/i);

    // 10b. POST /api/threads/chief/read always returns enriched entity.contextUsage (never wipes context meter to 0%)
    const markReadRes = await rawHttpRequest('/api/threads/chief/read', {
      method: 'POST',
      headers: { ...bearerHeaders, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(markReadRes.status, 200);
    assert.ok(markReadRes.body?.entity?.contextUsage, 'markRead must preserve contextUsage on entity payload');
    assert.ok(markReadRes.body.entity.contextUsage.windowSize >= 4096);

    // 11. Host revokes iOS token -> live SSE gets auth_revoked & closes, next REST returns 401
    const revokeRes = await apiJson(baseUrl, `/api/auth/tokens/${encodeURIComponent(iosTokenId)}`, {
      method: 'DELETE',
    });
    assert.equal(revokeRes.status, 200);
    assert.ok(revokeRes.body.disconnectedSse >= 2);
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(nativeSse.events.some((e) => e.event === 'auth_revoked'));

    const postRevoke = await rawHttpRequest('/api/bootstrap', { headers: bearerHeaders });
    assert.equal(postRevoke.status, 401);
    assert.equal(postRevoke.body.code, 'INVALID_TOKEN');

    // 12. Rate limiting after repeated invalid pairing attempts
    const badHeaders = {
      Host: 'mock-mac.tail9999.ts.net:8790',
      'X-Forwarded-For': '100.64.0.99',
      'Content-Type': 'application/json',
    };
    for (let i = 0; i < 4; i += 1) {
      const r = await rawHttpRequest('/api/pairing/exchange', {
        method: 'POST',
        headers: badHeaders,
        body: JSON.stringify({ code: 'AAAA-BBBB-CCCC' }),
      });
      assert.equal(r.status, 401);
    }
    const rateLimited = await rawHttpRequest('/api/pairing/exchange', {
      method: 'POST',
      headers: badHeaders,
      body: JSON.stringify({ code: 'AAAA-BBBB-CCCC' }),
    });
    assert.equal(rateLimited.status, 429);
    assert.equal(rateLimited.body.code, 'RATE_LIMITED');
  } finally {
    nativeSse?.close();
    replaySse?.close();
    await srv.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('Persistent Always-Allow tool grants: preview, fail-closed reject, sibling flush, auto-grant, sync, and immediate revoke', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-bot-perm-grants-e2e-'));
  const dataDir = path.join(tempDir, 'data');
  const mockAcpBin = path.join(tempDir, 'mock-acp-grants.mjs');

  await fs.writeFile(
    mockAcpBin,
    `#!/usr/bin/env node
import readline from 'node:readline';
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
let sessSeq = 0;
let permSeq = 0;
const pendingPerm = new Map();
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\\n'); }

rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ jsonrpc: '2.0', id: msg.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true } } });
  } else if (msg.method === 'session/new') {
    const sid = 'sess-grant-' + (++sessSeq);
    send({ jsonrpc: '2.0', id: msg.id, result: { sessionId: sid, models: { currentModelId: 'gemini-4-neon-high' }, modes: { currentModeId: 'auto' } } });
  } else if (msg.method === 'session/resume' || msg.method === 'session/load') {
    send({ jsonrpc: '2.0', id: msg.id, error: { code: -32001, message: 'session not found' } });
  } else if (msg.method === 'session/set_model' || msg.method === 'session/set_mode') {
    send({ jsonrpc: '2.0', id: msg.id, result: {} });
  } else if (msg.method === 'session/prompt') {
    const sid = msg.params.sessionId;
    const text = msg.params.prompt?.[0]?.text || '';
    const permId = ++permSeq;
    pendingPerm.set(permId, { promptId: msg.id, sid });
    const cmd = text.includes('GMAIL') ? 'gmail search "is:unread"' : 'gcalendar events list';
    send({
      jsonrpc: '2.0',
      id: permId,
      method: 'session/request_permission',
      params: {
        sessionId: sid,
        toolCall: { toolCallId: 'tc_' + permId, name: 'run_command', kind: 'execute', title: 'Run CLI', rawInput: { CommandLine: cmd } },
        options: [
          { optionId: 'allow_once', name: 'Allow once', kind: 'allow_once' },
          { optionId: 'allow_always', name: 'Allow always', kind: 'allow_always' },
          { optionId: 'reject_once', name: 'Reject', kind: 'reject_once' }
        ]
      }
    });
  } else if (msg.id && pendingPerm.has(msg.id)) {
    const { promptId, sid } = pendingPerm.get(msg.id);
    pendingPerm.delete(msg.id);
    const chosen = msg.result?.outcome?.optionId || 'cancelled';
    send({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: sid, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'OUTCOME:' + chosen } } } });
    send({ jsonrpc: '2.0', id: promptId, result: { stopReason: 'end_turn' } });
  }
});
`,
    { mode: 0o755 }
  );

  const acpLauncher = process.platform === 'win32' ? path.join(tempDir, 'mock-acp-grants.cmd') : mockAcpBin;
  if (process.platform === 'win32') {
    await fs.writeFile(acpLauncher, `@echo off\r\n"${process.execPath}" "${mockAcpBin}" %*\r\n`, 'utf8');
  }

  const prevBin = process.env.AGY_BOT_ACP_BIN;
  const prevArgs = process.env.AGY_BOT_ACP_ARGS;
  await closeAcpClient();
  process.env.AGY_BOT_ACP_BIN = acpLauncher;
  process.env.AGY_BOT_ACP_ARGS = '[]';

  const srv = await startServer({ port: 0, standalonePort: 0, dataDir, mockEngine: false });
  const baseUrl = `http://127.0.0.1:${srv.port}`;
  const sse = connectSseClient(baseUrl);

  try {
    await sse.connected;

    // Create a specialist bot + group for cross-thread / sibling permission flush testing
    const botRes = await apiJson(baseUrl, '/api/bots', {
      method: 'POST',
      body: JSON.stringify({ name: 'Traveler', role: 'Travel', engine: 'acp', model: 'gemini-4-hydrogen-high' }),
    });
    assert.equal(botRes.status, 201);
    const travelBotId = botRes.body.entity.id;

    // 1. Rejecting or cancelling with remember: true MUST NOT persist any grant
    await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'Check calendar #1', lang: 'en' }),
    });
    const perm1 = await sse.waitFor((e) => e.event === 'permission_request', 5000, 'perm1');
    assert.equal(perm1.data.grantPreview?.signature, 'cmd:gcalendar');
    assert.equal(perm1.data.grantPreview?.displayLabel, 'gcalendar');

    const badOptRes = await apiJson(baseUrl, `/api/permissions/${encodeURIComponent(perm1.data.id)}`, {
      method: 'POST',
      body: JSON.stringify({ optionId: 'bogus_opt', remember: true }),
    });
    assert.equal(badOptRes.status, 400);

    const rejectRememberRes = await apiJson(baseUrl, `/api/permissions/${encodeURIComponent(perm1.data.id)}`, {
      method: 'POST',
      body: JSON.stringify({ optionId: 'reject_once', remember: true }),
    });
    assert.equal(rejectRememberRes.status, 200);
    assert.equal(rejectRememberRes.body.grant, undefined);

    const grantsAfterReject = await apiJson(baseUrl, '/api/settings/permission-grants');
    assert.deepEqual(grantsAfterReject.body.grants, []);

    await sse.waitFor(
      (e) => e.event === 'message_added' && e.data.threadId === 'chief' && e.data.message.role === 'bot' && e.data.message.text.includes('OUTCOME:reject_once'),
      5000,
      'reply after reject_once'
    );

    // 2. Two concurrent pending gcalendar permissions -> approving first with allow_always flushes second & sends allow_once to ACP
    await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'Check calendar #2', lang: 'en' }),
    });
    const permChief = await sse.waitFor(
      (e) => e.event === 'permission_request' && e.data.id !== perm1.data.id && e.data.threadId === 'chief',
      5000,
      'permChief'
    );

    await apiJson(baseUrl, `/api/threads/${encodeURIComponent(travelBotId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text: 'Check calendar #3', lang: 'en' }),
    });
    const permTravel = await sse.waitFor(
      (e) => e.event === 'permission_request' && e.data.threadId === travelBotId,
      5000,
      'permTravel'
    );

    const approveAlwaysRes = await apiJson(baseUrl, `/api/permissions/${encodeURIComponent(permChief.data.id)}`, {
      method: 'POST',
      body: JSON.stringify({ optionId: 'allow_always', remember: true, scope: 'global' }),
    });
    assert.equal(approveAlwaysRes.status, 200);
    assert.equal(approveAlwaysRes.body.grant?.signature, 'cmd:gcalendar');
    assert.equal(approveAlwaysRes.body.grant?.hitCount, 1);

    await sse.waitFor(
      (e) => e.event === 'permission_auto_granted' && e.data.threadId === travelBotId && e.data.signature === 'cmd:gcalendar',
      5000,
      'sibling flush auto-grant'
    );
    await sse.waitFor(
      (e) => e.event === 'permission_grants_changed' && Array.isArray(e.data.grants) && e.data.grants.length === 1,
      5000,
      'permission_grants_changed'
    );
    await sse.waitFor(
      (e) => e.event === 'message_added' && e.data.threadId === 'chief' && e.data.message.role === 'bot' && e.data.message.text.includes('OUTCOME:allow_once'),
      5000,
      'chief reply sent allow_once to ACP'
    );

    // 3. Subsequent turn after /new session auto-grants with zero permission_request
    await apiJson(baseUrl, '/api/bots/chief/sessions/new', { method: 'POST', body: '{}' });
    const permCountBefore = sse.events.filter((e) => e.event === 'permission_request').length;
    await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'Check calendar #4', lang: 'en' }),
    });
    await sse.waitFor(
      (e) => e.event === 'permission_auto_granted' && e.data.threadId === 'chief' && e.data.hitCount === 2,
      5000,
      'subsequent auto-grant hitCount=2'
    );
    const permCountAfter = sse.events.filter((e) => e.event === 'permission_request').length;
    assert.equal(permCountAfter, permCountBefore);

    // 4. Thread-scoped grant isolates other threads
    await apiJson(baseUrl, `/api/threads/${encodeURIComponent(travelBotId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({ text: 'Check GMAIL #1', lang: 'en' }),
    });
    const permGmailTravel = await sse.waitFor(
      (e) => e.event === 'permission_request' && e.data.threadId === travelBotId && e.data.grantPreview?.signature === 'cmd:gmail',
      5000,
      'permGmailTravel'
    );
    const threadGrantRes = await apiJson(baseUrl, `/api/permissions/${encodeURIComponent(permGmailTravel.data.id)}`, {
      method: 'POST',
      body: JSON.stringify({ optionId: 'allow_once', remember: true, scope: 'thread' }),
    });
    assert.equal(threadGrantRes.status, 200);
    assert.equal(threadGrantRes.body.grant?.scope, 'thread');
    assert.equal(threadGrantRes.body.grant?.scopeId, travelBotId);

    // Chief should STILL prompt for gmail because grant is scoped to travelBotId
    await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'Check GMAIL #2', lang: 'en' }),
    });
    const permGmailChief = await sse.waitFor(
      (e) => e.event === 'permission_request' && e.data.threadId === 'chief' && e.data.grantPreview?.signature === 'cmd:gmail',
      5000,
      'permGmailChief still prompts'
    );
    await apiJson(baseUrl, `/api/permissions/${encodeURIComponent(permGmailChief.data.id)}`, {
      method: 'POST',
      body: JSON.stringify({ cancelled: true, remember: true }),
    });

    // 5. Bootstrap and Sync expose permissionGrants
    const bootRes = await apiJson(baseUrl, '/api/bootstrap?messagesLimit=10');
    assert.equal(bootRes.status, 200);
    assert.equal(bootRes.body.permissionGrants.length, 2);

    const syncRes = await apiJson(baseUrl, '/api/sync?since=0&limit=50');
    assert.equal(syncRes.status, 200);
    assert.equal(syncRes.body.permissionGrants.length, 2);

    // 6. Revoking grant immediately restores prompting; unknown id returns 404; clear all deletes remainder
    const missingDel = await apiJson(baseUrl, '/api/settings/permission-grants/nonexistent', { method: 'DELETE' });
    assert.equal(missingDel.status, 404);

    const gcalGrantId = approveAlwaysRes.body.grant.id;
    const delRes = await apiJson(baseUrl, `/api/settings/permission-grants/${encodeURIComponent(gcalGrantId)}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);

    await apiJson(baseUrl, '/api/threads/chief/messages', {
      method: 'POST',
      body: JSON.stringify({ text: 'Check calendar #5 after revoke', lang: 'en' }),
    });
    const permAfterRevoke = await sse.waitFor(
      (e) => e.event === 'permission_request' && e.data.threadId === 'chief' && e.data.grantPreview?.signature === 'cmd:gcalendar' && e.data.id !== permChief.data.id,
      5000,
      'prompt restored after revoke'
    );
    await apiJson(baseUrl, `/api/permissions/${encodeURIComponent(permAfterRevoke.data.id)}`, {
      method: 'POST',
      body: JSON.stringify({ optionId: 'allow_once' }),
    });

    const clearRes = await apiJson(baseUrl, '/api/settings/permission-grants', { method: 'DELETE' });
    assert.equal(clearRes.status, 200);
    assert.equal(clearRes.body.deleted, 1);
  } finally {
    sse.close();
    await srv.close();
    await closeAcpClient();
    if (prevBin === undefined) delete process.env.AGY_BOT_ACP_BIN;
    else process.env.AGY_BOT_ACP_BIN = prevBin;
    if (prevArgs === undefined) delete process.env.AGY_BOT_ACP_ARGS;
    else process.env.AGY_BOT_ACP_ARGS = prevArgs;
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
