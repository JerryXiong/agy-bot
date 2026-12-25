import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { startServer } from '../main.mjs';
import { createDatabase } from '../server/db.mjs';
import { buildSpecialistSystemPrompt, buildChiefSystemPrompt, buildGroupSystemPrompt } from '../server/prompts.mjs';
import { getGrokImportPrompt, parseGrokBotExport, redactSecrets } from '../server/grok-import.mjs';

test('grok-import.mjs redacts API keys, Bearer tokens, JWTs, passwords, and PEM keys while preserving normal text', () => {
  const sample = [
    'Use xai-1234567890abcdef123456 and sk-proj-abcdefghijklmnop12345 for calls.',
    'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456ghi789',
    'api_key: supersecretvalue1234',
    'password = my_real_password99',
    'token: [REDACTED]',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtest\n-----END RSA PRIVATE KEY-----',
    'Normal sentence with model gemini-4-hydrogen-medium and port 8790.',
  ].join('\n');

  const res = redactSecrets(sample);
  assert.ok(res.count >= 5, `expected at least 5 redactions, got ${res.count}`);
  assert.ok(!res.text.includes('xai-1234567890abcdef123456'));
  assert.ok(!res.text.includes('sk-proj-abcdefghijklmnop12345'));
  assert.ok(!res.text.includes('supersecretvalue1234'));
  assert.ok(!res.text.includes('my_real_password99'));
  assert.ok(!res.text.includes('MIIEowIBAAKCAQEAtest'));
  assert.ok(res.text.includes('[REDACTED]'));
  assert.ok(res.text.includes('[REDACTED_PRIVATE_KEY]'));
  assert.ok(res.text.includes('gemini-4-hydrogen-medium'));
});

test('grok-import.mjs parses wrapped JSON multi-bot exports, detects conflicts, and defaults sandbox=true', () => {
  const grokReply = [
    'Sure! Here is my exported team configuration for Agy Bot:',
    '',
    '```json',
    JSON.stringify(
      {
        version: 1,
        source: 'grok-bot',
        bots: [
          {
            name: 'Research Analyst',
            role: 'Deep technical research and synthesis',
            tone: 'Direct, evidence-based, concise',
            instructions: 'Always cite primary sources. Never guess metrics. Key: xai-99887766554433221100',
            memory: ['Prefers bullet points', 'Operates Mac Studio M3 Ultra'],
            skills: ['literature-review', 'benchmarking'],
            keywords: 'research, papers, benchmarks',
            routines: [{ title: 'Morning Digest', schedule: 'Daily 08:30', description: 'Summarize overnight AI releases' }],
          },
          {
            name: 'Chief',
            role: 'Primary Coordinator',
            instructions: 'Coordinate all tasks cleanly.',
          },
        ],
      },
      null,
      2
    ),
    '```',
    '',
    'Hope this helps!',
  ].join('\n');

  const existing = [
    { id: 'chief', kind: 'chief', name: 'Chief' },
    { id: 'custom_1', kind: 'bot', name: 'Research Analyst' },
  ];

  const preview = parseGrokBotExport(grokReply, { existingEntities: existing, lang: 'en' });
  assert.equal(preview.format, 'json');
  assert.equal(preview.items.length, 2);
  assert.equal(preview.totalRedactions, 1);
  assert.equal(preview.totalPausedRoutines, 1);

  const first = preview.items[0];
  assert.equal(first.name, 'Research Analyst');
  assert.equal(first.sandbox, true);
  assert.equal(first.redactedCount, 1);
  assert.ok(!first.instructions.includes('xai-99887766554433221100'));
  assert.ok(first.instructions.includes('[REDACTED]'));
  assert.ok(first.memory.includes('Prefers bullet points'));
  assert.deepEqual(first.skills, ['literature-review', 'benchmarking']);
  assert.equal(first.pausedRoutines.length, 1);
  assert.equal(first.pausedRoutines[0].status, 'paused');
  assert.equal(first.conflict.exists, true);
  assert.equal(first.conflict.canOverwrite, true);
  assert.equal(first.conflict.existingId, 'custom_1');
  assert.equal(first.conflictAction, 'create_copy');

  const second = preview.items[1];
  assert.equal(second.conflict.exists, true);
  assert.equal(second.conflict.isChiefName, true);
  assert.equal(second.conflict.canOverwrite, false);
});

test('grok-import.mjs parses structured Markdown, YAML frontmatter, and plaintext fallback cleanly', () => {
  const mdMulti = [
    '# Quant Scout',
    '## 角色',
    '量化策略与市场结构研究员',
    '## 风格',
    '客观冷静，重视数据验证',
    '## 人设',
    '专注于因子回测与风险归因。',
    '## 记忆',
    '- 关注美股科技与半导体板块',
    '## 技能',
    '- factor-analysis',
    '- risk-model',
    '## 例程',
    '- **开盘速览** (工作日 09:00): 汇总隔夜财报与宏观数据',
    '',
    '# Writing Coach',
    '## Role',
    'Technical writing editor',
    '## Instructions',
    'Trim fluff and keep paragraphs tight.',
  ].join('\n');

  const mdPreview = parseGrokBotExport(mdMulti, { lang: 'zh' });
  assert.equal(mdPreview.format, 'markdown');
  assert.equal(mdPreview.items.length, 2);
  assert.equal(mdPreview.items[0].name, 'Quant Scout');
  assert.equal(mdPreview.items[0].role, '量化策略与市场结构研究员');
  assert.ok(mdPreview.items[0].instructions.includes('因子回测'));
  assert.ok(mdPreview.items[0].memory.includes('美股科技'));
  assert.deepEqual(mdPreview.items[0].skills, ['factor-analysis', 'risk-model']);
  assert.equal(mdPreview.items[0].pausedRoutines.length, 1);
  assert.equal(mdPreview.items[0].pausedRoutines[0].title, '开盘速览');
  assert.equal(mdPreview.items[1].name, 'Writing Coach');

  const fmBot = [
    '---',
    'name: Release Manager',
    'role: Release engineering checklist specialist',
    'skills: [changelog, semver]',
    '---',
    '## Instructions',
    'Verify all tests pass before tagging.',
    '## Memory',
    'Never push tags without explicit user confirmation.',
  ].join('\n');
  const fmPreview = parseGrokBotExport(fmBot, { lang: 'en' });
  assert.equal(fmPreview.format, 'markdown');
  assert.equal(fmPreview.items[0].name, 'Release Manager');
  assert.deepEqual(fmPreview.items[0].skills, ['changelog', 'semver']);
  assert.ok(fmPreview.items[0].memory.includes('Never push tags'));

  const plainPreview = parseGrokBotExport('Always explain system architecture with clear diagrams and edge cases.', {
    filename: 'architect_persona.md',
    lang: 'en',
  });
  assert.equal(plainPreview.format, 'plaintext');
  assert.equal(plainPreview.items.length, 1);
  assert.equal(plainPreview.items[0].name, 'architect persona');
  assert.ok(plainPreview.warnings.length > 0);
});

test('grok-import.mjs natively handles OpenMausBot grok-bot-export v1 (memories, user_facts, object skills, apps, notes)', () => {
  const realShape = JSON.stringify({
    format: 'grok-bot-export',
    version: 1,
    bots: [
      {
        name: 'Nova',
        title: '',
        instructions: 'Name: Nova. Title empty. Profile description: A teammate with full context. Always be direct.',
        memories: ['Prefers concise replies', 'Uses Tailscale across devices'],
        user_facts: ['Operates Mac Studio M3 Ultra', 'Senior Android & macOS engineer'],
        skills: [
          {
            name: 'site-playbooks-12306',
            description: 'China Railway booking playbook',
            instructions: 'Check station codes and departure windows first.',
          },
        ],
        routines: [],
        apps: [
          { name: 'Gmail', mcp_url: '' },
          { name: 'Calendar', mcp_url: '' },
        ],
        notes: {
          platform_skills: 'Platform skills omitted',
          secrets_omitted: 'Vault credentials omitted by design',
        },
      },
    ],
  });

  const preview = parseGrokBotExport(realShape, { filename: 'grok-bot-export.json', lang: 'zh' });
  assert.equal(preview.format, 'grok-bot-export');
  assert.equal(preview.items.length, 1);
  const bot = preview.items[0];
  assert.equal(bot.name, 'Nova');
  assert.equal(bot.role, 'A teammate with full context');
  assert.deepEqual(bot.skills, ['site-playbooks-12306']);
  assert.ok(bot.instructions.includes('### Skill: site-playbooks-12306'));
  assert.ok(bot.instructions.includes('Check station codes'));
  assert.ok(bot.memory.includes('## Memories'));
  assert.ok(bot.memory.includes('Uses Tailscale across devices'));
  assert.ok(bot.memory.includes('## User Facts & Preferences'));
  assert.ok(bot.memory.includes('Operates Mac Studio M3 Ultra'));
  assert.ok(bot.memory.includes('## Connected Apps (from Grok Bot)'));
  assert.ok(bot.memory.includes('Gmail, Calendar'));
  assert.ok(bot.memory.includes('## Export Notes'));
});

test('db.mjs and prompts.mjs persist and inject instructions, memory, and pausedRoutines', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-grok-db-'));
  try {
    const db = createDatabase(tmpDir);
    const bot = db.createBot({
      name: 'Persona Bot',
      role: 'Domain Advisor',
      tone: 'Crisp and direct',
      instructions: 'Always verify invariants first.',
      memory: 'User prefers uv run python.',
      pausedRoutines: [{ title: 'Weekly Sync', schedule: 'Mon 10:00', description: 'Draft agenda' }],
    });

    assert.equal(bot.instructions, 'Always verify invariants first.');
    assert.equal(bot.memory, 'User prefers uv run python.');
    assert.equal(bot.pausedRoutines.length, 1);
    assert.equal(bot.pausedRoutines[0].status, 'paused');

    const spZh = buildSpecialistSystemPrompt(bot, 'zh');
    assert.ok(spZh.includes('Always verify invariants first.'));
    assert.ok(spZh.includes('User prefers uv run python.'));

    const spEn = buildSpecialistSystemPrompt(bot, 'en');
    assert.ok(spEn.includes('Custom persona & instructions:'));
    assert.ok(spEn.includes('Persistent memory & user preferences:'));

    const gpEn = buildGroupSystemPrompt({ name: 'Team', role: 'Board' }, bot, [], 'en');
    assert.ok(gpEn.includes('Always verify invariants first.'));
    assert.ok(gpEn.includes('User prefers uv run python.'));

    const updatedChief = db.updateBot('chief', {
      instructions: 'Prioritize speed and safety.',
      memory: 'User builds macOS and Android apps.',
    });
    const cpEn = buildChiefSystemPrompt([updatedChief, bot], 'en', updatedChief);
    assert.ok(cpEn.includes('Prioritize speed and safety.'));
    assert.ok(cpEn.includes('User builds macOS and Android apps.'));
    db.close();
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('HTTP API /api/import/grok/{prompt,preview,commit} supports copy, overwrite, redaction, and prompt file persistence', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-grok-api-'));
  const srv = await startServer({
    port: 0,
    standalonePort: 0,
    dataDir: tmpDir,
    disableAcp: true,
    quiet: true,
  });

  try {
    const base = `http://127.0.0.1:${srv.port}`;
    const headers = {
      'Content-Type': 'application/json',
      Origin: base,
    };

    // 1. Prompt endpoint (EN & ZH)
    const promptZhRes = await fetch(`${base}/api/import/grok/prompt?lang=zh`);
    assert.equal(promptZhRes.status, 200);
    const promptZh = await promptZhRes.json();
    assert.equal(promptZh.ok, true);
    assert.equal(promptZh.lang, 'zh');
    assert.equal(promptZh.prompt, getGrokImportPrompt('zh').prompt);

    // 2. Preview endpoint
    const payloadJson = JSON.stringify({
      version: 1,
      bots: [
        {
          name: 'Macro Strategist',
          role: 'Global macro analyst',
          tone: 'Analytical and structured',
          instructions: 'Track central bank policy. Secret: sk-1234567890abcdefghij',
          memory: 'Tracks Fed dot plot and JPY carry trades.',
          skills: ['macro', 'rates'],
          routines: [{ title: 'CPI Watch', schedule: 'Monthly', description: 'Analyze US CPI print' }],
        },
      ],
    });
    const prevRes = await fetch(`${base}/api/import/grok/preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ rawText: payloadJson, lang: 'en' }),
    });
    assert.equal(prevRes.status, 200);
    const prevData = await prevRes.json();
    assert.equal(prevData.ok, true);
    assert.equal(prevData.items.length, 1);
    assert.equal(prevData.totalRedactions, 1);
    assert.equal(prevData.items[0].sandbox, true);

    // 3. Commit creation
    const commitRes = await fetch(`${base}/api/import/grok/commit`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ items: prevData.items }),
    });
    assert.equal(commitRes.status, 200);
    const commitData = await commitRes.json();
    assert.equal(commitData.created.length, 1);
    assert.equal(commitData.updated.length, 0);
    const createdBot = commitData.created[0];
    assert.equal(createdBot.name, 'Macro Strategist');
    assert.equal(createdBot.sandbox, true);
    assert.ok(!createdBot.instructions.includes('sk-1234567890abcdefghij'));
    assert.ok(createdBot.memory.includes('Fed dot plot'));
    assert.equal(createdBot.pausedRoutines.length, 1);

    // Prompt file written on disk with instructions, memory, paused routines
    const promptFile = await fs.readFile(path.join(tmpDir, 'prompts', `${createdBot.id}.md`), 'utf8');
    assert.ok(promptFile.includes('## Custom Instructions'));
    assert.ok(promptFile.includes('## Persistent Memory'));
    assert.ok(promptFile.includes('## Paused Routines (Reference Only)'));

    // 4. Re-preview detects conflict and commit overwrite updates existing bot cleanly
    const prev2Res = await fetch(`${base}/api/import/grok/preview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ rawText: payloadJson, lang: 'en' }),
    });
    const prev2Data = await prev2Res.json();
    assert.equal(prev2Data.items[0].conflict.exists, true);
    assert.equal(prev2Data.items[0].conflict.existingId, createdBot.id);

    prev2Data.items[0].conflictAction = 'overwrite';
    prev2Data.items[0].memory = 'Updated macro memory with ECB tracking.';
    const overwriteRes = await fetch(`${base}/api/import/grok/commit`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ items: prev2Data.items }),
    });
    const overwriteData = await overwriteRes.json();
    assert.equal(overwriteData.created.length, 0);
    assert.equal(overwriteData.updated.length, 1);
    assert.equal(overwriteData.updated[0].id, createdBot.id);
    assert.equal(overwriteData.updated[0].memory, 'Updated macro memory with ECB tracking.');

    // 5. PATCH /api/bots/:id updates instructions & memory directly from Inspector
    const patchRes = await fetch(`${base}/api/bots/${encodeURIComponent(createdBot.id)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        instructions: 'Updated instructions from Inspector',
        memory: 'Updated memory from Inspector',
      }),
    });
    assert.equal(patchRes.status, 200);
    const patchData = await patchRes.json();
    assert.equal(patchData.entity.instructions, 'Updated instructions from Inspector');
    assert.equal(patchData.entity.memory, 'Updated memory from Inspector');
  } finally {
    await srv.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
