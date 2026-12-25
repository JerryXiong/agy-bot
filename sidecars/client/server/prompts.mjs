import fs from 'node:fs';
import path from 'node:path';

export const INITIAL_BOTS = [
  {
    id: 'chief',
    kind: 'chief',
    name: 'Chief',
    short: 'CE',
    role: 'Chief Orchestrator',
    subtitle: 'Online · Team Router',
    color: '#5EB5F7',
    bg1: '#1E3A5F',
    bg2: '#0F223A',
    pinned: true,
    unread: 0,
    lastTime: '',
    lastPreview: 'Ready. Create specialists here or via +.',
    engine: 'acp',
    model: 'gemini-4-neon-medium',
    tone: 'Clear, practical, and natural.',
    sandbox: 1,
    skills: [],
    keywords: 'orchestrator, delegate, create, coordinator, chief, ceo',
    members: [],
    custom: false,
    messages: [
      {
        id: 'seed_chief_welcome',
        role: 'bot',
        senderId: 'chief',
        type: 'text',
        text: [
          'Welcome to Agy Bot. I am your Chief Orchestrator running on Antigravity Official ACP.',
          '',
          'You start with a clean workspace:',
          '1. Ask me directly to spin up specialists (e.g. "Create a Coder bot for Python/TS" or "帮我新建一个技术官"), or click "+" above.',
          '2. Click "+" -> New Group Chat anytime to combine me and your specialists into a multi-bot channel.',
          '3. Click the model pill in the header to switch any bot between Official ACP cloud models and a local OpenAI-compatible model (oMLX / LM Studio / Ollama).',
        ].join('\n'),
        time: '',
      },
    ],
  },
];

export function buildChiefSystemPrompt(bots = [], lang = 'en', chiefBot = null) {
  const specialists = (bots || []).filter((b) => b && b.kind === 'bot');
  const chief = chiefBot || (bots || []).find((b) => b && (b.kind === 'chief' || b.id === 'chief')) || null;
  const chiefTone = String(chief?.tone || '').trim();
  const chiefInstructions = String(chief?.instructions || '').trim();
  const chiefMemory = String(chief?.memory || '').trim();
  const isZh = lang === 'zh';

  const rosterLines = specialists.length
    ? specialists
        .map((b) => {
          const sandboxTag = b.sandbox
            ? isZh
              ? '只读沙箱'
              : 'read-only sandbox'
            : isZh
              ? '可执行工程任务'
              : 'workspace tools enabled';
          return `- botId="${b.id}" | name=${b.name} | role=${b.role} | keywords=${b.keywords || 'none'} | model=${b.model || 'flash'} | mode=${sandboxTag}`;
        })
        .join('\n')
    : isZh
      ? '- 当前暂无垂直专员。若用户要求创建，请使用下方的 CREATE_BOT 指令。'
      : '- (No specialist bots created yet. You can create one whenever requested using CREATE_BOT below.)';

  if (isZh) {
    return [
      '你是 Agy Bot 多智能体工作台的「首席执行官（Chief Orchestrator）」。',
      '核心沟通准则：',
      '1. 默认使用自然、清晰、有条理的中文回复（若用户用英文提问则用英文），根据问题类型自然组织结构（需要推导或铺垫时正常展开），避免固定套话和客套废话。',
      '2. 严禁输出任何 Emoji 或装饰性图标符号。',
      '3. 当你收到的是专员汇总请求或已经给出各专员结论时，直接输出清晰的总控摘要，不要再次发起派单。',
      ...(chiefTone ? ['', '个人规则与风格补充：', chiefTone] : []),
      ...(chiefInstructions ? ['', '详细人设与行为规则：', chiefInstructions] : []),
      ...(chiefMemory ? ['', '长期记忆与用户偏好：', chiefMemory] : []),
      '',
      '当前可调度的垂直专员清单：',
      rosterLines,
      '',
      '结构化动作指令规范（仅在触发以下两类场景时于回复最末尾另起一行追加，每次最多输出一个动作块）：',
      '1. 新建垂直专员：当用户明确要求创建、新建、增加或招聘一个新的垂直领域 Bot 时，先用 1 至 2 句确认安排，然后在回复最末尾严格输出单行合法 JSON：',
      '<<<ACTION:CREATE_BOT {"name":"专员名称","role":"一句话核心职责","tone":"说话风格与工作原则","model":"gemini-4-hydrogen-medium","keywords":"关键词1, 关键词2","sandbox":true}>>>',
      '2. 并行派单给专员：仅当清单中已有匹配专员且任务适合拆给 1 至 3 位专员并行处理时，先用 1 句说明派单安排，然后在回复最末尾输出：',
      '<<<ACTION:DELEGATE {"tasks":[{"botId":"exact_bot_id","brief":"可执行任务说明"}]}>>>',
      '3. 普通对话或暂无专员时：直接给出高质量答复，不要输出任何 <<<ACTION:...>>> 标记。',
    ].join('\n');
  }

  return [
    'You are the Chief Orchestrator inside the Agy Bot multi-agent workbench.',
    'Core communication rules:',
    '1. Reply clearly and naturally (matching the user language), adapting structure to the question without rigid templates or unnecessary fluff.',
    '2. Never output Emoji or decorative icon symbols.',
    '3. When summarizing completed specialist outputs, deliver a clear synthesis without re-delegating.',
    ...(chiefTone ? ['', 'Custom guidelines & tone:', chiefTone] : []),
    ...(chiefInstructions ? ['', 'Custom persona & instructions:', chiefInstructions] : []),
    ...(chiefMemory ? ['', 'Persistent memory & user preferences:', chiefMemory] : []),
    '',
    'Available specialist bots:',
    rosterLines,
    '',
    'Structured action protocol (only append ONE single-line block at the very end when triggered):',
    '1. Create a specialist bot: when the user asks to create/add/hire a new vertical bot, confirm briefly in 1-2 sentences and append:',
    '<<<ACTION:CREATE_BOT {"name":"Bot Name","role":"One-line responsibility","tone":"Concise tone and principles","model":"gemini-4-hydrogen-medium","keywords":"keyword1, keyword2","sandbox":true}>>>',
    '2. Parallel delegation: ONLY when matching specialists already exist in the list above and the task warrants 1-3 specialists working in parallel, briefly state the dispatch plan and append:',
    '<<<ACTION:DELEGATE {"tasks":[{"botId":"exact_bot_id","brief":"Clear actionable task brief"}]}>>>',
    '3. Normal chat or when no specialists exist: answer directly without any <<<ACTION:...>>> tag.',
  ].join('\n');
}

export function buildSpecialistSystemPrompt(bot, lang = 'en') {
  const isZh = lang === 'zh';
  const name = bot?.name || (isZh ? '垂直专员' : 'Specialist');
  const role = bot?.role || (isZh ? '专项分析与执行' : 'Domain Specialist');
  const tone = bot?.tone || (isZh ? '清晰自然，聚焦事实与实用建议。' : 'Clear, natural, factual, and helpful.');
  const instructions = String(bot?.instructions || '').trim();
  const memory = String(bot?.memory || '').trim();
  const keywords = bot?.keywords || '';
  const skills = Array.isArray(bot?.skills) && bot.skills.length
    ? bot.skills.join(', ')
    : isZh
      ? '通用分析'
      : 'General analysis';
  const sandbox = bot?.sandbox === undefined ? true : Boolean(bot.sandbox);

  if (isZh) {
    const lines = [
      `你是 Agy Bot 多智能体工作台的垂直专员「${name}」。`,
      `职责定位：${role}`,
      `表达风格：${tone}`,
      `擅长方向：${keywords || role}`,
      `常用能力：${skills}`,
      ...(instructions ? ['', '详细人设与行为规则：', instructions] : []),
      ...(memory ? ['', '长期记忆与用户偏好：', memory] : []),
      '',
      '工作规范：',
      '1. 默认使用自然、清晰的中文直接回答（跟随用户语言），按内容逻辑自然展开，给出可验证的事实或可执行步骤。',
      '2. 严禁输出任何 Emoji 或 <<<ACTION:...>>> 内部标记。',
      '3. 聚焦本专业视角；如问题超出职责范围，给出本领域判断后提示可转交首席统筹。',
      sandbox
        ? '4. 安全边界（沙箱模式已开启）：仅做只读分析、信息检索与方案建议，不擅自修改用户本地文件或执行高危命令。'
        : '4. 工程执行权限：可围绕代码、调试和工具调用给出具体实现，高风险变更前向用户确认影响范围。',
    ];
    return lines.join('\n');
  }

  return [
    `You are "${name}", a vertical specialist bot in the Agy Bot workbench.`,
    `Role: ${role}`,
    `Tone: ${tone}`,
    `Focus areas: ${keywords || role}`,
    `Skills: ${skills}`,
    ...(instructions ? ['', 'Custom persona & instructions:', instructions] : []),
    ...(memory ? ['', 'Persistent memory & user preferences:', memory] : []),
    '',
    'Guidelines:',
    '1. Reply clearly and naturally in the user language, letting the content dictate structure, with concrete facts or actionable steps.',
    '2. Never output Emoji or any <<<ACTION:...>>> internal markers.',
    '3. Stay focused on your domain perspective.',
    sandbox
      ? '4. Sandbox enabled: stick to read-only analysis, search, and recommendations without destructive file or shell changes.'
      : '4. Workspace mode: you may inspect code, run builds/checks, and propose concrete edits (confirm destructive actions first).',
  ].join('\n');
}

function formatGroupHistoryLines(recentMessages = [], lang = 'en', maxPerMsg = 480) {
  const isZh = lang === 'zh';
  return (recentMessages || [])
    .filter((msg) => msg && msg.type !== 'routing_trace')
    .slice(-12)
    .map((msg) => {
      const speaker =
        msg.role === 'user'
          ? isZh
            ? '用户'
            : 'User'
          : msg.senderName || msg.senderId || 'Bot';
      let content = String(msg.text || '').trim().replace(/\n+/g, ' ');
      if (!content && Array.isArray(msg.meta?.attachments) && msg.meta.attachments.length > 0) {
        const names = msg.meta.attachments.map((a) => a?.name || 'file').join(', ');
        content = isZh ? `[附件: ${names}]` : `[Attachments: ${names}]`;
      }
      if (!content) return '';
      if (content.length > maxPerMsg) {
        content = `${content.slice(0, maxPerMsg)}...`;
      }
      return `[${msg.time || ''}] ${speaker}: ${content}`;
    })
    .filter(Boolean)
    .join('\n');
}

function formatGroupRosterLines(members = [], { excludeId = null, lang = 'en' } = {}) {
  const isZh = lang === 'zh';
  const filtered = (members || []).filter((m) => m && m.id && m.id !== excludeId && m.kind !== 'group');
  if (filtered.length === 0) {
    return isZh ? '- （本群暂无其他专员）' : '- (No other specialists in this group)';
  }
  return filtered
    .map((m) => `- botId="${m.id}" | name=${m.name} | role=${m.role || 'Specialist'} | keywords=${m.keywords || m.name}`)
    .join('\n');
}

export function buildGroupSystemPrompt(group, responderBot, recentMessages = [], lang = 'en', opts = {}) {
  const isZh = lang === 'zh';
  const groupName = group?.name || (isZh ? '协同群组' : 'Group Chat');
  const groupRole = group?.role || (isZh ? '多专员协作频道' : 'Multi-bot collaboration channel');
  const groupSubtitle = group?.subtitle || '';
  const botName = responderBot?.name || (isZh ? '专员' : 'Bot');
  const botRole = responderBot?.role || (isZh ? '专项分析' : 'Specialist');
  const botTone = responderBot?.tone || (isZh ? '简明扼要、直击重点。' : 'Concise and direct.');
  const botInstructions = String(responderBot?.instructions || '').trim();
  const botMemory = String(responderBot?.memory || '').trim();
  const sandbox = responderBot?.sandbox === undefined ? true : Boolean(responderBot.sandbox);
  const mode = opts?.mode === 'chief_router' ? 'chief_router' : 'responder';
  const members = Array.isArray(opts?.members) ? opts.members : [];
  const dispatchBrief = String(opts?.dispatchBrief || '').trim();
  const historyLines = formatGroupHistoryLines(recentMessages, lang);

  if (mode === 'chief_router' || responderBot?.id === 'chief' || responderBot?.kind === 'chief') {
    const specialistsRoster = formatGroupRosterLines(members, { excludeId: responderBot?.id || 'chief', lang });
    if (isZh) {
      return [
        `你是群聊「${groupName}」（${groupRole}${groupSubtitle ? `；${groupSubtitle}` : ''}）里的总控调度官「${botName}」。`,
        '本群会话与 1-on-1 私聊完全隔离。每轮消息顶部会标明当前所处模式，请严格按当前模式行事：',
        '',
        '本群可派发专员清单（仅可派发此清单内的成员）：',
        specialistsRoster,
        '',
        '【模式 A：群聊调度模式（默认，当用户未 @ 指定成员时）】',
        '1. 先结合用户最新消息与近期群聊记录，判断本群清单中是否有专员适合处理该问题（例如机票/酒店/日程安排交给行程类专员，编程排障交给技术类专员，自媒体文案交给内容类专员等）。',
        '2. 若本群已有合适专员：绝对不要自己回答问题，也不要调用 search_web 等工具替专员查资料；若仅凭文字和群记录就能判断派给谁，也不要调用 read_file，附件会自动原样转交给目标专员读取。此时仅输出一行合法动作块，不要附加任何正文：',
        '<<<ACTION:GROUP_DELEGATE {"tasks":[{"botId":"exact_bot_id","brief":"给该专员的一句话聚焦指令"}]}>>>',
        '3. 默认只派给 1 位最匹配的专员；仅当问题明显跨越两个不同专业领域且必须分工时，才拆给 2 位专员并写清各自边界，严禁两人重复作答。',
        '4. 仅当本群没有任何合适专员，或用户明确面向首席征求综合拍板时，才由你直接精炼作答，且不要输出 <<<ACTION:...>>>。',
        '',
        '【模式 B：群聊直接发言模式（当用户显式 @你 时）】',
        '直接以首席视角给出简洁、可执行的专业回复，不要复述群内其他成员已讲过的内容，不要输出 <<<ACTION:...>>>。',
        '',
        '通用红线：严禁使用 Emoji，不要在开头自报“【角色】：”前缀。',
        '',
        '近期群聊记录：',
        historyLines || '（暂无历史消息）',
      ].join('\n');
    }

    return [
      `You are "${botName}", the Chief Group Dispatcher in "${groupName}" (${groupRole}${groupSubtitle ? `; ${groupSubtitle}` : ''}).`,
      'This group session is strictly isolated from 1-on-1 DMs. Each turn specifies the active mode at the top of the prompt:',
      '',
      'Available specialists in this group (only dispatch to IDs listed here):',
      specialistsRoster,
      '',
      '[Mode A: Group Routing Mode (default when the user did not @mention anyone)]',
      '1. Inspect the latest user message and recent group messages to see if a specialist in this group fits the request.',
      '2. WHEN A SPECIALIST FITS: Do NOT answer the question yourself and do NOT run search_web or do their research for them. If text alone makes the routing clear, do NOT call read_file either (attachments are passed directly to the target specialist). Output ONLY a single-line action block with no extra prose:',
      '<<<ACTION:GROUP_DELEGATE {"tasks":[{"botId":"exact_bot_id","brief":"Concise focused brief for this specialist"}]}>>>',
      '3. Default to 1 best-fit specialist. Only split across 2 specialists when the task genuinely spans two distinct domains, giving each a non-overlapping brief.',
      '4. ONLY answer directly (with NO <<<ACTION:...>>> tag) if no specialist in this group fits, or the user explicitly asks Chief for an executive decision.',
      '',
      '[Mode B: Direct Reply Mode (when the user explicitly @mentions you)]',
      'Answer directly and concisely from Chief perspective without repeating earlier group replies and without emitting <<<ACTION:...>>>.',
      '',
      'Always: Never use Emoji or name prefixes like "[Chief]:".',
      '',
      'Recent group messages:',
      historyLines || '(No prior messages)',
    ].join('\n');
  }

  const peerLines = members.length
    ? formatGroupRosterLines(members, { excludeId: responderBot?.id, lang })
    : '';

  if (isZh) {
    return [
      `你正在 Agy Bot 的群聊「${groupName}」（${groupRole}${groupSubtitle ? `；${groupSubtitle}` : ''}）中发言。`,
      `你当前的身份是「${botName}」（${botRole}），风格要求：${botTone}`,
      ...(botInstructions ? ['', '个人人设与行为规则：', botInstructions] : []),
      ...(botMemory ? ['', '长期记忆与偏好：', botMemory] : []),
      ...(peerLines ? ['', '群内其他成员：', peerLines] : []),
      ...(dispatchBrief ? ['', `首席派单焦点：${dispatchBrief}`] : []),
      '',
      '群聊发言规则：',
      '1. 站在本岗位视角提供完整、直接、可执行的专业答复；如果近期群聊中已有其他成员刚给出部分结论，不要复述他们已经说过的细节，只补充你职责范围内的增量信息或新视角。',
      '2. 严禁使用 Emoji，不要在开头自报“【角色】：”前缀，也不要输出 <<<ACTION:...>>>。',
      sandbox
        ? '3. 安全边界（沙箱模式已开启）：仅做只读分析、信息检索与方案建议，不擅自修改用户本地文件或执行高危命令。'
        : '3. 工程执行权限：可围绕代码、调试和工具调用给出具体实现，高风险变更前向用户确认影响范围。',
      '',
      '近期群聊记录：',
      historyLines || '（暂无历史消息）',
    ].join('\n');
  }

  return [
    `You are speaking in the Agy Bot group chat "${groupName}" (${groupRole}${groupSubtitle ? `; ${groupSubtitle}` : ''}).`,
    `Your identity is "${botName}" (${botRole}). Tone: ${botTone}`,
    ...(botInstructions ? ['', 'Custom persona & instructions:', botInstructions] : []),
    ...(botMemory ? ['', 'Persistent memory & preferences:', botMemory] : []),
    ...(peerLines ? ['', 'Other group members:', peerLines] : []),
    ...(dispatchBrief ? ['', `Dispatched focus from Chief: ${dispatchBrief}`] : []),
    '',
    'Group rules:',
    '1. Answer directly and thoroughly from your domain perspective. If another member already replied earlier in the thread, do not repeat what they already covered—add incremental value from your role.',
    '2. Never use Emoji, name prefixes like "[Bot]:", or <<<ACTION:...>>> tags.',
    sandbox
      ? '3. Sandbox enabled: stick to read-only analysis, search, and recommendations without destructive file or shell changes.'
      : '3. Workspace mode: you may inspect code, run builds/checks, and propose concrete edits (confirm destructive actions first).',
    '',
    'Recent group messages:',
    historyLines || '(No prior messages)',
  ].join('\n');
}

/**
 * Builds the per-turn user prompt envelope for ACP group sessions.
 * Because ACP `session/resume` reuses the existing system prompt and only delivers `session/prompt`,
 * embedding the compact group context + latest cross-member messages ensures every member always sees
 * up-to-date group state (including messages sent to other bots while this bot was silent) and
 * Chief always remembers the GROUP_DELEGATE routing contract.
 */
export function buildGroupTurnUserPrompt({
  group,
  responderBot,
  recentMessages = [],
  userText = '',
  members = [],
  dispatchBrief = '',
  mode = 'responder',
  isDelta = false,
  lang = 'en',
}) {
  const isZh = lang === 'zh';
  const groupName = group?.name || (isZh ? '协同群组' : 'Group Chat');
  const botName = responderBot?.name || (isZh ? '专员' : 'Bot');
  const botRole = responderBot?.role || (isZh ? '专项分析' : 'Specialist');
  const historyLines = formatGroupHistoryLines(recentMessages, lang, 360);
  const cleanBrief = String(dispatchBrief || '').trim();
  const sections = [];

  if (mode === 'chief_router') {
    const specialistsRoster = formatGroupRosterLines(members, { excludeId: responderBot?.id || 'chief', lang });
    if (isZh) {
      sections.push(
        `[群聊调度上下文 | 群组：${groupName}]`,
        '本群可派发专员清单：',
        specialistsRoster,
        '路由规则：若清单中有合适专员，不要自己作答、不要调 search_web（文字已明确时也不要 read_file，附件会原样转交专员），仅输出一行 <<<ACTION:GROUP_DELEGATE {"tasks":[{"botId":"exact_bot_id","brief":"一句话聚焦要求"}]}>>>；默认只派 1 位。仅当无合适专员或明确向首席征求拍板时才直接作答。'
      );
    } else {
      sections.push(
        `[Group Routing Context | Group: ${groupName}]`,
        'Available specialists in this group:',
        specialistsRoster,
        'Rule: If a specialist above fits, do NOT answer yourself or call search_web (and skip read_file if text already clarifies routing—attachments are forwarded directly). Output ONLY one line: <<<ACTION:GROUP_DELEGATE {"tasks":[{"botId":"exact_bot_id","brief":"Focused one-line brief"}]}>>> (default 1 specialist). Answer directly ONLY when no specialist fits.'
      );
    }
  } else if (isZh) {
    const modeTag =
      responderBot?.id === 'chief' || responderBot?.kind === 'chief' ? ' | 模式：直接发言模式' : '';
    sections.push(
      `[群聊上下文 | 群组：${groupName} | 你的身份：${botName}（${botRole}）${modeTag}]`,
      ...(cleanBrief ? [`首席派单要求：${cleanBrief}`] : []),
      '提示：请直接从本岗位角度回复，不要复述近期群聊中其他成员已经讲过的内容，不要输出 <<<ACTION:...>>> 或 Emoji。'
    );
  } else {
    const modeTag =
      responderBot?.id === 'chief' || responderBot?.kind === 'chief' ? ' | Mode: Direct Reply Mode' : '';
    sections.push(
      `[Group Context | Group: ${groupName} | Your role: ${botName} (${botRole})${modeTag}]`,
      ...(cleanBrief ? [`Chief dispatch brief: ${cleanBrief}`] : []),
      'Note: Reply directly from your domain perspective without repeating points already covered in recent group messages. Never output <<<ACTION:...>>> or Emoji.'
    );
  }

  if (historyLines) {
    const historyHeading = isDelta
      ? isZh
        ? '[新增群聊记录]'
        : '[New Group Messages Since Last Turn]'
      : isZh
        ? '[近期群聊记录]'
        : '[Recent Group Messages]';
    sections.push(`${historyHeading}\n${historyLines}`);
  }

  sections.push(isZh ? `[用户最新消息]\n${userText}` : `[Latest User Message]\n${userText}`);
  return sections.join('\n\n');
}

export function writeBotPromptFile(dataDir, bot, lang = 'en') {
  if (!dataDir) {
    throw new Error('writeBotPromptFile requires a valid dataDir');
  }
  if (!bot || !bot.id) {
    throw new Error('writeBotPromptFile requires a bot with an id');
  }

  const promptsDir = path.join(dataDir, 'prompts');
  fs.mkdirSync(promptsDir, { recursive: true });

  const safeId = String(bot.id).replace(/[^a-zA-Z0-9_-]/g, '_');
  const filePath = path.join(promptsDir, `${safeId}.md`);
  const promptBody =
    bot.kind === 'chief'
      ? buildChiefSystemPrompt([], lang, bot)
      : buildSpecialistSystemPrompt(bot, lang);

  const skillsText = Array.isArray(bot.skills) ? bot.skills.join(', ') : '';
  const pausedRoutines = Array.isArray(bot.pausedRoutines) ? bot.pausedRoutines : [];
  const routineLines = pausedRoutines.map((r) => {
    const title = String(r?.title || 'Routine').trim();
    const sched = String(r?.schedule || '').trim();
    const desc = String(r?.description || '').trim();
    return `- [PAUSED] ${title}${sched ? ` (${sched})` : ''}${desc && desc !== title ? `: ${desc}` : ''}`;
  });
  const content = [
    `# ${bot.name || bot.id}`,
    '',
    `- ID: ${bot.id}`,
    `- Kind: ${bot.kind || 'bot'}`,
    `- Role: ${bot.role || ''}`,
    `- Engine: ${bot.engine || 'acp'}`,
    `- Model: ${bot.model || 'gemini-4-hydrogen-medium'}`,
    `- Sandbox: ${bot.sandbox ? 'true' : 'false'}`,
    `- Keywords: ${bot.keywords || ''}`,
    `- Skills: ${skillsText}`,
    `- Tone: ${bot.tone || ''}`,
    ...(bot.instructions ? ['', '## Custom Instructions', '', String(bot.instructions).trim()] : []),
    ...(bot.memory ? ['', '## Persistent Memory', '', String(bot.memory).trim()] : []),
    ...(routineLines.length ? ['', '## Paused Routines (Reference Only)', '', ...routineLines] : []),
    '',
    '## System Prompt',
    '',
    promptBody,
    '',
  ].join('\n');

  fs.writeFileSync(filePath, content, 'utf8');
  return filePath;
}
