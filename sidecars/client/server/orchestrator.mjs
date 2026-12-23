/**
 * Multi-bot orchestrator for Agy Bot sidecar.
 * Handles:
 *  1. Chief dynamic specialist bot creation (CREATE_BOT action + mock fallback)
 *  2. Chief parallel delegation & executive synthesis (DELEGATE action + mock fallback)
 *  3. Direct 1-on-1 specialist bot conversation (Official ACP / Local OpenAI API / mock)
 *  4. Manual group chat sequential orchestration (@mentions or group members)
 *  5. CC ingest to Chief, interactive permissions, & run cancellation
 *
 * Pure Node ESM, zero external dependencies, zero emoji.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { normalizeEngineKind, resolveDataDir } from './db.mjs';
import {
  buildChiefSystemPrompt,
  buildSpecialistSystemPrompt,
  buildGroupSystemPrompt,
  buildGroupTurnUserPrompt,
  writeBotPromptFile,
} from './prompts.mjs';
import { isAcpAvailable, runAcpTurn, closeAcpClient, getAcpSessionContextUsage } from './engine-acp.mjs';
import { runLocalTurn, resolveLocalConfig, resolveProviderForBot } from './engine-local.mjs';
import { computeEntityContextUsage } from './context-usage.mjs';
import {
  extractPermissionSignature,
  isAlwaysAllowOption,
  isRejectOption,
  pickAllowOption,
  pickOnceEquivalentOption,
} from './permission-grants.mjs';

const BOT_PALETTES = [
  { color: '#10B981', bg1: '#133A2E', bg2: '#0A211A' },
  { color: '#F472B6', bg1: '#461C36', bg2: '#291020' },
  { color: '#60A5FA', bg1: '#1B365D', bg2: '#0E1E36' },
  { color: '#F59E0B', bg1: '#422C10', bg2: '#271908' },
  { color: '#A78BFA', bg1: '#2E1F4F', bg2: '#1A112C' },
  { color: '#2DD4BF', bg1: '#123A36', bg2: '#09201E' },
];

class EngineUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EngineUnavailableError';
  }
}

export function nowHHMM(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function previewText(text, maxLen = 56) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= maxLen) return flat;
  return `${flat.slice(0, maxLen)}...`;
}

function makeShortLabel(name) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return 'BT';
  if (/^[A-Za-z0-9]/.test(cleanName)) {
    const words = cleanName.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return (words[0][0] + words[1][0]).toUpperCase();
    }
    return cleanName.slice(0, 2).toUpperCase();
  }
  return cleanName.slice(0, 2);
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function isAbortError(err) {
  return Boolean(
    err &&
      (err.name === 'AbortError' ||
        err.code === 'ABORT_ERR' ||
        String(err.message || '').toLowerCase().includes('abort'))
  );
}

export function parseActionBlocks(rawText) {
  const text = String(rawText || '');
  const actions = [];
  const blockRegex = /<<<ACTION:(CREATE_BOT|DELEGATE|GROUP_DELEGATE)\s*([\s\S]*?)>>>/g;

  let match;
  while ((match = blockRegex.exec(text)) !== null) {
    const type = match[1];
    const jsonStr = match[2].trim();
    try {
      const payload = JSON.parse(jsonStr);
      actions.push({ type, payload });
    } catch {
      // Ignore malformed JSON action blocks while still stripping tag
    }
  }

  const visibleText = text
    .replace(/<<<ACTION:[\s\S]*?>>>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { visibleText, actions };
}

export function stripStreamingActionTags(rawText) {
  const text = String(rawText || '');
  return text
    .replace(/<<<ACTION:[\s\S]*?>>>/g, '')
    .replace(/<<<ACTION:[\s\S]*$/g, '')
    .replace(/<{1,3}$/g, '')
    .trimEnd();
}

export function parseCreateBotIntent(text) {
  const input = String(text || '').trim();

  // Chinese pattern
  const zhMatch = input.match(
    /(?:创建|新建|加一个|加个|招一个|建一个|建个)\s*(?:一个|一位|新的)?\s*[「“]?([A-Za-z0-9\u4e00-\u9fa5_-]{2,16}?)[」”]?\s*(?:Bot|bot|专员|助手)?(?:[，,。:\s]|$)(.*)/
  );
  if (zhMatch) {
    let name = zhMatch[1].replace(/(?:负责|用来|专门|帮我)$/g, '').trim();
    if (!name || name.length < 2) name = '新专员';
    const tail = (zhMatch[2] || '').replace(/^(?:负责|用来|帮我|专门)\s*/, '').trim();
    const role = tail || `${name}专项分析与执行`;
    const keywordSet = new Set([name]);
    if (tail) {
      const tokens = tail
        .split(/[，,、。\s和与及]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && t.length <= 12);
      for (const tk of tokens.slice(0, 5)) {
        keywordSet.add(tk);
      }
    }
    return {
      name,
      role,
      tone: '清晰自然，聚焦本领域事实与实用建议。',
      model: 'gemini-4-hydrogen-medium',
      keywords: Array.from(keywordSet).join(', '),
      sandbox: true,
    };
  }

  // English pattern: "Create a Coder bot focused on TypeScript" / "Add an Analyst specialist..."
  const enMatch = input.match(
    /\b(?:create|add|hire|make|spawn|new)\s+(?:an?\s+|new\s+)?([A-Za-z0-9_-]{2,20}(?:\s+[A-Za-z0-9_-]{2,16})?)\s+(?:specialist|assistant|agent|bot)\b(?:[\s,:-]*(.*))?$/i
  );
  if (enMatch) {
    const name = enMatch[1].trim();
    const tail = (enMatch[2] || '').replace(/^(?:for|to|focused on|about|that)\s+/i, '').trim();
    const role = tail || `${name} specialist`;
    const keywordSet = new Set([name.toLowerCase()]);
    if (tail) {
      for (const tk of tail.split(/[,;\s]+/).filter((w) => w.length >= 3).slice(0, 5)) {
        keywordSet.add(tk.toLowerCase());
      }
    }
    return {
      name,
      role,
      tone: 'Concise, factual, actionable.',
      model: 'gemini-4-hydrogen-medium',
      keywords: Array.from(keywordSet).join(', '),
      sandbox: true,
    };
  }

  return null;
}

function pickPalette(existingCount) {
  return BOT_PALETTES[existingCount % BOT_PALETTES.length];
}

function splitKeywords(keywordsStr) {
  return String(keywordsStr || '')
    .split(/[,，、;\s]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function pickMockSpecialists(entities, userText) {
  const specialists = entities.filter((e) => e.kind === 'bot');
  if (specialists.length === 0) return [];

  const textLower = String(userText || '').toLowerCase();
  const scored = specialists.map((bot) => {
    let score = 0;
    if (textLower.includes(bot.name.toLowerCase()) || textLower.includes(bot.id.toLowerCase())) {
      score += 10;
    }
    for (const kw of splitKeywords(bot.keywords)) {
      if (kw.length >= 1 && textLower.includes(kw.toLowerCase())) {
        score += bot.custom ? 6 : 3;
      }
    }
    return { bot, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const picked = [];
  for (const item of scored) {
    if (item.score > 0 && picked.length < 2) {
      picked.push(item.bot);
    }
  }

  if (picked.length === 0) {
    picked.push(specialists[0]);
  }
  if (picked.length < 2 && specialists.length > 1) {
    const second = specialists.find((b) => !picked.some((p) => p.id === b.id));
    if (second) picked.push(second);
  }

  return picked.slice(0, 2);
}

function resolveGroupMembers(entities, group) {
  const nonGroup = entities.filter((e) => e.kind !== 'group');
  const memberSet = new Set(Array.isArray(group?.members) ? group.members : []);
  const scoped = memberSet.size > 0 ? nonGroup.filter((e) => memberSet.has(e.id)) : nonGroup;
  return scoped.length > 0 ? scoped : nonGroup;
}

function parseExplicitGroupMentions(candidates, userText) {
  const found = [];
  const seen = new Set();
  const mentionRegex = /@([A-Za-z0-9\u4e00-\u9fa5_-]{1,20})/g;
  let match;
  while ((match = mentionRegex.exec(String(userText || ''))) !== null) {
    const token = match[1].toLowerCase();
    const hit = candidates.find(
      (b) =>
        b.name.toLowerCase() === token ||
        String(b.short || '').toLowerCase() === token ||
        b.id.toLowerCase() === token
    );
    if (hit && !seen.has(hit.id)) {
      seen.add(hit.id);
      found.push(hit);
    }
  }
  return found;
}

function pickBestGroupSpecialist(specialists, userText) {
  if (!Array.isArray(specialists) || specialists.length === 0) return null;
  const textLower = String(userText || '').toLowerCase();
  if (!textLower.trim()) return null;

  const scored = specialists.map((bot) => {
    let score = 0;
    const nameLower = String(bot.name || '').toLowerCase();
    const idLower = String(bot.id || '').toLowerCase();
    if (nameLower && textLower.includes(nameLower)) score += 12;
    if (idLower && textLower.includes(idLower)) score += 10;
    for (const kw of splitKeywords(bot.keywords)) {
      if (kw.length >= 2 && textLower.includes(kw.toLowerCase())) {
        score += 6;
      }
    }
    for (const token of splitKeywords(bot.role)) {
      if (token.length >= 2 && textLower.includes(token.toLowerCase())) {
        score += 4;
      }
    }
    return { bot, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.score > 0 ? scored[0].bot : null;
}

function resolveGroupDelegateTasks(rawTasks, groupSpecialists, fallbackBrief) {
  if (!Array.isArray(rawTasks) || !Array.isArray(groupSpecialists) || groupSpecialists.length === 0) {
    return [];
  }
  const validTasks = [];
  const seen = new Set();
  for (const raw of rawTasks) {
    if (!raw || typeof raw !== 'object') continue;
    const key = String(raw.botId || raw.id || raw.name || '').trim();
    if (!key) continue;
    const keyLower = key.toLowerCase();
    const target = groupSpecialists.find(
      (b) =>
        b.id === key ||
        b.id.toLowerCase() === keyLower ||
        String(b.name || '').toLowerCase() === keyLower ||
        String(b.short || '').toLowerCase() === keyLower
    );
    if (target && !seen.has(target.id)) {
      seen.add(target.id);
      validTasks.push({
        bot: target,
        brief: String(raw.brief || fallbackBrief || '').trim(),
      });
      if (validTasks.length >= 3) break;
    }
  }
  return validTasks;
}

function generateMockSpecialistReply(bot, briefOrQuestion, lang = 'en') {
  const snippet = previewText(briefOrQuestion, 40);
  if (lang === 'zh') {
    return `已从「${bot.role || bot.name}」视角完成分析。针对「${snippet}」，建议先确认核心指标与边界条件，再按优先级分步落地执行。`;
  }
  return `Analysis complete from "${bot.role || bot.name}". For "${snippet}", lock the core constraints first and execute in verifiable increments.`;
}

function generateMockDispatchReceipt(bot, fullReply, lang = 'en') {
  if (lang === 'zh') {
    return `收到，首席。${bot.name}已完成专项处理：${previewText(fullReply, 64)}`;
  }
  return `Done, Chief. ${bot.name} completed review: ${previewText(fullReply, 64)}`;
}

function generateMockGroupReply(bot, group, userText, lang = 'en') {
  const snippet = previewText(userText, 32);
  if (bot.id === 'chief') {
    return lang === 'zh'
      ? `在 ${group.name} 同步一下口径：围绕「${snippet}」，先对齐核心目标，再由对应专员补充实施细节。`
      : `Aligning in ${group.name} on "${snippet}": confirm priorities first, then specialists can fill in implementation specifics.`;
  }
  return generateMockSpecialistReply(bot, userText, lang);
}

function buildProgressLabel(botName, prog, lang = 'en') {
  const isZh = lang === 'zh';
  const stepCount = Array.isArray(prog?.steps) ? prog.steps.length : 0;
  const stepSuffix = stepCount ? (isZh ? `（第 ${stepCount} 步）` : ` (step ${stepCount})`) : '';
  if (prog?.status === 'tool_use' && Array.isArray(prog?.toolCalls) && prog.toolCalls.length > 0) {
    const last = prog.toolCalls[prog.toolCalls.length - 1];
    const toolLabel = String(last?.summary || last?.name || 'tool').trim();
    return isZh
      ? `${botName} 正在执行 ${toolLabel}${stepSuffix}...`
      : `${botName} running ${toolLabel}${stepSuffix}...`;
  }
  if (prog?.partialText) {
    return isZh ? `${botName} 正在输出回复...` : `${botName} streaming reply...`;
  }
  return isZh ? `${botName} 正在思考${stepSuffix}...` : `${botName} thinking${stepSuffix}...`;
}

function capText(text, maxLen) {
  const raw = String(text || '').trim();
  if (!raw || raw.length <= maxLen) return raw;
  return `${raw.slice(0, maxLen)}\n...[truncated, total ${raw.length} chars]`;
}

function formatEmptyReplyFallback(res, { isZh, defaultText }) {
  const finishReason = res?.finishReason || null;
  const abortedReason = res?.abortedReason || null;
  if (finishReason === 'repetition_loop' || abortedReason === 'repetition_loop') {
    return isZh
      ? '检测到模型陷入重复思考或复读循环，已自动中止生成（未输出正文）。建议切换到其他模型、开启新会话，或在本地端点适当提高 repetition_penalty 后重试。'
      : 'Detected a repetitive generation loop and stopped automatically before a final reply was produced. Try switching models, starting a new session, or raising repetition_penalty on your local endpoint.';
  }
  if (finishReason === 'length') {
    return isZh
      ? '模型输出已达到 max_tokens 上限，未能在上限内生成最终正文（可展开上方思考过程查看）。建议提高本地端点 max_tokens、降低推理深度或切换模型重试。'
      : 'Generation reached the max_tokens limit before producing a final reply (expand Reasoning above to inspect). Try raising max_tokens, lowering reasoning effort, or switching models.';
  }
  return defaultText;
}

function buildReasoningMeta(res, startedAt) {
  const thinking = capText(res?.thinking || '', 24000);
  const rawSteps = Array.isArray(res?.steps) ? res.steps : [];
  const steps = rawSteps.map((s) => ({
    stepIndex: s.stepIndex,
    thinking: capText(s.thinking || '', 6000),
    toolCalls: Array.isArray(s.toolCalls)
      ? s.toolCalls.map((t) => ({ name: t.name, summary: t.summary || t.name }))
      : [],
    hasContent: Boolean(s.hasContent),
  }));
  const toolCalls = Array.isArray(res?.toolCalls)
    ? res.toolCalls.map((t) => ({ name: t.name, summary: t.summary || t.name }))
    : [];

  const finishReason = res?.finishReason || null;
  if (!thinking && steps.length === 0 && toolCalls.length === 0 && !finishReason) {
    return null;
  }

  return {
    thinking,
    steps,
    toolCalls,
    usage: res?.usage || null,
    model: res?.model || null,
    durationMs: Math.max(0, Date.now() - (startedAt || Date.now())),
    ...(finishReason && finishReason !== 'stop' ? { finishReason } : {}),
  };
}

export function createOrchestrator({
  db,
  dataDir,
  sseHub,
  getLocalConfig = () => resolveLocalConfig(),
  getModelProviders = null,
  mockEngine = process.env.AGY_BOT_MOCK_ENGINE === '1',
  acpEngine = null,
}) {
  const acp = acpEngine || {
    isAvailable: () => isAcpAvailable(),
    runTurn: (turnOpts) => runAcpTurn(turnOpts),
    getSessionContextUsage: (sessionId) => getAcpSessionContextUsage(sessionId),
    close: () => closeAcpClient(),
  };
  const resolvedDataDir = dataDir || resolveDataDir();
  const activeRuns = new Map();
  const pendingPermissions = new Map();
  /** @type {Map<string, { running: Promise<void> | null, queue: Array<{ runId: string, fn: () => Promise<void> }> }>} */
  const threadQueues = new Map();
  let isShuttingDown = false;

  function getOrCreateThreadQueue(threadId) {
    let state = threadQueues.get(threadId);
    if (!state) {
      state = { running: null, queue: [] };
      threadQueues.set(threadId, state);
    }
    return state;
  }

  function pumpThreadQueue(threadId) {
    const state = threadQueues.get(threadId);
    if (!state || state.running) return state?.running || Promise.resolve();
    const nextItem = state.queue.shift();
    if (!nextItem) {
      threadQueues.delete(threadId);
      return Promise.resolve();
    }
    state.running = Promise.resolve()
      .then(() => nextItem.fn())
      .catch(() => {})
      .finally(() => {
        state.running = null;
        if (state.queue.length > 0) {
          pumpThreadQueue(threadId);
        } else {
          threadQueues.delete(threadId);
        }
      });
    return state.running;
  }

  function enqueueThreadRun(threadId, runId, taskFn, { front = false } = {}) {
    const state = getOrCreateThreadQueue(threadId);
    const entry = { runId, fn: taskFn };
    if (front) {
      state.queue.unshift(entry);
    } else {
      state.queue.push(entry);
    }
    return pumpThreadQueue(threadId);
  }

  function getTurnHistory(threadId, run, limit) {
    const all = db.getMessages(threadId);
    const queuedUserMsgIds = new Set();
    for (const active of activeRuns.values()) {
      if (active.threadId === threadId && active.status === 'queued' && active.userMessageId) {
        queuedUserMsgIds.add(active.userMessageId);
      }
    }
    if (run?.userMessageId) {
      const anchorIdx = all.findIndex((m) => m.id === run.userMessageId);
      if (anchorIdx !== -1) {
        const causal = [];
        for (let i = 0; i < all.length; i += 1) {
          if (i === anchorIdx) continue;
          const msg = all[i];
          if (queuedUserMsgIds.has(msg.id)) continue;
          if (i > anchorIdx && msg.role === 'user') continue;
          causal.push(msg);
        }
        return causal.slice(-limit);
      }
    }
    const excludedIds = new Set(queuedUserMsgIds);
    if (run?.userMessageId) excludedIds.add(run.userMessageId);
    if (excludedIds.size > 0) {
      return all.filter((m) => !excludedIds.has(m.id)).slice(-limit);
    }
    return all.slice(0, -1).slice(-limit);
  }

  function isClosedDbError(err) {
    return err?.code === 'ERR_SQLITE_ERROR' && /database is not open/i.test(String(err?.message || ''));
  }

  function finalizeRun(run, { status, label = '', preserveRecovery = false, broadcast = true } = {}) {
    if (!run || run.finalized) return false;
    run.finalized = true;
    run.status = status;
    activeRuns.delete(run.runId);
    if (!preserveRecovery && !isShuttingDown) {
      try {
        db.deleteActiveInteractiveRun?.(run.runId);
      } catch (err) {
        if (!isClosedDbError(err)) throw err;
      }
    }
    if (broadcast) {
      broadcastRunStatus(run, { status, label });
    }
    return true;
  }

  function persistBotConversationId(bot, conversationId) {
    if (!bot?.id || !conversationId || conversationId === bot.agyConversationId) return;
    try {
      db.updateBot(bot.id, { agyConversationId: conversationId });
    } catch (err) {
      if (!isClosedDbError(err)) throw err;
      return;
    }
    if (!isShuttingDown) {
      broadcastEntity(bot.id);
    }
  }

  function persistGroupBotConversationId(groupId, botId, conversationId, opts = {}) {
    if (!groupId || !botId || !conversationId) return;
    try {
      db.setGroupBotConversationId?.(groupId, botId, conversationId, opts);
    } catch (err) {
      if (!isClosedDbError(err)) throw err;
    }
  }

  function advanceGroupBotSyncedSeq(groupId, botId, conversationId, syncedSeq) {
    if (!groupId || !botId || !conversationId || !(syncedSeq > 0)) return;
    try {
      db.advanceGroupBotSyncedSeq?.(groupId, botId, conversationId, syncedSeq);
    } catch (err) {
      if (!isClosedDbError(err)) throw err;
    }
  }

  function resolveContiguousSyncedSeq({
    threadId,
    previousSyncedSeq = 0,
    recentMessages = [],
    userMessageId = null,
    replyMessage = null,
  }) {
    const prev = Math.max(0, Number(previousSyncedSeq || 0));
    const deliveredIds = new Set();
    let candidateMaxSeq = prev;
    for (const msg of recentMessages) {
      if (msg?.id) deliveredIds.add(msg.id);
      const s = Number(msg?.seq || 0);
      if (s > candidateMaxSeq) candidateMaxSeq = s;
    }
    if (userMessageId) deliveredIds.add(userMessageId);
    if (replyMessage?.id) deliveredIds.add(replyMessage.id);
    if (Number(replyMessage?.seq || 0) > candidateMaxSeq) {
      candidateMaxSeq = Number(replyMessage.seq);
    }

    let allMessages = [];
    try {
      allMessages = db.getMessages(threadId);
    } catch (err) {
      if (!isClosedDbError(err)) throw err;
      return prev;
    }

    if (userMessageId) {
      const userMsg = allMessages.find((m) => m.id === userMessageId);
      const userSeq = Number(userMsg?.seq || 0);
      if (userSeq > candidateMaxSeq) candidateMaxSeq = userSeq;
    }

    if (candidateMaxSeq <= prev) return prev;

    const queuedUserMsgIds = new Set();
    for (const active of activeRuns.values()) {
      if (active.threadId === threadId && active.status === 'queued' && active.userMessageId) {
        queuedUserMsgIds.add(active.userMessageId);
      }
    }
    const earliestRecentSeq = recentMessages.length > 0 ? Number(recentMessages[0]?.seq || 0) : 0;
    const scanFloor = earliestRecentSeq > 0 ? Math.max(prev, earliestRecentSeq - 1) : prev;

    // Never advance the scalar watermark to or past any non-routing_trace message within the delivered
    // causal window (or any queued user message) that was NOT delivered to this bot on this turn.
    for (const msg of allMessages) {
      const seq = Number(msg?.seq || 0);
      if (seq <= prev || seq > candidateMaxSeq) continue;
      if (msg.type === 'routing_trace') continue;
      if (seq <= scanFloor && !queuedUserMsgIds.has(msg.id)) continue;
      if (!deliveredIds.has(msg.id)) {
        return Math.max(prev, seq - 1);
      }
    }

    return candidateMaxSeq;
  }

  function reconcileStaleInteractiveRuns() {
    if (typeof db.listActiveInteractiveRuns !== 'function') return 0;
    const stale = db.listActiveInteractiveRuns();
    if (!stale.length) return 0;
    const seenThreads = new Set();
    const isZh = getActiveLang() === 'zh';
    for (const item of stale) {
      if (!item?.threadId || seenThreads.has(item.threadId)) continue;
      seenThreads.add(item.threadId);
      const entity = db.getEntity(item.threadId);
      if (!entity) continue;
      const notice = isZh
        ? '[系统恢复提示] 上一轮对话在服务重启或异常中断时未完成（会话上下文已保留），可直接回复「继续」从中断处恢复。'
        : '[Recovery Notice] The previous turn did not finish due to a service restart or interruption (session context preserved). Reply "continue" to resume.';
      db.addMessage({
        threadId: item.threadId,
        role: 'bot',
        senderId: item.botId || (entity.kind === 'group' ? 'chief' : item.threadId),
        type: 'text',
        text: notice,
        meta: { recovery: true, interruptedRunId: item.runId },
        incrementUnread: true,
        updatePreview: true,
      });
    }
    db.clearActiveInteractiveRuns?.();
    return seenThreads.size;
  }

  function getActiveLang() {
    const saved = typeof db.getSetting === 'function' ? db.getSetting('ui_lang', 'en') : 'en';
    return saved === 'zh' ? 'zh' : 'en';
  }

  reconcileStaleInteractiveRuns();

  function broadcastRunStatus(run, extra = {}) {
    const status = extra.status || run.status;
    const active = status === 'queued' || status === 'running' || status === 'streaming' || status === 'tool_calling';
    if (active && run.finalized) return;
    const nextBotId = extra.botId ?? run.botId;
    const nextBotName = extra.botName ?? run.botName;
    const nextLabel = extra.label ?? run.label ?? '';
    const nextToolCalls = extra.toolCalls ?? run.toolCalls ?? [];
    const nextThinking = extra.thinking ?? run.thinking ?? '';
    const nextSteps = extra.steps ?? run.steps ?? [];
    const nextUsage = extra.usage ?? run.usage ?? null;
    const nextPartialText = extra.partialText ?? run.partialText ?? '';
    const nextModel = extra.model ?? run.model ?? null;

    run.status = status;
    run.botId = nextBotId;
    run.botName = nextBotName;
    run.label = nextLabel;
    run.toolCalls = nextToolCalls;
    run.thinking = nextThinking;
    run.steps = nextSteps;
    run.usage = nextUsage;
    run.partialText = nextPartialText;
    run.model = nextModel;

    sseHub.broadcast('run_status', {
      runId: run.runId,
      threadId: run.threadId,
      botId: nextBotId,
      botName: nextBotName,
      userMessageId: run.userMessageId || null,
      promptPreview: run.promptPreview || '',
      status,
      label: nextLabel,
      toolCalls: nextToolCalls,
      thinking: nextThinking,
      steps: nextSteps,
      usage: nextUsage,
      partialText: nextPartialText,
      model: nextModel,
      startedAt: run.startedAt,
      active,
    });
  }

  function broadcastEntity(entityId) {
    const entity = db.getEntity(entityId);
    if (entity) {
      let lastMessageUsage = null;
      let recentMessages = [];
      if (entity.engine === 'local' && entity.kind !== 'group') {
        recentMessages = db.getMessages(entityId, { limit: 20 });
        lastMessageUsage = [...recentMessages]
          .reverse()
          .find((m) => m?.meta?.reasoning?.usage)?.meta?.reasoning?.usage || null;
      }
      const enriched = {
        ...entity,
        contextUsage: computeEntityContextUsage(entity, {
          liveAcpUsage: acp.getSessionContextUsage(entity.agyConversationId),
          lastMessageUsage,
          recentMessages,
        }),
      };
      sseHub.broadcast('entity_updated', { entity: enriched });
      return enriched;
    }
    return entity;
  }

  function emitMessage(msgInput, { incrementUnread = false, updatePreview = true, previewOverride = null } = {}) {
    const time = msgInput.time || nowHHMM();
    const message = db.addMessage({
      ...msgInput,
      time,
      updatePreview: false,
      incrementUnread: false,
    });

    const entity = db.getEntity(msgInput.threadId);
    if (entity && (incrementUnread || updatePreview)) {
      const patch = {};
      if (updatePreview) {
        patch.lastTime = time;
        patch.lastPreview = previewOverride ?? previewText(msgInput.text);
        patch.lastMessageAt = message.createdAt || new Date().toISOString();
      }
      if (incrementUnread) {
        patch.unread = (Number(entity.unread) || 0) + 1;
      }
      db.updateBot(entity.id, patch);
    }

    sseHub.broadcast('message_added', {
      threadId: msgInput.threadId,
      message,
    });

    const updatedEntity = broadcastEntity(msgInput.threadId);
    return { message, entity: updatedEntity };
  }

  function serializePermission(entry) {
    return {
      id: entry.id,
      runId: entry.runId,
      threadId: entry.threadId,
      botId: entry.botId,
      botName: entry.botName,
      toolCall: entry.toolCall,
      options: entry.options,
      grantPreview: entry.grantPreview || null,
      createdAt: entry.createdAt,
    };
  }

  function resolvePermissionThreadId(run, bot) {
    const runThread = String(run?.threadId || '').trim();
    if (runThread) return runThread;
    const botId = String(bot?.id || '').trim();
    if (botId.includes('::')) return botId.split('::')[0];
    return botId;
  }

  function tryAutoGrantPermission({ run, bot, toolCall, options }) {
    const sig = extractPermissionSignature(toolCall);
    if (!sig.grantable) return null;
    const threadId = resolvePermissionThreadId(run, bot);
    const grant = db.findMatchingPermissionGrant(sig.signature, threadId);
    if (!grant) return null;
    const picked = pickAllowOption(options);
    if (!picked?.optionId) return null;
    db.touchPermissionGrantHit(grant.id);
    const updatedGrant = db.getPermissionGrant(grant.id) || grant;
    sseHub.broadcast('permission_auto_granted', {
      runId: run?.runId || null,
      threadId,
      botId: bot.id,
      botName: bot.name,
      grantId: updatedGrant.id,
      signature: updatedGrant.signature,
      displayLabel: updatedGrant.displayLabel,
      optionId: picked.optionId,
      hitCount: updatedGrant.hitCount,
      lastUsedAt: updatedGrant.lastUsedAt,
    });
    return { optionId: picked.optionId };
  }

  function requestInteractivePermission({ run, bot, toolCall, options, signal }) {
    const id = `perm_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const sig = extractPermissionSignature(toolCall);
    const grantPreview = sig.grantable
      ? {
          signature: sig.signature,
          displayLabel: sig.displayLabel,
          matchKind: sig.matchKind,
        }
      : null;

    return new Promise((resolve) => {
      let settled = false;
      const finish = (decision) => {
        if (settled) return;
        settled = true;
        if (signal && onAbort) {
          signal.removeEventListener('abort', onAbort);
        }
        pendingPermissions.delete(id);
        sseHub.broadcast('permission_resolved', {
          id,
          runId: run?.runId || null,
          threadId: resolvePermissionThreadId(run, bot),
          cancelled: Boolean(decision?.cancelled),
          optionId: decision?.optionId || null,
        });
        resolve(decision || { cancelled: true });
      };

      const onAbort = () => finish({ cancelled: true });
      if (signal) {
        if (signal.aborted) {
          finish({ cancelled: true });
          return;
        }
        signal.addEventListener('abort', onAbort, { once: true });
      }

      const entry = {
        id,
        runId: run?.runId || null,
        threadId: resolvePermissionThreadId(run, bot),
        botId: bot.id,
        botName: bot.name,
        toolCall: toolCall || null,
        options: Array.isArray(options) ? options : [],
        grantPreview,
        createdAt: Date.now(),
        finish,
      };
      pendingPermissions.set(id, entry);
      sseHub.broadcast('permission_request', serializePermission(entry));
    });
  }

  function resolvePermission(permId, { optionId = null, cancelled = false, remember = false, scope = 'global' } = {}) {
    const entry = pendingPermissions.get(permId);
    if (!entry) {
      return { ok: false, id: permId };
    }

    const opts = Array.isArray(entry.options) ? entry.options : [];
    const requestedOptId = optionId !== null && optionId !== undefined ? String(optionId) : '';
    if (!cancelled && opts.length > 0 && requestedOptId && !opts.some((o) => String(o?.optionId || '') === requestedOptId)) {
      return { ok: false, invalidOption: true, id: permId };
    }

    const shouldPersist =
      !cancelled &&
      Boolean(requestedOptId) &&
      !isRejectOption(opts, requestedOptId) &&
      (Boolean(remember) || isAlwaysAllowOption(opts, requestedOptId));

    const acpOptionId = shouldPersist ? pickOnceEquivalentOption(opts, requestedOptId) : requestedOptId;
    entry.finish(cancelled || !acpOptionId ? { cancelled: true } : { optionId: String(acpOptionId) });

    let savedGrant = null;
    if (shouldPersist) {
      const sig = extractPermissionSignature(entry.toolCall);
      if (sig.grantable) {
        const cleanScope = scope === 'thread' && entry.threadId ? 'thread' : 'global';
        const cleanScopeId = cleanScope === 'thread' ? entry.threadId : '';
        savedGrant = db.upsertPermissionGrant({
          signature: sig.signature,
          scope: cleanScope,
          scopeId: cleanScopeId,
          toolName: sig.toolName,
          displayLabel: sig.displayLabel,
          matchKind: sig.matchKind,
          sampleDetail: sig.sampleDetail,
        });

        for (const other of Array.from(pendingPermissions.values())) {
          if (other.grantPreview?.signature !== savedGrant.signature) continue;
          if (cleanScope === 'thread' && other.threadId !== cleanScopeId) continue;
          const picked = pickAllowOption(other.options);
          if (!picked?.optionId) continue;
          db.touchPermissionGrantHit(savedGrant.id);
          const latest = db.getPermissionGrant(savedGrant.id) || savedGrant;
          sseHub.broadcast('permission_auto_granted', {
            runId: other.runId || null,
            threadId: other.threadId,
            botId: other.botId,
            botName: other.botName,
            grantId: latest.id,
            signature: latest.signature,
            displayLabel: latest.displayLabel,
            optionId: picked.optionId,
            hitCount: latest.hitCount,
            lastUsedAt: latest.lastUsedAt,
          });
          other.finish({ optionId: picked.optionId });
        }

        savedGrant = db.getPermissionGrant(savedGrant.id) || savedGrant;
        sseHub.broadcast('permission_grants_changed', {
          grants: db.listPermissionGrants(),
        });
      }
    }

    return { ok: true, id: permId, ...(savedGrant ? { grant: savedGrant } : {}) };
  }

  function getPendingPermissions() {
    return Array.from(pendingPermissions.values()).map(serializePermission);
  }

  function formatAcpUnavailableMessage(bot, lang = 'en') {
    if (lang === 'zh') {
      return `当前未检测到可用的 agy ACP 引擎。请确认已安装并登录 Antigravity CLI（agy），或在右侧「档案/路由」面板中将「${bot.name}」切换为本机 OpenAI 兼容端点后再试。`;
    }
    return `Official agy ACP binary was not detected. Make sure Antigravity CLI (agy) is installed and signed in, or switch "${bot.name}" to a Local OpenAI-compatible model in Settings/Routing.`;
  }

  async function buildPromptWithAttachments(
    baseText,
    attachments = [],
    { engine = 'acp', lang = 'en', routerMode = false } = {}
  ) {
    if (!Array.isArray(attachments) || attachments.length === 0) {
      return baseText;
    }
    const isZh = lang === 'zh';
    if (engine === 'local') {
      const blocks = [];
      let totalChars = 0;
      for (const att of attachments) {
        if (att.isText && totalChars < 24000) {
          try {
            let content = await fs.readFile(att.path, 'utf8');
            const remaining = 24000 - totalChars;
            const limit = Math.min(12000, remaining);
            if (content.length > limit) {
              content = `${content.slice(0, limit)}\n...[truncated]`;
            }
            totalChars += content.length;
            blocks.push(`### File: ${att.name}\n\`\`\`\n${content}\n\`\`\``);
          } catch {
            blocks.push(`- ${att.name} (${att.path})`);
          }
        } else {
          blocks.push(
            isZh
              ? `- 附件（非纯文本，本地接口无法直接读取二进制图片）：${att.name} (${att.mimeType || 'binary'}) -> ${att.path}`
              : `- Attachment (non-text binary/image; local API cannot inspect file path directly): ${att.name} (${att.mimeType || 'binary'}) -> ${att.path}`
          );
        }
      }
      const header = isZh ? '[用户附件]' : '[Attached Files]';
      return `${baseText}\n\n${header}\n${blocks.join('\n\n')}`;
    }

    const lines = attachments.map(
      (att) =>
        `- ${att.name} (${att.mimeType || 'file'}, ${Number(att.size || 0)} bytes): ${att.path}`
    );
    const header = routerMode
      ? isZh
        ? '[用户上传的本地附件]（若文字已足以判断派给哪位专员，请勿调用 read_file，直接输出 GROUP_DELEGATE，附件会自动转交目标专员；仅当无文字线索或你亲自作答时才读取）：'
        : '[Attached Local Files] (if text already identifies the right specialist, do NOT call read_file—emit GROUP_DELEGATE immediately and attachments will be forwarded to them; only read if routing is ambiguous or you answer directly):'
      : isZh
        ? '[用户上传的本地附件]（请按需直接调用 read_file 查看以下绝对路径的图片或文件内容）：'
        : '[Attached Local Files] (call read_file on these absolute paths to inspect images or documents as needed):';
    return `${baseText}\n\n${header}\n${lines.join('\n')}`;
  }

  function createPermissionHandler({ run, bot, signal }) {
    return ({ toolCall, options, signal: permSignal }) => {
      const autoDecision = tryAutoGrantPermission({ run, bot, toolCall, options });
      if (autoDecision) {
        return autoDecision;
      }
      return requestInteractivePermission({
        run,
        bot,
        toolCall,
        options,
        signal: permSignal || signal,
      });
    };
  }

  async function invokeLiveEngine({
    run = null,
    bot,
    systemPrompt,
    history = [],
    userPrompt,
    signal,
    onProgress,
    persistConversationId = null,
    routerMode = false,
  }) {
    const engine = normalizeEngineKind(bot?.engine);
    const lang = getActiveLang();
    const effectiveUserPrompt =
      run?.attachments?.length
        ? await buildPromptWithAttachments(userPrompt, run.attachments, { engine, lang, routerMode })
        : userPrompt;

    const permissionHandler = createPermissionHandler({ run, bot, signal });

    if (engine === 'local') {
      let localConfig;
      let effectiveBot = bot;
      if (typeof getModelProviders === 'function') {
        const resolved = resolveProviderForBot(bot?.model, getModelProviders());
        localConfig = resolved.config;
        effectiveBot = { ...bot, model: resolved.modelId };
      } else {
        localConfig = getLocalConfig();
      }
      const res = await runLocalTurn({
        bot: effectiveBot,
        systemPrompt,
        history,
        userPrompt: effectiveUserPrompt,
        config: localConfig,
        cwd: process.cwd(),
        routerMode,
        onPermissionRequest: permissionHandler,
        onProgress,
        signal,
      });
      return {
        text: String(res?.text || '').trim(),
        thinking: String(res?.thinking || ''),
        steps: Array.isArray(res?.steps) ? res.steps : [],
        toolCalls: Array.isArray(res?.toolCalls) ? res.toolCalls : [],
        completedToolCount: Number(res?.completedToolCount || 0),
        usage: res?.usage || null,
        conversationId: null,
        model: res?.model || bot.model,
        finishReason: res?.finishReason || null,
        abortedReason: res?.abortedReason || null,
      };
    }

    if (!acp.isAvailable()) {
      throw new EngineUnavailableError(formatAcpUnavailableMessage(bot, lang));
    }

    const saveConversationId =
      typeof persistConversationId === 'function'
        ? persistConversationId
        : (cid) => persistBotConversationId(bot, cid);

    let res;
    try {
      res = await acp.runTurn({
        bot,
        systemPrompt,
        history,
        userPrompt: effectiveUserPrompt,
        cwd: process.cwd(),
        onProgress,
        onPermissionRequest: permissionHandler,
        signal,
      });
    } catch (err) {
      saveConversationId(err?.partialProgress?.conversationId);
      throw err;
    }

    saveConversationId(res?.conversationId);

    return {
      text: String(res?.text || '').trim(),
      thinking: String(res?.thinking || ''),
      steps: Array.isArray(res?.steps) ? res.steps : [],
      toolCalls: Array.isArray(res?.toolCalls) ? res.toolCalls : [],
      completedToolCount: Number(res?.completedToolCount || 0),
      usage: res?.usage || null,
      conversationId: res?.conversationId || bot.agyConversationId || null,
      model: res?.model || bot.model,
      finishReason: null,
      abortedReason: null,
    };
  }

  async function executeCreateBotAction(spec, lang = getActiveLang()) {
    const isZh = lang === 'zh';
    const existingEntities = db.listEntities();
    const palette = pickPalette(existingEntities.length);
    const cleanName = String(spec?.name || (isZh ? '新专员' : 'Specialist')).trim().slice(0, 24) || 'Specialist';
    const cleanRole = String(spec?.role || (isZh ? '垂直领域专员' : 'Domain Specialist')).trim();
    const cleanTone = String(
      spec?.tone || (isZh ? '清晰自然，聚焦事实与实用建议。' : 'Clear, natural, factual, and helpful.')
    ).trim();
    const cleanKeywords = String(spec?.keywords || cleanName).trim();
    const cleanEngine = normalizeEngineKind(spec?.engine || 'acp');
    const cleanModel = String(
      spec?.model || (cleanEngine === 'local' ? '' : 'gemini-4-hydrogen-medium')
    ).trim();
    const sandbox = spec?.sandbox === undefined ? 1 : spec.sandbox ? 1 : 0;
    const id = `custom_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
    const short = makeShortLabel(cleanName);
    const time = nowHHMM();

    const previewCopy = isZh
      ? `你好，我是${cleanName}，已向首席报到`
      : `Hi, I am ${cleanName}, ready to assist.`;

    const createdBot = db.createBot({
      id,
      kind: 'bot',
      name: cleanName,
      short,
      role: cleanRole,
      subtitle: `${isZh ? '在线' : 'Online'} · ${cleanRole}`,
      color: palette.color,
      bg1: palette.bg1,
      bg2: palette.bg2,
      pinned: 0,
      unread: 0,
      lastTime: time,
      lastPreview: previewCopy,
      engine: cleanEngine,
      model: cleanModel,
      tone: cleanTone,
      sandbox,
      skills: Array.isArray(spec?.skills) ? spec.skills : [],
      keywords: cleanKeywords,
      members: [],
      custom: 1,
    });

    await Promise.resolve(writeBotPromptFile(resolvedDataDir, createdBot, lang));

    if (db.getEntity('grp_board')) {
      broadcastEntity('grp_board');
    }

    const freshBotBeforeMsg = db.getEntity(createdBot.id) || createdBot;
    sseHub.broadcast('bot_created', { bot: freshBotBeforeMsg, entity: freshBotBeforeMsg });

    const welcomeText = isZh
      ? `你好，我是新创建的专员「${cleanName}」，职责为：${cleanRole}（关键词：${cleanKeywords}）。\n\n你可以直接在这里单独和我对话，也可以由首席统一派单。`
      : `Hi, I am "${cleanName}" (${cleanRole}; keywords: ${cleanKeywords}).\n\nYou can chat with me 1-on-1 here, or delegate tasks to me via Chief.`;

    emitMessage(
      {
        threadId: createdBot.id,
        role: 'bot',
        senderId: createdBot.id,
        type: 'text',
        text: welcomeText,
        time,
      },
      {
        incrementUnread: true,
        updatePreview: true,
        previewOverride: previewCopy,
      }
    );

    return db.getEntity(createdBot.id) || createdBot;
  }

  async function executeDelegationWorkflow({ run, chief, userText, tasks, confirmationText, signal }) {
    const lang = getActiveLang();
    const isZh = lang === 'zh';
    const allEntities = db.listEntities();
    const validTasks = [];
    const seen = new Set();

    for (const t of tasks || []) {
      if (!t || !t.botId || seen.has(t.botId)) continue;
      const target = allEntities.find((e) => e.id === t.botId && e.kind === 'bot');
      if (target) {
        seen.add(target.id);
        validTasks.push({
          bot: target,
          brief: String(t.brief || userText).trim(),
        });
      }
    }

    if (validTasks.length === 0) {
      const fallbackBots = pickMockSpecialists(allEntities, userText);
      for (const b of fallbackBots) {
        validTasks.push({ bot: b, brief: userText });
      }
    }

    if (validTasks.length === 0) {
      emitMessage({
        threadId: 'chief',
        role: 'bot',
        senderId: 'chief',
        type: 'text',
        text:
          confirmationText ||
          (isZh
            ? '当前还没有垂直专员，我已直接记下你的需求。你随时可以通过“+”或让我帮你先创建一个专员来分担专项任务。'
            : 'No specialist bots exist yet. You can create one anytime via "+" or by asking me directly.'),
      });
      return;
    }

    const botNames = validTasks.map((t) => t.bot.name);
    const confirmCopy =
      confirmationText ||
      (isZh
        ? `好，这件事我拆成 ${validTasks.length} 路交给「${botNames.join('」「')}」并行推进，完事汇总给你。`
        : `Dispatching ${validTasks.length} parallel tasks to ${botNames.join(', ')}. I will synthesize once done.`);

    emitMessage({
      threadId: 'chief',
      role: 'bot',
      senderId: 'chief',
      type: 'text',
      text: confirmCopy,
    });

    let dispatchRunId = null;
    if (typeof db.createDispatchRun === 'function') {
      try {
        const dr = db.createDispatchRun({
          id: run.runId,
          threadId: 'chief',
          botId: 'chief',
          status: 'running',
          summary: previewText(userText, 120),
          tasks: validTasks.map((t) => ({ botId: t.bot.id, brief: t.brief })),
        });
        dispatchRunId = dr?.id || run.runId;
      } catch {
        // non-fatal
      }
    }

    const traceSteps = [
      {
        label: isZh
          ? `首席派单并唤醒 ${botNames.join('、')}`
          : `Chief dispatched tasks to ${botNames.join(', ')}`,
        done: false,
      },
      ...validTasks.map((t) => ({
        botId: t.bot.id,
        label: isZh ? `${t.bot.name} 专项分析并回执` : `${t.bot.name} analyzing & reporting back`,
        done: false,
      })),
    ];

    const summaryTitle = isZh
      ? `路由闭环：首席 → ${botNames.join(' + ')} → 汇总`
      : `Delegation: Chief -> ${botNames.join(' + ')} -> Synthesis`;
    const traceMeta = {
      summaryTitle,
      open: true,
      steps: traceSteps,
    };

    const { message: traceMsg } = emitMessage(
      {
        threadId: 'chief',
        role: 'bot',
        senderId: 'chief',
        type: 'routing_trace',
        text: summaryTitle,
        meta: traceMeta,
      },
      { incrementUnread: false, updatePreview: false }
    );

    const updateTrace = () => {
      const updated = db.updateMessage(traceMsg.id, {
        meta: { ...traceMeta, steps: traceSteps.map((s) => ({ ...s })) },
      });
      sseHub.broadcast('message_updated', {
        threadId: 'chief',
        message: updated || { ...traceMsg, meta: traceMeta },
      });
    };

    if (mockEngine) {
      await sleep(60, signal);
    }

    const dispatchGroup = db.getEntity('grp_dispatch');
    if (dispatchGroup) {
      const mentions = validTasks.map((t) => `@${t.bot.name}`).join(' ');
      emitMessage(
        {
          threadId: 'grp_dispatch',
          role: 'bot',
          senderId: 'chief',
          type: 'text',
          text: isZh
            ? `[派单] 任务：“${previewText(userText, 80)}”。请 ${mentions} 并行分析并回传摘要。`
            : `[Dispatch] Request: "${previewText(userText, 80)}". ${mentions} please report back.`,
        },
        {
          incrementUnread: true,
          updatePreview: true,
          previewOverride: `[Dispatch] ${botNames.join(', ')}`,
        }
      );
    }

    traceSteps[0].done = true;
    updateTrace();

    run.label = isZh
      ? `首席正在协调 ${botNames.join('、')} 并行执行...`
      : `Coordinating ${botNames.join(', ')} in parallel...`;
    broadcastRunStatus(run, { status: 'running', label: run.label });

    const results = await Promise.allSettled(
      validTasks.map(async (task, idx) => {
        const { bot, brief } = task;
        const taskStartedAt = Date.now();
        let replyText = '';
        let taskReasoning = null;

        if (mockEngine) {
          await sleep(80 + idx * 50, signal);
          replyText = generateMockSpecialistReply(bot, brief, lang);
        } else {
          const systemPrompt = buildSpecialistSystemPrompt(bot, lang);
          const history = db.getMessages(bot.id).slice(-10);
          try {
            const res = await invokeLiveEngine({
              run,
              bot,
              systemPrompt,
              history,
              userPrompt: `[Dispatched from Chief]\n${brief}`,
              signal,
              onProgress: (prog) => {
                broadcastRunStatus(run, {
                  status: prog?.toolCalls?.length ? 'tool_calling' : 'streaming',
                  botId: bot.id,
                  botName: bot.name,
                  label: buildProgressLabel(bot.name, prog, lang),
                  toolCalls: prog?.toolCalls || [],
                });
              },
            });
            replyText =
              res.text ||
              formatEmptyReplyFallback(res, {
                isZh,
                defaultText: isZh ? `${bot.name} 已完成处理。` : `${bot.name} completed the task.`,
              });
            taskReasoning = buildReasoningMeta(res, taskStartedAt);
          } catch (err) {
            if (isAbortError(err)) throw err;
            replyText =
              err instanceof EngineUnavailableError
                ? err.message
                : `${bot.name} error: ${err?.message || String(err)}`;
          }
        }

        if (signal.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }

        emitMessage(
          {
            threadId: bot.id,
            role: 'bot',
            senderId: bot.id,
            type: 'text',
            text: replyText,
            meta: {
              fromDispatch: true,
              ...(taskReasoning ? { reasoning: taskReasoning } : {}),
            },
          },
          { incrementUnread: true, updatePreview: true }
        );

        if (dispatchGroup) {
          const receipt = generateMockDispatchReceipt(bot, replyText, lang);
          emitMessage(
            {
              threadId: 'grp_dispatch',
              role: 'bot',
              senderId: bot.id,
              type: 'text',
              text: receipt,
            },
            {
              incrementUnread: true,
              updatePreview: true,
              previewOverride: `${bot.name}: ${previewText(receipt, 42)}`,
            }
          );
        }

        traceSteps[idx + 1].done = true;
        updateTrace();

        return { bot, replyText };
      })
    );

    if (signal.aborted) {
      if (!isShuttingDown && dispatchRunId && typeof db.updateDispatchRun === 'function') {
        try {
          db.updateDispatchRun(dispatchRunId, { status: 'cancelled' });
        } catch {
          // ignore
        }
      }
      return;
    }

    const settledOutputs = results.map((r, i) => {
      const bot = validTasks[i].bot;
      if (r.status === 'fulfilled') {
        return r.value;
      }
      return {
        bot,
        replyText: `${bot.name} interrupted: ${r.reason?.message || 'Unknown error'}`,
      };
    });

    traceMeta.open = false;
    updateTrace();

    const synthesisStartedAt = Date.now();
    run.label = isZh ? '首席正在汇总各专员结论...' : 'Chief synthesizing specialist outputs...';
    broadcastRunStatus(run, {
      status: 'streaming',
      botId: 'chief',
      botName: chief.name,
      label: run.label,
      thinking: '',
      steps: [],
      toolCalls: [],
      partialText: '',
    });

    let summaryText = '';
    let synthesisReasoning = null;
    if (mockEngine) {
      await sleep(60, signal);
      const bullets = settledOutputs
        .map((item, i) => `${i + 1}. [${item.bot.name}] ${previewText(item.replyText, 110)}`)
        .join('\n');
      summaryText = isZh
        ? `各路专员结果已回传，汇总如下：\n\n${bullets}\n\n可点击下方按钮切入对应窗口查看完整推演。`
        : `Specialist outputs are back:\n\n${bullets}\n\nClick any chip below to open the full specialist thread.`;
    } else {
      const synthesisPrompt = isZh
        ? [
            `用户原始诉求：${userText}`,
            '',
            '以下为各垂直专员并行回传的结果，请用简洁自然的中文按逻辑清晰整理成最终答复（严禁 Emoji，不要再输出 <<<ACTION:...>>> 标记）：',
            ...settledOutputs.map((item) => `\n【${item.bot.name}（${item.bot.role}）】\n${item.replyText}`),
          ].join('\n')
        : [
            `Original user request: ${userText}`,
            '',
            'Synthesize the parallel specialist reports below into a clear, natural final answer (no Emoji, do not emit <<<ACTION:...>>>):',
            ...settledOutputs.map((item) => `\n[${item.bot.name} (${item.bot.role})]\n${item.replyText}`),
          ].join('\n');

      try {
        const res = await invokeLiveEngine({
          run,
          bot: chief,
          systemPrompt: buildChiefSystemPrompt(db.listEntities(), lang, chief),
          history: getTurnHistory('chief', run, 8),
          userPrompt: synthesisPrompt,
          signal,
          onProgress: (prog) => {
            const isTool = prog?.status === 'tool_use' || Boolean(prog?.toolCalls?.length);
            broadcastRunStatus(run, {
              status: isTool ? 'tool_calling' : 'streaming',
              botId: 'chief',
              botName: chief.name,
              label: buildProgressLabel(chief.name, prog, lang),
              toolCalls: prog?.toolCalls || [],
              thinking: prog?.thinking || '',
              steps: prog?.steps || [],
              usage: prog?.usage || null,
              partialText: prog?.partialText || '',
              model: prog?.model || chief.model,
            });
          },
        });
        const parsed = parseActionBlocks(res.text);
        summaryText = parsed.visibleText;
        synthesisReasoning = buildReasoningMeta(res, synthesisStartedAt);
      } catch (err) {
        if (isAbortError(err)) throw err;
        const bullets = settledOutputs
          .map((item, i) => `${i + 1}. [${item.bot.name}] ${previewText(item.replyText, 110)}`)
          .join('\n');
        summaryText = `Synthesis fallback (${err?.message || 'error'}):\n\n${bullets}`;
      }
    }

    if (signal.aborted) return;

    const jumpTargets = validTasks.map((t) => ({
      id: t.bot.id,
      label: isZh ? `查看 ${t.bot.name} 原对话` : `Open ${t.bot.name}`,
    }));
    if (dispatchGroup) {
      jumpTargets.push({
        id: 'grp_dispatch',
        label: isZh ? '查看派单记录' : 'Open Dispatch Log',
      });
    }

    emitMessage(
      {
        threadId: 'chief',
        role: 'bot',
        senderId: 'chief',
        type: 'text',
        text: summaryText,
        meta: {
          jumpTargets,
          ...(synthesisReasoning ? { reasoning: synthesisReasoning } : {}),
        },
      },
      { incrementUnread: true, updatePreview: true }
    );

    if (dispatchRunId && typeof db.updateDispatchRun === 'function') {
      try {
        db.updateDispatchRun(dispatchRunId, { status: 'completed', summary: summaryText });
      } catch {
        // ignore
      }
    }
  }

  async function runChiefTurn(run, chief, userText, signal) {
    const lang = getActiveLang();
    const isZh = lang === 'zh';
    let rawReply = '';
    let chiefRes = null;

    if (mockEngine) {
      await sleep(60, signal);
      const createSpec = parseCreateBotIntent(userText);
      if (createSpec) {
        rawReply = isZh
          ? `明白，已新建垂直专员「${createSpec.name}」（负责：${createSpec.role}）。\n\n点下方卡片即可进入私聊。\n<<<ACTION:CREATE_BOT ${JSON.stringify(createSpec)}>>>`
          : `Done — created specialist "${createSpec.name}" (${createSpec.role}). Click below to open the thread.\n<<<ACTION:CREATE_BOT ${JSON.stringify(createSpec)}>>>`;
      } else {
        const specs = pickMockSpecialists(db.listEntities(), userText);
        if (specs.length > 0) {
          const delegatePayload = {
            tasks: specs.map((b) => ({ botId: b.id, brief: userText })),
          };
          const names = specs.map((b) => b.name).join(isZh ? '」「' : ', ');
          rawReply = isZh
            ? `好，这件事我拆成 ${specs.length} 路交由「${names}」并行处理，完事汇总给你。\n<<<ACTION:DELEGATE ${JSON.stringify(delegatePayload)}>>>`
            : `Dispatching ${specs.length} parallel tasks to ${names}. Summary coming right up.\n<<<ACTION:DELEGATE ${JSON.stringify(delegatePayload)}>>>`;
        } else {
          rawReply = isZh
            ? `收到「${previewText(userText, 48)}」。当前工作台只有我一位首席在岗，你可以直接跟我聊，或让我帮你新建专员（例如“帮我新建一个技术官”）。`
            : `Got it: "${previewText(userText, 48)}". Right now only Chief is configured — ask me directly or say "Create a Coder bot" to spin up specialists.`;
        }
      }
    } else {
      const systemPrompt = buildChiefSystemPrompt(db.listEntities(), lang);
      const history = getTurnHistory('chief', run, 12);
      chiefRes = await invokeLiveEngine({
        run,
        bot: chief,
        systemPrompt,
        history,
        userPrompt: userText,
        signal,
        onProgress: (prog) => {
          const isTool = prog?.status === 'tool_use' || Boolean(prog?.toolCalls?.length);
          broadcastRunStatus(run, {
            status: isTool ? 'tool_calling' : 'streaming',
            botId: chief.id,
            botName: chief.name,
            label: buildProgressLabel(chief.name, prog, lang),
            toolCalls: prog?.toolCalls || [],
            thinking: prog?.thinking || '',
            steps: prog?.steps || [],
            usage: prog?.usage || null,
            partialText: stripStreamingActionTags(prog?.partialText || ''),
            model: prog?.model || chief.model,
          });
        },
      });
      rawReply = chiefRes.text;
    }

    if (signal.aborted) return;

    const { visibleText, actions } = parseActionBlocks(rawReply);
    const createAction = actions.find((a) => a.type === 'CREATE_BOT');
    const delegateAction = actions.find((a) => a.type === 'DELEGATE');
    const reasoningMeta = chiefRes ? buildReasoningMeta(chiefRes, run.startedAt) : null;

    if (createAction) {
      const newBot = await executeCreateBotAction(createAction.payload, lang);
      if (signal.aborted) return;
      const chiefText =
        visibleText ||
        (isZh
          ? `已为你创建专员「${newBot.name}」（${newBot.role}），点下方卡片可直接进入私聊。`
          : `Created specialist "${newBot.name}" (${newBot.role}). Click below to open its thread.`);

      emitMessage(
        {
          threadId: 'chief',
          role: 'bot',
          senderId: 'chief',
          type: 'text',
          text: chiefText,
          meta: {
            createdBotId: newBot.id,
            ...(reasoningMeta ? { reasoning: reasoningMeta } : {}),
          },
        },
        { incrementUnread: true, updatePreview: true }
      );
      return;
    }

    if (delegateAction && Array.isArray(delegateAction.payload?.tasks) && delegateAction.payload.tasks.length > 0) {
      await executeDelegationWorkflow({
        run,
        chief,
        userText,
        tasks: delegateAction.payload.tasks,
        confirmationText: visibleText,
        signal,
      });
      return;
    }

    emitMessage(
      {
        threadId: 'chief',
        role: 'bot',
        senderId: 'chief',
        type: 'text',
        text:
          visibleText ||
          formatEmptyReplyFallback(chiefRes, {
            isZh,
            defaultText: isZh ? '收到。' : 'Done.',
          }),
        meta: reasoningMeta ? { reasoning: reasoningMeta } : {},
      },
      { incrementUnread: true, updatePreview: true }
    );
  }

  async function runDirectBotTurn(run, bot, userText, signal) {
    const lang = getActiveLang();
    const isZh = lang === 'zh';
    let lastStatusBroadcastAt = 0;
    let lastBroadcastStatus = '';

    if (mockEngine) {
      await sleep(70, signal);
      const replyText = generateMockSpecialistReply(bot, userText, lang);
      emitMessage(
        {
          threadId: bot.id,
          role: 'bot',
          senderId: bot.id,
          type: 'text',
          text: replyText,
        },
        { incrementUnread: true, updatePreview: true }
      );
      return;
    }

    const systemPrompt = buildSpecialistSystemPrompt(bot, lang);
    const history = getTurnHistory(bot.id, run, 14);

    const res = await invokeLiveEngine({
      run,
      bot,
      systemPrompt,
      history,
      userPrompt: userText,
      signal,
      onProgress: (prog) => {
        const isTool = prog?.status === 'tool_use';
        const nextStatus = isTool ? 'tool_calling' : 'streaming';
        const now = Date.now();
        if (
          nextStatus !== lastBroadcastStatus ||
          lastStatusBroadcastAt === 0 ||
          now - lastStatusBroadcastAt >= 60
        ) {
          lastStatusBroadcastAt = now;
          lastBroadcastStatus = nextStatus;
          broadcastRunStatus(run, {
            status: nextStatus,
            botId: bot.id,
            botName: bot.name,
            label: buildProgressLabel(bot.name, prog, lang),
            toolCalls: prog?.toolCalls || [],
            thinking: prog?.thinking || '',
            steps: prog?.steps || [],
            usage: prog?.usage || null,
            partialText: prog?.partialText || '',
            model: prog?.model || bot.model,
          });
        }
      },
    });

    if (signal.aborted) return;

    const finalText =
      parseActionBlocks(res.text).visibleText ||
      formatEmptyReplyFallback(res, {
        isZh,
        defaultText: isZh ? '已完成处理。' : 'Completed.',
      });
    const reasoningMeta = buildReasoningMeta(res, run.startedAt);
    const time = nowHHMM();

    emitMessage(
      {
        threadId: bot.id,
        role: 'bot',
        senderId: bot.id,
        type: 'text',
        text: finalText,
        meta: reasoningMeta ? { reasoning: reasoningMeta } : {},
        time,
      },
      { incrementUnread: true, updatePreview: true }
    );
  }

  async function executeGroupMemberTurn({
    run,
    group,
    responder,
    groupMembers,
    entities,
    userText,
    dispatchBrief = '',
    signal,
    lang,
  }) {
    const isZh = lang === 'zh';
    const turnStartedAt = Date.now();
    run.botId = responder.id;
    run.botName = responder.name;
    run.label = isZh
      ? `${responder.name} 正在 ${group.name} 发言...`
      : `${responder.name} replying in ${group.name}...`;
    broadcastRunStatus(run, {
      status: 'running',
      botId: responder.id,
      botName: responder.name,
      label: run.label,
      thinking: '',
      steps: [],
      toolCalls: [],
      partialText: '',
    });

    let replyText = '';
    let responderReasoning = null;
    let hadError = false;
    let syncedConvId = null;
    let prevSyncedSeqForAdvance = 0;
    let turnRecentMessages = [];

    if (mockEngine) {
      await sleep(75, signal);
      replyText = generateMockGroupReply(responder, group, dispatchBrief || userText, lang);
    } else {
      const entityMap = new Map(entities.map((e) => [e.id, e]));
      const recentMessages = getTurnHistory(group.id, run, 12)
        .filter((m) => m.type !== 'routing_trace')
        .map((m) => ({
          ...m,
          senderName: m.senderId ? entityMap.get(m.senderId)?.name || m.senderId : isZh ? '用户' : 'User',
        }));
      turnRecentMessages = recentMessages;

      const engine = normalizeEngineKind(responder.engine);
      const systemPrompt = buildGroupSystemPrompt(group, responder, recentMessages, lang, {
        members: groupMembers,
        dispatchBrief,
        mode: 'responder',
      });

      const groupSession =
        engine === 'acp'
          ? db.getGroupBotSession?.(group.id, responder.id) || {
              agyConversationId: db.getGroupBotConversationId?.(group.id, responder.id) || null,
              lastSyncedSeq: 0,
            }
          : null;
      const groupConvId = groupSession?.agyConversationId || null;
      const lastSyncedSeq = Number(groupSession?.lastSyncedSeq || 0);
      const useDelta = Boolean(engine === 'acp' && groupConvId && lastSyncedSeq > 0);
      const promptMessages = useDelta
        ? recentMessages.filter((m) => Number(m.seq || 0) > lastSyncedSeq)
        : recentMessages;

      const scopedBot =
        engine === 'acp'
          ? {
              ...responder,
              id: `${group.id}::${responder.id}`,
              agyConversationId: groupConvId,
            }
          : responder;

      const turnUserPrompt =
        engine === 'acp'
          ? buildGroupTurnUserPrompt({
              group,
              responderBot: responder,
              recentMessages: promptMessages,
              userText,
              members: groupMembers,
              dispatchBrief,
              mode: 'responder',
              isDelta: useDelta,
              lang,
            })
          : userText;

      try {
        const res = await invokeLiveEngine({
          run,
          bot: scopedBot,
          systemPrompt,
          history: [],
          userPrompt: turnUserPrompt,
          signal,
          persistConversationId: (cid) => persistGroupBotConversationId(group.id, responder.id, cid),
          onProgress: (prog) => {
            const isTool = prog?.status === 'tool_use' || Boolean(prog?.toolCalls?.length);
            broadcastRunStatus(run, {
              status: isTool ? 'tool_calling' : 'streaming',
              botId: responder.id,
              botName: responder.name,
              label: buildProgressLabel(responder.name, prog, lang),
              toolCalls: prog?.toolCalls || [],
              thinking: prog?.thinking || '',
              steps: prog?.steps || [],
              usage: prog?.usage || null,
              partialText: stripStreamingActionTags(prog?.partialText || ''),
              model: prog?.model || responder.model,
            });
          },
        });
        syncedConvId = engine === 'acp' ? res.conversationId || groupConvId : null;
        prevSyncedSeqForAdvance = syncedConvId && syncedConvId === groupConvId ? lastSyncedSeq : 0;
        replyText =
          parseActionBlocks(res.text).visibleText ||
          formatEmptyReplyFallback(res, {
            isZh,
            defaultText: isZh ? `${responder.name} 已收到。` : `${responder.name} noted.`,
          });
        responderReasoning = buildReasoningMeta(res, turnStartedAt);
      } catch (err) {
        if (isAbortError(err)) throw err;
        hadError = true;
        replyText =
          err instanceof EngineUnavailableError
            ? err.message
            : `${responder.name} error: ${err?.message || String(err)}`;
      }
    }

    if (signal.aborted) {
      return { ok: false, aborted: true, replyText: '' };
    }

    const { message: emittedReply } = emitMessage(
      {
        threadId: group.id,
        role: 'bot',
        senderId: responder.id,
        type: 'text',
        text: replyText,
        meta: {
          ...(hadError ? { error: true } : {}),
          ...(responderReasoning ? { reasoning: responderReasoning } : {}),
        },
      },
      {
        incrementUnread: true,
        updatePreview: true,
        previewOverride: `${responder.name}: ${previewText(replyText, 44)}`,
      }
    );

    if (!hadError && syncedConvId) {
      const safeSyncedSeq = resolveContiguousSyncedSeq({
        threadId: group.id,
        previousSyncedSeq: prevSyncedSeqForAdvance,
        recentMessages: turnRecentMessages,
        userMessageId: run?.userMessageId,
        replyMessage: emittedReply,
      });
      advanceGroupBotSyncedSeq(group.id, responder.id, syncedConvId, safeSyncedSeq);
    }

    return { ok: !hadError, aborted: false, replyText };
  }

  async function runGroupTurn(run, group, userText, signal) {
    const lang = getActiveLang();
    const isZh = lang === 'zh';
    const entities = db.listEntities();
    const groupMembers = resolveGroupMembers(entities, group);
    if (groupMembers.length === 0) return;

    const explicitMentions = parseExplicitGroupMentions(groupMembers, userText);
    if (explicitMentions.length > 0) {
      for (const responder of explicitMentions) {
        if (signal.aborted) break;
        await executeGroupMemberTurn({
          run,
          group,
          responder,
          groupMembers,
          entities,
          userText,
          signal,
          lang,
        });
      }
      return;
    }

    const chief = groupMembers.find((m) => m.id === 'chief' || m.kind === 'chief') || null;
    const groupSpecialists = groupMembers.filter((m) => m.id !== 'chief' && m.kind !== 'chief');

    // No @mention and Chief + >=1 specialist exist in the group: Chief acts as Group Dispatcher
    if (chief && groupSpecialists.length > 0) {
      const turnStartedAt = Date.now();
      run.botId = chief.id;
      run.botName = chief.name;
      run.label = isZh
        ? `${chief.name} 正在评估群内分工...`
        : `${chief.name} routing in ${group.name}...`;
      broadcastRunStatus(run, {
        status: 'running',
        botId: chief.id,
        botName: chief.name,
        label: run.label,
        thinking: '',
        steps: [],
        toolCalls: [],
        partialText: '',
      });

      let rawReply = '';
      let chiefRes = null;
      let chiefSyncedConvId = null;
      let chiefPrevSyncedSeq = 0;
      let chiefRecentMessages = [];

      if (mockEngine) {
        await sleep(60, signal);
        const matched = pickBestGroupSpecialist(groupSpecialists, userText);
        if (matched) {
          rawReply = `<<<ACTION:GROUP_DELEGATE ${JSON.stringify({
            tasks: [{ botId: matched.id, brief: userText }],
          })}>>>`;
        } else {
          rawReply = generateMockGroupReply(chief, group, userText, lang);
        }
      } else {
        const entityMap = new Map(entities.map((e) => [e.id, e]));
        const recentMessages = getTurnHistory(group.id, run, 12)
          .filter((m) => m.type !== 'routing_trace')
          .map((m) => ({
            ...m,
            senderName: m.senderId ? entityMap.get(m.senderId)?.name || m.senderId : isZh ? '用户' : 'User',
          }));
        chiefRecentMessages = recentMessages;

        const systemPrompt = buildGroupSystemPrompt(group, chief, recentMessages, lang, {
          members: groupMembers,
          mode: 'chief_router',
        });
        const chiefSession =
          db.getGroupBotSession?.(group.id, chief.id) || {
            agyConversationId: db.getGroupBotConversationId?.(group.id, chief.id) || null,
            lastSyncedSeq: 0,
          };
        const chiefGroupConvId = chiefSession?.agyConversationId || null;
        const chiefLastSyncedSeq = Number(chiefSession?.lastSyncedSeq || 0);
        const chiefUseDelta = Boolean(chiefGroupConvId && chiefLastSyncedSeq > 0);
        const chiefPromptMessages = chiefUseDelta
          ? recentMessages.filter((m) => Number(m.seq || 0) > chiefLastSyncedSeq)
          : recentMessages;

        const turnUserPrompt = buildGroupTurnUserPrompt({
          group,
          responderBot: chief,
          recentMessages: chiefPromptMessages,
          userText,
          members: groupMembers,
          mode: 'chief_router',
          isDelta: chiefUseDelta,
          lang,
        });
        const scopedChief = {
          ...chief,
          id: `${group.id}::${chief.id}`,
          agyConversationId: chiefGroupConvId,
        };

        try {
          chiefRes = await invokeLiveEngine({
            run,
            bot: scopedChief,
            systemPrompt,
            history: [],
            userPrompt: turnUserPrompt,
            signal,
            routerMode: true,
            persistConversationId: (cid) => persistGroupBotConversationId(group.id, chief.id, cid),
            onProgress: (prog) => {
              const isTool = prog?.status === 'tool_use' || Boolean(prog?.toolCalls?.length);
              broadcastRunStatus(run, {
                status: isTool ? 'tool_calling' : 'streaming',
                botId: chief.id,
                botName: chief.name,
                label: buildProgressLabel(chief.name, prog, lang),
                toolCalls: prog?.toolCalls || [],
                thinking: prog?.thinking || '',
                steps: prog?.steps || [],
                usage: prog?.usage || null,
                partialText: stripStreamingActionTags(prog?.partialText || ''),
                model: prog?.model || chief.model,
              });
            },
          });
          chiefSyncedConvId = chiefRes.conversationId || chiefGroupConvId;
          chiefPrevSyncedSeq = chiefSyncedConvId && chiefSyncedConvId === chiefGroupConvId ? chiefLastSyncedSeq : 0;
          rawReply = chiefRes.text;
        } catch (err) {
          if (isAbortError(err)) throw err;
          const errMsg =
            err instanceof EngineUnavailableError
              ? err.message
              : `${chief.name} error: ${err?.message || String(err)}`;
          emitMessage(
            {
              threadId: group.id,
              role: 'bot',
              senderId: chief.id,
              type: 'text',
              text: errMsg,
              meta: { error: true },
            },
            {
              incrementUnread: true,
              updatePreview: true,
              previewOverride: `${chief.name}: ${previewText(errMsg, 44)}`,
            }
          );
          return;
        }
      }

      if (signal.aborted) return;

      const { visibleText, actions } = parseActionBlocks(rawReply);
      const delegateAction =
        actions.find((a) => a.type === 'GROUP_DELEGATE') ||
        actions.find((a) => a.type === 'DELEGATE');
      const validTasks = delegateAction
        ? resolveGroupDelegateTasks(
            delegateAction.payload?.tasks || delegateAction.payload?.targets,
            groupSpecialists,
            userText
          )
        : [];

      if (validTasks.length > 0) {
        if (chiefSyncedConvId) {
          const safeChiefSeq = resolveContiguousSyncedSeq({
            threadId: group.id,
            previousSyncedSeq: chiefPrevSyncedSeq,
            recentMessages: chiefRecentMessages,
            userMessageId: run?.userMessageId,
          });
          advanceGroupBotSyncedSeq(group.id, chief.id, chiefSyncedConvId, safeChiefSeq);
        }
        const botNames = validTasks.map((t) => t.bot.name);
        const summaryTitle = isZh
          ? `已派发给 ${botNames.join(' + ')}`
          : `Dispatched to ${botNames.join(' + ')}`;
        const traceSteps = [
          {
            botId: chief.id,
            label: isZh
              ? `${chief.name} 路由判定 → ${botNames.join('、')}`
              : `${chief.name} routed -> ${botNames.join(', ')}`,
            done: true,
          },
          ...validTasks.map((t) => ({
            botId: t.bot.id,
            label: isZh
              ? `${t.bot.name}：${previewText(t.brief || userText, 56)}`
              : `${t.bot.name}: ${previewText(t.brief || userText, 56)}`,
            done: false,
          })),
        ];
        const traceMeta = {
          summaryTitle,
          open: false,
          steps: traceSteps,
        };

        const { message: traceMsg } = emitMessage(
          {
            threadId: group.id,
            role: 'bot',
            senderId: chief.id,
            type: 'routing_trace',
            text: summaryTitle,
            meta: traceMeta,
          },
          { incrementUnread: false, updatePreview: false }
        );

        const updateTrace = () => {
          const updated = db.updateMessage(traceMsg.id, {
            meta: { ...traceMeta, steps: traceSteps.map((s) => ({ ...s })) },
          });
          sseHub.broadcast('message_updated', {
            threadId: group.id,
            message: updated || { ...traceMsg, meta: traceMeta },
          });
        };

        for (let idx = 0; idx < validTasks.length; idx += 1) {
          if (signal.aborted) break;
          const task = validTasks[idx];
          const outcome = await executeGroupMemberTurn({
            run,
            group,
            responder: task.bot,
            groupMembers,
            entities,
            userText,
            dispatchBrief: task.brief,
            signal,
            lang,
          });
          if (signal.aborted) break;
          traceSteps[idx + 1].done = true;
          if (!outcome.ok) {
            traceSteps[idx + 1].error = true;
          }
          updateTrace();
        }
        return;
      }

      // Chief chose to answer directly (no specialist matched or executive decision)
      const chiefReply =
        visibleText ||
        formatEmptyReplyFallback(chiefRes, {
          isZh,
          defaultText: isZh ? `${chief.name} 已收到。` : `${chief.name} noted.`,
        });
      const chiefReasoning = chiefRes ? buildReasoningMeta(chiefRes, turnStartedAt) : null;
      const { message: emittedChiefReply } = emitMessage(
        {
          threadId: group.id,
          role: 'bot',
          senderId: chief.id,
          type: 'text',
          text: chiefReply,
          meta: chiefReasoning ? { reasoning: chiefReasoning } : {},
        },
        {
          incrementUnread: true,
          updatePreview: true,
          previewOverride: `${chief.name}: ${previewText(chiefReply, 44)}`,
        }
      );
      if (chiefSyncedConvId) {
        const safeChiefSeq = resolveContiguousSyncedSeq({
          threadId: group.id,
          previousSyncedSeq: chiefPrevSyncedSeq,
          recentMessages: chiefRecentMessages,
          userMessageId: run?.userMessageId,
          replyMessage: emittedChiefReply,
        });
        advanceGroupBotSyncedSeq(group.id, chief.id, chiefSyncedConvId, safeChiefSeq);
      }
      return;
    }

    // No @mention and either no Chief in group or only 1 member: pick single best specialist
    const soleResponder =
      groupMembers.length === 1
        ? groupMembers[0]
        : pickBestGroupSpecialist(groupMembers, userText) || groupMembers[0];

    if (soleResponder && !signal.aborted) {
      await executeGroupMemberTurn({
        run,
        group,
        responder: soleResponder,
        groupMembers,
        entities,
        userText,
        signal,
        lang,
      });
    }
  }

  function clearThread(threadId) {
    if (isShuttingDown) {
      const err = new Error('Server is shutting down');
      err.statusCode = 503;
      throw err;
    }
    const existing = db.getEntity(threadId);
    if (!existing) {
      const err = new Error(`Thread not found: ${threadId}`);
      err.statusCode = 404;
      throw err;
    }

    for (const run of Array.from(activeRuns.values())) {
      if (run.threadId === existing.id) {
        cancelRun(run.runId);
      }
    }

    const entity = db.clearThreadMessages(existing.id);
    sseHub.broadcast('thread_cleared', { threadId: existing.id, entity });
    if (entity) {
      sseHub.broadcast('entity_updated', { entity });
    }

    return {
      cleared: true,
      threadId: existing.id,
      entity,
      runId: null,
      userMessage: null,
    };
  }

  function handleUserMessage(threadId, text, opts = {}) {
    if (isShuttingDown) {
      const err = new Error('Server is shutting down');
      err.statusCode = 503;
      throw err;
    }
    const cleanText = String(text || '').trim();
    const attachments = Array.isArray(opts?.attachments) ? opts.attachments : [];
    if (!cleanText && attachments.length === 0) {
      throw new Error('Message text or attachment cannot be empty');
    }

    if (opts?.lang === 'zh' || opts?.lang === 'en') {
      db.setSetting?.('ui_lang', opts.lang);
    }

    const entity = db.getEntity(threadId);
    if (!entity) {
      const err = new Error(`Thread not found: ${threadId}`);
      err.statusCode = 404;
      throw err;
    }

    if (cleanText && /^\/(reset|clear)$/i.test(cleanText)) {
      return clearThread(entity.id);
    }

    const lang = getActiveLang();
    const isZh = lang === 'zh';
    const basePrompt =
      cleanText ||
      (isZh ? '请查看我发送的附件。' : 'Please inspect the attached file(s).');
    const attSummary = attachments.length
      ? `[${isZh ? '附件' : 'Attachment'}] ${attachments.map((a) => a.name).join(', ')}`
      : '';

    const { message: userMessage } = emitMessage(
      {
        threadId,
        role: 'user',
        senderId: 'user',
        type: 'text',
        text: cleanText,
        meta: attachments.length ? { attachments } : null,
      },
      {
        incrementUnread: false,
        updatePreview: true,
        previewOverride: cleanText ? previewText(cleanText) : previewText(attSummary),
      }
    );

    const sendMode = opts?.mode === 'interrupt' ? 'interrupt' : 'queue';
    if (sendMode === 'interrupt') {
      for (const existing of Array.from(activeRuns.values())) {
        if (existing.threadId === threadId && existing.status !== 'queued') {
          cancelRun(existing.runId);
        }
      }
    }

    const threadQueueState = threadQueues.get(threadId);
    const alreadyBusy =
      Boolean(threadQueueState?.running)
      || Array.from(activeRuns.values()).some((r) => r.threadId === threadId);
    const runId = `run_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const abortController = new AbortController();
    const runPromptPreview = cleanText ? previewText(cleanText, 140) : previewText(attSummary, 140);
    const run = {
      runId,
      abortController,
      threadId,
      botId: entity.kind === 'group' ? 'chief' : entity.id,
      botName: entity.name,
      userMessageId: userMessage?.id || null,
      promptPreview: runPromptPreview,
      attachments,
      status: alreadyBusy && sendMode !== 'interrupt' ? 'queued' : 'running',
      label: alreadyBusy && sendMode !== 'interrupt'
        ? isZh
          ? '排队等待上一轮完成...'
          : 'Queued behind current turn...'
        : isZh
          ? `${entity.name} 正在处理...`
          : `${entity.name} processing...`,
      startedAt: Date.now(),
    };

    activeRuns.set(runId, run);
    db.upsertActiveInteractiveRun?.({
      runId,
      threadId,
      botId: run.botId,
      botName: run.botName,
      startedAt: run.startedAt,
    });
    broadcastRunStatus(run, { status: run.status, label: run.label });

    enqueueThreadRun(threadId, runId, async () => {
      if (abortController.signal.aborted || isShuttingDown) {
        finalizeRun(run, {
          status: 'cancelled',
          preserveRecovery: isShuttingDown,
          broadcast: false,
        });
        return;
      }

      const freshEntity = db.getEntity(threadId) || entity;
      run.startedAt = Date.now();
      run.status = 'running';
      run.label = isZh ? `${freshEntity.name} 正在处理...` : `${freshEntity.name} processing...`;
      if (!isShuttingDown) {
        try {
          db.upsertActiveInteractiveRun?.({
            runId,
            threadId,
            botId: run.botId,
            botName: run.botName,
            startedAt: run.startedAt,
          });
        } catch (err) {
          if (!isClosedDbError(err)) throw err;
        }
      }
      broadcastRunStatus(run, { status: 'running', label: run.label });

      try {
        if (freshEntity.kind === 'chief') {
          await runChiefTurn(run, freshEntity, basePrompt, abortController.signal);
        } else if (freshEntity.kind === 'group') {
          await runGroupTurn(run, freshEntity, basePrompt, abortController.signal);
        } else {
          await runDirectBotTurn(run, freshEntity, basePrompt, abortController.signal);
        }

        if (!abortController.signal.aborted && !isShuttingDown) {
          finalizeRun(run, { status: 'done', label: '' });
        }
      } catch (err) {
        if (isShuttingDown || isAbortError(err) || abortController.signal.aborted) {
          finalizeRun(run, {
            status: 'cancelled',
            label: isZh ? '已停止生成' : 'Generation stopped',
            preserveRecovery: isShuttingDown,
            broadcast: !isShuttingDown,
          });
          return;
        }

        const completedCount = Number(err?.partialProgress?.completedToolCount || 0);
        const sessionEvicted = Boolean(err?.partialProgress?.sessionEvicted);
        let progressNote = '';
        if (sessionEvicted && completedCount > 0) {
          progressNote = isZh
            ? `（会话子进程已退出，之前已完成 ${completedCount} 步工具；点击「继续执行」或回复「继续」将优先从磁盘检查点无损恢复，否则自动基于近期历史重建）`
            : ` (session worker exited after ${completedCount} tool step(s); click "Continue" or reply "continue" to rehydrate from disk checkpoint or rebuild from history)`;
        } else if (sessionEvicted) {
          progressNote = isZh
            ? '（会话子进程已退出，点击「继续执行」或回复「继续」将优先从磁盘检查点无损恢复，否则自动基于近期历史重建）'
            : ' (session worker exited; click "Continue" or reply "continue" to rehydrate from disk checkpoint or rebuild from history)';
        } else if (completedCount > 0) {
          progressNote = isZh
            ? `（已执行 ${completedCount} 步工具，会话上下文已保留，可直接回复「继续」接续处理）`
            : ` (${completedCount} tool step(s) completed; session context preserved—reply "continue" to resume)`;
        }

        const errorText =
          err instanceof EngineUnavailableError
            ? err.message
            : isZh
              ? `执行遇到异常：${err?.message || String(err)}${progressNote}。请检查引擎配置后重试。`
              : `Execution failed: ${err?.message || String(err)}${progressNote}. Check your engine configuration and retry.`;

        emitMessage(
          {
            threadId,
            role: 'bot',
            senderId: freshEntity.kind === 'group' ? 'chief' : freshEntity.id,
            type: 'text',
            text: errorText,
            meta: { error: true, partialProgress: err?.partialProgress || null },
          },
          { incrementUnread: true, updatePreview: true }
        );

        finalizeRun(run, { status: 'error', label: '' });
      } finally {
        finalizeRun(run, {
          status: abortController.signal.aborted || isShuttingDown ? 'cancelled' : run.status,
          preserveRecovery: isShuttingDown,
          broadcast: false,
        });
      }
    }, { front: sendMode === 'interrupt' });

    return { runId, status: run.status, mode: sendMode, userMessage };
  }

  function ingestToChief({ fromBotId, text }) {
    const cleanText = String(text || '').trim();
    if (!cleanText) {
      throw new Error('Ingest text cannot be empty');
    }

    const lang = getActiveLang();
    const isZh = lang === 'zh';
    const fromBot = fromBotId ? db.getEntity(fromBotId) : null;
    const fromName = fromBot?.name || fromBotId || (isZh ? '专员' : 'Specialist');
    const snippet = previewText(cleanText, 120);
    const body = isZh
      ? `已收到你从「${fromName}」转过来的结论摘要：\n“${snippet}”\n\n已同步到首席上下文，需要继续展开或派单可直接跟我说。`
      : `Received forwarded summary from "${fromName}":\n"${snippet}"\n\nSynced into Chief context. Let me know how you want to follow up.`;

    const { message, entity } = emitMessage(
      {
        threadId: 'chief',
        role: 'bot',
        senderId: 'chief',
        type: 'text',
        text: body,
        meta: { ccFromBotId: fromBot?.id || fromBotId || null },
      },
      {
        incrementUnread: true,
        updatePreview: true,
        previewOverride: isZh ? `已同步 ${fromName} 的结论` : `Synced from ${fromName}`,
      }
    );

    return { message, entity };
  }

  function cancelRun(runId) {
    const run = activeRuns.get(runId);
    if (!run) {
      return { cancelled: false, runId };
    }
    const isZh = getActiveLang() === 'zh';
    const queueState = threadQueues.get(run.threadId);
    if (queueState) {
      queueState.queue = queueState.queue.filter((item) => item.runId !== runId);
    }
    run.abortController.abort();
    finalizeRun(run, {
      status: 'cancelled',
      label: isZh ? '已手动停止' : 'Stopped',
      preserveRecovery: false,
      broadcast: true,
    });
    return { cancelled: true, runId };
  }

  function promoteRun(runId) {
    const target = activeRuns.get(runId);
    if (!target) {
      return { promoted: false, runId };
    }
    const queueState = threadQueues.get(target.threadId);
    if (queueState) {
      const idx = queueState.queue.findIndex((item) => item.runId === runId);
      if (idx > 0) {
        const [entry] = queueState.queue.splice(idx, 1);
        queueState.queue.unshift(entry);
      }
    }
    const interruptedRunIds = [];
    for (const existing of Array.from(activeRuns.values())) {
      if (existing.threadId === target.threadId && existing.runId !== runId && existing.status !== 'queued') {
        cancelRun(existing.runId);
        interruptedRunIds.push(existing.runId);
      }
    }
    return { promoted: true, runId, interruptedRunIds };
  }

  function getActiveRuns() {
    return Array.from(activeRuns.values()).map((r) => ({
      runId: r.runId,
      threadId: r.threadId,
      botId: r.botId,
      botName: r.botName,
      userMessageId: r.userMessageId || null,
      promptPreview: r.promptPreview || '',
      status: r.status,
      label: r.label,
      toolCalls: r.toolCalls || [],
      thinking: r.thinking || '',
      steps: r.steps || [],
      usage: r.usage || null,
      partialText: r.partialText || '',
      model: r.model || null,
      startedAt: r.startedAt,
      active: true,
    }));
  }

  async function shutdown() {
    isShuttingDown = true;
    for (const run of Array.from(activeRuns.values())) {
      run.abortController.abort();
      finalizeRun(run, {
        status: 'cancelled',
        label: '',
        preserveRecovery: true,
        broadcast: false,
      });
    }
    for (const perm of Array.from(pendingPermissions.values())) {
      perm.finish({ cancelled: true });
    }
    await acp.close();
    const pendingQueues = Array.from(threadQueues.values())
      .map((s) => s.running)
      .filter(Boolean);
    if (pendingQueues.length > 0) {
      let drainTimer = null;
      await Promise.race([
        Promise.allSettled(pendingQueues),
        new Promise((resolve) => {
          drainTimer = setTimeout(resolve, 1500);
          drainTimer.unref?.();
        }),
      ]);
      if (drainTimer) clearTimeout(drainTimer);
    }
  }

  return {
    activeRuns,
    handleUserMessage,
    clearThread,
    ingestToChief,
    cancelRun,
    promoteRun,
    getActiveRuns,
    resolvePermission,
    getPendingPermissions,
    shutdown,
    parseActionBlocks,
  };
}
