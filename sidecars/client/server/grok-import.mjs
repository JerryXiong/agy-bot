import crypto from 'node:crypto';
import { normalizeEngineKind } from './db.mjs';

export const GROK_IMPORT_PROMPT_VERSION = 1;
export const MAX_GROK_IMPORT_BYTES = 2 * 1024 * 1024;
const MAX_IMPORT_BOTS = 30;

const GROK_IMPORT_PROMPT_ZH = [
  '请把你当前的完整人设与工作配置整理成一个标准 JSON 代码块导出，方便我迁移到 Agy Bot。',
  '',
  '导出要求：',
  '1. 只输出一个 ```json ... ``` 代码块，尽量不要附加多余解释。',
  '2. 绝对不要包含任何密码、API Key、Access Token、Cookie 或个人隐私凭证；如遇到敏感项请直接省略或写 [REDACTED]。',
  '3. 如果你背后还管理了多个子 Bot / 专员，请一并列入 bots 数组。',
  '4. 严格参考以下结构（如某项为空可留空字符串或空数组）：',
  '',
  '```json',
  '{',
  '  "version": 1,',
  '  "source": "grok-bot",',
  '  "bots": [',
  '    {',
  '      "name": "你的名字",',
  '      "role": "一句话概括你的核心职责",',
  '      "tone": "你的语气、表达风格与回答偏好",',
  '      "instructions": "你的完整人设、系统指令、行为规范、工作流与边界要求",',
  '      "memory": "你记住的关于我的偏好、背景信息与长期项目上下文",',
  '      "skills": ["核心技能1", "核心技能2"],',
  '      "keywords": "触发路由关键词1, 关键词2",',
  '      "routines": [',
  '        { "title": "例程名称", "schedule": "例如 每天 09:00", "description": "例程具体要做什么" }',
  '      ]',
  '    }',
  '  ]',
  '}',
  '```',
].join('\n');

const GROK_IMPORT_PROMPT_EN = [
  'Please export your complete persona and working configuration as a single clean JSON code block so I can migrate you into Agy Bot.',
  '',
  'Requirements:',
  '1. Reply with a single ```json ... ``` fenced block and keep extra prose to a minimum.',
  '2. NEVER include passwords, API keys, OAuth/access tokens, cookies, or private credentials; omit them or write [REDACTED].',
  '3. If you coordinate multiple sub-bots or specialists, include each of them in the "bots" array.',
  '4. Follow this exact structure (use empty strings or empty arrays for fields that do not apply):',
  '',
  '```json',
  '{',
  '  "version": 1,',
  '  "source": "grok-bot",',
  '  "bots": [',
  '    {',
  '      "name": "Your bot name",',
  '      "role": "One-sentence summary of your core responsibility",',
  '      "tone": "Your communication style, tone, and formatting preferences",',
  '      "instructions": "Your full persona, system instructions, rules, workflows, and guardrails",',
  '      "memory": "Important facts, user preferences, and ongoing project context you remember",',
  '      "skills": ["skill-1", "skill-2"],',
  '      "keywords": "routing, keywords, comma, separated",',
  '      "routines": [',
  '        { "title": "Routine title", "schedule": "e.g. Daily 09:00", "description": "What this routine does" }',
  '      ]',
  '    }',
  '  ]',
  '}',
  '```',
].join('\n');

export function getGrokImportPrompt(lang = 'en') {
  const normalizedLang = lang === 'zh' ? 'zh' : 'en';
  return {
    version: GROK_IMPORT_PROMPT_VERSION,
    lang: normalizedLang,
    prompt: normalizedLang === 'zh' ? GROK_IMPORT_PROMPT_ZH : GROK_IMPORT_PROMPT_EN,
    formatHint: normalizedLang === 'zh'
      ? '支持粘贴 Grok Bot 返回的 JSON 或 Markdown 文本，或直接上传 .json / .md 文件。'
      : 'Paste the JSON or Markdown reply from Grok Bot, or upload a .json / .md file.',
  };
}

const SECRET_RULES = [
  {
    label: 'private_key',
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => '[REDACTED_PRIVATE_KEY]',
  },
  {
    label: 'api_token_prefix',
    re: /\b(?:sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}|xai-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{16,}|AKIA[0-9A-Z]{16})\b/g,
    replace: () => '[REDACTED]',
  },
  {
    label: 'jwt',
    re: /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/g,
    replace: () => '[REDACTED]',
  },
  {
    label: 'bearer_token',
    re: /\b(Bearer\s+)([A-Za-z0-9._~+/=-]{20,})\b/gi,
    replace: (_m, prefix) => `${prefix}[REDACTED]`,
  },
  {
    label: 'credential_assignment',
    re: /(\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|secret[_-]?key|client[_-]?secret|bot[_-]?token|password|passwd|private[_-]?key)\b\s*[:=]\s*["']?)([^\s"'\n,;<>]{8,})(["']?)/gi,
    replace: (match, prefix, secretVal, suffix) => {
      if (/^\[?REDACTED/i.test(secretVal) || /^(\*{3,}|xxx+|your[_-]|changeme|example)/i.test(secretVal)) {
        return match;
      }
      return `${prefix}[REDACTED]${suffix}`;
    },
  },
];

export function redactSecrets(input) {
  const original = String(input ?? '');
  if (!original) return { text: '', count: 0, labels: [] };
  let text = original;
  let count = 0;
  const labels = new Set();

  for (const rule of SECRET_RULES) {
    text = text.replace(rule.re, (...args) => {
      const fullMatch = args[0];
      const replacement = rule.replace(...args);
      if (replacement !== fullMatch) {
        count += 1;
        labels.add(rule.label);
      }
      return replacement;
    });
  }

  return { text, count, labels: Array.from(labels) };
}

function normalizeStringList(raw) {
  if (Array.isArray(raw)) {
    const out = [];
    for (const item of raw) {
      if (typeof item === 'string') {
        const clean = item.trim();
        if (clean) out.push(clean);
      } else if (item && typeof item === 'object') {
        const name = String(item.name || item.title || item.id || '').trim();
        if (name) out.push(name);
      }
    }
    return Array.from(new Set(out)).slice(0, 40);
  }
  const str = String(raw || '').trim();
  if (!str) return [];
  return Array.from(
    new Set(
      str
        .split(/[\n,，;；]+/)
        .map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter(Boolean)
    )
  ).slice(0, 40);
}

function normalizeTextField(raw) {
  if (raw == null) return '';
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) {
    return raw
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object') {
          const k = item.key || item.title || item.name || item.topic || '';
          const v = item.value || item.content || item.text || item.note || item.description || '';
          if (k && v) return `- ${String(k).trim()}: ${String(v).trim()}`;
          return String(v || k || '').trim();
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (typeof raw === 'object') {
    return Object.entries(raw)
      .map(([k, v]) => `- ${k}: ${typeof v === 'string' ? v.trim() : JSON.stringify(v)}`)
      .join('\n');
  }
  return String(raw).trim();
}

function normalizeRoutines(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw
          .split(/\r?\n/)
          .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
          .filter(Boolean)
      : [raw];

  const out = [];
  for (const item of list) {
    if (typeof item === 'string') {
      const clean = item.trim();
      if (!clean || /^(none|n\/a|无|暂无)$/i.test(clean)) continue;
      // Match "**Title** (Schedule): description" or "Title (Schedule): description"
      const m = clean.match(/^\*{0,2}([^(*:：]+?)\*{0,2}\s*(?:\(([^)]+)\)|（([^）]+)）)?\s*[:：\-—]\s*(.+)$/);
      if (m) {
        out.push({
          title: m[1].trim(),
          schedule: (m[2] || m[3] || '').trim(),
          description: m[4].trim(),
          status: 'paused',
        });
      } else {
        out.push({
          title: clean.slice(0, 100),
          schedule: '',
          description: clean,
          status: 'paused',
        });
      }
      continue;
    }
    if (item && typeof item === 'object') {
      const title = String(item.title || item.name || '').trim();
      const schedule = String(item.schedule || item.cadence || item.cron || item.frequency || item.when || '').trim();
      const description = String(item.description || item.prompt || item.task || item.instructions || '').trim();
      if (title || description || schedule) {
        out.push({
          title: title || description.slice(0, 80) || schedule || 'Routine',
          schedule,
          description,
          status: 'paused',
        });
      }
    }
  }
  return out.slice(0, 30);
}

function extractBalancedJsonCandidates(raw) {
  const candidates = [];
  const text = String(raw || '');

  // 1. Fenced code blocks first (json or generic)
  const fenceRe = /```(?:json|jsonc)?\s*\n([\s\S]*?)```/gi;
  let match;
  while ((match = fenceRe.exec(text)) !== null) {
    const inner = match[1].trim();
    if (inner.startsWith('{') || inner.startsWith('[')) {
      candidates.push(inner);
    }
  }

  // 2. Full trimmed string
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    candidates.push(trimmed);
  }

  // 3. Outermost balanced { ... } or [ ... ] in case Grok wrapped JSON with prose
  for (const [openCh, closeCh] of [
    ['{', '}'],
    ['[', ']'],
  ]) {
    const start = text.indexOf(openCh);
    const end = text.lastIndexOf(closeCh);
    if (start !== -1 && end > start) {
      candidates.push(text.slice(start, end + 1).trim());
    }
  }

  return candidates;
}

function tryParseJsonRelaxed(candidate) {
  try {
    return JSON.parse(candidate);
  } catch {
    // Strip trailing commas before } or ] as a lenient fallback
    const cleaned = candidate.replace(/,\s*([}\]])/g, '$1');
    try {
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  }
}

function isBotLikeObject(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
  const keys = Object.keys(obj).map((k) => k.toLowerCase());
  const markers = [
    'name',
    'bot_name',
    'botname',
    'title',
    'role',
    'instructions',
    'system_prompt',
    'systemprompt',
    'persona',
    'tone',
    'memory',
    'memories',
    'skills',
    'routines',
  ];
  return markers.some((m) => keys.includes(m));
}

function extractBotsFromJsonPayload(parsed) {
  if (!parsed || typeof parsed !== 'object') return null;
  if (Array.isArray(parsed)) {
    const valid = parsed.filter(isBotLikeObject);
    return valid.length ? valid : null;
  }
  const containerKeys = ['bots', 'agents', 'team', 'personas', 'assistants', 'specialists', 'members'];
  for (const key of containerKeys) {
    if (Array.isArray(parsed[key])) {
      const valid = parsed[key].filter(isBotLikeObject);
      if (valid.length) return valid;
    }
  }
  if (parsed.bot && isBotLikeObject(parsed.bot)) {
    return [parsed.bot];
  }
  if (isBotLikeObject(parsed)) {
    return [parsed];
  }
  return null;
}

function mapRawJsonBot(obj) {
  const get = (...keys) => {
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
      const lower = k.toLowerCase();
      for (const [ok, ov] of Object.entries(obj)) {
        if (ok.toLowerCase() === lower && ov !== undefined && ov !== null && ov !== '') {
          return ov;
        }
      }
    }
    return undefined;
  };

  const name = String(get('name', 'bot_name', 'botName', 'display_name', 'displayName', 'id') || '').trim();
  let role = normalizeTextField(get('role', 'title', 'summary', 'description', 'purpose', 'responsibility', 'tagline', 'subtitle'));
  const tone = normalizeTextField(get('tone', 'style', 'voice', 'personality', 'communication_style', 'communicationStyle'));

  const instructionParts = [];
  const primaryInstructions = normalizeTextField(
    get(
      'instructions',
      'system_prompt',
      'systemPrompt',
      'custom_instructions',
      'customInstructions',
      'persona',
      'prompt',
      'rules',
      'guidelines'
    )
  );
  if (primaryInstructions) instructionParts.push(primaryInstructions);
  const extraRules = normalizeTextField(get('constraints', 'boundaries', 'guardrails', 'workflows'));
  if (extraRules && !primaryInstructions.includes(extraRules)) {
    instructionParts.push(extraRules);
  }

  // If title/role was empty (common in grok-bot-export), try extracting "Profile description: ..."
  if (!role && primaryInstructions) {
    const profileDescMatch = primaryInstructions.match(/Profile description\s*:\s*([^\n.。]{4,180})/i);
    if (profileDescMatch) {
      role = profileDescMatch[1].trim();
    }
  }

  // Merge rich object skills (e.g. grok-bot-export { name, description, instructions })
  const rawSkills = get('skills', 'capabilities', 'tools', 'specialties');
  const skills = normalizeStringList(rawSkills);
  if (Array.isArray(rawSkills)) {
    const skillPlaybooks = [];
    for (const sk of rawSkills) {
      if (sk && typeof sk === 'object') {
        const skName = String(sk.name || sk.title || '').trim();
        const skDesc = String(sk.description || '').trim();
        const skInstr = String(sk.instructions || sk.content || sk.prompt || '').trim();
        if (skName && (skInstr || skDesc)) {
          const lines = [`### Skill: ${skName}`];
          if (skDesc) lines.push(skDesc);
          if (skInstr) lines.push('', skInstr);
          skillPlaybooks.push(lines.join('\n'));
        }
      }
    }
    if (skillPlaybooks.length > 0) {
      instructionParts.push(`## Imported Skill Playbooks\n\n${skillPlaybooks.join('\n\n')}`);
    }
  }

  // Merge memories + user_facts + general memory/preferences + connected apps cleanly
  const memoryParts = [];
  const rawMemories = get('memories', 'memory', 'memory_notes', 'memoryNotes', 'context');
  if (rawMemories !== undefined) {
    const formatted = Array.isArray(rawMemories)
      ? rawMemories.map((m) => (typeof m === 'string' ? `- ${m.trim()}` : normalizeTextField(m))).filter(Boolean).join('\n')
      : normalizeTextField(rawMemories);
    if (formatted) {
      memoryParts.push(Array.isArray(rawMemories) ? `## Memories\n${formatted}` : formatted);
    }
  }

  const rawUserFacts = get('user_facts', 'userFacts', 'facts', 'user_preferences', 'userPreferences', 'preferences');
  if (rawUserFacts !== undefined && rawUserFacts !== rawMemories) {
    const formatted = Array.isArray(rawUserFacts)
      ? rawUserFacts.map((f) => (typeof f === 'string' ? `- ${f.trim()}` : normalizeTextField(f))).filter(Boolean).join('\n')
      : normalizeTextField(rawUserFacts);
    if (formatted && !memoryParts.some((p) => p.includes(formatted))) {
      memoryParts.push(`## User Facts & Preferences\n${formatted}`);
    }
  }

  const rawApps = get('apps', 'integrations', 'connectors');
  if (Array.isArray(rawApps) && rawApps.length > 0) {
    const appNames = rawApps
      .map((a) => {
        if (typeof a === 'string') return a.trim();
        if (a && typeof a === 'object') {
          const appName = String(a.name || a.title || '').trim();
          const mcpUrl = String(a.mcp_url || a.url || '').trim();
          return mcpUrl ? `${appName} (${mcpUrl})` : appName;
        }
        return '';
      })
      .filter(Boolean);
    if (appNames.length > 0) {
      memoryParts.push(`## Connected Apps (from Grok Bot)\n${appNames.join(', ')}`);
    }
  }

  const rawNotes = get('notes');
  if (rawNotes && typeof rawNotes === 'object' && !Array.isArray(rawNotes)) {
    const noteLines = Object.entries(rawNotes)
      .filter(([, v]) => v && String(v).trim())
      .map(([k, v]) => `- ${k}: ${String(v).trim()}`);
    if (noteLines.length > 0) {
      memoryParts.push(`## Export Notes\n${noteLines.join('\n')}`);
    }
  }

  const memory = memoryParts.join('\n\n').trim();
  const rawKeywords = get('keywords', 'tags', 'topics', 'routing_keywords', 'routingKeywords');
  const keywords = Array.isArray(rawKeywords)
    ? normalizeStringList(rawKeywords).join(', ')
    : String(rawKeywords || '').trim();
  const routines = normalizeRoutines(
    get(
      'routines',
      'pausedRoutines',
      'paused_routines',
      'schedules',
      'scheduled_routines',
      'automations',
      'jobs',
      'scheduled_jobs',
      'scheduledJobs',
      'cron_jobs',
      'cronJobs'
    )
  );

  return {
    name,
    role,
    tone,
    instructions: instructionParts.join('\n\n').trim(),
    memory,
    skills,
    keywords,
    routines,
  };
}

function parseYamlFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  const fmLines = m[1].split(/\r?\n/);
  const meta = {};
  let currentListKey = null;

  for (const line of fmLines) {
    const listItem = line.match(/^\s*-\s+(.+)$/);
    if (listItem && currentListKey) {
      if (!Array.isArray(meta[currentListKey])) meta[currentListKey] = [];
      meta[currentListKey].push(listItem[1].trim().replace(/^["']|["']$/g, ''));
      continue;
    }
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1].trim();
    const val = kv[2].trim();
    if (!val) {
      currentListKey = key;
      meta[key] = [];
    } else if (val.startsWith('[') && val.endsWith(']')) {
      currentListKey = null;
      meta[key] = val
        .slice(1, -1)
        .split(',')
        .map((s) => s.trim().replace(/^["']|["']$/g, ''))
        .filter(Boolean);
    } else {
      currentListKey = null;
      meta[key] = val.replace(/^["']|["']$/g, '');
    }
  }

  return { meta, body: m[2].trim() };
}

function classifyHeading(heading) {
  const h = String(heading || '')
    .toLowerCase()
    .replace(/[*_`#:：]/g, '')
    .trim();
  if (/^(role|职责|核心职责|角色|定位|summary|description|简介|概要)$/.test(h)) return 'role';
  if (/^(tone|style|voice|personality|风格|语气|表达风格|沟通风格)$/.test(h)) return 'tone';
  if (/^(instructions?|system\s*prompt|custom\s*instructions?|persona|prompt|rules?|guidelines?|人设|指令|系统提示词|行为规范|核心规则|工作流)$/.test(h)) {
    return 'instructions';
  }
  if (/^(memor(?:y|ies)|memory\s*notes?|context|preferences?|user\s*preferences?|facts?|记忆|长期记忆|偏好|用户偏好|背景|上下文)$/.test(h)) {
    return 'memory';
  }
  if (/^(skills?|capabilities?|tools?|技能|核心技能|能力)$/.test(h)) return 'skills';
  if (/^(keywords?|tags?|topics?|关键词|标签)$/.test(h)) return 'keywords';
  if (/^(routines?|schedules?|scheduled\s*routines?|automations?|cron|例程|定时任务|周期任务)$/.test(h)) {
    return 'routines';
  }
  return null;
}

function parseSingleMarkdownBot(chunk, frontmatter = null) {
  const lines = String(chunk || '').split(/\r?\n/);
  let name = String(frontmatter?.name || '').trim();
  const sections = {
    role: String(frontmatter?.role || '').trim(),
    tone: String(frontmatter?.tone || '').trim(),
    instructions: '',
    memory: '',
    skills: Array.isArray(frontmatter?.skills) ? [...frontmatter.skills] : [],
    keywords: Array.isArray(frontmatter?.keywords)
      ? frontmatter.keywords.join(', ')
      : String(frontmatter?.keywords || '').trim(),
    routines: [],
  };

  let currentField = null;
  let currentBuffer = [];
  let sawStructuredSignal = Boolean(frontmatter && Object.keys(frontmatter).length > 0);
  const orphanLines = [];

  const flushSection = () => {
    if (!currentField) return;
    const content = currentBuffer.join('\n').trim();
    currentBuffer = [];
    if (!content) return;
    if (currentField === 'skills') {
      sections.skills = Array.from(new Set([...sections.skills, ...normalizeStringList(content)]));
    } else if (currentField === 'routines') {
      sections.routines = [...sections.routines, ...normalizeRoutines(content)];
    } else if (currentField === 'keywords') {
      const merged = normalizeStringList(content).join(', ');
      sections.keywords = sections.keywords ? `${sections.keywords}, ${merged}` : merged;
    } else if (currentField === 'role' || currentField === 'tone') {
      const cleanOne = content.replace(/^[-*•]\s*/, '').trim();
      sections[currentField] = sections[currentField] ? `${sections[currentField]}\n${cleanOne}` : cleanOne;
    } else {
      sections[currentField] = sections[currentField] ? `${sections[currentField]}\n\n${content}` : content;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r$/, '');
    const h1 = line.match(/^#\s+(.+)$/);
    if (h1 && !name) {
      flushSection();
      currentField = null;
      name = h1[1].replace(/^(?:bot|agent|专员)\s*[:：]\s*/i, '').trim();
      sawStructuredSignal = true;
      continue;
    }

    const hSub = line.match(/^#{2,4}\s+(.+)$/);
    if (hSub) {
      const mapped = classifyHeading(hSub[1]);
      if (mapped) {
        flushSection();
        currentField = mapped;
        sawStructuredSignal = true;
        continue;
      }
      // Subheading inside instructions or general markdown section
      if (currentField) {
        currentBuffer.push(line);
        continue;
      }
    }

    // Inline key: value bullets like "- **Role**: ..." or "Name: ..."
    if (!currentField) {
      const kv = line.match(/^(?:[-*•]\s*)?\*{0,2}([^:*：\n]{1,32})\*{0,2}\s*[:：]\s*(.+)$/);
      if (kv) {
        const keyText = kv[1].trim();
        const valText = kv[2].trim();
        if (/^(name|bot\s*name|名称|名字|昵称)$/i.test(keyText) && !name) {
          name = valText;
          sawStructuredSignal = true;
          continue;
        }
        const mapped = classifyHeading(keyText);
        if (mapped) {
          sawStructuredSignal = true;
          if (mapped === 'skills') {
            sections.skills = Array.from(new Set([...sections.skills, ...normalizeStringList(valText)]));
          } else if (mapped === 'routines') {
            sections.routines = [...sections.routines, ...normalizeRoutines(valText)];
          } else if (mapped === 'keywords') {
            sections.keywords = sections.keywords ? `${sections.keywords}, ${valText}` : valText;
          } else {
            sections[mapped] = sections[mapped] ? `${sections[mapped]}\n${valText}` : valText;
          }
          continue;
        }
      }
    }

    if (currentField) {
      currentBuffer.push(line);
    } else if (line.trim()) {
      orphanLines.push(line);
    }
  }
  flushSection();

  if (orphanLines.length > 0) {
    const orphanText = orphanLines.join('\n').trim();
    if (!sections.instructions) {
      sections.instructions = orphanText;
    } else {
      sections.instructions = `${orphanText}\n\n${sections.instructions}`;
    }
  }

  return {
    sawStructuredSignal,
    bot: {
      name,
      role: sections.role,
      tone: sections.tone,
      instructions: sections.instructions.trim(),
      memory: sections.memory.trim(),
      skills: sections.skills,
      keywords: sections.keywords.trim(),
      routines: sections.routines,
    },
  };
}

function tryParseMarkdownBots(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return null;

  // Unwrap a single outer ```markdown ... ``` block if present
  let body = trimmed;
  const mdFence = trimmed.match(/^```(?:markdown|md)\s*\n([\s\S]*?)```$/i);
  if (mdFence) {
    body = mdFence[1].trim();
  }

  // Case 1: Frontmatter + Markdown (OpenMausBot / bot.md style)
  const fm = parseYamlFrontmatter(body);
  if (fm) {
    const parsed = parseSingleMarkdownBot(fm.body, fm.meta);
    return { format: 'markdown', bots: [parsed.bot] };
  }

  // Case 2: Split multi-bot markdown on top-level "# " headings (when there are >= 2 H1 headings)
  const h1Positions = [];
  const lines = body.split(/\r?\n/);
  let inCodeFence = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*```/.test(lines[i])) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (!inCodeFence && /^#\s+\S/.test(lines[i])) {
      h1Positions.push(i);
    }
  }

  if (h1Positions.length >= 2) {
    const bots = [];
    for (let idx = 0; idx < h1Positions.length; idx += 1) {
      const start = h1Positions[idx];
      const end = idx + 1 < h1Positions.length ? h1Positions[idx + 1] : lines.length;
      const slice = lines.slice(start, end).join('\n').trim();
      const parsed = parseSingleMarkdownBot(slice);
      if (parsed.bot.name || parsed.bot.instructions || parsed.bot.role) {
        bots.push(parsed.bot);
      }
    }
    if (bots.length > 0) {
      return { format: 'markdown', bots };
    }
  }

  // Case 3: Single structured markdown bot
  const single = parseSingleMarkdownBot(body);
  if (single.sawStructuredSignal) {
    return { format: 'markdown', bots: [single.bot] };
  }

  return null;
}

function deriveFallbackName(filename, lang = 'en') {
  const clean = String(filename || '')
    .trim()
    .replace(/^.*[\\/]/, '')
    .replace(/\.(json|md|markdown|txt)$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  if (clean) return clean.slice(0, 60);
  return lang === 'zh' ? '导入的 Grok Bot' : 'Imported Grok Bot';
}

function buildConflictInfo(name, existingEntities = [], lang = 'en') {
  const normalizedTarget = String(name || '').trim().toLowerCase();
  const suffix = lang === 'zh' ? '（导入）' : ' (Imported)';
  if (!normalizedTarget) {
    return {
      exists: false,
      existingId: null,
      existingName: null,
      canOverwrite: false,
      isChiefName: false,
      suggestedName: name,
    };
  }

  const matched = (existingEntities || []).find(
    (e) => e && e.kind !== 'group' && String(e.name || '').trim().toLowerCase() === normalizedTarget
  );
  if (!matched) {
    return {
      exists: false,
      existingId: null,
      existingName: null,
      canOverwrite: false,
      isChiefName: false,
      suggestedName: name,
    };
  }

  const existingNamesLower = new Set(
    (existingEntities || []).map((e) => String(e?.name || '').trim().toLowerCase())
  );
  let suggestedName = `${name}${suffix}`;
  let counter = 2;
  while (existingNamesLower.has(suggestedName.toLowerCase())) {
    suggestedName = `${name}${suffix} ${counter}`;
    counter += 1;
  }

  const isChief = matched.id === 'chief' || matched.kind === 'chief';
  return {
    exists: true,
    existingId: matched.id,
    existingName: matched.name,
    canOverwrite: !isChief,
    isChiefName: isChief,
    suggestedName,
  };
}

function sanitizeParsedBot(rawBot, { idx, filename, existingEntities, defaultEngine, defaultModel, lang }) {
  const isZh = lang === 'zh';
  const baseName = String(rawBot.name || '').trim() || (idx === 0 ? deriveFallbackName(filename, lang) : `${deriveFallbackName(filename, lang)} ${idx + 1}`);
  let redactedCount = 0;
  const redactedLabels = new Set();

  const scrub = (value) => {
    const res = redactSecrets(value);
    redactedCount += res.count;
    for (const label of res.labels) redactedLabels.add(label);
    return res.text;
  };

  const name = scrub(baseName).slice(0, 80) || deriveFallbackName(filename, lang);
  const role = scrub(rawBot.role || (isZh ? '导入自 Grok Bot 的专员' : 'Imported Grok Bot Specialist')).slice(0, 240);
  const tone = scrub(
    rawBot.tone || (isZh ? '清晰自然，聚焦事实与实用建议。' : 'Clear, natural, factual, and helpful.')
  ).slice(0, 1000);
  const instructions = scrub(rawBot.instructions || '').slice(0, 64000);
  const memory = scrub(rawBot.memory || '').slice(0, 64000);
  const skills = normalizeStringList(rawBot.skills || []).map((s) => scrub(s).slice(0, 80)).filter(Boolean);
  const keywords = scrub(rawBot.keywords || skills.slice(0, 5).join(', ') || name).slice(0, 400);
  const pausedRoutines = normalizeRoutines(rawBot.routines || rawBot.pausedRoutines || []).map((r) => ({
    title: scrub(r.title).slice(0, 120),
    schedule: scrub(r.schedule).slice(0, 120),
    description: scrub(r.description).slice(0, 1000),
    status: 'paused',
  }));

  const conflict = buildConflictInfo(name, existingEntities, lang);
  const cleanEngine = normalizeEngineKind(defaultEngine || 'acp');
  const cleanModel = String(
    defaultModel || (cleanEngine === 'local' ? '' : 'gemini-4-hydrogen-medium')
  ).trim();

  return {
    tempId: `grok_preview_${idx + 1}_${crypto.randomBytes(3).toString('hex')}`,
    selected: true,
    name,
    role,
    tone,
    instructions,
    memory,
    skills,
    keywords,
    pausedRoutines,
    engine: cleanEngine,
    model: cleanModel,
    sandbox: true,
    redactedCount,
    redactedLabels: Array.from(redactedLabels),
    conflict,
    conflictAction: 'create_copy',
  };
}

export function parseGrokBotExport(
  rawText,
  {
    filename = '',
    existingEntities = [],
    defaultEngine = 'acp',
    defaultModel = 'gemini-4-hydrogen-medium',
    lang = 'en',
  } = {}
) {
  const isZh = lang === 'zh';
  const input = String(rawText ?? '').trim();
  if (!input) {
    const err = new Error(isZh ? '请先粘贴 Grok Bot 导出内容或选择文件' : 'Please paste Grok Bot export content or choose a file');
    err.statusCode = 400;
    throw err;
  }

  const warnings = [];
  let format = 'plaintext';
  let rawBots = null;

  // 1. Try JSON extraction
  for (const candidate of extractBalancedJsonCandidates(input)) {
    const parsed = tryParseJsonRelaxed(candidate);
    if (parsed) {
      const extracted = extractBotsFromJsonPayload(parsed);
      if (extracted && extracted.length > 0) {
        format = parsed && !Array.isArray(parsed) && parsed.format === 'grok-bot-export' ? 'grok-bot-export' : 'json';
        rawBots = extracted.map(mapRawJsonBot);
        break;
      }
    }
  }

  // 2. Fall back to structured Markdown / Frontmatter
  if (!rawBots) {
    const mdResult = tryParseMarkdownBots(input);
    if (mdResult && mdResult.bots.length > 0) {
      format = mdResult.format;
      rawBots = mdResult.bots;
    }
  }

  // 3. Fall back to plain text single-bot draft
  if (!rawBots) {
    format = 'plaintext';
    rawBots = [
      {
        name: deriveFallbackName(filename, lang),
        role: isZh ? '导入自 Grok Bot 的专员' : 'Imported Grok Bot Specialist',
        tone: '',
        instructions: input,
        memory: '',
        skills: [],
        keywords: '',
        routines: [],
      },
    ];
    warnings.push(
      isZh
        ? '未检测到标准 JSON 或 Markdown 分段结构，已将全文作为单个 Bot 的人设指令草稿导入，请在下方核对名称与职责。'
        : 'No structured JSON or Markdown sections were detected. Imported the text as a single draft bot—please review its name and role below.'
    );
  }

  if (rawBots.length > MAX_IMPORT_BOTS) {
    warnings.push(
      isZh
        ? `检测到 ${rawBots.length} 个 Bot，为确保安全单次最多预览并导入前 ${MAX_IMPORT_BOTS} 个。`
        : `Detected ${rawBots.length} bots; truncated to the first ${MAX_IMPORT_BOTS} for safety.`
    );
    rawBots = rawBots.slice(0, MAX_IMPORT_BOTS);
  }

  const items = rawBots.map((rawBot, idx) =>
    sanitizeParsedBot(rawBot, {
      idx,
      filename,
      existingEntities,
      defaultEngine,
      defaultModel,
      lang,
    })
  );

  const totalRedactions = items.reduce((sum, item) => sum + Number(item.redactedCount || 0), 0);
  if (totalRedactions > 0) {
    warnings.push(
      isZh
        ? `安全扫描已自动脱敏 ${totalRedactions} 处疑似密钥或 Token，已替换为 [REDACTED]。`
        : `Security scanner automatically redacted ${totalRedactions} potential secret(s)/token(s).`
    );
  }

  const totalPausedRoutines = items.reduce((sum, item) => sum + item.pausedRoutines.length, 0);
  if (totalPausedRoutines > 0) {
    warnings.push(
      isZh
        ? `检测到 ${totalPausedRoutines} 条 Grok 例程，导入后将默认保持暂停备注状态，不会自动触发执行。`
        : `Found ${totalPausedRoutines} Grok routine(s); they will be saved in a paused reference-only state.`
    );
  }

  return {
    format,
    warnings,
    totalRedactions,
    totalPausedRoutines,
    items,
  };
}
