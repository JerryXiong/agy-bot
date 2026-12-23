import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  canonicalizeToolCallKey,
  executeLocalTool,
  formatLocalToolSummary,
  getLocalToolDefinitions,
} from '../server/local-tools.mjs';
import {
  clearLocalToolCapabilityCache,
  detectStreamingRepetition,
  runLocalTurn,
} from '../server/engine-local.mjs';
import { createDatabase } from '../server/db.mjs';
import { createOrchestrator } from '../server/orchestrator.mjs';
import { createSseHub } from '../server/sse-hub.mjs';

async function createTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

test('detectStreamingRepetition ignores short text/dividers and catches consecutive & block loops', () => {
  // Short strings (including existing endless timeout test pattern) must NOT trigger
  assert.equal(detectStreamingRepetition('loop '.repeat(5)).detected, false);
  assert.equal(detectStreamingRepetition('loop '.repeat(30)).detected, false);

  // Markdown dividers / whitespace must NOT trigger
  assert.equal(detectStreamingRepetition('----'.repeat(150)).detected, false);
  assert.equal(detectStreamingRepetition('    \n'.repeat(120)).detected, false);

  // Rule A: Consecutive periodic suffix loop (>= 5 repeats, >= 240 chars, total >= 480 chars)
  const unit = 'This sentence repeats endlessly inside the stream. ';
  assert.ok(unit.length * 6 >= 240);
  const consecutiveText = `Initial setup text.\n${unit.repeat(10)}`;
  assert.ok(consecutiveText.length >= 480);
  const consRes = detectStreamingRepetition(consecutiveText, { isThinking: true });
  assert.equal(consRes.detected, true);
  assert.equal(consRes.kind, 'consecutive');

  // Rule B: Non-periodic multi-paragraph thinking loop (NemoChonk-style with varied fillers)
  const pA = '我记得令狐冲与东方不败比武，令狐冲胜？东方不败败后，令狐冲被东方不败的手下打败？这显然是幻觉。';
  const pB = '我需要打破循环，回忆真实文本。让我从另一个角度回忆：原著中令狐冲与东方不败比武究竟如何？';
  const pC = '实际上，原著里东厂太监并没有与令狐冲比武，但模型反复试图回忆不存在的场景并陷入了死循环。';
  const alternating = [
    pA, '过渡一', pB, pC,
    pA, '过渡二：换个思路', pB, pC,
    pA, '过渡三：再核对一次', pB, pC,
    pA, '过渡四：仍然不确定', pB, pC,
    pA, '过渡五：继续检查上下文', pB, pC,
    pA, '过渡六：检查结尾片段', pB, pC,
    pA, '过渡七：准备再试一次', pB, pC,
  ].join('\n\n');
  assert.ok(alternating.length >= 900);
  const blockRes = detectStreamingRepetition(alternating, { isThinking: true });
  assert.equal(blockRes.detected, true);
  assert.equal(blockRes.kind, 'block');
});

test('local-tools.mjs supports read-only tools, HTML stripping web_fetch_detail, and sandbox/permission enforcement', async () => {
  const tmpDir = await createTempDir('agy-bot-local-tools-');
  const webServer = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<html><head><style>.a{color:red}</style><script>alert(1)</script></head><body><h1>Hello</h1><p>World &amp; Friends</p></body></html>');
  });
  await new Promise((resolve) => webServer.listen(0, '127.0.0.1', resolve));
  const webPort = webServer.address().port;

  try {
    // Verify tool definition scoping
    const roDefs = getLocalToolDefinitions({ sandbox: true, webSearchAvailable: false, allowMutations: true });
    const roNames = roDefs.map((d) => d.function.name);
    assert.ok(roNames.includes('read_file'));
    assert.ok(roNames.includes('list_dir'));
    assert.ok(roNames.includes('find_by_name'));
    assert.ok(roNames.includes('grep_search'));
    assert.ok(roNames.includes('web_fetch_detail'));
    assert.ok(!roNames.includes('web_search'));
    assert.ok(!roNames.includes('write_file'));
    assert.ok(!roNames.includes('edit_file'));
    assert.ok(!roNames.includes('run_command'));

    const rwDefs = getLocalToolDefinitions({ sandbox: false, webSearchAvailable: true, allowMutations: true });
    const rwNames = rwDefs.map((d) => d.function.name);
    assert.ok(rwNames.includes('web_search'));
    assert.ok(rwNames.includes('write_file'));
    assert.ok(rwNames.includes('edit_file'));
    assert.ok(rwNames.includes('run_command'));

    // Canonical key ordering stability
    assert.equal(
      canonicalizeToolCallKey('read_file', JSON.stringify({ end_line: 10, path: 'a.txt', start_line: 1 })),
      canonicalizeToolCallKey('read_file', JSON.stringify({ path: 'a.txt', start_line: 1, end_line: 10 }))
    );
    assert.match(formatLocalToolSummary('run_command', { command: 'echo hi' }), /echo hi/);

    // Setup fixture files
    await fs.writeFile(path.join(tmpDir, 'notes.txt'), 'alpha\nbeta\ngamma\ndelta\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'binary.dat'), Buffer.from([0x01, 0x00, 0x02, 0x03]));
    await fs.mkdir(path.join(tmpDir, 'sub'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'sub', 'code.mjs'), 'export const answer = 42;\n', 'utf8');
    await fs.mkdir(path.join(tmpDir, 'node_modules'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'node_modules', 'skip.mjs'), 'answer = 99;\n', 'utf8');
    const longLines = Array.from({ length: 450 }, (_, i) => `row_${i + 1}: ${'x'.repeat(25)}`).join('\n');
    await fs.writeFile(path.join(tmpDir, 'long.txt'), longLines, 'utf8');

    // read_file range
    const rf = await executeLocalTool({
      name: 'read_file',
      rawArgs: { path: 'notes.txt', start_line: 2, end_line: 3 },
      cwd: tmpDir,
      sandbox: true,
    });
    assert.match(rf, /L2: beta/);
    assert.match(rf, /L3: gamma/);
    assert.doesNotMatch(rf, /L1: alpha/);

    // read_file binary rejection
    const binRes = JSON.parse(await executeLocalTool({
      name: 'read_file',
      rawArgs: { path: 'binary.dat' },
      cwd: tmpDir,
      sandbox: true,
    }));
    assert.equal(binRes.ok, false);
    assert.match(binRes.error, /Binary/i);

    // read_file truncation
    const longRes = await executeLocalTool({
      name: 'read_file',
      rawArgs: { path: 'long.txt', start_line: 1, end_line: 400 },
      cwd: tmpDir,
      sandbox: true,
    });
    assert.match(longRes, /truncated/i);

    // list_dir
    const ld = await executeLocalTool({
      name: 'list_dir',
      rawArgs: { path: '.' },
      cwd: tmpDir,
      sandbox: true,
    });
    assert.match(ld, /\[dir\] sub\//);
    assert.match(ld, /notes\.txt/);

    // find_by_name skips node_modules
    const fbn = await executeLocalTool({
      name: 'find_by_name',
      rawArgs: { path: '.', pattern: '*.mjs' },
      cwd: tmpDir,
      sandbox: true,
    });
    assert.match(fbn, /sub\/code\.mjs/);
    assert.doesNotMatch(fbn, /node_modules/);

    // grep_search skips node_modules and finds match
    const gs = await executeLocalTool({
      name: 'grep_search',
      rawArgs: { query: 'answer', path: '.' },
      cwd: tmpDir,
      sandbox: true,
    });
    assert.match(gs, /sub\/code\.mjs:1: export const answer = 42;/);
    assert.doesNotMatch(gs, /node_modules/);

    // web_fetch_detail HTML stripping
    const wf = await executeLocalTool({
      name: 'web_fetch_detail',
      rawArgs: { url: `http://127.0.0.1:${webPort}/page` },
      cwd: tmpDir,
      sandbox: true,
    });
    assert.match(wf, /Hello/);
    assert.match(wf, /World & Friends/);
    assert.doesNotMatch(wf, /alert\(1\)|color:red|<html>/i);

    // Fail-closed sandbox blocks mutations even if invoked directly
    for (const mutName of ['write_file', 'edit_file', 'run_command']) {
      const blocked = JSON.parse(await executeLocalTool({
        name: mutName,
        rawArgs: mutName === 'run_command'
          ? { command: 'echo blocked' }
          : mutName === 'write_file'
            ? { path: 'x.txt', content: 'hi' }
            : { path: 'notes.txt', target: 'alpha', replacement: 'ALPHA' },
        cwd: tmpDir,
        sandbox: true,
      }));
      assert.equal(blocked.ok, false);
      assert.equal(blocked.sandbox_blocked, true);
    }

    // Permission-gated mutations (deny + allow + pause/resume callbacks)
    let waitTransitions = [];
    const deniedWrite = JSON.parse(await executeLocalTool({
      name: 'write_file',
      rawArgs: { path: 'created.txt', content: 'secret' },
      cwd: tmpDir,
      sandbox: false,
      onBeforeExternalWait: () => waitTransitions.push('pause'),
      onAfterExternalWait: () => waitTransitions.push('resume'),
      onPermissionRequest: async () => ({ optionId: 'reject_once' }),
    }));
    assert.equal(deniedWrite.ok, false);
    assert.equal(deniedWrite.denied, true);
    assert.deepEqual(waitTransitions, ['pause', 'resume']);

    waitTransitions = [];
    const allowedWrite = JSON.parse(await executeLocalTool({
      name: 'write_file',
      rawArgs: { path: 'created.txt', content: 'hello world' },
      cwd: tmpDir,
      sandbox: false,
      onBeforeExternalWait: () => waitTransitions.push('pause'),
      onAfterExternalWait: () => waitTransitions.push('resume'),
      onPermissionRequest: async () => ({ optionId: 'allow_once' }),
    }));
    assert.equal(allowedWrite.ok, true);
    assert.equal(await fs.readFile(path.join(tmpDir, 'created.txt'), 'utf8'), 'hello world');
    assert.deepEqual(waitTransitions, ['pause', 'resume']);

    const allowedEdit = JSON.parse(await executeLocalTool({
      name: 'edit_file',
      rawArgs: { path: 'created.txt', target: 'world', replacement: 'agy' },
      cwd: tmpDir,
      sandbox: false,
      onPermissionRequest: async () => ({ optionId: 'allow_once' }),
    }));
    assert.equal(allowedEdit.ok, true);
    assert.equal(await fs.readFile(path.join(tmpDir, 'created.txt'), 'utf8'), 'hello agy');

    const deniedCmd = JSON.parse(await executeLocalTool({
      name: 'run_command',
      rawArgs: { command: 'echo denied' },
      cwd: tmpDir,
      sandbox: false,
      onPermissionRequest: async () => ({ optionId: 'reject_once' }),
    }));
    assert.equal(deniedCmd.ok, false);
    assert.equal(deniedCmd.denied, true);

    const allowedCmd = await executeLocalTool({
      name: 'run_command',
      rawArgs: { command: 'echo ok-from-cmd' },
      cwd: tmpDir,
      sandbox: false,
      onPermissionRequest: async ({ toolCall }) => {
        assert.equal(toolCall.name, 'run_command');
        assert.equal(toolCall.rawInput.command, 'echo ok-from-cmd');
        return { optionId: 'allow_once' };
      },
    });
    assert.match(allowedCmd, /ok-from-cmd/);
  } finally {
    await new Promise((resolve) => webServer.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('engine-local.mjs handles multi-round tools, 400 tools fallback cache, duplicate blocking, repetition fuse, and finish_reason=length', async () => {
  clearLocalToolCapabilityCache();
  const tmpDir = await createTempDir('agy-bot-local-engine-');
  await fs.writeFile(path.join(tmpDir, 'info.txt'), 'Project secret code: 778899\n', 'utf8');

  let scenario = 'tool_roundtrip';
  let requestLog = [];

  const server = http.createServer((req, res) => {
    let rawBody = '';
    req.on('data', (chunk) => {
      rawBody += chunk;
    });
    req.on('end', () => {
      const payload = JSON.parse(rawBody || '{}');
      requestLog.push(payload);

      if (scenario === 'tool_roundtrip') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (requestLog.length === 1) {
          assert.ok(Array.isArray(payload.tools) && payload.tools.length >= 5);
          res.write(`data: ${JSON.stringify({
            model: 'm-tools',
            choices: [{
              delta: {
                tool_calls: [{
                  index: 0,
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'read_file', arguments: '{"path":"info.txt"}' },
                }],
              },
              finish_reason: 'tool_calls',
            }],
          })}\n\n`);
          res.end('data: [DONE]\n\n');
          return;
        }
        const toolMsg = payload.messages.find((m) => m.role === 'tool');
        assert.ok(toolMsg && toolMsg.content.includes('778899'));
        res.write(`data: ${JSON.stringify({
          model: 'm-tools',
          choices: [{ delta: { content: 'Code is 778899.' }, finish_reason: 'stop' }],
        })}\n\n`);
        res.end('data: [DONE]\n\n');
        return;
      }

      if (scenario === 'tools_unsupported') {
        if (payload.tools) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'This model does not support tools' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({
          model: 'm-notools',
          choices: [{ delta: { content: 'Plain fallback reply' }, finish_reason: 'stop' }],
        })}\n\n`);
        res.end('data: [DONE]\n\n');
        return;
      }

      if (scenario === 'duplicate_loop') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        if (payload.tools) {
          res.write(`data: ${JSON.stringify({
            model: 'm-dup',
            choices: [{
              delta: {
                tool_calls: [{
                  index: 0,
                  id: `call_${requestLog.length}`,
                  type: 'function',
                  function: { name: 'read_file', arguments: '{"path":"info.txt"}' },
                }],
              },
              finish_reason: 'tool_calls',
            }],
          })}\n\n`);
          res.end('data: [DONE]\n\n');
          return;
        }
        res.write(`data: ${JSON.stringify({
          model: 'm-dup',
          choices: [{ delta: { content: 'Recovered after duplicate block.' }, finish_reason: 'stop' }],
        })}\n\n`);
        res.end('data: [DONE]\n\n');
        return;
      }

      if (scenario === 'repetition_fuse') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        const loopUnit = 'I am stuck repeating the exact same thought over and over. ';
        let i = 0;
        const iv = setInterval(() => {
          if (res.writableEnded || res.destroyed || i > 40) {
            clearInterval(iv);
            if (!res.writableEnded) res.end('data: [DONE]\n\n');
            return;
          }
          i += 1;
          res.write(`data: ${JSON.stringify({
            model: 'm-loop',
            choices: [{ delta: { reasoning_content: loopUnit } }],
          })}\n\n`);
        }, 10);
        res.on('close', () => clearInterval(iv));
        return;
      }

      if (scenario === 'length_empty') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({
          model: 'm-len',
          choices: [{ delta: { reasoning_content: 'Still thinking...' }, finish_reason: 'length' }],
        })}\n\n`);
        res.end('data: [DONE]\n\n');
        return;
      }

      res.writeHead(404);
      res.end();
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const config = { baseUrl: `http://127.0.0.1:${port}`, apiKey: '' };

  try {
    // 1. Multi-round read_file -> final answer
    requestLog = [];
    scenario = 'tool_roundtrip';
    const r1 = await runLocalTurn({
      bot: { id: 'b1', name: 'Local', model: 'm-tools', sandbox: true },
      config,
      cwd: tmpDir,
      userPrompt: 'Read info.txt',
    });
    assert.equal(r1.text, 'Code is 778899.');
    assert.equal(r1.toolCalls.length, 1);
    assert.equal(r1.completedToolCount, 1);
    assert.equal(r1.finishReason, 'stop');

    // 2. HTTP 400 tools-unsupported fallback + capability cache
    requestLog = [];
    scenario = 'tools_unsupported';
    const r2 = await runLocalTurn({
      bot: { id: 'b2', name: 'NoTools', model: 'm-notools', sandbox: true },
      config,
      cwd: tmpDir,
      userPrompt: 'Hi',
    });
    assert.equal(r2.text, 'Plain fallback reply');
    assert.equal(requestLog.length, 2);
    assert.ok(requestLog[0].tools);
    assert.equal(requestLog[1].tools, undefined);

    // Second turn must skip sending tools because capability was cached
    requestLog = [];
    const r2b = await runLocalTurn({
      bot: { id: 'b2', name: 'NoTools', model: 'm-notools', sandbox: true },
      config,
      cwd: tmpDir,
      userPrompt: 'Hi again',
    });
    assert.equal(r2b.text, 'Plain fallback reply');
    assert.equal(requestLog.length, 1);
    assert.equal(requestLog[0].tools, undefined);

    // 3. Duplicate tool call blocking converges cleanly
    requestLog = [];
    scenario = 'duplicate_loop';
    const r3 = await runLocalTurn({
      bot: { id: 'b3', name: 'DupBot', model: 'm-dup', sandbox: true },
      config,
      cwd: tmpDir,
      userPrompt: 'Check info.txt',
      maxToolRounds: 6,
    });
    assert.equal(r3.text, 'Recovered after duplicate block.');
    const lastReq = requestLog[requestLog.length - 1];
    assert.equal(lastReq.tools, undefined);
    const blockedToolMsgs = lastReq.messages.filter(
      (m) => m.role === 'tool' && String(m.content || '').includes('duplicate_blocked')
    );
    assert.ok(blockedToolMsgs.length >= 2);

    // 4. Streaming repetition fuse aborts early
    requestLog = [];
    scenario = 'repetition_fuse';
    const r4 = await runLocalTurn({
      bot: { id: 'b4', name: 'LoopBot', model: 'm-loop', sandbox: true },
      config,
      cwd: tmpDir,
      userPrompt: 'Trigger loop',
      timeoutMs: 5000,
    });
    assert.equal(r4.finishReason, 'repetition_loop');
    assert.equal(r4.abortedReason, 'repetition_loop');
    assert.equal(r4.text, '');

    // 5. finish_reason=length with empty visible text preserved
    requestLog = [];
    scenario = 'length_empty';
    const r5 = await runLocalTurn({
      bot: { id: 'b5', name: 'LenBot', model: 'm-len', sandbox: true },
      config,
      cwd: tmpDir,
      userPrompt: 'Truncate me',
    });
    assert.equal(r5.finishReason, 'length');
    assert.equal(r5.text, '');
    assert.match(r5.thinking, /Still thinking/);
  } finally {
    clearLocalToolCapabilityCache();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('orchestrator.mjs replaces silent Completed. fallback with explicit warnings on length and repetition_loop', async () => {
  clearLocalToolCapabilityCache();
  const tmpData = await createTempDir('agy-bot-orch-local-');
  let mode = 'length';
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    if (mode === 'length') {
      res.write(`data: ${JSON.stringify({
        model: 'm-local',
        choices: [{ delta: { reasoning_content: 'Ran out of tokens thinking.' }, finish_reason: 'length' }],
      })}\n\n`);
      res.end('data: [DONE]\n\n');
      return;
    }
    const unit = 'Repeating the exact same thought inside reasoning block. ';
    res.write(`data: ${JSON.stringify({
      model: 'm-local',
      choices: [{ delta: { reasoning_content: unit.repeat(10) } }],
    })}\n\n`);
    res.end('data: [DONE]\n\n');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const db = createDatabase(tmpData);
  const sseHub = createSseHub();
  const orchestrator = createOrchestrator({
    db,
    dataDir: tmpData,
    sseHub,
    mockEngine: false,
    getLocalConfig: () => ({ preset: 'omlx', baseUrl: `http://127.0.0.1:${port}`, apiKey: '' }),
  });

  try {
    const bot = db.createBot({
      id: 'local_tester',
      name: 'LocalTester',
      role: 'Tester',
      engine: 'local',
      model: 'm-local',
      sandbox: 1,
    });

    const waitForBotCount = async (expectedCount) => {
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline) {
        const botMsgs = db.getMessages(bot.id).filter((m) => m.role === 'bot');
        if (botMsgs.length >= expectedCount) {
          return botMsgs[botMsgs.length - 1];
        }
        await new Promise((r) => setTimeout(r, 15));
      }
      throw new Error(`Timed out waiting for ${expectedCount} bot message(s)`);
    };

    db.setSetting('ui_lang', 'en');
    mode = 'length';
    orchestrator.handleUserMessage(bot.id, 'Test length');
    const afterLen = await waitForBotCount(1);
    assert.ok(afterLen);
    assert.doesNotMatch(afterLen.text, /^Completed\.$/);
    assert.match(afterLen.text, /max_tokens/i);
    assert.equal(afterLen.meta?.reasoning?.finishReason, 'length');

    db.setSetting('ui_lang', 'zh');
    mode = 'loop';
    orchestrator.handleUserMessage(bot.id, 'Test loop');
    const afterLoop = await waitForBotCount(2);
    assert.ok(afterLoop);
    assert.doesNotMatch(afterLoop.text, /^已完成处理。$/);
    assert.match(afterLoop.text, /重复思考|复读循环/);
    assert.equal(afterLoop.meta?.reasoning?.finishReason, 'repetition_loop');
  } finally {
    await orchestrator.shutdown?.();
    db.close();
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tmpData, { recursive: true, force: true });
  }
});
