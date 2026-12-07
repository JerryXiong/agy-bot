/**
 * Per-session Context Window usage computation for Agy Bot.
 * Combines live ACP `usage_update` telemetry with Antigravity local transcript logs
 * (`~/.gemini/antigravity-cli/brain/<convId>/.system_generated/logs/transcript.jsonl`),
 * plus Local OpenAI-compatible model context limits.
 *
 * Pure Node ESM, zero external dependencies.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SAFE_CONV_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const TAIL_READ_BYTES = 196 * 1024;
const DEFAULT_ACP_WINDOW = 1_000_000;
const DEFAULT_LOCAL_WINDOW = 131_072;

/** @type {Map<string, { mtimeMs: number, size: number, value: object | null }>} */
const transcriptCache = new Map();

export function inferContextWindow({ model = '', engine = 'acp', localModels = [], reportedSize = 0 } = {}) {
  const explicit = Number(reportedSize || 0);
  if (Number.isFinite(explicit) && explicit >= 4096) {
    return Math.floor(explicit);
  }
  const cleanModel = String(model || '').trim().toLowerCase();
  const strippedModel = cleanModel.includes('::') ? cleanModel.slice(cleanModel.indexOf('::') + 2) : cleanModel;
  if (engine === 'local') {
    if (Array.isArray(localModels)) {
      const match = localModels.find((m) => {
        const mid = String(m?.id || '').toLowerCase();
        const rawMid = String(m?.modelId || '').toLowerCase();
        return mid === cleanModel || mid === strippedModel || (rawMid && rawMid === strippedModel);
      });
      const maxLen = Number(match?.maxModelLen || match?.context_length || match?.contextLength || 0);
      if (Number.isFinite(maxLen) && maxLen >= 2048) {
        return Math.floor(maxLen);
      }
    }
    return DEFAULT_LOCAL_WINDOW;
  }
  // Gemini 4 / Orchestrator / Claude 5.5 on Antigravity ACP default to 1M context window
  if (cleanModel.includes('claude-3') || cleanModel.includes('claude-sonnet-4') || cleanModel.includes('claude-opus-4')) {
    return 200_000;
  }
  return DEFAULT_ACP_WINDOW;
}

function resolveTranscriptPaths(conversationId) {
  const home = os.homedir();
  const customRoot = process.env.AGY_BOT_TRANSCRIPT_ROOT;
  const roots = [];
  if (customRoot) {
    roots.push(customRoot);
  }
  roots.push(
    path.join(home, '.gemini', 'antigravity-cli', 'brain'),
    path.join(home, '.gemini', 'antigravity', 'brain')
  );
  return roots.map((root) =>
    path.join(root, conversationId, '.system_generated', 'logs', 'transcript.jsonl')
  );
}

function readTailUtf8(filePath, maxBytes = TAIL_READ_BYTES) {
  const stat = fs.statSync(filePath);
  const size = Number(stat.size || 0);
  if (size <= 0) return { text: '', stat };
  const start = Math.max(0, size - maxBytes);
  const length = size - start;
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(length);
    let offset = 0;
    while (offset < length) {
      const bytesRead = fs.readSync(fd, buf, offset, length - offset, start + offset);
      if (bytesRead <= 0) break;
      offset += bytesRead;
    }
    return { text: buf.subarray(0, offset).toString('utf8'), stat };
  } finally {
    fs.closeSync(fd);
  }
}

export function readTranscriptContextUsage(conversationId) {
  const cleanId = String(conversationId || '').trim();
  if (!cleanId || !SAFE_CONV_ID_RE.test(cleanId)) {
    return null;
  }

  for (const candidate of resolveTranscriptPaths(cleanId)) {
    let stat;
    try {
      stat = fs.statSync(candidate);
      if (!stat.isFile()) continue;
    } catch {
      continue;
    }

    const cached = transcriptCache.get(candidate);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached.value;
    }

    let parsedResult = null;
    try {
      const { text } = readTailUtf8(candidate);
      const lines = text.split('\n');
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const line = lines[i].trim();
        if (!line || !line.startsWith('{') || !line.includes('PLANNER_RESPONSE')) continue;
        let obj;
        try {
          obj = JSON.parse(line);
        } catch {
          continue;
        }
        if (obj?.type !== 'PLANNER_RESPONSE') continue;
        const inputTokens = Math.max(0, Number(obj.input_tokens || 0));
        const cacheReadTokens = Math.max(0, Number(obj.cache_read_tokens || 0));
        const outputTokens = Math.max(0, Number(obj.output_tokens || 0));
        const used = inputTokens + cacheReadTokens + outputTokens;
        if (used > 0) {
          parsedResult = {
            used,
            inputTokens,
            cacheReadTokens,
            outputTokens,
            model: typeof obj.model === 'string' ? obj.model : null,
            updatedAt: typeof obj.created_at === 'string' ? obj.created_at : null,
            source: 'transcript',
          };
          break;
        }
      }
    } catch {
      parsedResult = null;
    }

    if (transcriptCache.size > 200) {
      transcriptCache.clear();
    }
    transcriptCache.set(candidate, { mtimeMs: stat.mtimeMs, size: stat.size, value: parsedResult });
    if (parsedResult) return parsedResult;
  }

  return null;
}

export function estimateTextTokens(raw) {
  const text = String(raw || '');
  if (!text) return 0;
  let cjkCount = 0;
  let otherCount = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff)
      || (code >= 0x3400 && code <= 0x4dbf)
      || (code >= 0x3000 && code <= 0x303f)
      || (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount += 1;
    } else {
      otherCount += 1;
    }
  }
  return Math.ceil(cjkCount * 0.65 + otherCount * 0.25);
}

export function estimateMessagesContextTokens(messages = [], systemPromptOverhead = 160) {
  if (!Array.isArray(messages) || messages.length === 0) return 0;
  const relevant = messages
    .filter((m) => m && m.type !== 'routing_trace' && String(m.text || m.content || '').trim())
    .slice(-16);
  if (relevant.length === 0) return 0;
  let total = systemPromptOverhead;
  for (const msg of relevant) {
    total += 6 + estimateTextTokens(msg.text ?? msg.content ?? '');
  }
  return total;
}

export function computeEntityContextUsage(
  entity,
  { liveAcpUsage = null, localModels = [], lastMessageUsage = null, recentMessages = [] } = {}
) {
  if (!entity || entity.kind === 'group') return null;

  const engine = entity.engine === 'local' ? 'local' : 'acp';
  const convId = entity.agyConversationId || null;

  if (engine === 'acp') {
    if (!convId) {
      const windowSize = inferContextWindow({ model: entity.model, engine: 'acp' });
      return {
        used: 0,
        windowSize,
        percent: 0,
        inputTokens: 0,
        cacheReadTokens: 0,
        outputTokens: 0,
        source: 'fresh',
      };
    }

    const transcript = readTranscriptContextUsage(convId);
    const liveUsed = Number(liveAcpUsage?.used || 0);
    const liveSize = Number(liveAcpUsage?.windowSize || 0);

    const used = liveUsed > 0 ? liveUsed : Number(transcript?.used || 0);
    const windowSize = inferContextWindow({
      model: transcript?.model || entity.model,
      engine: 'acp',
      reportedSize: liveSize,
    });
    const percent = windowSize > 0 ? Math.min(100, Math.round((used / windowSize) * 1000) / 10) : 0;

    return {
      used,
      windowSize,
      percent,
      inputTokens: Number(transcript?.inputTokens || 0),
      cacheReadTokens: Number(transcript?.cacheReadTokens || 0),
      outputTokens: Number(transcript?.outputTokens || 0),
      source: liveUsed > 0 ? 'acp_live' : transcript ? 'transcript' : 'idle',
    };
  }

  // Local OpenAI-compatible model: prefer exact SSE usage, fall back to sliding-window estimation
  const windowSize = inferContextWindow({ model: entity.model, engine: 'local', localModels });
  const inputTokens = Number(lastMessageUsage?.inputTokens || 0);
  const outputTokens = Number(lastMessageUsage?.outputTokens || 0);
  const cacheReadTokens = Number(lastMessageUsage?.cacheReadTokens || 0);
  const exactUsed = inputTokens + outputTokens;
  if (exactUsed > 0) {
    const percent = windowSize > 0 ? Math.min(100, Math.round((exactUsed / windowSize) * 1000) / 10) : 0;
    return {
      used: exactUsed,
      windowSize,
      percent,
      inputTokens,
      cacheReadTokens,
      outputTokens,
      source: 'local_usage',
    };
  }

  const estimatedUsed = estimateMessagesContextTokens(recentMessages);
  const percent = windowSize > 0 ? Math.min(100, Math.round((estimatedUsed / windowSize) * 1000) / 10) : 0;
  return {
    used: estimatedUsed,
    windowSize,
    percent,
    inputTokens: estimatedUsed,
    cacheReadTokens: 0,
    outputTokens: 0,
    source: estimatedUsed > 0 ? 'estimated' : 'fresh',
  };
}
